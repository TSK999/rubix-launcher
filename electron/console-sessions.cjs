const fs = require('node:fs');
const path = require('node:path');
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
module.exports = function register(getWindow) {
  const handle = (name, handler) => ipcMain.handle(name, (e, ...args) => {
    const w = getWindow();
    if (!w || e.sender !== w.webContents) return { ok: false, error: 'Untrusted window.' };
    return handler(e, ...args);
  });
  let allowed = new Set();
  let bounds = null, fullscreen = false, maximized = false;
  const file = () => path.join(app.getPath('userData'), 'console-sessions.json');
  let sessions = {};
  try { sessions = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch {}
  const steamRunning = appId => new Promise(resolve => {
    if (!isWin || !Number.isInteger(appId) || appId < 1 || appId > 2147483647) return resolve(false);
    execFile('reg.exe', ['query', `HKCU\\Software\\Valve\\Steam\\Apps\\${appId}`, '/v', 'Running'], { timeout: 2500, windowsHide: true }, (_err, out) => resolve(/Running\s+REG_DWORD\s+0x1\b/i.test(String(out))));
  });
  const save = () => { try { fs.writeFileSync(file(), JSON.stringify(sessions)); } catch {} };
  handle('console:sessions', async (_e, games) => {
    if (!Array.isArray(games) || games.length > 500 || games.some(g => !g || typeof g.id !== 'string' || g.id.length > 200 || (g.exePath !== undefined && typeof g.exePath !== 'string'))) return { ok: false, error: 'Invalid library.' };
    const paths = games.filter(g => validPath(g.exePath)).map(g => g.exePath);
    allowed = new Set(paths.map(p => p.toLowerCase()));
    const result = await windows('scan', paths);
    if (!result.ok) return { ...result, sessions: [] };
    const processes = result.processes || [];
    const now = Date.now();
    for (const game of games) {
      const running = processes.find(p => p.path.toLowerCase() === game.exePath?.toLowerCase());
      const old = sessions[game.id];
      const steam = !running && await steamRunning(game.steamAppId);
      if (running || steam || old) sessions[game.id] = { id: game.id, startedAt: running || steam ? old?.running ? old.startedAt : now : old?.startedAt, lastSeenAt: running || steam ? now : old?.lastSeenAt, running: !!running || !!steam, supported: validPath(game.exePath), memory: running?.memory, cpuSeconds: running?.cpuSeconds, window: !!running?.window };
    }
    for (const key of Object.keys(sessions)) if (!games.some(g => g.id === key)) delete sessions[key];
    save();
    return { ok: true, sessions: Object.values(sessions) };
  });
  const action = async (type, payload) => {
    if (!validPath(payload?.exePath) || !allowed.has(payload.exePath.toLowerCase())) return { ok: false, error: 'This game has no supported local executable. Use Alt+Tab.' };
    return windows(type, [payload.exePath]);
  };
  handle('console:resume-game', (_e, p) => action('resume', p));
  handle('console:close-game', (_e, p) => action('close', p));
  handle('console:controller-battery', () => windows('battery'));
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
