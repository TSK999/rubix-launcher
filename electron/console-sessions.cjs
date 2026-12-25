const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { app, ipcMain, screen } = require('electron');
const isWin = process.platform === 'win32';
const validPath = p => typeof p === 'string' && p.length <= 2048 && path.win32.isAbsolute(p) && /\.exe$/i.test(p) && !p.startsWith('\\\\');
function windows(action, paths = []) {
  if (!isWin) return Promise.resolve({ ok: false, error: 'Requires Windows desktop.' });
  const config = Buffer.from(JSON.stringify({ action, paths })).toString('base64');
  return new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', path.join(__dirname, 'console-windows.ps1'), '-Config', config], { windowsHide: true, timeout: 10000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
    if (err) return resolve({ ok: false, error: 'Windows native information is unavailable.' });
    try { resolve(JSON.parse(stdout.trim())); } catch { resolve({ ok: false, error: 'Could not read Windows native information.' }); }
  }));
}
const noNative = { available: false, on() {}, request: async () => ({ ok: false, error: 'Requires Windows desktop.' }) };
module.exports = function register(getWindow, native = noNative) {
  const handle = (name, handler) => ipcMain.handle(name, (e, ...args) => {
    const w = getWindow();
    if (!w || e.sender !== w.webContents) return { ok: false, error: 'Untrusted window.' };
    return handler(e, ...args);
  });
  let allowed = new Set();
  let bounds = null, fullscreen = false, maximized = false;
  const file = () => path.join(app.getPath('userData'), 'console-sessions.json');
  let sessions = {};
  try { const value = JSON.parse(fs.readFileSync(file(), 'utf8')); if (value && typeof value === 'object' && !Array.isArray(value)) sessions = value; } catch {}
  const steamRunning = appId => new Promise(resolve => {
    if (!isWin || !Number.isInteger(appId) || appId < 1 || appId > 2147483647) return resolve(false);
    execFile('reg.exe', ['query', `HKCU\\Software\\Valve\\Steam\\Apps\\${appId}`, '/v', 'Running'], { timeout: 2500, windowsHide: true }, (_err, out) => resolve(/Running\s+REG_DWORD\s+0x1\b/i.test(String(out))));
  });
  const save = () => { try { fs.writeFileSync(file() + '.tmp', JSON.stringify(sessions)); fs.renameSync(file() + '.tmp', file()); } catch {} };
  let scanPending = null;
  const scan = paths => {
    const key = JSON.stringify(paths);
    if (scanPending?.key === key) return scanPending.job;
    const job = windows('scan', paths).finally(() => { if (scanPending?.job === job) scanPending = null; });
    scanPending = { key, job }; return job;
  };
  handle('console:sessions', async (_e, games) => {
    if (!Array.isArray(games) || games.length > 500 || games.some(g => !g || typeof g.id !== 'string' || !g.id.length || g.id.length > 200 || ['__proto__', 'constructor', 'prototype'].includes(g.id) || (g.exePath !== undefined && typeof g.exePath !== 'string'))) return { ok: false, error: 'Invalid library.' };
    const paths = games.filter(g => validPath(g.exePath)).map(g => g.exePath);
    allowed = new Set(paths.map(p => p.toLowerCase()));
    const result = await scan([...new Set(paths)]);
    if (!result.ok) return { ...result, sessions: [] };
    const processes = result.processes || [];
    const now = Date.now();
    const steamStates = new Map();
    let cursor = 0;
    await Promise.all([0,1,2,3].map(async () => { while (cursor < games.length) { const g = games[cursor++]; if (Number.isInteger(g.steamAppId) && !steamStates.has(g.steamAppId)) { const job = steamRunning(g.steamAppId); steamStates.set(g.steamAppId, job); await job; } } }));
    for (const game of games) {
      const matching = processes.filter(p => typeof p.path === 'string' && p.path.toLowerCase() === game.exePath?.toLowerCase());
      const running = matching.find(p => p.window && p.responsive) || matching[0];
      const old = sessions[game.id];
      const steam = !running && await steamStates.get(game.steamAppId);
      const sameProcess = running ? running.pid === old?.pid && running.processStartedAt === old?.processStartedAt : old?.running;
      sessions[game.id] = { id: game.id, startedAt: running || steam ? sameProcess && old?.startedAt ? old.startedAt : now : old?.startedAt, lastSeenAt: running || steam ? now : old?.lastSeenAt, running: !!running || !!steam, supported: validPath(game.exePath), memory: matching.length ? matching.reduce((n,p) => n + (p.memory || 0), 0) : undefined, cpuSeconds: running?.cpuSeconds, window: !!running?.window, responsive: !!running?.responsive, pid: running?.pid, processStartedAt: running?.processStartedAt };
    }
    for (const key of Object.keys(sessions)) if (!games.some(g => g.id === key)) delete sessions[key];
    save();
    return { ok: true, sessions: Object.values(sessions), freeMem: os.freemem(), totalMem: os.totalmem() };
  });
  const action = async (type, payload) => {
    if (!validPath(payload?.exePath) || !allowed.has(payload.exePath.toLowerCase())) return { ok: false, error: 'This game has no supported local executable. Use Alt+Tab.' };
    return windows(type, [payload.exePath]);
  };
  // Native game services: every request names a library executable seen in the last scan, nothing else.
  const game = async (cmd, payload, extra) => {
    if (!validPath(payload?.exePath) || !allowed.has(payload.exePath.toLowerCase())) return { ok: false, error: 'This game has no supported local executable.' };
    return native.request(cmd, { ...extra, path: payload.exePath });
  };
  handle('console:resume-game', async (_e, p) => {
    // The helper un-pauses first, then brings the game forward; the one-shot script stays as the fallback.
    if (native.available) { const res = await game('focus', p); if (res.ok) return res; }
    return action('resume', p);
  });
  handle('console:close-game', async (_e, p) => {
    if (native.available) await game('unpause', p); // a frozen game cannot answer a close request
    return action('close', p);
  });
  handle('console:controller-battery', async () => {
    const [xinput, extra] = await Promise.all([windows('battery'), native.available ? native.request('battery') : null]);
    return extra?.ok && Array.isArray(extra.dualsense) ? { ...xinput, ok: xinput.ok || extra.dualsense.length > 0, dualsense: extra.dualsense } : xinput;
  });
  handle('console:game-status', async (_e, p) => { const res = await game('status', p); return { ...res, pauseSupported: false, pauseReason: "Use the game's own pause menu; safe native pause has not been verified." }; });
  handle('console:pause-game', () => ({ ok: false, error: "Use the game's own pause menu. Process suspension is disabled." }));
  handle('console:unpause-game', (_e, p) => game('unpause', p));
  handle('console:game-volume', (_e, p) => typeof p?.value === 'number' && p.value >= 0 && p.value <= 1 ? game('volume', p, { value: Math.round(p.value * 100) / 100 }) : { ok: false, error: 'Invalid volume.' });
  handle('console:home-watch', (_e, on) => typeof on === 'boolean' ? native.request('home', { on }) : { ok: false, error: 'Invalid value.' });
  // Home / Guide / PS button pressed while another program is in front: bring Console Mode forward and open the Control Centre.
  native.on(event => {
    if (event.event !== 'home') return;
    const w = getWindow();
    if (!w || w.isDestroyed()) return;
    if (w.isMinimized()) w.restore();
    w.show(); w.focus();
    try { void native.request('activate', { hwnd: w.getNativeWindowHandle().readBigUInt64LE(0).toString() }); } catch {}
    w.webContents.send('console:overlay-shortcut');
  });
  handle('console:overlay-mode', (_e, value) => {
    const w = getWindow();
    if (!w || w.isDestroyed() || typeof value !== 'boolean') return { ok: false };
    if (value && !bounds) {
      bounds = w.getBounds(); fullscreen = w.isFullScreen(); maximized = w.isMaximized();
      const area = screen.getDisplayMatching(bounds).workArea;
      w.setFullScreen(false); if (maximized) w.unmaximize();
      const height = Math.min(560, area.height);
      w.setBounds({ x: area.x, y: area.y + area.height - height, width: area.width, height });
      w.setAlwaysOnTop(true, 'floating'); w.show(); w.focus();
    } else if (!value && bounds) {
      w.setAlwaysOnTop(false); w.setBounds(bounds); bounds = null;
      if (maximized) w.maximize(); if (fullscreen) w.setFullScreen(true);
    }
    return { ok: true };
  });
};
module.exports.validPath = validPath;
