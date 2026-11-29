import {expect,type ElectronApplication,type Page} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';

const screenshotRoot=resolve(process.env.AGRU_LAYOUT_SCREENSHOTS??'../.build-check-release/desktop-design-consistency/screens');
export async function checkToolbarLayout(app:ElectronApplication,page:Page,name:string){
  await expect(page.locator('.filters').first()).toBeVisible();
  for(const width of [1440,1024]){
    await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,width===1024?720:960),width);
    await expect.poll(()=>page.evaluate(()=>{
      const issues:string[]=[];
      if(document.documentElement.scrollWidth>document.documentElement.clientWidth)issues.push('Page overflows horizontally');
      for(const bar of document.querySelectorAll<HTMLElement>('.filters')){
        const controls=[...bar.querySelectorAll<HTMLElement>('input:not([type=checkbox]),select,button')].filter(el=>el.getBoundingClientRect().height>0);
        const bounds=bar.getBoundingClientRect();
        for(const control of controls){
          const r=control.getBoundingClientRect(),label=control.getAttribute('aria-label')??control.textContent??control.tagName;
          if(r.height<40||r.height>44)issues.push(`${label}: inconsistent control height ${r.height}`);
          if(r.left<bounds.left-1||r.right>bounds.right+1)issues.push(`${label}: outside toolbar`);
        }
        for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++){
          const a=controls[i].getBoundingClientRect(),b=controls[j].getBoundingClientRect();
          if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)issues.push('Toolbar controls overlap');
        }
        for(const form of bar.querySelectorAll<HTMLFormElement>('form')){
          const controls=[...form.querySelectorAll<HTMLElement>('input,button')];
          if(controls.length>1&&controls.some(el=>Math.abs(el.getBoundingClientRect().top-controls[0].getBoundingClientRect().top)>1))issues.push('Search button is detached from its input');
        }
      }
      for(const cell of document.querySelectorAll('td')){
        const actions=[...cell.querySelectorAll<HTMLElement>(':scope > .text-button')];
        for(let i=1;i<actions.length;i++){
          const a=actions[i-1].getBoundingClientRect(),b=actions[i].getBoundingClientRect();
          if(Math.abs(a.top-b.top)<1&&b.left-a.right<8)issues.push('Adjacent table actions have no spacing');
        }
      }
      for(const table of document.querySelectorAll('table')){
        if(!table.classList.contains('data-table'))issues.push('Table does not use the shared appearance');
        for(const cell of table.querySelectorAll('th,td')){
          const style=getComputedStyle(cell);
          if(style.paddingLeft!=='20px'||style.paddingRight!=='20px'||style.fontSize!=='12px')issues.push('Table cell uses different spacing or type size');
        }
      }
      return issues;
    })).toEqual([]);
    await mkdir(screenshotRoot,{recursive:true});
    await page.screenshot({path:resolve(screenshotRoot,`${name}-${width}.png`),fullPage:true});
  }
}

export async function checkDialogClose(app:ElectronApplication,page:Page,name:string,label='Закрити'){
  const dialog=page.locator('dialog[open]');await expect(dialog).toBeVisible();
  const close=dialog.getByRole('button',{name:label,exact:true});
  await expect(close).toHaveAttribute('type','button');
  await expect(close).toHaveAttribute('title','Закрити');
  await expect(close.locator('svg')).toHaveCount(1);
  for(const width of [1440,1024]){
    await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,width===1024?720:960),width);
    await dialog.evaluate(el=>{el.scrollTop=0;});
    await expect(close).toBeVisible();
    expect(await dialog.locator('button.primary,button.secondary').evaluateAll(buttons=>buttons.filter(button=>{
      const r=button.getBoundingClientRect(),box=button.closest('dialog')!.getBoundingClientRect();
      return r.height>0&&(button.textContent??'').length<65&&r.width>box.width*.9;
    }).map(button=>button.textContent))).toEqual([]);
    expect(await close.evaluate(el=>{const b=el.getBoundingClientRect(),h=el.closest('.dialog-heading')!.getBoundingClientRect();return b.width>=40&&b.height>=40&&b.top>=h.top-1&&b.right<=h.right+1;})).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
    await mkdir(screenshotRoot,{recursive:true});
    await page.screenshot({path:resolve(screenshotRoot,`${name}-dialog-${width}.png`)});
  }
  await close.focus();await expect(close).toBeFocused();await close.press('Enter');
  await expect(dialog).toHaveCount(0);
}
