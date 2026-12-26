// Discover genuine square Steam library artwork read-only. No guessed URLs or image cropping.
const fs = require('node:fs/promises');
const path = require('node:path');
const { app, ipcMain, nativeImage } = require('electron');
const steamGames = require('./console-steam-paths.cjs');
const { createHash } = require('node:crypto');
const MAX = 8 * 1024 * 1024;
module.exports = function register(getWindow, registrar = ipcMain) {
  let pending = Promise.resolve();
  registrar.handle('console:artwork-discover', (event, payload) => {
    if (event.sender !== getWindow()?.webContents || !payload || typeof payload.title !== 'string' || payload.title.length > 300 || (payload.steamAppId !== undefined && (!Number.isInteger(payload.steamAppId) || payload.steamAppId < 1))) return { ok: false, error: 'Invalid artwork query.' };
    const work = pending.then(async () => {
      const key = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
      const cache = path.join(app.getPath('userData'), 'console-square-v1');
      const file = path.join(cache, key + '.json');
      try { const saved = JSON.parse(await fs.readFile(file, 'utf8')); if (saved.at > Date.now() - 86400000) return saved.result; } catch {}
      const installed = await steamGames();
      const normalize = s => String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const matches = installed.filter(g => payload.steamAppId ? g.appId === payload.steamAppId : normalize(g.title) === normalize(payload.title));
      if (matches.length !== 1) return { ok: false, error: 'No unambiguous installed Steam match. Supply genuine square artwork manually.' };
      const game = matches[0];
      const directories = [path.join(game.root, 'appcache', 'librarycache'), path.join(game.root, 'appcache', 'librarycache', String(game.appId))];
      try { for (const account of (await fs.readdir(path.join(game.root, 'userdata'))).filter(s => /^\d+$/.test(s))) directories.push(path.join(game.root, 'userdata', account, 'config', 'grid')); } catch {}
      let result = { ok: false, error: 'No genuine square asset in the Steam cache. Portrait covers are not cropped.' };
      for (const directory of directories) {
        let names; try { names = await fs.readdir(directory); } catch { continue; }
        for (const name of names.filter(n => /\.(png|jpe?g)$/i.test(n) && (path.basename(directory) === String(game.appId) || new RegExp(`^${game.appId}(?:[_p.]|$)`).test(n))).slice(0, 80)) {
          const source = path.join(directory, name);
          try {
            const stat = await fs.lstat(source); if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX) continue;
            const bytes = await fs.readFile(source); const image = nativeImage.createFromBuffer(bytes); const size = image.getSize();
            if (image.isEmpty() || size.width < 256 || size.width > 4096 || size.width !== size.height) continue;
            result = { ok: true, dataUrl: image.toDataURL(), source: 'Steam local library artwork', steamAppId: game.appId }; break;
          } catch {}
        }
        if (result.ok) break;
      }
      try {
        await fs.mkdir(cache, { recursive: true }); await fs.writeFile(file, JSON.stringify({ at: Date.now(), result }));
        const files = await fs.readdir(cache); const dated = await Promise.all(files.map(async f => { const stat = await fs.stat(path.join(cache, f)); return { f, at: stat.mtimeMs, size: stat.size }; })); dated.sort((a,b) => b.at-a.at); let bytes = 0; for (let i=0; i<dated.length; i++) { bytes += dated[i].size; if (i >= 100 || bytes > 256 * 1024 * 1024) await fs.unlink(path.join(cache, dated[i].f)); }
      } catch {}
      return result;
    }).catch(() => ({ ok: false, error: 'Local artwork discovery is unavailable.' }));
    pending = work.then(() => undefined); return work;
  });
};
