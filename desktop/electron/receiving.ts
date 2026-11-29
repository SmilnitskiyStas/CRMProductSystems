import { randomUUID } from 'node:crypto';
import type { ReceiptWork, ReceiptWorkCommand, ReceiptEditRequest, ReceiptPage, ReceiptQuery, ReceivingDetails, ReceivingOperation, User } from '../src/shared/contracts';
import { DesktopError, locationId } from './security';
import type { RecordJournal } from './encrypted-journal';
import type { WireResponse } from './transport';
import { decimalToken, fingerprint, intendedMatches, normalizeEdits, object, parseWork, parseContext, parseReceipt } from './receiving-model';
export interface ReceivingSession {
  capture():{server:string;tenantId:string;actorId:string;revision:number};
  assert(revision:number):void;
  currentUser():Promise<User>;
  read(path:string):Promise<unknown>;
  confirmMfa(code:unknown,revision:number):Promise<void>;
  write(method:'POST'|'PUT',path:string,body:unknown):Promise<WireResponse>;
  exclusive<T>(run:()=>Promise<T>):Promise<T>;
}
export class ReceivingWorkflow{
  constructor(private session:ReceivingSession,private journal:RecordJournal<ReceivingOperation>){}
  private async access():Promise<void>{const user=await this.session.currentUser();if(!['enterprise_admin','network_manager','store_manager','storekeeper'].includes(user.role))throw new DesktopError('forbidden','Приймання доступне менеджеру або комірнику.',403);if(!user.twoFactorEnabled)throw new DesktopError('mfa_setup_required','Налаштуйте MFA у профілі перед прийманням товарів.');}
  async list(query:ReceiptQuery):Promise<ReceiptPage>{
    const location=locationId(query?.locationId);
    if(!Number.isInteger(query.page)||query.page<1||query.page>100000||typeof query.search!=='string'||query.search.length>200||!['','draft','ordered','in_transit','received','cancelled'].includes(query.status))throw new DesktopError('validation','Перевірте фільтри накладних.');
    const owner=this.session.capture();const q=new URLSearchParams({store_id:location,page:String(query.page),pageSize:'50',search:query.search,status:query.status});let body:Record<string,any>,summaries=false;
    try{const response=object(await this.session.read('/api/erp/receipts?'+q));this.session.assert(owner.revision);if(response.protocol!=='receipts.desktop.v1')throw new DesktopError('receiving_protocol','Некоректний протокол списку накладних.');body=object(response.data);summaries=true;}
    catch(e){this.session.assert(owner.revision);if((e as DesktopError).status!==404)throw e;body=object(await this.session.read('/api/receipts?'+q));this.session.assert(owner.revision);}
    if(!Array.isArray(body.items)||body.items.length>50||!Number.isInteger(body.totalCount)||body.totalCount<0||body.page!==query.page||body.pageSize!==50||!Number.isInteger(body.totalPages))throw new DesktopError('response_format','Не вдалося прочитати список накладних.');
    return{items:body.items.map((value:unknown)=>{const r=object(value);if(r.destinationStoreId!==location||(summaries?!Number.isSafeInteger(r.itemCount)||r.itemCount<0:!Array.isArray(r.items)))throw new DesktopError('scope_mismatch','Накладні не відповідають вибраній локації.');return{id:locationId(r.id),destinationStoreId:location,supplierName:r.supplierName==null?null:String(r.supplierName),status:String(r.status),expectedAt:r.expectedAt==null?null:String(r.expectedAt),itemCount:summaries?r.itemCount:r.items.length};}),totalCount:body.totalCount,page:query.page,totalPages:body.totalPages};
  }
  async detail(id:unknown,location:unknown):Promise<ReceivingDetails>{
    const owner=this.session.capture();
    const receipt=locationId(id),selected=locationId(location);const source=parseReceipt(await this.session.read('/api/receipts/'+receipt),selected);
    this.session.assert(owner.revision);
    if(source.id!==receipt)throw new DesktopError('scope_mismatch','Ідентифікатор накладної не відповідає запиту.');
    const context=parseContext(await this.session.read('/api/erp/receipts/'+receipt+'/receiving'),receipt,selected);
    this.session.assert(owner.revision);
    if(context.fingerprint!==source.receivingFingerprint)throw new DesktopError('receipt_changed','Накладна змінилася під час читання. Оновіть її.');
    return{source,context};
  }
  async work(id:unknown,location:unknown):Promise<ReceiptWork|null>{
    const owner=this.session.capture(),receipt=locationId(id),selected=locationId(location);
    try{const response=await this.session.read('/api/receipts/'+receipt+'/category-work');this.session.assert(owner.revision);return parseWork(response,receipt,selected);}
    catch(e){this.session.assert(owner.revision);if((e as DesktopError).status===404)return null;throw e;}
  }
  async changeWork(id:unknown,location:unknown,input:ReceiptWorkCommand):Promise<ReceiptWork>{return this.session.exclusive(async()=>{
    const owner=this.session.capture(),receipt=locationId(id),selected=locationId(location);
    const user=await this.session.currentUser();this.session.assert(owner.revision);
    if(!['enterprise_admin','network_manager','store_manager','storekeeper'].includes(user.role))throw new DesktopError('forbidden','Недостатньо прав для приймання.',403);
    if(!input||!['start','take','release','reopen','save'].includes(input.action))throw new DesktopError('validation','Невідома дія категорії.');
    const work=await this.work(receipt,selected);this.session.assert(owner.revision);
    if(!work||!work.open)throw new DesktopError('receipt_closed','Потрібен новий API та відкрита накладна.');
    const command:Record<string,unknown>={action:input.action};
    if(input.action!=='start'){
      const group=work.groups.find(g=>g.key===input.key);if(!group)throw new DesktopError('receipt_category_conflict','Оновіть категорії.');command.key=group.key;
      if(input.action==='take'&&input.lineIds!==undefined){if(!Array.isArray(input.lineIds)||input.lineIds.length<1||input.lineIds.length>group.lineIds.length||new Set(input.lineIds).size!==input.lineIds.length||input.lineIds.some(id=>!group.lineIds.includes(id)))throw new DesktopError('validation','Оберіть рядки цієї категорії.');command.lineIds=input.lineIds.map(locationId);}
      if(input.action==='save'){
        if(group.ownerId!==owner.actorId||!input.save||typeof input.save.complete!=='boolean')throw new DesktopError('receipt_category_conflict','Категорія належить іншому менеджеру.');
        const source=parseReceipt(await this.session.read('/api/receipts/'+receipt),selected);this.session.assert(owner.revision);
        const lines=new Set(group.lineIds);if(source.id!==receipt||source.items.filter(x=>lines.has(x.id)).length!==lines.size)throw new DesktopError('receipt_category_conflict','Склад категорії змінився.');
        const edits=normalizeEdits({...source,items:source.items.filter(x=>lines.has(x.id))},input.save.items,true,!input.save.complete);
        command.save={requestId:locationId(input.save.requestId),expectedFingerprint:fingerprint(input.save.expectedFingerprint),complete:input.save.complete,items:edits.map(e=>({...e,expiryDate:e.expiryDate||null,quantityReceived:decimalToken(e.quantityReceived),pricePurchase:e.pricePurchase===null?null:decimalToken(e.pricePurchase)}))};
      }
    }
    this.session.assert(owner.revision);const response=await this.session.write('POST','/api/receipts/'+receipt+'/category-work',command);this.session.assert(owner.revision);
    if(response.status<200||response.status>=300)throw new DesktopError('receipt_category_conflict',typeof (response.body as any)?.error==='string'?(response.body as any).error:'Категорію не збережено. Оновіть стан.',response.status);
    return parseWork(response.body,receipt,selected);
  });}
  async review(id:unknown,location:unknown,expected:unknown):Promise<ReceivingOperation>{return this.session.exclusive(async()=>{
    const owner=this.session.capture();await this.access();this.session.assert(owner.revision);
    const details=await this.detail(locationId(id),locationId(location));this.available(details,owner.actorId,true);
    if(!details.source.receivingWork?.active||!details.source.receivingWork.groups.every(g=>g.ready)||details.context.fingerprint!==fingerprint(expected))throw new DesktopError('receipt_category_conflict','Спочатку завершіть усі категорії та оновіть накладну.',409);
    if((await this.operations()).some(r=>r.receiptId===details.source.id&&!['posted','conflict'].includes(r.status)))throw new DesktopError('pending_receiving','Відкрийте наявну операцію приймання.');
    const edits=normalizeEdits(details.source,details.source.items.map(l=>({itemId:l.id,quantityReceived:l.quantityReceived??l.quantityOrdered,pricePurchase:l.pricePurchase,expiryDate:l.expiryDate??'',batchNumber:l.batchNumber??'',discrepancyNotes:l.discrepancyNotes})));
    const record:ReceivingOperation={requestId:randomUUID(),...owner,receiptId:details.source.id,locationId:details.source.destinationStoreId,status:'review',createdAt:new Date().toISOString(),sourceFingerprint:details.context.fingerprint,fingerprint:details.context.fingerprint,snapshot:details.source,edits};
    await this.journal.save(record);this.session.assert(owner.revision);return record;
  });}
  async operations():Promise<ReceivingOperation[]>{const owner=this.session.capture();const rows=await this.journal.list();this.session.assert(owner.revision);return rows.filter(r=>r.server===owner.server&&r.tenantId===owner.tenantId&&r.actorId===owner.actorId);}
  private async owned(id:unknown):Promise<ReceivingOperation>{const row=(await this.operations()).find(r=>r.requestId===locationId(id));if(!row)throw new DesktopError('not_found','Операція приймання недоступна.');return row;}
  private available(details:ReceivingDetails,actor:string,open:boolean):void{
    if(!details.context.supportsReviewedEdits)throw new DesktopError('receiving_protocol','Потрібне оновлення сервера для захищеного приймання у Desktop.');
    if(open&&details.source.items.length>details.context.maxReceiptLines)throw new DesktopError('receipt_server_limit',`Сервер підтримує до ${details.context.maxReceiptLines} рядків. Для великої накладної потрібне оновлення API.`);
    if(!details.context.canReceive)throw new DesktopError('inventory_posting_disabled','ERP-приймання для цієї накладної вимкнене або контур не готовий.',409);
    const source=details.source;
    if(open&&!['draft','ordered','in_transit'].includes(source.status))throw new DesktopError('receipt_closed','Накладна вже закрита. Для невідомого результату відкрийте збережену операцію.');
    if(!source.receivingWork?.active&&source.status==='draft'&&source.source==='auto_replenishment'&&source.takenByUserId&&source.takenByUserId!==actor)throw new DesktopError('receipt_held','Накладна перебуває в роботі іншого оператора.',409);
  }
  async prepare(input:ReceiptEditRequest):Promise<ReceivingOperation>{return this.session.exclusive(async()=>{
    const owner=this.session.capture();const id=locationId(input?.receiptId),location=locationId(input?.locationId),expected=fingerprint(input?.fingerprint);
    await this.access();this.session.assert(owner.revision);const details=await this.detail(id,location);this.available(details,owner.actorId,true);
    if(details.context.fingerprint!==expected)throw new DesktopError('receipt_edit_conflict','Накладна змінилася. Оновіть її перед збереженням.',409);
    if((await this.journal.list()).some(r=>r.receiptId===id&&r.tenantId===owner.tenantId&&r.actorId===owner.actorId&&!['posted','conflict'].includes(r.status)))throw new DesktopError('pending_receiving','Для накладної вже є збережена операція. Відкрийте її за початковим підключенням.');
    if(details.source.receivingWork?.active)throw new DesktopError('receipt_category_conflict','Редагуйте рядки через свою категорію.',409);
    const edits=normalizeEdits(details.source,input.items);this.session.assert(owner.revision);
    const record:ReceivingOperation={requestId:randomUUID(),server:owner.server,tenantId:owner.tenantId,actorId:owner.actorId,receiptId:id,locationId:location,status:'saving',createdAt:new Date().toISOString(),sourceFingerprint:expected,fingerprint:expected,snapshot:details.source,edits};
    const body={expectedFingerprint:expected,items:edits.map(e=>({...e,expiryDate:e.expiryDate||null,quantityReceived:decimalToken(e.quantityReceived),pricePurchase:e.pricePurchase===null?null:decimalToken(e.pricePurchase)}))};
    await this.journal.save(record);this.session.assert(owner.revision);
    try{
      const response=await this.session.write('PUT','/api/receipts/'+id+'/items',body);
      this.session.assert(owner.revision);
      if(response.status>=400&&response.status<500){const rejected:ReceivingOperation={...record,status:'conflict',message:'Сервер відхилив збереження. Оновіть накладну, перевірте її стан і права.'};await this.journal.save(rejected);this.session.assert(owner.revision);return rejected;}
      if(response.status<200||response.status>=300)throw new Error('uncertain save');
      const saved=parseReceipt(response.body,location);const current=await this.detail(id,location);
      this.available(current,owner.actorId,true);
      if(saved.id!==id||saved.receivingFingerprint!==current.context.fingerprint||!intendedMatches(saved,record))throw new Error('changed saved source');
      const review:ReceivingOperation={...record,status:'review',fingerprint:saved.receivingFingerprint,snapshot:saved};
      await this.journal.save(review);this.session.assert(owner.revision);return review;
    }catch(error){this.session.assert(owner.revision);if((error as DesktopError).code==='journal_unavailable')throw error;return{...record,message:'Збереження рядків не підтверджене. Перевірте його перед прийманням.'};}
  });}
  async recover(id:unknown):Promise<ReceivingOperation>{return this.session.exclusive(async()=>{
    const owner=this.session.capture();const record=await this.owned(id);
    if(record.status!=='saving')return record;
    await this.access();this.session.assert(owner.revision);const current=await this.detail(record.receiptId,record.locationId);
    const recovered:ReceivingOperation=intendedMatches(current.source,record)?{...record,status:'review',snapshot:current.source,fingerprint:current.context.fingerprint,message:undefined}:{...record,status:'conflict',message:'Поточні рядки не відповідають збереженим змінам. Перегляньте накладну заново; автоматичного збереження немає.'};
    await this.journal.save(recovered);this.session.assert(owner.revision);return recovered;
  });}
  async dismiss(id:unknown):Promise<void>{return this.session.exclusive(async()=>{const row=await this.owned(id);if(['pending','saving'].includes(row.status))throw new DesktopError('pending_receiving','Спочатку перевірте результат збереження або проведення.');await this.journal.remove(row.requestId);});}
  async submit(id:unknown,code:unknown):Promise<ReceivingOperation>{return this.session.exclusive(async()=>{
    const owner=this.session.capture();const record=await this.owned(id);if(record.status==='posted')return record;
    if(!['review','pending'].includes(record.status))throw new DesktopError('receipt_review_required','Спочатку завершіть збереження й перегляд накладної.');
    await this.access();this.session.assert(owner.revision);const current=await this.detail(record.receiptId,record.locationId);const retry=record.status==='pending';this.available(current,owner.actorId,!retry);
    if(!retry&&current.context.fingerprint!==record.fingerprint){const conflict:ReceivingOperation={...record,status:'conflict',message:'Накладна змінилась після перегляду. Оновіть і підтвердьте її заново.'};await this.journal.save(conflict);this.session.assert(owner.revision);return conflict;}
    await this.session.confirmMfa(code,owner.revision);
    const pending:ReceivingOperation={...record,status:'pending',message:'Результат приймання не підтверджено. Використовуйте збережений запит.'};
    await this.journal.save(pending);this.session.assert(owner.revision);
    try{
      const response=await this.session.write('POST','/api/erp/receipts/'+record.receiptId+'/receive',{expectedFingerprint:record.fingerprint});
      if(response.status>=400&&response.status<500){const rejected:ReceivingOperation={...pending,status:retry?'pending':'conflict',message:'Сервер відхилив приймання. Перевірте стан накладної, права та готовність контуру.'};await this.journal.save(rejected);this.session.assert(owner.revision);return rejected;}
      if(response.status<200||response.status>=300)throw new Error('uncertain receive');
      const source=parseReceipt(response.body,record.locationId);
      if(source.id!==record.receiptId||source.status!=='received'||!source.erpDocumentId||!source.erpPostingId||!source.receivedAt||!Number.isFinite(Date.parse(source.receivedAt))||!intendedMatches(source,record,true))throw new Error('receipt mismatch');
      const posted:ReceivingOperation={...record,status:'posted',result:{documentId:source.erpDocumentId,postingId:source.erpPostingId,receivedAt:source.receivedAt,replayed:source.erpReplayed}};
      await this.journal.save(posted);this.session.assert(owner.revision);return posted;
    }catch(error){this.session.assert(owner.revision);if((error as DesktopError).code==='journal_unavailable')throw error;return pending;}
  });}
}
