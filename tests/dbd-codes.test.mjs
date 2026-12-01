import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {classify,expiryFrom,statusAt} from '../scripts/codigos/detector.mjs';
import {mergeCodes} from '../scripts/codigos/catalog.mjs';
import {officialPost,collect,ACCOUNT,DID} from '../scripts/codigos/sources/bluesky.mjs';
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/codigos/official-feed.json',import.meta.url),'utf8'));
const posts=fixture.map(officialPost).filter(Boolean);
const post=text=>({...posts[0],text,publishedAt:'2026-09-10T15:00:00.000Z'});
const empty={codes:[]},review={items:[]},now='2026-10-25T20:00:00.000Z';
test('real official announcements: twelve confirmed and one ambiguous publication',()=>{
 const results=posts.map(classify);assert.equal(results.filter(r=>r.classification==='CONFIRMED').length,12);assert.equal(results.filter(r=>r.classification==='REVIEW').length,1);
 const star=results.find(r=>r.code==='STARSGUIDE');assert.equal(star.reward,'Stardotter Banner');assert.equal(star.expiresAt,'2026-10-10T15:00:00.000Z');
 const road=results.find(r=>r.code==='ROADTRIP');assert.equal(road.reward,'Dark Bomber');assert.equal(road.expiresAt,null);assert.equal(road.expiryText,'until October 2027');
 assert.equal(results.find(r=>r.code==='DIABLO').classification,'CONFIRMED');
});
test('collection headlines and cosmetics are not codes',()=>{
 for(const text of ['DIABLO COLLECTION AVAILABLE NOW','Everything that lives is designed to end... Gear up as 2B with the NieR Collection available tomorrow.','NEW UPDATE AVAILABLE NOW'])assert.equal(classify(post(text)).classification,'REJECTED');
});
test('Spanish, quotes and lowercase normalization',()=>{
 const r=classify(post('Usá el código "prueba2026" para obtener 300 puntos hasta el 10 de octubre de 2026.'));assert.equal(r.code,'PRUEBA2026');assert.equal(r.reward,'300 puntos');assert.equal(r.expiresAt,null);
});
test('uncertain, multiple, future and negative claims require review',()=>{
 for(const text of ['New code SOMETHING soon!','Use code FIRSTCODE and SECONDCODE in the Store','Do not use code EXAMPLE in the Store','For example, use code EXAMPLE in the Store'])assert.equal(classify(post(text)).classification,'REVIEW');
});
test('source spoof, repost and embedded foreign content cannot publish',()=>{
 assert.equal(officialPost(fixture[0]).sourceType,'official_direct');
 const item=structuredClone(fixture[0]);item.post.author.did='did:plc:impostor';assert.equal(officialPost(item),null);
 assert.equal(officialPost({...fixture[0],reason:{}}),null);
 assert.equal(classify({...post('Use code DIABLO'),sourceDid:'fake'}).classification,'REJECTED');
 const quoted=structuredClone(fixture[0]);quoted.post.record.text='Look at this';quoted.post.record.embed={record:{text:'Use code FAKECODE'}};assert.equal(classify(officialPost(quoted)).classification,'REJECTED');
});
test('official image alt can confirm a code absent from publication text',()=>{
 const sample={...post('New reward in the Fog.'),images:[{url:posts[0].images[0].url,alt:'Dead by Daylight graphic reads USE CODE: AUTOTEST2026'}]};
 const result=classify(sample);
 assert.equal(result.classification,'CONFIRMED');
 assert.equal(result.code,'AUTOTEST2026');
 const negative=classify({...sample,images:[{...sample.images[0],alt:'DO NOT USE CODE: AUTOTEST2026'}]});
 assert.equal(negative.classification,'REVIEW');
 const ambiguous=classify({...sample,images:[{...sample.images[0],alt:'USE CODE FIRST2026 and SECOND2026'}]});
 assert.equal(ambiguous.classification,'REVIEW');
});
test('official image OCR is bounded, evidence-based, cached and enters catalog automatically',async()=>{
 const raw=structuredClone(fixture[0]),timestamp='2026-11-30T18:00:00Z';
 raw.post.record.text='A gift is on the horizon.';
 raw.post.record.createdAt=timestamp;
 raw.post.embed.images=[{fullsize:posts[0].images[0].url,alt:''}];
 let recognized=0;
 const fetcher=async url=>({ok:true,json:async()=>String(url).includes('getProfile')?{did:DID,handle:ACCOUNT}:{feed:[raw]}});
 const scan=()=>{recognized++;return {text:'USE CODE: AUTOTESTGRAPHIC2026',reliableCandidates:['AUTOTESTGRAPHIC2026']};};
 const first=await collect({fetcher,mode:'fast',now:'2026-11-30T19:00:00Z',since:'2026-11-29T19:00:00Z',imageReader:scan});
 assert.equal(recognized,1);
 assert.equal(first.imageCodesFound,1);
 assert.equal(first.imageScanErrors,0);
 assert.equal(classify(first.posts[0]).code,'AUTOTESTGRAPHIC2026');
 const merged=mergeCodes(empty,review,first.posts,'2026-11-30T19:00:00Z');
 const item=merged.catalog.codes.find(c=>c.code==='AUTOTESTGRAPHIC2026');
 assert.ok(item);
 assert.equal(item.sourceType,'official_direct');
 assert.ok(item.imageUrl.includes('/img/feed_fullsize/'));
 const second=await collect({fetcher,mode:'fast',now:'2026-11-30T19:00:00Z',since:'2026-11-29T19:00:00Z',state:first.state,imageReader:()=>{throw Error('Should not rescan cached image');}});
 assert.equal(second.imageScanned,0);
 assert.equal(classify(second.posts[0]).code,'AUTOTESTGRAPHIC2026');
});
test('only exact official timestamps automatically expire; missing and partial dates stay active',()=>{
 assert.equal(statusAt({expiresAt:null},'2030-01-01T00:00:00Z'),'active');
 const partial=expiryFrom('until October 2027','2026-09-01');assert.equal(statusAt(partial,'2028-01-01'),'active');
 const timed=expiryFrom('before October 10th, 11AM ET','2026-09-10');assert.equal(statusAt(timed,'2026-10-10T15:00:01Z'),'expired');assert.equal(statusAt(timed,'2026-10-10T15:00:00Z'),'expired');
 assert.equal(expiryFrom('before February 30th, 11AM ET','2026-01-01').expiresAt,null);
 assert.equal(expiryFrom('until January 10th, 11AM ET','2026-01-01').expiresAt,'2026-01-10T16:00:00.000Z');
});
test('merge is idempotent, preserves history and deduplicates official sources',()=>{
 const first=mergeCodes(empty,review,posts,now);assert.equal(first.catalog.codes.length,12);assert.equal(first.review.items.length,1);
 const second=mergeCodes(first.catalog,first.review,posts,'2026-10-25T21:00:00.000Z');assert.equal(second.changed,false);
 const sample=posts.find(p=>classify(p).code==='ROADTRIP');const newer={...sample,id:'newpost',uri:sample.uri+'new',sourceUrl:sample.sourceUrl+'new',publishedAt:'2026-10-25T19:00:00.000Z'};
 const merged=mergeCodes(first.catalog,first.review,[newer],now);assert.equal(merged.catalog.codes.length,12);assert.equal(merged.catalog.codes.find(c=>c.code==='ROADTRIP').sources.length,2);
 const absent=mergeCodes(first.catalog,first.review,[],now);assert.equal(absent.changed,false);
});
test('network adapter checks identity and pagination before returning anything',async()=>{
 await assert.rejects(collect({fetcher:async()=>({ok:true,json:async()=>({did:'wrong',handle:ACCOUNT})})}),/identidad/);
 let n=0;const r=await collect({since:'2026-01-01',fetcher:async()=>({ok:true,json:async()=>++n===1?{did:DID,handle:ACCOUNT}:{feed:fixture}})});assert.equal(r.posts.length,13);
});
import {expiryLabel,officialImage} from '../codigos/presentation.mjs';
test('Spanish dates preserve month precision and omit unknown deadlines',()=>{
 assert.equal(expiryLabel({expiryText:'before November 25',expiryPrecision:'day',publishedAt:'2026-10-24'}),'25 de noviembre de 2026');
 assert.equal(expiryLabel({expiryText:'before January 1st',expiryPrecision:'day',publishedAt:'2026-11-30',expiryDate:'2027-01-01',expiresAt:'2027-01-01T00:00:00Z',expiryPolicy:'before-calendar-date-UTC'}),'1 de enero de 2027');
 assert.equal(expiryLabel({expiryText:'until October 2027',expiryPrecision:'month',publishedAt:'2026-09-21'}),'octubre de 2027');
 assert.equal(expiryLabel({expiresAt:'2026-10-10T15:00:00Z'}),'10 de octubre de 2026');
 assert.equal(expiryLabel({expiresAt:null}),null);
});
test('images accompany confirmed codes only and survive image-less follow-ups',()=>{
 const r=mergeCodes(empty,review,posts,now);assert.equal(r.stats.imagesFound,12);
 for(const c of r.catalog.codes){assert.ok(officialImage(c.imageUrl));assert.equal(c.imageSourceUrl,c.sourceUrl);assert.ok(c.imageAlt.includes(c.code));}
 const unrelated=post('DIABLO COLLECTION AVAILABLE NOW');unrelated.images=[{url:posts[0].images[0].url}];assert.equal(mergeCodes(empty,review,[unrelated],now).catalog.codes.length,0);
 const source=posts.find(p=>classify(p).code==='ROADTRIP');const later={...source,uri:source.uri+'later',sourceUrl:source.sourceUrl+'later',publishedAt:'2026-10-25T19:00:00Z',images:[]};
 const c=mergeCodes(r.catalog,r.review,[later],now).catalog.codes.find(c=>c.code==='ROADTRIP');assert.equal(c.imageSourceUrl,source.sourceUrl);
 assert.equal(officialImage('https://cdn.bsky.app.evil.test/image.png'),false);assert.equal(officialImage('javascript:alert(1)'),false);
});
test('verified image reward survives subsequent automatic refresh',()=>{
 const first=mergeCodes(empty,review,posts,now);const c=first.catalog.codes.find(c=>c.code==='DIABLO');c.rewardEvidence={sourcePostUri:c.rawPostUri,reward:'Tristram Ruins Banner + Horadric Cube Badge'};c.reward=c.rewardEvidence.reward;
 const next=mergeCodes(first.catalog,first.review,posts,now);assert.equal(next.catalog.codes.find(c=>c.code==='DIABLO').reward,c.reward);assert.equal(next.changed,false);
});
test('curated catalog preserves image-verified deadlines on automatic refresh',()=>{
 const catalog={codes:['ENTITYLOVEFORALL','RAINBOWTOOLS','INTOTHERAINBOW2026','RAINBOWBRIGHT'].map(code=>({code,status:'expired',expiresAt:'2026-08-17T23:59:59.999Z',statusEvidence:{imageUrl:posts[0].images[0].url},sources:[]}))};
 const reviews={items:[]};
 const result=mergeCodes(catalog,reviews,posts,now);
 for(const code of ['ENTITYLOVEFORALL','RAINBOWTOOLS','INTOTHERAINBOW2026','RAINBOWBRIGHT']){const c=result.catalog.codes.find(c=>c.code===code);assert.equal(c.status,'expired');assert.equal(expiryLabel(c),'17 de agosto de 2026');assert.ok(c.statusEvidence.imageUrl);}
});
test('manual review candidates survive a meaningful automatic update',()=>{
 const previousReview={items:[],manualCandidates:[{code:'BPFFM2026',confidence:'REVIEW'}]};
 const result=mergeCodes(empty,previousReview,posts,now);assert.deepEqual(result.review.manualCandidates,previousReview.manualCandidates);
});
