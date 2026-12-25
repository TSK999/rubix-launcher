import { describe, expect, it } from 'vitest';
import vm from 'node:vm';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { once } from 'node:events';
describe('authenticated loopback Player transport (not Windows)', () => {
  it('authenticates, delivers an actual command and forwards its exact ACK, then reports disconnect', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'rubix-ipc-'));
    const user = '11111111-1111-4111-8111-111111111111', device = '22222222-2222-4222-8222-222222222222', token = 'a'.repeat(64);
    let client: net.Socket | undefined;
    const server = net.createServer(socket => {
      client = socket; let buffer = '';
      socket.on('data', data => { buffer += data.toString(); let n;
        while ((n = buffer.indexOf('\n')) >= 0) {
          const event = JSON.parse(buffer.slice(0, n)); buffer = buffer.slice(n + 1);
          if (event.type === 'auth') {
            if (event.token !== token || event.userId !== user) return socket.destroy();
            socket.write(JSON.stringify({type:'ready',deviceId:device})+'\n');
          } else if (event.type === 'player_command') socket.write(JSON.stringify({type:'player_ack',payload:{version:1,commandId:event.payload.id,sourceDeviceId:device,targetDeviceId:event.payload.sourceDeviceId,ok:true}})+'\n');
        }
      });
    });
    server.listen(0, '127.0.0.1'); await once(server,'listening');
    mkdirSync(path.join(root,'.local/share/Rubix/Connect'),{recursive:true});
    writeFileSync(path.join(root,'.local/share/Rubix/Connect/player.json'),JSON.stringify({userId:user,port:(server.address() as net.AddressInfo).port,token}));
    const handlers = new Map<string, any>(); const wc = {}; const events: any[] = []; let resolveEvent: (()=>void) | undefined;
    const window = {isDestroyed:()=>false,webContents:{...wc,send:(_name:string,event:any)=>{events.push(event);resolveEvent?.();}}};
    const sandbox = {module:{exports:{} as any},Buffer,setTimeout,clearTimeout,process:{platform:'linux'},require:(name:string)=>name==='electron'?{app:{getPath:()=>root,on(){}},ipcMain:{handle:(n:string,fn:any)=>handlers.set(n,fn)}}: name==='node:net'?net:name==='node:fs'?fs:name==='node:path'?path:null};
    vm.runInNewContext(readFileSync('electron/player-connect.cjs','utf8'),sandbox); sandbox.module.exports(()=>window);
    const invoke = (n:string,p:any,sender: unknown=window.webContents)=>handlers.get(n)({sender},p);
    try {
      expect((await invoke('console:player-local-connect',user,{})).ok).toBe(false);
      expect((await invoke('console:player-local-connect',user)).deviceId).toBe(device);
      const event = new Promise<void>(resolve=>{resolveEvent=resolve;});
      expect(invoke('console:player-local-send',{version:1,id:'command-1',sourceDeviceId:user,type:'pause'}).ok).toBe(true);
      await event;
      expect(events[0]).toMatchObject({type:'player_ack',payload:{commandId:'command-1',sourceDeviceId:device,targetDeviceId:user,ok:true}});
      const disconnected = new Promise<void>(resolve=>{resolveEvent=resolve;}); client!.destroy(); await disconnected;
      expect(events.at(-1).type).toBe('offline');
      expect(invoke('console:player-local-send',{version:1}).ok).toBe(false);
    } finally { await invoke('console:player-local-disconnect',null); client?.destroy(); server.close(); rmSync(root,{recursive:true,force:true}); }
  });
});
