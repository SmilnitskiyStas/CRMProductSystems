import { createHash } from 'node:crypto';
import type { LabelDraft,LabelDraftInput,LabelElement,LabelLayout,LabelPreview } from '../src/shared/labels';
import { DesktopError,locationId,serverAddress } from './security';
import { EncryptedRecordJournal,type JournalCipher } from './encrypted-journal';

const bad=()=>new DesktopError('label_draft','Перевірте назву, розміри та розташування полів макета.');
function object(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))throw bad();return v as Record<string,unknown>;}
function text(v:unknown,max:number){if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw bad();return v.trim();}
function mm(v:unknown,min:number,max:number){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max||Math.abs(v*100-Math.round(v*100))>1e-8)throw bad();return v;}
export function layout(value:unknown):LabelLayout {
 const v=object(value),width=mm(v.widthMm,30,210),height=mm(v.heightMm,20,297);
 if(![203,300].includes(v.dpi as number)||!Array.isArray(v.elements)||v.elements.length<1||v.elements.length>12)throw bad();
 const elements:LabelElement[]=v.elements.map(raw=>{const e=object(raw);if(typeof e.id!=='string'||!/^[a-z][a-z0-9_]{0,24}$/.test(e.id)||!['name','price','unit','text'].includes(e.field as string)||typeof e.bold!=='boolean')throw bad();
  const x=mm(e.x,2,width-2),y=mm(e.y,5,height-5),w=mm(e.width,1,width-4),h=mm(e.height,1,height-10),font=mm(e.fontMm,1,12);
  if(x+w>width-2+1e-8||y+h>height-5+1e-8||font>h)throw bad();
  return{id:e.id,field:e.field as LabelElement['field'],text:e.field==='text'?text(e.text,100):'',x,y,width:w,height:h,fontMm:font,bold:e.bold};});
 if(new Set(elements.map(e=>e.id)).size!==elements.length)throw bad();
 return{name:text(v.name,120),widthMm:width,heightMm:height,dpi:v.dpi as 203|300,elements};
}
export function draftInput(v:LabelDraftInput):LabelDraftInput {
 if(!v||typeof v!=='object')throw bad();
 const key=v.templateKey===null?null:locationId(v.templateKey);
 if(key===null?v.expectedVersion!==null:!Number.isInteger(v.expectedVersion)||v.expectedVersion!<1)throw bad();
 return{templateKey:key,expectedVersion:v.expectedVersion,data:layout(v.data)};
}
export const labelHash=(data:LabelLayout)=>createHash('sha256').update(JSON.stringify(layout(data))).digest('hex');
export function validateDraft(v:LabelDraft){
 if(!v||v.protocol!=='label-draft.v1'||v.status!=='draft'||!Number.isInteger(v.version)||v.version<1||v.version>10000||typeof v.createdAt!=='string'||!Number.isFinite(Date.parse(v.createdAt)))throw bad();
 for(const key of ['requestId','tenantId','actorId','locationId','templateKey'] as const)locationId(v[key]);
 if(serverAddress(v.server,true)!==v.server||labelHash(v.data)!==v.contentHash)throw bad();
}
export class EncryptedLabelDraftJournal extends EncryptedRecordJournal<LabelDraft>{constructor(path:string,cipher:JournalCipher){super(path,cipher,validateDraft,200);}}
const escape=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const SAMPLE={name:'Молоко демонстраційне 2,5%',price:'123,45',unit:'грн / шт'};
export function renderLabel(value:unknown):LabelPreview{
 const d=layout(value),fields=d.elements.map(e=>{
  const value=e.field==='text'?e.text:SAMPLE[e.field],chars=Math.max(1,Math.floor(e.width/(e.fontMm*.6))),lines:string[]=[];
  // Bound both work and visible content. Clipping is explicit in this design preview.
  let line='';for(const word of value.split(' ')){if(Array.from(line+' '+word).length>chars&&line){lines.push(line);line='';}line+=(line?' ':'')+word;}if(line)lines.push(line);
  return `<clipPath id="clip_${e.id}"><rect x="${e.x}" y="${e.y}" width="${e.width}" height="${e.height}"/></clipPath><g clip-path="url(#clip_${e.id})"><text x="${e.x}" y="${e.y+e.fontMm*.85}" font-size="${e.fontMm}" font-weight="${e.bold?700:400}">${lines.slice(0,8).map((line,i)=>`<tspan x="${e.x}" dy="${i?e.fontMm*1.15:0}">${escape(line)}</tspan>`).join('')}</text></g>`;
 }).join('');
 return{widthMm:d.widthMm,heightMm:d.heightMm,developmentOnly:true,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${d.widthMm}mm" height="${d.heightMm}mm" viewBox="0 0 ${d.widthMm} ${d.heightMm}" role="img" aria-label="Тестовий макет цінника" font-family="Arial, sans-serif"><rect width="100%" height="100%" fill="white"/><rect x=".25" y=".25" width="${d.widthMm-.5}" height="${d.heightMm-.5}" fill="none" stroke="#64748b" stroke-width=".25"/><g fill="#111827">${fields}</g><rect x="1" y="1" width="${d.widthMm-2}" height="3" fill="#fee2e2"/><text x="2" y="3.1" font-size="1.4" fill="#991b1b">ТЕСТ · НЕ ДЛЯ ПРОДАЖУ</text><text x="2" y="${d.heightMm-2}" font-size="1.3" fill="#991b1b">МАКЕТ · ЦІНИ УМОВНІ</text></svg>`};
}
