import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash,randomUUID } from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { ReceivingWorkflow, type ReceivingSession } from '../electron/receiving';
import { decimalToken, money, parseReceipt, receiptValue,EncryptedReceivingJournal } from '../electron/receiving-model';
import type { RecordJournal } from '../electron/encrypted-journal';
import type { ReceiptEditRequest, ReceivingOperation, User } from '../src/shared/contracts';
import type { WireResponse } from '../electron/transport';
const tenant='11111111-1111-4111-8111-111111111111',actor='33333333-3333-4333-8333-333333333333',location='22222222-2222-4222-8222-222222222222',receipt='66666666-6666-4666-8666-666666666666',line='55555555-5555-4555-8555-555555555555',product='44444444-4444-4444-8444-444444444444';
class MemoryJournal implements RecordJournal<ReceivingOperation>{rows:ReceivingOperation[]=[];fail=false;async list(){return structuredClone(this.rows);}async save(record:ReceivingOperation){if(this.fail)throw Object.assign(new Error('disk'),{code:'journal_unavailable'});this.rows=this.rows.filter(r=>r.requestId!==record.requestId);this.rows.push(structuredClone(record));}async remove(id:string){this.rows=this.rows.filter(r=>r.requestId!==id);}}
function fixture(journal=new MemoryJournal()){
  let revision=0,busy=false;let identity:User={id:actor,tenantId:tenant,tenantName:'Test',role:'storekeeper',fullName:'Test',email:'test@example.invalid',twoFactorEnabled:true,passwordIsTemporary:false};
  let source:any={id:receipt,destinationStoreId:location,destinationStoreName:'Warehouse',supplierId:null,supplierName:null,status:'ordered',expectedAt:'2027-01-01',notes:null,source:'manual',takenByUserId:null,receivedAt:null,erpDocumentId:null,erpPostingId:null,erpReplayed:false,items:[{id:line,productId:product,productName:'Synthetic item',unit:'kg',quantityOrdered:3,quantityReceived:null,pricePurchase:12.5,expiryDate:'2027-02-01',batchNumber:'B1',discrepancyNotes:null}]};
  let limit:number|undefined=2000;let enabled=true,protocol=true,saveLost=false,saveApplied=true,postLost=false,postStatus=200,mfa=true,posts=0,committedFingerprint='';
  const writes:{method:string;path:string;body:any;serialized:string}[]=[];
  const fp=()=>createHash('sha256').update(JSON.stringify({status:source.status,notes:source.notes,items:source.items})).digest('hex');
  const dto=()=>({...structuredClone(source),receivingFingerprint:fp()});
  const session:ReceivingSession={capture:()=>({server:'https://erp.invalid',tenantId:tenant,actorId:actor,revision}),assert:r=>{if(r!==revision)throw Object.assign(new Error('changed'),{code:'session_changed'});},currentUser:async()=>identity,
    read:async path=>path.endsWith('/receiving')?{receiptId:receipt,locationId:location,fingerprint:fp(),configured:enabled,fenced:enabled,canReceive:enabled,...(limit===undefined?{}:{maxReceiptLines:limit}),...(protocol?{supportsReviewedEdits:true}:{})}:path.startsWith('/api/erp/receipts?')?{protocol:'receipts.desktop.v1',data:{items:[{id:receipt,destinationStoreId:source.destinationStoreId,supplierName:source.supplierName,status:source.status,expectedAt:source.expectedAt,itemCount:source.items.length}],totalCount:1,page:1,pageSize:50,totalPages:1}}:path.startsWith('/api/receipts?')?{items:[dto()],totalCount:1,page:1,pageSize:50,totalPages:1}:dto(),
    confirmMfa:async()=>{if(!mfa)throw new Error('mfa');},
    write:async(method,path,body)=>{
      const serialized=JSON.stringify(body),b=JSON.parse(serialized);writes.push({method,path,body:b,serialized});
      if(method==='PUT'){
        if(b.expectedFingerprint!==fp())return{status:409,body:{code:'receipt_edit_conflict'}};
        if(saveApplied)for(const edit of b.items)Object.assign(source.items.find((x:any)=>x.id===edit.itemId),edit);
        if(saveLost)throw new Error('lost save');return{status:200,body:dto()};
      }
      if(postStatus!==200)return{status:postStatus,body:{code:'receipt_posting_conflict'}};
      if(committedFingerprint){assert.equal(b.expectedFingerprint,committedFingerprint);return{status:200,body:{...dto(),erpReplayed:true}};}
      assert.equal(b.expectedFingerprint,fp());committedFingerprint=b.expectedFingerprint;posts++;
      source.status='received';source.receivedAt=new Date().toISOString();source.erpDocumentId=actor;source.erpPostingId=product;
      if(postLost)throw new Error('lost committed receive');return{status:200,body:dto()};
    },
    exclusive:async run=>{if(busy)throw new Error('busy');busy=true;try{return await run();}finally{busy=false;}},
  };
  const workflow=new ReceivingWorkflow(session,journal);
  const input=():ReceiptEditRequest=>({receiptId:receipt,locationId:location,fingerprint:fp(),items:[{itemId:line,quantityReceived:'2,25',pricePurchase:'12,50',expiryDate:'2027-02-01',batchNumber:'B2',discrepancyNotes:'Counted shortage'}]});
  return{setLimit:(v:number|undefined)=>limit=v,workflow,session,journal,writes,input,dto,getSource:()=>source,setSource:(s:any)=>source=s,setEnabled:(v:boolean)=>enabled=v,setProtocol:(v:boolean)=>protocol=v,setSaveLost:(v:boolean)=>saveLost=v,setSaveApplied:(v:boolean)=>saveApplied=v,setPostLost:(v:boolean)=>postLost=v,setPostStatus:(v:number)=>postStatus=v,setMfa:(v:boolean)=>mfa=v,setRole:(v:string)=>identity={...identity,role:v},logout:()=>revision++,posts:()=>posts};
}
test('receipt prices and wire numeric literals preserve exact decimal values',()=>{
  assert.equal(money('9999999999,99'),'9999999999.99');assert.equal(JSON.stringify({price:decimalToken('9999999999.99')}),'{"price":9999999999.99}');
  for(const value of ['-1','1.001','10000000000','1e2'])assert.throws(()=>money(value));
  for(const value of ['null','01.00','1e2','{"x":1}'])assert.throws(()=>decimalToken(value));
});
test('known fractional value stays exact and unknown positive cost stays unknown',()=>{
  const f=fixture();const source=parseReceipt(f.dto());source.items[0].quantityReceived='0.25';assert.equal(receiptValue(source.items),'3.1250');source.items[0].pricePurchase=null;assert.equal(receiptValue(source.items),null);source.items[0].quantityReceived='0.00';assert.equal(receiptValue(source.items),'0.0000');
});
test('review saves source first and uses only the returned saved fingerprint',async()=>{
  const f=fixture();const before=f.input().fingerprint;const review=await f.workflow.prepare(f.input());assert.equal(review.status,'review');assert.notEqual(review.fingerprint,before);
  assert.equal(f.writes.length,1);assert.equal(f.writes[0].method,'PUT');assert.ok(f.writes[0].serialized.includes('"quantityReceived":2.25'));assert.ok(f.writes[0].serialized.includes('"pricePurchase":12.50'));
  const result=await f.workflow.submit(review.requestId,'123456');assert.equal(result.status,'posted');assert.equal(f.posts(),1);assert.equal(f.writes[1].body.expectedFingerprint,review.fingerprint);
});
test('older servers without the reviewed-edit capability cannot receive a PUT or POST',async()=>{const f=fixture();f.setProtocol(false);await assert.rejects(f.workflow.prepare(f.input()),e=>(e as any).code==='receiving_protocol');assert.equal(f.writes.length,0);});
test('disabled receiving has no legacy fallback',async()=>{const f=fixture();f.setEnabled(false);await assert.rejects(f.workflow.prepare(f.input()));assert.equal(f.writes.length,0);});
test('stale source identity is rejected before persisting or overwriting source lines',async()=>{const f=fixture();const input=f.input();f.getSource().notes='another operator';await assert.rejects(f.workflow.prepare(input));assert.equal(f.writes.length,0);assert.equal(f.journal.rows.length,0);});
test('all line IDs, expiry dates, numeric precision and positive receipt quantity are validated',async()=>{
  for(const type of ['missing','duplicate','date','precision','zero']){const f=fixture();const input=f.input();if(type==='missing')input.items=[];if(type==='duplicate')input.items.push(input.items[0]);if(type==='date')input.items[0].expiryDate='2027-02-30';if(type==='precision')input.items[0].quantityReceived='1.001';if(type==='zero')input.items[0].quantityReceived='0';await assert.rejects(f.workflow.prepare(input));assert.equal(f.writes.length,0);}
});
test('known cost cannot be silently erased through the legacy coalescing edit contract',async()=>{const f=fixture();const input=f.input();input.items[0].pricePurchase=null;await assert.rejects(f.workflow.prepare(input));assert.equal(f.writes.length,0);});
test('unknown price is preserved as null through source save and receipt review',async()=>{const f=fixture();f.getSource().items[0].pricePurchase=null;const input=f.input();input.items[0].pricePurchase=null;const review=await f.workflow.prepare(input);assert.equal(review.snapshot.items[0].pricePurchase,null);assert.equal(f.writes[0].body.items[0].pricePurchase,null);});
test('lost save reply permits read-only recovery and never automatically resaves or receives',async()=>{
  const f=fixture();f.setSaveLost(true);const saving=await f.workflow.prepare(f.input());assert.equal(saving.status,'saving');await assert.rejects(f.workflow.dismiss(saving.requestId));
  const restored=new ReceivingWorkflow(f.session,f.journal);const review=await restored.recover(saving.requestId);assert.equal(review.status,'review');assert.equal(f.writes.length,1);assert.equal(f.posts(),0);
});
test('uncertain source save that never applied becomes a review conflict',async()=>{const f=fixture();f.setSaveApplied(false);f.setSaveLost(true);const saving=await f.workflow.prepare(f.input());const recovered=await f.workflow.recover(saving.requestId);assert.equal(recovered.status,'conflict');assert.equal(f.writes.length,1);});
test('a save-only intent can close safely if another operator has already closed its source',async()=>{const f=fixture();f.setSaveLost(true);const saving=await f.workflow.prepare(f.input());f.getSource().status='cancelled';const recovered=await f.workflow.recover(saving.requestId);assert.equal(recovered.status,'conflict');await f.workflow.dismiss(recovered.requestId);assert.equal(f.journal.rows.length,0);assert.equal(f.posts(),0);});
test('a source change after review blocks MFA and receiving until a fresh review',async()=>{const f=fixture();const review=await f.workflow.prepare(f.input());f.getSource().items[0].batchNumber='changed';assert.equal((await f.workflow.submit(review.requestId,'123456')).status,'conflict');assert.equal(f.posts(),0);});
test('lost committed reply survives restart and replays the original fingerprint after received-state hash changes',async()=>{
  const f=fixture();const review=await f.workflow.prepare(f.input());f.setPostLost(true);const pending=await f.workflow.submit(review.requestId,'123456');assert.equal(pending.status,'pending');assert.equal(f.posts(),1);
  await assert.rejects(f.workflow.dismiss(review.requestId));const restarted=new ReceivingWorkflow(f.session,f.journal);const posted=await restarted.submit(review.requestId,'654321');assert.equal(posted.status,'posted');assert.equal(posted.result?.replayed,true);assert.equal(f.posts(),1);assert.equal(f.writes[1].serialized,f.writes[2].serialized);
});
test('a later 409 cannot erase an already uncertain receiving result',async()=>{const f=fixture();const review=await f.workflow.prepare(f.input());f.setPostLost(true);await f.workflow.submit(review.requestId,'123456');f.setPostStatus(409);assert.equal((await f.workflow.submit(review.requestId,'654321')).status,'pending');await assert.rejects(f.workflow.dismiss(review.requestId));});
test('first known receiving rejection becomes a conflict without a committed receipt',async()=>{const f=fixture();const review=await f.workflow.prepare(f.input());f.setPostStatus(409);assert.equal((await f.workflow.submit(review.requestId,'123456')).status,'conflict');assert.equal(f.posts(),0);});
test('journal failure and invalid MFA cannot send the inventory POST',async()=>{for(const failure of ['journal','mfa']){const f=fixture();const review=await f.workflow.prepare(f.input());if(failure==='journal')f.journal.fail=true;else f.setMfa(false);await assert.rejects(f.workflow.submit(review.requestId,'123456'));assert.equal(f.posts(),0);}});
test('another origin cannot see or replace the same unresolved receipt identity',async()=>{const f=fixture();const review=await f.workflow.prepare(f.input());f.journal.rows[0].server='https://other.invalid';assert.deepEqual(await f.workflow.operations(),[]);await assert.rejects(f.workflow.prepare(f.input()));await assert.rejects(f.workflow.submit(review.requestId,'123456'));});
test('merchandisers and receipts held by another operator cannot save receiving data',async()=>{const f=fixture();f.setRole('merchandiser');await assert.rejects(f.workflow.prepare(f.input()));const held=fixture();held.getSource().status='draft';held.getSource().source='auto_replenishment';held.getSource().takenByUserId=product;await assert.rejects(held.workflow.prepare(held.input()));assert.equal(held.writes.length,0);});
test('cross-location detail and paged list responses are rejected',async()=>{const f=fixture();f.getSource().destinationStoreId=product;await assert.rejects(f.workflow.detail(receipt,location));await assert.rejects(f.workflow.list({locationId:location,page:1,search:'',status:''}));});
test('a receipt with mismatched received lines stays unresolved even when the server supplied document IDs',async()=>{
  const f=fixture();const review=await f.workflow.prepare(f.input());const original=f.session.write;f.session.write=async(method,path,body)=>{const response=await original(method,path,body);if(method==='POST')(response.body as any).items[0].quantityReceived=9;return response;};
  assert.equal((await f.workflow.submit(review.requestId,'123456')).status,'pending');await assert.rejects(f.workflow.dismiss(review.requestId));
});
test('a late successful receiving reply is persisted for its original identity after logout',async()=>{
  const f=fixture();const review=await f.workflow.prepare(f.input());const original=f.session.write;let finish!:(value:WireResponse)=>void;let response:WireResponse|undefined;
  f.session.write=async(method,path,body)=>{const value=await original(method,path,body);if(method==='POST'){response=value;return new Promise(r=>{finish=r;});}return value;};
  const posting=f.workflow.submit(review.requestId,'123456');while(!finish)await new Promise(r=>setImmediate(r));f.logout();finish(response!);await assert.rejects(posting,e=>(e as any).code==='session_changed');assert.equal(f.journal.rows[0].status,'posted');
});
test('a late source-save reply cannot start follow-up reads under a different session',async()=>{
  const f=fixture();let reads=0;const originalRead=f.session.read;f.session.read=async path=>{reads++;return originalRead(path);};
  const originalWrite=f.session.write;let finish!:(value:WireResponse)=>void;let response:WireResponse|undefined;
  f.session.write=async(method,path,body)=>{response=await originalWrite(method,path,body);return new Promise(r=>{finish=r;});};
  const saving=f.workflow.prepare(f.input());while(!finish)await new Promise(r=>setImmediate(r));const readsBeforeLogout=reads;f.logout();finish(response!);
  await assert.rejects(saving,e=>(e as any).code==='session_changed');assert.equal(reads,readsBeforeLogout);assert.equal(f.journal.rows[0].status,'saving');assert.equal(f.posts(),0);
});

