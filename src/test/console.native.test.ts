import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resumeMethod } from '@/console/sessions';
import vm from 'node:vm';
import path from 'node:path';
function fixture() {
  const handlers = new Map<string, (...args: any[]) => any>();
  const files = new Map<string, string>();
  const calls: any[] = [];
  const wc = {};
  const window = { webContents: wc };
  const processPath = 'C:\\Games\\Game.exe';
  const script = readFileSync('electron/console-sessions.cjs', 'utf8');
  const electron = { app: { getPath: () => '/test-user' }, ipcMain: { handle: (name: string, fn: any) => handlers.set(name, fn) }, screen: { getDisplayMatching: () => ({id:1,size:{width:1280,height:720},workArea:{x:0,y:0,width:1280,height:720}}) }, desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: { isEmpty: () => false, toJPEG: () => Buffer.from('frame') } }] } };
  const sandbox = { module: { exports: {} as any }, process: { platform: 'win32' }, Buffer, setTimeout, setInterval: () => ({ unref() {} }), clearInterval() {}, __dirname: '/electron', require: (name: string) => {
    if (name === './console-steam-paths.cjs') return async () => [{ appId: 123, directory: 'C:\\Games' }];
    if (name === 'electron') return electron;
    if (name === 'node:path') return path;
    if (name === 'node:os') return { freemem: () => 4 * 1024 ** 3, totalmem: () => 16 * 1024 ** 3 };
    if (name === 'node:fs') return { readFileSync: (f: string) => f.endsWith('.ps1') ? readFileSync('electron/console-windows.ps1', 'utf8') : files.get(f) || '{}', writeFileSync: (f: string, text: string) => files.set(f, text), renameSync: (a: string, b: string) => { files.set(b, files.get(a)!); files.delete(a); } };
    if (name === 'node:child_process') return { execFile: (_file: string, args: string[], _options: any, cb: any) => {
      if (_file === 'reg.exe') { cb(null, ''); return; }
      const source = Buffer.from(args[args.length - 1], 'base64').toString('utf16le');
      expect(source).not.toContain('param([string]$Config)');
      expect(source).toContain('$Config = $env:RUBIX_SCAN_CONFIG');
      const c = JSON.parse(Buffer.from(_options.env.RUBIX_SCAN_CONFIG, 'base64').toString()); calls.push(c);
      cb(null, JSON.stringify(c.action === 'scan' ? { ok: true, processes: (c.paths.includes(processPath) || c.paths.includes('C:\\Games')) ? [{ path: processPath, pid: 1, memory: 1234, window: true, responsive: true, processStartedAt: 100 }] : [] } : { ok: true }));
    } };
    throw Error(name);
  } };
  vm.runInNewContext(script, sandbox);
  sandbox.module.exports(() => window);
  const invoke = (name: string, payload: any, sender = wc) => handlers.get(name)!({ sender }, payload);
  return { invoke, files, calls, processPath };
}
describe('safe native session IPC', () => {
  it('refocuses Steam through its launcher rather than treating its URI as an executable', () => {
    expect(resumeMethod({ path: 'steam://rungameid/123' }, false)).toBe('launcher');
    expect(resumeMethod({ path: 'C:\\Games\\Game.exe' }, true)).toBe('native');
    expect(resumeMethod({ path: 'C:\\Games\\Game.exe' }, false)).toBe('unsupported');
  });
  it('records running sessions persistently but rechecks the current process list', async () => {
    const f = fixture();
    const result = await f.invoke('console:sessions', [{ id: 'game', exePath: f.processPath }]);
    expect(result.sessions[0].running).toBe(true);
    expect(result.sessions[0].responsive).toBe(true);
    expect(result.sessions[0].pid).toBe(1);
    expect(result.freeMem).toBe(4 * 1024 ** 3);
    expect(f.files.size).toBe(1);
    const closed = await f.invoke('console:sessions', [{ id: 'game', exePath: 'C:\\Games\\Other.exe' }]);
    expect(closed.sessions[0].running).toBe(false);
    expect(closed.sessions[0].lastSeenAt).toBe(result.sessions[0].lastSeenAt);
  });
  it('maps Steam URI sessions to an actual process executable for native resume', async () => {
    const f = fixture();
    const result = await f.invoke('console:sessions', [{ id: 'steam', exePath: 'steam://rungameid/123', steamAppId: 123 }]);
    expect(result.sessions[0]).toMatchObject({ running: true, supported: true, exePath: f.processPath });
    expect((await f.invoke('console:resume-game', { exePath: result.sessions[0].exePath })).ok).toBe(true);
  });
  it('keeps an 85-game scan payload out of the Windows command line', async () => {
    const f = fixture(); const games = Array.from({length:85},(_,i)=>({id:`g${i}`,exePath:`C:\\Games\\A long game directory number ${i}\\Game.exe`}));
    const result=await f.invoke('console:sessions',games); expect(result.ok).toBe(true);
    expect(f.calls[0].paths).toHaveLength(85);
  });
  it('rejects process actions outside the checked library', async () => {
    const f = fixture();
    expect((await f.invoke('console:close-game', { exePath: f.processPath })).ok).toBe(false);
    expect(f.calls).toHaveLength(0);
  });
  it('returns to a known game without suspension or generic command execution', async () => {
    const f = fixture();
    await f.invoke('console:sessions', [{ id: 'game', exePath: f.processPath }]);
    expect((await f.invoke('console:resume-game', { exePath: f.processPath })).ok).toBe(true);
    expect(f.calls.map(c => c.action)).toEqual(['scan', 'resume']);
  });
  it('rejects other renderer windows and network executable paths', async () => {
    const f = fixture();
    expect((await f.invoke('console:sessions', [], {})).ok).toBe(false);
    await f.invoke('console:sessions', [{ id: 'game', exePath: '\\\\server\\share\\Game.exe' }]);
    expect(f.calls[0].paths).toEqual([]);
  });
});

