/** Minimal read-only Unicode cmap lookup; reject missing glyphs before using OS font fallback. */
export function glyphSupported(font:Buffer,code:number):boolean{
 const tables=font.readUInt16BE(4);let cmap=0;
 for(let i=0;i<tables;i++){const p=12+i*16;if(font.toString('ascii',p,p+4)==='cmap')cmap=font.readUInt32BE(p+8);}
 if(!cmap)throw Error('Missing Unicode cmap');const count=font.readUInt16BE(cmap+2);
 for(let i=0;i<count;i++){const entry=cmap+4+i*8,platform=font.readUInt16BE(entry),encoding=font.readUInt16BE(entry+2);if(platform!==0&&!(platform===3&&[1,10].includes(encoding)))continue;const sub=cmap+font.readUInt32BE(entry+4),format=font.readUInt16BE(sub);
  if(format===12){const groups=font.readUInt32BE(sub+12);for(let g=0;g<groups;g++){const p=sub+16+g*12,start=font.readUInt32BE(p),end=font.readUInt32BE(p+4);if(code>=start&&code<=end)return font.readUInt32BE(p+8)+code-start!==0;}}
  if(format===4&&code<65536){const segments=font.readUInt16BE(sub+6)/2,end=sub+14,start=end+segments*2+2,delta=start+segments*2,ranges=delta+segments*2;
   for(let s=0;s<segments;s++){if(code<font.readUInt16BE(start+s*2)||code>font.readUInt16BE(end+s*2))continue;const shift=font.readInt16BE(delta+s*2),range=font.readUInt16BE(ranges+s*2);if(!range)return((code+shift)&65535)!==0;const p=ranges+s*2+range+(code-font.readUInt16BE(start+s*2))*2,glyph=font.readUInt16BE(p);if(glyph&&((glyph+shift)&65535)!==0)return true;}
  }
 }
 return false;
}
