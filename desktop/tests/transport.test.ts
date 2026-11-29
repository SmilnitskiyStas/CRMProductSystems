import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { makeTransport,requestTimeout } from '../electron/transport';

async function listen(server: Server) { server.listen(0,'127.0.0.1');await once(server,'listening');return `http://127.0.0.1:${(server.address() as {port:number}).port}`; }
const close=(server:Server)=>new Promise<void>(resolve=>{server.closeAllConnections();server.close(()=>resolve());});
test('real HTTP transport handles refresh cookie and UTF-8 search without leaking credentials to a redirect', async () => {
  let redirected=0;
  const destination=createServer((_req,res)=>{redirected++;res.end('unexpected');});const target=await listen(destination);
  const server=createServer((req,res)=>{
    if(req.url?.includes('redirect')){res.writeHead(302,{Location:target+'/capture'});res.end();return;}
    res.setHeader('Content-Type','application/json');res.setHeader('Set-Cookie',['unrelated=ignore','refreshToken=synthetic-cookie; HttpOnly; Path=/']);
    res.end(JSON.stringify({authorization:req.headers.authorization,cookie:req.headers.cookie,url:req.url}));
  });const base=await listen(server);
  try {
    const transport=makeTransport(true);
    const result=await transport(base,{method:'GET',path:'/api/stock?'+new URLSearchParams({search:'свіже молоко'}),accessToken:'synthetic-token'});
    assert.equal(result.status,200);assert.equal(result.cookie,'refreshToken=synthetic-cookie');assert.equal((result.body as any).authorization,'Bearer synthetic-token');
    await assert.rejects(transport(base,{method:'POST',path:'/api/redirect',body:{password:'synthetic-password'},accessToken:'synthetic-token',cookie:'refreshToken=synthetic-cookie'}));
    assert.equal(redirected,0);
    await assert.rejects(makeTransport(false)(base,{method:'GET',path:'/api/stock'}));
  } finally {await close(server);await close(destination);}
});
test('transport bounds response size and rejects non-API paths before networking', async () => {
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({value:'x'.repeat(4*1024*1024)}));});
  const base=await listen(server);
  try {
    const transport=makeTransport(true);
    await assert.rejects(transport(base,{method:'GET',path:'/api/large'}),e=>(e as {code:string}).code==='response_size');
    for(const path of ['//evil.invalid','/api/../secret','/not-api'])await assert.rejects(transport(base,{method:'GET',path}),e=>(e as {code:string}).code==='request_path');
  } finally {await close(server);}
});

test('only exact receipt detail and saved-item responses receive the larger byte budget',async()=>{let count=5*1024*1024;const server=createServer((_req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({value:'x'.repeat(count)}));});const base=await listen(server);try{const t=makeTransport(true),id='11111111-1111-4111-8111-111111111111';assert.equal((await t(base,{method:'GET',path:'/api/receipts/'+id})).status,200);assert.equal((await t(base,{method:'PUT',path:'/api/receipts/'+id+'/items',body:{}})).status,200);await assert.rejects(()=>t(base,{method:'GET',path:'/api/stock'}));count=8*1024*1024;await assert.rejects(()=>t(base,{method:'GET',path:'/api/receipts/'+id}),e=>(e as any).code==='response_size');}finally{await close(server);}});

test('only the atomic receiving endpoint has a bounded longer wait for full-graph validation',()=>{assert.equal(requestTimeout('/api/erp/receipts/11111111-1111-4111-8111-111111111111/receive'),125000);for(const p of ['/api/stock','/api/receipts/11111111-1111-4111-8111-111111111111','/api/erp/receipts/not-a-receipt/receive'])assert.equal(requestTimeout(p),15000);});
