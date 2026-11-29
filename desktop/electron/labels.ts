import { randomUUID } from 'node:crypto';
import type { LabelAccess,LabelDraft,LabelDraftInput,LabelLayout } from '../src/shared/labels';
import type { Location,PricingAccess,User } from '../src/shared/contracts';
import type { RecordJournal } from './encrypted-journal';
import { DesktopError,locationId } from './security';
import { draftInput,labelHash,renderLabel } from './label-model';
export interface LabelSession {
 capture():{server:string;tenantId:string;actorId:string;revision:number};assert(revision:number):void;
 currentUser():Promise<User>;locations():Promise<Location[]>;access():Promise<PricingAccess>;
}
export class LabelDraftWorkflow {
 private queue:Promise<unknown>=Promise.resolve();
 constructor(private session:LabelSession,private journal:RecordJournal<LabelDraft>){}
 private async scope(id:unknown,write=false){
  const o=this.session.capture(),location=locationId(id),user=await this.session.currentUser(),access=await this.session.access(),locations=await this.session.locations();this.session.assert(o.revision);
  if(user.id!==o.actorId||user.tenantId!==o.tenantId||!access.canPreview||write&&(!access.canManage||!user.twoFactorEnabled)||!locations.some(l=>l.id===location&&l.isActive))throw new DesktopError('label_forbidden','Недостатньо прав або магазин більше недоступний.',403);
  return{...o,locationId:location,canEdit:access.canManage&&user.twoFactorEnabled};
 }
 async access(id:unknown):Promise<LabelAccess>{const o=await this.scope(id);return{canEdit:o.canEdit,developmentOnly:true};}
 async list(id:unknown){const o=await this.scope(id),rows=await this.journal.list();this.session.assert(o.revision);return rows.filter(r=>r.server===o.server&&r.tenantId===o.tenantId&&r.actorId===o.actorId&&r.locationId===o.locationId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.version-a.version);}
 save(id:unknown,value:LabelDraftInput):Promise<LabelDraft>{const next=this.queue.then(async()=>{
  const o=await this.scope(id,true),input=draftInput(value),rows=await this.journal.list();this.session.assert(o.revision);
  const own=rows.filter(r=>r.server===o.server&&r.tenantId===o.tenantId&&r.actorId===o.actorId&&r.locationId===o.locationId&&r.templateKey===input.templateKey),head=own.sort((a,b)=>b.version-a.version)[0];
  if(input.templateKey&&(!head||head.version!==input.expectedVersion))throw new DesktopError('label_conflict','Макет змінено. Відкрийте останню редакцію перед збереженням.',409);
  const row:LabelDraft={requestId:randomUUID(),status:'draft',protocol:'label-draft.v1',server:o.server,tenantId:o.tenantId,actorId:o.actorId,locationId:o.locationId,templateKey:input.templateKey??randomUUID(),version:(head?.version??0)+1,createdAt:new Date().toISOString(),data:input.data,contentHash:labelHash(input.data)};
  await this.journal.save(row);this.session.assert(o.revision);return row;
 });this.queue=next.catch(()=>{});return next;}
 async preview(id:unknown,data:LabelLayout){const o=await this.scope(id);const result=renderLabel(data);this.session.assert(o.revision);return result;}
 async exportTest(id:unknown,request:unknown,save:(document:{svg:string;fileName:string},authorize:()=>Promise<void>)=>Promise<{saved:boolean}>){
  const o=await this.scope(id),key=locationId(request),rows=await this.journal.list();this.session.assert(o.revision);
  const r=rows.find(r=>r.requestId===key&&r.server===o.server&&r.tenantId===o.tenantId&&r.actorId===o.actorId&&r.locationId===o.locationId);
  if(!r)throw new DesktopError('label_not_found','Редакція макета недоступна.',404);
  const preview=renderLabel(r.data),svg=preview.svg.replace('<svg ',`<!-- TEST label-draft.v1 ${r.templateKey} v${r.version} ${r.contentHash} -->\n<svg `);
  const result=await save({svg,fileName:`agru-TEST-${r.templateKey.slice(0,8)}-v${r.version}.svg`},async()=>{await this.scope(id);this.session.assert(o.revision);});
  this.session.assert(o.revision);return result;
 }
}