import { inputIsolation, pauseState, stepVolume } from '@/console/native';
import { loudnessGain } from '@/console/sfx';

function nativeFixture() {
  const handlers = new Map<string, (...args: any[]) => any>();
  const requests: any[] = [];
  const sent: string[] = [];
  const geometry: string[] = [];
  let listener: (e: any) => void = () => {};
  const wc = { send: (name: string) => sent.push(name) };
  const window = { webContents: wc, isDestroyed: () => false, isFocused: () => false, isMinimized: () => false, show() { geometry.push("show"); }, focus() { geometry.push("focus"); }, getBounds: () => ({x:0,y:0,width:1280,height:720}), isFullScreen: () => true, isMaximized: () => false, setFullScreen: (v: boolean) => geometry.push(`fullscreen:${v}`), setBounds: () => geometry.push("bounds"), setAlwaysOnTop: (v: boolean) => geometry.push(`top:${v}`), getNativeWindowHandle: () => { const b = Buffer.alloc(8); b.writeBigUInt64LE(4242n); return b; } };
  const native = { available: true, on: (fn: any) => { listener = fn; }, request: async (cmd: string, args: any) => { requests.push({ cmd, ...args }); return cmd === 'focus' ? { ok: true } : cmd === 'battery' ? { ok: true, dualsense: [{ percent: 70, charging: false, bluetooth: true }] } : { ok: true, running: true }; } };
  const electron = { app: { getPath: () => '/test-user' }, ipcMain: { handle: (name: string, fn: any) => handlers.set(name, fn) }, screen: { getDisplayMatching: () => ({id:1,size:{width:1280,height:720},workArea:{x:0,y:0,width:1280,height:720}}) }, desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: { isEmpty: () => false, toJPEG: () => Buffer.from('frame') } }] } };
  const sandbox = { module: { exports: {} as any }, process: { platform: 'win32' }, Buffer, setTimeout, setInterval: () => ({ unref() {} }), clearInterval() {}, __dirname: '/electron', require: (name: string) => {
    if (name === './console-steam-paths.cjs') return async () => [{ appId: 123, directory: 'C:\\Games' }];
    if (name === 'electron') return electron;
    if (name === 'node:path') return path;
    if (name === 'node:os') return { freemem: () => 4 * 1024 ** 3, totalmem: () => 16 * 1024 ** 3 };
    if (name === 'node:fs') return { readFileSync: (f: string) => f.endsWith('.ps1') ? readFileSync('electron/console-windows.ps1', 'utf8') : '{}', writeFileSync() {}, renameSync() {} };
    if (name === 'node:child_process') return { execFile: (_f: string, args: string[], _o: any, cb: any) => {
      const source = Buffer.from(args[args.length - 1], 'base64').toString('utf16le');
      expect(source).not.toContain('param([string]$Config)');
      expect(source).toContain('$Config = $env:RUBIX_SCAN_CONFIG');
      const c = JSON.parse(Buffer.from(_o.env.RUBIX_SCAN_CONFIG, 'base64').toString());
      cb(null, JSON.stringify(c.action === 'scan' ? { ok: true, processes: c.paths.includes('C:\\Games\\Game.exe') ? [{path:'C:\\Games\\Game.exe',pid:1,window:true,responsive:true}] : [] } : c.action === 'battery' ? { ok: true, controllers: [] } : { ok: true }));
    } };
    throw Error(name);
  } };
  vm.runInNewContext(readFileSync('electron/console-sessions.cjs', 'utf8'), sandbox);
  sandbox.module.exports(() => window, native);
  const invoke = (name: string, payload: any, sender: any = wc) => handlers.get(name)!({ sender }, payload);
  return { invoke, requests, sent, geometry, emit: (e: any) => listener(e) };
}

