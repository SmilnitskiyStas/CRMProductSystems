import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { DesktopService } from '../electron/service';
import { delta, quantity, EncryptedAdjustmentJournal, type AdjustmentJournal, type JournalCipher } from '../electron/adjustment-journal';
import type { Adjustment } from '../src/shared/contracts';
import type { Transport, WireRequest, WireResponse } from '../electron/transport';

const tenant='11111111-1111-4111-8111-111111111111',actor='33333333-3333-4333-8333-333333333333',location='22222222-2222-4222-8222-222222222222',batch='55555555-5555-4555-8555-555555555555';
const user={id:actor,tenantId:tenant,role:'store_manager',email:'synthetic@example.invalid',fullName:'Тест',twoFactorEnabled:true};
const input={locationId:location,batchId:batch,quantity:'4,50',reason:'Фактичний перерахунок партії'};
const sample=():Adjustment=>({requestId:'66666666-6666-4666-8666-666666666666',server:'https://erp.invalid',tenantId:tenant,actorId:actor,locationId:location,batchId:batch,productName:'Тестовий товар',batchNumber:'B1',expectedQuantity:'3.25',quantity:'4.50',delta:'+1.25',reason:input.reason,createdAt:new Date().toISOString(),status:'draft'});
class MemoryJournal implements AdjustmentJournal{
  records:Adjustment[]=[];fail=false;
  async list(){return structuredClone(this.records);}
  async save(record:Adjustment){if(this.fail)throw Object.assign(new Error('Storage'),{code:'journal_unavailable'});this.records=this.records.filter(r=>r.requestId!==record.requestId);this.records.push(structuredClone(record));}
  async remove(id:string){this.records=this.records.filter(r=>r.requestId!==id);}
}
function fixture(journal:AdjustmentJournal=new MemoryJournal(),identity={...user}){
  const calls:WireRequest[]=[];let count='3.25';let allowed=true;let proof=true;
  let post:(request:WireRequest)=>Promise<WireResponse>=async request=>({status:200,body:{tenantId:tenant,requestId:(request.body as any).requestId,batchId:batch,documentId:actor,postingId:location,entryId:batch,eventId:tenant,quantityBefore:'3.25',quantityAfter:'4.50',postedAt:new Date().toISOString(),replayed:false}});
  const transport:Transport=async(_server,r)=>{calls.push(r);
    if(r.path.endsWith('/login')||r.path.endsWith('/refresh'))return{status:200,body:{accessToken:'private-token',user:identity},cookie:'refreshToken=private-cookie'};
    if(r.path.endsWith('/logout'))return{status:204,body:null};
    if(r.path.endsWith('/me'))return{status:200,body:identity};
    if(r.path.includes('/scopes/'))return{status:200,body:{locationId:location,configured:allowed,fenced:allowed,canAdjust:allowed}};
    if(r.path==='/api/stock/'+batch)return{status:200,body:{id:batch,storeId:location,productName:'Тестовий товар',batchNumber:'B1',quantity:Number(count)}};
    if(r.path.endsWith('/step-up'))return proof?{status:200,body:{accessToken:'stepped-token',user:identity}}:{status:401,body:{error:'Invalid'}};
    return post(r);
  };
  const service=new DesktopService(transport,true,'0.2.0',async()=>{},journal);service.restoreServer('https://erp.invalid');
  return{service,journal,calls,transport,setCount:(q:string)=>count=q,setAllowed:(v:boolean)=>allowed=v,setProof:(v:boolean)=>proof=v,setPost:(fn:typeof post)=>post=fn};
}
async function login(s:DesktopService){await s.login(user.email,'synthetic-password');}
test('quantities canonicalize commas and preserve exact cents without floating point arithmetic',()=>{
  assert.equal(quantity('00000001,1'),'1.10');assert.equal(quantity('99999999.99'),'99999999.99');
  assert.equal(delta('99999999.99','0.00'),'-99999999.99');assert.equal(delta('0.10','0.30'),'+0.20');
  for(const value of ['-1','1e2','1.001','100000000','1,000.00','NaN','','0x10'])assert.throws(()=>quantity(value));
});
test('review refetches the batch and assigns immutable parameters and a main-generated request identity',async()=>{
  const f=fixture();await login(f.service);const draft=await f.service.prepareAdjustment(input);
  assert.equal(draft.expectedQuantity,'3.25');assert.equal(draft.quantity,'4.50');assert.equal(draft.delta,'+1.25');assert.equal(draft.actorId,actor);
  assert.equal(f.calls.filter(r=>r.path.includes('/adjustments')).length,0);
  await assert.rejects(f.service.prepareAdjustment(input),e=>(e as any).code==='pending_adjustment');
});
test('disabled scope cannot prepare a posting',async()=>{
  const f=fixture();await login(f.service);f.setAllowed(false);await assert.rejects(f.service.prepareAdjustment(input),e=>(e as any).code==='inventory_posting_disabled');
  assert.equal((await f.journal.list()).length,0);
});
test('non-manager and unenrolled accounts cannot prepare a posting',async()=>{
  for(const identity of [{...user,role:'storekeeper'},{...user,twoFactorEnabled:false}]){
    const f=fixture(new MemoryJournal(),identity);await login(f.service);await assert.rejects(f.service.prepareAdjustment(input));assert.equal((await f.journal.list()).length,0);
  }
});
test('fresh MFA proof stays in main and string quantities are submitted once',async()=>{
  const f=fixture();await login(f.service);const draft=await f.service.prepareAdjustment(input);const posted=await f.service.submitAdjustment(draft.requestId,'123456');
  assert.equal(posted.status,'posted');assert.ok(!JSON.stringify(posted).includes('token'));
  const req=f.calls.find(r=>r.path.endsWith('/adjustments'))!;assert.equal(req.accessToken,'stepped-token');assert.equal(req.cookie,undefined);
  assert.deepEqual(req.body,{requestId:draft.requestId,locationId:location,batchId:batch,expectedQuantity:'3.25',quantity:'4.50',reason:input.reason});
  await f.service.submitAdjustment(draft.requestId,'123456');assert.equal(f.calls.filter(r=>r.path.endsWith('/adjustments')).length,1);
});
test('invalid MFA cannot send the inventory POST',async()=>{
  const f=fixture();await login(f.service);const draft=await f.service.prepareAdjustment(input);f.setProof(false);
  await assert.rejects(f.service.submitAdjustment(draft.requestId,'000000'),e=>(e as any).code==='mfa_invalid');
  assert.equal((await f.journal.list())[0].status,'draft');assert.equal(f.calls.filter(r=>r.path.endsWith('/adjustments')).length,0);
});
test('stale quantity becomes a conflict before MFA or inventory mutation',async()=>{
  const f=fixture();await login(f.service);const draft=await f.service.prepareAdjustment(input);f.setCount('7.00');
  assert.equal((await f.service.submitAdjustment(draft.requestId,'123456')).status,'conflict');
  assert.equal(f.calls.filter(r=>r.path.endsWith('/step-up')||r.path.endsWith('/adjustments')).length,0);
});
test('lost response survives restart and retries identical body instead of a new operation',async()=>{
  const journal=new MemoryJournal();const f=fixture(journal);await login(f.service);const draft=await f.service.prepareAdjustment(input);
  f.setPost(async()=>{throw new Error('lost after commit');});assert.equal((await f.service.submitAdjustment(draft.requestId,'123456')).status,'pending');
  await assert.rejects(f.service.dismissAdjustment(draft.requestId),e=>(e as any).code==='pending_adjustment');
  await f.service.logout();const restarted=fixture(journal);await login(restarted.service);restarted.setCount('4.50');
  const receipt=await restarted.service.submitAdjustment(draft.requestId,'654321');assert.equal(receipt.status,'posted');
  assert.deepEqual(f.calls.find(r=>r.path.endsWith('/adjustments'))!.body,restarted.calls.find(r=>r.path.endsWith('/adjustments'))!.body);
});
test('unconfirmed retry stays pending when its current scope is disabled',async()=>{
  const f=fixture();await login(f.service);const draft=await f.service.prepareAdjustment(input);f.setPost(async()=>({status:503,body:{}}));await f.service.submitAdjustment(draft.requestId,'123456');f.setAllowed(false);
  await assert.rejects(f.service.submitAdjustment(draft.requestId,'654321'));assert.equal((await f.journal.list())[0].status,'pending');
});
test('switching an origin alias cannot bypass an unresolved operation for the same tenant and batch',async()=>{
  const journal=new MemoryJournal();journal.records=[{...sample(),status:'pending',server:'https://original.invalid'}];const f=fixture(journal);await login(f.service);
  assert.deepEqual(await f.service.adjustments(),[]);await assert.rejects(f.service.prepareAdjustment(input),e=>(e as any).code==='pending_adjustment');
});
test('two confirmation clicks serialize to a single inventory request',async()=>{
  const f=fixture();await login(f.service);const draft=await f.service.prepareAdjustment(input);let finish!:(value:WireResponse)=>void;
  f.setPost(()=>new Promise(r=>{finish=r;}));const first=f.service.submitAdjustment(draft.requestId,'123456');while(!finish)await new Promise(r=>setImmediate(r));
  await assert.rejects(f.service.submitAdjustment(draft.requestId,'654321'),e=>(e as any).code==='busy');
  finish({status:200,body:{tenantId:tenant,requestId:draft.requestId,batchId:batch,documentId:actor,postingId:location,entryId:batch,eventId:tenant,quantityBefore:'3.25',quantityAfter:'4.50',postedAt:new Date().toISOString(),replayed:false}});
  assert.equal((await first).status,'posted');assert.equal(f.calls.filter(r=>r.path.endsWith('/adjustments')).length,1);
});
test('server conflict cannot silently overwrite the quantity or reuse a confirmed draft',async()=>{
  const f=fixture();await login(f.service);const draft=await f.service.prepareAdjustment(input);f.setPost(async()=>({status:409,body:{code:'inventory_posting_conflict'}}));
  assert.equal((await f.service.submitAdjustment(draft.requestId,'123456')).status,'conflict');await assert.rejects(f.service.submitAdjustment(draft.requestId,'654321'));
});
test('forged receipt remains unresolved and cannot be dismissed',async()=>{
  const f=fixture();await login(f.service);const draft=await f.service.prepareAdjustment(input);f.setPost(async()=>({status:200,body:{requestId:actor}}));
  assert.equal((await f.service.submitAdjustment(draft.requestId,'123456')).status,'pending');await assert.rejects(f.service.dismissAdjustment(draft.requestId));
});
test('storage failure occurs before any inventory POST',async()=>{
  const journal=new MemoryJournal();const f=fixture(journal);await login(f.service);const draft=await f.service.prepareAdjustment(input);journal.fail=true;
  await assert.rejects(f.service.submitAdjustment(draft.requestId,'123456'));assert.equal(f.calls.filter(r=>r.path.endsWith('/adjustments')).length,0);
});
test('journal entries from another origin or user are invisible and cannot be submitted',async()=>{
  const journal=new MemoryJournal();journal.records=[{...sample(),server:'https://other.invalid'}];const f=fixture(journal);await login(f.service);
  assert.deepEqual(await f.service.adjustments(),[]);await assert.rejects(f.service.submitAdjustment(sample().requestId,'123456'));
  journal.records=[{...sample(),actorId:tenant}];assert.deepEqual(await f.service.adjustments(),[]);
});
test('late successful reply after logout is retained for the original identity without leaking it to the renderer',async()=>{
  const f=fixture();await login(f.service);const draft=await f.service.prepareAdjustment(input);let finish!:(r:WireResponse)=>void;
  f.setPost(()=>new Promise(r=>{finish=r;}));const posting=f.service.submitAdjustment(draft.requestId,'123456');
  while(!finish)await new Promise(r=>setImmediate(r));await f.service.logout();
  finish({status:200,body:{tenantId:tenant,requestId:draft.requestId,batchId:batch,documentId:actor,postingId:location,entryId:batch,eventId:tenant,quantityBefore:'3.25',quantityAfter:'4.50',postedAt:new Date().toISOString(),replayed:false}});
  await assert.rejects(posting,e=>(e as any).code==='session_changed');assert.equal((await f.journal.list())[0].status,'posted');
});
test('encrypted atomic journal survives reopening, serializes updates and fails closed on corrupt data',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'agru-w5b-journal-'));const path=join(directory,'journal.bin');const key=randomBytes(32);
  const cipher:JournalCipher={encrypt:async value=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,c.update(value,'utf8'),c.final(),c.getAuthTag()]);},decrypt:async value=>{const d=createDecipheriv('aes-256-gcm',key,value.subarray(0,12));d.setAuthTag(value.subarray(-16));return Buffer.concat([d.update(value.subarray(12,-16)),d.final()]).toString('utf8');}};
  try{
    const journal=new EncryptedAdjustmentJournal(path,cipher);await journal.save(sample());assert.ok(!(await readFile(path)).includes(Buffer.from(input.reason)));
    const reopened=new EncryptedAdjustmentJournal(path,cipher);assert.equal((await reopened.list())[0].quantity,'4.50');
    await Promise.all([reopened.save({...sample(),requestId:actor}),reopened.save({...sample(),requestId:tenant})]);assert.equal((await reopened.list()).length,3);
    await reopened.save({...sample(),status:'pending'});await assert.rejects(reopened.remove(sample().requestId));
    await writeFile(path,'corrupt');await assert.rejects(reopened.list(),e=>(e as any).code==='journal_unavailable');await assert.rejects(reopened.save(sample()));
  }finally{if(directory.startsWith(join(tmpdir(),'agru-w5b-journal-')))await rm(directory,{recursive:true,force:true});}
});
