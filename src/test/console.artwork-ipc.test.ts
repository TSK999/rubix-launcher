import { expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
it('only the main window can request official Steam assets', async () => {
  let handler:any; const sender={}; const fetch=vi.fn();
  const module={exports:{} as any}; const require=createRequire(import.meta.url);
  vm.runInNewContext(readFileSync('electron/console-artwork.cjs','utf8'), {module,Buffer,AbortSignal,require:(name:string) => name==='electron' ? {app:{},ipcMain:{handle:(_n:string,fn:any)=>handler=fn},net:{fetch}} : require(name)});
  module.exports(()=>({webContents:sender}));
  const url='https://cdn.akamai.steamstatic.com/steam/apps/123/logo.png';
  expect(module.exports.validUrl(url)).toBe(true);
  expect(module.exports.validUrl('https://cdn.akamai.steamstatic.com/steam/apps/123/../../secret')).toBe(false);
  expect((await handler({sender:{}},{url})).ok).toBe(false);
  expect((await handler({sender},{url:'file:///private'})).ok).toBe(false);
  expect((await handler({sender},{url,refresh:'yes'})).ok).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});
