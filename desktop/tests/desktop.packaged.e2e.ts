import { _electron, expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
test('Windows packaged executable starts isolated renderer and rejects development HTTP overrides',async()=>{
  const env:Record<string,string>=Object.fromEntries(Object.entries(process.env).filter((e):e is [string,string]=>typeof e[1]==='string'));
  env.AGRU_DESKTOP_ALLOW_LOCAL_HTTP='1';delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
  const profile=await mkdtemp(resolve(tmpdir(),'agru-packaged-check-'));
  const app=await _electron.launch({executablePath:resolve('release/win-unpacked/AgruSystems ERP.exe'),args:['--user-data-dir='+profile],env});
  try{
    const page=await app.firstWindow();
    expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(profile);
    expect(await app.evaluate(({app})=>app.isPackaged)).toBe(true);
    const globals=await page.evaluate(()=>({node:typeof (window as any).require,process:typeof (window as any).process,rawIpc:typeof (window.erp as any).invoke}));
    expect(globals).toEqual({node:'undefined',process:'undefined',rawIpc:'undefined'});
    const state=await page.evaluate(()=>window.erp.state());expect(state.ok).toBe(true);if(state.ok){expect(state.data.localDevelopment).toBe(false);expect(state.data.user).toBe(null);}
    const field=page.getByLabel('Адреса API-сервера');
    if(!await field.isVisible())await page.getByRole('button',{name:'Змінити',exact:true}).click();
    await field.fill('http://localhost:5115');await page.getByRole('button',{name:'Зберегти підключення'}).click();
    await expect(page.getByRole('alert')).toContainText('Потрібна HTTPS-адреса');
    expect(await page.evaluate(()=>window.open('https://example.invalid'))).toBe(null);
  }finally{await app.close();if(profile.startsWith(resolve(tmpdir(),'agru-packaged-check-')))await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
