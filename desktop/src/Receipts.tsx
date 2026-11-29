import {TablePagination} from './DataPresentation';
import {OperationsPanel} from './DataPresentation';
import {DialogCloseButton} from './DialogCloseButton';
import {ReceiptCategoryPanel} from './ReceiptCategoryPanel';
import {ReceiptLinePages} from './ReceiptLinePages';
import {RECEIPT_PAGE_SIZE} from './shared/receipt-limits';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReceiptLineEdit, ReceiptPage, ReceiptSource, ReceivingDetails, ReceivingOperation, Result, User } from './shared/contracts';
import { receivingValue } from './shared/receiving-value';
type Reader=<T>(promise:Promise<Result<T>>)=>Promise<T>;
const statusNames:Record<string,string>={draft:'Чернетка',ordered:'Замовлено',in_transit:'У дорозі',received:'Прийнята',cancelled:'Скасована'};
const format=(value:string|null)=>value===null?'Не визначена':value.replace(/(\.\d{2})0+$/,'$1').replace('.',',');
const date=(value:string|null)=>value?value.split('-').reverse().join('.'):'—';
export function ReceiptList({locationId,result,refresh,onOpen}:{locationId:string;result:Reader;refresh:number;onOpen:(id:string)=>void}){
  const [page,setPage]=useState(1),[search,setSearch]=useState(''),[status,setStatus]=useState('');
  const [filters,setFilters]=useState({search:'',status:''}),[reload,setReload]=useState(0);
  const [data,setData]=useState<ReceiptPage|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  useEffect(()=>{let active=true;setData(null);setError('');setLoading(true);void result(window.erp.receipts({locationId,page,...filters})).then(value=>{if(active)setData(value);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[locationId,page,filters,reload,refresh,result]);
  return <section><form className="filters" onSubmit={event=>{event.preventDefault();setPage(1);setFilters({search:search.trim(),status});}}><label className="receipt-search"><input aria-label="Пошук накладної" value={search} onChange={e=>setSearch(e.target.value)} maxLength={200} placeholder="Постачальник або накладна…" /></label><select aria-label="Стан накладної" value={status} onChange={e=>setStatus(e.target.value)}><option value="">Усі стани</option>{Object.entries(statusNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select><button className="secondary" disabled={loading}>Застосувати</button><button className="secondary" type="button" disabled={loading} onClick={()=>setReload(v=>v+1)}>Оновити накладні</button></form>
    {error&&<div className="error" role="alert">{error}</div>}
    <div className="panel stock-table"><div className="table-heading"><h2>Накладні до локації <span>{data?.totalCount??'—'}</span></h2></div>{loading?<p className="table-empty muted">Завантажуємо накладні…</p>:!data?.items.length?<p className="table-empty muted">Накладних за цими фільтрами немає.</p>:<div className="table-scroll"><table className="data-table"><thead><tr><th>Постачальник / накладна</th><th>Очікується</th><th>Рядків</th><th>Стан</th><th>Дії</th></tr></thead><tbody>{data.items.map(row=><tr key={row.id}><td><strong>{row.supplierName??'Постачальника не вказано'}</strong><small>{row.id}</small></td><td>{date(row.expectedAt)}</td><td>{row.itemCount}</td><td>{statusNames[row.status]??row.status}</td><td><button className="text-button" onClick={()=>onOpen(row.id)}>Переглянути</button></td></tr>)}</tbody></table></div>}
    <TablePagination page={page} totalPages={data?.totalPages??0} totalCount={data?.totalCount??0} disabled={loading||!data} onPageChange={setPage}/></div>
    <p className="operations-footnote muted">Виберіть наявну накладну, внесіть фактично отримані кількості та перевірте збережені рядки перед прийманням.</p>
  </section>;
}
function ReceiptReview({source,reviewed,onReview,busy}:{source:ReceiptSource;reviewed?:ReadonlySet<string>;onReview?:(ids:string[])=>void;busy?:boolean}){
  const value=receivingValue(source.items);
  return <><div className="receiving-header"><div><small>Постачальник</small><strong>{source.supplierName??'Не вказано'}</strong></div><div><small>Локація</small><strong>{source.destinationStoreName}</strong></div><div><small>Закупівельна вартість, грн</small><strong>{format(value)}</strong></div></div>
    <ReceiptLinePages items={source.items} reviewed={reviewed} onReview={onReview} busy={busy}>{rows=><div className="table-scroll"><table className="data-table receiving-review-table"><thead><tr><th>№</th><th>Товар / партія</th><th>Замовлено</th><th>Фактично</th><th>Ціна, грн</th><th>Придатний до</th></tr></thead><tbody>{rows.map(({line,index})=><tr key={line.id} data-line-id={line.id}><td className="receipt-row-number">{index+1}</td><td><strong>{line.productName}</strong><small>Партія {line.batchNumber||'без номера'}{line.productBarcode?` · ${line.productBarcode}`:''}{line.discrepancyNotes?` · ${line.discrepancyNotes}`:''}</small></td><td>{format(line.quantityOrdered)} {line.unit}</td><td>{format(line.quantityReceived??line.quantityOrdered)} {line.unit}</td><td>{format(line.pricePurchase)}</td><td>{date(line.expiryDate)}</td></tr>)}</tbody></table></div>}</ReceiptLinePages>
    {value===null&&<p className="receipt-note muted">Є рядки з невідомою закупівельною ціною. Вони не перетворюються на нульову собівартість.</p>}
    {source.viaCentralStore&&<p className="receipt-note muted">Поставка проходить через центральний склад.</p>}{source.notes&&<p className="receipt-note muted">Примітка: {source.notes}</p>}
  </>;
}
export function ReceivingDialog({receiptId,locationId,initial,user,result,onClose,onPosted}:{receiptId?:string;locationId?:string;initial?:ReceivingOperation;user:User;result:Reader;onClose:()=>void;onPosted:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);const [record,setRecord]=useState(initial),[details,setDetails]=useState<ReceivingDetails|null>(null);
  const [edits,setEdits]=useState<ReceiptLineEdit[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(!initial);
  const [refreshing,setRefreshing]=useState(false);
  const readTicket=useRef(0);
  const [code,setCode]=useState(''),[confirmed,setConfirmed]=useState(false),[checkedEdits,setCheckedEdits]=useState<Set<string>>(new Set()),[checkedReview,setCheckedReview]=useState<Set<string>>(new Set());
  useEffect(()=>{setCheckedEdits(new Set());setConfirmed(false);},[details?.source.receivingFingerprint]);
  useEffect(()=>{setCheckedReview(new Set());setConfirmed(false);},[record?.requestId,record?.fingerprint]);
  const editById=useMemo(()=>new Map(edits.map(e=>[e.itemId,e])),[edits]);
  useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close();},[]);
  useEffect(()=>{if(dialog.current)dialog.current.scrollTop=0;},[record?.requestId,record?.status]);
  const loadReceipt=useCallback(async()=>{
    if(!receiptId||!locationId)return;
    const ticket=++readTicket.current;setRefreshing(true);setError('');
    try{const value=await result(window.erp.receipt(receiptId,locationId));if(ticket===readTicket.current){setDetails(value);setEdits(value.source.items.map(line=>({itemId:line.id,quantityReceived:line.quantityReceived??line.quantityOrdered,pricePurchase:line.pricePurchase,expiryDate:line.expiryDate??'',batchNumber:line.batchNumber??'',discrepancyNotes:line.discrepancyNotes})));}}
    catch(e){if(ticket===readTicket.current)setError((e as Error).message);throw e;}
    finally{if(ticket===readTicket.current){setLoading(false);setRefreshing(false);}}
  },[receiptId,locationId,result]);
  useEffect(()=>{if(initial)return;void loadReceipt().catch(()=>{});return()=>{readTicket.current++;};},[initial,loadReceipt]);
  async function run(action:()=>Promise<void>){setBusy(true);setError('');try{await action();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  function update(id:string,patch:Partial<ReceiptLineEdit>){setCheckedEdits(ids=>{const next=new Set(ids);next.delete(id);return next;});setEdits(rows=>rows.map(row=>row.itemId===id?{...row,...patch}:row));}
  const source=record?.snapshot??details?.source;
  const held=!details?.source.receivingWork?.active&&details?.source.status==='draft'&&details.source.source==='auto_replenishment'&&!!details.source.takenByUserId&&details.source.takenByUserId!==user.id;
  const serverLimit=details?.context.maxReceiptLines??100,withinServerLimit=!details||details.source.items.length<=serverLimit;
  const editComplete=!details||details.source.items.length<=RECEIPT_PAGE_SIZE||details.source.items.every(l=>checkedEdits.has(l.id));
  const categoryReviewed=!!record?.snapshot.receivingWork?.active&&record.snapshot.receivingWork.groups.every(g=>g.ready);
  const reviewComplete=categoryReviewed||!record||record.snapshot.items.length<=RECEIPT_PAGE_SIZE||record.snapshot.items.every(l=>checkedReview.has(l.id));
  const markEdits=(ids:string[])=>setCheckedEdits(old=>new Set([...old,...ids]));
  const markReview=(ids:string[])=>setCheckedReview(old=>new Set([...old,...ids]));
  const canEdit=!details?.source.receivingWork?.active&&withinServerLimit&&!!details?.context.canReceive&&details.context.supportsReviewedEdits&&['draft','ordered','in_transit'].includes(details.source.status)&&!held&&user.twoFactorEnabled;
  return <dialog ref={dialog} className="adjustment-dialog receiving-dialog" aria-labelledby="receiving-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <div className="dialog-heading"><div><div className="step-label">ПРИЙМАННЯ ТОВАРІВ</div><h2 id="receiving-title">{record?.status==='posted'?'Товари прийнято':record?.status==='pending'?'Перевірка результату приймання':record?.status==='review'?'Перевірте збережену накладну':'Накладна на приймання'}</h2></div><DialogCloseButton label="Закрити приймання" disabled={busy} onClose={onClose}/></div>
    {source&&<div className="operation-id">Накладна {source.id} · {statusNames[source.status]??source.status}</div>}
    {error&&<div className="error" role="alert">{error}</div>}
    {loading?<p className="operations-empty muted">Перевіряємо накладну та контур приймання…</p>:!record&&details?<>
      <ReceiptCategoryPanel refreshing={refreshing} refreshError={error} canFinalize={details.context.canReceive} source={details.source} user={user} result={result} onChanged={loadReceipt} onReview={()=>void run(async()=>{setRecord(await result(window.erp.reviewReceiving(details.source.id,details.source.destinationStoreId,details.context.fingerprint)));})}/>
      {!details.source.receivingWork?.active&&!canEdit&&<div className="warning-note">{!details.context.supportsReviewedEdits?'Потрібне оновлення сервера для захищеного приймання у Desktop.':!withinServerLimit?`Сервер підтримує до ${serverLimit} рядків. Велика накладна доступна для перегляду; для редагування й проведення потрібне оновлення API.`:held?'Накладна перебуває в роботі іншого оператора.':!user.twoFactorEnabled?'Для приймання налаштуйте MFA у профілі підприємства.':details.source.status==='received'?'Накладна вже прийнята. Якщо попередня відповідь була втрачена, відкрийте її збережену операцію.':'Приймання вимкнене або накладна закрита. Редагування й проведення недоступні.'}</div>}
      {details.source.receivingWork?.active?null:canEdit?<form onSubmit={event=>{event.preventDefault();if(!editComplete){setError('Підтвердьте перегляд усіх рядків накладної.');return;}void run(async()=>{const next=await result(window.erp.prepareReceiving({receiptId:details.source.id,locationId:details.source.destinationStoreId,fingerprint:details.context.fingerprint,items:edits}));setRecord(next);});}}>
        <div className="receiving-header"><div><small>Постачальник</small><strong>{details.source.supplierName??'Не вказано'}</strong></div><div><small>Локація</small><strong>{details.source.destinationStoreName}</strong></div></div>
        <ReceiptLinePages items={details.source.items} busy={busy} reviewed={checkedEdits} onReview={markEdits}>{rows=>rows.map(({line,index})=>{const edit=editById.get(line.id)!;return <fieldset className="receipt-edit-line" data-line-id={line.id} key={line.id} disabled={busy}><legend>{index+1}. {line.productName}</legend><small className="muted">Замовлено {format(line.quantityOrdered)} {line.unit??'—'}</small><div className="receipt-input-grid">
          <label>Фактично отримано<input aria-label={`Отримано: ${line.productName} · рядок ${index+1}`} value={edit.quantityReceived} onChange={e=>update(line.id,{quantityReceived:e.target.value})} maxLength={11} inputMode="decimal" required /></label>
          <label>Закупівельна ціна, грн<input aria-label={`Ціна: ${line.productName} · рядок ${index+1}`} value={edit.pricePurchase??''} onChange={e=>update(line.id,{pricePurchase:e.target.value===''?null:e.target.value})} maxLength={13} inputMode="decimal" placeholder="Не визначена" /></label>
          <label>Придатний до<input aria-label={`Придатний до: ${line.productName} · рядок ${index+1}`} value={edit.expiryDate} onChange={e=>update(line.id,{expiryDate:e.target.value})} type="date" required /></label>
          <label>Номер партії<input aria-label={`Партія: ${line.productName} · рядок ${index+1}`} value={edit.batchNumber} onChange={e=>update(line.id,{batchNumber:e.target.value})} maxLength={100} /></label>
        </div><label className="receipt-discrepancy">Примітка розбіжності<input aria-label={`Розбіжність: ${line.productName} · рядок ${index+1}`} value={edit.discrepancyNotes??''} onChange={e=>update(line.id,{discrepancyNotes:e.target.value||null})} maxLength={500} /></label></fieldset>;})}</ReceiptLinePages>
        <p className="receipt-note muted">Збереження рядків ще не оприбутковує товар. Після нього перевірте накладну й підтвердьте приймання через MFA.</p>
        <button className="primary" disabled={busy||!editComplete}>{busy?'Зберігаємо й перевіряємо…':'Зберегти рядки й переглянути'}</button>
      </form>:<ReceiptReview source={details.source} />}
      {!details.source.receivingWork?.active&&<button className="text-button reload-receipt" disabled={busy||refreshing} onClick={()=>void loadReceipt().catch(()=>{})}>Оновити накладну</button>}
    </>:record&&<>
      <ReceiptReview source={record.snapshot} busy={busy} reviewed={checkedReview} onReview={!categoryReviewed&&['review','pending'].includes(record.status)?markReview:undefined}/>
      {record.status==='saving'?<><div className="warning-note" role="alert">Збереження рядків не підтверджене. Перед прийманням потрібно звірити їх із сервером. Автоматичного повтору збереження немає.</div><button className="primary" disabled={busy} onClick={()=>void run(async()=>setRecord(await result(window.erp.recoverReceiving(record.requestId))))}>Перевірити збереження рядків</button></>
      :record.status==='posted'?<div className="posted-result" role="status"><strong>Сервер підтвердив приймання</strong><p>Документ: <code>{record.result?.documentId}</code></p><p>{record.result?.receivedAt?new Date(record.result.receivedAt).toLocaleString('uk-UA'):''}</p>{record.result?.replayed&&<p>Відновлено попередній результат. Повторного надходження товарів немає.</p>}<div className="dialog-actions"><button className="primary" onClick={onClose}>Готово</button><button className="text-button archive-result" disabled={busy} onClick={()=>void run(async()=>{await result(window.erp.dismissReceiving(record.requestId));onClose();})}>Прибрати приймання з локального журналу</button></div></div>
      :record.status==='conflict'?<><div className="warning-note" role="alert">{record.message??'Накладна змінилася. Перегляньте її заново.'}</div><button className="secondary" disabled={busy} onClick={()=>void run(async()=>{await result(window.erp.dismissReceiving(record.requestId));onClose();})}>Закрити й оновити накладні</button></>
      :<form onSubmit={event=>{event.preventDefault();if(!reviewComplete){setError('Підтвердьте перегляд усіх збережених рядків накладної.');return;}const proof=code;setCode('');void run(async()=>{const next=await result(window.erp.submitReceiving(record.requestId,proof));setRecord(next);setConfirmed(false);if(next.status==='posted')onPosted();});}}>
        {record.status==='pending'&&<div className="warning-note" role="alert">Сервер міг уже прийняти товари. Перевірка використає первинну підтверджену версію накладної, без нового надходження.</div>}
        <label>Код MFA для приймання<input value={code} onChange={e=>setCode(e.target.value)} autoComplete="one-time-code" maxLength={32} required disabled={busy} /></label>
        <label className="confirmation"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy} />Перевірив товари, кількості, партії та закупівельні ціни.</label>
        <div className="dialog-actions"><button className="primary" disabled={busy||!confirmed||!reviewComplete}>{busy?'Очікуємо підтвердження сервера…':record.status==='pending'?'Перевірити тим самим прийманням':'Провести приймання'}</button>
        {record.status==='review'&&<button className="text-button cancel-draft" type="button" disabled={busy} onClick={()=>void run(async()=>{await result(window.erp.dismissReceiving(record.requestId));onClose();})}>Закрити перегляд без проведення</button>}
      </div></form>}
    </>}
  </dialog>;
}
export function ReceivingOperations({result,refresh,onOpen}:{result:Reader;refresh:number;onOpen:(record:ReceivingOperation)=>void}){
  const [rows,setRows]=useState<ReceivingOperation[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
  useEffect(()=>{let active=true;setRows([]);setError('');setLoading(true);void result(window.erp.receivingOperations()).then(value=>{if(active)setRows(value);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[result,refresh,reload]);
  const names={saving:'Збереження не підтверджено',review:'Очікує підтвердження',pending:'Приймання не підтверджено',conflict:'Потрібен новий перегляд',posted:'Товари прийнято'};
  return <OperationsPanel title="Журнал приймання" error={error} action={<button className="secondary" disabled={loading} onClick={()=>setReload(v=>v+1)}>Оновити приймання</button>}>{loading?<p className="operations-empty muted">Завантажуємо журнал приймання…</p>:!rows.length?<p className="operations-empty muted">Збережених операцій приймання немає.</p>:<div className="table-scroll"><table className="data-table"><thead><tr><th>Постачальник / накладна</th><th>Стан</th><th>Дії</th></tr></thead><tbody>{rows.map(row=><tr key={row.requestId}><td><strong>{row.snapshot.supplierName??'Постачальника не вказано'}</strong><small>{row.receiptId}</small></td><td>{names[row.status]}</td><td><button className="text-button" onClick={()=>onOpen(row)}>Відкрити приймання</button></td></tr>)}</tbody></table></div>}</OperationsPanel>;
}
