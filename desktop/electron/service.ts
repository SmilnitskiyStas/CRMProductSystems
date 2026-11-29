import {LabelPrinterWorkflow} from './label-printers';
import type {LabelPrinterOperation} from '../src/shared/labels';
import {LabelJobArchiveWorkflow} from './label-job-archive';
import type {LabelJobSync} from '../src/shared/labels';
import {LabelJobWorkflow,type LabelJobJournal,type LabelPrintAdapter} from './label-jobs';
import {labelPackage} from './label-formats';
import type {LabelBitmap} from './label-formats';
import type {LabelJobInput,LabelRenderContext} from '../src/shared/labels';
import {LabelRenderWorkflow} from './label-render';
import type {LabelRenderRecord,LabelRenderSelection} from '../src/shared/labels';
import { PricingWorkflow } from './pricing';
import { LabelDraftWorkflow } from './labels';
import { LabelServerWorkflow } from './label-server';
import type {LabelServerOperation} from '../src/shared/labels';
import type {LabelDraft,LabelDraftInput,LabelLayout} from '../src/shared/labels';
import type { PricingInput,PricingOperation } from '../src/shared/contracts';
import { CatalogWorkflow } from './catalog';
import type { CatalogInput,CatalogKind,CatalogOperation,CatalogQuery } from '../src/shared/contracts';
import { ReceivingWorkflow } from './receiving';
import { TransferWorkflow } from './transfers';
import { WriteOffWorkflow } from './writeoffs';
import { RequestWorkflow } from './requests';
import type { RequestOperation,RequestCreateInput,RequestPhase,RequestQuery,RequestReviewLine,RequestSide } from '../src/shared/contracts';
import { ProductionWorkflow } from './production';
import type { ProductionCreateInput, ProductionOperation, ProductionPhase } from '../src/shared/contracts';
import type { WriteOffDraftInput, WriteOffOperation, WriteOffPhase } from '../src/shared/contracts';
import type { DispatchInput, TransferOperation } from '../src/shared/contracts';
import type { RecordJournal } from './encrypted-journal';
import type { ReceiptWorkCommand, ReceiptEditRequest, ReceiptQuery, ReceivingOperation } from '../src/shared/contracts';
import type { Adjustment, AdjustmentInput, AdjustmentReceipt, AppState, AuthResult, Batch, Location, ScopeStatus, StockPage, StockQuery, User } from '../src/shared/contracts';
import { randomUUID } from 'node:crypto';
import { delta, quantity, type AdjustmentJournal } from './adjustment-journal';
import { DesktopError, locationId, serverAddress, text, uuid } from './security';
import type { Transport, WireResponse } from './transport';

type ObjectBody = Record<string, unknown>;
function object(value: unknown): ObjectBody {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DesktopError('response_format', 'Неочікувана відповідь API.');
  return value as ObjectBody;
}
function checked(response: WireResponse): unknown {
  if (response.status >= 200 && response.status < 300) return response.body;
  const messages: Record<number, string> = {
    401: 'Невірні дані входу або сесію завершено. Увійдіть повторно.',
    403: 'Недостатньо прав для цієї операції або модуль недоступний.',
    404: 'Дані більше недоступні. Оновіть список локацій.',
    409: 'Стан на сервері змінився. Оновіть дані.',
    429: 'Забагато спроб. Зачекайте перед повторним входом.',
  };
  throw new DesktopError(response.status === 401 ? 'unauthorized' : 'api', messages[response.status] ?? 'API-сервер відхилив запит. Спробуйте пізніше.', response.status);
}
function userFrom(value: unknown): User {
  const u = object(value);
  if (typeof u.id !== 'string' || !uuid.test(u.id) || typeof u.tenantId !== 'string' || !uuid.test(u.tenantId) ||
      !['enterprise_admin', 'network_manager', 'store_manager', 'storekeeper', 'merchandiser'].includes(String(u.role)))
    throw new DesktopError('work_account', 'Потрібен робочий обліковий запис підприємства з доступом до складу.');
  return {
    id: u.id, email: String(u.email ?? ''), fullName: String(u.fullName ?? ''),
    role: String(u.role), tenantId: u.tenantId, tenantName: u.tenantName == null ? null : String(u.tenantName),
    twoFactorEnabled: u.twoFactorEnabled === true, passwordIsTemporary: u.passwordIsTemporary === true,
  };
}

/** Only the main process owns credentials. A restart requires a fresh login. */
export class DesktopService {
  private server = '';
  private user: User | null = null;
  private accessToken = '';
  private cookie = '';
  private pending: { kind: 'verify' | 'enroll'; token: string } | null = null;
  private revision = 0;
  private authBusy = false;
  private refreshFlight: { revision: number; promise: Promise<void> } | null = null;
  private adjustmentBusy = false;
  private pricingWorkflow?:PricingWorkflow;
  private labelWorkflow?:LabelDraftWorkflow;
  private labelServerWorkflow?:LabelServerWorkflow;
  private labelRenderWorkflow?:LabelRenderWorkflow;
  private labelJobWorkflow?:LabelJobWorkflow;
  private labelJobArchiveWorkflow?:LabelJobArchiveWorkflow;
  private labelPrinterWorkflow?:LabelPrinterWorkflow;
  private catalogWorkflow?:CatalogWorkflow;
  private receiving?:ReceivingWorkflow;
  private transfersWorkflow?:TransferWorkflow;
  private writeoffsWorkflow?:WriteOffWorkflow;
  private requestWorkflow?:RequestWorkflow;
  private productionWorkflow?:ProductionWorkflow;

