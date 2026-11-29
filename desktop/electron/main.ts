import {EncryptedLabelPrinterJournal} from './label-printers';
import {EncryptedLabelJobSyncJournal} from './label-job-archive';
import {EncryptedLabelJobJournal,EncryptedLabelSimulatorJournal,LabelSimulator} from './label-jobs';
import type {LabelJobInput} from '../src/shared/labels';
import {EncryptedLabelRenderJournal} from './label-render';
import {rasterLabel} from './label-raster';
import type {LabelRenderSelection} from '../src/shared/labels';
import {EncryptedLabelServerJournal} from './label-server';
import { app, BrowserWindow, dialog, ipcMain, net, powerMonitor, protocol, safeStorage, session } from 'electron';
import { EncryptedLabelDraftJournal } from './label-model';
import type { LabelDraftInput,LabelLayout } from '../src/shared/labels';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AdjustmentInput, Result, StockQuery } from '../src/shared/contracts';
import { EncryptedAdjustmentJournal } from './adjustment-journal';
import { EncryptedReceivingJournal } from './receiving-model';
import { EncryptedTransferJournal } from './transfer-model';
import { EncryptedWriteOffJournal } from './writeoff-model';
import { EncryptedPricingJournal } from './pricing-model';
import type { PricingInput } from '../src/shared/contracts';
import { EncryptedCatalogJournal } from './catalog-model';
import type { CatalogInput,CatalogKind,CatalogQuery } from '../src/shared/contracts';
import { EncryptedRequestJournal } from './request-model';
import type { RequestCreateInput,RequestPhase,RequestQuery,RequestReviewLine,RequestSide } from '../src/shared/contracts';
import { EncryptedProductionJournal } from './production-model';
import type { ProductionCreateInput, ProductionPhase } from '../src/shared/contracts';
import type { WriteOffDraftInput, WriteOffPhase } from '../src/shared/contracts';
import type { DispatchInput } from '../src/shared/contracts';
import type { ReceiptEditRequest, ReceiptQuery } from '../src/shared/contracts';
import { DesktopError, productionCsp, trustedFrame } from './security';
import { DesktopService } from './service';
import { makeTransport } from './transport';

