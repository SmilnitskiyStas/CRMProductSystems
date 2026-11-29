import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import type {LabelRenderRecord} from '../src/shared/labels';
export type LabelBitmap={width:number;height:number;dpi:203|300;bits:Buffer;engine:Record<string,string>};
export const sha256=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
export function checkBitmap(b:LabelBitmap){if(!Number.isInteger(b.width)||!Number.isInteger(b.height)||b.width<1||b.height<1||b.width>2481||b.height>3508||![203,300].includes(b.dpi)||b.bits.length!==Math.ceil(b.width/8)*b.height)throw Error('Invalid label bitmap');}
export function labelPdf(b:LabelBitmap):Buffer{
 checkBitmap(b);const w=(b.width*72/b.dpi).toFixed(6),h=(b.height*72/b.dpi).toFixed(6),packed=deflateSync(b.bits,{level:9});
 const stream=(header:string,body:Buffer)=>Buffer.concat([Buffer.from(`<< ${header} /Length ${body.length} >>\nstream\n`),body,Buffer.from('\nendstream')]);
 const objects=[Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),stream(`/Type /XObject /Subtype /Image /Width ${b.width} /Height ${b.height} /ColorSpace /DeviceGray /BitsPerComponent 1 /Decode [1 0] /Filter /FlateDecode`,packed),stream('',Buffer.from(`q\n${w} 0 0 ${h} 0 0 cm\n/Im0 Do\nQ\n`)),Buffer.from('<< /Title (AGRU TEST - NOT FOR SALE) /Producer (AgruSystems label.render.v1) >>')];
 const parts=[Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n','latin1')],offsets=[0];let size=parts[0].length;
 objects.forEach((o,i)=>{offsets.push(size);const part=Buffer.concat([Buffer.from(`${i+1} 0 obj\n`),o,Buffer.from('\nendobj\n')]);parts.push(part);size+=part.length;});
 parts.push(Buffer.from(`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size ${objects.length+1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${size}\n%%EOF\n`));return Buffer.concat(parts);
}
export function labelZpl(b:LabelBitmap):Buffer{
 checkBitmap(b);const row=Math.ceil(b.width/8),stripRows=Math.max(1,Math.floor(32768/row)),parts=[`^XA\n^PW${b.width}\n^LL${b.height}\n^LH0,0\n`];
 for(let y=0;y<b.height;y+=stripRows){const bytes=b.bits.subarray(y*row,Math.min(b.height,y+stripRows)*row);parts.push(`^FO0,${y}^GFA,${bytes.length},${bytes.length},${row},${bytes.toString('hex').toUpperCase()}^FS\n`);}
 return Buffer.from(parts.join('')+'^PQ1\n^XZ\n','ascii');
}
const crcTable=Array.from({length:256},(_,v)=>{for(let i=0;i<8;i++)v=v&1?0xedb88320^(v>>>1):v>>>1;return v>>>0;});
export function crc32(b:Buffer){let c=0xffffffff;for(const n of b)c=crcTable[(c^n)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
/** Stored ZIP, fixed DOS epoch, safe fixed filenames; no filesystem paths or dynamic code. */
export function labelZip(files:Record<string,Buffer>):Buffer{
 const parts:Buffer[]=[],central:Buffer[]=[];let offset=0;
 for(const [name,data] of Object.entries(files)){if(!/^[a-z0-9.-]+$/.test(name)||data.length>8*1024*1024)throw Error('Invalid package entry');const n=Buffer.from(name),crc=crc32(data),head=Buffer.alloc(30);head.writeUInt32LE(0x04034b50);head.writeUInt16LE(20,4);head.writeUInt16LE(33,12);head.writeUInt32LE(crc,14);head.writeUInt32LE(data.length,18);head.writeUInt32LE(data.length,22);head.writeUInt16LE(n.length,26);parts.push(head,n,data);const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(33,14);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);central.push(c,n);offset+=head.length+n.length+data.length;}
 const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(files).length,8);end.writeUInt16LE(Object.keys(files).length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...parts,directory,end]);
}
export function labelPackage(record:LabelRenderRecord,b:LabelBitmap){
 const d=record.context.template.data;if(b.width!==Math.round(d.widthMm*d.dpi/25.4)||b.height!==Math.round(d.heightMm*d.dpi/25.4)||b.dpi!==d.dpi)throw Error('Raster dimensions differ from context');
 const pdf=labelPdf(b),zpl=labelZpl(b),manifest={protocol:'label.export.v1',developmentOnly:true,notice:'ТЕСТ · НЕ ДЛЯ ПРОДАЖУ',renderContextHash:record.contentHash,context:record.context,raster:{width:b.width,height:b.height,dpi:b.dpi,bytesPerRow:Math.ceil(b.width/8),sha256:sha256(b.bits),effectiveWidthMm:b.width*25.4/b.dpi,effectiveHeightMm:b.height*25.4/b.dpi,engine:b.engine},files:{'label-test.pdf':sha256(pdf),'label-test.zpl':sha256(zpl)},warnings:['planning_only','not_for_retail_printing','promotions_loyalty_and_basket_not_evaluated','physical_printer_not_verified']};
 return labelZip({'label-test.pdf':pdf,'label-test.zpl':zpl,'provenance.json':Buffer.from(JSON.stringify(manifest,null,2)+'\n')});
}
