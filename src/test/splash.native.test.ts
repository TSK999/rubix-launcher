import vm from 'node:vm';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24, 1)]);
type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (event: { sender: unknown }, payload: unknown) => Promise<Reply>;
type Entry = { bytes?: Buffer; link?: boolean; size?: number };

/** A fake disk keyed by lower-cased Windows paths. It has no way to write: any attempt throws. */
function detectFixture(files: Record<string, Entry>, steam: { appId: number; directory: string }[] = []) {
  const disk = new Map(Object.entries(files).map(([k, v]) => [k.toLowerCase(), { name: k, ...v }]));
  const reads: string[] = [];
  const dirents = (dir: string) => {
    const prefix = dir.toLowerCase() + '\\';
    const names = new Map<string, boolean>();
    for (const [key, value] of disk) {
      if (!key.startsWith(prefix)) continue;
      const rest = value.name.slice(prefix.length).split('\\');
      names.set(rest[0], rest.length === 1);
    }
    if (!names.size) throw Error('ENOENT');
    return [...names].map(([name, file]) => ({ name, isFile: () => file, isDirectory: () => !file }));
  };
  const fs = {
    readdir: async (dir: string) => dirents(dir),
    lstat: async (file: string) => { const e = disk.get(file.toLowerCase()); if (!e) throw Error('ENOENT'); return { isFile: () => true, isSymbolicLink: () => !!e.link, size: e.size ?? e.bytes!.length }; },
    readFile: async (file: string) => { reads.push(file); return disk.get(file.toLowerCase())!.bytes!; },
  };
  const sender = {}; let handler: Handler = async () => ({});
  const module = { exports: (() => undefined) as (getWindow: () => unknown) => void };
  vm.runInNewContext(readFileSync('electron/console-splash.cjs', 'utf8'), { module, Buffer, process: { platform: 'win32' }, require: (n: string) => {
    if (n === 'electron') return { ipcMain: { handle: (_n: string, fn: Handler) => (handler = fn) } };
    if (n === 'node:fs/promises') return fs;
    if (n === 'node:path') return path;
    if (n === './console-steam-paths.cjs') return async () => steam;
    throw Error(n);
  } });
  module.exports(() => ({ webContents: sender }));
  return { call: (payload: unknown, from: unknown = sender) => handler({ sender: from }, payload), reads };
}

