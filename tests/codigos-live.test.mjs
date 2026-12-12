import test from 'node:test';
import assert from 'node:assert/strict';
import {DID} from '../codigos/bluesky-official.mjs';
import {appendLiveCodes,loadLiveCodes} from '../codigos/live-codes.mjs';
import {enrichCode} from '../codigos/model.mjs';
const now=Date.parse('2026-12-12T01:00:00Z');
const empty={schemaVersion:1,updatedAt:'2026-12-09T04:59:02.965Z',codes:[]};
const promo={post:{author:{did:DID,handle:'deadbydaylight.com'},uri:`at://${DID}/app.bsky.feed.post/3n4fxvugmwu2p`,
 record:{$type:'app.bsky.feed.post',text:'Enter the code SCOOBY in the in-game Store before January 11th to celebrate the launch of the Scooby-Doo! Collection with these two Charms.',createdAt:'2026-12-11T18:00:28.944Z'},
 embed:{$type:'app.bsky.embed.images#view',images:[{fullsize:'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:rrbpnmgc4i2nn6naohkdsbhj/bafkreigyl4pil7amvo5ngkqatiga5wp3hfn7pc62zbymhsvqa4kcfpmz4i',alt:"A banner showcasing Scooby Snack Charm and Scooby's Collar Tag Charm. Text reads 'Use Code: SCOOBY'"}]}}};
test('SCOOBY aparece con la imagen y la fuente oficial sin esperar el catálogo',async()=>{
 const data=await loadLiveCodes(empty,async url=>{
  assert.equal(url.hostname,'public.api.bsky.app');
  assert.equal(url.searchParams.get('actor'),DID);
  return {ok:true,json:async()=>({feed:[promo]})};
 },now);
 assert.equal(data.codes[0].code,'SCOOBY');
 assert.equal(data.codes[0].sourceUrl,'https://bsky.app/profile/deadbydaylight.com/post/3n4fxvugmwu2p');
 assert.match(enrichCode(data.codes[0]).images[0].url,/cdn\.bsky\.app/);
 assert.match(data.codes[0].expiryUpperBound,/^2027-01-/);
 assert.equal(empty.codes.length,0);
});
test('No duplica, reactiva ni confía en otra cuenta',()=>{
 const old={...empty,codes:[{code:'SCOOBY',status:'expired'}]};
 assert.strictEqual(appendLiveCodes(old,[promo],now),old);
 assert.strictEqual(appendLiveCodes(empty,[{...promo,reason:{}},{post:{...promo.post,author:{...promo.post.author,did:'did:plc:falso'}}}],now),empty);
 assert.strictEqual(appendLiveCodes(empty,[promo],Date.parse('2027-01-12T20:00:00Z')),empty);
});
test('Un problema del feed no modifica el catálogo persistente',async()=>{
 await assert.rejects(loadLiveCodes(empty,async()=>({ok:false,status:503}),now),/HTTP 503/);
 assert.deepEqual(empty.codes,[]);
});
