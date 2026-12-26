import { ReadableStream } from 'node:stream/web';
import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
it('reuses on-disk official artwork, deduplicates requests, and refreshes only derivative files', async () => {
  let handler:any; const sender={}; const disk=new Map<string,string>(); const require=createRequire(import.meta.url);
  const bytes=Buffer.from('89504e470d0a1a0a','hex');
  const fetch=vi.fn(async()=>({ok:true,headers:{get:()=> 'image/png'},body:new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}})}));
  const fs={readFile:async(p:string)=>{if(!disk.has(p))throw Error('missing');return disk.get(p);},mkdir:async()=>{},readdir:async()=>[],writeFile:async(p:string,s:string)=>disk.set(p,s),rename:async(a:string,b:string)=>{disk.set(b,disk.get(a)!);disk.delete(a);},stat:async()=>({size:0,mtimeMs:0}),unlink:async(p:string)=>disk.delete(p)};
  const register=()=>{const module={exports:{} as any};vm.runInNewContext(readFileSync('electron/console-artwork.cjs','utf8'),{module,Buffer,AbortSignal:{timeout:()=>undefined},require:(n:string)=>n==='electron'?{app:{getPath:()=>'/profile'},ipcMain:{handle:(_n:string,fn:any)=>handler=fn},net:{fetch}}:n==='node:fs/promises'?fs:require(n)});module.exports(()=>({webContents:sender}));};
  const payload={url:'https://cdn.akamai.steamstatic.com/steam/apps/123/logo.png'};
  register(); const results=await Promise.all([handler({sender},payload),handler({sender},payload)]);
  expect(results[0].ok).toBe(true);expect(results[0].dataUrl).toBe('data:image/png;base64,iVBORw0KGgo=');expect(fetch).toHaveBeenCalledTimes(1);expect(disk.size).toBe(1);
  register();expect((await handler({sender},payload)).ok).toBe(true);expect(fetch).toHaveBeenCalledTimes(1);
  await handler({sender},{...payload,refresh:true});expect(fetch).toHaveBeenCalledTimes(2);
  expect([...disk.keys()][0].replace(/\\/g,"/")).toMatch(/^\/profile\/console-artwork-v1\/[a-f0-9]{64}\.json$/);
});
