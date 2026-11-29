import {TablePagination} from './DataPresentation';
import {LabelDrafts} from './LabelDrafts';
import { PricingListPanel,PricingOperations,PricingDialog,type PricingModal } from './Pricing';
import { CatalogList,CatalogDialog,CatalogOperations,type CatalogModal } from './Catalog';
import { RequestList,RequestDialog,RequestOperations,type RequestModal } from './Requests';
import { ProductionDialog, ProductionList, ProductionOperations, type ProductionModal } from './Production';
import { WriteOffDialog, WriteOffList, WriteOffOperations, type WriteOffModal } from './WriteOffs';
import { TransferDialog, TransferList, TransferOperations, type TransferModal } from './Transfers';
import { ReceiptList, ReceivingDialog, ReceivingOperations } from './Receipts';
import type { ReceivingOperation } from './shared/contracts';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AdjustmentDialog, AdjustmentList } from './Adjustments';
import type { Adjustment, AppState, AuthResult, Batch, Failure, Location, Result, ScopeStatus, StockPage } from './shared/contracts';

const statusNames: Record<string, string> = {
  safe: 'Придатна', warning: 'Увага до терміну', critical: 'Критичний термін', expired: 'Прострочена',
  sold_out: 'Вичерпана', temp_violation: 'Температурне блокування', needs_verification: 'Потрібна перевірка', archived: 'Архівна',
};
const roleNames: Record<string, string> = {
  enterprise_admin: 'Адміністратор підприємства', network_manager: 'Менеджер мережі', store_manager: 'Менеджер локації',
  storekeeper: 'Комірник', merchandiser: 'Мерчандайзер',
};
const number = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 6 });
const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('.') : value;
function Icon({ name }: { name: 'home' | 'box' | 'link' | 'arrow' | 'refresh' | 'logout' | 'search' }) {
  const paths = {
    home: 'M3 10 12 3l9 7v10H3V10Zm6 10v-7h6v7',
    box: 'm3 7 9-4 9 4-9 4-9-4Zm0 0v10l9 4 9-4V7M12 11v10M7 5l10 4',
    link: 'm9 15 6-6M8 16l-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m0 12a4 4 0 0 0 6 0l5-5a4 4 0 0 0-6-6l-1 1',
    arrow: 'M5 12h14m-6-6 6 6-6 6', refresh: 'M20 7v5h-5m5 0a8 8 0 1 0-2 6M20 3v4',
    logout: 'M9 4H4v16h5m5-14 6 6-6 6m-5-6h11', search: 'm16 16 5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  };
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}
function Brand() { return <div className="brand"><span className="brand-mark">A<span /></span><div>AgruSystems<small>ERP WORKSPACE</small></div></div>; }
function ErrorNotice({ error }: { error: string }) { return error ? <div className="error" role="alert">{error}</div> : null; }

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [enrollment, setEnrollment] = useState<AuthResult['enrollment']>();
  const [codes, setCodes] = useState<string[]>([]);
  const [settings, setSettings] = useState(false);

  const update = useCallback((value: AppState) => {
    setState(value);
    if (!value.user) setCodes([]);
    if (value.authStep !== 'enroll') setEnrollment(undefined);
  }, []);
  const result = useCallback(async <T,>(operation: Promise<Result<T>>): Promise<T> => {
    const value = await operation;
    if (value.ok) return value.data;
    if (['unauthorized','session_changed','logout_offline'].includes(value.error.code)) {
      const current = await window.erp.state(); if (current.ok) update(current.data);
    }
    throw value.error;
  }, [update]);
  useEffect(() => {
    if (!window.erp) return;
    let active = true;
    void window.erp.state().then(value => { if (active) { if (value.ok) update(value.data); else setError(value.error.message); } });
    const off = window.erp.onLocked(() => {
      setEnrollment(undefined); setCodes([]);
      void window.erp.state().then(value => { if (active && value.ok) update(value.data); });
    });
    return () => { active = false; off(); };
  }, [update]);
  async function action(run: () => Promise<void>) {
    setError(''); setBusy(true);
    try { await run(); } catch (failure) { setError((failure as Failure).message ?? 'Не вдалося виконати запит.'); }
    finally { setBusy(false); }
  }
  async function logout() {
    // Drop all business data immediately, even when server revocation is offline.
    const operation = window.erp.logout();
    setEnrollment(undefined); setCodes([]);
    setState(current => current ? { ...current, user: null, authStep: 'login' } : null);
    await action(async () => update(await result(operation)));
  }
  if (!window.erp) return <div className="fatal">Запустіть AgruSystems ERP через встановлений застосунок.</div>;
  if (!state) return <div className="splash"><Brand /><p>Відкриваємо робочий простір…</p><ErrorNotice error={error} /></div>;
  const authenticate = (value: AuthResult) => { update(value.state); setEnrollment(value.enrollment); setCodes(value.recoveryCodes ?? []); };
  if (!state.user) return <div className="auth-layout">
    <section className="auth-story"><Brand /><div className="story-body"><span className="eyebrow">ВАШЕ ПІДПРИЄМСТВО. ЄДИНИЙ ОБЛІК.</span>
      <h1>Усе потрібне<br />для робочого дня.</h1><p>Залишки, партії та локації підприємства<br />у вашому ERP-просторі.</p>
      <div className="story-grid"><span /><span /><span /><span /><span /><span /></div>
      <div className="story-note"><span className="status-dot" /> Встановлюваний застосунок для Windows</div>
    </div><footer>AGRUSYSTEMS <span>ERP · {state.version}</span></footer></section>
    <section className="auth-main"><div className="auth-card">
      <div className="step-label">РОБОЧИЙ ПРОСТІР / {settings || !state.serverUrl ? 'ПІДКЛЮЧЕННЯ' : 'ВХІД'}</div>
      <h2>{settings || !state.serverUrl ? 'Підключення до сервера' : state.authStep === 'login' ? 'Раді бачити вас' : 'Підтвердіть вхід'}</h2>
      <p className="muted">{settings || !state.serverUrl ? 'Укажіть API-адресу вашого підприємства.' : state.authStep === 'login' ? 'Увійдіть за робочим обліковим записом.' : 'Використайте ваш застосунок автентифікації.'}</p>
      <ErrorNotice error={error} />
      {settings || !state.serverUrl ? <ConnectionForm serverUrl={state.serverUrl} local={state.localDevelopment} busy={busy}
        onSave={url => action(async () => { update(await result(window.erp.configure(url))); setSettings(false); })} />
      : state.authStep === 'login' ? <LoginForm busy={busy} onSubmit={(email, password) => action(async () => authenticate(await result(window.erp.login(email, password))))} />
      : <MfaForm busy={busy} enrollment={enrollment} onSubmit={code => action(async () => authenticate(await result(window.erp.verify(code))))} />}
      {state.serverUrl && !settings && <div className="auth-server"><Icon name="link" /><span>{state.serverUrl}</span><button className="text-button" disabled={busy} onClick={() => { if (state.authStep !== 'login') void logout(); else { setSettings(true); setError(''); } }}>{state.authStep === 'login' ? 'Змінити' : 'Скасувати вхід'}</button></div>}
      {settings && state.serverUrl && <button className="text-button" disabled={busy} onClick={() => { setSettings(false); setError(''); }}>Повернутися до входу</button>}
      <p className="auth-footnote">Пароль не зберігається на цьому комп’ютері.</p>
    </div></section>
  </div>;
  if (codes.length) return <div className="recovery"><div className="panel"><Brand /><h1>Збережіть коди відновлення</h1><p className="muted">Вони знадобляться, якщо ви втратите доступ до застосунку автентифікації. Кожен код працює один раз.</p><div className="recovery-codes">{codes.map(code => <code key={code}>{code}</code>)}</div><button className="primary" onClick={() => setCodes([])}>Я зберіг коди. Продовжити <Icon name="arrow" /></button></div></div>;
  return <Workspace state={state} result={result} error={error} onLogout={() => void logout()} busy={busy} />;
}