describe('splash discovery in a game folder', () => {
  it('finds xbs_splash.png beside a native executable and returns its bytes without touching the folder', async () => {
    const f = detectFixture({ 'C:\\Games\\Halo\\halo.exe': { bytes: PNG }, 'C:\\Games\\Halo\\xbs_splash.png': { bytes: PNG }, 'C:\\Games\\Halo\\splash.jpg': { bytes: JPG } });
    const res = await f.call({ exePath: 'C:\\Games\\Halo\\halo.exe' });
    expect(res).toMatchObject({ ok: true, found: true, name: 'xbs_splash.png' });
    expect(res.dataUrl).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
    expect(f.reads).toEqual(['C:\\Games\\Halo\\xbs_splash.png']);
  });
  it('looks in the game root above a bin folder, but never in a folder shared between games', async () => {
    const nested = detectFixture({ 'C:\\Games\\Halo\\bin\\x64\\halo.exe': { bytes: PNG }, 'C:\\Games\\Halo\\Assets\\SplashScreen.scale-200.png': { bytes: PNG } });
    expect(await nested.call({ exePath: 'C:\\Games\\Halo\\bin\\x64\\halo.exe' })).toMatchObject({ found: true, name: 'SplashScreen.scale-200.png' });
    const shared = detectFixture({ 'D:\\SteamLibrary\\steamapps\\common\\Halo\\halo.exe': { bytes: PNG }, 'D:\\SteamLibrary\\steamapps\\common\\splash.png': { bytes: PNG }, 'C:\\Games\\splash.png': { bytes: PNG }, 'C:\\Games\\Solo\\solo.exe': { bytes: PNG } });
    expect(await shared.call({ exePath: 'D:\\SteamLibrary\\steamapps\\common\\Halo\\halo.exe' })).toMatchObject({ ok: true, found: false });
    expect(await shared.call({ exePath: 'C:\\Games\\Solo\\solo.exe' })).toMatchObject({ ok: true, found: false });
  });
  it('uses the installed Steam folder for a Steam game and reports external-launcher games as having no folder', async () => {
    const f = detectFixture({ 'D:\\SteamLibrary\\steamapps\\common\\Cities\\splash.webp': { bytes: Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]) } }, [{ appId: 949230, directory: 'D:\\SteamLibrary\\steamapps\\common\\Cities' }]);
    expect(await f.call({ steamAppId: 949230 })).toMatchObject({ found: true, name: 'splash.webp' });
    expect(await f.call({ steamAppId: 1 })).toMatchObject({ ok: false });
    expect(await f.call({})).toMatchObject({ ok: false });
  });
  it('searches the wrapper folder when the library entry is a wrapper such as Vodka', async () => {
    const f = detectFixture({ 'C:\\Tools\\Vodka\\vodka.exe': { bytes: PNG }, 'C:\\Tools\\Vodka\\splash.png': { bytes: PNG } });
    expect(await f.call({ exePath: 'C:\\Tools\\Vodka\\vodka.exe' })).toMatchObject({ found: true, name: 'splash.png' });
  });
  it('skips links, oversized files, unsupported types and files whose contents are not an image', async () => {
    const f = detectFixture({
      'C:\\Games\\G\\g.exe': { bytes: PNG },
      'C:\\Games\\G\\xbs_splash.png': { bytes: PNG, link: true },
      'C:\\Games\\G\\splash.png': { bytes: PNG, size: 26 * 1024 * 1024 },
      'C:\\Games\\G\\splash.bmp': { bytes: PNG },
      'C:\\Games\\G\\splash.gif': { bytes: PNG },
      'C:\\Games\\G\\splash.jpg': { bytes: Buffer.alloc(64, 7) },
      'C:\\Games\\G\\splash_screen.jpeg': { bytes: JPG },
    });
    expect(await f.call({ exePath: 'C:\\Games\\G\\g.exe' })).toMatchObject({ found: true, name: 'splash_screen.jpeg' });
  });
  it('rejects other windows, network paths and anything that is not an executable', async () => {
    const f = detectFixture({ 'C:\\Games\\G\\g.exe': { bytes: PNG }, 'C:\\Games\\G\\splash.png': { bytes: PNG } });
    expect((await f.call({ exePath: 'C:\\Games\\G\\g.exe' }, {})).ok).toBe(false);
    expect((await f.call({ exePath: '\\\\server\\share\\g.exe' })).ok).toBe(false);
    expect((await f.call({ exePath: 'C:\\Games\\G\\notes.txt' })).ok).toBe(false);
    expect((await f.call({ exePath: 'steam://run/1' })).ok).toBe(false);
    expect(f.reads).toEqual([]);
  });
});

function windowFixture(startFullscreen: boolean) {
  const handlers = new Map<string, Handler>(); const log: string[] = []; const events = new Map<string, () => void>();
  let fullscreen = startFullscreen;
  const wc = { send() {}, on: (name: string, fn: () => void) => events.set(name, fn) };
  const win = { webContents: wc, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, show() { log.push('show'); }, focus() { log.push('focus'); }, restore() {}, maximize() { log.push('maximize'); },
    getBounds: () => ({ x: 10, y: 10, width: 1280, height: 720 }), isFullScreen: () => fullscreen, isMaximized: () => false,
    setFullScreen: (v: boolean) => { fullscreen = v; log.push(`fullscreen:${v}`); }, setBounds: () => log.push('bounds'), setAlwaysOnTop: (v: boolean) => log.push(`top:${v}`) };
  const sandbox = { module: { exports: (() => undefined) as (getWindow: () => unknown) => void }, process: { platform: 'win32' }, Buffer, setTimeout, clearTimeout, setInterval: () => ({ unref() {} }), clearInterval() {}, __dirname: '/electron', require: (name: string) => {
    if (name === './console-steam-paths.cjs') return async () => [];
    if (name === 'electron') return { app: { getPath: () => '/u', on() {} }, ipcMain: { handle: (n: string, fn: Handler) => handlers.set(n, fn) }, screen: { getDisplayMatching: () => ({ id: 1, size: { width: 1280, height: 720 } }) }, desktopCapturer: { getSources: async () => [] } };
    if (name === 'node:path') return path;
    if (name === 'node:os') return { freemem: () => 1, totalmem: () => 1 };
    if (name === 'node:fs') return { readFileSync: () => '{}', writeFileSync() {}, renameSync() {} };
    if (name === 'node:child_process') return { execFile() {} };
    throw Error(name);
  } };
  vm.runInNewContext(readFileSync('electron/console-sessions.cjs', 'utf8'), sandbox);
  sandbox.module.exports(() => win);
  return { log, events, invoke: (name: string, payload: unknown, sender: unknown = wc) => handlers.get(name)!({ sender }, payload) };
}

