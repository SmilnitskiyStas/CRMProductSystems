import {checkToolbarLayout,checkDialogClose} from './layout-assertions';
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { createHash,randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
const tenant='11111111-1111-4111-8111-111111111111',actor='33333333-3333-4333-8333-333333333333',location='22222222-2222-4222-8222-222222222222',receipt='66666666-6666-4666-8666-666666666666';
const user={id:actor,tenantId:tenant,tenantName:'Тестове підприємство',fullName:'Комірник',email:'receiving@example.invalid',role:'storekeeper',twoFactorEnabled:true};
let app:ElectronApplication,page:Page,server:Server,origin:string,profile:string,source:any,protocol:boolean,loseSave:boolean,losePost:boolean,committed:string,posts:number;
let maxLines:number|undefined,legacyListReads:number;let categoryState:any=null,categoryReceipts=new Map<string,string>();let loseCategory=false;
let categoryReadGate:Promise<void>|null=null,releaseCategoryRead:(()=>void)|null=null,receiptReadStatus=200;
let writes:{method:string;path:string;body:string}[];
const fp=()=>createHash('sha256').update(JSON.stringify({status:source.status,notes:source.notes,items:source.items})).digest('hex');
const categoryHash=(g:any)=>createHash('sha256').update(JSON.stringify(source.items.filter((x:any)=>g.lineIds.includes(x.id)))).digest('hex');
const workDto=()=>({receiptId:receipt,locationId:location,active:!!categoryState,open:source.status==='ordered',groups:categoryState?.map((g:any)=>({...g,fingerprint:categoryHash(g),ready:g.completedHash===categoryHash(g)}))??[]});
const dto=()=>({...source,...(categoryState?{receivingWork:workDto()}:{}),receivingFingerprint:fp()});
async function launch(){const env:Record<string,string>=Object.fromEntries(Object.entries(process.env).filter((e):e is[string,string]=>typeof e[1]==='string'));env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP='1';env.AGRU_DESKTOP_TEST_DATA=profile;delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;app=await _electron.launch({args:[resolve('.')],env});page=await app.firstWindow();}
async function enter(){await expect(page.getByLabel('Адреса API-сервера').or(page.getByLabel('Робочий email'))).toBeVisible();if(await page.getByLabel('Адреса API-сервера').isVisible()){await page.getByLabel('Адреса API-сервера').fill(origin);await page.getByRole('button',{name:'Зберегти підключення'}).click();}await page.getByLabel('Робочий email').fill(user.email);await page.getByLabel('Пароль',{exact:true}).fill('synthetic-password');await page.getByRole('button',{name:'Увійти в робочий простір'}).click();await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();}
test.beforeEach(async()=>{
  categoryState=null;categoryReceipts=new Map();loseCategory=false;
  categoryReadGate=null;releaseCategoryRead=null;receiptReadStatus=200;
  maxLines=test.info().title.includes('old API')?undefined:2000;legacyListReads=0;protocol=true;loseSave=false;losePost=false;committed='';posts=0;writes=[];
  source={id:receipt,destinationStoreId:location,destinationStoreName:'Центральний склад',supplierId:null,supplierName:'Тестовий постачальник',status:'ordered',expectedAt:'2027-01-01',notes:'Поставка молочної продукції',source:'manual',takenByUserId:null,receivedAt:null,erpDocumentId:null,erpPostingId:null,erpReplayed:false,items:[
    {id:'55555555-5555-4555-8555-555555555555',productId:'44444444-4444-4444-8444-444444444444',productName:'Сир кисломолочний',unit:'кг',quantityOrdered:3,quantityReceived:null,pricePurchase:12.5,expiryDate:'2027-02-01',batchNumber:'C-100',discrepancyNotes:null},
    {id:'77777777-7777-4777-8777-777777777777',productId:'88888888-8888-4888-8888-888888888888',productName:'Молоко пастеризоване',unit:'шт',quantityOrdered:2,quantityReceived:null,pricePurchase:null,expiryDate:'2027-02-02',batchNumber:'M-200',discrepancyNotes:null},
  ]};
  if(test.info().title.startsWith('large ')){const sample=source.items[0],count=test.info().title.includes('over limit')?2001:1702;source.items=Array.from({length:count},(_,i)=>({...sample,id:randomUUID(),productName:`Великий товар ${String(i+1).padStart(4,'0')}`,quantityOrdered:1.25,pricePurchase:i===count-1?null:12.5,batchNumber:`L-${i+1}`}));}
  if(test.info().title.startsWith('category ')){const sample=source.items[0];source.items=Array.from({length:201},(_,i)=>({...sample,id:randomUUID(),productName:`Спільний товар ${String(i+1).padStart(3,'0')}`,quantityOrdered:1.25,category:i<151?'milk':'other'}));}
  server=createServer(async(req,res)=>{const chunks:Buffer[]=[];for await(const c of req)chunks.push(c);const raw=Buffer.concat(chunks).toString();const input=raw?JSON.parse(raw):{};res.setHeader('Content-Type','application/json');if(req.method!=='GET')writes.push({method:req.method!,path:req.url!,body:raw});
    if(req.url==='/api/auth/login'){res.setHeader('Set-Cookie','refreshToken=synthetic-private-cookie; HttpOnly; Path=/');res.end(JSON.stringify({accessToken:'synthetic-private-token',user}));return;}
    if(req.url==='/api/auth/logout'){res.writeHead(204);res.end();return;}
    if(req.url==='/api/auth/me'){res.end(JSON.stringify(user));return;}
    if(req.url==='/api/auth/2fa/step-up'){res.end(JSON.stringify({accessToken:'synthetic-private-stepped-token',user}));return;}
    if(req.url==='/api/locations'){res.end(JSON.stringify([{id:location,name:'Центральний склад',isActive:true,locationType:'warehouse'}]));return;}
    if(req.url?.startsWith('/api/erp/inventory/scopes/')){res.writeHead(403);res.end('{}');return;}
    if(req.url?.startsWith('/api/erp/receipts?')){if(maxLines===undefined){res.writeHead(404);res.end('{}');return;}res.end(JSON.stringify({protocol:'receipts.desktop.v1',data:{items:[{id:receipt,destinationStoreId:location,supplierName:source.supplierName,status:source.status,expectedAt:source.expectedAt,itemCount:source.items.length}],page:1,pageSize:50,totalCount:1,totalPages:1}}));return;}
    if(req.url?.startsWith('/api/receipts?')){legacyListReads++;res.end(JSON.stringify({items:[dto()],page:1,pageSize:50,totalCount:1,totalPages:1}));return;}
    if(req.url==='/api/receipts/'+receipt+'/category-work'){
      if(!test.info().title.startsWith('category ')){res.writeHead(404);res.end('{}');return;}
      if(req.method==='GET'){if(categoryReadGate)await categoryReadGate;res.end(JSON.stringify(workDto()));return;}
      if(input.action==='start')categoryState??=['milk','other'].map(key=>({key,name:key==='milk'?'Молочка':'Інше',lineIds:source.items.filter((x:any)=>x.category===key).map((x:any)=>x.id),ownerId:null,ownerName:null,completedAt:null,completedHash:null}));
      const group=categoryState?.find((g:any)=>g.key===input.key);
      if(input.action==='take'){
        if(input.lineIds&&input.lineIds.length<group.lineIds.length){const left={...group,lineIds:group.lineIds.filter((id:string)=>!input.lineIds.includes(id))};group.key=randomUUID();group.lineIds=input.lineIds;categoryState.push(left);}
        group.ownerId=actor;group.ownerName='Комірник';
      }
      if(input.action==='reopen')group.completedHash=null;
      if(input.action==='save'){
        const previous=categoryReceipts.get(input.save.requestId);
        if(!previous){expect(input.save.expectedFingerprint).toBe(categoryHash(group));expect(input.save.items.map((e:any)=>e.itemId).sort()).toEqual([...group.lineIds].sort());for(const edit of input.save.items)Object.assign(source.items.find((x:any)=>x.id===edit.itemId),edit);group.completedHash=input.save.complete?categoryHash(group):null;categoryReceipts.set(input.save.requestId,raw);}
        else expect(previous).toBe(raw);
        if(loseCategory){loseCategory=false;req.socket.destroy();return;}
      }
      res.end(JSON.stringify(workDto()));return;
    }
    if(req.url==='/api/receipts/'+receipt){res.writeHead(receiptReadStatus);res.end(JSON.stringify(receiptReadStatus===200?dto():{}));return;}
    if(req.url==='/api/erp/receipts/'+receipt+'/receiving'){res.end(JSON.stringify({receiptId:receipt,locationId:location,fingerprint:fp(),configured:true,fenced:true,canReceive:!categoryState||workDto().groups.every((g:any)=>g.ready),...(maxLines===undefined?{}:{maxReceiptLines:maxLines}),...(protocol?{supportsReviewedEdits:true}:{})}));return;}
    if(req.url==='/api/receipts/'+receipt+'/items'){
      expect(req.method).toBe('PUT');if(input.expectedFingerprint!==fp()){res.writeHead(409);res.end(JSON.stringify({code:'receipt_edit_conflict'}));return;}
      for(const edit of input.items){const row=source.items.find((r:any)=>r.id===edit.itemId);Object.assign(row,{quantityReceived:edit.quantityReceived,pricePurchase:edit.pricePurchase,expiryDate:edit.expiryDate,batchNumber:edit.batchNumber,discrepancyNotes:edit.discrepancyNotes});}
      if(loseSave){loseSave=false;req.socket.destroy();return;}res.end(JSON.stringify(dto()));return;
    }
    if(req.url==='/api/erp/receipts/'+receipt+'/receive'){
      if(test.info().title.includes('slow validation'))await new Promise(r=>setTimeout(r,17000));
      expect(req.method).toBe('POST');if(committed){expect(input.expectedFingerprint).toBe(committed);res.end(JSON.stringify({...dto(),erpReplayed:true}));return;}
      expect(input.expectedFingerprint).toBe(fp());committed=input.expectedFingerprint;posts++;source.status='received';source.receivedAt=new Date().toISOString();source.erpDocumentId=actor;source.erpPostingId=location;
      if(losePost){losePost=false;req.socket.destroy();return;}res.end(JSON.stringify(dto()));return;
    }
    res.writeHead(404);res.end('{}');
  });server.listen(0,'127.0.0.1');await once(server,'listening');origin=`http://127.0.0.1:${(server.address() as {port:number}).port}`;profile=await mkdtemp(resolve(tmpdir(),'agru-w5c-ui-'));await launch();await enter();
});
test.afterEach(async()=>{releaseCategoryRead?.();await app?.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));if(profile.startsWith(resolve(tmpdir(),'agru-w5c-ui-')))await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
async function open(){await page.getByRole('button',{name:'Приймання',exact:true}).click();await page.getByRole('button',{name:'Переглянути',exact:true}).click();await expect(page.getByRole('heading',{name:'Накладна на приймання'})).toBeVisible();}
test('receiving edit/save recovery, exact review, encrypted restart and original-fingerprint replay',async()=>{
  loseSave=true;await open();await page.getByLabel('Отримано: Сир кисломолочний').fill('2,25');await page.getByLabel('Розбіжність: Сир кисломолочний').fill('Фактична нестача при прийманні');await page.getByRole('button',{name:'Зберегти рядки й переглянути'}).click();await expect(page.getByRole('button',{name:'Перевірити збереження рядків'})).toBeVisible();
  await page.getByRole('button',{name:'Перевірити збереження рядків'}).click();await expect(page.getByRole('heading',{name:'Перевірте збережену накладну'})).toBeVisible();await expect(page.getByText('Є рядки з невідомою закупівельною ціною.',{exact:false})).toBeVisible();
  expect(writes.find(r=>r.method==='PUT')!.body).toContain('"pricePurchase":12.50');await page.screenshot({path:process.env.AGRU_RECEIVING_REVIEW_SCREENSHOT??'test-results/receiving-review.png',fullPage:true});
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1024,720));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);await page.screenshot({path:process.env.AGRU_RECEIVING_SMALL_SCREENSHOT??'test-results/receiving-review-1024.png',fullPage:true});await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1440,960));
  losePost=true;await page.getByLabel('Код MFA для приймання').fill('123456');await page.getByLabel('Перевірив товари, кількості').check();await page.getByRole('button',{name:'Провести приймання',exact:true}).click();await expect(page.getByRole('heading',{name:'Перевірка результату приймання'})).toBeVisible();expect(posts).toBe(1);
  const encrypted=await readFile(resolve(profile,'receivings.v1.bin'));expect(encrypted.includes(Buffer.from('Тестовий постачальник'))).toBe(false);expect(encrypted.includes(Buffer.from('synthetic-private-token'))).toBe(false);
  await app.close();await launch();await enter();await page.getByRole('button',{name:'Операції',exact:true}).click();await page.getByRole('button',{name:'Відкрити приймання'}).click();await page.getByLabel('Код MFA для приймання').fill('654321');await page.getByLabel('Перевірив товари, кількості').check();await page.getByRole('button',{name:'Перевірити тим самим прийманням'}).click();await expect(page.getByText('Сервер підтвердив приймання',{exact:true})).toBeVisible();await expect(page.getByText('Відновлено попередній результат.',{exact:false})).toBeVisible();expect(posts).toBe(1);
  const requests=writes.filter(r=>r.path.endsWith('/receive'));expect(requests).toHaveLength(2);expect(requests[0].body).toBe(requests[1].body);await page.screenshot({path:process.env.AGRU_RECEIVING_RESULT_SCREENSHOT??'test-results/receiving-result.png',fullPage:true});
});
test('unsupported API and stale reviewed source never fall back to legacy receiving',async()=>{
  protocol=false;await open();await expect(page.getByText('Потрібне оновлення сервера для захищеного приймання у Desktop.')).toBeVisible();await expect(page.getByRole('button',{name:'Зберегти рядки й переглянути'})).toHaveCount(0);
  protocol=true;await page.getByRole('button',{name:'Оновити накладну'}).click();await page.getByRole('button',{name:'Зберегти рядки й переглянути'}).click();await expect(page.getByRole('heading',{name:'Перевірте збережену накладну'})).toBeVisible();
  source.notes='Інший оператор змінив накладну';await page.getByLabel('Код MFA для приймання').fill('123456');await page.getByLabel('Перевірив товари, кількості').check();await page.getByRole('button',{name:'Провести приймання',exact:true}).click();await expect(page.getByText('Накладна змінилась після перегляду.',{exact:false})).toBeVisible();expect(posts).toBe(0);expect(writes.some(r=>r.path==='/api/receipts/'+receipt+'/receive')).toBe(false);
});

