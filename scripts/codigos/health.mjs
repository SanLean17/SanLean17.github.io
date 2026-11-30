// Functional coverage is separate from successful HTTP requests or process exit.
export const HEALTH_VERSION=2;
export function sourceCoverage(id,data){
 const rows=id==='bluesky'?data?.posts:data?.entries;
 if(!Array.isArray(rows)||!Number.isFinite(data?.fetched)||data.fetched<0)throw Error('Respuesta de fuente incompleta o inválida');
 const reasons=[...(data.reasons||[])];let complete=data.complete===true;
 if(!complete&&!reasons.length)reasons.push('Fuente no acreditó cobertura completa');
 if(id==='bluesky'){
  const m=data.metrics||{};
  const keys=['imagesDiscovered','imagesEligible','imagesScanned','imagesProcessed','imagesCached','imagesPending','imageScanErrors'];
  if(keys.some(k=>!Number.isInteger(m[k])||m[k]<0)||m.imagesDiscovered<m.imagesEligible||m.imagesEligible!==m.imagesProcessed+m.imagesCached+m.imagesPending||m.imagesScanned!==m.imagesProcessed+m.imageScanErrors){complete=false;reasons.push('Métricas de cobertura visual ausentes o inconsistentes');}
  if(m.imagesPending||m.imageScanErrors){complete=false;reasons.push('Cobertura OCR pendiente');}
 }
 return {complete,reasons:[...new Set(reasons)]};
}
export function functionalResult(sources){
 const values=Object.values(sources),usable=values.filter(s=>s.usable).length;
 return !usable?'FAILURE':values.every(s=>s.complete)?'SUCCESS':'DEGRADED';
}
export function publicationConclusion(health,outcome){
 if(outcome!=='success'||health.functionalResult==='FAILURE')return 'failure';
 return health.functionalResult==='SUCCESS'&&health.functionalVersion===HEALTH_VERSION?'success':'neutral';
}
