const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const documentUrl = pathToFileURL(path.resolve(__dirname, '../dist/index.html')).href;
const local = url => typeof url === 'string' && url.split('#')[0] === documentUrl;
function bind(ipc, getWindow, writableRoots = () => []) {
  // A plain game program started without arguments needs no prompt. Anything that could run a
  // command (arguments, scripts, shortcuts, Windows' own programs) is asked about once and remembered.
  let approvals = null;
  const storeFile = () => path.join(require("electron").app.getPath("userData"), "launch-approvals.json");
  function remembered() {
    if (approvals) return approvals;
    approvals = new Set();
    try {
      const saved = JSON.parse(fs.readFileSync(storeFile(), "utf8"));
      if (Array.isArray(saved)) for (const id of saved.slice(-500)) if (typeof id === "string") approvals.add(id);
    } catch { /* no approvals saved yet */ }
    return approvals;
  }
  function remember(id) {
    const set = remembered();
    set.add(id);
    try { fs.writeFileSync(storeFile(), JSON.stringify([...set].slice(-500))); } catch { /* asked again next time */ }
  }
  async function approve(target, args="") {
    if (!executable(target) || typeof args!=="string" || args.length>2000) return false;
    // Folders Rubix itself downloads into never skip the prompt: a fetched file must not run unasked.
    if (plainGame(target, args) && !inside(target, writableRoots())) return true;
    const id=JSON.stringify([target,args]);
    if (remembered().has(id)) return true;
    const { dialog }=require("electron");
    const result = await dialog.showMessageBox(getWindow(), {
      type:"question", message:"Allow Rubix to start this?",
      detail:target+(args?"\nArguments: "+args:"")+"\n\nYou will not be asked about it again.", buttons:["Cancel","Allow"],
      defaultId:0, cancelId:0
    });
    if (result.response!==1) return false;
    remember(id);
    return true;
  }
  function frame(f) {
    const w = getWindow();
    return !!f && !!w && !w.isDestroyed() && f === w.webContents.mainFrame && local(f.url);
  }
  return {
    frame,
    media(wc, details) {
      return !!wc && wc === getWindow()?.webContents && details?.isMainFrame !== false && frame(wc.mainFrame);
    },
    handle(name, handler) {
      ipc.handle(name, async (event, ...args) => {
        if (event.sender !== getWindow()?.webContents || !frame(event.senderFrame))
          return { ok: false, error: 'Untrusted document.' };
        if (name==="launch-game" && !gameUrl(String(args[0]||"").trim()) &&
            !await approve(String(args[0]||"").trim())) return {ok:false,error:"Launch declined or invalid target"};
        if (name==="console:launch-with-args" && !await approve(args[0]?.path,args[0]?.args))
          return {ok:false,error:"Launch declined or invalid target"};
        if (name==="console:power") {
          const { dialog }=require("electron");
          const action=args[0];
          if (!["sleep","shutdown","restart"].includes(action) || (await dialog.showMessageBox(getWindow(), {
            type:"warning",message:"Confirm system action: "+action,buttons:["Cancel","Continue"],cancelId:0,defaultId:0
          })).response!==1) return {ok:false,error:"Action declined"};
        }
        if (!frame(event.senderFrame)) return {ok:false,error:"Document changed"};
        return handler(event, ...args);
      });
    }
  };
}
function protect(win, shell) {
  function external(url) {
    try {
      const u = new URL(url);
      if (['https:', 'http:'].includes(u.protocol) && !u.username && !u.password)
        void shell.openExternal(u.href).catch(() => {});
    } catch { /* malformed links stay blocked */ }
  }
  win.webContents.setWindowOpenHandler(({url}) => { external(url); return {action:'deny'}; });
  win.webContents.on('will-navigate', (event, url) => {
    if (!local(url)) { event.preventDefault(); external(url); }
  });
  win.webContents.on('will-redirect', (event, url) => { if (!local(url)) event.preventDefault(); });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
}
function executable(target) {
  return typeof target === 'string' && path.isAbsolute(target) && !target.startsWith('\\\\') &&
    (process.platform !== 'win32' || /^[a-z]:[\\/].+\.(exe|lnk|bat|cmd)$/i.test(target)) && fs.existsSync(target);
}
function plainGame(target, args) {
  if (args || process.platform !== 'win32' || !/\.exe$/i.test(target)) return false;
  const file = path.win32.normalize(target).toLowerCase();
  const system = path.win32.normalize(process.env.SystemRoot || 'C:\\Windows').toLowerCase();
  return file !== system && !file.startsWith(system + '\\');
}
const real = file => { try { return fs.realpathSync.native(file); } catch { return path.resolve(file); } };
/** Whether the file lies in, or is, one of the given folders (links resolved, Windows paths compared without case). */
function inside(target, roots) {
  const fold = p => (process.platform === 'win32' ? p.toLowerCase() : p);
  const file = fold(real(target));
  return roots.some(root => {
    if (typeof root !== 'string' || !root) return false;
    const dir = fold(real(root)).replace(/[\\/]+$/, '');
    return file === dir || file.startsWith(dir + path.sep);
  });
}
function gameUrl(target) {
  try {
    const u = new URL(target);
    return /^(https?|steam|com\.epicgames\.launcher|epicgames|origin2?|uplay|battlenet|goggalaxy|xbox|minecraft):$/i.test(u.protocol)
      && !u.username && !u.password && !/[\x00-\x1f]/.test(target);
  } catch { return false; }
}
const spawnResult = child => new Promise(resolve => {
  child.once('error', error => resolve({ok:false,error:error.message}));
  child.once('spawn', () => { child.unref(); resolve({ok:true}); });
});
module.exports = { bind, protect, executable, gameUrl, plainGame, inside, spawnResult };