async function reviewAllPages(){const select=page.getByLabel('Сторінка рядків накладної',{exact:true});for(let n=1;n<=35;n++){await select.selectOption(String(n));await page.getByRole('button',{name:'Підтвердити рядки сторінки',exact:true}).click();}await expect(page.getByTestId('receipt-reviewed-count')).toContainText('1702 з 1702');}
test('large 1702-line edit and saved review paginate retain edits and recover original posting after restart',async()=>{
 test.setTimeout(180000);await open();expect(legacyListReads).toBe(0);await expect(page.locator('.receipt-edit-line')).toHaveCount(50);await expect(page.getByRole('button',{name:'Зберегти рядки й переглянути',exact:true})).toBeDisabled();
 await page.getByLabel('Отримано: Великий товар 0001 · рядок 1',{exact:true}).fill('0.25');await page.getByLabel('Пошук рядків накладної').fill('Великий товар 1702');await expect(page.locator('.receipt-edit-line')).toHaveCount(1);await page.getByLabel('Отримано: Великий товар 1702 · рядок 1702',{exact:true}).fill('0.75');await page.getByLabel('Пошук рядків накладної').fill('');await expect(page.getByLabel('Отримано: Великий товар 0001 · рядок 1',{exact:true})).toHaveValue('0.25');
 await page.getByLabel('Сторінка рядків накладної').selectOption('35');await expect(page.locator('.receipt-edit-line')).toHaveCount(2);await expect(page.getByLabel('Отримано: Великий товар 1702 · рядок 1702',{exact:true})).toHaveValue('0.75');await reviewAllPages();
 await page.getByLabel('Сторінка рядків накладної').selectOption('1');await page.getByLabel('Партія: Великий товар 0001 · рядок 1',{exact:true}).fill('FIRST-CHANGED');await expect(page.getByTestId('receipt-reviewed-count')).toContainText('1701 з 1702');await expect(page.getByRole('button',{name:'Зберегти рядки й переглянути',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Підтвердити рядки сторінки',exact:true}).click();
 loseSave=true;await page.getByRole('button',{name:'Зберегти рядки й переглянути',exact:true}).click();await page.getByRole('button',{name:'Перевірити збереження рядків',exact:true}).click();await expect(page.getByRole('heading',{name:'Перевірте збережену накладну'})).toBeVisible();await expect(page.locator('.receiving-review-table tbody tr')).toHaveCount(50);await expect(page.getByRole('heading',{name:'Перевірте збережену накладну'})).toBeInViewport();const put=JSON.parse(writes.find(w=>w.method==='PUT')!.body);expect(put.items).toHaveLength(1702);expect(put.items[0].quantityReceived).toBe(0.25);expect(put.items[1701].quantityReceived).toBe(0.75);expect(put.items[1701].pricePurchase).toBeNull();
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1024,768));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);await page.screenshot({path:process.env.AGRU_RECEIVING_LARGE_SCREENSHOT??'test-results/large-receipt-1024.png'});await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1440,960));
 await page.getByLabel('Код MFA для приймання').fill('123456');await page.getByLabel('Перевірив товари, кількості').check();await expect(page.getByRole('button',{name:'Провести приймання',exact:true})).toBeDisabled();await reviewAllPages();losePost=true;await page.getByRole('button',{name:'Провести приймання',exact:true}).click();await expect(page.getByRole('heading',{name:'Перевірка результату приймання'})).toBeVisible();expect(posts).toBe(1);
 await app.close();await launch();await enter();await page.getByRole('button',{name:'Операції',exact:true}).click();await page.getByRole('button',{name:'Відкрити приймання'}).click();await page.getByLabel('Код MFA для приймання').fill('123456');await page.getByLabel('Перевірив товари, кількості').check();await expect(page.getByRole('button',{name:'Перевірити тим самим прийманням'})).toBeDisabled();await reviewAllPages();await page.getByRole('button',{name:'Перевірити тим самим прийманням'}).click();await expect(page.getByText('Сервер підтвердив приймання',{exact:true})).toBeVisible();expect(posts).toBe(1);const requests=writes.filter(w=>w.path.endsWith('/receive'));expect(requests[0].body).toBe(requests[1].body);
});
test('large old API opens all 1702 lines readonly with searching and clear upgrade requirement',async()=>{await open();expect(legacyListReads).toBe(1);await expect(page.getByText('Сервер підтримує до 100 рядків.',{exact:false})).toBeVisible();await expect(page.locator('.receiving-review-table tbody tr')).toHaveCount(50);await expect(page.getByRole('button',{name:'Зберегти рядки й переглянути'})).toHaveCount(0);await page.getByLabel('Сторінка рядків накладної').selectOption('35');await expect(page.locator('.receiving-review-table tbody tr')).toHaveCount(2);await expect(page.getByText('Великий товар 1702',{exact:true})).toBeVisible();await page.getByLabel('Пошук рядків накладної').fill('L-1702');await expect(page.locator('.receiving-review-table tbody tr')).toHaveCount(1);expect(writes.some(w=>w.method==='PUT'||w.path.endsWith('/receive'))).toBe(false);});
test('large over limit receipt never enables editing or posting',async()=>{await open();await expect(page.getByRole('alert')).toContainText('від 1 до 2000');expect(writes.some(w=>w.method==='PUT'||w.path.endsWith('/receive'))).toBe(false);});

