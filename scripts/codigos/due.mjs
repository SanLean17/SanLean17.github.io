import fs from 'node:fs';
import {shouldScan} from './agenda.mjs';
let health={};try{health=JSON.parse(fs.readFileSync('data/codigos-health.json','utf8'));}catch{}
const scan=shouldScan(health,Date.now(),process.env.GITHUB_EVENT_NAME,process.env.CODE_FORCE_SCAN==='true');
if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,`scan=${scan}\n`);
console.log(scan?'Corresponde consultar fuentes':'Consulta omitida por revisión completa reciente o cooldown');
