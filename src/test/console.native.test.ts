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
    if (name === 'node:fs') return { readFileSync: (f: string) => files.get(f) || '{}', writeFileSync: (f: string, text: string) => files.set(f, text) };
    if (name === 'node:child_process') return { execFile: (_file: string, args: string[], _options: any, cb: any) => {
      const c = JSON.parse(Buffer.from(args[args.length - 1], 'base64').toString()); calls.push(c);
      cb(null, JSON.stringify(c.action === 'scan' ? { ok: true, processes: c.paths.includes(processPath) ? [{ path: processPath, pid: 1, memory: 1234, window: true }] : [] } : { ok: true }));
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
