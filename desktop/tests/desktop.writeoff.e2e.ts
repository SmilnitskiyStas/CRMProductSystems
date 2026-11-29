import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import {checkToolbarLayout,checkDialogClose} from './layout-assertions';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
const tenant='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',location='33333333-3333-4333-8333-333333333333',batch='44444444-4444-4444-8444-444444444444',item='55555555-5555-4555-8555-555555555555',id='66666666-6666-4666-8666-666666666666',line='77777777-7777-4777-8777-777777777777';
let app:ElectronApplication,page:Page,server:Server,profile:string,protocol:boolean,fp:string,writers:number;
test.beforeEach(async({},info)=>{
  protocol=true;fp='a'.repeat(64);writers=0;const user={id:actor,tenantId:tenant,tenantName:'Тестове підприємство',fullName:'Тестовий оператор',email:'operator@example.invalid',role:info.title.includes('storekeeper')?'storekeeper':'store_manager',twoFactorEnabled:true};
  const source={tenantId:tenant,id,locationId:location,status:'pending_approval',reason:'damaged',notes:'Пошкоджена упаковка при перевірці',pdfUrl:null,totalLossAmount:null,totalLossAmountPurchase:null,totalReimbursementAmount:null,createdBy:actor,createdAt:new Date().toISOString(),approvedBy:null,approvedAt:null,hasUnknownRetailAmounts:true,hasUnknownPurchaseAmounts:true,items:[{id:line,productId:item,productStockId:null,quantity:1.25,unitPrice:null,lossAmount:null,unitPricePurchase:null,lossAmountPurchase:null,isReturnedToSupplier:false,reimbursementType:null,reimbursementValue:null,reimbursementAmount:null}]};
  const dto={...source,storeId:location,storeName:'Склад',items:source.items.map(x=>({...x,productName:'Тестовий товар',batchNumber:null,expiryDate:null}))};
  server=createServer(async(req,res)=>{for await(const _ of req){}res.setHeader('Content-Type','application/json');const send=(v:unknown)=>res.end(JSON.stringify(v));
    if(req.url==='/api/auth/login'){res.setHeader('Set-Cookie','refreshToken=synthetic; HttpOnly; Path=/');send({accessToken:'synthetic',user});return;}if(req.url==='/api/auth/me'){send(user);return;}if(req.url==='/api/auth/2fa/step-up'){send({accessToken:'stepped',user});return;}if(req.url==='/api/auth/logout'){res.writeHead(204);res.end();return;}
    if(req.url==='/api/locations'){send([{id:location,name:'Склад',isActive:true,locationType:'warehouse'}]);return;}if(req.url?.startsWith('/api/erp/inventory/scopes/')){res.writeHead(403);send({});return;}
    if(req.url?.startsWith('/api/write-offs?')){send({items:[dto],page:1,pageSize:50,totalCount:1,totalPages:1});return;}if(req.url==='/api/write-offs/'+id){send(dto);return;}
    if(req.url==='/api/erp/write-offs/'+id+'/approve/preview'){send({writeOffId:id,locationId:location,phase:'approve',fingerprint:fp,configured:true,ready:true,canPost:true,supportsDesktopReview:protocol,source,batches:[{batchId:batch,itemId:item,name:'Тестовий товар',unit:'кг',barcode:null,batchNumber:'E-HOLD',expiryDate:'2027-12-01',zoneId:null,availableQuantity:5,quantity:1.25,unitCost:null,exactUnitCost:null,qualityStatus:'temp_violation',allocations:[{sourceItemId:line,quantity:1.25,retailLoss:null}]}]});return;}
    if(req.method==='POST'&&req.url?.startsWith('/api/erp/write-offs/')){writers++;send({writeOffId:id,phase:'approve',documentId:item,postingId:actor,eventId:tenant,replayed:false});return;}
    res.writeHead(404);send({});
  });server.listen(0,'127.0.0.1');await once(server,'listening');profile=await mkdtemp(resolve(tmpdir(),'agru-w5e-ui-'));const env:Record<string,string>=Object.fromEntries(Object.entries(process.env).filter((e):e is[string,string]=>typeof e[1]==='string'));env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP='1';env.AGRU_DESKTOP_TEST_DATA=profile;delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
  app=await _electron.launch({args:[resolve('.')],env});page=await app.firstWindow();await page.getByLabel('Адреса API-сервера').fill(`http://127.0.0.1:${(server.address() as {port:number}).port}`);await page.getByRole('button',{name:'Зберегти підключення'}).click();await page.getByLabel('Робочий email').fill(user.email);await page.getByLabel('Пароль',{exact:true}).fill('synthetic');await page.getByRole('button',{name:'Увійти в робочий простір'}).click();await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();
});
test.afterEach(async()=>{await app?.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));if(profile.startsWith(resolve(tmpdir(),'agru-w5e-ui-')))await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
test('unsupported write-off API and stale FEFO review cannot post; hold and unknown cost are visible',async()=>{
  protocol=false;await page.getByRole('button',{name:'Списання',exact:true}).click();await page.getByRole('button',{name:'Затвердити',exact:true}).click();await page.getByRole('button',{name:'Переглянути рішення',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Дані списання неповні');protocol=true;await page.getByRole('button',{name:'Переглянути рішення',exact:true}).click();await expect(page.getByRole('cell',{name:'Температурне блокування',exact:true})).toBeVisible();await expect(page.getByRole('cell',{name:'Невідома',exact:true})).toBeVisible();await page.screenshot({path:'test-results/w5e-quality-review.png',fullPage:true});fp='b'.repeat(64);await page.getByLabel('Код MFA для списання').fill('123456');await page.getByRole('checkbox',{name:'Перевірив причину',exact:false}).check();await page.getByRole('button',{name:'Підтвердити рішення',exact:true}).click();await expect(page.getByText('Заявка або розподіл FEFO змінилися.',{exact:false})).toBeVisible();expect(writers).toBe(0);
});
test('storekeeper has no write-off workspace and cannot invoke manager IPC operations',async()=>{
  await expect(page.getByRole('button',{name:'Списання',exact:true})).toHaveCount(0);const r=await page.evaluate(({id,location})=>window.erp.prepareWriteOff(id,'approve',location,''),{id,location});expect(r.ok).toBe(false);if(!r.ok)expect(r.error.code).toBe('forbidden');expect(writers).toBe(0);
});

test('consistent write-off filters and dialog close at desktop sizes',async()=>{
 await page.getByRole('button',{name:'Списання',exact:true}).click();
 await checkToolbarLayout(app,page,'writeoffs');
 await page.getByRole('button',{name:'Затвердити',exact:true}).click();
 await checkDialogClose(app,page,'writeoffs');
 expect(writers).toBe(0);
});
