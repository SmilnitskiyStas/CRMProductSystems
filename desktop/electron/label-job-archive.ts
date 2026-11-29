import {randomUUID} from 'node:crypto';
import type {LabelJob,LabelJobArchiveAck,LabelJobArchiveEntry,LabelJobArchivePage,LabelJobSync,LabelJobStatus} from '../src/shared/labels';
import type {LabelJobSession} from './label-jobs';
import {validateJob} from './label-jobs';
import {EncryptedRecordJournal,type JournalCipher,type RecordJournal} from './encrypted-journal';
import {DesktopError,locationId,serverAddress} from './security';
import {sha256} from './label-formats';
import {object} from './receiving-model';
import type {WireResponse} from './transport';
const base='/api/erp/labels/jobs',protocol='labels.jobs.archive.v1';
const bad=()=>new DesktopError('label_job_archive_protocol','Некоректна відповідь серверного журналу завдань.');
const states:LabelJobStatus[]=['queued','running','unknown','failed','succeeded','cancelled'];
function integer(v:unknown,min=0,max=2000000){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)throw bad();return v;}
function fingerprint(v:unknown){if(typeof v!=='string'||!/^[0-9a-f]{64}$/.test(v))throw bad();return v;}
function date(v:unknown){if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))throw bad();return v;}
function unwrap(v:unknown){const r=object(v);if(r.protocol!==protocol)throw bad();return r.data;}
function jobPayload(v:unknown):{payload:string;job:LabelJob}{if(typeof v!=='string'||v.length>24000||Buffer.byteLength(v)>64000)throw bad();const job=JSON.parse(v) as LabelJob;validateJob(job);return{payload:v,job};}
export function archiveAck(v:unknown):LabelJobArchiveAck{const r=object(v);if(!states.includes(r.serverStatus)||typeof r.replayed!=='boolean')throw bad();const acceptedEvents=integer(r.acceptedEvents,1,16),serverEvents=integer(r.serverEvents,acceptedEvents,16);return{operationId:locationId(r.operationId),jobId:locationId(r.jobId),commandHash:fingerprint(r.commandHash),checkpointHash:fingerprint(r.checkpointHash),acceptedEvents,serverEvents,serverStatus:r.serverStatus,receivedAt:date(r.receivedAt),replayed:r.replayed};}
export function validateJobSync(r:LabelJobSync){
 for(const key of ['requestId','tenantId','actorId','locationId','jobId'] as const)locationId(r[key]);date(r.createdAt);
 if(serverAddress(r.server,true)!==r.server||!['pending','synced','conflict'].includes(r.status)||sha256(r.payload)!==r.checkpointHash)throw bad();
 const {job}=jobPayload(r.payload),c=job.render.context;if(job.requestId!==r.jobId||job.commandHash!==r.commandHash||job.events.length!==r.eventCount||c.server!==r.server||c.tenantId!==r.tenantId||c.actorId!==r.actorId||c.locationId!==r.locationId)throw bad();
 if(r.status==='synced'){const a=archiveAck(r.ack);if(a.operationId!==r.requestId||a.jobId!==r.jobId||a.commandHash!==r.commandHash||a.checkpointHash!==r.checkpointHash||a.acceptedEvents!==r.eventCount)throw bad();}
}
export class EncryptedLabelJobSyncJournal extends EncryptedRecordJournal<LabelJobSync>{constructor(path:string,cipher:JournalCipher){super(path,cipher,validateJobSync,200);}}
export interface LabelJobArchiveSession extends LabelJobSession{read(path:string):Promise<unknown>;write(path:string,body:unknown):Promise<WireResponse>}
export class LabelJobArchiveWorkflow{
 private queue:Promise<unknown>=Promise.resolve();
 constructor(private session:LabelJobArchiveSession,private local:(location:string,id:string)=>Promise<LabelJob>,private journal:RecordJournal<LabelJobSync>){}
 private serial<T>(run:()=>Promise<T>){const next=this.queue.then(run);this.queue=next.catch(()=>{});return next;}
 private async scope(id:unknown,write=false,all=false){const o=this.session.capture(),location=locationId(id),[a,u,locations]=await Promise.all([this.session.access(),this.session.currentUser(),this.session.locations()]);this.session.assert(o.revision);if(!a.jobArchiveAvailable)throw new DesktopError('label_archive_unavailable','Сервер не підтримує журнал P4-E.');if(!a.canPreview||write&&!a.canPrint||all&&!a.canAuditJobs||u.id!==o.actorId||u.tenantId!==o.tenantId||!locations.some(l=>l.id===location&&l.isActive))throw new DesktopError('label_archive_forbidden','Недостатньо прав для серверного журналу або магазин недоступний.',403);return{...o,locationId:location,access:a};}
 private own(r:LabelJobSync,o:{server:string;tenantId:string;actorId:string;locationId:string}){return r.server===o.server&&r.tenantId===o.tenantId&&r.actorId===o.actorId&&r.locationId===o.locationId;}
 async operations(id:unknown){const o=await this.scope(id),rows=await this.journal.list();this.session.assert(o.revision);return rows.filter(r=>this.own(r,o));}
 sync(id:unknown,jobId:unknown){return this.serial(async()=>{
  const o=await this.scope(id,true),key=locationId(jobId),job=await this.local(o.locationId,key);this.session.assert(o.revision);validateJob(job);const c=job.render.context;
  if(job.protocol==='label-job.v2'&&o.access.jobArchiveVersion<2)throw new DesktopError('label_archive_version','Для профільованих завдань потрібен API P4-F.');
  if(job.requestId!==key||c.server!==o.server||c.tenantId!==o.tenantId||c.actorId!==o.actorId||c.locationId!==o.locationId||job.requiresBulk&&!o.access.canBulk)throw new DesktopError('label_archive_forbidden','Завдання або право масових операцій недоступне.',403);
  const records=(await this.journal.list()).filter(r=>this.own(r,o)&&r.jobId===key);this.session.assert(o.revision);
  const pending=records.find(r=>r.status==='pending');if(pending){if(pending.commandHash!==job.commandHash)throw bad();return this.send(pending,o.revision,true);}
  const payload=JSON.stringify(job),checkpointHash=sha256(payload),prior=records.find(r=>r.checkpointHash===checkpointHash);if(prior)return prior;
  const row:LabelJobSync={requestId:randomUUID(),server:o.server,tenantId:o.tenantId,actorId:o.actorId,locationId:o.locationId,jobId:key,commandHash:job.commandHash,checkpointHash,eventCount:job.events.length,payload,createdAt:new Date().toISOString(),status:'pending'};
  validateJobSync(row);await this.journal.save(row);this.session.assert(o.revision);return this.send(row,o.revision,false);
 });}
 private async send(row:LabelJobSync,revision:number,retry:boolean){
  try{const response=await this.session.write(base+'/sync',{operationId:row.requestId,payload:row.payload});this.session.assert(revision);
   if(!retry&&[400,409].includes(response.status)){const conflict:LabelJobSync={...row,status:'conflict'};await this.journal.save(conflict);this.session.assert(revision);return conflict;}
   if(response.status!==200)return row;const ack=archiveAck(unwrap(response.body)),saved:LabelJobSync={...row,status:'synced',ack};validateJobSync(saved);await this.journal.save(saved);this.session.assert(revision);return saved;
  }catch(e){this.session.assert(revision);if((e as DesktopError).code==='journal_unavailable')throw e;return row;}
 }
 dismiss(id:unknown,request:unknown){return this.serial(async()=>{const o=await this.scope(id),key=locationId(request),rows=await this.journal.list();this.session.assert(o.revision);const r=rows.find(r=>this.own(r,o)&&r.requestId===key);if(!r||r.status==='pending')throw new DesktopError('label_archive_pending','Невідомий результат не можна прибрати.');await this.journal.remove(key);this.session.assert(o.revision);});}
 private entry(value:unknown,o:Awaited<ReturnType<LabelJobArchiveWorkflow['scope']>>,all:boolean):LabelJobArchiveEntry{
  const r=object(value),{job}=jobPayload(r.payload),c=job.render.context;if(r.origin!=='desktop_client_reported'||r.developmentOnly!==true||r.id!==job.requestId||r.locationId!==o.locationId||r.createdBy!==c.actorId||c.tenantId!==o.tenantId||c.locationId!==o.locationId||!all&&c.actorId!==o.actorId||r.status!==job.status||integer(r.eventCount,1,16)!==job.events.length)throw bad();
  return{id:locationId(r.id),locationId:o.locationId,createdBy:locationId(r.createdBy),origin:'desktop_client_reported',developmentOnly:true,eventCount:r.eventCount,status:job.status,receivedAt:date(r.receivedAt),job};
 }
 async list(id:unknown,page:unknown,all:unknown){const o=await this.scope(id,false,all===true);if(typeof all!=='boolean')throw bad();const p=integer(page,1,100000),data=object(unwrap(await this.session.read(base+'?'+new URLSearchParams({locationId:o.locationId,page:String(p),allActors:String(all),maxJobProtocol:String(o.access.jobArchiveVersion)}))));this.session.assert(o.revision);if(!Array.isArray(data.items)||data.items.length>20||data.page!==p||data.pageSize!==20)throw bad();return{items:data.items.map(v=>this.entry(v,o,all)),page:p,pageSize:20 as const,totalCount:integer(data.totalCount),totalPages:integer(data.totalPages)} satisfies LabelJobArchivePage;}
 async get(id:unknown,key:unknown){const o=await this.scope(id),jobId=locationId(key),data=unwrap(await this.session.read(base+'/'+jobId+'?locationId='+o.locationId+'&maxJobProtocol='+o.access.jobArchiveVersion));this.session.assert(o.revision);const r=this.entry(data,o,o.access.canAuditJobs);if(r.id!==jobId)throw bad();return r;}
}
