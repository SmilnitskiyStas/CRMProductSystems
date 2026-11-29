import type {ReactNode} from 'react';

export function OperationsPanel({title,error,action,children}:{title:string;error?:string;action?:ReactNode;children:ReactNode}){
  return <section className="panel operations-panel">
    <div className="table-heading"><h2>{title}</h2>{action}</div>
    {error&&<div className="error" role="alert">{error}</div>}
    {children}
  </section>;
}

export function TablePagination({page,totalPages,totalCount,disabled=false,onPageChange,previousLabel='Попередня',nextLabel='Наступна'}:{
  page:number;totalPages:number;totalCount?:number;disabled?:boolean;onPageChange:(page:number)=>void;previousLabel?:string;nextLabel?:string;
}){
  return <div className="pagination data-pagination">
    <span className="pagination-summary">{totalCount===0?'Немає результатів':totalCount===undefined?'Сторінки результатів':`Усього: ${totalCount}`}</span>
    <div className="pagination-actions">
      <button type="button" className="secondary" disabled={disabled||page<=1} onClick={()=>onPageChange(page-1)}>{previousLabel}</button>
      <span aria-live="polite">{page} / {Math.max(1,totalPages)}</span>
      <button type="button" className="secondary" disabled={disabled||page>=totalPages} onClick={()=>onPageChange(page+1)}>{nextLabel}</button>
    </div>
  </div>;
}
