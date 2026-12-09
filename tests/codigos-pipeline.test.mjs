import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {officialPost,collect,ACCOUNT,DID} from '../scripts/codigos/sources/bluesky.mjs';
import {collect as wikiCollect,PAGES} from '../scripts/codigos/sources/wiki.mjs';
import {inspectImages} from '../scripts/codigos/image-inspection.mjs';
import {assessOCR,readImageText,officialImageUrl} from '../scripts/codigos/image-ocr.mjs';
import {classify,expiryFrom} from '../scripts/codigos/detector.mjs';
import {mergeCodes} from '../scripts/codigos/catalog.mjs';
import {runCycle} from '../scripts/codigos/engine.mjs';
import {reviewUnknownAvailability} from '../scripts/codigos/reconcile.mjs';
import {evaluateAgenda,shouldScan} from '../scripts/codigos/agenda.mjs';
import {publicationConclusion} from '../scripts/codigos/health.mjs';
const now='2026-11-30T19:00:00.000Z',old='2026-11-28T19:00:00.000Z';
const template=JSON.parse(fs.readFileSync(new URL('./fixtures/codigos/official-feed.json',import.meta.url),'utf8'))[0];
const imageUrl=id=>`https://cdn.bsky.app/img/feed_fullsize/plain/${DID}/image${id}`;
function raw({id='testpost',text='A gift in the Fog.',date='2026-11-30T18:00:00.000Z',alts=[''],gallery=false}={}){
 const r=structuredClone(template);r.post.uri=`at://${DID}/app.bsky.feed.post/${id}`;r.post.record.text=text;r.post.record.createdAt=date;
 const images=alts.map((alt,i)=>({fullsize:imageUrl(id+i),alt}));
 r.post.embed=gallery?{$type:'app.bsky.embed.gallery#view',items:images.map(i=>({...i,$type:'app.bsky.embed.gallery#viewImage'}))}:{$type:'app.bsky.embed.images#view',images};if(!alts.length)delete r.post.embed;return r;
}
const reader=async()=>({text:'USE CODE: IMAGEONLYTEST',reliableCandidates:['IMAGEONLYTEST']});
const feedFetcher=items=>async url=>({ok:true,json:async()=>String(url).includes('getProfile')?{did:DID,handle:ACCOUNT}:String(url).includes('getPosts')?{posts:items.map(i=>i.post)}:{feed:items}});
const blue=async(items,opts={})=>collect({now,mode:'fast',since:'2026-11-30T17:00:00Z',fetcher:feedFetcher(items),imageReader:reader,...opts});
const empty={codes:[]},review={items:[]},wiki={id:'wiki',collect:async()=>({entries:[],fetched:5,complete:true})};
const cycle=(result,extra={})=>runCycle({catalog:empty,review,now,sources:[{id:'bluesky',collect:async()=>result},wiki],...extra});
const previous={functionalVersion:2,lastCompleteSuccessAt:old,lastFullAt:old,lastDailyAt:old};