protocol.registerSchemesAsPrivileged([{ scheme: 'agru', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined;
const trustedUrl = devUrl ? new URL(devUrl).href : 'agru://erp/index.html';
const allowLocal = !app.isPackaged && process.env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP === '1';
// Isolate the whole development test profile, including Chromium cache and singleton lock.
if (!app.isPackaged && process.env.AGRU_DESKTOP_TEST_DATA) app.setPath('userData', resolve(process.env.AGRU_DESKTOP_TEST_DATA));
app.setAppUserModelId('ua.agrusystems.erp');
let window: BrowserWindow | null = null;
let service: DesktopService;
let exiting = false;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { window?.restore(); window?.focus(); });
  void app.whenReady().then(async () => {
    // Test automation may isolate preferences, but packaged builds ignore environment overrides.
    const configDirectory = app.getPath('userData');
    const configPath = join(configDirectory, 'connection.json');
    const journalCipher = {
      encrypt:async (value:string)=>{
        if(process.platform!=='win32'||!await safeStorage.isAsyncEncryptionAvailable())throw new Error('Protected Windows storage unavailable');
        return safeStorage.encryptStringAsync(value);
      },
      decrypt:async (value:Buffer)=>{
        if(process.platform!=='win32'||!await safeStorage.isAsyncEncryptionAvailable())throw new Error('Protected Windows storage unavailable');
        return (await safeStorage.decryptStringAsync(value)).result;
      },
    };
    const journal=new EncryptedAdjustmentJournal(join(configDirectory,'adjustments.v1.bin'),journalCipher);
    const receivingJournal=new EncryptedReceivingJournal(join(configDirectory,'receivings.v1.bin'),journalCipher);
    const transferJournal=new EncryptedTransferJournal(join(configDirectory,'transfers.v1.bin'),journalCipher);
    const writeOffJournal=new EncryptedWriteOffJournal(join(configDirectory,'writeoffs.v1.bin'),journalCipher);
    const pricingJournal=new EncryptedPricingJournal(join(configDirectory,'pricing.v1.bin'),journalCipher);
    const labelJournal=new EncryptedLabelDraftJournal(join(configDirectory,'label-drafts.v1.bin'),journalCipher);
    const labelPrinterJournal=new EncryptedLabelPrinterJournal(join(configDirectory,'label-printers.v1.bin'),journalCipher);
    const labelJobSyncJournal=new EncryptedLabelJobSyncJournal(join(configDirectory,'label-job-sync.v1.bin'),journalCipher);
    const labelJobJournal=new EncryptedLabelJobJournal(join(configDirectory,'label-jobs.v1.bin'),journalCipher);
    const labelSimulator=new LabelSimulator(new EncryptedLabelSimulatorJournal(join(configDirectory,'label-simulator.v1.bin'),journalCipher));
    const labelRenderJournal=new EncryptedLabelRenderJournal(join(configDirectory,'label-renders.v1.bin'),journalCipher);
    const labelServerJournal=new EncryptedLabelServerJournal(join(configDirectory,'label-server.v1.bin'),journalCipher);
    const catalogJournal=new EncryptedCatalogJournal(join(configDirectory,'catalog.v1.bin'),journalCipher);
    const requestJournal=new EncryptedRequestJournal(join(configDirectory,'requests.v1.bin'),journalCipher);
    const productionJournal=new EncryptedProductionJournal(join(configDirectory,'production.v1.bin'),journalCipher);
    service = new DesktopService(makeTransport(allowLocal), allowLocal, app.getVersion(), async serverUrl => {
      await mkdir(configDirectory, { recursive: true });
      await writeFile(configPath + '.tmp', JSON.stringify({ serverUrl }), { mode: 0o600 });
      await rename(configPath + '.tmp', configPath);
    }, journal, receivingJournal, transferJournal, writeOffJournal, productionJournal, requestJournal, catalogJournal, pricingJournal, labelJournal, labelServerJournal, labelRenderJournal,{journal:labelJobJournal,adapter:labelSimulator,raster:rasterLabel},labelJobSyncJournal,labelPrinterJournal);
    try {
      const config = JSON.parse(await readFile(configPath, 'utf8'));
      if (typeof config.serverUrl === 'string') service.restoreServer(config.serverUrl);
    } catch { /* Missing/invalid preferences start at connection setup; never restore a session. */ }

    const uiSession = session.fromPartition('erp-ui'); // ephemeral, separate from POS and Web
    uiSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    uiSession.setPermissionCheckHandler(() => false);
    uiSession.on('will-download', event => event.preventDefault());
    uiSession.webRequest.onHeadersReceived((details, callback) => callback({ responseHeaders: {
      ...details.responseHeaders,
      'Content-Security-Policy': [devUrl
        ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:* ws://127.0.0.1:*; object-src 'none'; base-uri 'none'; form-action 'none'"
        : productionCsp],
    } }));
    const rendererDirectory = resolve(__dirname, '../renderer');
    await uiSession.protocol.handle('agru', async request => {
      const url = new URL(request.url);
      if (url.hostname !== 'erp' || request.method !== 'GET') return new Response(null, { status: 403 });
      let pathname: string;
      try { pathname = decodeURIComponent(url.pathname); } catch { return new Response(null, { status: 400 }); }
      const target = resolve(rendererDirectory, '.' + pathname);
      if (!target.startsWith(rendererDirectory + sep)) return new Response(null, { status: 403 });
      if (!['.html','.js','.css','.svg','.woff2','.png'].includes(extname(target))) return new Response(null, { status: 404 });
      try {
        const response = await net.fetch(pathToFileURL(target).href);
        const headers = new Headers(response.headers);
        headers.set('Content-Security-Policy', productionCsp);
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(response.body, { status: response.status, headers });
      } catch { return new Response(null, { status: 404 }); }
    });
    function handle<T>(channel: string, run: (...args: any[]) => T | Promise<T>): void {
      ipcMain.handle(channel, async (event, ...args): Promise<Result<T>> => {
        if (!window || !trustedFrame(event.sender.id, window.webContents.id, event.senderFrame?.url ?? '', trustedUrl, event.senderFrame === window.webContents.mainFrame))
          return { ok: false, error: { code: 'ipc_sender', message: 'Неприпустиме джерело запиту.' } };
        try { return { ok: true, data: await run(...args) }; }
        catch (error) {
          const known = error instanceof DesktopError;
          return { ok: false, error: { code: known ? error.code : 'internal', message: known ? error.message : 'Не вдалося виконати запит.', ...(known && error.status ? { status: error.status } : {}) } };
        }
      });
    }
    handle('erp:state', () => service.state());
    handle('erp:printers:list',(id:unknown,page:number,key?:unknown)=>service.printerProfiles(id,page,key));
    handle('erp:printers:operations',(id:unknown)=>service.printerOperations(id));
    handle('erp:printers:save',(id:unknown,data:unknown,code:unknown)=>service.savePrinterProfile(id,data,code));
    handle('erp:printers:retry',(id:unknown,key:unknown,code:unknown)=>service.retryPrinterProfile(id,key,code));
    handle('erp:label-job-archive:operations',(id:unknown)=>service.labelJobSyncs(id));
    handle('erp:label-job-archive:sync',(id:unknown,key:unknown)=>service.syncLabelJob(id,key));
    handle('erp:label-job-archive:dismiss',(id:unknown,key:unknown)=>service.dismissLabelJobSync(id,key));
    handle('erp:label-job-archive:list',(id:unknown,page:unknown,all:unknown)=>service.labelJobArchiveList(id,page,all));
    handle('erp:label-job-archive:get',(id:unknown,key:unknown)=>service.labelJobArchiveGet(id,key));
    handle('erp:label-jobs:list',(id:unknown)=>service.labelJobs(id));
    handle('erp:label-jobs:enqueue',(id:unknown,input:LabelJobInput)=>service.enqueueLabelJobs(id,input));
    handle('erp:label-jobs:run',(id:unknown,key:unknown)=>service.runLabelJob(id,key));
    handle('erp:label-jobs:cancel',(id:unknown,key:unknown)=>service.cancelLabelJob(id,key));
    handle('erp:label-render:list',(id:unknown)=>service.labelRenders(id));
    handle('erp:label-render:prepare',(id:unknown,source:LabelRenderSelection,snapshot:unknown)=>service.prepareLabelRender(id,source,snapshot));
    handle('erp:label-render:dismiss',(id:unknown,request:unknown)=>service.dismissLabelRender(id,request));
    handle('erp:label-render:export',(id:unknown,request:unknown)=>service.exportLabelRender(id,request,rasterLabel,async(document,authorize)=>{
      if(!window)throw new DesktopError('window','Вікно недоступне.');
      const r=await dialog.showSaveDialog(window,{title:'Тестовий пакет PDF + ZPL — не для продажу',defaultPath:document.fileName,filters:[{name:'Тестовий пакет із джерелами',extensions:['zip']}]});
      if(r.canceled||!r.filePath)return{saved:false};
      if(extname(r.filePath).toLowerCase()!=='.zip')throw new DesktopError('export_format','Виберіть новий ZIP-файл.');
      await authorize();try{await writeFile(r.filePath,document.bytes,{flag:'wx'});}catch{throw new DesktopError('export_file','Не вдалося зберегти новий файл. Виберіть іншу назву.');}return{saved:true};
    }));
    handle('erp:label-server:access',()=>service.labelServerAccess());
    handle('erp:label-server:list',(page:number,key?:unknown)=>service.labelServerList(page,key));
    handle('erp:label-server:assignment',(id:unknown)=>service.labelServerAssignment(id));
    handle('erp:label-server:operations',(id:unknown)=>service.labelServerOperations(id));
    handle('erp:label-server:dismiss',(id:unknown,request:unknown)=>service.labelServerDismiss(id,request));
    handle('erp:label-server:save',(id:unknown,c:unknown,code:unknown)=>service.labelServerSave(id,c,code));
    handle('erp:label-server:retry',(id:unknown,request:unknown,code:unknown)=>service.labelServerRetry(id,request,code));
    handle('erp:labels:access',(id:unknown)=>service.labelAccess(id));
    handle('erp:labels:list',(id:unknown)=>service.labelDrafts(id));
    handle('erp:labels:save',(id:unknown,input:LabelDraftInput)=>service.saveLabelDraft(id,input));
    handle('erp:labels:preview',(id:unknown,data:LabelLayout)=>service.previewLabelDraft(id,data));
    handle('erp:labels:export',(id:unknown,revision:unknown)=>service.exportLabelDraft(id,revision,async(document,authorize)=>{
      if(!window)throw new DesktopError('window','Вікно недоступне.');
      const result=await dialog.showSaveDialog(window,{title:'Зберегти тестовий макет — не для продажу',defaultPath:document.fileName,filters:[{name:'Тестовий SVG',extensions:['svg']}]});
      if(result.canceled||!result.filePath)return{saved:false};
      if(extname(result.filePath).toLowerCase()!=='.svg')throw new DesktopError('export_format','Виберіть новий SVG-файл.');
      await authorize();
      try{await writeFile(result.filePath,document.svg,{flag:'wx'});}catch{throw new DesktopError('export_file','Не вдалося зберегти новий файл. Виберіть іншу назву.');}
      return{saved:true};
    }));
    handle('erp:configure', (url: unknown) => service.configure(url));
    handle('erp:login', (email: unknown, password: unknown) => service.login(email, password));
    handle('erp:verify', (code: unknown) => service.verify(code));
    handle('erp:logout', () => service.logout());
    handle('erp:locations', () => service.locations());
    handle('erp:scope', (id: unknown) => service.scope(id));
    handle('erp:stock', (query: StockQuery) => service.stock(query));
    handle('erp:adjustments', () => service.adjustments());
    handle('erp:adjustment:prepare', (input: AdjustmentInput) => service.prepareAdjustment(input));
    handle('erp:adjustment:submit', (id: unknown, code: unknown) => service.submitAdjustment(id,code));
    handle('erp:adjustment:dismiss', (id: unknown) => service.dismissAdjustment(id));
    handle('erp:receipts', (query:ReceiptQuery)=>service.receipts(query));
    handle('erp:receipt', (id:unknown,location:unknown)=>service.receipt(id,location));
    handle('erp:receiving:work', (id:unknown,location:unknown)=>service.receiptWork(id,location));
    handle('erp:receiving:change-work', (id:unknown,location:unknown,input:any)=>service.changeReceiptWork(id,location,input));
    handle('erp:receiving:review', (id:unknown,location:unknown,expected:unknown)=>service.reviewReceiving(id,location,expected));
    handle('erp:receiving:prepare', (input:ReceiptEditRequest)=>service.prepareReceiving(input));
    handle('erp:receiving:list', ()=>service.receivingOperations());
    handle('erp:receiving:recover', (id:unknown)=>service.recoverReceiving(id));
    handle('erp:receiving:submit', (id:unknown,code:unknown)=>service.submitReceiving(id,code));
    handle('erp:receiving:dismiss', (id:unknown)=>service.dismissReceiving(id));
    handle('erp:transfers',(query:ReceiptQuery)=>service.transfers(query));
    handle('erp:transfer:dispatch',(input:DispatchInput)=>service.prepareDispatch(input));
    handle('erp:transfer:prepare',(id:unknown,phase:'receive'|'cancel',location:unknown,reason:unknown)=>service.prepareTransfer(id,phase,location,reason));
    handle('erp:transfer:list',()=>service.transferOperations());
    handle('erp:transfer:submit',(id:unknown,code:unknown)=>service.submitTransfer(id,code));
    handle('erp:transfer:dismiss',(id:unknown)=>service.dismissTransfer(id));
    handle('erp:writeoffs',(query:ReceiptQuery)=>service.writeOffs(query));
    handle('erp:writeoff:create',(input:WriteOffDraftInput)=>service.createWriteOff(input));
    handle('erp:writeoff:recover',(id:unknown)=>service.recoverWriteOffDraft(id));
    handle('erp:writeoff:prepare',(id:unknown,phase:WriteOffPhase,location:unknown,reason:unknown)=>service.prepareWriteOff(id,phase,location,reason));
    handle('erp:writeoff:list',()=>service.writeOffOperations());
    handle('erp:writeoff:submit',(id:unknown,code:unknown)=>service.submitWriteOff(id,code));
    handle('erp:writeoff:dismiss',(id:unknown)=>service.dismissWriteOff(id));
    handle('erp:requests:shipment-preview',(id:unknown,l:unknown)=>service.requestShipmentPreview(id,l));
    handle('erp:requests:shipment-prepare',(id:unknown,l:unknown,op:unknown,f:unknown,r:unknown)=>service.prepareRequestShipment(id,l,op,f,r));
    handle('erp:transfers:source',(id:unknown,l:unknown)=>service.transferSource(id,l));
    handle('erp:pricing:access',()=>service.pricingAccess());
    handle('erp:pricing:lists',(p:number)=>service.pricingLists(p));
    handle('erp:pricing:source',(k:unknown)=>service.pricingSource(k));
    handle('erp:pricing:prepare',(i:PricingInput)=>service.preparePricing(i));
    handle('erp:pricing:preview',(i:{locationId:string;itemId:string;at:string})=>service.preparePricingPreview(i));
    handle('erp:pricing:submit',(id:unknown,c:unknown)=>service.submitPricing(id,c));
    handle('erp:pricing:operations',()=>service.pricingOperations());
    handle('erp:pricing:dismiss',(id:unknown)=>service.dismissPricing(id));
    handle('erp:catalog:access',()=>service.catalogAccess());
    handle('erp:catalog:list',(q:CatalogQuery)=>service.catalogList(q));
    handle('erp:catalog:source',(k:CatalogKind,id:unknown)=>service.catalogSource(k,id));
    handle('erp:catalog:prepare',(i:CatalogInput)=>service.prepareCatalog(i));
    handle('erp:catalog:submit',(id:unknown,c:unknown)=>service.submitCatalog(id,c));
    handle('erp:catalog:operations',()=>service.catalogOperations());
    handle('erp:catalog:dismiss',(id:unknown)=>service.dismissCatalog(id));
    handle('erp:requests:access',()=>service.requestAccess());
    handle('erp:requests:list',(q:RequestQuery)=>service.requests(q));
    handle('erp:requests:source',(id:unknown,l:unknown,s:RequestSide)=>service.requestSource(id,l,s));
    handle('erp:requests:items',(s:string,p:number)=>service.requestItems(s,p));
    handle('erp:requests:destinations',()=>service.requestDestinations());
    handle('erp:requests:create',(i:RequestCreateInput)=>service.prepareRequestCreate(i));
    handle('erp:requests:prepare',(id:unknown,l:unknown,s:RequestSide,p:RequestPhase,r:unknown,lines:RequestReviewLine[]|null,f:unknown)=>service.prepareRequestDecision(id,l,s,p,r,lines,f));
    handle('erp:requests:submit',(id:unknown,c:unknown)=>service.submitRequest(id,c));
    handle('erp:requests:operations',()=>service.requestOperations());
    handle('erp:requests:dismiss',(id:unknown)=>service.dismissRequest(id));
    handle('erp:production:access',()=>service.productionAccess());
    handle('erp:production:order',(id:unknown,l:unknown)=>service.productionOrder(id,l));
    handle('erp:production:orders',(q:ReceiptQuery)=>service.productionOrders(q));
    handle('erp:production:recipes',(s:string,p:number)=>service.productionRecipes(s,p));
    handle('erp:production:create',(i:ProductionCreateInput)=>service.createProduction(i));
    handle('erp:production:preview',(id:unknown,l:unknown)=>service.productionPreview(id,l));
    handle('erp:production:prepare',(id:unknown,p:ProductionPhase,l:unknown,r:unknown,f?:unknown)=>service.prepareProduction(id,p,l,r,f));
    handle('erp:production:list',()=>service.productionOperations());
    handle('erp:production:recover',(id:unknown)=>service.recoverProductionSource(id));
    handle('erp:production:submit',(id:unknown,c:unknown)=>service.submitProduction(id,c));
    handle('erp:production:dismiss',(id:unknown)=>service.dismissProduction(id));

    window = new BrowserWindow({ width: 1440, height: 960, minWidth: 1024, minHeight: 720, show: false,
      title: 'AgruSystems ERP', backgroundColor: '#f3f5f6', autoHideMenuBar: true,
      webPreferences: { preload: join(__dirname, '../preload/index.js'), session: uiSession,
        contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, webviewTag: false },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event, url) => { if (url !== trustedUrl) event.preventDefault(); });
    window.webContents.on('will-attach-webview', event => event.preventDefault());
    window.once('ready-to-show', () => window?.show());
    await window.loadURL(trustedUrl);
    const lock = (): void => {
      if (service.state().authStep !== 'login') {
        // Local credentials clear synchronously before the revocation request.
        void service.logout().catch(() => {});
        window?.webContents.send('erp:locked');
      }
    };
    powerMonitor.on('lock-screen', lock);
    setInterval(() => { if (powerMonitor.getSystemIdleTime() >= 15 * 60) lock(); }, 30_000).unref();
  }).catch(() => app.quit());
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => {
    if (!exiting && service) {
      event.preventDefault(); exiting = true;
      void Promise.race([service.logout().catch(() => {}), new Promise(resolve => setTimeout(resolve, 2000))]).finally(() => app.quit());
    }
  });
}

