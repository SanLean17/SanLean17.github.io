import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {enabledSources} from './sources/index.mjs';
import {runCycle} from './engine.mjs';
import {HEALTH_VERSION} from './health.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
export const statePath=process.env.CODE_STATE_PATH||path.resolve(root,'../codigos-runtime/state.json');
async function read(file,fallback){try{return JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}}
async function write(file,value){await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file+'.tmp',JSON.stringify(value,null,2)+'\n');await fs.rename(file+'.tmp',file);}
async function main(){
 const catalog=await read(path.join(root,'data/codigos.json'),{codes:[]});const review=await read(path.join(root,'data/codigos-review.json'),{items:[]});let state;try{state=await read(statePath,{});}catch{console.warn('Caché ilegible: recuperación completa');state={};}
 const durable=await read(path.join(root,'data/codigos-health.json'),{});
 for(const key of ['lastSuccessAt','lastCompleteSuccessAt','lastDailyAt','lastFullAt','lastScheduledAt','consecutiveIncomplete','functionalVersion']){delete state[key];if(durable[key]!==undefined)state[key]=durable[key];}
 // Cursors lost: full reconciliation, not a short empty window.
 if(!state.sources||state.sources.bluesky?.cursor?.inspectionVersion!==2||state.functionalVersion!==HEALTH_VERSION){delete state.lastDailyAt;delete state.lastFullAt;}
 const output=process.env.CODE_OUTPUT_DIR||path.join(root,'data');
 const result=await runCycle({catalog,review,state,sources:enabledSources,event:process.env.GITHUB_EVENT_NAME||'local',...(['fast','full','daily'].includes(process.env.CODE_MODE)?{mode:process.env.CODE_MODE}:{})});
 if(result.changed){await write(path.join(output,'codigos.json'),result.catalog);await write(path.join(output,'codigos-review.json'),result.review);}
 await write(statePath,result.state);
 const health={schemaVersion:1,runId:process.env.GITHUB_RUN_ID||null,event:process.env.GITHUB_EVENT_NAME||'local',...result.state,sources:Object.fromEntries(Object.entries(result.state.sources).map(([id,{cursor,...s}])=>[id,s]))};
 await write(path.join(path.dirname(statePath),'health.json'),health);
 await write(path.join(output,'codigos-health.json'),health);
 console.log(JSON.stringify(health,null,2));
 if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,`functional_result=${health.functionalResult}\n`);
 if(health.functionalResult!=='SUCCESS')console.log(`::notice::CÓDIGOS ${health.functionalResult}: no se acredita revisión funcional completa`);
 if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,'## CÓDIGOS: '+health.mode+'\n```json\n'+JSON.stringify(health,null,2)+'\n```\n');
}
main().catch(e=>{console.error('Actualización fallida:',e.message);process.exitCode=1;});
