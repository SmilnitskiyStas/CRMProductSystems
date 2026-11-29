import { _electron, expect, test } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
const base=process.env.AGRU_DESKTOP_REAL_API??'',password=process.env.AGRU_DESKTOP_SYNTHETIC_PASSWORD??'';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)||!password||process.env.AGRU_DESKTOP_SYNTHETIC_ONLY!=='1')throw new Error('Use the disposable desktop harness');
const location='77777777-7777-4777-8777-777777777777',batch='88888888-8888-4888-8888-888888888888';
function totp(secret:string){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits='';for(const c of secret.toUpperCase().replace(/=+$/,''))bits+=alphabet.indexOf(c).toString(2).padStart(5,'0');const bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30_000)));const hash=createHmac('sha1',Buffer.from(bytes)).update(counter).digest();return((hash.readUInt32BE(hash.at(-1)!&15)&0x7fffffff)%1_000_000).toString().padStart(6,'0');}
test('real fenced adjustment commits once across lost reply, encrypted restart, MFA retry and stale-count rejection',async()=>{
  let token='',cookie='';
  async function request(path:string,body?:unknown){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error'});const next=r.headers.getSetCookie().find(v=>v.startsWith('refreshToken='));if(next)cookie=next.split(';',1)[0];expect(r.ok,`API ${path} status ${r.status}`).toBe(true);return r.status===204?null:r.json();}
  const first=await request('/api/auth/login',{email:'manager@demo.local',password});token=first.accessToken;
  const setup=await request('/api/auth/2fa/setup',{});const enabled=await request('/api/auth/2fa/enable',{code:totp(setup.secret)});token=enabled.accessToken;
  let dropped=false;const postingBodies:string[]=[];
  const proxy=createServer(async(req,res)=>{try{
    const chunks:Buffer[]=[];for await(const c of req)chunks.push(c);const body=Buffer.concat(chunks);
    const target=await fetch(base+req.url,{method:req.method,headers:{Accept:'application/json','Content-Type':'application/json',...(req.headers.authorization?{Authorization:req.headers.authorization}:{}),...(req.headers.cookie?{Cookie:req.headers.cookie}:{})},body:body.length?body:undefined,redirect:'error'});
    const response=Buffer.from(await target.arrayBuffer());
    if(req.url==='/api/erp/inventory/adjustments'){postingBodies.push(body.toString());if(target.ok&&!dropped){dropped=true;req.socket.destroy();return;}}
    res.writeHead(target.status,{'Content-Type':'application/json','Set-Cookie':target.headers.getSetCookie()});res.end(response);
  }catch{req.socket.destroy();}});proxy.listen(0,'127.0.0.1');await once(proxy,'listening');const origin=`http://127.0.0.1:${(proxy.address() as {port:number}).port}`;
  const profile=await mkdtemp(resolve(tmpdir(),'agru-w5b-real-'));const env:Record<string,string>=Object.fromEntries(Object.entries(process.env).filter((e):e is[string,string]=>typeof e[1]==='string'));env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP='1';env.AGRU_DESKTOP_TEST_DATA=profile;delete env.ELECTRON_RUN_AS_NODE;
  let app=await _electron.launch({args:[resolve('.')],env});
  async function enter(code:string){const page=await app.firstWindow();if(await page.getByLabel('Адреса API-сервера').isVisible()){await page.getByLabel('Адреса API-сервера').fill(origin);await page.getByRole('button',{name:'Зберегти підключення'}).click();}await page.getByLabel('Робочий email').fill('manager@demo.local');await page.getByLabel('Пароль',{exact:true}).fill(password);await page.getByRole('button',{name:'Увійти в робочий простір'}).click();await page.getByLabel('Код підтвердження',{exact:true}).fill(code);await page.getByRole('button',{name:'Підтвердити вхід'}).click();await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();return page;}
  try{
    let page=await enter(enabled.recoveryCodes[0]);await page.getByLabel('Робоча локація').selectOption(location);await expect(page.getByRole('heading',{name:'Контур готовий'})).toBeVisible();
    await page.getByRole('button',{name:'Переглянути залишки'}).click();await page.getByRole('button',{name:'Коригувати',exact:true}).click();await page.getByLabel('Фактична кількість').fill('2,25');await page.getByLabel('Причина коригування').fill('Фактичний перерахунок синтетичної ERP партії');await page.getByRole('button',{name:'Перевірити й підготувати'}).click();
    await page.getByLabel('Код MFA для підтвердження').fill(enabled.recoveryCodes[1]);await page.getByLabel('Підтверджую причину').check();await page.getByRole('button',{name:'Провести коригування',exact:true}).click();await expect(page.getByRole('heading',{name:'Перевірка результату'})).toBeVisible();expect(dropped).toBe(true);
    const encrypted=await readFile(resolve(profile,'adjustments.v1.bin'));expect(encrypted.includes(Buffer.from('Фактичний перерахунок'))).toBe(false);
    await app.close();app=await _electron.launch({args:[resolve('.')],env});page=await enter(enabled.recoveryCodes[2]);await page.getByRole('button',{name:'Операції',exact:true}).click();await page.getByRole('button',{name:'Відкрити',exact:true}).click();
    await page.getByLabel('Код MFA для підтвердження').fill(enabled.recoveryCodes[3]);await page.getByLabel('Підтверджую причину').check();await page.getByRole('button',{name:'Перевірити тим самим запитом'}).click();await expect(page.getByText('Сервер підтвердив проведення',{exact:true})).toBeVisible();await expect(page.getByText('Відновлено результат попереднього запиту.',{exact:false})).toBeVisible();
    expect(postingBodies.length).toBe(2);expect(postingBodies[0]).toBe(postingBodies[1]);
    await page.screenshot({path:'test-results/w5b-real-receipt.png',fullPage:true});
    const stale=await fetch(base+'/api/erp/inventory/adjustments',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({requestId:randomUUID(),locationId:location,batchId:batch,expectedQuantity:'0.00',quantity:'3.00',reason:'Synthetic stale precondition acceptance'})});expect(stale.status).toBe(409);
    const rows=await request('/api/stock?'+new URLSearchParams({storeIds:location,page:'1',pageSize:'50'}));expect(rows.items[0].quantity).toBe(2.25);expect(rows.items[0].status).toBe('temp_violation');
  }finally{await app.close();await request('/api/auth/logout',{});proxy.closeAllConnections();await new Promise<void>(r=>proxy.close(()=>r()));if(profile.startsWith(resolve(tmpdir(),'agru-w5b-real-')))await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