function ConnectionForm({ serverUrl, local, busy, onSave }: { serverUrl: string; local: boolean; busy: boolean; onSave: (url: string) => void }) {
  const [url, setUrl] = useState(serverUrl);
  return <form onSubmit={event => { event.preventDefault(); onSave(url); }}>
    <label>Адреса API-сервера<input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://erp.company.ua" required maxLength={2048} autoFocus disabled={busy} /></label>
    {local && <p className="local-note">Режим локальної розробки: дозволено HTTP лише для localhost.</p>}
    <button className="primary" disabled={busy}>{busy ? 'Зберігаємо…' : 'Зберегти підключення'} <Icon name="arrow" /></button>
  </form>;
}
function LoginForm({ busy, onSubmit }: { busy: boolean; onSubmit: (email: string, password: string) => void }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  return <form onSubmit={event => { event.preventDefault(); onSubmit(email, password); setPassword(''); }}>
    <label>Робочий email<input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" required maxLength={254} disabled={busy} autoFocus placeholder="name@company.ua" /></label>
    <label>Пароль<input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required maxLength={256} disabled={busy} placeholder="Введіть пароль" /></label>
    <button className="primary" disabled={busy}>{busy ? 'Перевіряємо…' : 'Увійти в робочий простір'} <Icon name="arrow" /></button>
  </form>;
}
function MfaForm({ busy, enrollment, onSubmit }: { busy: boolean; enrollment?: AuthResult['enrollment']; onSubmit: (code: string) => void }) {
  const [code, setCode] = useState('');
  return <form onSubmit={event => { event.preventDefault(); onSubmit(code); setCode(''); }}>
    {enrollment && <div className="enrollment"><p>Додайте обліковий запис у застосунок автентифікації за цим секретним ключем:</p><code>{enrollment.secret}</code><p>Після додавання введіть отриманий код.</p></div>}
    <label>Код підтвердження<input value={code} onChange={e => setCode(e.target.value)} autoComplete="one-time-code" required maxLength={32} disabled={busy} autoFocus /></label>
    <button className="primary" disabled={busy}>{busy ? 'Перевіряємо…' : 'Підтвердити вхід'} <Icon name="arrow" /></button>
  </form>;
}