describe('native game services IPC', () => {
  const exe = 'C:\\Games\\Game.exe';
  it('rejects pause unconditionally and rejects status calls from another window', async () => {
    const f = nativeFixture();
    expect((await f.invoke('console:pause-game', { exePath: exe })).ok).toBe(false);
    expect(f.requests).toHaveLength(0);
    await f.invoke('console:sessions', [{ id: 'g', exePath: exe }]);
    expect((await f.invoke('console:pause-game', { exePath: exe })).ok).toBe(false);
    expect((await f.invoke('console:pause-game', { exePath: 'C:\\Windows\\explorer.exe' })).ok).toBe(false);
    expect((await f.invoke('console:game-status', { exePath: exe }, {})).error).toBe('Untrusted window.');
    expect((await f.invoke('console:game-volume', {exePath:'C:\\Other\\Game.exe',value:.5})).ok).toBe(false);
    expect(f.requests).toEqual([]);
  });
  it('rejects out-of-range volumes and forwards valid ones', async () => {
    const f = nativeFixture();
    await f.invoke('console:sessions', [{ id: 'g', exePath: exe }]);
    expect((await f.invoke('console:game-volume', { exePath: exe, value: 1.5 })).ok).toBe(false);
    expect((await f.invoke('console:game-volume', { exePath: exe, value: Number.NaN })).ok).toBe(false);
    await f.invoke('console:game-volume', { exePath: exe, value: 0.4 });
    expect(f.requests).toEqual([{ cmd: 'volume', value: 0.4, path: exe }]);
  });
  it('un-pauses before closing and resumes through the helper first', async () => {
    const f = nativeFixture();
    await f.invoke('console:sessions', [{ id: 'g', exePath: exe }]);
    await f.invoke('console:close-game', { exePath: exe });
    expect((await f.invoke('console:resume-game', { exePath: exe })).ok).toBe(true);
    expect(f.requests.map(r => r.cmd)).toEqual(['unpause', 'focus']);
  });
  it('opens the Control Centre on a Home button event and ignores other events', async () => {
    const f = nativeFixture();
    f.emit({ event: 'other' });
    expect(f.sent).toEqual([]);
    f.emit({ event: 'home', source: 'dualsense' });
    expect(f.sent).toEqual(['console:overlay-shortcut']);
    expect((await f.invoke('console:game-volume', {exePath:'C:\\Other\\Game.exe',value:.5})).ok).toBe(false);
    expect(f.requests).toEqual([]);
    expect((await f.invoke('console:home-watch', 'yes')).ok).toBe(false);
  });
  it('captures the game, then covers the whole screen without a window frame, and never navigates Home on PS', async () => {
    const f = nativeFixture(); await f.invoke('console:sessions', [{id:'g',exePath:exe}]);
    f.emit({event:'home'});
    f.emit({event:'home'}); // the same press reported twice while the frame is being taken
    expect(f.geometry).toEqual([]); // nothing covers the game before its frame exists
    await new Promise(r => setTimeout(r, 0));
    expect(f.geometry).toEqual(['top:true','show','focus']); // already fullscreen: no resize, no strip
    expect(f.sent).toEqual(['console:live-games','console:overlay-frame','console:overlay-shortcut']);
    f.emit({event:'home'}); expect(f.geometry.filter(x=>x==='show')).toHaveLength(1);
    expect(f.sent).toEqual(['console:live-games','console:overlay-frame','console:overlay-shortcut','console:overlay-shortcut']);
    await f.invoke('console:overlay-mode',false);
    expect(f.geometry.slice(-1)).toEqual(['top:false']);
  });
  it('adds DualSense battery readings to the controller list', async () => {
    const f = nativeFixture();
    expect((await f.invoke('console:controller-battery', undefined)).dualsense).toEqual([{ percent: 70, charging: false, bluetooth: true }]);
  });
  it('keeps working without a native service', async () => {
    const f = fixture();
    await f.invoke('console:sessions', [{ id: 'game', exePath: f.processPath }]);
    expect((await f.invoke('console:pause-game', { exePath: f.processPath })).error).toBe("Use the game's own pause menu. Process suspension is disabled.");
  });
});