test('large slow validation can confirm after the old fifteen-second timeout without another receipt',async()=>{test.setTimeout(60000);const reply=await page.evaluate(async({receipt,location})=>{const details=await window.erp.receipt(receipt,location);if(!details.ok)return details;const saved=await window.erp.prepareReceiving({receiptId:receipt,locationId:location,fingerprint:details.data.context.fingerprint,items:details.data.source.items.map(l=>({itemId:l.id,quantityReceived:l.quantityOrdered,pricePurchase:l.pricePurchase,expiryDate:l.expiryDate!,batchNumber:l.batchNumber??'',discrepancyNotes:l.discrepancyNotes}))});if(!saved.ok)return saved;return window.erp.submitReceiving(saved.data.requestId,'123456');},{receipt,location});expect(reply.ok,JSON.stringify(reply)).toBe(true);if(!reply.ok)throw Error('No confirmed receipt');expect(reply.data.status).toBe('posted');expect(posts).toBe(1);});

test('category 201-line collaboration reviews owned pages, recovers a save and finalizes without a full-document PUT',async()=>{
 test.setTimeout(90000);await open();await page.getByRole('button',{name:'Розподілити за категоріями'}).click();await page.getByLabel('Категорія приймання').selectOption('milk');await page.getByRole('button',{name:'Взяти категорію в роботу',exact:true}).click();
 await expect(page.locator('[data-category-line]')).toHaveCount(50);await page.getByLabel('Отримано: Спільний товар 001',{exact:true}).fill('0.25');await page.getByLabel('Сторінка рядків накладної').selectOption('4');await expect(page.locator('[data-category-line]')).toHaveCount(1);await page.getByLabel('Отримано: Спільний товар 151',{exact:true}).fill('0.75');
 loseCategory=true;await page.getByRole('button',{name:'Зберегти прогрес категорії'}).click();await expect(page.getByRole('button',{name:'Перевірити тим самим запитом',exact:true})).toBeVisible();await page.getByRole('button',{name:'Перевірити тим самим запитом',exact:true}).click();
 await expect(page.getByRole('button',{name:'Перевірити тим самим запитом',exact:true})).toHaveCount(0);const saved=writes.filter(w=>w.path.endsWith('/category-work')&&JSON.parse(w.body).action==='save');expect(saved).toHaveLength(2);expect(saved[0].body).toBe(saved[1].body);expect(source.items[0].quantityReceived).toBe(0.25);expect(source.items[150].quantityReceived).toBe(0.75);
 for(let n=1;n<=4;n++){await page.getByLabel('Сторінка рядків накладної').selectOption(String(n));await page.getByRole('button',{name:'Підтвердити рядки сторінки',exact:true}).click();}
 await page.getByRole('button',{name:'Завершити категорію',exact:true}).click();await expect(page.getByText('Завершено груп: 1 з 2',{exact:true})).toBeVisible();await expect(page.getByLabel('Отримано: Спільний товар 001',{exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Повернути категорію до перевірки'})).toBeVisible();await page.getByRole('button',{name:'Повернути категорію до перевірки'}).click();await expect(page.getByText('Завершено груп: 0 з 2',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Завершити категорію',exact:true})).toBeDisabled();for(let n=1;n<=4;n++){await page.getByLabel('Сторінка рядків накладної').selectOption(String(n));await page.getByRole('button',{name:'Підтвердити рядки сторінки',exact:true}).click();}await page.getByRole('button',{name:'Завершити категорію',exact:true}).click();await expect(page.getByText('Завершено груп: 1 з 2',{exact:true})).toBeVisible();
 // Another operator finishes only the other partition; this simulates a second connected workstation.
 const other=categoryState.find((g:any)=>g.key==='other');other.ownerId=location;other.ownerName='Другий менеджер';for(const row of source.items.filter((x:any)=>other.lineIds.includes(x.id)))row.quantityReceived=row.quantityOrdered;other.completedHash=categoryHash(other);
 await page.getByRole('button',{name:'Оновити стан категорій',exact:true}).click();await expect(page.getByText('Завершено груп: 2 з 2',{exact:true})).toBeVisible();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1024,768));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);await page.locator('.receiving-dialog').evaluate(d=>{d.scrollTop=0;});await page.screenshot({path:'test-results/category-receipts-1024.png'});
 await page.getByRole('button',{name:'Перевірити всю накладну перед проведенням'}).click();await expect(page.getByRole('heading',{name:'Перевірте збережену накладну'})).toBeVisible();await page.getByLabel('Код MFA для приймання').fill('123456');await page.getByLabel('Перевірив товари, кількості').check();await page.getByRole('button',{name:'Провести приймання',exact:true}).click();await expect(page.getByText('Сервер підтвердив приймання',{exact:true})).toBeVisible();expect(posts).toBe(1);expect(writes.filter(w=>w.method==='PUT')).toHaveLength(0);
});
test('category selected Other goods become a separate owned group and leave the rest available',async()=>{
 await open();await page.getByRole('button',{name:'Розподілити за категоріями'}).click();await page.getByLabel('Категорія приймання').selectOption('other');await page.getByLabel('Вибрати Спільний товар 152',{exact:true}).check();await page.getByLabel('Вибрати Спільний товар 153',{exact:true}).check();await page.getByRole('button',{name:'Взяти вибрані товари (2)',exact:true}).click();await expect(page.locator('[data-category-line]')).toHaveCount(2);expect(categoryState.find((g:any)=>g.ownerId===actor).lineIds).toHaveLength(2);expect(categoryState.find((g:any)=>g.key==='other').lineIds).toHaveLength(48);await expect(page.getByRole('button',{name:'Перевірити всю накладну перед проведенням'})).toHaveCount(0);expect(posts).toBe(0);
});

