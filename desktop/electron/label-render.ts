import {randomUUID} from 'node:crypto';
import type {LabelDraft,LabelRenderContext,LabelRenderRecord,LabelRenderSelection} from '../src/shared/labels';
import type {Location,PricingSnapshot,User} from '../src/shared/contracts';
import {EncryptedRecordJournal,type JournalCipher,type RecordJournal} from './encrypted-journal';
import {labelHash,layout} from './label-model';
import {serverRevision} from './label-server';
import {snapshot,unwrap as pricingUnwrap} from './pricing-model';
import {DesktopError,locationId,serverAddress} from './security';
import {sha256,labelPackage,type LabelBitmap} from './label-formats';
import {object} from './receiving-model';
export interface LabelRenderSession{
 capture():{server:string;tenantId:string;actorId:string;revision:number};assert(revision:number):void;
 currentUser():Promise<User>;locations():Promise<Location[]>;access():Promise<{canPreview:boolean}>;read(path:string):Promise<unknown>;
}
function priceSource(value:unknown,tenant:string,location:string,normalized=false):PricingSnapshot{
 const raw=object(value),offer=object(raw.offer),p=snapshot(normalized?{...raw,offer:{...offer,version:offer.version===null?null:String(offer.version)}}:raw),o=p.offer;
 if(o.tenantId!==tenant||o.locationId!==location||o.plannedPrice===null||o.source!=='planned_price_list'||!o.priceListId||!o.listKey||!o.version||!o.warnings.includes('not_for_retail_printing'))throw new DesktopError('label_price_source','Виберіть збережений знімок планового прайсу для цього магазину з визначеною ціною.');
 return{...p,replayed:true}; // Replay transport metadata must not change frozen render identity.
}
export const renderContextHash=(context:LabelRenderContext)=>sha256(JSON.stringify(context));
export function validateRenderRecord(r:LabelRenderRecord){
 if(!r||!['prepared','exported'].includes(r.status)||!Number.isFinite(Date.parse(r.createdAt)))throw Error('Invalid render record');locationId(r.requestId);const c=r.context;
 if(c.protocol!=='label.render.v1'||serverAddress(c.server,true)!==c.server)throw Error('Invalid render context');for(const id of [c.tenantId,c.actorId,c.locationId,c.template.revisionId,c.template.templateKey])locationId(id);
 const t=c.template;if(!['local','server'].includes(t.kind)||!Number.isInteger(t.version)||t.version<1||t.version>10000||!/^[0-9a-f]{64}$/.test(t.contentHash))throw Error('Invalid render template');
 layout(t.data);if(t.kind==='local'&&labelHash(t.data)!==t.contentHash)throw Error('Invalid local layout hash');if(c.price)priceSource(c.price,c.tenantId,c.locationId,true);
 if(renderContextHash(c)!==r.contentHash)throw Error('Render context hash differs');
}
export class EncryptedLabelRenderJournal extends EncryptedRecordJournal<LabelRenderRecord>{constructor(path:string,cipher:JournalCipher){super(path,cipher,validateRenderRecord,100);}}
export class LabelRenderWorkflow{
 private queue:Promise<unknown>=Promise.resolve();
 constructor(private session:LabelRenderSession,private drafts:RecordJournal<LabelDraft>,private journal:RecordJournal<LabelRenderRecord>){}
 private serial<T>(run:()=>Promise<T>):Promise<T>{const next=this.queue.then(run);this.queue=next.catch(()=>{});return next;}
 private async scope(id:unknown){const o=this.session.capture(),l=locationId(id),[a,u,locations]=await Promise.all([this.session.access(),this.session.currentUser(),this.session.locations()]);this.session.assert(o.revision);if(!a.canPreview||u.id!==o.actorId||u.tenantId!==o.tenantId||!locations.some(v=>v.id===l&&v.isActive))throw new DesktopError('label_forbidden','Перегляд макетів або магазин недоступний.',403);return{...o,locationId:l};}
 async list(id:unknown){const o=await this.scope(id),rows=await this.journal.list();this.session.assert(o.revision);return rows.filter(r=>r.context.server===o.server&&r.context.tenantId===o.tenantId&&r.context.actorId===o.actorId&&r.context.locationId===o.locationId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
 private async resolve(id:unknown,selection:LabelRenderSelection,priceId:unknown):Promise<{context:LabelRenderContext;revision:number}>{
  const o=await this.scope(id),key=locationId(selection?.revisionId);let template:LabelRenderContext['template'];
  if(selection.kind==='local'){const rows=await this.drafts.list();this.session.assert(o.revision);const r=rows.find(r=>r.requestId===key&&r.server===o.server&&r.tenantId===o.tenantId&&r.actorId===o.actorId&&r.locationId===o.locationId);if(!r)throw new DesktopError('label_not_found','Локальна редакція недоступна.');template={kind:'local',revisionId:r.requestId,templateKey:r.templateKey,version:r.version,contentHash:r.contentHash,data:layout(r.data)};}
  else if(selection.kind==='server'){const raw=object(await this.session.read('/api/erp/labels/templates/revisions/'+key));this.session.assert(o.revision);if(raw.protocol!=='labels.templates.v1')throw Error('Invalid server protocol');const r=serverRevision(raw.data);if(r.id!==key)throw Error('Invalid revision ID');template={kind:'server',revisionId:r.id,templateKey:r.templateKey,version:r.version,contentHash:r.contentHash,data:r.data};}
  else throw new DesktopError('label_source','Виберіть збережену редакцію.');
  const price=priceId===null?null:priceSource(pricingUnwrap(await this.session.read('/api/erp/pricing/desktop/snapshots/'+locationId(priceId))),o.tenantId,o.locationId);this.session.assert(o.revision);
  if(price&&price.offer.snapshotId!==priceId)throw Error('Invalid snapshot ID');
  return{revision:o.revision,context:{protocol:'label.render.v1',server:o.server,tenantId:o.tenantId,actorId:o.actorId,locationId:o.locationId,template,price}};
 }
 async prepare(id:unknown,selection:LabelRenderSelection,priceId:unknown){return this.serial(async()=>{const {context,revision}=await this.resolve(id,selection,priceId),row:LabelRenderRecord={requestId:randomUUID(),status:'prepared',createdAt:new Date().toISOString(),context,contentHash:renderContextHash(context)};validateRenderRecord(row);await this.journal.save(row);this.session.assert(revision);return row;});}
 async dismiss(id:unknown,request:unknown){return this.serial(async()=>{const rows=await this.list(id),key=locationId(request);if(!rows.some(r=>r.requestId===key))throw new DesktopError('label_not_found','Знімок макета недоступний.');await this.journal.remove(key);});}
 async forJob(id:unknown,request:unknown){const row=(await this.list(id)).find(r=>r.requestId===locationId(request));if(!row)throw new DesktopError('label_not_found','Контекст макета недоступний.');await this.authorizeJob(row);return row;}
 async authorizeJob(row:LabelRenderRecord){validateRenderRecord(row);const o=await this.scope(row.context.locationId),{context}=await this.resolve(row.context.locationId,{kind:row.context.template.kind,revisionId:row.context.template.revisionId},row.context.price?.offer.snapshotId??null);this.session.assert(o.revision);if(renderContextHash(context)!==row.contentHash)throw new DesktopError('label_source_changed','Джерело макета змінилося. Підготуйте новий контекст.');}
 async export(id:unknown,request:unknown,raster:(c:LabelRenderContext)=>Promise<LabelBitmap>,save:(document:{bytes:Buffer;fileName:string},authorize:()=>Promise<void>)=>Promise<{saved:boolean}>){return this.serial(async()=>{
  const o=await this.scope(id),row=(await this.list(id)).find(r=>r.requestId===locationId(request));this.session.assert(o.revision);if(!row)throw new DesktopError('label_not_found','Знімок макета недоступний.');validateRenderRecord(row);
  const authorize=async()=>{const {context}=await this.resolve(id,{kind:row.context.template.kind,revisionId:row.context.template.revisionId},row.context.price?.offer.snapshotId??null);this.session.assert(o.revision);if(renderContextHash(context)!==row.contentHash)throw new DesktopError('label_source_changed','Джерело макета змінилося. Підготуйте новий знімок.');};
  await authorize();const bitmap=await raster(row.context);this.session.assert(o.revision);const bytes=labelPackage(row,bitmap),r=await save({bytes,fileName:`agru-TEST-${row.contentHash.slice(0,12)}.zip`},authorize);this.session.assert(o.revision);
  if(r.saved)await this.journal.save({...row,status:'exported'});return{...r,contentHash:row.contentHash};
 });}
}
