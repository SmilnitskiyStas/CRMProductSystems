import {OperationsPanel} from './DataPresentation';
import {DialogCloseButton} from './DialogCloseButton';
import { useEffect, useRef, useState } from 'react';
import type { Adjustment, Batch, Result } from './shared/contracts';
type Reader=<T>(promise:Promise<Result<T>>)=>Promise<T>;
export function AdjustmentDialog({batch,initial,result,onClose,onPosted}:{batch?:Batch;initial?:Adjustment;result:Reader;onClose:()=>void;onPosted:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [record,setRecord]=useState(initial);const [quantity,setQuantity]=useState('');const [reason,setReason]=useState('');
  const [code,setCode]=useState('');const [confirmed,setConfirmed]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close();},[]);
  async function run(action:()=>Promise<void>){setBusy(true);setError('');try{await action();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function submit(){if(!record||!confirmed)return;const proof=code;setCode('');await run(async()=>{
    const response=await result(window.erp.submitAdjustment(record.requestId,proof));setRecord(response);setConfirmed(false);if(response.status==='posted')onPosted();
  });}
  return <dialog ref={dialog} className="adjustment-dialog" aria-labelledby="adjustment-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <div className="dialog-heading"><div><div className="step-label">СКЛАДСЬКИЙ ОБЛІК</div><h2 id="adjustment-title">{record?.status==='posted'?'Коригування проведено':record?.status==='pending'?'Перевірка результату':'Коригування залишку'}</h2></div><DialogCloseButton label="Закрити коригування" disabled={busy} onClose={onClose}/></div>
    {error&&<div className="error" role="alert">{error}</div>}
    {!record&&batch?<form onSubmit={event=>{event.preventDefault();void run(async()=>setRecord(await result(window.erp.prepareAdjustment({locationId:batch.storeId,batchId:batch.id,quantity,reason}))));}}>
      <p><strong>{batch.productName}</strong><small className="dialog-detail">Партія {batch.batchNumber??'без номера'} · залишок буде повторно перевірено перед підтвердженням.</small></p>
      <label>Фактична кількість<input value={quantity} onChange={e=>setQuantity(e.target.value)} inputMode="decimal" maxLength={11} required autoFocus disabled={busy} placeholder="0,00" /></label>
      <label>Причина коригування<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} required disabled={busy} placeholder="Результат фактичного перерахунку партії" /></label>
      <p className="muted dialog-detail">Коригування змінює кількість. Температурне блокування партії зберігається.</p>
      <button className="primary" disabled={busy}>{busy?'Перевіряємо…':'Перевірити й підготувати'}</button>
    </form>:record&&<>
      <div className="adjustment-summary"><strong>{record.productName}</strong><span className="muted">Партія {record.batchNumber??'без номера'}</span>
        <div className="count-comparison"><div><small>До коригування</small><b>{record.expectedQuantity.replace('.',',')}</b></div><span>→</span><div><small>Фактична кількість</small><b>{record.quantity.replace('.',',')}</b></div><div><small>Зміна</small><b>{record.delta.replace('.',',')}</b></div></div>
        <p>{record.reason}</p><small className="operation-id">Операція {record.requestId}</small>
      </div>
      {record.status==='posted'?<div className="posted-result" role="status"><strong>Сервер підтвердив проведення</strong><p>Документ: <code>{record.receipt?.documentId}</code></p><p>{record.receipt?.postedAt?new Date(record.receipt.postedAt).toLocaleString('uk-UA'):''}</p>{record.receipt?.replayed&&<p>Відновлено результат попереднього запиту. Друге проведення не створювалось.</p>}<div className="dialog-actions"><button className="primary" disabled={busy} onClick={onClose}>Готово</button><button className="text-button archive-result" disabled={busy} onClick={()=>void run(async()=>{await result(window.erp.dismissAdjustment(record.requestId));onClose();})}>Прибрати з локального журналу</button></div></div>
      :record.status==='conflict'?<><div className="warning-note" role="alert">{record.message??'Залишок змінився. Оновіть дані й підготуйте нове коригування.'}</div><button className="secondary" disabled={busy} onClick={()=>void run(async()=>{await result(window.erp.dismissAdjustment(record.requestId));onClose();})}>Закрити й оновити залишки</button></>
      :<form onSubmit={event=>{event.preventDefault();void submit();}}>
        {record.status==='pending'&&<div className="warning-note" role="alert">Результат не підтверджено. Сервер міг уже провести операцію. Повторна перевірка використає той самий номер і параметри; нове коригування для цієї партії заблоковане.</div>}
        {record.status==='draft'&&record.message&&<div className="warning-note">{record.message}</div>}
        <label>Код MFA для підтвердження<input value={code} onChange={e=>setCode(e.target.value)} autoComplete="one-time-code" maxLength={32} required disabled={busy} /></label>
        <label className="confirmation"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy} />Підтверджую причину та фактичну кількість цієї партії.</label>
        <div className="dialog-actions"><button className="primary" disabled={busy||!confirmed}>{busy?'Очікуємо відповідь сервера…':record.status==='pending'?'Перевірити тим самим запитом':'Провести коригування'}</button>
        {record.status==='draft'&&<button className="text-button cancel-draft" type="button" disabled={busy} onClick={()=>void run(async()=>{await result(window.erp.dismissAdjustment(record.requestId));onClose();})}>Скасувати чернетку</button>}
      </div></form>}
    </>}
  </dialog>;
}
export function AdjustmentList({result,onOpen,refresh}:{result:Reader;onOpen:(record:Adjustment)=>void;refresh:number}){
  const [rows,setRows]=useState<Adjustment[]>([]);const [error,setError]=useState('');const [loading,setLoading]=useState(true);const [reload,setReload]=useState(0);
  useEffect(()=>{let active=true;setRows([]);setLoading(true);setError('');void result(window.erp.adjustments()).then(value=>{if(active)setRows(value);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[result,refresh,reload]);
  const labels={draft:'Чернетка',pending:'Результат не підтверджено',conflict:'Потрібен новий перерахунок',posted:'Проведено'};
  return <OperationsPanel title="Журнал коригувань" error={error} action={<button className="secondary" disabled={loading} onClick={()=>setReload(r=>r+1)}>Оновити операції</button>}>
    {loading?<p className="operations-empty">Завантажуємо захищений журнал…</p>:!rows.length?<p className="operations-empty muted">Збережених коригувань для цього облікового запису немає.</p>:<div className="table-scroll"><table className="data-table"><thead><tr><th>Товар / операція</th><th>Кількість</th><th>Стан</th><th>Дії</th></tr></thead><tbody>{rows.map(row=><tr key={row.requestId}><td><strong>{row.productName}</strong><small>{row.requestId}</small></td><td>{row.expectedQuantity.replace('.',',')} → {row.quantity.replace('.',',')}</td><td>{labels[row.status]}</td><td><button className="text-button" onClick={()=>onOpen(row)}>Відкрити</button></td></tr>)}</tbody></table></div>}
    <p className="operations-footnote muted">Непідтверджені запити зберігаються після перезапуску. Автоматичних повторних проведень немає.</p>
  </OperationsPanel>;
}
