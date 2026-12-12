import {DID,ENDPOINT,officialPost} from './bluesky-official.mjs';
import {classify} from './official-detector.mjs';

const MAX_AGE_MS=7*86400000;

export function appendLiveCodes(catalog,feed,now=Date.now()){
 if(catalog?.schemaVersion!==1||!Array.isArray(catalog.codes)||!Array.isArray(feed))return catalog;
 const posts=feed.slice(0,40).map(officialPost).filter(p=>p&&Date.parse(p.publishedAt)>now-MAX_AGE_MS&&Date.parse(p.publishedAt)<=now)
  .sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
 const known=new Set(catalog.codes.map(c=>String(c.code||'').normalize('NFKC').trim().toUpperCase()));
 const dismissed=new Set();
 const additions=[];
 for(const post of posts){
  const result=classify(post);
  if(result.expired){dismissed.add(result.code);continue;}
  if(result.classification!=='CONFIRMED'||known.has(result.code)||dismissed.has(result.code))continue;
  const until=Date.parse(result.expiresAt||result.expiryUpperBound);
  if(!Number.isFinite(until)||until<=now)continue;
  known.add(result.code);
  additions.push({code:result.code,reward:result.reward,status:'active',official:true,confidence:'CONFIRMED',
   source:post.source,sourceType:post.sourceType,sourceAccount:post.sourceAccount,sourceUrl:post.sourceUrl,
   publishedAt:post.publishedAt,expiresAt:result.expiresAt,expiryText:result.expiryText,
   expiryPrecision:result.expiryPrecision,expiryUpperBound:result.expiryUpperBound,
   expiryYearInferred:result.expiryYearInferred,images:post.images.slice(0,4).map(img=>({...img,sourceType:post.sourceType,sourceUrl:post.sourceUrl}))});
 }
 return additions.length?{...catalog,codes:[...additions,...catalog.codes]}:catalog;
}

export async function loadLiveCodes(catalog,fetcher=fetch,now=Date.now()){
 const url=new URL(ENDPOINT);
 url.search=new URLSearchParams({actor:DID,limit:'40',filter:'posts_no_replies'});
 const response=await fetcher(url,{signal:AbortSignal.timeout(7000),headers:{Accept:'application/json'},credentials:'omit'});
 if(!response.ok)throw Error(`Bluesky HTTP ${response.status}`);
 return appendLiveCodes(catalog,(await response.json()).feed,now);
}
