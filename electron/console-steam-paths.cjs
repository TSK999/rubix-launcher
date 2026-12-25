// Read-only Steam manifest mapping; never infer an executable from a game's title.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
let cached, expires = 0;
module.exports = async function steamGames() {
  if (cached && Date.now() < expires) return cached;
  const registered = await new Promise(resolve => execFile('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, timeout: 2500 }, (_e, out) => resolve(String(out || '').match(/SteamPath\s+REG_SZ\s+(.+)/i)?.[1]?.trim())));
  const root = [registered, 'C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam'].find(p => p && fs.existsSync(path.join(p, 'steamapps')));
  if (!root) return [];
  const libraries = new Set([root]);
  try { for (const m of fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8').matchAll(/"path"\s+"([^"]+)"/g)) libraries.add(m[1].replace(/\\\\/g, '\\')); } catch {}
  const games = [];
  for (const library of libraries) {
    try {
      for (const file of fs.readdirSync(path.join(library, 'steamapps'))) {
        const id = /^appmanifest_(\d+)\.acf$/.exec(file)?.[1]; if (!id) continue;
        const text = fs.readFileSync(path.join(library, 'steamapps', file), 'utf8');
        const directory = /"installdir"\s+"([^"]+)"/i.exec(text)?.[1];
        const title = /"name"\s+"([^"]+)"/i.exec(text)?.[1];
        if (!directory || /[\\/]|^\.{1,2}$/.test(directory)) continue;
        games.push({ appId: Number(id), title, directory: path.join(library, 'steamapps', 'common', directory), root });
      }
    } catch {}
  }
  cached = games; expires = Date.now() + 60000; return games;
};
