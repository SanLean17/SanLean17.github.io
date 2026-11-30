import {createHash} from 'node:crypto';
import {readImageText,officialImageUrl,ocrCandidates,OCR_VERSION} from './image-ocr.mjs';
const DAY=86400000;
export const IMAGE_WINDOW_DAYS=30;
const fingerprint=p=>createHash('sha256').update(JSON.stringify([p.text,p.images])).digest('hex');
const validRecord=(r,url,now)=>r?.version===OCR_VERSION&&r.url===url&&['code','no_code'].includes(r.outcome)&&Number.isFinite(Date.parse(r.processedAt))&&Date.parse(r.processedAt)<=Date.parse(now)&&typeof r.text==='string'&&Array.isArray(r.reliableCandidates)&&Array.isArray(r.candidates);
export async function inspectImages(posts,{state={},mode='fast',now=new Date().toISOString(),imageReader=readImageText,fetcher=fetch,budget=mode==='fast'?8:16,timeBudgetMs=180000}={}){
 const started=Date.now(),t=Date.parse(now),cutoff=t-IMAGE_WINDOW_DAYS*DAY;
 const images={...(state.images||{})},seenPosts={...(state.seenPosts||{})};
 const pending=new Map((state.pendingPosts||[]).map(p=>[p.uri,p]));
 for(const p of posts)pending.set(p.uri,p);
 const all=[...pending.values()].sort((a,b)=>Number(/\b(code|redeem|reward|store)\b/i.test(b.text+' '+b.images.map(i=>i.alt).join(' ')))-Number(/\b(code|redeem|reward|store)\b/i.test(a.text+' '+a.images.map(i=>i.alt).join(' ')))||b.publishedAt.localeCompare(a.publishedAt));
 const metrics={postsInspected:all.length,postsNew:0,imagesDiscovered:0,imagesEligible:0,imagesScanned:0,imagesProcessed:0,imagesCached:0,imagesOCRSuccess:0,imagesOCRNoCode:0,imageScanErrors:0,imageCodesFound:0,imagesPending:0,imagesSkipped:0,imageSkipReasons:{},cacheRecovery:state.inspectionVersion!==OCR_VERSION};
 const evidence=[],remaining=[],reasons=[];
 const skip=reason=>{metrics.imagesSkipped++;metrics.imageSkipReasons[reason]=(metrics.imageSkipReasons[reason]||0)+1;};
 for(const p of all){
  const fp=fingerprint(p);if(seenPosts[p.uri]!==fp)metrics.postsNew++;
  seenPosts[p.uri]=fp;p.imageOcrText='';p.ocrEvidence=[];
  let incomplete=false;
  for(const img of p.images){
   metrics.imagesDiscovered++;
   // Old backlog remains eligible; otherwise the documented recovery window bounds OCR.
   if(Date.parse(p.publishedAt)<cutoff&&!(state.pendingPosts||[]).some(x=>x.uri===p.uri)){skip('outside_recovery_window');continue;}
   metrics.imagesEligible++;
   const url=img.url;let record=images[url];
   const cached=validRecord(record,url,now)&&!(mode!=='fast'&&record.outcome==='no_code'&&t-Date.parse(record.processedAt)>=7*DAY);
   if(cached){metrics.imagesCached++;skip('verified_cache');}
   else if(!officialImageUrl(url)){skip('untrusted_image_url');incomplete=true;reasons.push('Imagen fuera del CDN autorizado');continue;}
   else if(record?.outcome==='error'&&Date.parse(record.retryAfter)>t){skip('error_cooldown');incomplete=true;continue;}
   else if(metrics.imagesScanned>=budget||Date.now()-started>=timeBudgetMs){skip('budget_deferred');incomplete=true;continue;}
   else{
    metrics.imagesScanned++;
    try{
     const raw=await imageReader(url,{fetcher});
     const result=typeof raw==='string'?{text:raw,reliableCandidates:[]}:raw;
     if(!result||typeof result.text!=='string')throw Error('Resultado OCR inválido');
     const candidates=ocrCandidates(result.text);
     record={version:OCR_VERSION,url,postUri:p.uri,seenAt:record?.seenAt||now,processedAt:now,outcome:candidates.length?'code':'no_code',text:result.text.slice(0,8000),candidates,reliableCandidates:(result.reliableCandidates||[]).filter(c=>candidates.includes(c)),sha256:result.sha256||null,passes:result.passes||[]};
     images[url]=record;metrics.imagesProcessed++;metrics.imagesOCRSuccess++;if(!candidates.length)metrics.imagesOCRNoCode++;else metrics.imageCodesFound+=candidates.length;
    }catch(error){
     const message=String(error.message||error).slice(0,180);metrics.imageScanErrors++;metrics.lastImageError=message;incomplete=true;
     images[url]={version:OCR_VERSION,url,postUri:p.uri,seenAt:record?.seenAt||now,outcome:'error',attemptedAt:now,retryAfter:new Date(t+30*60000).toISOString(),error:message};
     evidence.push({postUrl:p.sourceUrl,imageUrl:url,outcome:'error',error:message});continue;
    }
   }
   if(record){p.ocrEvidence.push({imageUrl:url,text:record.text,candidates:record.candidates,reliableCandidates:record.reliableCandidates,processedAt:record.processedAt});
    if(record.candidates.length)p.imageOcrText+=[p.imageOcrText?'\n':'',record.text].join('');
    // Full per-image inventory is cached; compact evidence exposes recent candidates/errors.
    if(record.candidates.length)evidence.push({postUrl:p.sourceUrl,imageUrl:url,outcome:record.outcome,cached,processedAt:record.processedAt,text:record.text,candidates:record.candidates,reliableCandidates:record.reliableCandidates,passes:record.passes});
   }
  }
  if(incomplete)remaining.push(p);
 }
 metrics.imagesPending=metrics.imagesEligible-metrics.imagesCached-metrics.imagesProcessed;
 if(metrics.imagesPending)reasons.push(`${metrics.imagesPending} imágenes sin procesamiento completo`);
 const keep=new Set(remaining.flatMap(p=>p.images.map(i=>i.url)));
 const compact=Object.fromEntries(Object.entries(images).filter(([url,r])=>keep.has(url)||Date.parse(r.processedAt||r.attemptedAt||r.seenAt)>=t-90*DAY));
 return {posts:all,metrics,complete:metrics.imagesPending===0,reasons,evidence:evidence.slice(0,12),state:{inspectionVersion:OCR_VERSION,images:compact,seenPosts:Object.fromEntries(Object.entries(seenPosts).slice(-1200)),pendingPosts:remaining}};
}
