import {test,expect,_electron,type ElectronApplication,type Page} from '@playwright/test';
import {createServer,type Server} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {defaultLabel} from '../src/shared/labels';
let app:ElectronApplication,page:Page,server:Server,profile:string,allowed:boolean;const writes:string[]=[];
const tenant='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',location='33333333-3333-4333-8333-333333333333';
test.beforeEach(async()=>{
 allowed=!test.info().title.includes('viewer');writes.length=0;
 const user={id:actor,tenantId:tenant,role:'store_manager',email:'synthetic@example.invalid',fullName:'Менеджер тестового магазину',tenantName:'Локальна перевірка',twoFactorEnabled:true,passwordIsTemporary:false};
 server=createServer(async(req,res)=>{for await(const _ of req){/* consume auth request */}res.setHeader('Content-Type','application/json');const send=(v:unknown)=>res.end(JSON.stringify(v));const path=req.url??'';
  if(path==='/health/live'){res.end('Healthy');return;}if(path==='/api/auth/login'||path==='/api/auth/refresh'){res.setHeader('Set-Cookie','refreshToken=synthetic-refresh; HttpOnly; Path=/');send({accessToken:'synthetic-test-token',user});return;}if(path==='/api/auth/me'){send(user);return;}if(path==='/api/auth/logout'){res.writeHead(204);res.end();return;}
  if(path==='/api/locations'){send([{id:location,name:'Тестовий магазин',address:null,locationType:'retail_store',isActive:true}]);return;}
  if(path==='/api/erp/labels/templates/capabilities'){send({protocol:'labels.templates.v1',data:{canPreview:true,canEditTemplates:allowed,canAssign:allowed,developmentOnly:true}});return;}
  if(path.startsWith('/api/erp/labels/templates/assignments/')){send({protocol:'labels.templates.v1',data:null});return;}
  if(path.startsWith('/api/erp/labels/templates?page=')){send({protocol:'labels.templates.v1',data:{items:[],totalCount:0,page:1,pageSize:20,totalPages:0}});return;}
  if(path==='/api/erp/pricing/desktop/capabilities'){send({protocol:'pricing.desktop.v1',data:{canManage:allowed,canPreview:true,mode:'planning_only'}});return;}
  if(req.method!=='GET')writes.push(path);res.writeHead(404);send({});
 });server.listen(0,'127.0.0.1');await once(server,'listening');profile=await mkdtemp(resolve(tmpdir(),'agru-p4a-ui-'));
 const env:Record<string,string>=Object.fromEntries(Object.entries(process.env).filter((e):e is[string,string]=>typeof e[1]==='string'));env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP='1';env.AGRU_DESKTOP_TEST_DATA=profile;delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
 app=await _electron.launch({args:[resolve('.')],env});page=await app.firstWindow();
 await page.getByLabel('Адреса API-сервера').fill(`http://127.0.0.1:${(server.address() as {port:number}).port}`);await page.getByRole('button',{name:'Зберегти підключення'}).click();await page.getByLabel('Робочий email').fill(user.email);await page.getByLabel('Пароль',{exact:true}).fill('synthetic');await page.getByRole('button',{name:'Увійти в робочий простір'}).click();await expect(page.getByRole('heading',{name:'Огляд робочого простору'})).toBeVisible();await page.getByRole('button',{name:'Макети цінників',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Макети цінників',exact:true,level:2})).toBeVisible();
});
test.afterEach(async()=>{await app?.close();server?.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));if(profile?.startsWith(resolve(tmpdir(),'agru-p4a-ui-')))await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
test('editor creates immutable local revisions, renders Cyrillic SVG and fits 1024 pixels',async()=>{
 await expect(page.getByRole('img',{name:'Тестовий макет цінника — не для продажу'})).toBeVisible();await page.getByLabel('Назва макета',{exact:true}).fill('Тестовий молочний цінник');await page.getByRole('button',{name:'Зберегти редакцію макета'}).click();await expect(page.getByRole('status')).toContainText('редакцію 1');
 await page.getByLabel('Назва макета',{exact:true}).fill('Друга редакція');await page.getByRole('button',{name:'Зберегти редакцію макета'}).click();await expect(page.getByRole('status')).toContainText('редакцію 2');await expect(page.getByLabel('Збережені редакції макета').locator('option')).toHaveCount(3);
 const file=resolve(profile,'export-TEST.svg');await app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath});},file);await page.getByRole('button',{name:'Експортувати тестовий SVG'}).click();await expect(page.getByRole('status')).toContainText('SVG збережено');expect(await readFile(file,'utf8')).toContain('ТЕСТ · НЕ ДЛЯ ПРОДАЖУ');
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1024,768));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);await expect.poll(()=>page.getByRole('img').evaluate((e:HTMLImageElement)=>e.complete&&e.naturalWidth>0)).toBe(true);await page.getByRole('heading',{name:'Макети цінників',level:1}).scrollIntoViewIfNeeded();await page.screenshot({path:process.env.AGRU_LABEL_SCREENSHOT??'test-results/p4a-editor-1024.png'});
 await page.getByLabel('Ширина, мм',{exact:true}).fill('999');await expect(page.getByRole('img')).toHaveCount(0);await expect(page.getByRole('alert')).toBeVisible();expect(writes).toHaveLength(0);
});
test('local revisions survive restart but authentication must be repeated',async()=>{
 await page.getByLabel('Назва макета',{exact:true}).fill('Збережено перед перезапуском');await page.getByRole('button',{name:'Зберегти редакцію макета'}).click();await expect(page.getByRole('status')).toContainText('редакцію 1');await app.close();
 const env:Record<string,string>=Object.fromEntries(Object.entries(process.env).filter((e):e is[string,string]=>typeof e[1]==='string'));env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP='1';env.AGRU_DESKTOP_TEST_DATA=profile;delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
 app=await _electron.launch({args:[resolve('.')],env});page=await app.firstWindow();await expect(page.getByLabel('Робочий email')).toBeVisible();await page.getByLabel('Робочий email').fill('synthetic@example.invalid');await page.getByLabel('Пароль',{exact:true}).fill('synthetic');await page.getByRole('button',{name:'Увійти в робочий простір'}).click();await page.getByRole('button',{name:'Макети цінників',exact:true}).click();await expect(page.getByLabel('Збережені редакції макета').locator('option')).toHaveCount(2);expect(writes).toHaveLength(0);
});
test('viewer can preview development layouts but direct IPC cannot save a draft',async()=>{
 await expect(page.getByRole('img')).toBeVisible();await expect(page.getByRole('button',{name:'Зберегти редакцію макета'})).toBeDisabled();const r=await page.evaluate(({location,data})=>window.erp.saveLabelDraft(location,{templateKey:null,expectedVersion:null,data}),{location,data:defaultLabel()});
 // Read-only controls are independent of the renderer; the main process enforces access.
 expect(r.ok).toBe(false);expect(writes).toHaveLength(0);
});
