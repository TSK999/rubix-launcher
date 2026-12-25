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
  const electron = { app: { getPath: () => '/test-user' }, ipcMain: { handle: (name: string, fn: any) => handlers.set(name, fn) }, screen: {} };
  const sandbox = { module: { exports: {} as any }, process: { platform: 'win32' }, Buffer, __dirname: '/electron', require: (name: string) => {
    if (name === 'electron') return electron;
    if (name === 'node:path') return path;
    if (name === 'node:os') return { freemem: () => 4 * 1024 ** 3, totalmem: () => 16 * 1024 ** 3 };
    if (name === 'node:fs') return { readFileSync: (f: string) => files.get(f) || '{}', writeFileSync: (f: string, text: string) => files.set(f, text), renameSync: (a: string, b: string) => { files.set(b, files.get(a)!); files.delete(a); } };
    if (name === 'node:child_process') return { execFile: (_file: string, args: string[], _options: any, cb: any) => {
      const c = JSON.parse(Buffer.from(args[args.length - 1], 'base64').toString()); calls.push(c);
      cb(null, JSON.stringify(c.action === 'scan' ? { ok: true, processes: c.paths.includes(processPath) ? [{ path: processPath, pid: 1, memory: 1234, window: true, responsive: true, processStartedAt: 100 }] : [] } : { ok: true }));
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
  let listener: (e: any) => void = () => {};
  const wc = { send: (name: string) => sent.push(name) };
  const window = { webContents: wc, isDestroyed: () => false, isMinimized: () => false, show() {}, focus() {}, getNativeWindowHandle: () => { const b = Buffer.alloc(8); b.writeBigUInt64LE(4242n); return b; } };
  const native = { available: true, on: (fn: any) => { listener = fn; }, request: async (cmd: string, args: any) => { requests.push({ cmd, ...args }); return cmd === 'focus' ? { ok: true } : cmd === 'battery' ? { ok: true, dualsense: [{ percent: 70, charging: false, bluetooth: true }] } : { ok: true, running: true }; } };
  const electron = { app: { getPath: () => '/test-user' }, ipcMain: { handle: (name: string, fn: any) => handlers.set(name, fn) }, screen: {} };
  const sandbox = { module: { exports: {} as any }, process: { platform: 'win32' }, Buffer, __dirname: '/electron', require: (name: string) => {
    if (name === 'electron') return electron;
    if (name === 'node:path') return path;
    if (name === 'node:os') return { freemem: () => 4 * 1024 ** 3, totalmem: () => 16 * 1024 ** 3 };
    if (name === 'node:fs') return { readFileSync: () => '{}', writeFileSync() {}, renameSync() {} };
    if (name === 'node:child_process') return { execFile: (_f: string, args: string[], _o: any, cb: any) => {
      const c = JSON.parse(Buffer.from(args[args.length - 1], 'base64').toString());
      cb(null, JSON.stringify(c.action === 'scan' ? { ok: true, processes: [] } : c.action === 'battery' ? { ok: true, controllers: [] } : { ok: true }));
    } };
    throw Error(name);
  } };
  vm.runInNewContext(readFileSync('electron/console-sessions.cjs', 'utf8'), sandbox);
  sandbox.module.exports(() => window, native);
  const invoke = (name: string, payload: any, sender: any = wc) => handlers.get(name)!({ sender }, payload);
  return { invoke, requests, sent, emit: (e: any) => listener(e) };
}

describe('native game services IPC', () => {
  const exe = 'C:\\Games\\Game.exe';
  it('only pauses, measures or changes volume for executables from the scanned library', async () => {
    const f = nativeFixture();
    expect((await f.invoke('console:pause-game', { exePath: exe })).ok).toBe(false);
    expect(f.requests).toHaveLength(0);
    await f.invoke('console:sessions', [{ id: 'g', exePath: exe }]);
    expect((await f.invoke('console:pause-game', { exePath: exe })).ok).toBe(false);
    expect((await f.invoke('console:pause-game', { exePath: 'C:\\Windows\\explorer.exe' })).ok).toBe(false);
    expect((await f.invoke('console:game-status', { exePath: exe }, {})).error).toBe('Untrusted window.');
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
    expect(f.requests).toEqual([{ cmd: 'activate', hwnd: '4242' }]);
    expect((await f.invoke('console:home-watch', 'yes')).ok).toBe(false);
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
