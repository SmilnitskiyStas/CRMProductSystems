import {randomUUID} from 'node:crypto';
import type {LabelJob,LabelJobInput,LabelJobReceipt,LabelJobStatus,LabelRenderRecord,LabelServerAccess,LabelSimulation,LabelPrinterRevision} from '../src/shared/labels';
import type {Location,User} from '../src/shared/contracts';
import {EncryptedRecordJournal,type JournalCipher,type RecordJournal} from './encrypted-journal';
import {validateRenderRecord} from './label-render';
import {sha256} from './label-formats';
import {DesktopError,locationId} from './security';
import {validatePrinterBinding} from './label-printers';
import {bindPrinter,printerContract} from './label-printer-contract';
const states:LabelJobStatus[]=['queued','running','unknown','failed','succeeded','cancelled'];
const scenarios:LabelSimulation[]=['ok','offline-once','lost-ack-once','offline'];
const bad=()=>new DesktopError('label_job','Некоректне тестове завдання.');
export interface LabelJobJournal extends RecordJournal<LabelJob>{saveMany(rows:LabelJob[]):Promise<void>}
export interface LabelJobSession{
 capture():{server:string;tenantId:string;actorId:string;revision:number};assert(r:number):void;
 access():Promise<LabelServerAccess>;currentUser():Promise<User>;locations():Promise<Location[]>;
}
export interface LabelJobSources{
 forJob(location:string,id:string):Promise<LabelRenderRecord>;
 authorizeJob(record:LabelRenderRecord):Promise<void>;
 artifact(record:LabelRenderRecord):Promise<Buffer>;
 printer?(location:string,revision:string):Promise<LabelPrinterRevision>;
}
export interface LabelPrintAdapter{
 readonly kind:'label-simulator.v1';
 lookup(job:LabelJob):Promise<LabelJobReceipt|undefined>;
 submit(job:LabelJob,artifact:Buffer):Promise<{kind:'accepted';receipt:LabelJobReceipt}|{kind:'rejected';reason:'offline'}>;
}
export function labelJobInput(v:LabelJobInput):LabelJobInput{
 if(!v||!Array.isArray(v.renderIds)||v.renderIds.length<1||v.renderIds.length>20||new Set(v.renderIds).size!==v.renderIds.length||!Number.isInteger(v.copies)||v.copies<1||v.copies>20||v.renderIds.length*v.copies>100||!scenarios.includes(v.scenario))throw bad();
 return{renderIds:v.renderIds.map(locationId),copies:v.copies,scenario:v.scenario,...(v.printerRevisionId===undefined?{}:{printerRevisionId:locationId(v.printerRevisionId)})};
}
export const jobCommandHash=(r:LabelJob)=>sha256(JSON.stringify({protocol:r.protocol,id:r.requestId,renderHash:r.render.contentHash,copies:r.copies,requiresBulk:r.requiresBulk,scenario:r.scenario,batchId:r.batchId,artifactHash:r.artifactHash,...(r.protocol==='label-job.v2'?{printerHash:r.printer?.bindingHash}:{})}));
export function validateReceipt(r:LabelJobReceipt){locationId(r.requestId);if(r.adapter!=='label-simulator.v1'||r.status!=='accepted'||!Number.isInteger(r.copies)||r.copies<1||r.copies>20||![r.commandHash,r.artifactHash].every(s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s))||!Number.isFinite(Date.parse(r.acceptedAt)))throw bad();}
function receiptMatches(job:LabelJob,r:LabelJobReceipt){validateReceipt(r);if(r.requestId!==job.requestId||r.commandHash!==job.commandHash||r.artifactHash!==job.artifactHash||r.copies!==job.copies)throw new DesktopError('label_receipt_conflict','Підтвердження симулятора не відповідає завданню.');}
export function validateJob(r:LabelJob){
 locationId(r.requestId);locationId(r.batchId);validateRenderRecord(r.render);
 if(!['label-job.v1','label-job.v2'].includes(r.protocol)||typeof r.requiresBulk!=='boolean'||r.copies>1&&!r.requiresBulk||!states.includes(r.status)||!scenarios.includes(r.scenario)||!Number.isInteger(r.copies)||r.copies<1||r.copies>20||!Number.isFinite(Date.parse(r.createdAt))||!Number.isInteger(r.attempts)||r.attempts<0||r.attempts>3||!Array.isArray(r.events)||r.events.length<1||r.events.length>16||!/^[0-9a-f]{64}$/.test(r.artifactHash)||jobCommandHash(r)!==r.commandHash)throw bad();
 if(r.protocol==='label-job.v2'){if(!r.printer)throw bad();validatePrinterBinding(r.printer,r.render.context.template.data,r.render.context.locationId);}else if(r.printer!==undefined)throw bad();
 for(let i=0;i<r.events.length;i++){
  const e=r.events[i],old=r.events[i-1];if(e.seq!==i+1||!states.includes(e.status)||!Number.isFinite(Date.parse(e.at))||typeof e.detail!=='string'||e.detail.length>200||!Number.isInteger(e.attempt)||e.attempt<0||e.attempt>3)throw bad();
  if(i===0){if(e.status!=='queued'||e.attempt!==0||e.at!==r.createdAt)throw bad();continue;}
  const valid=e.status==='running'?['queued','failed','unknown'].includes(old.status)&&e.attempt===old.attempt+1:
   e.status==='cancelled'?['queued','failed'].includes(old.status)&&e.attempt===old.attempt:
   e.status==='unknown'?old.status==='running'&&e.attempt===old.attempt:
   e.status==='succeeded'?['running','unknown'].includes(old.status)&&e.attempt===old.attempt:
   e.status==='failed'?['running','unknown'].includes(old.status)&&e.attempt===old.attempt:false;
  if(!valid)throw bad();
 }
 const last=r.events.at(-1)!;if(last.status!==r.status||last.attempt!==r.attempts)throw bad();if(r.receipt){receiptMatches(r,r.receipt);if(r.status!=='succeeded')throw bad();}else if(r.status==='succeeded')throw bad();
}
export class EncryptedLabelJobJournal extends EncryptedRecordJournal<LabelJob>{constructor(path:string,cipher:JournalCipher){super(path,cipher,validateJob,100);}}
export class EncryptedLabelSimulatorJournal extends EncryptedRecordJournal<LabelJobReceipt>{constructor(path:string,cipher:JournalCipher){super(path,cipher,validateReceipt,100);}}
/** Durable simulator only. No IP, USB, system spooler or physical-adapter implementation. */
export class LabelSimulator implements LabelPrintAdapter{
 readonly kind='label-simulator.v1' as const;
 constructor(private receipts:RecordJournal<LabelJobReceipt>){}
 async lookup(job:LabelJob){const r=(await this.receipts.list()).find(r=>r.requestId===job.requestId);if(r)receiptMatches(job,r);return r;}
 async submit(job:LabelJob,artifact:Buffer){
  if(sha256(artifact)!==job.artifactHash)throw new DesktopError('label_artifact_changed','Пакет завдання змінився.');
  if(job.protocol==='label-job.v2')printerContract(job,artifact);
  const existing=await this.lookup(job);if(existing)return{kind:'accepted' as const,receipt:existing};
  if(job.scenario==='offline'||job.scenario==='offline-once'&&job.attempts===1)return{kind:'rejected' as const,reason:'offline' as const};
  const receipt:LabelJobReceipt={requestId:job.requestId,status:'accepted',adapter:this.kind,commandHash:job.commandHash,artifactHash:job.artifactHash,copies:job.copies,acceptedAt:new Date().toISOString()};
  await this.receipts.save(receipt);
  if(job.scenario==='lost-ack-once'&&job.attempts===1)throw new DesktopError('label_simulated_lost_ack','Симульована втрата відповіді після прийняття.');
  return{kind:'accepted' as const,receipt};
 }
}
export class LabelJobWorkflow{
 private queue:Promise<unknown>=Promise.resolve();
 constructor(private session:LabelJobSession,private sources:LabelJobSources,private journal:LabelJobJournal,private adapter:LabelPrintAdapter){if(adapter.kind!=='label-simulator.v1')throw bad();}
 private serial<T>(run:()=>Promise<T>){const next=this.queue.then(run);this.queue=next.catch(()=>{});return next;}
 private async scope(id:unknown,print=false,bulk=false){const o=this.session.capture(),l=locationId(id),[a,u,locations]=await Promise.all([this.session.access(),this.session.currentUser(),this.session.locations()]);this.session.assert(o.revision);if(!a.canPreview||print&&!a.canPrint||bulk&&!a.canBulk||u.id!==o.actorId||u.tenantId!==o.tenantId||!locations.some(v=>v.id===l&&v.isActive))throw new DesktopError('label_job_forbidden','Недостатньо прав на тестові завдання або магазин недоступний.',403);return{...o,locationId:l};}
 private own(r:LabelJob,o:{server:string;tenantId:string;actorId:string;locationId:string}){const c=r.render.context;return c.server===o.server&&c.tenantId===o.tenantId&&c.actorId===o.actorId&&c.locationId===o.locationId;}
 private event(r:LabelJob,status:LabelJobStatus,detail:string,attempts=r.attempts,receipt?:LabelJobReceipt):LabelJob{const next={...r,status,attempts,events:[...r.events,{seq:r.events.length+1,status,at:new Date().toISOString(),attempt:attempts,detail}],...(receipt?{receipt}:{})};validateJob(next);return next;}
 private async rows(o:Awaited<ReturnType<LabelJobWorkflow['scope']>>){const rows=(await this.journal.list()).filter(r=>this.own(r,o));this.session.assert(o.revision);const recovered=rows.filter(r=>r.status==='running').map(r=>this.event(r,'unknown','restart_result_unknown'));if(recovered.length){await this.journal.saveMany(recovered);this.session.assert(o.revision);}return rows.map(r=>recovered.find(n=>n.requestId===r.requestId)??r);}
 list(id:unknown){return this.serial(async()=>{const o=await this.scope(id);return(await this.rows(o)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));});}
 enqueue(id:unknown,value:LabelJobInput){return this.serial(async()=>{
  const c=labelJobInput(value),o=await this.scope(id,true,c.renderIds.length>1||c.copies>1),rows=await this.rows(o),batchId=randomUUID(),result:LabelJob[]=[],created:LabelJob[]=[];
  const profile=c.printerRevisionId?await this.profile(o.locationId,c.printerRevisionId):undefined;this.session.assert(o.revision);
  for(const key of c.renderIds){const render=await this.sources.forJob(o.locationId,key);this.session.assert(o.revision);validateRenderRecord(render);
   if(render.context.server!==o.server||render.context.tenantId!==o.tenantId||render.context.actorId!==o.actorId||render.context.locationId!==o.locationId)throw new DesktopError('label_job_forbidden','Контекст належить іншій області доступу.',403);
   const active=[...rows,...created].find(r=>r.render.contentHash===render.contentHash&&r.copies===c.copies&&r.scenario===c.scenario&&r.printer?.revisionId===profile?.id&&['queued','running','unknown','failed'].includes(r.status));if(active){if(!result.some(r=>r.requestId===active.requestId))result.push(active);continue;}
   const bytes=await this.sources.artifact(render),artifactHash=sha256(bytes);this.session.assert(o.revision);const at=new Date().toISOString(),r:LabelJob={requestId:randomUUID(),protocol:profile?'label-job.v2':'label-job.v1',status:'queued',createdAt:at,render:structuredClone(render),copies:c.copies,requiresBulk:c.renderIds.length>1||c.copies>1,scenario:c.scenario,batchId,artifactHash,commandHash:'',attempts:0,events:[{seq:1,at,status:'queued',attempt:0,detail:'created'}],...(profile?{printer:bindPrinter(profile,render,bytes)}:{})};r.commandHash=jobCommandHash(r);validateJob(r);created.push(r);result.push(r);
  }
  // Recheck permissions after potentially slow rendering. A batch is one atomic journal write.
  await this.scope(id,true,c.renderIds.length>1||c.copies>1);this.session.assert(o.revision);for(const r of created)await this.sources.authorizeJob(r.render);this.session.assert(o.revision);
  if(profile){const latest=await this.profile(o.locationId,profile.id);this.session.assert(o.revision);if(latest.contentHash!==profile.contentHash)throw bad();}
  if(created.length)await this.journal.saveMany(created);this.session.assert(o.revision);return result;
 });}
 run(id:unknown,request:unknown){return this.serial(async()=>{
  const o=await this.scope(id,true),key=locationId(request),r=(await this.rows(o)).find(r=>r.requestId===key);if(!r)throw new DesktopError('label_job_not_found','Тестове завдання недоступне.');
  if(r.requiresBulk)await this.scope(id,true,true);this.session.assert(o.revision);if(r.status==='succeeded')return r;if(r.status==='cancelled')throw new DesktopError('label_job_cancelled','Завдання вже скасоване.');
  // Query a durable receipt before another attempt, including after process termination.
  const prior=await this.adapter.lookup(r);this.session.assert(o.revision);
  if(prior){if(r.status!=='unknown')throw new DesktopError('label_job_state','Неочікуване підтвердження.');const done=this.event(r,'succeeded','receipt_reconciled',r.attempts,prior);await this.journal.save(done);this.session.assert(o.revision);return done;}
  if(r.attempts>=3){if(r.status==='unknown'){const failed=this.event(r,'failed','retry_limit_no_receipt');await this.journal.save(failed);this.session.assert(o.revision);return failed;}throw new DesktopError('label_job_limit','Досягнуто ліміт трьох спроб.');}
  await this.sources.authorizeJob(r.render);this.session.assert(o.revision);if(r.printer){const p=await this.profile(o.locationId,r.printer.revisionId);this.session.assert(o.revision);if(p.contentHash!==r.printer.contentHash)throw bad();}const bytes=await this.sources.artifact(r.render);this.session.assert(o.revision);if(sha256(bytes)!==r.artifactHash)throw new DesktopError('label_artifact_changed','Рендерер або джерело змінили пакет. Скасуйте завдання й створіть нове.');
  await this.scope(id,true,r.requiresBulk);this.session.assert(o.revision);await this.sources.authorizeJob(r.render);this.session.assert(o.revision);
  if(r.printer){await this.profile(o.locationId,r.printer.revisionId);this.session.assert(o.revision);printerContract(r,bytes);}
  const running=this.event(r,'running','simulator_dispatch',r.attempts+1);await this.journal.save(running);this.session.assert(o.revision);
  let next:LabelJob;
  try{const response=await this.adapter.submit(running,bytes);this.session.assert(o.revision);next=response.kind==='accepted'?this.event(running,'succeeded','simulator_accepted',running.attempts,response.receipt):this.event(running,'failed','simulator_offline');}
  catch(e){this.session.assert(o.revision);if((e as DesktopError).code==='label_receipt_conflict')throw e;next=this.event(running,'unknown','adapter_result_unknown');}
  await this.journal.save(next);this.session.assert(o.revision);return next;
 });}
 cancel(id:unknown,request:unknown){return this.serial(async()=>{const o=await this.scope(id),r=(await this.rows(o)).find(r=>r.requestId===locationId(request));if(!r||!['queued','failed'].includes(r.status))throw new DesktopError('label_job_cancel','Скасувати можна завдання в черзі або з підтвердженою помилкою.');const next=this.event(r,'cancelled','user_cancelled');await this.journal.save(next);this.session.assert(o.revision);return next;});}
 private profile(location:string,revision:string){if(!this.sources.printer)throw new DesktopError('printer_api_unavailable','Профілі недоступні.');return this.sources.printer(location,revision);}
}