describe('splash window mode', () => {
  it('goes borderless full screen without staying on top or taking focus, then restores the window exactly', async () => {
    const f = windowFixture(false);
    expect(await f.invoke('console:splash-mode', true)).toEqual({ ok: true });
    await f.invoke('console:splash-mode', true); // a repeated request changes nothing
    expect(f.log).toEqual(['fullscreen:true']);
    await f.invoke('console:splash-mode', false);
    expect(f.log).toEqual(['fullscreen:true', 'fullscreen:false', 'bounds']);
    await f.invoke('console:splash-mode', false);
    expect(f.log).toHaveLength(3);
  });
  it('leaves an already full-screen Console window alone', async () => {
    const f = windowFixture(true);
    await f.invoke('console:splash-mode', true); await f.invoke('console:splash-mode', false);
    expect(f.log).toEqual([]);
  });
  it('rejects another window and invalid values', async () => {
    const f = windowFixture(false);
    expect((await f.invoke('console:splash-mode', true, {})).ok).toBe(false);
    expect((await f.invoke('console:splash-mode', 'yes')).ok).toBe(false);
    expect(f.log).toEqual([]);
  });
  it('restores the window by itself if the page reloads, crashes or never reports back', async () => {
    const reload = windowFixture(false);
    await reload.invoke('console:splash-mode', true); reload.events.get('did-start-loading')!();
    expect(reload.log.slice(-2)).toEqual(['fullscreen:false', 'bounds']);
    vi.useFakeTimers();
    try {
      const silent = windowFixture(false);
      await silent.invoke('console:splash-mode', true);
      vi.advanceTimersByTime(199000); expect(silent.log).toEqual(['fullscreen:true']);
      vi.advanceTimersByTime(2000); expect(silent.log.slice(-2)).toEqual(['fullscreen:false', 'bounds']);
    } finally { vi.useRealTimers(); }
  });
  it('shares the saved window shape with the Control Centre overlay and restores it only when both are closed', async () => {
    const f = windowFixture(false);
    await f.invoke('console:splash-mode', true);
    await f.invoke('console:overlay-mode', true); await new Promise(r => setTimeout(r, 0));
    await f.invoke('console:splash-mode', false);
    expect(f.log).not.toContain('bounds');
    await f.invoke('console:overlay-mode', false);
    expect(f.log.slice(-3)).toEqual(['top:false', 'fullscreen:false', 'bounds']);
  });
});

describe('launch confirmation', () => {
  const load = (platform: string, root = 'C:\\Windows') => {
    const source = readFileSync(path.resolve('electron/desktop-policy.cjs'), 'utf8');
    const module = { exports: {} as { plainGame: (target: string, args: string) => boolean; inside: (target: string, roots: string[]) => boolean } };
    vm.runInNewContext(source, { module, require: (name: string) => (name === 'node:path' ? path.win32 : name === 'node:fs' ? { realpathSync: { native: (file: string) => file } } : name === 'node:url' ? { pathToFileURL: (file: string) => ({ href: 'file://' + file }) } : {}), process: { platform, env: { SystemRoot: root } }, __dirname: path.resolve('electron') });
    return module.exports;
  };
  it('lets a plain game program start without asking', () => {
    const plain = load('win32').plainGame;
    expect(plain('C:\\Users\\Notis\\Downloads\\Cities Skylines II\\Cities2.exe', '')).toBe(true);
  });
  it('still asks for anything that could run a command', () => {
    const plain = load('win32').plainGame;
    expect(plain('C:\\Games\\Wrapper\\vodka.exe', '--run game')).toBe(false);
    expect(plain('C:\\Windows\\System32\\cmd.exe', '')).toBe(false);
    expect(plain('c:\\WINDOWS\\..\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', '')).toBe(false);
    expect(plain('C:\\Games\\start.bat', '')).toBe(false);
    expect(plain('C:\\Games\\Game.lnk', '')).toBe(false);
  });
  it('never skips the prompt for a program inside a folder the launcher downloads into', () => {
    const { inside } = load('win32');
    const roots = ['D:\\Games\\Skyrim\\Data\\', 'C:\\Users\\Notis\\AppData\\Roaming\\RUBIX Launcher'];
    expect(inside('d:\\games\\skyrim\\data\\mods\\x.exe', roots)).toBe(true);
    expect(inside('C:\\Users\\Notis\\AppData\\Roaming\\RUBIX Launcher\\rubix-mods\\x.exe', roots)).toBe(true);
    expect(inside('D:\\Games\\Skyrim\\DataOther\\x.exe', roots)).toBe(false);
    expect(inside('C:\\Users\\Notis\\Downloads\\Cities Skylines II\\Cities2.exe', roots)).toBe(false);
  });
});
