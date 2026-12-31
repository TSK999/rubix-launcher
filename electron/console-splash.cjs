// Per-game splash screens: read-only discovery of a splash image inside a game's own folder.
// Nothing here writes, renames or deletes; the renderer copies the returned bytes into Rubix storage.
const fs = require('node:fs/promises');
const path = require('node:path').win32;
const { ipcMain } = require('electron');
const steamGames = require('./console-steam-paths.cjs');

const MAX = 25 * 1024 * 1024;
const EXTENSIONS = ['.png', '.webp', '.jpg', '.jpeg'];
// Most specific first. `splashscreen.scale-200.png` is how packaged Xbox/Store games name theirs.
const NAMES = [/^xbs_splash$/i, /^splash$/i, /^splashscreen(\.scale-\d+)?$/i, /^splash[_-]screen$/i];
const SUBFOLDERS = /^(assets|resources|splash|images|media)$/i;
// Shared folders that hold many games: a splash found there belongs to nobody in particular.
const SHARED = /^(common|steamapps|games|program files( \(x86\))?|epic games|xboxgames|users|desktop|downloads|documents)$/i;
const validExe = p => typeof p === 'string' && p.length <= 2048 && path.isAbsolute(p) && /\.exe$/i.test(p) && !p.startsWith('\\\\');

function rank(name) {
  const ext = path.extname(name).toLowerCase();
  const e = EXTENSIONS.indexOf(ext);
  if (e < 0) return -1;
  const n = NAMES.findIndex(r => r.test(name.slice(0, -ext.length)));
  return n < 0 ? -1 : n * 10 + e;
}
function mime(bytes) {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
/** The executable's folder, then up to two parents, stopping before a folder shared between games. */
function folders(exe) {
  const out = [path.dirname(exe)];
  for (let i = 0; i < 2; i++) {
    const parent = path.dirname(out[out.length - 1]);
    const depth = parent.split('\\').filter(Boolean).length - 1; // segments below the drive
    if (parent === out[out.length - 1] || depth < 2 || SHARED.test(path.basename(parent))) break;
    out.push(parent);
  }
  return out;
}
async function candidates(directory) {
  const found = [];
  let entries; try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return found; }
  for (const entry of entries.slice(0, 2000)) {
    if (entry.isFile() && rank(entry.name) >= 0) found.push({ file: path.join(directory, entry.name), score: rank(entry.name) });
    else if (entry.isDirectory() && SUBFOLDERS.test(entry.name)) {
      let inner; try { inner = await fs.readdir(path.join(directory, entry.name), { withFileTypes: true }); } catch { continue; }
      for (const child of inner.slice(0, 2000)) if (child.isFile() && rank(child.name) >= 0) found.push({ file: path.join(directory, entry.name, child.name), score: rank(child.name) + 100 });
    }
  }
  return found;
}

module.exports = function register(getWindow, registrar = ipcMain) {
  registrar.handle('console:splash-detect', async (event, payload) => {
    if (event.sender !== getWindow()?.webContents) return { ok: false, error: 'Untrusted window.' };
    if (process.platform !== 'win32') return { ok: false, error: 'Requires the Rubix desktop app on Windows.' };
    const exe = payload?.exePath, appId = payload?.steamAppId;
    if ((exe !== undefined && !validExe(exe)) || (appId !== undefined && (!Number.isInteger(appId) || appId < 1))) return { ok: false, error: 'Invalid game.' };
    const roots = exe ? folders(exe) : [];
    if (appId) { try { const game = (await steamGames()).find(g => g.appId === appId); if (game) roots.push(game.directory); } catch {} }
    if (!roots.length) return { ok: false, error: 'This game has no known folder on this PC.' };
    const seen = new Set();
    let order = 0; const all = [];
    for (const root of roots) { const key = root.toLowerCase(); if (seen.has(key)) continue; seen.add(key); for (const c of await candidates(root)) all.push({ ...c, score: c.score + order * 1000 }); order++; }
    all.sort((a, b) => a.score - b.score);
    for (const { file } of all.slice(0, 12)) {
      try {
        const stat = await fs.lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 16 || stat.size > MAX) continue;
        const bytes = await fs.readFile(file);
        const type = mime(bytes);
        if (!type) continue; // wrong extension for its contents: skip rather than guess
        return { ok: true, found: true, name: path.basename(file), dataUrl: `data:${type};base64,${bytes.toString('base64')}` };
      } catch {}
    }
    return { ok: true, found: false };
  });
};
