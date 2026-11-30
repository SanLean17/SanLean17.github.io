import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const CDN_PREFIX='https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:rrbpnmgc4i2nn6naohkdsbhj/';
export const OCR_VERSION=2;
export function officialImageUrl(url){
 if(typeof url!=='string'||!url.startsWith(CDN_PREFIX))return false;
 try{const u=new URL(url);return u.protocol==='https:'&&u.hostname==='cdn.bsky.app'&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/[a-z0-9/_:.-]+$/i.test(u.pathname);}catch{return false;}
}
export function ocrCandidates(text=''){
 return [...new Set([...text.matchAll(/\b(?:use|enter|redeem|usar|ingresar|canjear)\s+(?:the\s+|el\s+)?(?:promo\s+)?(?:code|c[oó]digo)\s*[:=\-]?\s*["“']?([A-Z0-9][A-Z0-9_-]{2,63})\b/gi)].map(m=>m[1].toUpperCase()).filter(c=>!['THE','CODE','STORE','NOW','AND'].includes(c)))];
}
export function parseTSV(tsv){
 const words=tsv.split(/\r?\n/).slice(1).map(line=>line.split('\t')).filter(c=>c[0]==='5'&&c[11]?.trim()).map(c=>({text:c.slice(11).join('\t').trim(),confidence:Number(c[10])}));
 return {text:words.map(w=>w.text).join(' ').slice(0,4000),words};
}
export function assessOCR(passes){
 const candidates=[...new Set(passes.flatMap(p=>ocrCandidates(p.text)))];
 const reliableCandidates=candidates.filter(code=>passes.length>=2&&passes.every(p=>{
  if(!ocrCandidates(p.text).includes(code))return false;
  const i=p.words.findIndex(w=>w.text.replace(/^[^A-Z0-9]+|[^A-Z0-9_-]+$/gi,'').toUpperCase()===code);
  return i>=2&&p.words.slice(Math.max(0,i-3),i+1).every(w=>Number.isFinite(w.confidence)&&w.confidence>=85);
 }));
 return {text:[...new Set(passes.map(p=>p.text))].join('\n').slice(0,8000),candidates,reliableCandidates,passes:passes.map(p=>({text:p.text,codeConfidence:Object.fromEntries(candidates.map(c=>[c,p.words.find(w=>w.text.replace(/^[^A-Z0-9]+|[^A-Z0-9_-]+$/gi,'').toUpperCase()===c)?.confidence??null]))}))};
}
export function runOCR(bytes){
 const passes=[11,6].map(psm=>{
  const result=spawnSync(process.env.TESSERACT_PATH||'tesseract',['stdin','stdout','--psm',String(psm),'-l','eng','tsv'],{input:bytes,encoding:'utf8',timeout:8000,maxBuffer:250000});
  if(result.error)throw result.error;
  if(result.status!==0)throw Error('Tesseract devolvió estado '+result.status);
  if(!result.stdout.startsWith('level\t'))throw Error('Respuesta TSV de OCR inválida');
  return {...parseTSV(result.stdout),psm};
 });
 return assessOCR(passes);
}
export async function readImageText(url,{fetcher=fetch,recognizer=runOCR}={}){
 if(!officialImageUrl(url))throw Error('Imagen ajena al CDN oficial autorizado');
 const response=await fetcher(url,{signal:AbortSignal.timeout(12000),redirect:'error',headers:{Accept:'image/jpeg,image/png,image/webp'}});
 if(!response.ok)throw Error('No se pudo leer imagen oficial: HTTP '+response.status);
 const mime=response.headers?.get?.('content-type')||'';
 if(!/image\/(?:jpeg|png|webp)/i.test(mime))throw Error('Formato de imagen no admitido');
 if(Number(response.headers?.get?.('content-length'))>5_000_000)throw Error('Imagen demasiado grande');
 const chunks=[];let size=0;
 for await(const chunk of response.body){size+=chunk.length;if(size>5_000_000)throw Error('Imagen demasiado grande');chunks.push(chunk);}
 const bytes=Buffer.concat(chunks);if(!bytes.length)throw Error('Imagen vacía');
 const result=await recognizer(bytes);
 return {...result,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,version:OCR_VERSION};
}
