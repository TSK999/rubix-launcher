// Windows implementation of the Rubix native service. Owns one helper process (RubixNative.cs) and
// speaks JSON lines to it. Nothing here is exposed to the renderer directly: console-sessions.cjs
// validates every request first.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { app } = require('electron');

const unavailable = { ok: false, error: 'Windows native service is unavailable.' };
const quote = s => `'${String(s).replace(/'/g, "''")}'`;

module.exports = function createWindowsService() {
  let child = null, starting = null, seq = 0, buffer = '', listener = null;
  const pending = new Map();

  // The helper cannot run from inside the packaged archive, so it lives in userData, named after its source hash.
  async function prepare() {
    const source = fs.readFileSync(path.join(__dirname, 'RubixNative.cs'));
    const hash = crypto.createHash('sha256').update(source).digest('hex').slice(0, 12);
    const dir = path.join(app.getPath('userData'), 'native');
    const exe = path.join(dir, `rubix-native-${hash}.exe`);
    const expected = '16bc9dfc792611837b4f9a96b2a8b8fef8dce190b42deeae0a3da09a5158b45b';
    const verified = file => fs.existsSync(file) && !fs.lstatSync(file).isSymbolicLink() &&
      crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === expected;
    if (hash === '408ff7176928' && verified(exe)) return exe;
    fs.mkdirSync(dir, { recursive: true });
    for (const old of fs.readdirSync(dir)) if (/^rubix-native-.*\.exe$/.test(old)) try { fs.unlinkSync(path.join(dir, old)); } catch {}
    const bundled = path.join(__dirname, 'bin', 'rubix-native.exe');
    let bundledHash = '';
    try { bundledHash = fs.readFileSync(path.join(__dirname, 'bin', 'rubix-native.sha'), 'utf8').trim(); } catch {}
    if (bundledHash === hash) {
      if (!verified(bundled)) throw Error('Native service integrity check failed');
      const temp = exe + '.' + crypto.randomUUID();
      fs.copyFileSync(bundled, temp, fs.constants.COPYFILE_EXCL);
      fs.renameSync(temp,exe);
      return exe;
    }
    if (app.isPackaged) throw Error('Native helper needs rebuilding');
    // No matching prebuilt helper: build it with the C# compiler that ships with Windows PowerShell.
    const cs = path.join(dir, 'RubixNative.cs');
    fs.writeFileSync(cs, source);
    const command = `Add-Type -Path ${quote(cs)} -OutputAssembly ${quote(exe)} -OutputType ConsoleApplication -ReferencedAssemblies System,System.Core,System.Web.Extensions`;
    await new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 60000 }, err => err || !fs.existsSync(exe) ? reject(err || Error('build failed')) : resolve()));
    return exe;
  }
  function settleAll() {
    for (const { resolve, timer } of pending.values()) { clearTimeout(timer); resolve(unavailable); }
    pending.clear();
  }
  function onLine(line) {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (!message || typeof message !== 'object') return;
    if (typeof message.event === 'string') { try { listener?.(message); } catch {} return; }
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id); clearTimeout(entry.timer);
    delete message.id;
    entry.resolve(message);
  }
  const ensure = () => starting || (starting = prepare().then(exe => new Promise((resolve, reject) => {
    const proc = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const gone = () => { if (child === proc) child = null; starting = null; buffer = ''; settleAll(); };
    proc.once('error', err => { gone(); reject(err); });
    proc.once('exit', gone);
    proc.once('spawn', () => { child = proc; resolve(); });
    proc.stdin.on('error', () => {});
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', chunk => {
      buffer += chunk;
      if (buffer.length > 1024 * 1024) buffer = '';
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1); if (line) onLine(line); }
    });
  })).catch(err => { starting = null; throw err; }));

  return {
    available: true,
    on(fn) { listener = fn; },
    async request(cmd, args = {}, timeout = 8000) {
      try { await ensure(); } catch { return unavailable; }
      if (!child) return unavailable;
      const id = ++seq;
      return new Promise(resolve => {
        const timer = setTimeout(() => { pending.delete(id); resolve({ ok: false, error: 'Windows native service did not answer.' }); }, timeout);
        pending.set(id, { resolve, timer });
        try { child.stdin.write(JSON.stringify({ ...args, id, cmd }) + '\n'); } catch { pending.delete(id); clearTimeout(timer); resolve(unavailable); }
      });
    },
    // Closing stdin makes the helper resume every paused game and exit, also when the launcher crashes.
    stop() { try { child?.stdin.end(); } catch {} },
  };
};