test('category refresh reports pending success and failure, preserves the selected group and protects unsaved edits',async()=>{
 await open();await page.getByRole('button',{name:'Розподілити за категоріями'}).click();
 await page.getByLabel('Категорія приймання').selectOption('other');
 const other=categoryState.find((g:any)=>g.key==='other');other.ownerId=location;other.ownerName='Другий менеджер';
 categoryReadGate=new Promise<void>(resolve=>{releaseCategoryRead=resolve;});
 await page.getByRole('button',{name:'Оновити стан категорій',exact:true}).click();
 await expect(page.getByRole('button',{name:'Оновлюємо категорії…',exact:true})).toBeDisabled();
 releaseCategoryRead!();categoryReadGate=null;
 await expect(page.locator('.category-refresh').getByRole('status')).toContainText('Стан категорій оновлено');
 await expect(page.getByLabel('Категорія приймання')).toHaveValue('other');
 await expect(page.getByText('Відповідальний: Другий менеджер',{exact:false})).toBeVisible();
 // A refresh with no data changes must also give visible confirmation.
 await page.getByRole('button',{name:'Оновити стан категорій',exact:true}).click();
 await expect(page.getByRole('button',{name:'Оновити стан категорій',exact:true})).toBeEnabled();
 await expect(page.locator('.category-refresh').getByRole('status')).toContainText('Стан категорій оновлено');
 receiptReadStatus=503;
 await page.getByRole('button',{name:'Оновити стан категорій',exact:true}).click();
 await expect(page.locator('.category-refresh').getByRole('alert')).toContainText('Стан категорій не оновлено');
 await expect(page.locator('.category-refresh').getByRole('status')).toHaveCount(0);
 receiptReadStatus=200;
 await page.getByRole('button',{name:'Оновити стан категорій',exact:true}).click();
 await expect(page.locator('.category-refresh').getByRole('status')).toContainText('Стан категорій оновлено');
 await expect(page.locator('.category-refresh').getByRole('alert')).toHaveCount(0);
 await page.getByLabel('Категорія приймання').selectOption('milk');
 await page.getByRole('button',{name:'Взяти категорію в роботу',exact:true}).click();
 await page.getByLabel('Отримано: Спільний товар 001',{exact:true}).fill('0.75');
 await expect(page.getByRole('button',{name:'Оновити стан категорій',exact:true})).toBeDisabled();
 await expect(page.getByText('Щоб оновити стан, спочатку збережіть прогрес своєї категорії.',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Оновити накладну',exact:true})).toHaveCount(0);
 await expect(page.getByLabel('Отримано: Спільний товар 001',{exact:true})).toHaveValue('0.75');
 expect(posts).toBe(0);
 await page.locator('.receiving-dialog').evaluate(d=>{d.scrollTop=d.scrollHeight;});
 await page.screenshot({path:process.env.AGRU_CATEGORY_REFRESH_SCREENSHOT??'test-results/category-refresh-feedback.png'});
});

test('consistent receipt filters and receiving dialog close at desktop sizes',async()=>{
 await page.getByRole('button',{name:'Приймання',exact:true}).click();
 await checkToolbarLayout(app,page,'receipts');
 await page.getByRole('button',{name:'Переглянути',exact:true}).click();
 await checkDialogClose(app,page,'receiving','Закрити приймання');
 expect(posts).toBe(0);
});

test('category action buttons share a row when space permits and wrap without stretching',async()=>{
 await open();await page.getByRole('button',{name:'Розподілити за категоріями'}).click();
 await page.getByLabel('Категорія приймання').selectOption('milk');
 await page.getByRole('button',{name:'Взяти категорію в роботу',exact:true}).click();
 const group=categoryState.find((g:any)=>g.key==='milk');group.completedHash=categoryHash(group);
 await page.getByRole('button',{name:'Оновити стан категорій',exact:true}).click();
 const release=page.getByRole('button',{name:'Звільнити групу для іншого менеджера',exact:true}),reopen=page.getByRole('button',{name:'Повернути категорію до перевірки',exact:true});
 await expect(reopen).toBeEnabled();
 for(const width of [1440,1024]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,width===1024?720:960),width);
  const a=await release.boundingBox(),b=await reopen.boundingBox();expect(a).not.toBeNull();expect(b).not.toBeNull();
  expect(Math.abs(a!.y-b!.y)).toBeLessThan(1);expect(b!.x-a!.x-a!.width).toBeGreaterThanOrEqual(10);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
  await page.locator('.receiving-dialog').evaluate(el=>{el.scrollTop=0;});
  await page.screenshot({path:`../.build-check-release/desktop-dialog-actions/screens/category-actions-${width}.png`});
 }
 await page.locator('.receipt-category-panel').evaluate(el=>{el.style.maxWidth='350px';});
 const a=await release.boundingBox(),b=await reopen.boundingBox();expect(b!.y).toBeGreaterThanOrEqual(a!.y+a!.height+10);
 expect(await page.locator('.receipt-category-panel').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 expect(posts).toBe(0);
});