  constructor(private transport: Transport, private allowLocal: boolean, private version: string,
    private saveServer: (url: string) => Promise<void>, private journal?: AdjustmentJournal, receivingJournal?:RecordJournal<ReceivingOperation>, transferJournal?:RecordJournal<TransferOperation>, writeOffJournal?:RecordJournal<WriteOffOperation>, productionJournal?:RecordJournal<ProductionOperation>, requestJournal?:RecordJournal<RequestOperation>, catalogJournal?:RecordJournal<CatalogOperation>, pricingJournal?:RecordJournal<PricingOperation>, labelJournal?:RecordJournal<LabelDraft>,labelServerJournal?:RecordJournal<LabelServerOperation>,labelRenderJournal?:RecordJournal<LabelRenderRecord>,labelJobs?:{journal:LabelJobJournal;adapter:LabelPrintAdapter;raster:(context:LabelRenderContext)=>Promise<LabelBitmap>},labelJobSyncJournal?:RecordJournal<LabelJobSync>,labelPrinterJournal?:RecordJournal<LabelPrinterOperation>) {
    if(labelRenderJournal&&labelJournal)this.labelRenderWorkflow=new LabelRenderWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),locations:()=>this.locations(),access:()=>this.labelServerAccess(),read:p=>this.read(p)},labelJournal,labelRenderJournal);
    if(labelJobs&&this.labelRenderWorkflow){const flow=this.labelRenderWorkflow;this.labelJobWorkflow=new LabelJobWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),locations:()=>this.locations(),access:()=>this.labelServerAccess()},{forJob:(id,key)=>flow.forJob(id,key),authorizeJob:r=>flow.authorizeJob(r),artifact:async r=>labelPackage(r,await labelJobs.raster(r.context)),printer:(id,key)=>this.printers().ready(id,key)},labelJobs.journal,labelJobs.adapter);}
    if(labelJobSyncJournal)this.labelJobArchiveWorkflow=new LabelJobArchiveWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),locations:()=>this.locations(),access:()=>this.labelServerAccess(),read:p=>this.read(p),write:(path,body)=>this.transport(this.server,{method:'POST',path,body,accessToken:this.accessToken})},async(id,key)=>{const r=(await this.jobLabels().list(id)).find(r=>r.requestId===key);if(!r)throw new DesktopError('label_job_not_found','Локальне завдання недоступне.');return r;},labelJobSyncJournal);
    if(labelPrinterJournal)this.labelPrinterWorkflow=new LabelPrinterWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),locations:()=>this.locations(),access:()=>this.labelServerAccess(),read:p=>this.read(p),write:(path,body)=>this.transport(this.server,{method:'POST',path,body,accessToken:this.accessToken})},labelPrinterJournal,(code,revision)=>this.confirmMfa(code,revision));
    if(labelServerJournal)this.labelServerWorkflow=new LabelServerWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),read:p=>this.read(p),confirmMfa:(c,r)=>this.confirmMfa(c,r),write:(method,path,body)=>this.transport(this.server,{method,path,body,accessToken:this.accessToken}),exclusive:run=>this.adjustmentOperation(run)},labelServerJournal);
    if(labelJournal)this.labelWorkflow=new LabelDraftWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),locations:()=>this.locations(),access:async()=>{const a=await this.labelServerAccess();return{canPreview:a.canPreview,canManage:a.canAssign,mode:"planning_only"};}},labelJournal);
    if(pricingJournal)this.pricingWorkflow=new PricingWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),read:p=>this.read(p),confirmMfa:(c,r)=>this.confirmMfa(c,r),write:(method,path,body)=>this.transport(this.server,{method,path,body,accessToken:this.accessToken}),exclusive:run=>this.adjustmentOperation(run)},pricingJournal);
    if(catalogJournal)this.catalogWorkflow=new CatalogWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),read:p=>this.read(p),confirmMfa:(c,r)=>this.confirmMfa(c,r),write:(method,path,body)=>this.transport(this.server,{method,path,body,accessToken:this.accessToken}),exclusive:run=>this.adjustmentOperation(run)},catalogJournal);
    if(requestJournal)this.requestWorkflow=new RequestWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),read:p=>this.read(p),confirmMfa:(c,r)=>this.confirmMfa(c,r),write:(method,path,body)=>this.transport(this.server,{method,path,body,accessToken:this.accessToken}),exclusive:run=>this.adjustmentOperation(run)},requestJournal);
    if(productionJournal)this.productionWorkflow=new ProductionWorkflow({capture:()=>({...this.owner(),revision:this.revision}),assert:r=>this.assertCurrent(r),currentUser:()=>this.currentUser(),read:p=>this.read(p),confirmMfa:(c,r)=>this.confirmMfa(c,r),write:(method,path,body)=>this.transport(this.server,{method,path,body,accessToken:this.accessToken}),exclusive:run=>this.adjustmentOperation(run)},productionJournal);
    if(writeOffJournal)this.writeoffsWorkflow=new WriteOffWorkflow({
      capture:()=>({...this.owner(),revision:this.revision}),assert:revision=>this.assertCurrent(revision),
      currentUser:()=>this.currentUser(),read:path=>this.read(path),confirmMfa:(code,revision)=>this.confirmMfa(code,revision),
      write:(method,path,body)=>this.transport(this.server,{method,path,body,accessToken:this.accessToken}),exclusive:run=>this.adjustmentOperation(run),
    },writeOffJournal);
    if(transferJournal)this.transfersWorkflow=new TransferWorkflow({
      capture:()=>({...this.owner(),revision:this.revision}),assert:revision=>this.assertCurrent(revision),
      currentUser:()=>this.currentUser(),read:path=>this.read(path),confirmMfa:(code,revision)=>this.confirmMfa(code,revision),
      write:(method,path,body)=>this.transport(this.server,{method,path,body,accessToken:this.accessToken}),exclusive:run=>this.adjustmentOperation(run),
    },transferJournal);
    if(receivingJournal)this.receiving=new ReceivingWorkflow({
      capture:()=>({...this.owner(),revision:this.revision}), assert:revision=>this.assertCurrent(revision),
      currentUser:()=>this.currentUser(),read:path=>this.read(path),confirmMfa:(code,revision)=>this.confirmMfa(code,revision),
      write:(method,path,body)=>this.transport(this.server,{method,path,body,accessToken:this.accessToken}),
      exclusive:run=>this.adjustmentOperation(run),
    },receivingJournal);
  }

  restoreServer(value: string): void { this.server = serverAddress(value, this.allowLocal); }
  state(): AppState {
    return { serverUrl: this.server, localDevelopment: this.allowLocal, version: this.version,
      user: this.user ? { ...this.user } : null, authStep: this.user ? 'ready' : this.pending?.kind ?? 'login' };
  }
  async configure(value: unknown): Promise<AppState> {
    const next = serverAddress(value, this.allowLocal);
    if (this.authBusy || this.user || this.pending) throw new DesktopError('sign_out_first', 'Спочатку вийдіть з облікового запису.');
    this.authBusy = true;
    try { await this.saveServer(next); this.clear(); this.server = next; return this.state(); }
    finally { this.authBusy = false; }
  }
  private clear(): void {
    this.revision++; this.user = null; this.accessToken = ''; this.cookie = ''; this.pending = null;
  }
  private async revoke(server: string, token: string, cookie: string): Promise<void> {
    if (server && (token || cookie)) {
      checked(await this.transport(server, { method: 'POST', path: '/api/auth/logout', accessToken: token, cookie }));
    }
  }
  async logout(): Promise<AppState> {
    const [server, token, cookie] = [this.server, this.accessToken, this.cookie];
    this.clear();
    try { await this.revoke(server, token, cookie); }
    catch { throw new DesktopError('logout_offline', 'Вихід на цьому комп’ютері виконано. Сервер не підтвердив відкликання сесії; її можна завершити з іншого пристрою.'); }
    return this.state();
  }
  private async authAction(run: (revision: number) => Promise<AuthResult>): Promise<AuthResult> {
    if (!this.server) throw new DesktopError('server_address', 'Спочатку налаштуйте API-сервер.');
    if (this.authBusy) throw new DesktopError('busy', 'Попередній запит входу ще виконується.');
    this.authBusy = true;
    try { return await run(this.revision); } finally { this.authBusy = false; }
  }
  private async accept(response: WireResponse, revision: number, server: string): Promise<AuthResult> {
    const body = object(checked(response));
    const token = typeof body.accessToken === 'string' ? body.accessToken : '';
    if (revision !== this.revision) {
      try { await this.revoke(server, token, response.cookie ?? ''); } catch { /* local state stays cleared */ }
      throw new DesktopError('session_changed', 'Вхід скасовано.');
    }
    if (token) {
      let user: User;
      try {
        user = userFrom(body.user);
        if (this.user && (this.user.id !== user.id || this.user.tenantId !== user.tenantId))
          throw new DesktopError('session_changed', 'Обліковий запис сесії змінився. Увійдіть повторно.');
        if (!response.cookie?.startsWith('refreshToken=') || response.cookie === 'refreshToken=')
          throw new DesktopError('refresh_missing', 'Сервер не створив повну сесію. Перевірте налаштування API.');
      }
      catch (error) { try { await this.revoke(server, token, response.cookie ?? ''); } catch { /* reject unsupported identity */ } throw error; }
      this.user = user; this.accessToken = token; this.cookie = response.cookie!; this.pending = null;
      const recoveryCodes = Array.isArray(body.recoveryCodes) ? body.recoveryCodes.map(String) : undefined;
      return { state: this.state(), ...(recoveryCodes ? { recoveryCodes } : {}) };
    }
    if (body.requiresTwoFactor === true && typeof body.challengeToken === 'string') {
      this.pending = { kind: 'verify', token: body.challengeToken }; return { state: this.state() };
    }
    if (body.requiresMfaEnrollment === true && typeof body.enrollmentToken === 'string') {
      this.pending = { kind: 'enroll', token: body.enrollmentToken };
      return this.enrollment(revision);
    }
    throw new DesktopError('response_format', 'API не повернув сесію входу.');
  }
  private async enrollment(revision: number): Promise<AuthResult> {
    const body = object(checked(await this.transport(this.server, {
      method: 'POST', path: '/api/auth/mfa-enrollment/setup', body: { enrollmentToken: this.pending?.token },
    })));
    this.assertCurrent(revision);
    if (typeof body.secret !== 'string' || typeof body.otpauthUri !== 'string') throw new DesktopError('response_format', 'Не вдалося підготувати MFA.');
    return { state: this.state(), enrollment: { secret: body.secret, otpauthUri: body.otpauthUri } };
  }
  async login(email: unknown, password: unknown): Promise<AuthResult> {
    const request = { email: text(email, 254, 'Email').trim(), password: text(password, 256, 'Пароль') };
    if (this.user) throw new DesktopError('sign_out_first', 'Спочатку вийдіть з облікового запису.');
    return this.authAction(async revision => {
      this.pending = null;
      const server = this.server;
      return this.accept(await this.transport(server, { method: 'POST', path: '/api/auth/login', body: request }), revision, server);
    });
  }
  async verify(code: unknown): Promise<AuthResult> {
    const value = text(code, 32, 'Код підтвердження').trim();
    if (!this.pending) throw new DesktopError('mfa_expired', 'Почніть вхід повторно.');
    const pending = { ...this.pending };
    return this.authAction(async revision => { const server = this.server; return this.accept(await this.transport(server, {
      method: 'POST', path: pending.kind === 'verify' ? '/api/auth/2fa/verify' : '/api/auth/mfa-enrollment/enable',
      body: pending.kind === 'verify' ? { challengeToken: pending.token, code: value } : { enrollmentToken: pending.token, code: value },
    }), revision, server); });
  }
  private assertCurrent(revision: number): void {
    if (revision !== this.revision) throw new DesktopError('session_changed', 'Сесію змінено. Оновіть робочий простір.');
  }
  private async refresh(revision: number): Promise<void> {
    if (this.refreshFlight?.revision === revision) return this.refreshFlight.promise;
    const promise = (async () => {
      const server = this.server;
      const response = await this.transport(server, { method: 'POST', path: '/api/auth/refresh', cookie: this.cookie });
      try { await this.accept(response, revision, server); }
      catch (error) { if (revision === this.revision) this.clear(); throw error; }
    })();
    this.refreshFlight = { revision, promise };
    try { await promise; } finally { if (this.refreshFlight?.promise === promise) this.refreshFlight = null; }
  }
  private async read(path: string): Promise<unknown> {
    if (!this.user || !this.accessToken) throw new DesktopError('unauthorized', 'Увійдіть у робочий обліковий запис.', 401);
    const revision = this.revision;
    const token = this.accessToken;
    let response = await this.transport(this.server, { method: 'GET', path, accessToken: token });
    this.assertCurrent(revision);
    if (response.status === 401) {
      // A concurrent read may already have rotated the session.
      if (token === this.accessToken) await this.refresh(revision);
      this.assertCurrent(revision);
      response = await this.transport(this.server, { method: 'GET', path, accessToken: this.accessToken });
      this.assertCurrent(revision);
      if (response.status === 401) { this.clear(); checked(response); }
    }
    return checked(response);
  }
  async locations(): Promise<Location[]> {
    await this.currentUser();
    const value = await this.read('/api/locations');
    if (!Array.isArray(value)) throw new DesktopError('response_format', 'Не вдалося прочитати локації.');
    return value.map(value => {
      const row = object(value);
      return { id: locationId(row.id), name: String(row.name ?? ''), address: row.address == null ? null : String(row.address),
        locationType: String(row.locationType ?? ''), isActive: row.isActive === true };
    }).filter(row => row.isActive);
  }
  private async currentUser(): Promise<User> {
    const current = userFrom(await this.read('/api/auth/me'));
    if (current.id !== this.user?.id || current.tenantId !== this.user.tenantId) {
      await this.logout(); throw new DesktopError('session_changed', 'Робочий обліковий запис змінився. Увійдіть повторно.');
    }
    this.user = current;
    return current;
  }
  async scope(id: unknown): Promise<ScopeStatus> {
    const selected = locationId(id);
    const body = object(await this.read('/api/erp/inventory/scopes/' + selected));
    if (body.locationId !== selected || ['configured','fenced','canAdjust'].some(key => typeof body[key] !== 'boolean'))
      throw new DesktopError('response_format', 'Не вдалося перевірити ERP-контур локації.');
    return { locationId: selected, configured: body.configured as boolean, fenced: body.fenced as boolean, canAdjust: body.canAdjust as boolean };
  }
  async stock(input: StockQuery): Promise<StockPage> {
    if (!input || !Number.isInteger(input.page) || input.page < 1 || input.page > 100_000 || typeof input.search !== 'string' || input.search.length > 200 ||
        !['','safe','warning','critical','expired','sold_out','needs_verification','temp_violation','archived'].includes(input.status))
      throw new DesktopError('validation', 'Перевірте параметри пошуку.');
    const selected = locationId(input.locationId);
    const query = new URLSearchParams({ storeIds: selected, page: String(input.page), pageSize: '50', search: input.search, status: input.status });
    const body = object(await this.read('/api/stock?' + query));
    if (!Array.isArray(body.items) || typeof body.totalCount !== 'number' || !Number.isInteger(body.totalCount) || body.totalCount < 0 || body.page !== input.page || body.pageSize !== 50 || typeof body.totalPages !== 'number')
      throw new DesktopError('response_format', 'Не вдалося прочитати залишки.');
    const items: Batch[] = body.items.map(value => {
      const row = object(value);
      if (row.storeId !== selected || typeof row.quantity !== 'number' || !Number.isFinite(row.quantity) || typeof row.daysLeft !== 'number')
        throw new DesktopError('response_format', 'Дані залишків не відповідають вибраній локації.');
      return { id: locationId(row.id), productName: String(row.productName ?? ''), productBarcode: row.productBarcode == null ? null : String(row.productBarcode),
        batchNumber: row.batchNumber == null ? null : String(row.batchNumber), storeId: selected, zoneName: row.zoneName == null ? null : String(row.zoneName),
        quantity: row.quantity, expiryDate: String(row.expiryDate ?? ''), daysLeft: row.daysLeft, status: String(row.status ?? '') };
    });
    return { items, totalCount: body.totalCount, page: input.page, pageSize: 50, totalPages: body.totalPages };
  }
  private owner(): {server:string;tenantId:string;actorId:string} {
    if(!this.user)throw new DesktopError('unauthorized','Увійдіть у робочий обліковий запис.',401);
    if(!this.journal)throw new DesktopError('journal_unavailable','Захищений журнал проведень недоступний.');
    return {server:this.server,tenantId:this.user.tenantId,actorId:this.user.id};
  }
  async adjustments():Promise<Adjustment[]> {
    const owner=this.owner();const revision=this.revision;const rows=await this.journal!.list();this.assertCurrent(revision);
    return rows.filter(row=>row.server===owner.server&&row.tenantId===owner.tenantId&&row.actorId===owner.actorId);
  }
  private async adjustmentOperation<T>(run:()=>Promise<T>):Promise<T>{
    if(this.adjustmentBusy)throw new DesktopError('busy','Попередня операція ще виконується.');
    this.adjustmentBusy=true;try{return await run();}finally{this.adjustmentBusy=false;}
  }
  private async adjustmentAccess(location:string):Promise<void>{
    const user=await this.currentUser();
    if(!['enterprise_admin','network_manager','store_manager'].includes(user.role))throw new DesktopError('forbidden','Коригування доступне лише менеджеру.',403);
    if(!user.twoFactorEnabled)throw new DesktopError('mfa_setup_required','Спочатку налаштуйте двофакторну автентифікацію у профілі підприємства.');
    if(!(await this.scope(location)).canAdjust)throw new DesktopError('inventory_posting_disabled','Проведення для цієї локації вимкнені або контур не готовий.',409);
  }
  async prepareAdjustment(input:AdjustmentInput):Promise<Adjustment>{return this.adjustmentOperation(async()=>{
    const owner=this.owner();const revision=this.revision;
    const location=locationId(input?.locationId);const batchId=locationId(input?.batchId);
    const target=quantity(input?.quantity);const reason=text(input?.reason,500,'Причина').trim();
    if(/[\x00-\x1f\x7f-\x9f]/.test(reason))throw new DesktopError('validation','Причина не повинна містити керівних символів або перенесень рядка.');
    await this.adjustmentAccess(location);
    if((await this.journal!.list()).some(row=>row.tenantId===owner.tenantId&&row.actorId===owner.actorId&&row.batchId===batchId&&row.status!=='posted'&&row.status!=='conflict'))
      throw new DesktopError('pending_adjustment','Для цієї партії вже є незавершене коригування. Відкрийте журнал за початковим підключенням.');
    const batch=object(await this.read('/api/stock/'+batchId));this.assertCurrent(revision);
    if(batch.id!==batchId||batch.storeId!==location)throw new DesktopError('scope_mismatch','Партія не належить вибраній локації.');
    const before=quantity(String(batch.quantity));
    if(before===target)throw new DesktopError('quantity_unchanged','Нова кількість збігається з поточним залишком.');
    const draft:Adjustment={requestId:randomUUID(),...owner,locationId:location,batchId,productName:String(batch.productName??'').slice(0,500),batchNumber:batch.batchNumber==null?null:String(batch.batchNumber).slice(0,250),expectedQuantity:before,quantity:target,delta:delta(before,target),reason,createdAt:new Date().toISOString(),status:'draft'};
    await this.journal!.save(draft);this.assertCurrent(revision);return draft;
  });}
  async dismissAdjustment(id:unknown):Promise<void>{return this.adjustmentOperation(async()=>{
    const rows=await this.adjustments();const row=rows.find(r=>r.requestId===locationId(id));
    if(!row)throw new DesktopError('not_found','Операція недоступна.');
    if(row.status==='pending')throw new DesktopError('pending_adjustment','Спочатку перевірте результат; запит міг бути проведений сервером.');
    await this.journal!.remove(row.requestId);
  });}
  async submitAdjustment(id:unknown,code:unknown):Promise<Adjustment>{return this.adjustmentOperation(async()=>{
    const revision=this.revision;const owner=this.owner();const rows=await this.adjustments();
    const record=rows.find(row=>row.requestId===locationId(id));
    if(!record)throw new DesktopError('not_found','Операція недоступна.');
    if(record.status==='posted')return record;
    if(record.status==='conflict')throw new DesktopError('adjustment_conflict','Оновіть залишок і підготуйте нове коригування.');
    const value=text(code,32,'Код MFA').trim();
    await this.adjustmentAccess(record.locationId);this.assertCurrent(revision);
    const retry=record.status==='pending';
    if(!retry){
      const current=object(await this.read('/api/stock/'+record.batchId));
      if(current.id!==record.batchId||current.storeId!==record.locationId||quantity(String(current.quantity))!==record.expectedQuantity){
        const conflict:Adjustment={...record,status:'conflict',message:'Залишок змінився. Перерахуйте партію та створіть нове коригування.'};
        await this.journal!.save(conflict);this.assertCurrent(revision);return conflict;
      }
    }
    this.assertCurrent(revision);
    await this.confirmMfa(value,revision);
    const pending:Adjustment={...record,status:'pending',message:'Результат ще не підтверджений. Повторюйте лише цей збережений запит.'};
    await this.journal!.save(pending);this.assertCurrent(revision);
    try{
      const response=await this.transport(owner.server,{method:'POST',path:'/api/erp/inventory/adjustments',accessToken:this.accessToken,
        body:{requestId:record.requestId,locationId:record.locationId,batchId:record.batchId,expectedQuantity:record.expectedQuantity,quantity:record.quantity,reason:record.reason}});
      if(response.status>=400&&response.status<500){
        const known=object(response.body??{});const labels:Record<string,string>={inventory_posting_conflict:'Залишок або стан контуру змінився. Оновіть дані.',inventory_posting_disabled:'Проведення для цієї локації вимкнені.',mfa_step_up_required:'Потрібне повторне MFA-підтвердження.'};
        const message=labels[String(known.code)]??'Сервер відхилив запит. Перевірте права, сесію та готовність локації.';
        const failed:Adjustment={...pending,status:retry?'pending':response.status===409?'conflict':'draft',message};
        await this.journal!.save(failed);this.assertCurrent(revision);return failed;
      }
      const body=object(checked(response));
      for(const key of ['tenantId','requestId','documentId','postingId','entryId','eventId','batchId'])locationId(body[key]);
      if(body.tenantId!==record.tenantId||body.requestId!==record.requestId||body.batchId!==record.batchId||
        typeof body.quantityBefore!=='string'||typeof body.quantityAfter!=='string'||quantity(body.quantityBefore)!==record.expectedQuantity||quantity(body.quantityAfter)!==record.quantity||
        typeof body.replayed!=='boolean'||typeof body.postedAt!=='string'||!Number.isFinite(Date.parse(body.postedAt)))throw new DesktopError('receipt_mismatch','Відповідь проведення потребує перевірки.');
      const receipt:AdjustmentReceipt={tenantId:record.tenantId,requestId:record.requestId,batchId:record.batchId,documentId:String(body.documentId),postingId:String(body.postingId),entryId:String(body.entryId),eventId:String(body.eventId),quantityBefore:quantity(body.quantityBefore),quantityAfter:quantity(body.quantityAfter),postedAt:body.postedAt,replayed:body.replayed};
      const posted:Adjustment={...record,status:'posted',receipt};
      await this.journal!.save(posted);this.assertCurrent(revision);return posted;
    }catch(error){
      this.assertCurrent(revision);
      // The durable pending record is already on disk. No automatic resend or new key.
      if((error as DesktopError).code==='journal_unavailable')throw error;
      return pending;
    }
  });}
  private async confirmMfa(code:unknown,revision:number):Promise<void>{
    const owner=this.owner();const value=text(code,32,'Код MFA').trim();this.assertCurrent(revision);
    const proof=await this.transport(owner.server,{method:'POST',path:'/api/auth/2fa/step-up',accessToken:this.accessToken,body:{code:value}});
    this.assertCurrent(revision);
    if(proof.status===401)throw new DesktopError('mfa_invalid','Код MFA не підтверджено. Перевірте код або увійдіть повторно.',401);
    const auth=object(checked(proof));const identity=userFrom(auth.user);
    if(typeof auth.accessToken!=='string'||!auth.accessToken||identity.id!==owner.actorId||identity.tenantId!==owner.tenantId)
      throw new DesktopError('session_changed','Обліковий запис підтвердження не відповідає поточній сесії.');
    this.accessToken=auth.accessToken;this.user=identity;
  }
  private receivingWorkflow():ReceivingWorkflow{if(!this.receiving)throw new DesktopError('journal_unavailable','Захищений журнал приймання недоступний.');return this.receiving;}
  private transferWorkflow():TransferWorkflow{if(!this.transfersWorkflow)throw new DesktopError('journal_unavailable','Захищений журнал переміщень недоступний.');return this.transfersWorkflow;}
  private writeOffWorkflow():WriteOffWorkflow{if(!this.writeoffsWorkflow)throw new DesktopError('journal_unavailable','Захищений журнал списань недоступний.');return this.writeoffsWorkflow;}
  private requestsFlow():RequestWorkflow{if(!this.requestWorkflow)throw new DesktopError('journal_unavailable','Захищений журнал заявок недоступний.');return this.requestWorkflow;}
  requestShipmentPreview(id:unknown,l:unknown){return this.requestsFlow().shipmentPreview(id,l);}
  prepareRequestShipment(id:unknown,l:unknown,op:unknown,f:unknown,r:unknown){return this.requestsFlow().prepareShipment(id,l,op,f,r);}
  transferSource(id:unknown,l:unknown){return this.transferWorkflow().source(id,l);}
  private printers(){if(!this.labelPrinterWorkflow)throw new DesktopError('journal_unavailable','Журнал профілів недоступний.');return this.labelPrinterWorkflow;}
  printerProfiles(id:unknown,page:number,key?:unknown){return this.printers().list(id,page,key);}
  printerOperations(id:unknown){return this.printers().operations(id);}
  savePrinterProfile(id:unknown,data:unknown,code:unknown){return this.printers().save(id,data,code);}
  retryPrinterProfile(id:unknown,key:unknown,code:unknown){return this.printers().retry(id,key,code);}
  private archiveLabels(){if(!this.labelJobArchiveWorkflow)throw new DesktopError('journal_unavailable','Журнал синхронізації недоступний.');return this.labelJobArchiveWorkflow;}
  labelJobSyncs(id:unknown){return this.archiveLabels().operations(id);}
  syncLabelJob(id:unknown,key:unknown){return this.archiveLabels().sync(id,key);}
  dismissLabelJobSync(id:unknown,key:unknown){return this.archiveLabels().dismiss(id,key);}
  labelJobArchiveList(id:unknown,page:unknown,all:unknown){return this.archiveLabels().list(id,page,all);}
  labelJobArchiveGet(id:unknown,key:unknown){return this.archiveLabels().get(id,key);}
  private jobLabels(){if(!this.labelJobWorkflow)throw new DesktopError('journal_unavailable','Журнал тестових завдань недоступний.');return this.labelJobWorkflow;}
  labelJobs(id:unknown){return this.jobLabels().list(id);}
  enqueueLabelJobs(id:unknown,v:LabelJobInput){return this.jobLabels().enqueue(id,v);}
  runLabelJob(id:unknown,key:unknown){return this.jobLabels().run(id,key);}
  cancelLabelJob(id:unknown,key:unknown){return this.jobLabels().cancel(id,key);}
  private renderLabels(){if(!this.labelRenderWorkflow)throw new DesktopError('journal_unavailable','Журнал тестового експорту недоступний.');return this.labelRenderWorkflow;}
  labelRenders(id:unknown){return this.renderLabels().list(id);}
  prepareLabelRender(id:unknown,source:LabelRenderSelection,snapshot:unknown){return this.renderLabels().prepare(id,source,snapshot);}
  dismissLabelRender(id:unknown,request:unknown){return this.renderLabels().dismiss(id,request);}
  exportLabelRender(id:unknown,request:unknown,raster:Parameters<LabelRenderWorkflow['export']>[2],save:Parameters<LabelRenderWorkflow['export']>[3]){return this.renderLabels().export(id,request,raster,save);}
  private serverLabels(){if(!this.labelServerWorkflow)throw new DesktopError('journal_unavailable','Серверна бібліотека недоступна.');return this.labelServerWorkflow;}
  labelServerAccess(){return this.serverLabels().access();}
  labelServerList(page:number,key?:unknown){return this.serverLabels().list(page,key);}
  labelServerAssignment(id:unknown){return this.serverLabels().assignment(id);}
  labelServerOperations(id:unknown){return this.serverLabels().operations(id);}
  labelServerDismiss(id:unknown,request:unknown){return this.serverLabels().dismiss(id,request);}
  labelServerSave(id:unknown,c:unknown,code:unknown){return this.serverLabels().save(id,c,code);}
  labelServerRetry(id:unknown,request:unknown,code:unknown){return this.serverLabels().retry(id,request,code);}
  private labels():LabelDraftWorkflow{if(!this.labelWorkflow)throw new DesktopError('journal_unavailable','Локальні макети недоступні.');return this.labelWorkflow;}
  labelAccess(id:unknown){return this.labels().access(id);}
  labelDrafts(id:unknown){return this.labels().list(id);}
  saveLabelDraft(id:unknown,input:LabelDraftInput){return this.labels().save(id,input);}
  previewLabelDraft(id:unknown,data:LabelLayout){return this.labels().preview(id,data);}
  exportLabelDraft(id:unknown,revision:unknown,save:Parameters<LabelDraftWorkflow['exportTest']>[2]){return this.labels().exportTest(id,revision,save);}
  private pricingFlow():PricingWorkflow{if(!this.pricingWorkflow)throw new DesktopError('journal_unavailable','Захищений журнал ціноутворення недоступний.');return this.pricingWorkflow;}
  pricingAccess(){return this.pricingFlow().access();}
  pricingLists(p:number){return this.pricingFlow().lists(p);}
  pricingSource(k:unknown){return this.pricingFlow().source(k);}
  preparePricing(i:PricingInput){return this.pricingFlow().prepare(i);}
  preparePricingPreview(i:{locationId:string;itemId:string;at:string}){return this.pricingFlow().preparePreview(i);}
  submitPricing(id:unknown,c:unknown){return this.pricingFlow().submit(id,c);}
  pricingOperations(){return this.pricingFlow().operations();}
  dismissPricing(id:unknown){return this.pricingFlow().dismiss(id);}
  private catalogFlow():CatalogWorkflow{if(!this.catalogWorkflow)throw new DesktopError('journal_unavailable','Захищений журнал довідника недоступний.');return this.catalogWorkflow;}
  catalogAccess(){return this.catalogFlow().access();}
  catalogList(q:CatalogQuery){return this.catalogFlow().list(q);}
  catalogSource(k:CatalogKind,id:unknown){return this.catalogFlow().source(k,id);}
  prepareCatalog(i:CatalogInput){return this.catalogFlow().prepare(i);}
  submitCatalog(id:unknown,c:unknown){return this.catalogFlow().submit(id,c);}
  catalogOperations(){return this.catalogFlow().operations();}
  dismissCatalog(id:unknown){return this.catalogFlow().dismiss(id);}
  requestAccess(){return this.requestsFlow().access();}
  requests(q:RequestQuery){return this.requestsFlow().list(q);}
  requestSource(id:unknown,l:unknown,s:RequestSide){return this.requestsFlow().source(id,l,s);}
  requestItems(s:string,p:number){return this.requestsFlow().items(s,p);}
  requestDestinations(){return this.requestsFlow().destinations();}
  prepareRequestCreate(i:RequestCreateInput){return this.requestsFlow().prepareCreate(i);}
  prepareRequestDecision(id:unknown,l:unknown,s:RequestSide,p:RequestPhase,r:unknown,lines:RequestReviewLine[]|null,f:unknown){return this.requestsFlow().prepare(id,l,s,p,r,lines,f);}
  submitRequest(id:unknown,c:unknown){return this.requestsFlow().submit(id,c);}
  requestOperations(){return this.requestsFlow().operations();}
  dismissRequest(id:unknown){return this.requestsFlow().dismiss(id);}
  private production():ProductionWorkflow{if(!this.productionWorkflow)throw new DesktopError('journal_unavailable','Захищений журнал виробництва недоступний.');return this.productionWorkflow;}
  productionAccess(){return this.production().access();}
  productionOrder(id:unknown,l:unknown){return this.production().order(id,l);}
  productionOrders(q:ReceiptQuery){return this.production().orders(q);}
  productionRecipes(s:string,p:number){return this.production().recipes(s,p);}
  createProduction(input:ProductionCreateInput){return this.production().create(input);}
  productionPreview(id:unknown,location:unknown){return this.production().preview(id,location);}
  prepareProduction(id:unknown,phase:ProductionPhase,location:unknown,reason:unknown,fp?:unknown){return this.production().prepare(id,phase,location,reason,fp);}
  productionOperations(){return this.production().operations();}
  recoverProductionSource(id:unknown){return this.production().recover(id);}
  submitProduction(id:unknown,code:unknown){return this.production().submit(id,code);}
  dismissProduction(id:unknown){return this.production().dismiss(id);}
  writeOffs(query:ReceiptQuery){return this.writeOffWorkflow().list(query);}
  createWriteOff(input:WriteOffDraftInput){return this.writeOffWorkflow().create(input);}
  recoverWriteOffDraft(id:unknown){return this.writeOffWorkflow().recover(id);}
  prepareWriteOff(id:unknown,phase:WriteOffPhase,location:unknown,reason:unknown){return this.writeOffWorkflow().prepare(id,phase,location,reason);}
  writeOffOperations(){return this.writeOffWorkflow().operations();}
  submitWriteOff(id:unknown,code:unknown){return this.writeOffWorkflow().submit(id,code);}
  dismissWriteOff(id:unknown){return this.writeOffWorkflow().dismiss(id);}
  transfers(query:ReceiptQuery){return this.transferWorkflow().list(query);}
  prepareDispatch(input:DispatchInput){return this.transferWorkflow().prepareDispatch(input);}
  prepareTransfer(id:unknown,phase:'receive'|'cancel',location:unknown,reason:unknown){return this.transferWorkflow().prepare(id,phase,location,reason);}
  transferOperations(){return this.transferWorkflow().operations();}
  submitTransfer(id:unknown,code:unknown){return this.transferWorkflow().submit(id,code);}
  dismissTransfer(id:unknown){return this.transferWorkflow().dismiss(id);}
  receipts(query:ReceiptQuery){return this.receivingWorkflow().list(query);}
  receipt(id:unknown,location:unknown){return this.receivingWorkflow().detail(id,location);}
  receiptWork(id:unknown,location:unknown){return this.receivingWorkflow().work(id,location);}
  changeReceiptWork(id:unknown,location:unknown,input:ReceiptWorkCommand){return this.receivingWorkflow().changeWork(id,location,input);}
  reviewReceiving(id:unknown,location:unknown,expected:unknown){return this.receivingWorkflow().review(id,location,expected);}
  prepareReceiving(input:ReceiptEditRequest){return this.receivingWorkflow().prepare(input);}
  receivingOperations(){return this.receivingWorkflow().operations();}
  recoverReceiving(id:unknown){return this.receivingWorkflow().recover(id);}
  submitReceiving(id:unknown,code:unknown){return this.receivingWorkflow().submit(id,code);}
  dismissReceiving(id:unknown){return this.receivingWorkflow().dismiss(id);}
}
