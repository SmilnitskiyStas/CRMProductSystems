import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DesktopService } from '../electron/service';
import { DesktopError, serverAddress, trustedFrame } from '../electron/security';
import type { Transport, WireRequest, WireResponse } from '../electron/transport';

const tenant = '11111111-1111-4111-8111-111111111111';
const location = '22222222-2222-4222-8222-222222222222';
const userId = '33333333-3333-4333-8333-333333333333';
const user = { id: userId, tenantId: tenant, role: 'store_manager', email: 'synthetic@example.invalid', fullName: 'Тестовий менеджер', tenantName: 'Тестове підприємство', twoFactorEnabled: true };
const session = (): WireResponse => ({ status: 200, body: { accessToken: 'access-secret', user }, cookie: 'refreshToken=refresh-secret' });
type Handler = (request: WireRequest, server: string) => WireResponse | Promise<WireResponse>;
function fixture(handler: Handler = () => session()) {
  const calls: { server: string; request: WireRequest }[] = []; const saved: string[] = [];
  const transport: Transport = async (server, request) => { calls.push({ server, request }); return handler(request, server); };
  const service = new DesktopService(transport, true, '0.1.0', async server => { saved.push(server); });
  service.restoreServer('https://erp.example.invalid');
  return { service, calls, saved };
}
async function signedIn(handler: Handler) { const f = fixture((r,s) => r.path === '/api/auth/login' ? session() : handler(r,s)); await f.service.login(user.email,'synthetic-password'); return f; }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve=r; }); return { promise, resolve }; }
const code = (expected: string) => (error: unknown) => error instanceof DesktopError && error.code === expected;

