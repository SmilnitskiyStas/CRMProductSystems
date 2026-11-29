/** Shared close control; callers retain their existing busy and dismissal rules. */
export function DialogCloseButton({onClose,disabled=false,label='Закрити'}:{onClose:()=>void;disabled?:boolean;label?:string}){
  return <button type="button" className="dialog-close" aria-label={label} title="Закрити" disabled={disabled} onClick={onClose}>
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
  </button>;
}