for(const [name,input] of [['text',{text:'Use code TEXTONLYTEST to unlock a Charm.',alts:[]}],['alt',{alts:['Use code ALTONLYTEST']}],['generic text and image',{}]])test(`new official code in ${name}`,async()=>{
 const result=await blue([raw(input)],input.alts?.[0]?{imageReader:async()=>({text:input.alts[0],reliableCandidates:['ALTONLYTEST']})}:{});const decision=classify(result.posts[0]);assert.equal(decision.classification,'CONFIRMED');
 const out=await cycle(result);assert.equal(out.state.functionalResult,'SUCCESS');assert.equal(out.catalog.codes.length,1);
 assert.equal(result.metrics.imagesScanned,input.alts?.length===0?0:1);
});
test('irrelevant image is inspected once without becoming a code',async()=>{
 const r=await blue([raw()],{imageReader:async()=>({text:'NEW COLLECTION AVAILABLE NOW',reliableCandidates:[]})});
 assert.equal(r.metrics.imagesOCRNoCode,1);assert.equal(classify(r.posts[0]).classification,'REJECTED');assert.equal((await cycle(r)).state.functionalResult,'SUCCESS');
});
test('low-confidence OCR candidate goes to REVIEW without substitutions',async()=>{
 const r=await blue([raw()],{imageReader:async()=>({text:'USE CODE: HARTSH0RNE',reliableCandidates:[]})});const c=await cycle(r);
 assert.equal(c.catalog.codes.length,0);assert.ok(c.review.items.some(i=>i.candidates.includes('HARTSH0RNE')));assert.equal(c.state.functionalResult,'SUCCESS','Completed inspection can yield REVIEW');
});
test('OCR certainty requires two agreeing readings and confident context',()=>{
 const pass=(code,confidence=95)=>({text:`USE CODE ${code}`,words:[{text:'USE',confidence:95},{text:'CODE',confidence:95},{text:code,confidence}]});
 assert.deepEqual(assessOCR([pass('HARTSHORNE'),pass('HARTSHORNE')]).reliableCandidates,['HARTSHORNE']);
 for(const passes of [[pass('HARTSH0RNE'),pass('HARTSHORNE')],[pass('HARTSHORNE',30),pass('HARTSHORNE')],[pass('HARTSHORNE')]])assert.deepEqual(assessOCR(passes).reliableCandidates,[]);
});
for(const error of ['spawn tesseract ENOENT','image timeout'])test(`OCR unavailable/error: ${error}`,async()=>{
 const r=await blue([raw()],{imageReader:async()=>{throw Error(error);}});const c=await cycle(r,{state:previous,mode:'full'});
 assert.equal(r.metrics.imageScanErrors,1);assert.equal(r.complete,false);assert.equal(c.state.functionalResult,'DEGRADED');assert.equal(c.state.lastCompleteSuccessAt,old);assert.equal(c.state.lastFullAt,old);assert.equal(publicationConclusion(c.state,'success'),'neutral');
});
test('new images process even when text already has a code; verified cache explains later zero scans',async()=>{
 const items=[raw({text:'Use code IMAGEONLYTEST to unlock a Charm.'})];const a=await blue(items);const b=await blue(items,{state:a.state,imageReader:()=>{throw Error('must use cache');}});
 assert.equal(a.metrics.imagesScanned,1);assert.equal(b.metrics.imagesScanned,0);assert.equal(b.metrics.imagesCached,1);assert.equal(b.metrics.imageSkipReasons.verified_cache,1);assert.equal(b.complete,true);assert.equal(b.metrics.postsNew,0);
});
test('old per-post cache does not imply images were processed',async()=>{
 const item=raw();const r=await blue([item],{state:{imageScan:{[item.post.uri]:{text:''}}}});assert.equal(r.metrics.imagesScanned,1);assert.equal(r.metrics.cacheRecovery,true);
});
test('URL/CID change cannot reuse the result of another image',async()=>{
 const a=await blue([raw()]);const item=raw();item.post.embed.images[0].fullsize=imageUrl('replacement');const b=await blue([item],{state:a.state});assert.equal(b.metrics.imagesScanned,1);
});
test('all gallery images are accounted for, including third and later images',async()=>{
 const r=await blue([raw({gallery:true,alts:['','','']})]);assert.equal(r.metrics.imagesDiscovered,3);assert.equal(r.metrics.imagesScanned,3);assert.equal(r.complete,true);
});
test('budget exhaustion is DEGRADED and pending images survive into next FAST',async()=>{
 const items=[raw({alts:['','','']})],a=await blue(items,{imageBudget:1});assert.equal(a.metrics.imagesPending,2);assert.equal(a.complete,false);
 const b=await blue(items,{state:a.state,imageBudget:8});assert.equal(b.metrics.imagesScanned,2);assert.equal(b.metrics.imagesCached,1);assert.equal(b.metrics.imagesPending,0);
 assert.equal((await cycle(a,{state:previous})).state.lastCompleteSuccessAt,old);
});
for(const mode of ['fast','full','daily'])test(`${mode.toUpperCase()} performs bounded independent image recovery`,async()=>{
 const r=await blue([raw({date:'2026-11-15T12:00:00Z'})],{mode,state:{imageScan:{}}});assert.equal(r.metrics.imagesScanned,1);assert.equal(r.complete,true);
 const c=await cycle(r,{mode,state:previous});assert.equal(c.state.lastCompleteSuccessAt,now);if(mode!=='fast')assert.equal(c.state.lastFullAt,now);
});
test('FULL rechecks old negative OCR while keeping valid positive cached results',async()=>{
 const a=await blue([raw()],{imageReader:async()=>({text:'NOTHING',reliableCandidates:[]})});for(const v of Object.values(a.state.images))v.processedAt='2026-11-20T00:00:00Z';
 const b=await blue([raw()],{mode:'full',state:a.state});assert.equal(b.metrics.imagesScanned,1);assert.equal(b.metrics.imageCodesFound,1);
});
test('source failure does not hide successful source or advance complete cadence',async()=>{
 const r=await blue([raw()]);const c=await cycle(r,{state:previous,sources:[{id:'bluesky',collect:async()=>r},{id:'wiki',collect:async()=>{throw Error('offline');}}]});assert.equal(c.state.functionalResult,'DEGRADED');assert.equal(c.state.lastCompleteSuccessAt,old);assert.equal(c.catalog.codes.length,1);
});
test('all sources failing still expires locally and preserves history',async()=>{
 const c=await runCycle({catalog:{codes:[{code:'OLDTEST',status:'active',expiresAt:'2026-11-30T18:00:00Z',sources:[]}]},review,state:previous,now,sources:['bluesky','wiki'].map(id=>({id,collect:async()=>{throw Error('offline');}}))});
 assert.equal(c.state.functionalResult,'FAILURE');assert.equal(c.catalog.codes[0].status,'expired');assert.equal(c.state.expirationsApplied,1);assert.equal(c.state.lastCompleteSuccessAt,old);
});
test('unknown validity ages to REVIEW without expiry; explicit permanent stays active',()=>{
 const c={code:'UNKNOWNTEST',status:'active',confidence:'CONFIRMED',publishedAt:'2026-10-01T00:00:00Z'};
 assert.equal(reviewUnknownAvailability(c,now).status,'review');assert.equal(reviewUnknownAvailability(c,now).expiresAt,undefined);assert.equal(reviewUnknownAvailability({...c,expiryPolicy:'never'},now).status,'active');
});
test('year rollover follows a bounded future calendar date, never expires January in previous year',()=>{
 const r=expiryFrom('before January 1st','2026-11-30T18:00:00Z');assert.equal(r.expiryUpperBound,'2027-01-02T12:00:00.000Z');assert.equal(r.expiryYearRollover,true);
 assert.equal(expiryFrom('until August 1','2026-09-01').expiryUpperBound,null);
});
test('explicit official expiry archives known codes but does not import expired history',()=>{
 const p=officialPost(raw({text:'Code OLDCODE has expired.',alts:[]}));assert.equal(classify(p).expired,true);
 assert.equal(mergeCodes(empty,review,[p],now).catalog.codes.length,0);
 const r=mergeCodes({codes:[{code:'OLDCODE',status:'active',sources:[]}]},review,[p],now);assert.equal(r.catalog.codes[0].status,'expired');assert.equal(r.catalog.codes[0].statusEvidence.type,'official_expiry_announcement');
});
test('completed process without coverage proof or with impossible image counters is never functionally healthy',async()=>{
 const r=await blue([raw()]);for(const broken of [{...r,complete:undefined},{...r,metrics:{...r.metrics,imagesScanned:0}},{...r,metrics:undefined}]){const c=await cycle(broken,{state:previous});assert.equal(c.state.functionalResult,'DEGRADED');assert.equal(c.state.lastCompleteSuccessAt,old);}
});
test('unchanged catalog can be complete; omitted images are a different outcome',async()=>{
 const r=await blue([raw()]),first=await cycle(r);const same=await cycle(r,{catalog:first.catalog,review:first.review,state:first.state});assert.equal(same.changed,false);assert.equal(same.state.functionalResult,'SUCCESS');
 const partial=await blue([raw()],{imageBudget:0});const pending=await cycle(partial,{catalog:first.catalog,review:first.review,state:first.state});assert.equal(pending.state.functionalResult,'DEGRADED');
});
test('agenda retries incomplete work with cooldown and exponential backoff; technical green is insufficient',()=>{
 const t=Date.parse(now),runs=[{status:'completed',conclusion:'success',created_at:'2026-11-30T18:20:00Z'}];
 assert.equal(evaluateAgenda(runs,t,{...previous,lastAttemptAt:'2026-11-30T18:20:00Z',consecutiveIncomplete:1}).dispatch,true);
 assert.equal(evaluateAgenda(runs,t,{...previous,lastAttemptAt:'2026-11-30T18:45:00Z',consecutiveIncomplete:1}).dispatch,false);
 assert.equal(evaluateAgenda(runs,t,{...previous,lastAttemptAt:'2026-11-30T17:00:00Z',consecutiveIncomplete:4}).dispatch,false);
 assert.equal(shouldScan({...previous,lastAttemptAt:'2026-11-30T18:55:00Z',consecutiveIncomplete:4},t),false);
 assert.equal(evaluateAgenda([{status:'in_progress'}],t,previous).dispatch,false);
 assert.equal(publicationConclusion({functionalResult:'SUCCESS',functionalVersion:2},'failure'),'failure');
});
const wikiRestTitle=url=>decodeURIComponent(url.pathname.split('/')[4]).replaceAll('_',' ');
const wikiRestBody=(title,source='')=>({title,latest:{id:1,timestamp:now},content_model:'wikitext',source});
const wikiResponse=(body,status=200,headers={})=>({ok:status===200,status,headers:new Headers(headers),json:async()=>body});
const wikiTestRow=(name,code)=>['|-','| [[File:Test.png|230px]]','! '+name,'| Redeemable via code "'+code+'" between 8-31 December 2026.'].join('\n');
test('Wiki missing REST content response cannot be reported as complete',async()=>{
 await assert.rejects(wikiCollect({mode:'full',fetcher:async(url)=>wikiResponse({title:wikiRestTitle(url),latest:{id:1,timestamp:now}})}),/incomplet/);
});
test('Wiki retries one transient REST failure, publishes confirmed dates even without images',async()=>{
 let templateRequests=0, actionRequests=0;
 const waits=[];
 const result=await wikiCollect({mode:'full',sleep:async(ms)=>waits.push(ms),fetcher:async(url)=>{
  if(url.pathname==='/api.php'){actionRequests++;return wikiResponse(null,403);}
  const title=wikiRestTitle(url);
  if(title===PAGES[1]&&++templateRequests===1)return wikiResponse(null,502);
  return wikiResponse(wikiRestBody(title,title===PAGES[1]?wikiTestRow('Winter Reward','RESTWINTERTEST'):''));
 }});
 assert.equal(templateRequests,2);assert.equal(actionRequests,1);assert.deepEqual(waits,[1000]);
 assert.equal(result.complete,true);assert.equal(result.metrics.imageLookupError,'Wiki HTTP 403');
 assert.ok(result.entries.some(e=>e.code==='RESTWINTERTEST'&&e.expiryDate==='2026-12-31'&&e.imageUrl===null));
});
test('Wiki honors Retry-After on throttling and does not retry access denials',async()=>{
 let requests=0;const waits=[];
 await assert.rejects(wikiCollect({mode:'full',sleep:async(ms)=>waits.push(ms),fetcher:async()=>++requests===1?wikiResponse(null,429,{'Retry-After':'5'}):wikiResponse(null,403)}),/HTTP 403/);
 assert.equal(requests,2);assert.deepEqual(waits,[5000]);
});
test('Wiki keeps multiple candidates on the same supplemental REST page',async()=>{
 const title='Other Banners';let extraRequests=0;
 const results=await wikiCollect({mode:'full',candidates:['FIRSTTEST','SECONDTEST'],fetcher:async(url)=>{
  if(url.pathname==='/api.php')return wikiResponse({query:url.searchParams.has('list')?{search:[{title}]}:{pages:[]}});
  const name=wikiRestTitle(url);
  if(name===title){extraRequests++;return wikiResponse(wikiRestBody(name,[wikiTestRow('First','FIRSTTEST'),wikiTestRow('Second','SECONDTEST'),wikiTestRow('Unrequested','UNREQUESTED')].join('\n')));}
  return wikiResponse(wikiRestBody(name));
 }});
 assert.equal(extraRequests,1);assert.deepEqual(results.entries.map(e=>e.code),['FIRSTTEST','SECONDTEST']);
});
test('image downloader rejects foreign URLs, redirects and large responses',async()=>{
 assert.equal(officialImageUrl('https://cdn.bsky.app.evil.test/a'),false);await assert.rejects(readImageText(imageUrl('a'),{fetcher:async()=>({ok:true,headers:new Headers({'content-type':'text/html'})})}),/Formato/);
 await assert.rejects(readImageText(imageUrl('a'),{fetcher:async()=>({ok:true,headers:new Headers({'content-type':'image/png','content-length':'99999999'})})}),/grande/);
});

test('explicit official permanence is recorded; an unknown expiry is not permanence',()=>{
 const p=officialPost(raw({text:'Use code FOREVERTEST to unlock a Charm. This code never expires.',alts:[]}));const r=mergeCodes(empty,review,[p],now);
 assert.equal(r.catalog.codes[0].expiryPolicy,'never');assert.equal(reviewUnknownAvailability(r.catalog.codes[0],'2030-01-01').status,'active');
});
test('malformed image collection produces degraded coverage even with zero extracted images',async()=>{
 const item=raw();delete item.post.embed.images;const r=await blue([item]);assert.equal(r.complete,false);assert.ok(r.reasons.includes('Formato de adjunto no soportado'));
});
