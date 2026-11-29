import {BrowserWindow,session} from 'electron';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {LabelRenderContext} from '../src/shared/labels';
import {layout} from './label-model';
import {sha256,type LabelBitmap} from './label-formats';
import {DesktopError} from './security';
import {glyphSupported} from './label-font';
type Drawing={data:LabelRenderContext['template']['data'];values:{name:string;price:string;unit:string};snapshot:boolean;regular:string;bold:string};
// Self-contained function executed only in a sandboxed, network-disabled internal window.
async function draw(input:Drawing){
 const fonts=await Promise.all([new FontFace('LabelFont',`url(data:font/ttf;base64,${input.regular})`,{weight:'400'}).load(),new FontFace('LabelFont',`url(data:font/ttf;base64,${input.bold})`,{weight:'700'}).load()]);fonts.forEach(f=>document.fonts.add(f));await document.fonts.ready;
 const d=input.data,scale=d.dpi/25.4,width=Math.round(d.widthMm*scale),height=Math.round(d.heightMm*scale),canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const c=canvas.getContext('2d',{willReadFrequently:true})!;
 c.fillStyle='#fff';c.fillRect(0,0,width,height);c.fillStyle='#000';c.strokeStyle='#000';c.lineWidth=.18*scale;c.strokeRect(.25*scale,.25*scale,(d.widthMm-.5)*scale,(d.heightMm-.5)*scale);const overflow:string[]=[];
 // Measure at output pixel size: subpixel millimetre fonts would quantize ascent at 1px.
 for(const e of d.elements){c.save();c.beginPath();c.rect(e.x*scale,e.y*scale,e.width*scale,e.height*scale);c.clip();c.font=`${e.bold?'700':'400'} ${e.fontMm*scale}px LabelFont`;c.textBaseline='alphabetic';const value=e.field==='text'?e.text:input.values[e.field],lines:string[]=[];let line='';
  for(const char of Array.from(value)){const candidate=line+char;if(c.measureText(candidate).width>e.width*scale&&line){lines.push(line.trimEnd());line='';}line+=char;}if(line)lines.push(line.trimEnd());
  const metrics=lines.map(s=>c.measureText(s)),ascent=Math.max(0,...metrics.map(m=>m.actualBoundingBoxAscent)),descent=Math.max(0,...metrics.map(m=>m.actualBoundingBoxDescent)),left=Math.max(0,...metrics.map(m=>m.actualBoundingBoxLeft)),lineHeight=Math.max(e.fontMm*scale*1.15,ascent+descent);
  if(metrics.some(m=>left+Math.max(m.width,m.actualBoundingBoxRight)>e.width*scale+.001)||ascent+descent+(lines.length-1)*lineHeight>e.height*scale+.001)overflow.push(e.id);
  lines.forEach((s,i)=>c.fillText(s,e.x*scale+left,e.y*scale+ascent+i*lineHeight));c.restore();
 }
 // Fixed bands are painted after user fields and cannot be hidden by content.
 c.fillStyle='#fff';c.fillRect(scale,scale,(d.widthMm-2)*scale,3.5*scale);c.fillRect(scale,(d.heightMm-4)*scale,(d.widthMm-2)*scale,3*scale);c.fillStyle='#000';c.font=`700 ${1.4*scale}px LabelFont`;c.fillText('ТЕСТ · НЕ ДЛЯ ПРОДАЖУ',2*scale,3.2*scale);c.font=`400 ${1.3*scale}px LabelFont`;c.fillText(input.snapshot?'ЗНІМОК · ПЛАНОВА БАЗА':'МАКЕТ · ЦІНИ УМОВНІ',2*scale,(d.heightMm-2)*scale);
 const pixels=c.getImageData(0,0,width,height).data,row=Math.ceil(width/8),bits=new Uint8Array(row*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;if((pixels[i]+pixels[i+1]+pixels[i+2])/3<160)bits[y*row+(x>>3)]|=128>>(x&7);}
 return{width,height,hex:Array.from(bits,v=>v.toString(16).padStart(2,'0')).join(''),overflow};
}
let queue:Promise<unknown>=Promise.resolve();
export function rasterLabel(context:LabelRenderContext):Promise<LabelBitmap>{const next=queue.then(()=>render(context));queue=next.catch(()=>{});return next;}
async function render(context:LabelRenderContext):Promise<LabelBitmap>{
 const d=layout(context.template.data),directory=join(__dirname,'../../assets/fonts'),[regular,bold]=await Promise.all([readFile(join(directory,'DejaVuSans.ttf')),readFile(join(directory,'DejaVuSans-Bold.ttf'))]);
 const offer=context.price?.offer,values=offer?{name:offer.itemName,price:offer.plannedPrice!,unit:'грн / '+offer.unit}:{name:'Молоко демонстраційне 2,5%',price:'123,45',unit:'грн / шт'};
 for(const e of d.elements)for(const char of Array.from(e.field==='text'?e.text:values[e.field]))if(!glyphSupported(e.bold?bold:regular,char.codePointAt(0)!))throw new DesktopError('label_glyph','Шрифт не підтримує один із символів у полі '+e.id+'.');
 const privateSession=session.fromPartition('label-render');privateSession.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));privateSession.setPermissionCheckHandler(()=>false);privateSession.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!details.url.startsWith('data:')}));
 const view=new BrowserWindow({show:false,width:32,height:32,webPreferences:{session:privateSession,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,devTools:false,backgroundThrottling:false}});view.webContents.setWindowOpenHandler(()=>({action:'deny'}));view.webContents.on('will-navigate',e=>e.preventDefault());
 let timeout:ReturnType<typeof setTimeout>|undefined;
 try{
  const run=async()=>{await view.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; font-src data:; base-uri \'none\'; form-action \'none\'">'));
   const p=context.price?.offer,input:Drawing={data:d,values:p?{name:p.itemName,price:p.plannedPrice!.replace('.',','),unit:'грн / '+p.unit}:{name:'Молоко демонстраційне 2,5%',price:'123,45',unit:'грн / шт'},snapshot:!!p,regular:regular.toString('base64'),bold:bold.toString('base64')};
   return view.webContents.executeJavaScript(`(${draw.toString()})(${JSON.stringify(input)})`) as Promise<{width:number;height:number;hex:string;overflow:string[]}>;};
  const r=await Promise.race([run(),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new DesktopError('label_render_timeout','Перевищено час формування макета.')),15000);})]);
  if(r.overflow.length)throw new DesktopError('label_text_overflow','Текст не вміщується у поля: '+r.overflow.join(', ')+'. Збільште поле або зменште шрифт.');
  if(r.width!==Math.round(d.widthMm*d.dpi/25.4)||r.height!==Math.round(d.heightMm*d.dpi/25.4)||r.hex.length!==Math.ceil(r.width/8)*r.height*2||!/^[0-9a-f]+$/.test(r.hex))throw Error('Invalid raster result');
  return{width:r.width,height:r.height,dpi:d.dpi,bits:Buffer.from(r.hex,'hex'),engine:{name:'chromium-canvas-mono.v1',electron:process.versions.electron!,chromium:process.versions.chrome!,regularFontSha256:sha256(regular),boldFontSha256:sha256(bold)}};
 }finally{if(timeout)clearTimeout(timeout);view.destroy();}
}
