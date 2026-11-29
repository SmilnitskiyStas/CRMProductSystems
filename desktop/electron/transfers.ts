import { randomUUID } from 'node:crypto';
import type { DispatchInput, ReceiptQuery, TransferOperation, TransferPage, TransferPhase } from '../src/shared/contracts';
import type { RecordJournal } from './encrypted-journal';
import type { ReceivingSession } from './receiving';
import { DesktopError, locationId } from './security';
import { object } from './receiving-model';
import { dispatchBody, dispatchInput, matches, parseReview, parseSource, reason } from './transfer-model';

export class TransferWorkflow {
  async source(id:unknown,location:unknown){const o=this.session.capture(),key=locationId(id),loc=locationId(location),r=parseSource(await this.session.read('/api/transfers/'+key),loc);this.session.assert(o.revision);if(r.id!==key)throw new DesktopError('transfer_protocol','Відповідь не відповідає переміщенню.');return r;}
  constructor(private session:ReceivingSession,private journal:RecordJournal<TransferOperation>){}
  private async access(phase:TransferPhase){const u=await this.session.currentUser();if(!['enterprise_admin','network_manager','store_manager',...(phase==='cancel'?[]:['storekeeper'])].includes(u.role))throw new DesktopError('forbidden','Недостатньо прав для переміщення.',403);if(!u.twoFactorEnabled)throw new DesktopError('mfa_setup_required','Налаштуйте MFA перед переміщенням товарів.');}
  async list(query:ReceiptQuery):Promise<TransferPage>{const location=locationId(query?.locationId);if(!Number.isInteger(query.page)||query.page<1||query.page>100000||typeof query.search!=='string'||query.search.length>200||!['','pending','in_transit','received','cancelled'].includes(query.status))throw new DesktopError('validation','Перевірте фільтри переміщень.');
    const q=new URLSearchParams({store_id:location,page:String(query.page),pageSize:'50',search:query.search,status:query.status});const v=object(await this.session.read('/api/transfers?'+q));
    if(!Array.isArray(v.items)||!Number.isInteger(v.totalCount)||v.totalCount<0||v.page!==query.page||v.pageSize!==50||!Number.isInteger(v.totalPages)||v.totalPages<0)throw new DesktopError('response_format','Не вдалося прочитати переміщення.');return{items:v.items.map((x:unknown)=>parseSource(x,location)),totalCount:v.totalCount,page:query.page,totalPages:v.totalPages};
  }
  async operations():Promise<TransferOperation[]>{const owner=this.session.capture(),rows=await this.journal.list();this.session.assert(owner.revision);return rows.filter(r=>r.server===owner.server&&r.tenantId===owner.tenantId&&r.actorId===owner.actorId);}
  private async owned(id:unknown){const row=(await this.operations()).find(r=>r.requestId===locationId(id));if(!row)throw new DesktopError('not_found','Збережене переміщення недоступне.');return row;}
  async prepareDispatch(input:DispatchInput):Promise<TransferOperation>{return this.session.exclusive(async()=>{const owner=this.session.capture(),command=dispatchInput(input);await this.access('dispatch');this.session.assert(owner.revision);const id=randomUUID();
    const rows=await this.journal.list();this.session.assert(owner.revision);
    if(rows.some(r=>r.tenantId===owner.tenantId&&r.actorId===owner.actorId&&r.phase==='dispatch'&&['review','pending'].includes(r.status)&&r.dispatch?.items.some(x=>command.items.some(y=>x.batchId===y.batchId))))throw new DesktopError('pending_transfer','Для вибраної партії вже є незавершене відправлення. Відкрийте збережену операцію.');
    const response=await this.session.write('POST','/api/erp/transfers/dispatch/preview',dispatchBody(id,command));this.session.assert(owner.revision);
    if(response.status!==200)throw new DesktopError('transfer_preview','Сервер не дозволив перегляд відправлення. Перевірте залишки, права і готовність обох локацій.',response.status);
    const review=parseReview(response.body,id,'dispatch');if(!matches(review,command)||!review.canPost||!review.configured||!review.ready)throw new DesktopError('transfer_disabled','Переміщення не готове до проведення.');
    const record:TransferOperation={requestId:id,transferId:id,server:owner.server,tenantId:owner.tenantId,actorId:owner.actorId,locationId:command.fromLocationId,phase:'dispatch',createdAt:new Date().toISOString(),status:'review',review,dispatch:command,reason:null};await this.journal.save(record);this.session.assert(owner.revision);return record;
  });}
  async prepare(id:unknown,phase:'receive'|'cancel',location:unknown,cancellationReason:unknown):Promise<TransferOperation>{return this.session.exclusive(async()=>{
    if(!['receive','cancel'].includes(phase))throw new DesktopError('validation','Невідома дія переміщення.');const owner=this.session.capture(),transfer=locationId(id),selected=locationId(location),why=reason(phase,cancellationReason);
    await this.access(phase);this.session.assert(owner.revision);
    const source=parseSource(await this.session.read('/api/transfers/'+transfer),selected);this.session.assert(owner.revision);
    if(source.id!==transfer||source.status!=='in_transit'||selected!==(phase==='receive'?source.toStoreId:source.fromStoreId))throw new DesktopError('transfer_state','Для цієї дії виберіть відповідну локацію й відкрите переміщення.');
    const rows=await this.journal.list();this.session.assert(owner.revision);if(rows.some(r=>r.transferId===transfer&&r.phase!=='dispatch'&&r.tenantId===owner.tenantId&&r.actorId===owner.actorId&&['review','pending'].includes(r.status)))throw new DesktopError('pending_transfer','Спочатку відкрийте збережену операцію цього переміщення.');
    const review=parseReview(await this.session.read('/api/erp/transfers/'+transfer+'/'+phase+'/preview'),transfer,phase);this.session.assert(owner.revision);
    if(!matches(review,source)||!review.canPost||!review.configured||!review.ready)throw new DesktopError('transfer_disabled','Переміщення не готове до проведення.');
    const record:TransferOperation={requestId:randomUUID(),transferId:transfer,server:owner.server,tenantId:owner.tenantId,actorId:owner.actorId,locationId:selected,phase,createdAt:new Date().toISOString(),status:'review',review,source,reason:why};await this.journal.save(record);this.session.assert(owner.revision);return record;
  });}
  async dismiss(id:unknown){return this.session.exclusive(async()=>{const row=await this.owned(id);if(row.status==='pending')throw new DesktopError('pending_transfer','Спочатку підтвердьте невідомий результат.');await this.journal.remove(row.requestId);});}
  async submit(id:unknown,code:unknown):Promise<TransferOperation>{return this.session.exclusive(async()=>{
    const owner=this.session.capture(),record=await this.owned(id);if(record.status==='posted')return record;if(!['review','pending'].includes(record.status))throw new DesktopError('transfer_review','Оновіть і перегляньте переміщення заново.');
    const retry=record.status==='pending';await this.access(record.phase);this.session.assert(owner.revision);
    // Pending requests must retain their original body. Live stock can already be depleted by that exact request.
    if(!retry){let current;
      if(record.phase==='dispatch'){const response=await this.session.write('POST','/api/erp/transfers/dispatch/preview',dispatchBody(record.transferId,record.dispatch!));this.session.assert(owner.revision);if(response.status!==200)throw new DesktopError('transfer_preview','Не вдалося повторно перевірити відправлення.',response.status);current=parseReview(response.body,record.transferId,record.phase);}
      else{current=parseReview(await this.session.read('/api/erp/transfers/'+record.transferId+'/'+record.phase+'/preview'),record.transferId,record.phase);this.session.assert(owner.revision);}
      if(current.fingerprint!==record.review.fingerprint||!current.canPost||!current.configured||!current.ready){const conflict:TransferOperation={...record,status:'conflict',message:'Дані змінилися після перегляду. Перевірте переміщення заново.'};await this.journal.save(conflict);this.session.assert(owner.revision);return conflict;}
    }
    await this.session.confirmMfa(code,owner.revision);this.session.assert(owner.revision);
    const pending:TransferOperation={...record,status:'pending',message:'Результат невідомий. Повторіть збережений запит після перевірки зв’язку.'};await this.journal.save(pending);this.session.assert(owner.revision);
    try{const path=record.phase==='dispatch'?'/api/erp/transfers/dispatch':'/api/erp/transfers/'+record.transferId+'/'+record.phase;
      const body=record.phase==='dispatch'?dispatchBody(record.transferId,record.dispatch!,record.review.fingerprint):{expectedFingerprint:record.review.fingerprint,reason:record.reason};
      const response=await this.session.write('POST',path,body);
      if(response.status>=400&&response.status<500){const rejected:TransferOperation={...pending,status:retry?'pending':'conflict',message:'Сервер відхилив дію. Перевірте стан переміщення, права та контур.'};await this.journal.save(rejected);this.session.assert(owner.revision);return rejected;}
      if(response.status!==200)throw new Error('uncertain');const r=object(response.body);if(r.transferId!==record.transferId||r.phase!==record.phase||typeof r.replayed!=='boolean')throw new Error('identity');
      const posted:TransferOperation={...record,status:'posted',result:{documentId:locationId(r.documentId),postingId:locationId(r.postingId),eventId:locationId(r.eventId),replayed:r.replayed},message:undefined};
      // Persist proof for the original owner even if the window was locked while the server committed.
      await this.journal.save(posted);this.session.assert(owner.revision);return posted;
    }catch(error){this.session.assert(owner.revision);if((error as DesktopError).code==='journal_unavailable')throw error;return pending;}
  });}
}
