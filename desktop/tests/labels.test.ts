import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {defaultLabel,LABEL_PRESETS,type LabelDraft} from '../src/shared/labels';
import {draftInput,EncryptedLabelDraftJournal,labelHash,layout,renderLabel} from '../electron/label-model';
import {LabelDraftWorkflow,type LabelSession} from '../electron/labels';
const actor='11111111-1111-4111-8111-111111111111',tenant='22222222-2222-4222-8222-222222222222',location='33333333-3333-4333-8333-333333333333';
function fixture(){let revision=1,manage=true,preview=true,mfa=true,assigned=true,owner=actor,server='https://erp.example',disk=false;const rows:LabelDraft[]=[];
 const session:LabelSession={capture:()=>({server,tenantId:tenant,actorId:owner,revision}),assert:r=>{if(r!==revision)throw Error('session changed');},currentUser:async()=>({id:owner,tenantId:tenant,tenantName:'Company',fullName:'Manager',email:'synthetic@example.invalid',role:'store_manager',twoFactorEnabled:mfa,passwordIsTemporary:false}),access:async()=>({canManage:manage,canPreview:preview,mode:'planning_only'}),locations:async()=>assigned?[{id:location,name:'Store',address:null,locationType:'retail_store',isActive:true}]:[]};
 const journal={list:async()=>structuredClone(rows),save:async(r:LabelDraft)=>{if(disk)throw Error('disk');rows.push(structuredClone(r));},remove:async()=>{throw Error('no destructive interface');}};
 return{session,journal,rows,wf:new LabelDraftWorkflow(session,journal),input:()=>({templateKey:null,expectedVersion:null,data:defaultLabel()}),logout:()=>{revision++;},otherUser:()=>{owner='44444444-4444-4444-8444-444444444444';revision++;},otherServer:()=>{server='https://other.example';revision++;},deny:()=>{manage=false;},denyAll:()=>{preview=false;},noMfa:()=>{mfa=false;},revokeLocation:()=>{assigned=false;},disk:()=>{disk=true;}};
}
test('all documented presets produce bounded, watermarked development SVG with no external assets',()=>{
 for(const p of LABEL_PRESETS){const d=layout(defaultLabel(p.widthMm,p.heightMm)),r=renderLabel(d);assert.equal(r.developmentOnly,true);assert.match(r.svg,/ТЕСТ · НЕ ДЛЯ ПРОДАЖУ/);assert.match(r.svg,/ЦІНИ УМОВНІ/);assert.match(r.svg,/123,45/);assert.ok(!/href=|<script|<foreignObject|https?:\/\/(?!www.w3.org)/.test(r.svg));}
});
test('renderer escapes user text, rejects executable field types and preserves the fixed warning',()=>{
 const d=defaultLabel();d.elements[0].field='text';d.elements[0].text='<script src="https://evil.invalid">&';const r=renderLabel(d);assert.ok(!r.svg.includes('<script'));assert.ok(r.svg.includes('&lt;script'));assert.match(r.svg,/НЕ ДЛЯ ПРОДАЖУ/);
 assert.throws(()=>layout({...d,elements:[{...d.elements[0],field:'html'}]}));
});
test('invalid dimensions, precision, font, duplicate IDs and protected bands fail closed',()=>{
 const d=defaultLabel();for(const bad of [{widthMm:NaN},{widthMm:1000},{heightMm:19},{dpi:600},{widthMm:58.001}])assert.throws(()=>layout({...d,...bad}));
 for(const bad of [{x:-1},{y:0},{x:55},{fontMm:99},{width:1000},{id:'x) url(https://evil.invalid)'}])assert.throws(()=>layout({...d,elements:[{...d.elements[0],...bad}]}));
 assert.throws(()=>layout({...d,elements:[d.elements[0],d.elements[0]]}));assert.throws(()=>draftInput({templateKey:null,expectedVersion:1,data:d}));
});
test('revisions are append-only and stale or foreign keys cannot replace a template',async()=>{
 const f=fixture(),first=await f.wf.save(location,f.input());const data={...first.data,name:'Edited'};
 const next=await f.wf.save(location,{templateKey:first.templateKey,expectedVersion:1,data});assert.equal(next.version,2);assert.equal(f.rows[0].data.name,'Демонстраційний макет');assert.notEqual(first.contentHash,next.contentHash);
 await assert.rejects(f.wf.save(location,{templateKey:first.templateKey,expectedVersion:1,data}));assert.equal(f.rows.length,2);
 f.otherUser();assert.deepEqual(await f.wf.list(location),[]);await assert.rejects(f.wf.save(location,{templateKey:first.templateKey,expectedVersion:2,data}));
});
test('concurrent edits with the same head have one winner',async()=>{const f=fixture(),first=await f.wf.save(location,f.input());const command={templateKey:first.templateKey,expectedVersion:1,data:first.data};const results=await Promise.allSettled([f.wf.save(location,command),f.wf.save(location,command)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(f.rows.length,2);});
test('live permissions, MFA and location assignment prevent edits; read-only viewing can remain available',async()=>{
 for(const action of ['deny','denyAll','noMfa','revokeLocation'] as const){const f=fixture();f[action]();await assert.rejects(f.wf.save(location,f.input()));assert.equal(f.rows.length,0);}
 const f=fixture();await f.wf.save(location,f.input());f.deny();assert.equal((await f.wf.list(location)).length,1);assert.equal((await f.wf.access(location)).canEdit,false);
 f.revokeLocation();await assert.rejects(f.wf.preview(location,defaultLabel()));
});
test('other server and actor never see saved revisions',async()=>{const f=fixture();await f.wf.save(location,f.input());f.otherServer();assert.deepEqual(await f.wf.list(location),[]);});
test('session change during disk completion rejects result and disk failure never reports success',async()=>{
 const f=fixture(),wf=new LabelDraftWorkflow(f.session,{...f.journal,save:async r=>{await f.journal.save(r);f.logout();}});await assert.rejects(wf.save(location,f.input()));assert.equal(f.rows[0].actorId,actor);
 const d=fixture();d.disk();await assert.rejects(d.wf.save(location,d.input()));assert.equal(d.rows.length,0);
});
test('export uses a saved immutable revision and rechecks session/location after the file picker',async()=>{
 const f=fixture(),r=await f.wf.save(location,f.input());let saved=false;
 const result=await f.wf.exportTest(location,r.requestId,async(doc,authorize)=>{assert.match(doc.fileName,/^agru-TEST-.*\.svg$/);assert.match(doc.svg,new RegExp(r.contentHash));await authorize();saved=true;return{saved:true};});assert.ok(result.saved&&saved);
 await assert.rejects(f.wf.exportTest(location,r.requestId,async(_doc,authorize)=>{f.revokeLocation();await authorize();return{saved:true};}));
 const g=fixture(),old=await g.wf.save(location,g.input());await assert.rejects(g.wf.exportTest(location,old.requestId,async(_doc,authorize)=>{g.logout();await authorize();return{saved:true};}));
});
test('foreign revision export does not open a file picker',async()=>{const f=fixture(),r=await f.wf.save(location,f.input());f.otherUser();await assert.rejects(f.wf.exportTest(location,r.requestId,async()=>{assert.fail('foreign export');}));});
test('encrypted journal restores revisions and rejects corrupted content hashes',async()=>{
 const f=fixture(),row=await f.wf.save(location,f.input()),dir=await mkdtemp(join(tmpdir(),'agru-p4a-')),path=join(dir,'labels.bin'),cipher={encrypt:async(s:string)=>Buffer.from(Buffer.from(s).map(b=>b^0x5a)),decrypt:async(b:Buffer)=>Buffer.from(b.map(v=>v^0x5a)).toString()};
 try{const book=new EncryptedLabelDraftJournal(path,cipher);await book.save(row);assert.equal((await new EncryptedLabelDraftJournal(path,cipher).list())[0].contentHash,labelHash(row.data));assert.equal((await readFile(path)).includes(Buffer.from('Демонстраційний макет')),false);await assert.rejects(book.save({...row,contentHash:'0'.repeat(64)}));}finally{await rm(dir,{recursive:true,force:true});}
});