test('only HTTPS origins and explicit development loopback HTTP are accepted', () => {
  assert.equal(serverAddress(' https://erp.example.invalid/ ', false), 'https://erp.example.invalid');
  assert.equal(serverAddress('http://localhost:5101', true), 'http://localhost:5101');
  for (const value of ['http://localhost:5101','http://192.168.1.10','https://u:p@example.invalid','https://example.invalid/api','https://example.invalid/?x=1','file:///C:/secret','javascript:alert(1)'])
    assert.throws(() => serverAddress(value,false), code('server_address'));
  assert.throws(() => serverAddress('http://127.0.0.1.example.invalid',true));
});
test('IPC accepts only the exact trusted main frame and webContents', () => {
  const url='agru://erp/index.html'; assert.equal(trustedFrame(1,1,url,url,true),true);
  for (const [sender,expected,frame,trusted,isMain] of [[2,1,url,url,true],[1,1,'https://evil.invalid',url,true],[1,1,url,url,false],[1,1,url+'?attack',url,true]] as const)
    assert.equal(trustedFrame(sender,expected,frame,trusted,isMain),false);
});
test('configuration persists only server origin and a restart is signed out', async () => {
  const f=fixture();await f.service.configure('https://new.example.invalid');assert.deepEqual(f.saved,['https://new.example.invalid']);
  await f.service.login(user.email,'synthetic-password');const state=f.service.state();
  assert.equal(state.user?.tenantId,tenant);assert.equal(state.authStep,'ready');
  assert.ok(!JSON.stringify(state).includes('secret'));assert.ok(!JSON.stringify(state).includes('synthetic-password'));
  const restarted=fixture().service;assert.equal(restarted.state().user,null);
  await assert.rejects(f.service.configure('https://third.example.invalid'),code('sign_out_first'));
});
test('401 login error never exposes a server error body or credentials', async () => {
  const f=fixture(()=>({status:401,body:{error:'password=should-not-leak'}}));
  await assert.rejects(f.service.login(user.email,'synthetic-password'), e => code('unauthorized')(e)&&!(e as Error).message.includes('should-not-leak'));
  assert.equal(f.service.state().user,null);
});
test('MFA challenge is kept in main and only code verification can finish login', async () => {
  const f=fixture(r=>r.path==='/api/auth/login'?{status:200,body:{requiresTwoFactor:true,challengeToken:'challenge-secret'}}:session());
  const first=await f.service.login(user.email,'synthetic-password');assert.equal(first.state.authStep,'verify');assert.ok(!JSON.stringify(first).includes('challenge-secret'));
  await f.service.verify('123456');assert.equal(f.service.state().authStep,'ready');
  assert.deepEqual(f.calls[1].request.body,{challengeToken:'challenge-secret',code:'123456'});
});
test('mandatory enrollment returns setup secret and recovery codes once without session tokens', async () => {
  const f=fixture(r=>r.path==='/api/auth/login'?{status:200,body:{requiresMfaEnrollment:true,enrollmentToken:'enrollment-secret'}}
    :r.path.endsWith('/setup')?{status:200,body:{secret:'TOTPSETUP',otpauthUri:'otpauth://totp/synthetic'}}
    :{...session(),body:{...(session().body as object),recoveryCodes:['one-time-code']}});
  const first=await f.service.login(user.email,'synthetic-password');assert.equal(first.state.authStep,'enroll');assert.equal(first.enrollment?.secret,'TOTPSETUP');
  assert.ok(!JSON.stringify(first).includes('enrollment-secret'));
  const result=await f.service.verify('123456');assert.deepEqual(result.recoveryCodes,['one-time-code']);assert.ok(!JSON.stringify(result).includes('access-secret'));
  assert.ok(!JSON.stringify(f.service.state()).includes('one-time-code'));
});
test('unsupported identities are rejected and their newly minted session revoked', async () => {
  const f=fixture(r=>r.path.endsWith('/logout')?{status:204,body:null}:{...session(),body:{accessToken:'access-secret',user:{...user,role:'consumer'}}});
  await assert.rejects(f.service.login(user.email,'synthetic-password'),code('work_account'));assert.equal(f.service.state().user,null);
  assert.equal(f.calls.at(-1)?.request.path,'/api/auth/logout');
});
test('missing refresh proof rejects and revokes an incomplete login', async () => {
  const f=fixture(r=>r.path.endsWith('/logout')?{status:204,body:null}:{status:200,body:session().body});
  await assert.rejects(f.service.login(user.email,'synthetic-password'),code('refresh_missing'));
  assert.equal(f.service.state().user,null);assert.equal(f.calls.at(-1)?.request.path,'/api/auth/logout');
});
test('logout invalidates in-flight login and revokes the late response', async () => {
  const wait=deferred<WireResponse>();const f=fixture(r=>r.path.endsWith('/login')?wait.promise:{status:204,body:null});
  const login=f.service.login(user.email,'synthetic-password');await f.service.logout();wait.resolve(session());
  await assert.rejects(login,code('session_changed'));assert.equal(f.service.state().user,null);assert.equal(f.calls.at(-1)?.request.cookie,'refreshToken=refresh-secret');
});
test('offline logout clears memory immediately and reports revocation uncertainty', async () => {
  const f=await signedIn(()=>{throw new DesktopError('network','Offline');});
  const logout=f.service.logout();assert.equal(f.service.state().user,null);await assert.rejects(logout,code('logout_offline'));
  await assert.rejects(f.service.scope(location),code('unauthorized'));
});
test('concurrent expired reads share one refresh rotation and retry with new credentials', async () => {
  let refreshes=0;const wait=deferred<WireResponse>();
  const f=await signedIn(r=>{
    if(r.path.endsWith('/refresh')){refreshes++;return wait.promise;}
    if(r.accessToken==='access-secret')return{status:401,body:null};
    return{status:200,body:{locationId:location,configured:false,fenced:false,canAdjust:false}};
  });
  const a=f.service.scope(location);const b=f.service.scope(location);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(refreshes,1);
  wait.resolve({...session(),body:{accessToken:'rotated-access',user},cookie:'refreshToken=rotated-refresh'});
  await Promise.all([a,b]);assert.equal(refreshes,1);
  assert.equal(f.calls.filter(c=>c.request.cookie).length,1);
  assert.equal(f.calls.at(-1)?.request.accessToken,'rotated-access');
});
test('a late refresh after switching servers revokes only at its original server', async () => {
  const wait=deferred<WireResponse>();
  const f=await signedIn(r=>r.path.endsWith('/refresh')?wait.promise:r.path.endsWith('/logout')?{status:204,body:null}:{status:401,body:null});
  const read=f.service.scope(location);await new Promise(resolve=>setImmediate(resolve));
  await f.service.logout();await f.service.configure('https://new.example.invalid');wait.resolve(session());
  await assert.rejects(read,code('session_changed'));
  const revocations=f.calls.filter(c=>c.request.path.endsWith('/logout'));
  assert.ok(revocations.every(c=>c.server==='https://erp.example.invalid'));assert.equal(f.service.state().serverUrl,'https://new.example.invalid');
});
test('server cannot silently change the work identity during refresh', async () => {
  const f=await signedIn(r=>r.path.endsWith('/refresh')?{...session(),body:{accessToken:'other-token',user:{...user,tenantId:location}}}:r.path.endsWith('/logout')?{status:204,body:null}:{status:401,body:null});
  await assert.rejects(f.service.scope(location),code('session_changed'));assert.equal(f.service.state().user,null);
});
test('expired refresh clears local session without repeated access retries', async () => {
  const f=await signedIn(()=>({status:401,body:null}));await assert.rejects(f.service.scope(location),code('unauthorized'));
  assert.equal(f.service.state().user,null);assert.equal(f.calls.filter(c=>c.request.path.endsWith('/refresh')).length,1);
});
test('403 never triggers refresh and is not mistaken for an empty location list', async () => {
  const f=await signedIn(()=>({status:403,body:null}));await assert.rejects(f.service.scope(location),e=>(e as DesktopError).status===403);
  assert.equal(f.calls.length,2);assert.notEqual(f.service.state().user,null);
});
test('location list is refreshed under current identity and excludes inactive locations', async () => {
  const f=await signedIn(r=>({status:200,body:r.path.endsWith('/me')?user:[{id:location,name:'Склад',isActive:true},{id:userId,name:'Закритий',isActive:false}]}));
  const rows=await f.service.locations();assert.deepEqual(rows.map(r=>r.id),[location]);
});
test('stock query fixes one location, paginates, encodes search, and performs no mutation', async () => {
  const f=await signedIn(()=>({status:200,body:{items:[],totalCount:0,page:2,pageSize:50,totalPages:0}}));
  await f.service.stock({locationId:location,page:2,search:'товар & партія',status:'temp_violation'});
  const request=f.calls.at(-1)!.request;assert.equal(request.method,'GET');const q=new URL('https://test.invalid'+request.path).searchParams;
  assert.equal(q.get('storeIds'),location);assert.equal(q.get('search'),'товар & партія');assert.equal(q.get('pageSize'),'50');
  assert.equal(request.cookie,undefined);
});
test('invalid stock filters, untrusted location IDs and cross-location response are rejected', async () => {
  const f=await signedIn(()=>({status:200,body:{items:[{id:userId,storeId:tenant,quantity:2,daysLeft:4}],totalCount:1,page:1,pageSize:50,totalPages:1}}));
  await assert.rejects(f.service.stock({locationId:location,page:0,search:'',status:''}),code('validation'));
  await assert.rejects(f.service.scope('../../auth/logout'),code('validation'));
  await assert.rejects(f.service.stock({locationId:location,page:1,search:'',status:''}),code('response_format'));
});
test('a delayed read cannot return inventory after logout', async () => {
  const wait=deferred<WireResponse>();const f=await signedIn(r=>r.path.endsWith('/logout')?{status:204,body:null}:wait.promise);
  const read=f.service.scope(location);await f.service.logout();wait.resolve({status:200,body:{locationId:location,configured:true,fenced:true,canAdjust:true}});
  await assert.rejects(read,code('session_changed'));
});
