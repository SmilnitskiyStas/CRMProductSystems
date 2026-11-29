import {checkToolbarLayout,checkDialogClose} from './layout-assertions';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
const tenant='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',from='33333333-3333-4333-8333-333333333333',to='44444444-4444-4444-8444-444444444444',batch='55555555-5555-4555-8555-555555555555',item='66666666-6666-4666-8666-666666666666',id='77777777-7777-4777-8777-777777777777';
let app:ElectronApplication,page:Page,server:Server,profile:string,protocol:boolean,fp:string,posts:number;
test.beforeEach(async()=>{
  protocol=true;fp='a'.repeat(64);posts=0;const user={id:actor,tenantId:tenant,tenantName:'Тестове підприємство',fullName:'Тестовий комірник',email:'keeper@example.invalid',role:'storekeeper',twoFactorEnabled:true};
  const source={id,fromStoreId:from,fromStoreName:'Центральний склад',toStoreId:to,toStoreName:'Магазин',status:'in_transit',transferType:'store_to_store',notes:'Перевірка якості',createdAt:new Date().toISOString(),items:[{id:item,productStockId:batch,productId:item,productName:'Тестовий товар',quantity:1.25,expiryDate:'2027-12-01',batchNumber:'HOLD'}]};
  server=createServer(async(req,res)=>{for await(const _ of req){}res.setHeader('Content-Type','application/json');const send=(x:unknown)=>res.end(JSON.stringify(x));
    if(req.url==='/api/auth/login'){res.setHeader('Set-Cookie','refreshToken=synthetic; HttpOnly; Path=/');send({accessToken:'synthetic',user});return;}
    if(req.url==='/api/auth/me'){send(user);return;}if(req.url==='/api/auth/2fa/step-up'){send({accessToken:'stepped',user});return;}if(req.url==='/api/auth/logout'){res.writeHead(204);res.end();return;}
    if(req.url==='/api/locations'){send([{id:from,name:'Центральний склад',isActive:true,locationType:'warehouse'},{id:to,name:'Магазин',isActive:true,locationType:'store'}]);return;}
    if(req.url?.startsWith('/api/erp/inventory/scopes/')){res.writeHead(403);send({});return;}
    if(req.url?.startsWith('/api/transfers?')){send({items:[source],page:1,pageSize:50,totalCount:1,totalPages:1});return;}
    if(req.url==='/api/transfers/'+id){send(source);return;}
    if(req.url==='/api/erp/transfers/'+id+'/receive/preview'){send({transferId:id,phase:'receive',fingerprint:fp,configured:true,ready:true,canPost:true,...(protocol?{supportsDesktopReview:true}:{}),lines:[{batchId:batch,itemId:item,itemName:'Тестовий товар',unit:'кг',quantity:1.25,availableQuantity:null,batchNumber:'HOLD',expiryDate:'2027-12-01',qualityStatus:'temp_violation',unitCost:null,exactUnitCost:null}]});return;}
    if(req.url==='/api/erp/transfers/'+id+'/receive'&&req.method==='POST'){posts++;send({transferId:id,phase:'receive',documentId:actor,postingId:item,eventId:tenant,replayed:false});return;}
    res.writeHead(404);send({});
  });server.listen(0,'127.0.0.1');await once(server,'listening');profile=await mkdtemp(resolve(tmpdir(),'agru-w5d-ui-'));const env:Record<string,string>=Object.fromEntries(Object.entries(process.env).filter((e):e is[string,string]=>typeof e[1]==='string'));env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP='1';env.AGRU_DESKTOP_TEST_DATA=profile;delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
  app=await _electron.launch({args:[resolve('.')],env});page=await app.firstWindow();await page.getByLabel('Адреса API-сервера').fill(`http://127.0.0.1:${(server.address() as {port:number}).port}`);await page.getByRole('button',{name:'Зберегти підключення'}).click();await page.getByLabel('Робочий email').fill(user.email);await page.getByLabel('Пароль',{exact:true}).fill('synthetic');await page.getByRole('button',{name:'Увійти в робочий простір'}).click();await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();await page.getByRole('button',{name:'Переміщення',exact:true}).click();await page.getByLabel('Робоча локація').selectOption(to);
});
test.afterEach(async()=>{await app?.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));if(profile.startsWith(resolve(tmpdir(),'agru-w5d-ui-')))await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
test('keeper receiving reviews retained quality hold and unknown cost before MFA posting',async()=>{
  await expect(page.getByRole('button',{name:'Скасувати переміщення',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Отримати',exact:true}).click();await page.getByRole('button',{name:'Переглянути отримання',exact:true}).click();await expect(page.getByRole('cell',{name:'Температурне блокування',exact:true})).toBeVisible();await expect(page.getByRole('cell',{name:'Невідома',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Підтвердити переміщення',exact:true})).toBeDisabled();await page.screenshot({path:'test-results/w5d-quality-review.png',fullPage:true});
  await page.getByLabel('Код MFA',{exact:true}).fill('123456');await page.getByRole('checkbox',{name:'Перевірив партії',exact:false}).check();await page.getByRole('button',{name:'Підтвердити переміщення',exact:true}).click();await expect(page.getByRole('heading',{name:'Переміщення підтверджено сервером',exact:true})).toBeVisible();expect(posts).toBe(1);
});
test('unsupported review and stale fingerprints cannot reach the posting endpoint',async()=>{
  protocol=false;await page.getByRole('button',{name:'Отримати',exact:true}).click();await page.getByRole('button',{name:'Переглянути отримання',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Дані переміщення неповні');expect(posts).toBe(0);protocol=true;await page.getByRole('button',{name:'Переглянути отримання',exact:true}).click();await expect(page.getByText('Очікує підтвердження',{exact:false})).toBeVisible();fp='b'.repeat(64);await page.getByLabel('Код MFA',{exact:true}).fill('123456');await page.getByRole('checkbox',{name:'Перевірив партії',exact:false}).check();await page.getByRole('button',{name:'Підтвердити переміщення',exact:true}).click();await expect(page.getByText('Дані змінилися після перегляду.',{exact:false})).toBeVisible();expect(posts).toBe(0);
});

test('consistent transfer filters and dialog close at desktop sizes',async()=>{
 await checkToolbarLayout(app,page,'transfers');
 await page.getByRole('button',{name:'Отримати',exact:true}).click();
 await checkDialogClose(app,page,'transfers');
 expect(posts).toBe(0);
});
