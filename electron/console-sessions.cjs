const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { app, ipcMain, screen, desktopCapturer } = require('electron');
const isWin = process.platform === 'win32';
const validPath = p => typeof p === 'string' && p.length <= 2048 && path.win32.isAbsolute(p) && /\.exe$/i.test(p) && !p.startsWith('\\\\');
function windows(action, paths = []) {
  if (!isWin) return Promise.resolve({ ok: false, error: 'Requires Windows desktop.' });
  const config = Buffer.from(JSON.stringify({ action, paths })).toString('base64');
  // PowerShell cannot open a .ps1 inside app.asar. Node reads it and passes its contents.
  const source = fs.readFileSync(path.join(__dirname, 'console-windows.ps1'), 'utf8').replace('param([string]$Config)', '$Config = $env:RUBIX_SCAN_CONFIG');
  const large = config.length > 24000;
  const encoded = Buffer.from(large ? source.replace('$env:RUBIX_SCAN_CONFIG', '[Console]::In.ReadToEnd()') : source, 'utf16le').toString('base64');
  return new Promise(resolve => { const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, timeout: 10000, maxBuffer: 2 * 1024 * 1024, env: { ...process.env, RUBIX_SCAN_CONFIG: large ? "" : config } }, (err, stdout) => {
    if (err) return resolve({ ok: false, error: 'Windows native information is unavailable.' });
    try { resolve(JSON.parse(stdout.trim())); } catch { resolve({ ok: false, error: 'Could not read Windows native information.' }); }
  });
  if (large) { child.stdin.on("error", () => resolve({ ok:false, error:"Scan input failed" })); child.stdin.end(config); }
  });
}
const steamGames = require('./console-steam-paths.cjs');
const noNative = { available: false, on() {}, request: async () => ({ ok: false, error: 'Requires Windows desktop.' }) };
module.exports = function register(getWindow, native = noNative, registrar = ipcMain) {
  const handle = (name, handler) => registrar.handle(name, (e, ...args) => {
    const w = getWindow();
    if (!w || e.sender !== w.webContents) return { ok: false, error: 'Untrusted window.' };
    return handler(e, ...args);
  });
  let allowed = new Set();
  let bounds = null, fullscreen = false, maximized = false, opening = null;
  // The Control Centre overlay and a game splash both borrow the main window full screen. Its previous
  // shape is saved once, when the first of them starts, and put back when the last one ends.
  let overlayOn = false, splashOn = false, splashTimer = null, splashHooked = false;
  const SPLASH_LIMIT = 200000; // the renderer gives up at 180 s; this is the backstop if it never reports back
  const saveShape = w => { if (!bounds) { bounds = w.getBounds(); fullscreen = w.isFullScreen(); maximized = w.isMaximized(); } };
  const restoreShape = w => {
    if (overlayOn || splashOn || !bounds) return;
    if (!fullscreen) { w.setFullScreen(false); w.setBounds(bounds); if (maximized) w.maximize(); }
    bounds = null;
  };
  // A splash is borderless and full screen but never always-on-top and never grabs focus again:
  // launcher sign-in prompts and the game itself must be able to appear in front of it.
  const setSplash = value => {
    const w = getWindow();
    if (!w || w.isDestroyed() || typeof value !== 'boolean') return { ok: false };
    if (value && !splashOn) {
      splashOn = true; saveShape(w);
      if (!w.isFullScreen()) w.setFullScreen(true);
      clearTimeout(splashTimer); splashTimer = setTimeout(() => setSplash(false), SPLASH_LIMIT); splashTimer.unref?.();
      if (!splashHooked) { // a reload or crash of the page can never leave the window stuck full screen
        splashHooked = true;
        w.webContents.on?.('did-start-loading', () => setSplash(false));
        w.webContents.on?.('render-process-gone', () => setSplash(false));
      }
    } else if (!value && splashOn) {
      splashOn = false; clearTimeout(splashTimer); splashTimer = null;
      restoreShape(w);
    }
    return { ok: true };
  };
  // A still of the screen as it is right now, taken before Launcher covers the game, so the Control Centre
  // sits over the game instead of the launcher background. Kept in memory and sent only to the main window.
  const captureFrame = async (w, display) => {
    if (!desktopCapturer || w.isFocused()) return null; // Launcher itself is in front: there is no game to show.
    try {
      const scale = Math.min(1, 1920 / display.size.width);
      const size = { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) };
      const sources = await Promise.race([
        desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size }),
        new Promise(resolve => setTimeout(() => resolve([]), 700)),
      ]);
      const source = sources.find(s => String(s.display_id) === String(display.id)) || sources[0];
      if (!source || source.thumbnail.isEmpty()) return null;
      return `data:image/jpeg;base64,${source.thumbnail.toJPEG(82).toString('base64')}`;
    } catch { return null; }
  };
  // The overlay is the main window, full screen (so no title bar or frame) and above the game.
  const setOverlay = value => {
    const w = getWindow();
    if (!w || w.isDestroyed() || typeof value !== 'boolean') return { ok: false };
    if (value && !overlayOn) {
      overlayOn = true; saveShape(w);
      const display = screen.getDisplayMatching(bounds);
      opening = captureFrame(w, display).then(frame => {
        opening = null;
        if (!overlayOn || w.isDestroyed()) return; // closed again while the frame was being taken
        w.webContents.send('console:overlay-frame', frame);
        w.setAlwaysOnTop(true, 'floating'); if (w.isMinimized()) w.restore();
        if (!w.isFullScreen()) w.setFullScreen(true);
        w.show(); w.focus();
      });
    } else if (!value && overlayOn) {
      overlayOn = false;
      w.setAlwaysOnTop(false);
      restoreShape(w);
    }
    return { ok: true };
  };
  const file = () => path.join(app.getPath('userData'), 'console-sessions.json');
  let sessions = Object.create(null);
  try { const value = JSON.parse(fs.readFileSync(file(), 'utf8')); if (value && typeof value === 'object' && !Array.isArray(value)) sessions = Object.assign(Object.create(null), value); } catch {}
  let registryPending, registryAt = 0;
  const steamStates = () => {
    if (registryPending && Date.now() - registryAt < 1000) return registryPending;
    registryAt = Date.now();
    registryPending = new Promise(resolve => {
      if (!isWin) return resolve(new Map());
      execFile('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam\\Apps', '/s'], { timeout: 2500, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (_err, out) => {
        const states = new Map(); let id;
        for (const line of String(out || '').split(/\r?\n/)) {
          const key = /\\Apps\\(\d+)\s*$/i.exec(line); if (key) id = Number(key[1]);
          if (id && /Running\s+REG_DWORD\s+0x1\b/i.test(line)) states.set(id, true);
        }
        resolve(states);
      });
    });
    return registryPending;
  };
  const save = () => { try { fs.writeFileSync(file() + '.tmp', JSON.stringify(sessions)); fs.renameSync(file() + '.tmp', file()); } catch {} };
  let scanPending = null;
  const scan = paths => {
    const key = JSON.stringify(paths);
    if (scanPending?.key === key) return scanPending.job;
    const job = windows('scan', paths).finally(() => { if (scanPending?.job === job) scanPending = null; });
    scanPending = { key, job }; return job;
  };
  let latestGames = [], backgroundScan = false;
  let revision = 0, lastCommit = 0, lastSave = 0;
  const reconcile = async (_e, games) => {
    if (!Array.isArray(games) || games.length > 5000 || games.some(g => !g || typeof g.id !== 'string' || !g.id.length || g.id.length > 200 || ['__proto__', 'constructor', 'prototype'].includes(g.id) || (g.exePath !== undefined && typeof g.exePath !== 'string'))) return { ok: false, error: 'Invalid library.' };
    const token = ++revision;
    latestGames = games;
    const installed = isWin && games.some(g => Number.isInteger(g.steamAppId)) ? await steamGames() : [];
    const byId = new Map(installed.map(i => [i.appId,i.directory]));
    const directories = games.map(g => byId.get(g.steamAppId)).filter(Boolean);
    const paths = games.filter(g => validPath(g.exePath)).map(g => g.exePath);

    const result = await scan([...new Set([...paths, ...directories])]);
    if (!result.ok) return { ...result, sessions: [] };
    const processes = result.processes || [];
    const now = Date.now();
    const registry = games.some(g => Number.isInteger(g.steamAppId)) ? await steamStates() : new Map();
    if (token !== revision) return { ok:false, error:"A newer scan is pending.", sessions:[] };
    allowed = new Set();
    const ids = new Set(games.map(g => g.id));
    let changed = false;
    for (const game of games) {
      const directory = byId.get(game.steamAppId)?.toLowerCase();
      const matching = processes.filter(p => typeof p.path === 'string' && (p.path.toLowerCase() === game.exePath?.toLowerCase() || (directory && p.path.toLowerCase().startsWith(directory + path.win32.sep))));
      const running = matching.find(p => p.window && p.responsive) || matching[0];
      if (running && validPath(running.path)) allowed.add(running.path.toLowerCase());
      const old = sessions[game.id];
      const steam = !running && registry.get(game.steamAppId);
      if (!old || old.running !== !!(running || steam) || running?.pid !== old.pid) changed = true;
      const sameProcess = running ? running.pid === old?.pid && running.processStartedAt === old?.processStartedAt : old?.running;
      sessions[game.id] = { id: game.id, startedAt: running || steam ? sameProcess && old?.startedAt ? old.startedAt : now : old?.startedAt, lastSeenAt: running || steam ? now : old?.lastSeenAt, running: !!running || !!steam, supported: validPath(running?.path || game.exePath), exePath: running?.path, memory: matching.length ? matching.reduce((n,p) => n + (p.memory || 0), 0) : undefined, cpuSeconds: running?.cpuSeconds, window: !!running?.window, responsive: !!running?.responsive, pid: running?.pid, processStartedAt: running?.processStartedAt };
    }
    for (const key of Object.keys(sessions)) if (!ids.has(key)) { delete sessions[key]; changed = true; }
    lastCommit = now;
    if (changed || now - lastSave > 60000) { save(); lastSave = now; }
    const w = getWindow();
    if (w && !w.isDestroyed?.()) w.webContents.send?.("console:live-games", Object.values(sessions).filter(s=>s.running).map(s=>s.id));
    return { ok: true, sessions: Object.values(sessions), freeMem: os.freemem(), totalMem: os.totalmem() };
  };
  handle('console:sessions', reconcile);
  const monitor = setInterval(async () => {
    if (backgroundScan || scanPending || Date.now() - lastCommit < 4500 || !latestGames.length) return;
    backgroundScan = true;
    try { await reconcile(null, latestGames); } catch {} finally { backgroundScan = false; }
  }, 5000);
  monitor.unref?.();
  app.on?.('before-quit', () => clearInterval(monitor));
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
  // Capture the game and raise the window BEFORE the renderer is told to open the Control Centre.
  const openOverlay = async () => {
    const w = getWindow();
    if (!w || w.isDestroyed() || opening) return; // a second press while opening is the same press
    const wasOpen = overlayOn;
    if (!wasOpen && Object.values(sessions).some(s => s.running)) { setOverlay(true); await opening; }
    else if (!wasOpen) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
    if (!w.isDestroyed()) w.webContents.send('console:overlay-shortcut');
  };
  native.on(event => { if (event.event === 'home') void openOverlay(); });
  handle('console:overlay-mode', (_e, value) => setOverlay(value));
  handle('console:splash-mode', (_e, value) => setSplash(value));
  return { openOverlay };
};
module.exports.validPath = validPath;
