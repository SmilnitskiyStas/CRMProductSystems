/** P4-A development workbench. No item, basket, printer or retail-price authority. */
export type LabelField = 'name' | 'price' | 'unit' | 'text';
export type LabelElement = { id:string; field:LabelField; text:string; x:number; y:number; width:number; height:number; fontMm:number; bold:boolean };
export type LabelLayout = { name:string; widthMm:number; heightMm:number; dpi:203|300; elements:LabelElement[] };
export type LabelDraftInput = { templateKey:string|null; expectedVersion:number|null; data:LabelLayout };
export type LabelDraft = { requestId:string; status:'draft'; protocol:'label-draft.v1'; server:string; tenantId:string; actorId:string; locationId:string; templateKey:string; version:number; createdAt:string; contentHash:string; data:LabelLayout };
export type LabelAccess = { canEdit:boolean; developmentOnly:true };
export type LabelPreview = { svg:string; widthMm:number; heightMm:number; developmentOnly:true };
export type LabelRenderSelection = {kind:'local'|'server';revisionId:string};
export type LabelRenderContext = {protocol:'label.render.v1';server:string;tenantId:string;actorId:string;locationId:string;template:{kind:'local'|'server';revisionId:string;templateKey:string;version:number;contentHash:string;data:LabelLayout};price:import('./contracts').PricingSnapshot|null};
export type LabelRenderRecord = {requestId:string;status:'prepared'|'exported';createdAt:string;context:LabelRenderContext;contentHash:string};
export type LabelServerAccess = {canPreview:boolean;canEditTemplates:boolean;canAssign:boolean;developmentOnly:true;canPrint:boolean;canBulk:boolean;canAuditJobs:boolean;jobArchiveAvailable:boolean;printerProfilesAvailable:boolean;canManagePrinters:boolean;jobArchiveVersion:number};
export type LabelPrinterData={name:string;protocol:'pdf'|'zpl';dpi:203|300;widthMm:number;heightMm:number;isActive:boolean;transport:'simulation'};
export type LabelPrinterRevision={id:string;profileKey:string;version:number;locationId:string;createdBy:string;createdAt:string;contentHash:string;data:LabelPrinterData};
export type LabelPrinterPage={items:LabelPrinterRevision[];totalCount:number;page:number;pageSize:20;totalPages:number};
export type LabelPrinterInput={profileKey:string|null;expectedVersion:number|null;data:LabelPrinterData};
export type LabelPrinterOperation={requestId:string;server:string;tenantId:string;actorId:string;locationId:string;createdAt:string;input:LabelPrinterInput;status:'pending'|'saved'|'conflict';revision?:LabelPrinterRevision};
export type LabelJobPrinter={revisionId:string;profileKey:string;version:number;locationId:string;contentHash:string;data:LabelPrinterData;documentHash:string;bindingHash:string};
export type LabelJobArchiveAck={operationId:string;jobId:string;commandHash:string;checkpointHash:string;acceptedEvents:number;serverEvents:number;serverStatus:LabelJobStatus;receivedAt:string;replayed:boolean};
export type LabelJobArchiveEntry={id:string;locationId:string;createdBy:string;origin:'desktop_client_reported';developmentOnly:true;eventCount:number;status:LabelJobStatus;receivedAt:string;job:LabelJob};
export type LabelJobArchivePage={items:LabelJobArchiveEntry[];totalCount:number;page:number;pageSize:20;totalPages:number};
export type LabelJobSync={requestId:string;server:string;tenantId:string;actorId:string;locationId:string;jobId:string;commandHash:string;checkpointHash:string;eventCount:number;payload:string;createdAt:string;status:'pending'|'synced'|'conflict';ack?:LabelJobArchiveAck};
export type LabelJobStatus='queued'|'running'|'unknown'|'failed'|'succeeded'|'cancelled';
export type LabelSimulation='ok'|'offline-once'|'lost-ack-once'|'offline';
export type LabelJobEvent={seq:number;at:string;status:LabelJobStatus;attempt:number;detail:string};
export type LabelJobReceipt={requestId:string;status:'accepted';adapter:'label-simulator.v1';commandHash:string;artifactHash:string;copies:number;acceptedAt:string};
export type LabelJob={requestId:string;protocol:'label-job.v1'|'label-job.v2';status:LabelJobStatus;createdAt:string;render:LabelRenderRecord;copies:number;requiresBulk:boolean;scenario:LabelSimulation;batchId:string;artifactHash:string;commandHash:string;attempts:number;events:LabelJobEvent[];receipt?:LabelJobReceipt;printer?:LabelJobPrinter};
export type LabelJobInput={renderIds:string[];copies:number;scenario:LabelSimulation;printerRevisionId?:string};
export type LabelServerRevision = {id:string;templateKey:string;version:number;createdBy:string;createdAt:string;contentHash:string;data:LabelLayout};
export type LabelAssignment = {id:string;locationId:string;version:number;revisionId:string|null;createdBy:string;createdAt:string};
export type LabelServerPage = {items:LabelServerRevision[];totalCount:number;page:number;pageSize:20;totalPages:number};
export type LabelServerCommand = {kind:'template';templateKey:string|null;expectedVersion:number|null;data:LabelLayout}|{kind:'assignment';locationId:string;expectedAssignmentId:string|null;revisionId:string|null};
export type LabelServerOperation = {requestId:string;server:string;tenantId:string;actorId:string;locationId:string;createdAt:string;status:'pending'|'posted'|'rejected';command:LabelServerCommand;revision?:LabelServerRevision;assignment?:LabelAssignment;message?:string};
export const LABEL_PRESETS = [{name:'30 × 20 мм',widthMm:30,heightMm:20},{name:'58 × 40 мм',widthMm:58,heightMm:40},{name:'60 × 40 мм',widthMm:60,heightMm:40},{name:'A7',widthMm:74,heightMm:105},{name:'A6',widthMm:105,heightMm:148},{name:'A4',widthMm:210,heightMm:297}];
export function defaultLabel(widthMm=58,heightMm=40):LabelLayout {
 const round=(v:number)=>Math.round(v*100)/100,available=heightMm-10;
 return {name:'Демонстраційний макет',widthMm,heightMm,dpi:203,elements:[
  {id:'name',field:'name',text:'',x:2,y:5,width:widthMm-4,height:round(available*.3),fontMm:round(Math.min(3,available*.13)),bold:true},
  {id:'price',field:'price',text:'',x:2,y:round(5+available*.32),width:widthMm-4,height:round(available*.45),fontMm:round(Math.min(8,available*.4)),bold:true},
  {id:'unit',field:'unit',text:'',x:2,y:round(5+available*.8),width:widthMm-4,height:round(available*.2),fontMm:round(Math.min(2.5,available*.15)),bold:false},
 ]};
}
