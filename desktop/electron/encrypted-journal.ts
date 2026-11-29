import { mkdir, open, readFile, rename, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DesktopError } from './security';
export interface JournalCipher { encrypt(value:string):Promise<Buffer>; decrypt(value:Buffer):Promise<string> }
export interface RecordJournal<T>{list():Promise<T[]>;save(record:T):Promise<void>;remove(id:string):Promise<void>}

/** Shared atomic storage. Existing v1 adjustment files retain exactly the same envelope. */
export class EncryptedRecordJournal<T extends {requestId:string;status:string}> implements RecordJournal<T>{
  private queue:Promise<unknown>=Promise.resolve();
  constructor(private path:string,private cipher:JournalCipher,private validate:(row:T)=>void,private limit=200,private maxBytes=4*1024*1024){}
  private serial<R>(run:()=>Promise<R>):Promise<R>{const next=this.queue.then(run);this.queue=next.catch(()=>{});return next;}
  private async read():Promise<T[]>{
    try{
      if((await stat(this.path)).size>this.maxBytes)throw new Error('size');
      const data=JSON.parse(await this.cipher.decrypt(await readFile(this.path)));
      if(data.version!==1||!Array.isArray(data.records)||data.records.length>this.limit)throw new Error('schema');
      for(const record of data.records)this.validate(record);
      if(new Set(data.records.map((r:T)=>r.requestId)).size!==data.records.length)throw new Error('duplicate');
      return data.records;
    }catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return[];throw new DesktopError('journal_unavailable','Локальний журнал недоступний. Збережіть його для відновлення; нові проведення заблоковано.');}
  }
  private async write(records:T[]):Promise<void>{
    try{
      const plain=JSON.stringify({version:1,records});
      if(Buffer.byteLength(plain)>this.maxBytes-16384)throw new Error('size');
      const encrypted=await this.cipher.encrypt(plain);await mkdir(dirname(this.path),{recursive:true});
      const file=await open(this.path+'.tmp','w',0o600);try{await file.writeFile(encrypted);await file.sync();}finally{await file.close();}
      await rename(this.path+'.tmp',this.path);
    }catch{throw new DesktopError('journal_unavailable','Не вдалося надійно зберегти журнал. Перевірте диск; не створюйте повторну операцію.');}
  }
  list():Promise<T[]>{return this.serial(()=>this.read());}
  save(record:T):Promise<void>{return this.saveMany([record]);}
  saveMany(records:T[]):Promise<void>{return this.serial(async()=>{
    if(!Array.isArray(records)||records.length<1||records.length>this.limit||new Set(records.map(r=>r.requestId)).size!==records.length)throw new DesktopError('journal_batch','Некоректна група записів.');
    records.forEach(r=>this.validate(r));const rows=await this.read();
    for(const record of records){const index=rows.findIndex(r=>r.requestId===record.requestId);if(index<0){if(rows.length>=this.limit)throw new DesktopError('journal_full','Журнал заповнений. Приберіть підтверджені результати перед новою операцією.');rows.push(record);}else rows[index]=record;}
    await this.write(rows);
  });}
  remove(id:string):Promise<void>{return this.serial(async()=>{const rows=await this.read();if(rows.some(r=>r.requestId===id&&['pending','saving'].includes(r.status)))throw new DesktopError('pending_operation','Спочатку підтвердьте результат операції з невідомим станом.');await this.write(rows.filter(r=>r.requestId!==id));});}
}
