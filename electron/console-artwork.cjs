// Only official Steam asset URLs; no arbitrary network/file access from the renderer.
const { app, ipcMain, net } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const validUrl = value => typeof value === 'string' && /^https:\/\/cdn\.akamai\.steamstatic\.com\/steam\/apps\/[1-9]\d{0,9}\/(library_600x900\.jpg|library_hero\.jpg|logo\.png|header\.jpg)$/.test(value);
const LIMIT = 8 * 1024 * 1024;
const inflight = new Map(), failures = new Map();
let active = 0; const queue = [];
async function withSlot(work) {
  if (active >= 2) await new Promise(resolve => queue.push(resolve));
  else active++;
  try { return await work(); } finally { const next = queue.shift(); if (next) next(); else active--; }
}
module.exports = function register(getWindow, registrar = ipcMain) {
  registrar.handle('console:artwork-get', async (event, payload) => {
    if (event.sender !== getWindow()?.webContents || !validUrl(payload?.url) || (payload.refresh !== undefined && typeof payload.refresh !== 'boolean')) return { ok: false, error: 'Invalid artwork request.' };
    const url = payload.url;
    if (inflight.has(url)) return inflight.get(url);
    if (!payload.refresh && failures.get(url) > Date.now()) return { ok: false };
    const job = (async () => {
      const directory = path.join(app.getPath('userData'), 'console-artwork-v1');
      const file = path.join(directory, createHash('sha256').update(url).digest('hex') + '.json');
      try {
        if (!payload.refresh) {
          const cached = JSON.parse(await fs.readFile(file, 'utf8'));
          if (cached.url === url && /^data:image\/(jpeg|png);base64,[a-zA-Z0-9+/=]+$/.test(cached.dataUrl) && cached.dataUrl.length <= LIMIT * 1.4) return { ok: true, dataUrl: cached.dataUrl };
        }
      } catch { /* cache miss, not a library reset */ }
      try {
        return await withSlot(async () => {
        const response = await net.fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
        const mime = response.headers.get('content-type')?.split(';')[0];
        if (!response.ok || !['image/jpeg', 'image/png'].includes(mime)) throw Error('Unavailable');
        const reader = response.body.getReader(); const chunks = []; let bytes = 0;
        try {
          for (;;) { const { done, value } = await reader.read(); if (done) break; bytes += value.length; if (bytes > LIMIT) throw Error('Too large'); chunks.push(Buffer.from(value)); }
        } finally { await reader.cancel().catch(() => {}); }
        const image = Buffer.concat(chunks);
        if (mime === 'image/png' ? image.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' : image[0] !== 255 || image[1] !== 216 || image[2] !== 255) throw Error('Invalid image');
        const dataUrl = `data:${mime};base64,${image.toString('base64')}`;
        await fs.mkdir(directory, { recursive: true });
        // Bounded derivative cache; never touches original artwork or uploaded files.
        const entries = await fs.readdir(directory);
        const stats = await Promise.all(entries.filter(x => /^[a-f0-9]{64}\.json$/.test(x)).map(async x => { const stat = await fs.stat(path.join(directory, x)); return { x, time: stat.mtimeMs, size: stat.size }; }));
        stats.sort((a,b) => a.time-b.time);
        let total = stats.reduce((n,s) => n+s.size, 0) + dataUrl.length;
        let count = stats.length;
        for (const entry of stats) {
          if (count < 600 && total <= 256 * 1024 * 1024) break;
          if (entry.x === path.basename(file)) continue;
          await fs.unlink(path.join(directory, entry.x)); total -= entry.size; count--;
        }
        await fs.writeFile(file + '.tmp', JSON.stringify({ url, dataUrl })); await fs.rename(file + '.tmp', file);
        failures.delete(url);
        return { ok: true, dataUrl };
        });
      } catch { failures.set(url, Date.now() + 86400000); return { ok: false, error: 'Official artwork unavailable.' }; }
    })().finally(() => inflight.delete(url));
    inflight.set(url, job); return job;
  });
};
module.exports.validUrl = validUrl;
