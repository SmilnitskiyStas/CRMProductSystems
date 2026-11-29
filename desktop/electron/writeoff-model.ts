import type { WriteOffDraft, WriteOffOperation, WriteOffPhase, WriteOffReview, WriteOffSource } from '../src/shared/contracts';
import { quantity } from './adjustment-journal';
import { fingerprint, money, object, decimalToken } from './receiving-model';
import { date } from './transfer-model';
import { DesktopError, locationId, serverAddress } from './security';
import { EncryptedRecordJournal, type JournalCipher } from './encrypted-journal';
const invalid=()=>new DesktopError('writeoff_protocol','Дані списання неповні або застарілі. Оновіть сервер і перегляд.');
const nullable=(v:unknown):string|null=>v===null?null:typeof v==='string'?v:(()=>{throw invalid();})();
const amount=(v:unknown):string|null=>v===null?null:money(String(v));
const optionalId=(v:unknown):string|null=>v===null?null:locationId(v);
export const managers=['enterprise_admin','network_manager','store_manager'];
export const writeOffReasons=['expired','damaged','theft','production_loss','other'];
export function actionReason(phase:WriteOffPhase,value:unknown):string|null{if(!['approve','reject','reverse'].includes(phase))throw invalid();if(phase==='approve')return null;if(typeof value!=='string'||value.trim().length<15||value.trim().length>500||/[\x00-\x1f\x7f-\x9f]/.test(value))throw new DesktopError('reason','Укажіть причину рішення: 15–500 символів без перенесень.');return value.trim();}
export function explanation(reason:unknown,notes:unknown):{reason:string;notes:string|null}{if(typeof reason!=='string'||!writeOffReasons.includes(reason)||typeof notes!=='string'||notes.trim().length>100||/[\x00-\x1f\x7f-\x9f]/.test(notes)||reason!=='expired'&&notes.trim().length<15)throw new DesktopError('reason','Виберіть причину та пояснення списання: 15–100 символів.');return{reason,notes:notes.trim()||null};}
export function parseSource(value:unknown):WriteOffSource{
  const v=object(value);if(!['pending_approval','approved','rejected','reversed'].includes(v.status)||!Array.isArray(v.items)||v.items.length<1||v.items.length>100||typeof v.hasUnknownRetailAmounts!=='boolean'||typeof v.hasUnknownPurchaseAmounts!=='boolean')throw invalid();
  const items=v.items.map((raw:unknown)=>{const x=object(raw);if(typeof x.isReturnedToSupplier!=='boolean')throw invalid();return{id:locationId(x.id),productId:locationId(x.productId),productStockId:optionalId(x.productStockId),quantity:quantity(String(x.quantity)),unitPrice:amount(x.unitPrice),lossAmount:amount(x.lossAmount),unitPricePurchase:amount(x.unitPricePurchase),lossAmountPurchase:amount(x.lossAmountPurchase),isReturnedToSupplier:x.isReturnedToSupplier,reimbursementType:nullable(x.reimbursementType),reimbursementValue:amount(x.reimbursementValue),reimbursementAmount:amount(x.reimbursementAmount)};});
  if(new Set(items.map(x=>x.id)).size!==items.length||items.some(x=>x.quantity==='0.00')||typeof v.createdAt!=='string'||!Number.isFinite(Date.parse(v.createdAt))||v.approvedAt!==null&&(typeof v.approvedAt!=='string'||!Number.isFinite(Date.parse(v.approvedAt))))throw invalid();
  return{tenantId:locationId(v.tenantId),id:locationId(v.id),locationId:locationId(v.locationId),status:v.status,reason:nullable(v.reason),notes:nullable(v.notes),pdfUrl:nullable(v.pdfUrl),totalLossAmount:amount(v.totalLossAmount),totalLossAmountPurchase:amount(v.totalLossAmountPurchase),totalReimbursementAmount:amount(v.totalReimbursementAmount),createdBy:optionalId(v.createdBy),createdAt:v.createdAt,approvedBy:optionalId(v.approvedBy),approvedAt:nullable(v.approvedAt),hasUnknownRetailAmounts:v.hasUnknownRetailAmounts,hasUnknownPurchaseAmounts:v.hasUnknownPurchaseAmounts,items};
}
export function parseReview(value:unknown,id:string,phase:WriteOffPhase,tenant:string,location:string):WriteOffReview{
  const v=object(value);if(v.supportsDesktopReview!==true||v.writeOffId!==id||v.locationId!==location||v.phase!==phase||['configured','ready','canPost'].some(k=>typeof v[k]!=='boolean')||!Array.isArray(v.batches)||v.batches.length>100||phase==='reject'&&v.batches.length!==0||phase!=='reject'&&!v.batches.length)throw invalid();
  const source=parseSource(v.source);if(source.tenantId!==tenant||source.locationId!==location||source.id!==id||source.status!==(phase==='reverse'?'approved':'pending_approval'))throw invalid();
  const batches=v.batches.map((raw:unknown)=>{const b=object(raw);if(typeof b.name!=='string'||!b.name.trim()||b.name.length>500||typeof b.unit!=='string'||!b.unit.trim()||b.unit.length>24||typeof b.qualityStatus!=='string'||!Array.isArray(b.allocations)||b.allocations.length<1||b.allocations.length>100||b.exactUnitCost!==null&&(typeof b.exactUnitCost!=='string'||!/^(0|[1-9]\d{0,13})\.\d{4}$/.test(b.exactUnitCost)))throw invalid();
    return{batchId:locationId(b.batchId),itemId:locationId(b.itemId),name:b.name,unit:b.unit,batchNumber:nullable(b.batchNumber),expiryDate:date(b.expiryDate),availableQuantity:quantity(String(b.availableQuantity)),quantity:quantity(String(b.quantity)),unitCost:b.exactUnitCost as string|null,qualityStatus:b.qualityStatus,allocations:b.allocations.map((raw:unknown)=>{const a=object(raw);return{sourceItemId:locationId(a.sourceItemId),quantity:quantity(String(a.quantity)),retailLoss:amount(a.retailLoss)};})};});
  if(new Set(batches.map(x=>x.batchId)).size!==batches.length)throw invalid();
  if(phase!=='reject'){
    const totals=new Map<string,bigint>();for(const b of batches){if(b.quantity==='0.00'||new Set(b.allocations.map(a=>a.sourceItemId)).size!==b.allocations.length)throw invalid();let sum=0n;for(const a of b.allocations){const line=source.items.find(x=>x.id===a.sourceItemId);if(!line||line.productId!==b.itemId||a.quantity==='0.00'||line.productStockId&&line.productStockId!==b.batchId)throw invalid();const q=BigInt(a.quantity.replace('.',''));sum+=q;totals.set(line.id,(totals.get(line.id)??0n)+q);}if(sum!==BigInt(b.quantity.replace('.','')))throw invalid();}
    if(source.items.some(x=>totals.get(x.id)!==BigInt(x.quantity.replace('.',''))))throw invalid();
  }
  return{writeOffId:id,locationId:location,phase,fingerprint:fingerprint(v.fingerprint),configured:v.configured,ready:v.ready,canPost:v.canPost,source,batches};
}
export function draftBody(draft:WriteOffDraft):unknown{return{requestId:draft.requestId,locationId:draft.locationId,reason:draft.reason,notes:draft.notes,items:draft.items.map(x=>({itemId:x.itemId,quantity:decimalToken(x.quantity)}))};}
export function validateOperation(op:WriteOffOperation):void{
  if(!op||!['saving','draft','review','pending','conflict','posted'].includes(op.status)||!Number.isFinite(Date.parse(op.createdAt)))throw invalid();
  for(const id of [op.requestId,op.writeOffId,op.tenantId,op.actorId,op.locationId])locationId(id);if(serverAddress(op.server,true)!==op.server||actionReason(op.phase,op.reason)!==op.reason)throw invalid();
  if(op.draft){const d=op.draft;explanation(d.reason,d.notes??'');if(d.requestId!==op.writeOffId||d.locationId!==op.locationId||!Array.isArray(d.items)||d.items.length<1||d.items.length>100||new Set(d.items.map(x=>x.itemId)).size!==d.items.length)throw invalid();for(const i of d.items){locationId(i.itemId);if(quantity(i.quantity)!==i.quantity||i.quantity==='0.00'||typeof i.name!=='string')throw invalid();}}
  if(['saving','draft'].includes(op.status)){if(!op.draft||op.requestId!==op.writeOffId)throw invalid();}
  else if(!op.review&&!(op.draft&&op.status==='conflict'))throw invalid();
  if(op.review){const r=op.review;parseReview({...r,supportsDesktopReview:true,batches:r.batches.map(b=>({...b,exactUnitCost:b.unitCost}))},op.writeOffId,op.phase,op.tenantId,op.locationId);}
  if(op.status==='posted'){if(!op.result||typeof op.result.replayed!=='boolean')throw invalid();locationId(op.result.documentId);if(op.phase==='reject'){if(op.result.postingId!==null||op.result.eventId!==null)throw invalid();}else{locationId(op.result.postingId);locationId(op.result.eventId);}}
}
export class EncryptedWriteOffJournal extends EncryptedRecordJournal<WriteOffOperation>{constructor(path:string,cipher:JournalCipher){super(path,cipher,validateOperation,50);}}
