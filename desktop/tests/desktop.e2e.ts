import {checkToolbarLayout,checkDialogClose} from './layout-assertions';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';

const location='22222222-2222-4222-8222-222222222222';
const second='44444444-4444-4444-8444-444444444444';
const user={id:'33333333-3333-4333-8333-333333333333',tenantId:'11111111-1111-4111-8111-111111111111',fullName:'Олена Ткаченко',email:'synthetic@example.invalid',role:'store_manager',tenantName:'Тестове підприємство',twoFactorEnabled:true};
let app:ElectronApplication;let page:Page;let server:Server;let base:string;let profile:string;
let mode:'normal'|'mfa'|'enroll'='normal';let stockStatus=200;let revoked=0;let scopeStatus=200;let stockPages=1;let locationName='Центральний склад';
let adjustmentReady=false;let currentQuantity=24.5;let loseReply=false;let posted=new Map<string,{body:any;receipt:any}>();
const calls:{method:string;url:string;authorization?:string;cookie?:string}[]=[];
async function launch(){
  const env:Record<string,string>=Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>typeof entry[1]==='string'));
  env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP='1';env.AGRU_DESKTOP_TEST_DATA=profile;delete env.ELECTRON_RUN_AS_NODE;
  app=await _electron.launch({args:[resolve('.')],env,timeout:20_000});page=await app.firstWindow();await page.waitForLoadState('domcontentloaded');
}
test.beforeEach(async()=>{
  mode='normal';stockStatus=200;revoked=0;scopeStatus=200;stockPages=1;locationName='Центральний склад';calls.length=0;
  adjustmentReady=false;currentQuantity=24.5;loseReply=false;posted=new Map();
  profile=await mkdtemp(resolve(tmpdir(),'agru-w5a-'));
  server=createServer(async(req,res)=>{
    calls.push({method:req.method!,url:req.url!,authorization:req.headers.authorization,cookie:req.headers.cookie});
    const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(chunk);const input=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{};
    res.setHeader('Content-Type','application/json');
    const success=()=>{res.setHeader('Set-Cookie','refreshToken=synthetic-refresh-secret; HttpOnly; Path=/');res.end(JSON.stringify({accessToken:'synthetic-access-secret',user,...(mode==='enroll'?{recoveryCodes:['SYNTHETIC-ONE','SYNTHETIC-TWO']}:{})}));};
    if(req.url==='/api/auth/login'){
      if(input.password!=='synthetic-password'){res.writeHead(401);res.end('{}');}
      else if(mode==='mfa')res.end(JSON.stringify({requiresTwoFactor:true,challengeToken:'synthetic-challenge-secret'}));
      else if(mode==='enroll')res.end(JSON.stringify({requiresMfaEnrollment:true,enrollmentToken:'synthetic-enrollment-secret'}));
      else success();return;
    }
    if(req.url==='/api/auth/2fa/verify'||req.url==='/api/auth/mfa-enrollment/enable'){success();return;}
    if(req.url==='/api/auth/mfa-enrollment/setup'){res.end(JSON.stringify({secret:'SYNTHETICTOTP',otpauthUri:'otpauth://totp/synthetic'}));return;}
    if(req.url==='/api/auth/logout'){revoked++;res.writeHead(204);res.end();return;}
    if(req.url==='/api/auth/2fa/step-up'){res.end(JSON.stringify({accessToken:'synthetic-stepped-secret',user}));return;}
    if(req.url==='/api/auth/me'){res.end(JSON.stringify(user));return;}
    if(req.url==='/api/locations'){res.end(JSON.stringify([{id:location,name:locationName,address:'Київ, вул. Складська, 12',isActive:true,locationType:'warehouse'},{id:second,name:'Магазин №2',address:'Львів',isActive:true,locationType:'shop'}]));return;}
    if(req.url?.startsWith('/api/erp/inventory/scopes/')){res.writeHead(scopeStatus);res.end(JSON.stringify(scopeStatus===200?{locationId:req.url.split('/').at(-1),configured:adjustmentReady,fenced:adjustmentReady,canAdjust:adjustmentReady}:{}));return;}
    if(req.url==='/api/stock/55555555-5555-4555-8555-555555555555'){res.end(JSON.stringify({id:'55555555-5555-4555-8555-555555555555',storeId:location,quantity:currentQuantity,productName:'Молоко пастеризоване 2,5%',batchNumber:'B-2026-1042'}));return;}
    if(req.url==='/api/erp/inventory/adjustments'){
      const prior=posted.get(input.requestId);
      if(prior){expect(input).toEqual(prior.body);res.end(JSON.stringify({...prior.receipt,replayed:true}));return;}
      const receipt={tenantId:user.tenantId,requestId:input.requestId,batchId:input.batchId,documentId:user.id,postingId:location,entryId:input.batchId,eventId:second,quantityBefore:input.expectedQuantity,quantityAfter:input.quantity,postedAt:new Date().toISOString(),replayed:false};
      currentQuantity=Number(input.quantity);posted.set(input.requestId,{body:input,receipt});
      if(loseReply){loseReply=false;req.socket.destroy();return;}res.end(JSON.stringify(receipt));return;
    }
    if(req.url?.startsWith('/api/stock?')){
      if(stockStatus===0){req.socket.destroy();return;}
      res.writeHead(stockStatus);const q=new URL(base+req.url).searchParams;const store=q.get('storeIds');
      res.end(JSON.stringify(stockStatus===200?{items:[{id:store===location?'55555555-5555-4555-8555-555555555555':'66666666-6666-4666-8666-666666666666',storeId:store,productName:store===location?'Молоко пастеризоване 2,5%':'Борошно пшеничне',productBarcode:'4820000000001',batchNumber:'B-2026-1042',zoneName:'Холодильна зона',quantity:store===location?currentQuantity:80,expiryDate:'2026-11-15',daysLeft:19,status:store===location?'temp_violation':'safe'}],totalCount:stockPages===1?1:51,page:Number(q.get('page')),pageSize:50,totalPages:stockPages}:{}));return;
    }
    res.writeHead(404);res.end('{}');
  });server.listen(0,'127.0.0.1');await once(server,'listening');base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
  await launch();
  await page.getByLabel('Адреса API-сервера').fill(base);await page.getByRole('button',{name:'Зберегти підключення'}).click();
});
test.afterEach(async()=>{await app?.close();server?.closeAllConnections();await new Promise<void>(done=>server?.close(()=>done()));if(profile.startsWith(resolve(tmpdir(),'agru-w5a-')))await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
async function login(){await page.getByLabel('Робочий email').fill(user.email);await page.getByLabel('Пароль',{exact:true}).fill('synthetic-password');await page.getByRole('button',{name:'Увійти в робочий простір'}).click();}

test('compact workspace keeps every navigation item reachable without hiding the footer',async()=>{
  await login();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1024,720));
  const nav=page.getByRole('navigation',{name:'Головне меню'});
  const footer=page.locator('.sidebar-bottom');
  expect(await footer.evaluate(el=>el.getBoundingClientRect().bottom<=window.innerHeight)).toBe(true);
  expect(await nav.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
  for(const [name,heading] of [['Підключення','Підключення'],['Операції','Операції обліку'],['Огляд','Огляд робочого простору'],['Залишки','Залишки та партії']] as const){
    const button=nav.getByRole('button',{name,exact:true});
    await button.scrollIntoViewIfNeeded();
    expect(await button.evaluate(el=>{const r=el.getBoundingClientRect(),n=el.closest('nav')!.getBoundingClientRect();return r.top>=n.top-1&&r.bottom<=n.bottom+1&&r.bottom<=window.innerHeight;})).toBe(true);
    await button.click();
    await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
  }
  await nav.getByRole('button',{name:'Огляд',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path:process.env.AGRU_WORKSPACE_SCREENSHOT??'test-results/workspace-compact.png',fullPage:true});
  expect(calls.filter(c=>c.method==='POST'&&!c.url.startsWith('/api/auth/'))).toHaveLength(0);
});

test('refresh locations preserves the chosen store and its stock',async()=>{
  await login();
  await page.getByLabel('Робоча локація').selectOption(second);
  await page.getByRole('button',{name:'Залишки',exact:true}).click();
  await expect(page.getByText('Борошно пшеничне',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Оновити локації',exact:true}).click();
  await expect(page.getByLabel('Робоча локація')).toBeEnabled();
  await expect(page.getByLabel('Робоча локація')).toHaveValue(second);
  await expect(page.getByText('Борошно пшеничне',{exact:true})).toBeVisible();
  await expect(page.getByText('Молоко пастеризоване 2,5%',{exact:true})).toHaveCount(0);
});

test('bundled renderer login, authorized stock, location switch, permissions, offline failure and logout',async()=>{
  await login();await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Проведення вимкнені'})).toBeVisible();
  await page.getByRole('button',{name:'Переглянути залишки'}).click();await expect(page.getByText('Молоко пастеризоване 2,5%')).toBeVisible();
  await expect(page.locator('.batch-status').filter({hasText:'Температурне блокування'})).toBeVisible();
  await page.screenshot({path:'test-results/w5a-stock.png',fullPage:true});
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1024,720));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path:'test-results/w5a-stock-1024.png',fullPage:true});
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1440,960));
  await page.getByLabel('Робоча локація').selectOption(second);await expect(page.getByText('Борошно пшеничне')).toBeVisible();await expect(page.getByText('Молоко пастеризоване 2,5%')).toHaveCount(0);
  stockStatus=403;await page.getByRole('button',{name:'Оновити залишки'}).click();await expect(page.getByRole('alert')).toContainText('Недостатньо прав');await expect(page.getByText('Борошно пшеничне')).toHaveCount(0);
  stockStatus=0;await page.getByRole('button',{name:'Оновити залишки'}).click();await expect(page.getByRole('alert')).toContainText('Немає зв’язку');await expect(page.getByText('Борошно пшеничне')).toHaveCount(0);
  stockStatus=500;await page.getByRole('button',{name:'Оновити залишки'}).click();await expect(page.getByRole('alert')).toContainText('API-сервер відхилив');
  stockStatus=200;await page.getByRole('button',{name:'Оновити залишки'}).click();await expect(page.getByText('Борошно пшеничне')).toBeVisible();
  const state=await page.evaluate(()=>window.erp.state());expect(JSON.stringify(state)).not.toContain('secret');
  expect(await page.evaluate(()=>({node:typeof (window as any).require,process:typeof (window as any).process,storage:JSON.stringify(localStorage)}))).toEqual({node:'undefined',process:'undefined',storage:'{}'});
  expect(await page.evaluate(async()=>{try{await fetch('https://example.invalid');return false;}catch{return true;}})).toBe(true);
  const preferences=JSON.parse(await readFile(resolve(profile,'connection.json'),'utf8'));expect(preferences).toEqual({serverUrl:base});
  await page.getByRole('button',{name:'Вийти',exact:true}).click();await expect(page.getByRole('heading',{name:'Раді бачити вас'})).toBeVisible();expect(revoked).toBe(1);
  expect(calls.filter(c=>c.method==='POST'&&!c.url.startsWith('/api/auth/'))).toHaveLength(0);
  expect(calls.filter(c=>c.url.startsWith('/api/stock')).every(c=>c.authorization==='Bearer synthetic-access-secret'&&!c.cookie)).toBe(true);
});
test('MFA verification and restart require fresh authentication',async()=>{
  mode='mfa';await login();await expect(page.getByRole('heading',{name:'Підтвердіть вхід'})).toBeVisible();
  const state=await page.evaluate(()=>window.erp.state());expect(JSON.stringify(state)).not.toContain('challenge-secret');
  await page.getByLabel('Код підтвердження').fill('123456');await page.getByRole('button',{name:'Підтвердити вхід'}).click();await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();
  await app.close();await launch();await expect(page.getByRole('heading',{name:'Раді бачити вас'})).toBeVisible();
  await page.screenshot({path:'test-results/w5a-login.png',fullPage:true});
});
test('mandatory enrollment shows recovery codes before the workspace',async()=>{
  mode='enroll';await login();await expect(page.getByText('SYNTHETICTOTP',{exact:true})).toBeVisible();
  await page.getByLabel('Код підтвердження').fill('123456');await page.getByRole('button',{name:'Підтвердити вхід'}).click();
  await expect(page.getByRole('heading',{name:'Збережіть коди відновлення'})).toBeVisible();await expect(page.getByText('SYNTHETIC-ONE',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Я зберіг коди. Продовжити'}).click();await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();
});

test('adjustment review, encrypted pending restart and idempotent receipt recovery',async()=>{
  adjustmentReady=true;loseReply=true;await login();
  await page.getByRole('button',{name:'Переглянути залишки'}).click();await page.getByRole('button',{name:'Коригувати',exact:true}).click();
  await page.getByLabel('Фактична кількість').fill('23,50');await page.getByLabel('Причина коригування').fill('Контрольний перерахунок після зміни');
  await page.getByRole('button',{name:'Перевірити й підготувати'}).click();await expect(page.getByText('-1,00',{exact:true})).toBeVisible();
  await page.screenshot({path:'test-results/w5b-review.png',fullPage:true});
  await page.getByLabel('Код MFA для підтвердження').fill('123456');await page.getByLabel('Підтверджую причину').check();await page.getByRole('button',{name:'Провести коригування',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Перевірка результату'})).toBeVisible();expect(posted.size).toBe(1);
  const encrypted=await readFile(resolve(profile,'adjustments.v1.bin'));expect(encrypted.includes(Buffer.from('Контрольний перерахунок'))).toBe(false);expect(encrypted.includes(Buffer.from('synthetic-stepped-secret'))).toBe(false);
  await app.close();await launch();await login();await page.getByRole('button',{name:'Операції',exact:true}).click();await expect(page.getByText('Результат не підтверджено',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Відкрити',exact:true}).click();await page.getByLabel('Код MFA для підтвердження').fill('654321');await page.getByLabel('Підтверджую причину').check();
  await page.getByRole('button',{name:'Перевірити тим самим запитом'}).click();await expect(page.getByText('Сервер підтвердив проведення',{exact:true})).toBeVisible();
  await expect(page.getByText('Відновлено результат попереднього запиту.',{exact:false})).toBeVisible();expect(posted.size).toBe(1);expect(currentQuantity).toBe(23.5);
  await page.screenshot({path:'test-results/w5b-receipt.png',fullPage:true});
});

test('consistent stock filters and adjustment dialog close at desktop sizes',async()=>{
 adjustmentReady=true;await login();await page.getByRole('button',{name:'Залишки',exact:true}).click();
 await checkToolbarLayout(app,page,'stock');
 await page.getByRole('button',{name:'Коригувати',exact:true}).click();
 await checkDialogClose(app,page,'adjustment','Закрити коригування');
 expect(posted.size).toBe(0);
});

test('operations panels have equal inner spacing and a gap between every section',async()=>{
 await login();await page.getByRole('button',{name:'Операції',exact:true}).click();
 const panels=page.locator('main > section, main > .operations-grid > section');
 await expect(panels).toHaveCount(8);
 for(const width of [1440,1024]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,width===1024?720:960),width);
  expect(await panels.evaluateAll(sections=>sections.flatMap((section,index)=>{
   const issues:string[]=[],r=section.getBoundingClientRect(),h=section.querySelector('h2')!.getBoundingClientRect();
   const message=section.querySelector('p'),range=document.createRange();if(message)range.selectNodeContents(message);const p=message?range.getBoundingClientRect():null;
   if(h.left-r.left<20||h.top-r.top<16)issues.push('Heading touches card border');
   if(p&&(p.left-r.left<20||r.bottom-p.bottom<16))issues.push('Empty message touches card border');
   if(index&&r.top-sections[index-1].getBoundingClientRect().bottom<16)issues.push('Panels touch each other');
   return issues;
  }))).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path:`../.build-check-release/desktop-tables-operations/screens/operations-${width}.png`,fullPage:true});
 }
 expect(calls.filter(c=>c.method==='POST'&&!c.url.startsWith('/api/auth/'))).toHaveLength(0);
});

test('shared table pagination preserves the chosen store and applied search',async()=>{
 stockPages=2;await login();await page.getByLabel('Робоча локація').selectOption(second);
 await page.getByRole('button',{name:'Залишки',exact:true}).click();
 await page.getByLabel('Пошук товару').fill('Борошно');await page.getByRole('button',{name:'Застосувати',exact:true}).click();
 await expect(page.locator('.data-pagination [aria-live]')).toHaveText('1 / 2');
 await page.getByRole('button',{name:'Наступна',exact:true}).click();
 await expect(page.locator('.data-pagination [aria-live]')).toHaveText('2 / 2');
 const request=new URL('http://fixture.invalid'+calls.filter(c=>c.url.startsWith('/api/stock?')).at(-1)!.url);
 expect(request.searchParams.get('page')).toBe('2');expect(request.searchParams.get('storeIds')).toBe(second);expect(request.searchParams.get('search')).toBe('Борошно');
 await page.getByRole('button',{name:'Попередня',exact:true}).click();
 await expect(page.locator('.data-pagination [aria-live]')).toHaveText('1 / 2');
 await expect(page.getByText('Борошно пшеничне',{exact:true})).toBeVisible();
});

test('header location stays available across every workspace page and fits long names',async()=>{
 locationName='Магазин12 (вул. Антоновича, буд. 115-Д) — довга назва робочої локації';
 await login();
 const header=page.locator('.topbar'),select=header.getByLabel('Робоча локація');
 await expect(select).toHaveValue(location);await expect(select).toHaveAttribute('title',new RegExp('Магазин12'));
 for(const width of [1440,1024]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,width===1024?720:960),width);
  expect(await header.evaluate(el=>{
   const children=[...el.children].map(x=>x.getBoundingClientRect()),box=el.getBoundingClientRect();
   return children.every(r=>r.left>=box.left&&r.right<=box.right&&r.top>=box.top&&r.bottom<=box.bottom)&&children.slice(1).every((r,i)=>r.left>=children[i].right+8)&&document.documentElement.scrollWidth<=document.documentElement.clientWidth;
  })).toBe(true);
  await page.screenshot({path:`../.build-check-release/desktop-header-location/screens/header-${width}.png`,fullPage:true});
 }
 await select.selectOption(second);
 for(const name of ['Залишки','Приймання','Переміщення','Списання','Виробництво','Заявки та планування','Товари та рецептури','Ціноутворення','Макети цінників','Операції','Підключення','Огляд']){
  await page.getByRole('navigation',{name:'Головне меню'}).getByRole('button',{name,exact:true}).click();
  await expect(select).toHaveValue(second);
  await expect(page.getByLabel('Робоча локація')).toHaveCount(1);
  await expect(page.locator('main .location-bar')).toHaveCount(0);
 }
 await header.getByRole('button',{name:'Оновити локації',exact:true}).click();
 await expect(select).toBeEnabled();await expect(select).toHaveValue(second);
 expect(calls.filter(c=>c.method==='POST'&&!c.url.startsWith('/api/auth/'))).toHaveLength(0);
});