describe('Control Centre game rules', () => {
  it('never offers pause for a protected or stopped game', () => {
    expect(pauseState(undefined).action).toBeNull();
    expect(pauseState({ ok: true, running: true, pauseSupported: false, pauseReason: 'This game ships with anti-cheat protection, so it is never paused.' })).toEqual({ action: null, text: 'This game ships with anti-cheat protection, so it is never paused.' });
    expect(pauseState({ ok: true, running: true, pauseSupported: true }).action).toBe('pause');
    expect(pauseState({ ok: true, running: true, paused: true }).action).toBe('resume');
  });
  it('never claims verified input isolation', () => {
    expect(inputIsolation({ ok: true, running: true })).toMatch(/may still receive/);
    expect(inputIsolation({ ok: true, running: true, paused: true })).toMatch(/isolation is not verified/);
  });
  it('steps game volume in tenths within 0–1', () => {
    expect(stepVolume(0.95, 1)).toBe(1);
    expect(stepVolume(0.05, -1)).toBe(0);
    expect(stepVolume(0.5, 1)).toBe(0.6);
  });
  it('evens out interface cue loudness within fixed bounds', () => {
    expect(loudnessGain(220)).toBeGreaterThan(loudnessGain(880));
    expect(loudnessGain(20)).toBe(1.5);
    expect(loudnessGain(20000)).toBe(0.7);
  });
});

it("recognizes the last record in a full 5,000-game library",async()=>{
  const f=fixture();
  const games=Array.from({length:5000},(_,i)=>({id:String(i),exePath:i===4999?f.processPath:""}));
  const result=await f.invoke("console:sessions",games);
  expect(result.ok).toBe(true);
  expect(result.sessions.find((g:{id:string})=>g.id==="4999").running).toBe(true);
});
