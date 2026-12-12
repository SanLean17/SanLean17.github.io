import {loadLiveCodes} from './live-codes.mjs';
import {createGallery} from './gallery.mjs';
import {enrichCode,compareCodes,reconcileCodeStatuses} from './model.mjs?v=20261125-availability-review';
import {setupLightbox} from './lightbox.mjs';
import {setupArchive} from './archive.mjs';
import {expiryLabel} from './presentation.mjs?v=20261130-calendar-label';
const $=id=>document.getElementById(id);
const raw='https://raw.githubusercontent.com/SanLean17/SanLean17.github.io/';
let revision=null;
const production=['sanlean.com.ar','www.sanlean.com.ar','sanlean17.github.io'].includes(location.hostname);
const debug=new URLSearchParams(location.search).get('debug')==='1';
const official=/^https:\/\/bsky\.app\/profile\/deadbydaylight\.com\/post\/[a-z0-9]+$/i;
const imageFailures=new Set();
function logImageFailure(code){imageFailures.add(code);console.warn('image unavailable',code);if(debug){const log=$('codes-image-log')||element('pre',undefined);log.id='codes-image-log';log.textContent=[...imageFailures].map(c=>`image unavailable: ${c}`).join('\n');$('codes-debug').append(log);}}
const lightbox=setupLightbox();
const wikiOfficial=url=>{try{const u=new URL(url);return u.protocol==='https:'&&u.hostname==='deadbydaylight.wiki.gg'&&u.pathname.startsWith('/wiki/');}catch{return false;}};
const date=value=>new Intl.DateTimeFormat('es-AR',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value));
async function json(url){const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json();}
function element(tag,text,className){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
function card(c){
 const article=element('article',undefined,'tier-board code-card');article.dataset.status=c.status;
 const images=c.images||[];
 const hasImage=images.length>0; let failedImages=0; if(!hasImage)article.classList.add('code-card-text');
 const compactHeading=()=>{const top=element('div',undefined,'code-topline');top.append(element('span',c.status==='active'?'ACTIVO':'FINALIZADO','code-state'),element('span','CÓDIGO DE RECOMPENSA','code-kind'));heading.replaceChildren(top,element('h3',c.code));};
 const media=hasImage?createGallery({images:c.status==='active'?images:images.slice(0,1),code:c.code,swipe:c.status==='active',onFailure:()=>{logImageFailure(c.code);failedImages++;if(failedImages>=(c.status==='active'?images.length:1)){article.classList.add('code-card-text');media?.remove();compactHeading();caption.hidden=false;dl.querySelector('dt')?.replaceChildren(document.createTextNode('Recompensa:'));}},...(c.status==='active'?{onOpen:(index,button)=>{lightbox.open(images,index,button,c.code);window.sanleanTrack?.('code_image_open',{code:c.code,image_index:index+1,image_count:images.length});}}:{})}).root:null;
 const content=element('div',undefined,'code-content'),heading=element('div',undefined,'code-heading');
 if(hasImage)heading.append(element('h3',c.code),element('span',c.status==='active'?'ACTIVO':'FINALIZADO','code-state'));
 else compactHeading();
 const dl=element('dl');const field=(label,value)=>{dl.append(element('dt',label));if(!hasImage)dl.append(document.createTextNode(' '));dl.append(element('dd',value));};
 const reward=c.reward||'Consultá la fuente del código.';
 field(hasImage?'RECOMPENSA':'Recompensa:',reward);
 const expiry=expiryLabel(c);if(expiry)field(hasImage?(c.status==='expired'?'FINALIZÓ':'DISPONIBLE HASTA'):(c.status==='expired'?'Finalizó:':'Vence:'),expiry);
 const actions=element('div',undefined,'code-actions');const button=element('button',c.status==='active'?'COPIAR CÓDIGO':'NO DISPONIBLE','tier-tab active');button.type='button';button.disabled=c.status!=='active';button.setAttribute('aria-label',`${c.status==='active'?'Copiar':'No disponible:'} ${c.code}`);
 const feedback=element('span',undefined,'code-feedback');feedback.setAttribute('role','status');let timer;
 button.addEventListener('click',async()=>{clearTimeout(timer);try{await navigator.clipboard.writeText(c.code);window.sanleanTrack?.('code_copy',{code:c.code,status:c.status,source_type:c.sourceType});button.textContent='COPIADO';feedback.textContent=`${c.code} copiado`;}catch{button.textContent='NO SE PUDO COPIAR';feedback.textContent='Seleccioná el código y copialo manualmente.';}timer=setTimeout(()=>{button.textContent='COPIAR CÓDIGO';feedback.textContent='';},2000);});
 // Una lista comunitaria no es una publicación oficial: nunca etiquetarla como tal.
 const publication=c.sourceType==='nightlight'
  ? (typeof c.officialPublicationUrl==='string'&&official.test(c.officialPublicationUrl)?c.officialPublicationUrl:null)
  : c.sourceUrl;
 let link=null;
 if(publication){
  link=element('a',c.sourceType==='official_wiki'?'VER EN DBD WIKI':'VER PUBLICACIÓN OFICIAL','code-source');
  link.href=publication;link.target='_blank';link.rel='noopener noreferrer';
  link.addEventListener('click',()=>window.sanleanTrack?.('code_source_click',{code:c.code,source_type:c.sourceType,source_host:new URL(publication).hostname}));
 }
 const caption=element('span','Sin imagen disponible','code-missing-image');caption.hidden=hasImage;
 const sourceInfo=element('div',undefined,'code-source-info');sourceInfo.append(caption);if(link)sourceInfo.append(link);
 if(c.status==='active')actions.append(button,feedback);actions.append(sourceInfo);
  content.append(heading,dl,actions);if(media)article.append(media);article.append(content);return article;
}
function render(data){
 if(data.schemaVersion!==1||!Array.isArray(data.codes))throw Error('Catálogo inválido');
 const candidates=data.codes.map(c=>({...c,code:String(c.code||'').normalize('NFKC').trim().toUpperCase()})).filter(c=>((c.official===true&&['CONFIRMED','REVIEW'].includes(c.confidence)&&(c.sourceAccount==='deadbydaylight.com'||c.sourceType==='official_wiki'))||(c.sourceType==='nightlight'&&c.confidence==='COMMUNITY_VERIFIED'&&c.official===false))&&/^[A-Z0-9_-]{3,64}$/.test(c.code)&&(official.test(c.sourceUrl)||c.sourceType==='official_wiki'&&wikiOfficial(c.sourceUrl)||c.sourceType==='nightlight'&&c.sourceUrl==='https://nightlight.gg/codes')&&(Number.isFinite(Date.parse(c.publishedAt))||Number.isFinite(Date.parse(c.detectedAt))));
 // Una sola tarjeta por código: prevalecen sus recompensas/imágenes existentes,
 // y los vencimientos se recalculan con la evidencia del catálogo habilitado.
 const unique=reconcileCodeStatuses(candidates).map(enrichCode);
 const permanent=unique.filter(c=>c.status==='active'&&c.expiryPolicy==='never').sort(compareCodes);
 const active=unique.filter(c=>c.status==='active'&&c.expiryPolicy!=='never').sort(compareCodes);
 const expired=unique.filter(c=>c.confidence!=='REVIEW'&&c.status==='expired'&&(c.sourceType!=='nightlight'||c.trackedWhileActive===true)).sort(compareCodes);
 const activeText=active.filter(c=>c.images.length===0).sort(compareCodes);
 const activeImages=active.filter(c=>c.images.length>0).sort(compareCodes);
 // Cada grupo tiene su propia grilla: las tarjetas con imagen siempre empiezan en la columna 1.
 $('codes-active-text').replaceChildren(...activeText.map(card));
 $('codes-active-images').replaceChildren(...activeImages.map(card));
 $('codes-active-text').hidden=activeText.length===0;
 $('codes-active-images').hidden=activeImages.length===0;
 $('codes-active-empty').hidden=activeText.length+activeImages.length>0;
 for(const [id,list] of [['codes-permanent',permanent],['codes-expired',expired]])$(id).replaceChildren(...(list.length?list.map(card):[element('p','No hay códigos en esta categoría.') ]));

}
async function showDebug(data){
 $('codes-debug').hidden=false;
 const s=data.stats||{};let health=null;
 try{health=await json(production&&revision?`${raw}${revision}/data/codigos-health.json`:'/data/codigos-health.json');}catch{}
 const stale=health?.functionalVersion!==2||health?.functionalResult!=='SUCCESS'||!health?.lastCompleteSuccessAt||Date.now()-Date.parse(health.lastCompleteSuccessAt)>90*60000;
 $('codes-debug-content').textContent=`AUTOMATIZACIÓN\nResultado funcional: ${health?.functionalResult||'Sin acreditar'}\n${stale?'ACTUALIZACIÓN ATRASADA':'ACTUALIZACIÓN CORRECTA'}\nÚltima ejecución programada: ${health?.lastScheduledAt||'Sin registro disponible'}\nÚltimo análisis completo: ${health?.lastCompleteSuccessAt||'Sin registro disponible'}\nÚltimo análisis con alguna fuente correcta: ${health?.lastSuccessAt||'Sin registro disponible'}\nÚltimo cambio de catálogo: ${data.updatedAt}\nFuentes correctas: ${health?.sourcesHealthy??'—'}\nFuentes con error: ${health?.sourcesFailed??'—'}\nModo: ${health?.mode||'—'}\n${Object.entries(health?.sources||{}).map(([id,v])=>`${id}: ${v.lastError||'correcta'} · consulta ${v.lastAttemptAt} · última correcta ${v.lastSuccessAt||'—'} · elementos ${v.itemsFetched}`).join('\n')}\nPosts del último cambio: ${s.postsAnalyzed??'—'}\nConfirmados: ${s.confirmed??'—'} · En revisión: ${s.review??'—'} · Rechazados: ${s.rejected??'—'}`;

}
let loadId=0;
async function load(){
 const id=++loadId;
 $('codes-retry').hidden=true;$('codes-notice').hidden=true;
 try{let data;try{
  if(production){const ref=await json(`https://api.github.com/repos/SanLean17/SanLean17.github.io/git/ref/heads/main?t=${Date.now()}`);if(!/^[a-f0-9]{40}$/.test(ref.object?.sha||''))throw Error('Revisión de catálogo inválida');revision=ref.object.sha;}
  data=await json(production?`${raw}${revision}/data/codigos.json`:'/data/codigos.json');}catch(error){if(!production)throw error;data=await json('/data/codigos.json');$('codes-notice').hidden=false;$('codes-notice').textContent=`No se pudo consultar la actualización más reciente. Mostrando la copia publicada del ${date(data.updatedAt)}; verificá la fuente oficial antes de canjear.`;}
  // Restaurar únicamente los códigos sin imagen que SanLean YA mostraba
  // antes de la auditoría. Copia local estática: no consulta NightLight ni
  // habilita nuevas incorporaciones del catálogo comunitario histórico.
  let previouslyPublished=null;
  try{
   previouslyPublished=await json(production&&revision
    ?`${raw}${revision}/data/codigos-legacy-community.json`
    :'/data/codigos-legacy-community.json');
  }catch(error){
   if(production)try{previouslyPublished=await json('/data/codigos-legacy-community.json');}
   catch(fallbackError){console.warn('No se pudo cargar el archivo de códigos previos',fallbackError);}
  }
  if(previouslyPublished?.schemaVersion===1&&Array.isArray(previouslyPublished.codes)){
   data={...data,codes:[...previouslyPublished.codes,...data.codes]};
  }else{
   $('codes-notice').hidden=false;
   $('codes-notice').textContent+=($('codes-notice').textContent?' ':'')+
    'No se pudieron cargar algunos códigos sin imagen que SanLean mostraba anteriormente.';
  }
  render(data);
  if(production)void loadLiveCodes(data).then(live=>{if(id===loadId&&live!==data)render(live);}).catch(error=>console.warn('Bluesky en vivo no disponible; se conserva el catálogo',error));
  if(debug)await showDebug(data);}
 catch{$('codes-notice').hidden=false;$('codes-notice').textContent='No se pudieron cargar los códigos. Intentá nuevamente en unos minutos.';$('codes-retry').hidden=false;}
}
setupArchive($('codes-expired'));
$('codes-retry').addEventListener('click',load);load();
