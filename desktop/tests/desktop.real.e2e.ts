import { _electron, expect, test } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';

// Only the disposable harness may run this suite. Never point it at a deployed server.
const base=process.env.AGRU_DESKTOP_REAL_API ?? '';
const password=process.env.AGRU_DESKTOP_SYNTHETIC_PASSWORD ?? '';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)||!password||process.env.AGRU_DESKTOP_SYNTHETIC_ONLY!=='1')throw new Error('Use scripts/test-desktop-erp.ps1 to provision a disposable API.');
function totp(secret:string){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits='';for(const c of secret.toUpperCase().replace(/=+$/,''))bits+=alphabet.indexOf(c).toString(2).padStart(5,'0');
  const bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30_000)));
  const hash=createHmac('sha1',Buffer.from(bytes)).update(counter).digest();const offset=hash.at(-1)!&15;
  return ((hash.readUInt32BE(offset)&0x7fffffff)%1_000_000).toString().padStart(6,'0');
}
test('real restricted .NET API: MFA, authorized locations, stock contract, foreign scope denial, and revocation',async()=>{
  let token='';let cookie='';
  async function request(path:string,body?:unknown){
    const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error'});
    const next=response.headers.getSetCookie().find(value=>value.startsWith('refreshToken='));if(next)cookie=next.split(';',1)[0];
    const data=response.status===204?null:await response.json();expect(response.ok,`API ${path} status ${response.status}`).toBe(true);return data;
  }
  const login=await request('/api/auth/login',{email:'manager@demo.local',password});token=login.accessToken;expect(token).toBeTruthy();
  const setup=await request('/api/auth/2fa/setup',{});
  const enabled=await request('/api/auth/2fa/enable',{code:totp(setup.secret)});token=enabled.accessToken;expect(enabled.recoveryCodes.length).toBeGreaterThan(0);
  await request('/api/auth/logout',{});token='';cookie='';
  const profile=await mkdtemp(resolve(tmpdir(),'agru-w5a-real-'));
  const env:Record<string,string>=Object.fromEntries(Object.entries(process.env).filter((e):e is [string,string]=>typeof e[1]==='string'));
  env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP='1';env.AGRU_DESKTOP_TEST_DATA=profile;delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({args:[resolve('.')],env});
  try{
    const page=await app.firstWindow();await page.getByLabel('Адреса API-сервера').fill(base);await page.getByRole('button',{name:'Зберегти підключення'}).click();
    await page.getByLabel('Робочий email').fill('manager@demo.local');await page.getByLabel('Пароль',{exact:true}).fill(password);await page.getByRole('button',{name:'Увійти в робочий простір'}).click();
    await expect(page.getByRole('heading',{name:'Підтвердіть вхід'})).toBeVisible();await page.getByLabel('Код підтвердження').fill(enabled.recoveryCodes[0]);await page.getByRole('button',{name:'Підтвердити вхід'}).click();
    await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();await expect(page.getByRole('heading',{name:'Проведення вимкнені'})).toBeVisible();
    const locations=await page.evaluate(()=>window.erp.locations());expect(locations.ok).toBe(true);
    if(!locations.ok)throw new Error(locations.error.message);expect(locations.data.length).toBeGreaterThan(0);expect(locations.data.some(row=>row.name==='Foreign W5 tenant')).toBe(false);
    await page.getByRole('button',{name:'Переглянути залишки'}).click();await expect(page.locator('tbody tr').first()).toBeVisible();
    const data=await page.evaluate(async()=>{const rows=await window.erp.locations();if(!rows.ok)throw new Error();return window.erp.stock({locationId:rows.data[0].id,page:1,search:'',status:''});});
    expect(data.ok).toBe(true);if(!data.ok)throw new Error(data.error.message);expect(data.data.totalCount).toBeGreaterThan(0);expect(data.data.items.every(row=>row.storeId===locations.data[0].id)).toBe(true);
    const forbidden=await page.evaluate(()=>window.erp.scope('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));expect(forbidden.ok).toBe(false);if(!forbidden.ok)expect(forbidden.error.status).toBe(403);
    await page.screenshot({path:'test-results/w5a-real-api.png',fullPage:true});
    await page.getByRole('button',{name:'Вийти',exact:true}).click();await expect(page.getByRole('heading',{name:'Раді бачити вас'})).toBeVisible();
    const after=await page.evaluate(()=>window.erp.locations());expect(after.ok).toBe(false);
  }finally{await app.close();if(profile.startsWith(resolve(tmpdir(),'agru-w5a-real-')))await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
