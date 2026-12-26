import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
function fixture() {
  const sender = {}; let handler: any; const reads: string[] = []; const require = createRequire(import.meta.url);
  const module = { exports: {} as any };
  const disk = new Map<string,string>();
  const fs = { readFile: async (file: string) => { reads.push(file); if (disk.has(file)) return disk.get(file); if (file.endsWith('.png')) return Buffer.from(file.includes('square') ? 'square' : 'portrait'); throw Error('missing'); },
    readdir: async (file: string) => file.endsWith('librarycache') ? ['123_portrait.png','123_square.png','999_square.png'] : [],
    lstat: async () => ({isFile:()=>true,isSymbolicLink:()=>false,size:100}), stat:async()=>({size:100,mtimeMs:0}), mkdir:async()=>{},writeFile:async(f:string,v:string)=>disk.set(f,v),unlink:async()=>{} };
  vm.runInNewContext(readFileSync('electron/console-artwork-local.cjs','utf8'), {module,Buffer,require:(n:string)=> n==='electron' ? {app:{getPath:()=>'/profile'},ipcMain:{handle:(_n:string,fn:any)=>handler=fn},nativeImage:{createFromBuffer:(b:Buffer)=>({isEmpty:()=>false,getSize:()=>({width:512,height:b.toString()==='square'?512:900}),toDataURL:()=> 'data:image/png;base64,AAAA'})}} : n==='node:fs/promises' ? fs : n==='./console-steam-paths.cjs' ? async()=>[{appId:123,title:'Custom Game',root:'/steam'}] : require(n)});
  module.exports(()=>({webContents:sender}));
  return {call:(p:unknown,s=sender)=>handler({sender:s},p),reads,disk};
}
it('discovers real squares, rejects portrait images, and uses a bounded derivative cache',async()=>{
  const f=fixture();const result=await f.call({title:'Custom Game',steamAppId:123});
  expect(result).toMatchObject({ok:true,dataUrl:'data:image/png;base64,AAAA'});
  expect(f.reads.some(p=>p.endsWith('123_portrait.png'))).toBe(true);expect(f.reads.some(p=>p.endsWith('123_square.png'))).toBe(true);
  expect(f.reads.some(p=>p.endsWith('999_square.png'))).toBe(false);
  expect([...f.disk.keys()][0].replace(/\\/g,"/")).toMatch(/^\/profile\/console-square-v1\/[a-f0-9]{64}\.json$/);
});
it('matches custom titles exactly and rejects unknown matches and other windows',async()=>{
  const f=fixture();expect((await f.call({title:'custom game'})).ok).toBe(true);
  expect((await f.call({title:'Different game'})).ok).toBe(false);
  const previous=f.reads.length;expect((await f.call({title:'Custom Game'},{})).ok).toBe(false);expect(f.reads).toHaveLength(previous);
});