function large(f:ReturnType<typeof fixture>,count=1702,wide=false){const item=f.getSource().items[0];f.getSource().items=Array.from({length:count},(_,i)=>({...item,id:randomUUID(),productName:wide?'Ї'.repeat(450):`Товар ${i+1}`,quantityOrdered:1.25,pricePurchase:i%2?null:12.5,discrepancyNotes:wide?'Є'.repeat(500):null,batchNumber:wide?'Ґ'.repeat(100):`B-${i+1}`}));return{receiptId:receipt,locationId:location,fingerprint:f.dto().receivingFingerprint,items:f.getSource().items.map((x:any)=>({itemId:x.id,quantityReceived:'1.25',pricePurchase:x.pricePurchase===null?null:'12.50',expiryDate:x.expiryDate,batchNumber:x.batchNumber,discrepancyNotes:x.discrepancyNotes}))} as ReceiptEditRequest;}
test('large receipt preserves all 1702 edits and lost final ACK replays the original whole-document fingerprint',async()=>{const f=fixture(),input=large(f);input.items[1701].quantityReceived='0.25';const r=await f.workflow.prepare(input);assert.equal(r.status,'review');assert.equal(f.writes[0].body.items.length,1702);assert.equal(r.snapshot.items.at(-1)!.quantityReceived,'0.25');f.setPostLost(true);assert.equal((await f.workflow.submit(r.requestId,'123456')).status,'pending');assert.equal((await new ReceivingWorkflow(f.session,f.journal).submit(r.requestId,'123456')).status,'posted');assert.equal(f.posts(),1);assert.equal(f.writes[1].serialized,f.writes[2].serialized);});
test('old API still allows large readonly detail but blocks its save before journal or HTTP',async()=>{const f=fixture(),input=large(f);f.setLimit(undefined);const d=await f.workflow.detail(receipt,location);assert.equal(d.source.items.length,1702);assert.equal(d.context.maxReceiptLines,100);await assert.rejects(()=>f.workflow.prepare(input),e=>(e as any).code==='receipt_server_limit');assert.equal(f.writes.length,0);assert.equal(f.journal.rows.length,0);});
test('oversized receipt duplicate final IDs and final-line invalid precision fail before any write',async()=>{const f=fixture();large(f,2001);assert.throws(()=>parseReceipt(f.dto()));const g=fixture(),input=large(g);input.items[1701].quantityReceived='0.001';await assert.rejects(()=>g.workflow.prepare(input),e=>/Рядок 1702/.test((e as Error).message));assert.equal(g.writes.length,0);g.getSource().items[1701].id=g.getSource().items[0].id;assert.throws(()=>parseReceipt(g.dto()));});
test('large receipt changed on the final page invalidates review and never posts',async()=>{const f=fixture(),r=await f.workflow.prepare(large(f));f.getSource().items[1701].batchNumber='changed';assert.equal((await f.workflow.submit(r.requestId,'123456')).status,'conflict');assert.equal(f.posts(),0);});
test('metadata listing supports old-server 404 fallback but never falls back on denied or malformed replies',async()=>{const f=fixture(),read=f.session.read;let legacy=0;f.session.read=async p=>{if(p.startsWith('/api/erp/receipts?'))throw Object.assign(Error('old'),{status:404});legacy++;return read(p);};assert.equal((await f.workflow.list({locationId:location,page:1,search:'',status:''})).items[0].itemCount,1);assert.equal(legacy,1);for(const status of [403,500]){f.session.read=async()=>{throw Object.assign(Error('denied'),{status});};await assert.rejects(()=>f.workflow.list({locationId:location,page:1,search:'',status:''}));assert.equal(legacy,1);}});
test('metadata reads cannot cross a logout boundary or accept more than 50 summaries',async()=>{const f=fixture(),read=f.session.read;f.session.read=async p=>{const body=await read(p);f.logout();return body;};await assert.rejects(()=>f.workflow.list({locationId:location,page:1,search:'',status:''}));const g=fixture();g.session.read=async()=>({protocol:'receipts.desktop.v1',data:{items:Array.from({length:51},()=>({id:receipt,destinationStoreId:location,itemCount:1702})),page:1,pageSize:50,totalCount:51,totalPages:2}});await assert.rejects(()=>g.workflow.list({locationId:location,page:1,search:'',status:''}));});
test('receipt-specific encrypted journal durably restores a wide 2000-line record above the old 4 MiB limit',async()=>{const dir=await mkdtemp(join(tmpdir(),'agru-large-journal-'));try{const f=fixture(),r=await f.workflow.prepare(large(f,2000,true)),file=join(dir,'receiving.bin'),cipher={encrypt:async(s:string)=>Buffer.from([...Buffer.from(s)].map(v=>v^0xa5)),decrypt:async(b:Buffer)=>Buffer.from([...b].map(v=>v^0xa5)).toString()};assert.ok(Buffer.byteLength(JSON.stringify(r))>4*1024*1024);await new EncryptedReceivingJournal(file,cipher).save(r);const rows=await new EncryptedReceivingJournal(file,cipher).list();assert.equal(rows[0].snapshot.items.length,2000);assert.equal(rows[0].edits[1999].quantityReceived,'1.25');assert.ok(!(await readFile(file)).includes(Buffer.from('Ї'.repeat(20))));}finally{await rm(dir,{recursive:true,force:true});}});

