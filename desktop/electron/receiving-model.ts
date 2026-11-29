import {RECEIPT_MAX_LINES,LEGACY_RECEIPT_MAX_LINES,RECEIPT_JOURNAL_BYTES} from '../src/shared/receipt-limits';
import type { ReceiptWork, ReceiptLineEdit, ReceiptSource, ReceivingContext, ReceivingOperation } from '../src/shared/contracts';
import { DesktopError, locationId, text, uuid } from './security';
import { quantity } from './adjustment-journal';
import { EncryptedRecordJournal, type JournalCipher } from './encrypted-journal';
export function object(value:unknown):Record<string,any>{if(!value||typeof value!=='object'||Array.isArray(value))throw new DesktopError('response_format','Некоректні дані накладної.');return value as Record<string,any>;}
export function fingerprint(value:unknown):string{if(typeof value!=='string'||!/^[0-9a-f]{64}$/.test(value))throw new DesktopError('receiving_protocol','API не повернув чинну версію накладної. Оновіть сервер і дані.');return value;}
export const nullableText=(value:unknown):string|null=>value==null?null:String(value);
export function money(value:unknown):string{
  if(typeof value!=='string'||!/^\d{1,10}([.,]\d{1,2})?$/.test(value.trim()))throw new DesktopError('money','Закупівельна ціна має містити до двох десяткових знаків і бути невід’ємною.');
  const [whole,fraction='']=value.trim().replace(',','.').split('.');return `${BigInt(whole)}.${fraction.padEnd(2,'0')}`;
}
export function decimalToken(value:string):unknown{
  if(!/^(0|[1-9]\d{0,9})\.\d{2}$/.test(value))throw new DesktopError('decimal_wire','Неканонічне десяткове значення.');
  const raw=(JSON as unknown as {rawJSON?:(value:string)=>unknown}).rawJSON;
  if(!raw)throw new DesktopError('precision_unavailable','Ця версія застосунку не підтримує точне збереження кількостей.');
  return raw(value);
}
function date(value:unknown):string{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw new DesktopError('expiry','Укажіть чинну дату придатності для кожного рядка.');return value;
}
export function parseReceipt(value:unknown,selected?:string):ReceiptSource{
  const r=object(value);const id=locationId(r.id),location=locationId(r.destinationStoreId);
  if(selected&&location!==selected)throw new DesktopError('scope_mismatch','Накладна належить іншій локації.');
  if(!Array.isArray(r.items)||r.items.length<1||r.items.length>RECEIPT_MAX_LINES)throw new DesktopError('receipt_lines',`Накладна має містити від 1 до ${RECEIPT_MAX_LINES} рядків.`);
  if(!['draft','ordered','in_transit','received','cancelled'].includes(r.status))throw new DesktopError('receipt_status','Невідомий стан накладної.');
  const items=r.items.map((value:unknown)=>{const x=object(value);return{id:locationId(x.id),productId:locationId(x.productId),productName:String(x.productName??'').slice(0,500),productBarcode:nullableText(x.productBarcode),unit:nullableText(x.unit),quantityOrdered:quantity(String(x.quantityOrdered)),quantityReceived:x.quantityReceived==null?null:quantity(String(x.quantityReceived)),pricePurchase:x.pricePurchase==null?null:money(String(x.pricePurchase)),expiryDate:x.expiryDate==null?null:date(x.expiryDate),batchNumber:nullableText(x.batchNumber),discrepancyNotes:nullableText(x.discrepancyNotes)};});
  if(new Set(items.map(x=>x.id)).size!==items.length)throw new DesktopError('receipt_lines','Накладна містить повторні ідентифікатори рядків.');
  const work=r.receivingWork==null?undefined:parseWork(r.receivingWork,id,location);if(work?.active){const ids=work.groups.flatMap(g=>g.lineIds);if(ids.length!==items.length||items.some(l=>!ids.includes(l.id)))throw new DesktopError('receiving_protocol','Категорії не охоплюють усі рядки накладної.');}
  return{...(work?{receivingWork:work}:{}),id,destinationStoreId:location,destinationStoreName:String(r.destinationStoreName??''),supplierId:r.supplierId==null?null:locationId(r.supplierId),supplierName:nullableText(r.supplierName),status:r.status,viaCentralStore:r.viaCentralStore===true,expectedAt:r.expectedAt==null?null:date(r.expectedAt),notes:nullableText(r.notes),source:String(r.source??'manual'),takenByUserId:r.takenByUserId==null?null:locationId(r.takenByUserId),receivingFingerprint:fingerprint(r.receivingFingerprint),items,receivedAt:nullableText(r.receivedAt),erpDocumentId:r.erpDocumentId==null?null:locationId(r.erpDocumentId),erpPostingId:r.erpPostingId==null?null:locationId(r.erpPostingId),erpReplayed:r.erpReplayed===true};
}
export function parseWork(value:unknown,id:string,location:string):ReceiptWork{
 const v=object(value);if(v.receiptId!==id||v.locationId!==location||typeof v.active!=='boolean'||typeof v.open!=='boolean'||!Array.isArray(v.groups)||v.groups.length>RECEIPT_MAX_LINES)throw new DesktopError('receiving_protocol','Некоректний розподіл категорій.');
 const groups=v.groups.map((value:unknown)=>{const g=object(value);if(typeof g.key!=='string'||g.key.length>100||typeof g.name!=='string'||g.name.length>500||!Array.isArray(g.lineIds)||g.lineIds.length<1||g.lineIds.length>RECEIPT_MAX_LINES||typeof g.ready!=='boolean')throw new DesktopError('receiving_protocol','Некоректна категорія.');return{key:g.key,name:g.name,lineIds:g.lineIds.map(locationId),ownerId:g.ownerId==null?null:locationId(g.ownerId),ownerName:nullableText(g.ownerName),fingerprint:fingerprint(g.fingerprint),ready:g.ready,completedAt:nullableText(g.completedAt)};});
 const ids=groups.flatMap(g=>g.lineIds);if(new Set(groups.map(g=>g.key)).size!==groups.length||new Set(ids).size!==ids.length||ids.length>RECEIPT_MAX_LINES||v.active!==Boolean(groups.length))throw new DesktopError('receiving_protocol','Рядки категорій повторюються або відсутні.');
 return{receiptId:id,locationId:location,active:v.active,open:v.open,groups};
}
export function parseContext(value:unknown,id:string,location:string):ReceivingContext{
  const v=object(value);if(v.receiptId!==id||v.locationId!==location||['configured','fenced','canReceive'].some(k=>typeof v[k]!=='boolean'))throw new DesktopError('receiving_protocol','Не вдалося перевірити контур приймання.');
  const max=v.maxReceiptLines??LEGACY_RECEIPT_MAX_LINES;if(!Number.isInteger(max)||max<1||max>RECEIPT_MAX_LINES)throw new DesktopError('receiving_protocol','Некоректний ліміт рядків приймання.');
  return{maxReceiptLines:max,receiptId:id,locationId:location,fingerprint:fingerprint(v.fingerprint),configured:v.configured,fenced:v.fenced,canReceive:v.canReceive,supportsReviewedEdits:v.supportsReviewedEdits===true};
}
export function normalizeEdits(source:ReceiptSource,input:ReceiptLineEdit[],allowZero=false,draft=false):ReceiptLineEdit[]{
  if(!Array.isArray(input)||input.length!==source.items.length||new Set(input.map(x=>x.itemId)).size!==source.items.length)throw new DesktopError('receipt_lines','Потрібно переглянути всі рядки накладної.');
  const byId=new Map(input.map(x=>[x.itemId,x]));
  const normalized=source.items.map((line,index)=>{try{
    const edit=byId.get(line.id);if(!edit)throw new DesktopError('receipt_lines','Склад рядків змінився. Оновіть накладну.');
    const received=quantity(edit.quantityReceived),price=edit.pricePurchase==null?null:money(edit.pricePurchase);
    if(price===null&&line.pricePurchase!==null)throw new DesktopError('money','Відому закупівельну ціну не можна залишити порожньою. Збережіть поточну або введіть уточнену.');
    const batch=typeof edit.batchNumber==='string'?edit.batchNumber.trim():'';if(batch.length>100||/[\x00-\x1f\x7f-\x9f]/.test(batch))throw new DesktopError('batch','Перевірте номер партії: до 100 символів без перенесень.');
    const notes=edit.discrepancyNotes==null||edit.discrepancyNotes.trim()===''?null:text(edit.discrepancyNotes,500,'Примітка розбіжності').trim();
    if(!line.unit||line.unit.length>24||!line.productName.trim())throw new DesktopError('receipt_item','Товар має містити назву та одиницю обліку.');
    if(price!==null&&BigInt(received.replace('.',''))*BigInt(price.replace('.',''))>99999999999900n)throw new DesktopError('money','Вартість рядка перевищує допустиму суму.');
    return{itemId:line.id,quantityReceived:received,pricePurchase:price,expiryDate:draft&&edit.expiryDate===''?'':date(edit.expiryDate),batchNumber:batch,discrepancyNotes:notes};
  }catch(e){if(e instanceof DesktopError)throw new DesktopError(e.code,`Рядок ${index+1}: ${e.message}`,e.status);throw e;}});
  if(!allowZero&&!normalized.some(x=>x.quantityReceived!=='0.00'))throw new DesktopError('receipt_empty','Для приймання потрібен хоча б один рядок із додатною кількістю.');
  return normalized;
}
export function intendedMatches(source:ReceiptSource,op:ReceivingOperation,received=false):boolean{
  const base=op.snapshot;
  if(source.id!==op.receiptId||source.destinationStoreId!==op.locationId||source.supplierId!==base.supplierId||source.viaCentralStore!==base.viaCentralStore||(source.status!==base.status&&!(received&&source.status==='received'))||source.expectedAt!==base.expectedAt||source.notes!==base.notes||source.source!==base.source||source.takenByUserId!==base.takenByUserId||source.items.length!==op.edits.length)return false;
  const actual=new Map(source.items.map(x=>[x.id,x])),original=new Map(base.items.map(x=>[x.id,x]));
  return op.edits.every(edit=>{const line=actual.get(edit.itemId),old=original.get(edit.itemId);return line&&old&&line.productId===old.productId&&line.quantityOrdered===old.quantityOrdered&&line.quantityReceived===edit.quantityReceived&&line.pricePurchase===edit.pricePurchase&&line.expiryDate===edit.expiryDate&&(line.batchNumber??'')===edit.batchNumber&&line.discrepancyNotes===edit.discrepancyNotes;});
}
export { receivingValue as receiptValue } from '../src/shared/receiving-value';
export class EncryptedReceivingJournal extends EncryptedRecordJournal<ReceivingOperation>{
  constructor(path:string,cipher:JournalCipher){super(path,cipher,op=>{
    if(!op||['requestId','tenantId','actorId','receiptId','locationId'].some(key=>typeof(op as any)[key]!=='string'||!uuid.test((op as any)[key]))||typeof op.server!=='string'||!['saving','review','pending','conflict','posted'].includes(op.status))throw new Error('record');
    fingerprint(op.sourceFingerprint);fingerprint(op.fingerprint);const snapshot=parseReceipt(op.snapshot,op.locationId);if(snapshot.id!==op.receiptId)throw new Error('scope');normalizeEdits(snapshot,op.edits);
  },50,RECEIPT_JOURNAL_BYTES);}
}
