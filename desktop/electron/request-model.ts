import type { RequestCreateInput,RequestLine,RequestOperation,RequestSide,RequestSource,RequestSummary,RequestShipmentPlan } from '../src/shared/contracts';
import { object,fingerprint } from './receiving-model';
import { decimal,integer,decisionReason } from './production-model';
import { quantity } from './adjustment-journal';
import { parseReview } from './transfer-model';
import { date } from './transfer-model';
import { DesktopError,locationId,serverAddress } from './security';
import { EncryptedRecordJournal,type JournalCipher } from './encrypted-journal';
export const requestStatuses=['draft','submitted','accepted','partial','rejected','fulfilled','cancelled'];
const stages=['none','awaiting_order','planned','in_production','ready','shipped'];
export const invalid=()=>new DesktopError('request_protocol','Дані заявок неповні або застарілі. Оновіть API та перегляд.');
export function unwrapRequest(v:unknown):any{const r=object(v);if(r.protocol!=='requests.desktop.v1')throw invalid();return r.data;}
export function text(v:unknown,max=2000):string{if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f-\x9f]/.test(v))throw invalid();return v;}
const nullable=(v:unknown)=>v===null?null:text(v);
export function side(v:unknown):RequestSide{if(v!=='store'&&v!=='production')throw invalid();return v;}
export function requestQuantity(v:unknown,zero=false):string{const q=quantity(v);if(!zero&&q==='0.00'||BigInt(q.replace('.',''))>999999999n)throw new DesktopError('validation','Кількість: 0,01–9999999,99, до двох десяткових знаків.');return q;}
export function createInput(v:RequestCreateInput):RequestCreateInput{
  const store=locationId(v?.storeLocationId),production=locationId(v?.productionLocationId);if(store===production||!Array.isArray(v.lines)||!v.lines.length||v.lines.length>50||new Set(v.lines.map(l=>l.itemId)).size!==v.lines.length)throw invalid();return{storeLocationId:store,productionLocationId:production,neededBy:date(v.neededBy),notes:text(v.notes).trim(),destinationName:v.destinationName===undefined?undefined:text(v.destinationName,500),lines:v.lines.map(l=>({itemId:locationId(l.itemId),requestedQty:requestQuantity(l.requestedQty),itemName:l.itemName===undefined?undefined:text(l.itemName,500),unit:l.unit===undefined?undefined:text(l.unit,24)})).sort((a,b)=>a.itemId.localeCompare(b.itemId))};
}
export function summary(raw:unknown,location:string,selectedSide:RequestSide):RequestSummary{
  const r=object(raw);if(r[selectedSide==='store'?'storeLocationId':'productionLocationId']!==location||!requestStatuses.includes(r.status)||!stages.includes(r.productionStage))throw invalid();return{id:locationId(r.id),storeLocationId:locationId(r.storeLocationId),productionLocationId:locationId(r.productionLocationId),storeLocationName:text(r.storeLocationName,500),productionLocationName:text(r.productionLocationName,500),neededBy:date(r.neededBy),status:r.status,source:text(r.source,50),productionStage:r.productionStage,lineCount:integer(r.lineCount,1000)};
}
export function source(raw:unknown,id:string,location:string,selectedSide:RequestSide):RequestSource{
  const s=object(raw),r=object(s.request);if(r.id!==id||!Array.isArray(r.lines)||!r.lines.length||r.lines.length>50||['canSubmit','canCancel','canReview'].some(k=>typeof s[k]!=='boolean'))throw invalid();
  const base=summary({...r,lineCount:String(r.lines.length)},location,selectedSide);
  const lines:RequestLine[]=r.lines.map((v:unknown)=>{const l=object(v);if(typeof l.hasRecipe!=='boolean'||!Array.isArray(l.linkedOrders)||l.linkedOrders.length>1000)throw invalid();return{id:locationId(l.id),itemId:locationId(l.itemId),itemName:text(l.itemName,500),unit:text(l.unit,24),requestedQty:decimal(l.requestedQty,3),acceptedQty:l.acceptedQty===null?null:decimal(l.acceptedQty,3),reason:nullable(l.reason),autoReason:nullable(l.autoReason),hasRecipe:l.hasRecipe,linkedOrders:l.linkedOrders.map((v:unknown)=>{const o=object(v);if(!['planned','in_progress','done','cancelled'].includes(o.status))throw invalid();return{orderId:locationId(o.orderId),status:o.status,qty:decimal(o.qty,3)};})};});
  if(new Set(lines.map(l=>l.id)).size!==lines.length)throw invalid();return{request:{...base,notes:nullable(r.notes),reviewNote:nullable(r.reviewNote),shipmentTransferId:r.shipmentTransferId==null?null:locationId(r.shipmentTransferId),shipmentStatus:r.shipmentStatus==null?null:text(r.shipmentStatus,40),lines},fingerprint:fingerprint(s.fingerprint),canSubmit:s.canSubmit,canReview:s.canReview,canCancel:s.canCancel};
}
export function validateRequestOperation(r:RequestOperation){
  for(const id of[r.requestId,r.sourceId,r.tenantId,r.actorId,r.locationId])locationId(id);if(serverAddress(r.server,true)!==r.server||!['create','submit','cancel','review','reject','ship'].includes(r.phase)||!['review','pending','conflict','posted'].includes(r.status)||!Number.isFinite(Date.parse(r.createdAt)))throw invalid();side(r.side);decisionReason(r.reason);
  if(r.phase==='create'){if(!r.create||r.sourceId!==r.requestId||r.side!=='store'||createInput(r.create).storeLocationId!==r.locationId)throw invalid();}
  else{if(!r.source||r.source.request.id!==r.sourceId)throw invalid();source({ ...r.source,request:{...r.source.request,lines:r.source.request.lines.map(l=>({...l,linkedOrders:l.linkedOrders.map(o=>({...o,qty:o.qty}))}))}},r.sourceId,r.locationId,r.side);if(r.phase==='ship'){if(!r.shipment||!r.shipment.canShip)throw invalid();parseShipment({...r.shipment,transfer:r.shipment.transfer===null?null:{...r.shipment.transfer,supportsDesktopReview:true,lines:r.shipment.transfer.lines.map(l=>({...l,exactUnitCost:l.unitCost}))}},r.sourceId,r.requestId,r.locationId);}if(r.phase==='review'){if(!r.lines||r.lines.length!==r.source.request.lines.length)throw invalid();for(const l of r.lines){locationId(l.lineId);requestQuantity(l.acceptedQty,true);if(l.reason!==null)text(l.reason,500);}}}
  if(r.status==='posted'){if(!r.result||r.result.requestId!==r.sourceId||r.result.phase!==r.phase||typeof r.result.replayed!=='boolean')throw invalid();locationId(r.result.documentId);if(r.phase==='ship'){if(r.result.transferId!==r.requestId)throw invalid();locationId(r.result.postingId);locationId(r.result.eventId);}}
}
export class EncryptedRequestJournal extends EncryptedRecordJournal<RequestOperation>{constructor(path:string,cipher:JournalCipher){super(path,cipher,validateRequestOperation,50);}}

export function parseShipment(v:unknown,id:string,operation:string,location:string):RequestShipmentPlan{const p=object(v);if(p.requestId!==id||p.operationId!==operation||p.fromLocationId!==location||p.toLocationId===location||typeof p.canShip!=='boolean'||!Array.isArray(p.issues)||p.issues.length>50)throw invalid();const transfer=p.transfer===null?null:parseReview(p.transfer,operation,'dispatch');if(p.canShip&&(!transfer?.canPost||!transfer.configured||!transfer.ready||p.issues.length))throw invalid();return{requestId:id,operationId:operation,fromLocationId:location,toLocationId:locationId(p.toLocationId),fingerprint:fingerprint(p.fingerprint),canShip:p.canShip,issues:p.issues.map((x:unknown)=>text(x,100)),transfer};}
