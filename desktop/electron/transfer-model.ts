import type { DispatchInput, TransferOperation, TransferPhase, TransferReview, TransferSource } from '../src/shared/contracts';
import { quantity } from './adjustment-journal';
import { decimalToken, fingerprint, object } from './receiving-model';
import { DesktopError, locationId, serverAddress, uuid } from './security';
import { EncryptedRecordJournal, type JournalCipher } from './encrypted-journal';

const invalid=()=>new DesktopError('transfer_protocol','Дані переміщення неповні або застарілі. Оновіть сервер і перегляд.');
export function date(value:unknown):string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw invalid();return value;
}
function label(value:unknown,max=500):string{if(typeof value!=='string'||!value.trim()||value.length>max)throw invalid();return value;}
function batchNumber(value:unknown):string|null{if(value===null)return null;if(typeof value!=='string'||value.length>100)throw invalid();return value;}
export function reason(phase:TransferPhase,value:unknown):string|null{
  if(phase!=='cancel')return null;
  if(typeof value!=='string'||!value.trim()||value.trim().length>500||/[\x00-\x1f\x7f-\x9f]/.test(value))throw new DesktopError('reason','Укажіть причину скасування: до 500 символів без перенесень.');return value.trim();
}
export function dispatchInput(value:DispatchInput):DispatchInput{
  const v=object(value),from=locationId(v.fromLocationId),to=locationId(v.toLocationId);
  if(from===to||!['store_to_store','cs_to_store','store_to_production','production_to_store'].includes(v.transferType)||typeof v.notes!=='string'||v.notes.length>2000||!Array.isArray(v.items)||v.items.length<1||v.items.length>100)throw new DesktopError('transfer_input','Перевірте локації, тип і 1–100 партій переміщення.');
  const items=v.items.map((raw:unknown)=>{const x=object(raw),q=quantity(x.quantity);if(q==='0.00')throw new DesktopError('quantity','Кількість відправлення має бути додатною.');return{batchId:locationId(x.batchId),quantity:q};}).sort((a,b)=>a.batchId.localeCompare(b.batchId));
  if(new Set(items.map(x=>x.batchId)).size!==items.length)throw new DesktopError('transfer_input','Партії не повинні повторюватися.');
  return{fromLocationId:from,toLocationId:to,transferType:v.transferType,notes:v.notes.trim(),items};
}
export function dispatchBody(id:string,input:DispatchInput,expected?:string):unknown{return{requestId:id,...input,items:input.items.map(x=>({batchId:x.batchId,quantity:decimalToken(x.quantity)})),...(expected?{expectedFingerprint:expected}:{})};}
export function parseSource(value:unknown,selected:string):TransferSource{
  const v=object(value),from=locationId(v.fromStoreId),to=locationId(v.toStoreId);
  if(from===to||![from,to].includes(selected)||!['pending','in_transit','received','cancelled'].includes(v.status)||!Array.isArray(v.items)||v.items.length<1||v.items.length>100)throw invalid();
  const items=v.items.map((raw:unknown)=>{const x=object(raw),q=quantity(String(x.quantity));if(q==='0.00')throw invalid();return{batchId:locationId(x.productStockId),productId:locationId(x.productId),productName:label(x.productName),quantity:q,expiryDate:date(x.expiryDate),batchNumber:batchNumber(x.batchNumber)};});
  if(new Set(items.map(x=>x.batchId)).size!==items.length||typeof v.createdAt!=='string'||!Number.isFinite(Date.parse(v.createdAt)))throw invalid();
  return{id:locationId(v.id),fromStoreId:from,fromStoreName:label(v.fromStoreName),toStoreId:to,toStoreName:label(v.toStoreName),status:v.status,transferType:v.transferType==null?null:label(v.transferType,50),notes:v.notes==null?null:String(v.notes).slice(0,2000),createdAt:v.createdAt,items};
}
export function parseReview(value:unknown,id:string,phase:TransferPhase):TransferReview{
  const v=object(value);
  if(v.transferId!==id||v.phase!==phase||v.supportsDesktopReview!==true||['configured','ready','canPost'].some(k=>typeof v[k]!=='boolean')||!Array.isArray(v.lines)||v.lines.length<1||v.lines.length>100)throw invalid();
  const lines=v.lines.map((raw:unknown)=>{const x=object(raw);if(x.exactUnitCost!==null&&(typeof x.exactUnitCost!=='string'||!/^(0|[1-9]\d{0,13})\.\d{4}$/.test(x.exactUnitCost)))throw invalid();
    const q=quantity(String(x.quantity));if(q==='0.00')throw invalid();return{batchId:locationId(x.batchId),itemId:locationId(x.itemId),itemName:label(x.itemName),unit:label(x.unit,24),quantity:q,availableQuantity:x.availableQuantity===null?null:quantity(String(x.availableQuantity)),batchNumber:batchNumber(x.batchNumber),expiryDate:date(x.expiryDate),qualityStatus:label(x.qualityStatus,50),unitCost:x.exactUnitCost as string|null};});
  if(new Set(lines.map(x=>x.batchId)).size!==lines.length)throw invalid();
  return{transferId:id,phase,fingerprint:fingerprint(v.fingerprint),configured:v.configured,ready:v.ready,canPost:v.canPost,lines};
}
export function matches(review:TransferReview,input:DispatchInput|TransferSource):boolean{
  if(review.lines.length!==input.items.length)return false;
  if('id'in input)return review.lines.every(line=>input.items.some(x=>x.batchId===line.batchId&&x.quantity===line.quantity&&x.productId===line.itemId&&x.expiryDate===line.expiryDate&&x.batchNumber===line.batchNumber));
  return review.lines.every(line=>input.items.some(x=>x.batchId===line.batchId&&x.quantity===line.quantity));
}
export function validateOperation(op:TransferOperation):void{
  if(!op||['requestId','tenantId','actorId','locationId','transferId'].some(k=>typeof(op as any)[k]!=='string'||!uuid.test((op as any)[k]))||!['dispatch','receive','cancel'].includes(op.phase)||!['review','pending','conflict','posted'].includes(op.status)||!Number.isFinite(Date.parse(op.createdAt)))throw invalid();
  if(serverAddress(op.server,true)!==op.server||reason(op.phase,op.reason)!==op.reason||op.review.transferId!==op.transferId||op.review.phase!==op.phase)throw invalid();fingerprint(op.review.fingerprint);
  const r=op.review;parseReview({...r,supportsDesktopReview:true,lines:r.lines.map(x=>({...x,exactUnitCost:x.unitCost}))},op.transferId,op.phase);
  if(op.phase==='dispatch'){if(!op.dispatch||op.transferId!==op.requestId||op.locationId!==op.dispatch.fromLocationId||!matches(r,dispatchInput(op.dispatch)))throw invalid();}
  else{if(!op.source||op.source.id!==op.transferId||op.locationId!==(op.phase==='receive'?op.source.toStoreId:op.source.fromStoreId)||!matches(r,op.source))throw invalid();parseSource({...op.source,items:op.source.items.map(x=>({...x,productStockId:x.batchId}))},op.locationId);}
  if(op.status==='posted'&&(!op.result||['documentId','postingId','eventId'].some(k=>!uuid.test((op.result as any)[k]))||typeof op.result.replayed!=='boolean'))throw invalid();
}
export class EncryptedTransferJournal extends EncryptedRecordJournal<TransferOperation>{constructor(path:string,cipher:JournalCipher){super(path,cipher,validateOperation,50);}}
