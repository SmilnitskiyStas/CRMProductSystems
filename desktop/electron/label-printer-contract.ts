import type {LabelJob,LabelJobPrinter,LabelPrinterRevision,LabelRenderRecord} from '../src/shared/labels';
import {crc32,sha256} from './label-formats';
import {printerBindingHash,printerCompatible,validatePrinterBinding} from './label-printers';
import {DesktopError} from './security';
/** Only accepts our bounded stored-ZIP package. No path extraction or device transport. */
export function printerDocument(packageBytes:Buffer,format:'pdf'|'zpl'):Buffer{
 if(packageBytes.length>8*1024*1024)throw Error('Oversized label package');const files=new Map<string,Buffer>();let offset=0;
 while(offset+30<=packageBytes.length&&packageBytes.readUInt32LE(offset)===0x04034b50){
  const method=packageBytes.readUInt16LE(offset+8),flags=packageBytes.readUInt16LE(offset+6),size=packageBytes.readUInt32LE(offset+18),plain=packageBytes.readUInt32LE(offset+22),nameLength=packageBytes.readUInt16LE(offset+26),extra=packageBytes.readUInt16LE(offset+28),start=offset+30+nameLength+extra,end=start+size;
  if(method!==0||flags!==0||size!==plain||end>packageBytes.length||nameLength>100)throw Error('Invalid label ZIP entry');const name=packageBytes.toString('utf8',offset+30,offset+30+nameLength),bytes=packageBytes.subarray(start,end);
  if(!['label-test.pdf','label-test.zpl','provenance.json'].includes(name)||files.has(name)||crc32(bytes)!==packageBytes.readUInt32LE(offset+14))throw Error('Invalid label package');files.set(name,bytes);offset=end;
 }
 if(files.size!==3)throw Error('Incomplete label package');const document=files.get('label-test.'+format)!;
 if(format==='pdf'?!document.subarray(0,8).toString('ascii').startsWith('%PDF-1.'):!document.toString('ascii').startsWith('^XA\n')||!document.toString('ascii').endsWith('^XZ\n'))throw Error('Invalid label document');return document;
}
export function bindPrinter(profile:LabelPrinterRevision,render:LabelRenderRecord,artifact:Buffer):LabelJobPrinter{
 if(profile.locationId!==render.context.locationId)throw new DesktopError('printer_scope','Профіль належить іншому магазину.');printerCompatible(profile.data,render.context.template.data);
 const binding:LabelJobPrinter={revisionId:profile.id,profileKey:profile.profileKey,version:profile.version,locationId:profile.locationId,contentHash:profile.contentHash,data:profile.data,documentHash:sha256(printerDocument(artifact,profile.data.protocol)),bindingHash:''};binding.bindingHash=printerBindingHash(binding);return binding;
}
export function printerContract(job:LabelJob,artifact:Buffer){
 if(job.protocol!=='label-job.v2'||!job.printer)throw new DesktopError('printer_binding','Завдання не має прив’язаного профілю.');const p=job.printer,d=job.render.context.template.data;validatePrinterBinding(p,d,job.render.context.locationId);
 if(sha256(artifact)!==job.artifactHash||sha256(printerDocument(artifact,p.data.protocol))!==p.documentHash)throw new DesktopError('printer_document_changed','Документ не відповідає зафіксованому профілю.');
 return{adapter:'label-simulator.v1' as const,transport:'simulation' as const,format:p.data.protocol,dpi:p.data.dpi,widthDots:Math.round(d.widthMm*d.dpi/25.4),heightDots:Math.round(d.heightMm*d.dpi/25.4),documentHash:p.documentHash,profileRevisionId:p.revisionId};
}