function collaboration(f:ReturnType<typeof fixture>){
 const group={key:'other',name:'Інше',lineIds:[line],ownerId:actor,ownerName:'Комірник',fingerprint:'c'.repeat(64),ready:false,completedAt:null};
 const work={receiptId:receipt,locationId:location,active:true,open:true,groups:[group]};f.getSource().receivingWork=work;
 const original=f.session.read;f.session.read=async path=>path.endsWith('/category-work')?structuredClone(work):original(path);return work;
}
test('category metadata rejects cross-location, duplicate memberships and denied responses without fallback',async()=>{
 const f=fixture(),work=collaboration(f);assert.equal((await f.workflow.work(receipt,location))!.groups.length,1);
 work.locationId=product;await assert.rejects(f.workflow.work(receipt,location));work.locationId=location;
 work.groups.push({...work.groups[0],key:'second'});await assert.rejects(f.workflow.work(receipt,location));
 f.session.read=async()=>{throw Object.assign(new Error('denied'),{status:403});};await assert.rejects(f.workflow.work(receipt,location));
 f.session.read=async()=>{throw Object.assign(new Error('old API'),{status:404});};assert.equal(await f.workflow.work(receipt,location),null);
});
test('category save posts only the owned partition using exact decimals, with a stable replay identity',async()=>{
 const f=fixture(),work=collaboration(f);let body:any;f.session.write=async(method,path,value)=>{assert.equal(method,'POST');assert.equal(path,`/api/receipts/${receipt}/category-work`);body=JSON.stringify(value);return{status:200,body:work};};
 const requestId=randomUUID(),command={action:'save' as const,key:'other',save:{requestId,expectedFingerprint:work.groups[0].fingerprint,complete:true,items:f.input().items}};
 await f.workflow.changeWork(receipt,location,command);assert.ok(body.includes('"quantityReceived":2.25'));assert.ok(body.includes('"pricePurchase":12.50'));assert.equal(JSON.parse(body).save.requestId,requestId);
 const before=body;await f.workflow.changeWork(receipt,location,command);assert.equal(body,before);
 await assert.rejects(f.workflow.prepare(f.input()));
});
test('category saves cannot inject foreign rows, steal an owner or claim outside their group',async()=>{
 const f=fixture(),work=collaboration(f);let writes=0;f.session.write=async()=>{writes++;return{status:200,body:work};};
 const command={action:'save' as const,key:'other',save:{requestId:randomUUID(),expectedFingerprint:work.groups[0].fingerprint,complete:true,items:f.input().items}};
 await assert.rejects(f.workflow.changeWork(receipt,location,{...command,save:{...command.save,items:[{...command.save.items[0],itemId:product}]}}));
 await assert.rejects(f.workflow.changeWork(receipt,location,{action:'take',key:'other',lineIds:[product]}));
 work.groups[0].ownerId=product;await assert.rejects(f.workflow.changeWork(receipt,location,command));assert.equal(writes,0);
});
test('category draft allows unfinished expiry and all-zero rejected goods without changing stock',async()=>{
 const f=fixture(),work=collaboration(f);let sent:any;f.session.write=async(_m,_p,value)=>{sent=JSON.parse(JSON.stringify(value));return{status:200,body:work};};
 await f.workflow.changeWork(receipt,location,{action:'save',key:'other',save:{requestId:randomUUID(),expectedFingerprint:work.groups[0].fingerprint,complete:false,items:[{...f.input().items[0],quantityReceived:'0',expiryDate:''}]}});
 assert.equal(sent.save.items[0].expiryDate,null);assert.equal(sent.save.items[0].quantityReceived,0);assert.equal(f.posts(),0);
});
test('completed categories create a full reviewed journal without the whole-document PUT',async()=>{
 const f=fixture(),work=collaboration(f);f.getSource().items[0].quantityReceived=2.25;
 await assert.rejects(f.workflow.review(receipt,location,f.input().fingerprint));work.groups[0].ready=true;
 const record=await f.workflow.review(receipt,location,f.input().fingerprint);assert.equal(record.status,'review');assert.equal(record.edits.length,1);assert.equal(f.writes.length,0);
 assert.equal((await f.workflow.submit(record.requestId,'123456')).status,'posted');assert.equal(f.posts(),1);assert.equal(f.writes.filter(w=>w.method==='PUT').length,0);
});
test('a changed session prevents any category command after its source read',async()=>{
 const f=fixture();collaboration(f);let writes=0;const read=f.session.read;f.session.read=async path=>{const result=await read(path);if(path.endsWith('/category-work'))f.logout();return result;};f.session.write=async()=>{writes++;return{status:200,body:{}};};await assert.rejects(f.workflow.changeWork(receipt,location,{action:'take',key:'other'}));assert.equal(writes,0);
});
