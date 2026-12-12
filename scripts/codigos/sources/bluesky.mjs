import {readImageText} from '../image-ocr.mjs';
import {inspectImages,IMAGE_WINDOW_DAYS} from '../image-inspection.mjs';
import {ACCOUNT,DID,ENDPOINT,officialPost} from '../../../codigos/bluesky-official.mjs';
export {ACCOUNT,DID,ENDPOINT,officialPost};
async function json(url, fetcher) {
  let last;
  for (let attempt=0; attempt<3; attempt++) {
    try {
      const response=await fetcher(url,{signal:AbortSignal.timeout(20000),headers:{Accept:'application/json','User-Agent':'SanLean-Codes-Lab/1.0'}});
      if (!response.ok) throw new Error(`Bluesky HTTP ${response.status}`);
      return await response.json();
    } catch(error) {last=error;if(attempt<2)await new Promise(r=>setTimeout(r,1000*(attempt+1)));}
  }
  throw last;
}
export async function collect({since,fetcher=fetch,maxPages=12,mode,catalog=[],state={},imageReader=readImageText,now=new Date().toISOString(),imageBudget}={}) {
  const profile=await json(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${ACCOUNT}`,fetcher);
  if(profile.did!==DID || profile.handle!==ACCOUNT)throw new Error('La identidad oficial de Bluesky no coincide; actualización cancelada.');
  const posts=new Map();let cursor;let fetched=0;const warnings=[];
  const recent=new Date(Date.parse(now)-IMAGE_WINDOW_DAYS*86400000).toISOString();
  const querySince=since&&since<recent?since:recent;
  async function finish(){
    const missingPending=(state.pendingPosts||[]).filter(p=>!posts.has(p.uri)).map(p=>p.uri);
    for(let i=0;i<missingPending.length;i+=25){
      const uris=missingPending.slice(i,i+25),u=new URL('https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts');for(const uri of uris)u.searchParams.append('uris',uri);
      const d=await json(u,fetcher);if(!Array.isArray(d.posts))throw Error('No se pudo verificar backlog visual');
      for(const uri of uris){const p=officialPost({post:d.posts.find(p=>p.uri===uri)});if(!p)throw Error('Publicación pendiente no verificable: '+uri);posts.set(uri,p);}
      fetched+=d.posts.length;
    }
    if(mode==='daily'){
      const uris=[...new Set(catalog.filter(c=>c.status==='active'&&c.source==='bluesky'&&c.rawPostUri).map(c=>c.rawPostUri))];
      for(let i=0;i<uris.length;i+=25){const u=new URL('https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts');for(const uri of uris.slice(i,i+25))u.searchParams.append('uris',uri);const d=await json(u,fetcher);if(!Array.isArray(d.posts))throw Error('Respuesta inválida al conciliar posts activos');if(uris.slice(i,i+25).some(uri=>!d.posts.some(p=>p.uri===uri)))warnings.push('Faltan publicaciones al reconciliar catálogo');fetched+=d.posts.length;for(const raw of d.posts){const p=officialPost({post:raw});if(p)posts.set(p.uri,p);}}
    }
    const inspection=await inspectImages([...posts.values()],{state,mode,now,imageReader,fetcher,...(imageBudget!==undefined?{budget:imageBudget}:{})});
    if(inspection.posts.some(p=>p.unsupportedMedia&&p.publishedAt>=recent))warnings.push('Formato de adjunto no soportado');
    if(!fetched)warnings.push('Feed vacío inesperado para la cuenta oficial');
    if(process.env.CODE_OCR_AVAILABLE==='false')warnings.push('OCR no disponible en el runner');
    const complete=inspection.complete&&!warnings.length;
    return {posts:inspection.posts,fetched,complete,reasons:[...warnings,...inspection.reasons],metrics:inspection.metrics,imageEvidence:inspection.evidence,
      imageScanned:inspection.metrics.imagesScanned,imageScanErrors:inspection.metrics.imageScanErrors,imageCodesFound:inspection.metrics.imageCodesFound,lastImageError:inspection.metrics.lastImageError||null,state:inspection.state};
  }

  for(let page=0;page<maxPages;page++) {
    const url=new URL(ENDPOINT);url.search=new URLSearchParams({actor:DID,limit:'100',filter:'posts_no_replies',...(cursor?{cursor}:{})});
    const data=await json(url,fetcher);
    if(!Array.isArray(data.feed))throw new Error('Respuesta inválida de Bluesky');
    fetched+=data.feed.length;let dated=[];
    for(const item of data.feed){const p=officialPost(item);if(!p){if(!item.reason)warnings.push('Publicación recibida sin identidad o estructura verificable');continue;}dated.push(Date.parse(p.publishedAt));if(p.publishedAt>=querySince)posts.set(p.uri,p);}
    if(!data.cursor || (dated.length && Math.max(...dated)<Date.parse(querySince)))return finish();
    if(typeof data.cursor!=='string'||data.cursor===cursor)throw new Error('Cursor repetido; consulta incompleta');
    cursor=data.cursor;
  }
  throw new Error('Se alcanzó el límite de páginas sin completar la ventana; no se escribieron datos.');
}
