// Recovery uses functional coverage, with crash-aware bounded backoff.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {HEALTH_VERSION} from './health.mjs';
const MINUTE=60_000;
export function retryMinutes(health){return (health.consecutiveIncomplete||0)>=4?180:(health.consecutiveIncomplete||0)>=2?60:30;}
export function evaluateAgenda(runs,now=Date.now(),health={}){
 if(!Array.isArray(runs))throw Error('Respuesta inválida de GitHub Actions');
 if(runs.some(r=>['queued','in_progress','pending','waiting','requested'].includes(r.status)))return {dispatch:false,reason:'Ya hay una revisión en cola o ejecución'};
 const lastSuccess=health.functionalVersion===HEALTH_VERSION?health.lastCompleteSuccessAt:null;
 const age=now-Date.parse(lastSuccess);
 if(Number.isFinite(age)&&age>=0&&age<60*MINUTE)return {dispatch:false,reason:'Análisis funcional completo reciente',lastSuccess};
 const attempts=[health.lastAttemptAt,...runs.map(r=>r.created_at)].map(Date.parse).filter(Number.isFinite);
 const attempt=attempts.length?now-Math.max(...attempts):Infinity;
 const cooldownMinutes=retryMinutes(health);
 if(attempt>=0&&attempt<cooldownMinutes*MINUTE)return {dispatch:false,reason:'Reintento en espera',lastSuccess,cooldownMinutes};
 return {dispatch:true,reason:'Falta revisión funcional completa',lastSuccess,cooldownMinutes};
}
export function shouldScan(health,now=Date.now(),event='schedule'){
 if(event==='push'||process.env.CODE_FORCE_SCAN==='true')return true;
 const age=health?.functionalVersion===HEALTH_VERSION?now-Date.parse(health.lastCompleteSuccessAt):NaN;
 if(Number.isFinite(age)&&age>=0&&age<50*MINUTE)return false;
 const attempt=now-Date.parse(health?.lastAttemptAt);
 return !Number.isFinite(attempt)||attempt<0||attempt>=retryMinutes(health)*MINUTE;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const json=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 let health={};try{health=JSON.parse(fs.readFileSync('data/codigos-health.json','utf8'));}catch{}
 const decision=evaluateAgenda(json.workflow_runs,Date.now(),health);console.log(JSON.stringify(decision));
 if(decision.dispatch){const run=spawnSync('gh',['workflow','run','update-dbd-codes.yml','--ref','main'],{encoding:'utf8',timeout:25_000,env:process.env});if(run.status!==0){console.error(run.stderr||run.error||'No se pudo activar la revisión');process.exitCode=1;}else console.log('Revisión solicitada en GitHub Actions.');}
}
