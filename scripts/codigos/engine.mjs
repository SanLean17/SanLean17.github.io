import {sourceCoverage,functionalResult,HEALTH_VERSION} from './health.mjs';
import {enrichCode,compareCodes,wikiRelease} from '../../codigos/model.mjs';
import {mergeCodes} from './catalog.mjs';
import {mergeWiki,reviewUnknownAvailability} from './reconcile.mjs';
export function selectMode(state,now){const t=Date.parse(now);if(!state.lastDailyAt||t-Date.parse(state.lastDailyAt)>=86400000)return 'daily';if(!state.lastFullAt||t-Date.parse(state.lastFullAt)>=21600000)return 'full';return 'fast';}
export async function runCycle({catalog,review,state={},sources,now=new Date().toISOString(),event='local',mode=selectMode(state,now)}){
 const next=structuredClone(state);next.sources={};next.functionalVersion=HEALTH_VERSION;if(state.functionalVersion!==HEALTH_VERSION){delete next.lastCompleteSuccessAt;delete next.lastFullAt;delete next.lastDailyAt;}next.lastAttemptAt=now;if(event==='schedule')next.lastScheduledAt=now;
 const results=await Promise.allSettled(sources.map(s=>s.collect({mode,now,candidates:[...new Set([...(review.manualCandidates||[]).filter(r=>r.confidence==='REVIEW').map(r=>r.code),...(review.items||[]).flatMap(r=>r.candidates||[]),...(review.availabilityReviews||[]).map(r=>r.code)])].slice(0,20),catalog:catalog.codes,knownCodes:catalog.codes.map(c=>c.code),state:state.sources?.[s.id]?.cursor||{},since:new Date(Date.parse(mode==='fast'?(state.sources?.[s.id]?.lastCompleteSuccessAt||state.sources?.[s.id]?.lastSuccessAt||now):now)-(mode==='fast'?2:mode==='full'?150*24:365*24)*3600000).toISOString()})));
 let posts=[],wiki=[],success=0;
 results.forEach((r,i)=>{
  const id=sources[i].id,old=state.sources?.[id]||{};
  try{
   if(r.status==='rejected')throw r.reason;
   const data=r.value,coverage=sourceCoverage(id,data);success++;
   if(id==='bluesky')posts=data.posts;else if(id==='wiki')wiki=data.entries;
   next.sources[id]={lastAttemptAt:now,lastSuccessAt:now,lastCompleteSuccessAt:coverage.complete?now:old.lastCompleteSuccessAt||null,lastError:null,usable:true,complete:coverage.complete,reasons:coverage.reasons,itemsFetched:data.fetched,candidatesFound:(data.entries||[]).length,...(data.metrics||{}),imageScanned:data.imageScanned||0,imageScanErrors:data.imageScanErrors||0,imageCodesFound:data.imageCodesFound||0,lastImageError:data.lastImageError||null,imageEvidence:data.imageEvidence||[],cursor:data.state||old.cursor||{}};
  }catch(error){next.sources[id]={lastAttemptAt:now,lastSuccessAt:old.lastSuccessAt||null,lastCompleteSuccessAt:old.lastCompleteSuccessAt||null,lastError:String(error?.message||error),usable:false,complete:false,reasons:['Fuente no utilizable'],itemsFetched:0,candidatesFound:0,imageScanned:0,imageScanErrors:0,imageCodesFound:0,cursor:old.cursor||{}};}
 });
 const merged=mergeCodes(catalog,review,posts,now);if(next.sources.bluesky&&!next.sources.bluesky.lastError)next.sources.bluesky.candidatesFound=merged.stats.candidates;
 const codes=mergeWiki(merged.catalog?.codes||catalog.codes,wiki,now).map(enrichCode).map(c=>reviewUnknownAvailability(c,now)).sort(compareCodes);
 for(const c of codes){const old=catalog.codes.find(x=>x.code===c.code);if(old&&JSON.stringify({...c,lastVerifiedAt:null})===JSON.stringify({...old,lastVerifiedAt:null}))c.lastVerifiedAt=old.lastVerifiedAt;}
 let updatedReview=structuredClone(merged.review||review);
 const conflicts=[];for(const [code,rows] of Map.groupBy(wiki,r=>r.code)){const dates=[...new Set(rows.map(r=>r.expiryDate).filter(Boolean))];const old=catalog.codes.find(c=>c.code===code);
 if(!old&&rows.some(r=>Date.parse(wikiRelease(r.evidence))>Date.parse(now)))conflicts.push({code,confidence:'REVIEW',reason:'Disponibilidad futura; no publicar todavía',sources:rows.map(r=>r.sourceUrl)});
 if(dates.length>1||old?.expiresAt&&dates.some(d=>d!==old.expiresAt.slice(0,10)))conflicts.push({code,confidence:'REVIEW',reason:'Fechas contradictorias; conservar evidencia anterior',dates,sources:rows.map(r=>r.sourceUrl)});
 if(old?.status==='expired'&&rows.some(r=>r.currentAvailability||r.expiryDate&&Date.parse(r.expiryDate)>Date.parse(now)))conflicts.push({code,confidence:'REVIEW',reason:'Posible reaparición de código vencido; no reactivar',sources:rows.map(r=>r.sourceUrl)});}
 if(wiki.length||!next.sources.wiki?.lastError)updatedReview.sourceConflicts=conflicts;
 // Keep availability holds visible even during an outage or an unchanged Wiki revision.
 updatedReview.availabilityReviews=codes.filter(c=>c.status==='review'||c.confidence==='REVIEW').map(c=>({code:c.code,confidence:'REVIEW',reason:c.reviewReason||'Vigencia pendiente de verificación',sources:[...new Set((c.sources||[]).map(s=>s.sourceUrl).filter(Boolean))]}));
 if(updatedReview.manualCandidates)updatedReview.manualCandidates=updatedReview.manualCandidates.map(r=>!conflicts.some(c=>c.code===r.code)&&codes.some(c=>c.code===r.code&&c.confidence==='CONFIRMED'&&c.status!=='review')?{...r,confidence:'CONFIRMED',resolvedBy:codes.find(c=>c.code===r.code).sourceUrl}:r);
 if(next.sources.bluesky?.imageEvidence)next.sources.bluesky.imageEvidence=next.sources.bluesky.imageEvidence.map(e=>({...e,decisions:(e.candidates||[]).map(code=>({code,decision:codes.find(c=>c.code===code)?.confidence||updatedReview.items?.find(r=>r.sourceUrl===e.postUrl)?.confidence||'REJECTED',catalogPresent:codes.some(c=>c.code===code),catalogStatus:codes.find(c=>c.code===code)?.status||null}))}));
 const changed=JSON.stringify(codes)!==JSON.stringify(catalog.codes)||JSON.stringify(updatedReview.items)!==JSON.stringify(review.items)||JSON.stringify(updatedReview.manualCandidates)!==JSON.stringify(review.manualCandidates)||JSON.stringify(updatedReview.sourceConflicts||[])!==JSON.stringify(review.sourceConflicts||[])||JSON.stringify(updatedReview.availabilityReviews)!==JSON.stringify(review.availabilityReviews||[]);
 if(success)next.lastSuccessAt=now;
 next.functionalResult=functionalResult(next.sources);
 next.sourcesComplete=Object.values(next.sources).filter(s=>s.complete).length;
 if(next.functionalResult==='SUCCESS')next.lastCompleteSuccessAt=now;
 if(next.functionalResult==='SUCCESS'){if(mode==='daily')next.lastDailyAt=now;if(mode!=='fast')next.lastFullAt=now;}
 next.expirationsApplied=codes.filter(c=>c.status==='expired'&&catalog.codes.some(old=>old.code===c.code&&old.status!=='expired')).length;
 next.consecutiveIncomplete=next.functionalResult==='SUCCESS'?0:(state.consecutiveIncomplete||0)+1;
 next.mode=mode;next.catalogChanged=changed;next.lastCatalogChange=changed?now:catalog.updatedAt;next.sourcesHealthy=success;next.sourcesFailed=sources.length-success;
 return{changed,catalog:changed?{...catalog,updatedAt:now,stats:merged.stats,codes}:catalog,review:changed?{...updatedReview,updatedAt:now}:review,state:next};
}
