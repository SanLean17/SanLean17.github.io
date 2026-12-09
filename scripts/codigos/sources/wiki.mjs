export const ENDPOINT='https://deadbydaylight.wiki.gg/api.php';
export const PAGES=['Template:General Event Charms','Template:General Event Banners','Template:General Event Badges','Template:Special Banners','Template:Special Badges'];
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
const clean=s=>s.replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g,'$1').replace(/'{2,}/g,'').replace(/<[^>]*>/g,' ').replace(/&quot;/g,'"').trim();
export function parsePage(page){
 const rev=page.revisions?.[0],text=rev?.slots?.main?.content;if(typeof text!=='string')throw Error(`Sin contenido estructurado: ${page.title}`);
 const entries=[];
 for(const row of text.split(/\n\|-/)){
  const name=clean(row.match(/^!\s+([^\n!]+)/m)?.[1]||'');if(!name||name==='Icon')continue;
  for(const m of row.matchAll(/(?:[Rr]edeemable via code)\s+["“]([A-Za-z0-9_-]{3,64})["”]([^\n]*)/g)){
   const code=m[1].toUpperCase(),clause=clean(m[2]),year=clause.match(/20\d{2}/g)?.at(-1);
   // Restrict automatic historical import to recent dated announcements and explicit current availability.

   const dates=[...clause.matchAll(new RegExp(`(\\d{1,2})\\s+(${months.join('|')})\\s+(20\\d{2})`,'g'))];
   const last=dates.at(-1);let expiryDate=null;
   if(last&&(/\b(?:until|before)\b/i.test(clause)||/\b(?:between|from)\b/i.test(clause)&&(dates.length>1||/\d{1,2}(?:\s+[A-Za-z]+(?:\s+20\d{2})?)?\s*[-–]\s*\d{1,2}\s+[A-Za-z]+/.test(clause)))){
    const month=months.indexOf(last[2])+1;const d=new Date(Date.UTC(+last[3],month-1,+last[1]));if(d.getUTCMonth()===month-1)expiryDate=d.toISOString().slice(0,10);
   }
   if(!year&&!/Now redeemable/i.test(row)&&!expiryDate)continue;
   const kind=page.title.endsWith('Charms')?'Charm':page.title.endsWith('Badges')?'Badge':'Banner';
   const file=row.match(/\[\[File:([^|\]]+)/i)?.[1];
   entries.push({code,reward:`${name} ${kind}`,expiryDate,expiryText:expiryDate?`${/\bbefore\b/i.test(clause)?'before':'until'} ${last[2]} ${last[1]}, ${last[3]}`:null,imageFile:file&&file!=='.png'?`File:${file}`:null,evidenceYear:year?+year:null,currentAvailability:/Now redeemable/i.test(row),source:'wiki',sourceType:'official_wiki',sourceUrl:`https://deadbydaylight.wiki.gg/wiki/${encodeURIComponent(page.title.replaceAll(' ','_'))}`,revisionId:rev.revid,revisionAt:rev.timestamp,evidence:clean(m[0]),page:page.title});
  }
 }
 return entries;
}
// wiki.gg documents REST and Action API access for transparent, rate-limited
// clients: https://support.wiki.gg/wiki/Automation_policy
export const REST_ENDPOINT='https://deadbydaylight.wiki.gg/rest.php/v1/page/';
export const USER_AGENT='SanLean-Codes/2.1 (+https://sanlean.com.ar/codigos/)';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const retryable=new Set([429,502,503,504]);
async function request(url,fetcher,sleep){
 for(let attempt=0;attempt<2;attempt++){
  let r;
  try{r=await fetcher(url,{signal:AbortSignal.timeout(12000),headers:{'User-Agent':USER_AGENT,Accept:'application/json'}});}
  catch(error){if(attempt===0){await sleep(1000);continue;}throw error;}
  if(r.ok)return r.json();
  const error=Object.assign(Error(`Wiki HTTP ${r.status}`),{status:r.status});
  if(attempt!==0||!retryable.has(r.status))throw error;
  const header=r.headers?.get('Retry-After');
  const wait=header?(Number.isFinite(Number(header))?Number(header)*1000:Math.max(0,Date.parse(header)-Date.now())):(r.status===429?5000:1000);
  if(!Number.isFinite(wait)||wait>10000)throw error;
  await sleep(Math.max(1000,wait));
 }
}
async function action(params,fetcher,sleep){
 const url=new URL(ENDPOINT);
 url.search=new URLSearchParams({action:'query',format:'json',formatversion:'2',...params});
 const result=await request(url,fetcher,sleep);
 if(result.error||!result.query)throw Error(result.error?.info||'Wiki: respuesta Action API incompleta');
 return result.query;
}
async function restPage(title,metadataOnly,fetcher,sleep){
 const key=encodeURIComponent(title.replaceAll(' ','_'));
 const result=await request(new URL(REST_ENDPOINT+key+(metadataOnly?'/bare':'')),fetcher,sleep);
 if(result.title!==title||!Number.isSafeInteger(result.latest?.id)||!Number.isFinite(Date.parse(result.latest?.timestamp))||(!metadataOnly&&(result.content_model!=='wikitext'||typeof result.source!=='string')))throw Error(`Wiki: página REST incompleta: ${title}`);
 return {title,revisions:[{revid:result.latest.id,timestamp:result.latest.timestamp,slots:{main:{content:result.source}}}]};
}
export async function collect({mode='daily',state={},candidates=[],fetcher=fetch,sleep=delay}={}){
 const watched=[...new Set([...PAGES,...Object.keys(state.pages||{})])].slice(0,25);
 const pages={...(state.pages||{})};
 let pagesRefreshed=0, fetched=0;
 for(const title of watched){
  const cached=pages[title], canReuse=mode==='fast'&&state.version===6&&Array.isArray(cached?.entries);
  let page=await restPage(title,canReuse,fetcher,sleep);fetched++;
  if(canReuse&&cached.revisionId===page.revisions[0].revid)continue;
  if(canReuse){page=await restPage(title,false,fetcher,sleep);fetched++;}
  pages[title]={revisionId:page.revisions[0].revid,entries:parsePage(page)};
  pagesRefreshed++;
 }

 const candidateSearch={...(state.candidateSearch||{})};
 const candidateCodes=new Set(candidates.slice(0,20));
 const extraRead=new Set(watched);
 let candidateLookupError=null, imageLookupError=null, actionDenied=false;
 if(mode!=='fast')for(const code of candidateCodes){
  try{
   const found=await action({list:'search',srsearch:`"${code}"`,srlimit:'3'},fetcher,sleep);
   if(!Array.isArray(found.search))throw Error('Wiki: búsqueda incompleta');
   for(const {title} of found.search){
    if(typeof title!=='string'||extraRead.has(title))continue;
    extraRead.add(title);
    const page=await restPage(title,false,fetcher,sleep);fetched++;
    const parsed=parsePage(page).filter(e=>candidateCodes.has(e.code));
    if(parsed.length)pages[title]={revisionId:page.revisions[0].revid,entries:parsed};
   }
   candidateSearch[code]=found.search.map(p=>p.title);
  }catch(error){candidateLookupError=String(error?.message||error);actionDenied=[403,429].includes(error?.status);break;}
 }

 let entries=Object.values(pages).flatMap(p=>p.entries);
 const images={...(state.images||{})};
 const files=[...new Set(entries.map(e=>e.imageFile).filter(Boolean))];
 const missing=files.filter(f=>mode!=='fast'||!Object.hasOwn(images,f));
 if(!actionDenied)for(let i=0;i<missing.length;i+=50){
  try{
   const result=await action({prop:'imageinfo',iiprop:'url',titles:missing.slice(i,i+50).join('|')},fetcher,sleep);
   if(!Array.isArray(result.pages))throw Error('Wiki: respuesta de imágenes incompleta');
   for(const p of result.pages)images[p.title]=p.imageinfo?.[0]?.url||null;
   for(const n of result.normalized||[])images[n.from]=images[n.to]||null;
  }catch(error){imageLookupError=String(error?.message||error);break;}
 }
 entries=entries.map(e=>({...e,imageUrl:images[e.imageFile]||null}));
 // Optional image lookup must not hide a code confirmed by the templates.
 const reasons=candidateLookupError?['Búsqueda de candidatos incompleta: '+candidateLookupError]:[];
 return {entries,complete:!candidateLookupError,reasons,metrics:{pagesChecked:watched.length,pagesRefreshed,wikiPageTransport:'rest',candidateLookupError,imageLookupError},fetched,state:{version:6,pages,images,candidateSearch}};
}