type ResultReader = <T>(operation: Promise<Result<T>>) => Promise<T>;
function Workspace({ state, result, error, onLogout, busy }: { state: AppState; result: ResultReader; error: string; onLogout: () => void; busy: boolean }) {
  const [view, setView] = useState<'overview' | 'stock' | 'connection' | 'operations' | 'receipts' | 'transfers' | 'writeoffs' | 'production' | 'requests' | 'catalog' | 'pricing' | 'labels'>('overview');
  const [locations, setLocations] = useState<Location[]>([]);
  const [selected, setSelected] = useState('');
  const preferredLocation = useRef('');
  const [locationError, setLocationError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [scope, setScope] = useState<ScopeStatus | null>(null);
  const [scopeMessage, setScopeMessage] = useState('');
  const [modal,setModal]=useState<{batch?:Batch;record?:Adjustment}|null>(null);
  const [operationRefresh,setOperationRefresh]=useState(0);
  const [pricingModal,setPricingModal]=useState<PricingModal|null>(null);
  const [catalogModal,setCatalogModal]=useState<CatalogModal|null>(null);
  const [requestModal,setRequestModal]=useState<RequestModal|null>(null);
  const [productionModal,setProductionModal]=useState<ProductionModal|null>(null);
  const [writeOffModal,setWriteOffModal]=useState<WriteOffModal|null>(null);
  const [transferModal,setTransferModal]=useState<TransferModal|null>(null);
  const [receivingModal,setReceivingModal]=useState<{receiptId?:string;record?:ReceivingOperation}|null>(null);
  useEffect(() => {
    let active = true; setLoading(true); setSelected(''); setLocations([]); setLocationError('');
    void result(window.erp.locations()).then(rows => { if (active) {
      setLocations(rows);
      const next = rows.some(row => row.id === preferredLocation.current) ? preferredLocation.current : rows[0]?.id ?? '';
      preferredLocation.current = next;
      setSelected(next);
    } })
      .catch(e => { if (active) setLocationError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [result, reload]);
  useEffect(() => {
    let active = true; setScope(null); setScopeMessage('');
    if (selected) void result(window.erp.scope(selected)).then(value => { if (active) setScope(value); })
      .catch(e => { if (active) setScopeMessage(e.status === 403 ? 'Статус проведень недоступний для вашої ролі.' : e.message); });
    return () => { active = false; };
  }, [result, selected]);
  const user = state.user!; const location = locations.find(row => row.id === selected);
  function selectLocation(id: string) { preferredLocation.current = id; setSelected(id); }
  const titles = { overview: 'Огляд робочого простору', stock: 'Залишки та партії', connection: 'Підключення', operations: 'Операції обліку', receipts: 'Приймання товарів', transfers:'Переміщення товарів', writeoffs:'Списання товарів', production:'Виробництво', requests:'Заявки та планування', catalog:'Товари та рецептури', pricing:'Ціноутворення', labels:'Макети цінників' };
  return <div className="workspace">
    <aside className="sidebar"><Brand /><div className="company"><span className="company-avatar">{(user.tenantName ?? 'A').slice(0, 1)}</span><div><strong>{user.tenantName ?? 'Підприємство'}</strong><small>Робочий простір</small></div></div>
      <div className="nav-caption">РОБОТА</div><nav aria-label="Головне меню">{([['overview','home','Огляд'],['stock','box','Залишки'],['receipts','box','Приймання'],['transfers','arrow','Переміщення'],['writeoffs','box','Списання'],['production','box','Виробництво'],['requests','box','Заявки та планування'],['catalog','box','Товари та рецептури'],['pricing','box','Ціноутворення'],['labels','box','Макети цінників'],['operations','refresh','Операції'],['connection','link','Підключення']] as const).filter(([key])=>(key!=='writeoffs'||['enterprise_admin','network_manager','store_manager'].includes(user.role))&&(!['receipts','transfers'].includes(key)||['enterprise_admin','network_manager','store_manager','storekeeper'].includes(user.role))).map(([key,icon,label]) => <button key={key} className={view === key ? 'nav-item active' : 'nav-item'} aria-current={view === key ? 'page' : undefined} onClick={() => setView(key)}><Icon name={icon} />{label}{view === key && <span className="nav-dot" />}</button>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-tip"><span className="status-dot" /><div>Єдина база підприємства<small>Дані з вашого API-сервера</small></div></div><small>AgruSystems ERP <span>v{state.version}</span></small></div>
    </aside>
    <div className="main-area"><header className="topbar"><div className="breadcrumbs"><span className="breadcrumb-root">Робочий простір / </span><strong>{titles[view]}</strong></div>
      <div className="header-location"><div className="header-location-field"><label htmlFor="location">Робоча локація</label><select id="location" value={selected} title={location?[location.name,location.address].filter(Boolean).join(' · '):'Робоча локація'} disabled={busy||loading||!locations.length} onChange={e=>selectLocation(e.target.value)}>{locations.length?locations.map(row=><option value={row.id} key={row.id}>{row.name}</option>):<option value="">{loading?'Завантажуємо локації…':'Немає доступних локацій'}</option>}</select></div><button type="button" className="icon-button" title="Оновити локації" aria-label="Оновити локації" disabled={busy||loading} onClick={()=>setReload(value=>value+1)}><Icon name="refresh"/></button></div>
      <div className="user-area"><span className="user-avatar">{user.fullName.slice(0, 1)}</span><div><strong>{user.fullName}</strong><small>{roleNames[user.role] ?? user.role}</small></div><button className="icon-button" aria-label="Вийти" title="Вийти" disabled={busy} onClick={onLogout}><Icon name="logout" /></button></div></header>
    <main><div className="page-heading"><div><div className="step-label">AGRUSYSTEMS / ERP</div><h1>{titles[view]}</h1><p className="muted">{view === 'labels' ? 'Створюйте локальні тестові макети без торгового друку.' : view === 'pricing' ? 'Плануйте ціни та порівнюйте їх з базовим каталогом.' : view === 'catalog' ? 'Ведіть картки товарів і склад рецептур підприємства.' : view === 'requests' ? 'Погоджуйте потреби магазинів і відстежуйте виробничі замовлення.' : view === 'production' ? 'Перевіряйте матеріали та проводьте випуск готової продукції.' : view === 'writeoffs' ? 'Створюйте заявки, перевіряйте FEFO та підтверджуйте рішення.' : view === 'transfers' ? 'Відправляйте, отримуйте та скасовуйте переміщення між локаціями.' : view === 'receipts' ? 'Перевірте поставку й оприбуткуйте фактично отримані товари.' : view === 'operations' ? 'Відстежуйте підтвердження збережених операцій.' : view === 'stock' ? 'Актуальні залишки з деталізацією за партіями.' : view === 'connection' ? 'Сервер і поточна робоча сесія.' : 'Виберіть локацію та перевірте стан обліку.'}</p></div><span className="readonly">{view==='labels'?'Тестові макети':view==='pricing'?'Планування цін':view==='catalog'?'ERP-довідник':view==='requests'?'ERP-заявки':view==='production'?'ERP-виробництво':view==='writeoffs'?'ERP-списання':view==='transfers'?'ERP-переміщення':view==='receipts'?'ERP-приймання':scope?.canAdjust?'Перегляд і коригування':'Лише перегляд'}</span></div>
    <ErrorNotice error={error} />
    <ErrorNotice error={locationError} />
    {user.passwordIsTemporary && <div className="warning-note">Ви ввійшли з тимчасовим паролем. Змініть його через чинний профіль підприємства до завершення терміну дії.</div>}
    {view === 'operations' ? <div className="operations-grid"><PricingOperations result={result} refresh={operationRefresh} onOpen={setPricingModal}/><CatalogOperations result={result} refresh={operationRefresh} onOpen={setCatalogModal}/><RequestOperations result={result} refresh={operationRefresh} onOpen={setRequestModal}/><ProductionOperations result={result} refresh={operationRefresh} onOpen={setProductionModal}/>{['enterprise_admin','network_manager','store_manager'].includes(user.role)&&<WriteOffOperations result={result} refresh={operationRefresh} onOpen={setWriteOffModal}/>}<TransferOperations result={result} refresh={operationRefresh} onOpen={setTransferModal}/><AdjustmentList result={result} refresh={operationRefresh} onOpen={record=>setModal({record})} /><ReceivingOperations result={result} refresh={operationRefresh} onOpen={record=>setReceivingModal({record})} /></div> : view === 'connection' ? <section className="panel connection-panel"><h2>Поточне підключення</h2><dl><dt>API-сервер</dt><dd>{state.serverUrl}</dd><dt>Підприємство</dt><dd>{user.tenantName ?? user.tenantId}</dd><dt>Обліковий запис</dt><dd>{user.email}</dd><dt>Двофакторна автентифікація</dt><dd>{user.twoFactorEnabled ? 'Увімкнена' : 'Не налаштована'}</dd><dt>Режим роботи</dt><dd>Онлайн · перегляд даних</dd></dl><p className="muted">Для зміни сервера вийдіть з облікового запису. Після закриття застосунку потрібно буде ввійти повторно.</p><button className="secondary" disabled={busy} onClick={onLogout}>Вийти з облікового запису <Icon name="logout" /></button></section> : <>

      {view==='labels'?(location?<LabelDrafts key={selected} locationId={selected} result={result}/>:<Empty title="Виберіть магазин">Для локальних макетів потрібна доступна локація.</Empty>):view==='pricing'?<PricingListPanel result={result} refresh={operationRefresh} location={location} locations={locations} user={user} onOpen={setPricingModal}/>:view==='catalog'?<CatalogList result={result} refresh={operationRefresh} onOpen={setCatalogModal}/>:!selected ? <Empty title={loading ? 'Завантажуємо робочий простір' : 'Немає доступної локації'}>{loading ? 'Отримуємо дані з сервера.' : 'Перевірте доступ до локацій у адміністратора підприємства.'}</Empty> : view === 'requests' && location ? <RequestList key={selected} location={location} result={result} refresh={operationRefresh} onOpen={setRequestModal}/> : view === 'production' ? <ProductionList key={selected} locationId={selected} result={result} refresh={operationRefresh} onOpen={setProductionModal}/> : view === 'writeoffs' ? <WriteOffList key={selected} locationId={selected} result={result} refresh={operationRefresh} onOpen={setWriteOffModal}/> : view === 'transfers' ? <TransferList key={selected} locationId={selected} user={user} result={result} refresh={operationRefresh} onOpen={setTransferModal}/> : view === 'receipts' ? <ReceiptList key={selected} locationId={selected} result={result} refresh={operationRefresh} onOpen={receiptId=>setReceivingModal({receiptId})} /> : view === 'stock' ? <Stock key={selected} locationId={selected} result={result} canAdjust={scope?.canAdjust===true} refresh={operationRefresh} onAdjust={batch=>setModal({batch})} /> : <>
        <div className="overview-grid"><section className="panel overview-card"><div className="card-icon"><Icon name="box" /></div><span className="step-label">ОБЛІК ТОВАРІВ</span><h2>Залишки та партії</h2><p className="muted">Кількість, терміни придатності та стан кожної партії у вибраній локації.</p><button className="text-button" onClick={() => setView('stock')}>Переглянути залишки <Icon name="arrow" /></button></section>
        <section className="panel overview-card"><div className="card-icon"><Icon name="link" /></div><span className="step-label">СТАН ERP-КОНТУРУ</span><h2>{scope ? scope.canAdjust ? 'Контур готовий' : 'Проведення вимкнені' : scopeMessage ? 'Статус недоступний' : 'Перевіряємо стан…'}</h2><p className="muted">{scope ? scope.canAdjust ? 'Сервер дозволяє складські проведення для цієї локації. Зараз відкрито перегляд.' : 'Перегляд залишків доступний. Для проведень потрібна окрема активація готової локації.' : scopeMessage || 'Отримуємо актуальний стан із сервера.'}</p><span className={scope?.canAdjust ? 'scope-tag ready' : 'scope-tag'}><span className="status-dot" />{scope?.canAdjust ? 'Готовий на сервері' : 'Контрольований запуск'}</span></section></div>
        <section className="panel workflow"><div><span className="step-label">ЄДИНИЙ СКЛАДСЬКИЙ ЦИКЛ</span><h2>Від надходження до продажу</h2><p className="muted">Облік підприємства об’єднує склад, виробництво та касу.</p></div><div className="workflow-steps"><span>Приймання</span><Icon name="arrow" /><span>Склад</span><Icon name="arrow" /><span>Виробництво</span><Icon name="arrow" /><span>POS</span></div><p className="workflow-note">POS проводить продаж. Датчики зберігають показники для звірки.</p></section>
      </>}
    </>}
    {pricingModal&&<PricingDialog initial={pricingModal} result={result} locations={locations} selected={selected} user={user} onClose={()=>{setPricingModal(null);setOperationRefresh(x=>x+1);}} onChanged={()=>setOperationRefresh(x=>x+1)}/>}
    {catalogModal&&<CatalogDialog initial={catalogModal} result={result} onClose={()=>{setCatalogModal(null);setOperationRefresh(x=>x+1);}} onChanged={()=>setOperationRefresh(x=>x+1)}/>}
    {requestModal && <RequestDialog initial={requestModal} result={result} onClose={()=>{setRequestModal(null);setOperationRefresh(x=>x+1);}} onChanged={()=>setOperationRefresh(x=>x+1)} onTransfer={(source,phase)=>{selectLocation(phase==='receive'?source.toStoreId:source.fromStoreId);setRequestModal(null);setTransferModal({source,phase});}} onOrder={order=>{setRequestModal(null);setProductionModal({order,phase:order.status==='planned'?'start':'complete'});}}/>}
    </main>{productionModal&&<ProductionDialog initial={productionModal} locationId={selected} result={result} onClose={()=>{setProductionModal(null);setOperationRefresh(v=>v+1);}} onPosted={()=>setOperationRefresh(v=>v+1)}/ >}{writeOffModal&&<WriteOffDialog initial={writeOffModal} locationId={selected} result={result} onClose={()=>{setWriteOffModal(null);setOperationRefresh(v=>v+1);}} onPosted={()=>setOperationRefresh(v=>v+1)}/ >}{transferModal&&<TransferDialog initial={transferModal} locationId={selected} locations={locations} result={result} onClose={()=>{setTransferModal(null);setOperationRefresh(v=>v+1);}} onPosted={()=>setOperationRefresh(v=>v+1)}/ >}{modal&&<AdjustmentDialog batch={modal.batch} initial={modal.record} result={result} onClose={()=>{setModal(null);setOperationRefresh(v=>v+1);}} onPosted={()=>setOperationRefresh(v=>v+1)} />}{receivingModal&&<ReceivingDialog key={receivingModal.record?.requestId??receivingModal.receiptId} receiptId={receivingModal.receiptId} locationId={selected} initial={receivingModal.record} user={user} result={result} onClose={()=>{setReceivingModal(null);setOperationRefresh(v=>v+1);}} onPosted={()=>setOperationRefresh(v=>v+1)} />}<footer className="workspace-footer"><span><span className="status-dot" />{new URL(state.serverUrl).host}</span><span>Ваш робочий простір AgruSystems</span></footer></div>
  </div>;
}
function Empty({ title, children }: { title: string; children: ReactNode }) { return <div className="empty panel"><div className="card-icon"><Icon name="box" /></div><h2>{title}</h2><p className="muted">{children}</p></div>; }

function Stock({ locationId, result, canAdjust, onAdjust, refresh }: { locationId: string; result: ResultReader; canAdjust:boolean; onAdjust:(batch:Batch)=>void; refresh:number }) {
  const [page, setPage] = useState(1); const [search, setSearch] = useState(''); const [status, setStatus] = useState('');
  const [filter, setFilter] = useState({ search: '', status: '' }); const [reload, setReload] = useState(0);
  const [data, setData] = useState<StockPage | null>(null); const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const ticket = useRef(0);
  useEffect(() => {
    const current = ++ticket.current; let active = true;
    setData(null); setError(''); setLoading(true);
    void result(window.erp.stock({ locationId, page, ...filter })).then(value => { if (active && current === ticket.current) setData(value); })
      .catch(e => { if (active && current === ticket.current) setError(e.message); }).finally(() => { if (active && current === ticket.current) setLoading(false); });
    return () => { active = false; };
  }, [locationId, page, filter, reload, result, refresh]);
  function apply(event: FormEvent) { event.preventDefault(); setPage(1); setFilter({ search: search.trim(), status }); }
  return <section className="stock-section"><form className="filters" onSubmit={apply}><label className="search-field"><Icon name="search" /><input aria-label="Пошук товару" placeholder="Знайти товар або партію…" value={search} maxLength={200} onChange={e => setSearch(e.target.value)} /></label><select aria-label="Статус партії" value={status} onChange={e => setStatus(e.target.value)}><option value="">Усі стани</option>{Object.entries(statusNames).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select><button className="secondary" type="submit" disabled={loading}>Застосувати</button><button className="icon-button refresh-button" title="Оновити залишки" aria-label="Оновити залишки" type="button" disabled={loading} onClick={() => setReload(value => value + 1)}><Icon name="refresh" /></button></form>
    <ErrorNotice error={error} />
    {loading ? <Empty title="Завантажуємо залишки">Отримуємо актуальні партії з сервера.</Empty> : !data ? <Empty title="Не вдалося завантажити залишки">Перевірте підключення та повторіть оновлення.</Empty> : <div className="panel stock-table"><div className="table-heading"><h2>Партії товарів <span>{data.totalCount}</span></h2><small>Локація вибрана вище</small></div>
      {data.items.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Товар / партія</th><th>Зона</th><th className="numeric">Залишок</th><th>Придатний до</th><th>Стан</th>{canAdjust&&<th>Дії</th>}</tr></thead><tbody>{data.items.map(row => <tr key={row.id}><td><strong>{row.productName}</strong><small>{row.batchNumber ? `Партія ${row.batchNumber}` : 'Без номера партії'}{row.productBarcode ? ` · ${row.productBarcode}` : ''}</small></td><td>{row.zoneName ?? '—'}</td><td className="numeric quantity">{number.format(row.quantity)}</td><td>{date(row.expiryDate)}<small>{row.daysLeft > 0 ? `Залишилося днів: ${row.daysLeft}` : 'Термін завершився'}</small></td><td><span className={`batch-status ${['safe','warning','critical','expired','temp_violation'].includes(row.status) ? row.status : 'other'}`}><span />{statusNames[row.status] ?? row.status}</span></td>{canAdjust&&<td><button className="text-button" onClick={()=>onAdjust(row)}>Коригувати</button></td>}</tr>)}</tbody></table></div> : <p className="table-empty muted">Партій не знайдено. Спробуйте змінити пошук або вибрати інший стан.</p>}
      <TablePagination page={page} totalPages={data?.totalPages??0} totalCount={data?.totalCount??0} disabled={loading||!data} onPageChange={setPage}/>
    </div>}
  </section>;
}
