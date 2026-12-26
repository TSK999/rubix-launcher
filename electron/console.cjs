// Console Mode native integration. Every capability is a narrow, explicitly
// named IPC method — the renderer never gets a generic command runner.
const { app, ipcMain, globalShortcut } = require("electron");
const { execFile, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const isWin = process.platform === "win32";

function run(file, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true }, (error, stdout) => {
      resolve({ ok: !error, stdout: String(stdout || ""), error: error ? String(error.message) : undefined });
    });
  });
}

const AUDIO_CS = `
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, System.Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, System.Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref System.Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public class RubixAudio {
  static IAudioEndpointVolume Vol() {
    var enumerator = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev = null;
    Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out dev));
    IAudioEndpointVolume epv = null;
    var epvid = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(dev.Activate(ref epvid, 23, 0, out epv));
    return epv;
  }
  public static float Volume {
    get { float v = -1; Marshal.ThrowExceptionForHR(Vol().GetMasterVolumeLevelScalar(out v)); return v; }
    set { Marshal.ThrowExceptionForHR(Vol().SetMasterVolumeLevelScalar(value, System.Guid.Empty)); }
  }
}
'@
`;

function powershell(script) {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], 15000);
}

async function steamRoot() {
  if (!isWin) return null;
  const res = await run("reg", ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"]);
  const m = res.stdout.match(/SteamPath\s+REG_SZ\s+(.+)/i);
  const candidates = [
    m && m[1].trim(),
    "C:\\Program Files (x86)\\Steam",
    "C:\\Program Files\\Steam",
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(path.join(c, "steamapps"))) || null;
}

async function steamInstalledIds() {
  const root = await steamRoot();
  if (!root) return null;
  const libs = new Set([root]);
  try {
    const vdf = fs.readFileSync(path.join(root, "steamapps", "libraryfolders.vdf"), "utf8");
    for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(m[1].replace(/\\\\/g, "\\"));
  } catch (_) {}
  const ids = [];
  for (const lib of libs) {
    try {
      for (const f of fs.readdirSync(path.join(lib, "steamapps"))) {
        const m = f.match(/^appmanifest_(\d+)\.acf$/);
        if (m) ids.push(Number(m[1]));
      }
    } catch (_) {}
  }
  return ids;
}

// Split a launch-argument string into argv without ever touching a shell.
function splitArgs(input) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(input || "").slice(0, 2000)))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

module.exports = function registerConsoleIpc(getWindow, openOverlay, registrar = ipcMain) {
  const win = () => {
    const w = getWindow();
    return w && !w.isDestroyed() ? w : null;
  };
  let overlayAccelerator = null;

  const applyOverlayShortcut = () => {
    if (!overlayAccelerator) return { ok: true, accelerator: null };
    try {
      if (globalShortcut.isRegistered(overlayAccelerator)) return { ok: true, accelerator: overlayAccelerator };
      const ok = globalShortcut.register(overlayAccelerator, () => {
        const w = win();
        if (!w) return;
        if (openOverlay) openOverlay();
        else { if (w.isMinimized()) w.restore(); w.show(); w.focus(); w.webContents.send("console:overlay-shortcut"); }
      });
      return { ok: !!ok, accelerator: overlayAccelerator, error: ok ? undefined : "Shortcut is already in use" };
    } catch (err) {
      return { ok: false, error: String(err && err.message) };
    }
  };

  registrar.handle("console:window-state", () => {
    const w = win();
    if (!w) return { ok: false };
    return { ok: true, fullscreen: w.isFullScreen(), minimized: w.isMinimized(), focused: w.isFocused() };
  });
  registrar.handle("console:set-fullscreen", (_e, value) => {
    const w = win();
    if (!w) return { ok: false };
    w.setFullScreen(!!value);
    return { ok: true, fullscreen: !!value };
  });
  registrar.handle("console:minimize", () => {
    const w = win();
    if (!w) return { ok: false };
    w.minimize();
    return { ok: true };
  });
  registrar.handle("console:restore", () => {
    const w = win();
    if (!w) return { ok: false };
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
    return { ok: true };
  });

  registrar.handle("console:get-startup", () => {
    try {
      return { ok: true, openAtLogin: app.getLoginItemSettings().openAtLogin };
    } catch (err) {
      return { ok: false, error: String(err && err.message) };
    }
  });
  registrar.handle("console:set-startup", (_e, value) => {
    try {
      app.setLoginItemSettings({ openAtLogin: !!value });
      return { ok: true, openAtLogin: app.getLoginItemSettings().openAtLogin };
    } catch (err) {
      return { ok: false, error: String(err && err.message) };
    }
  });

  registrar.handle("console:power", async (_e, action) => {
    if (!isWin) return { ok: false, error: "Power controls are only available on Windows" };
    if (action === "sleep") return run("rundll32.exe", ["powrprof.dll,SetSuspendState", "0,1,0"]);
    if (action === "restart") return run("shutdown.exe", ["/r", "/t", "0"]);
    if (action === "shutdown") return run("shutdown.exe", ["/s", "/t", "0"]);
    return { ok: false, error: "Unknown power action" };
  });

  registrar.handle("console:volume-get", async () => {
    if (!isWin) return { ok: false, error: "System volume is only available on Windows" };
    const res = await powershell(`${AUDIO_CS}\n[RubixAudio]::Volume`);
    const v = parseFloat(res.stdout.trim().replace(",", "."));
    if (!res.ok || Number.isNaN(v)) return { ok: false, error: res.error || "Could not read volume" };
    return { ok: true, volume: Math.max(0, Math.min(1, v)) };
  });
  registrar.handle("console:volume-set", async (_e, value) => {
    if (!isWin) return { ok: false, error: "System volume is only available on Windows" };
    const v = Math.max(0, Math.min(1, Number(value)));
    if (Number.isNaN(v)) return { ok: false, error: "Invalid volume" };
    const res = await powershell(`${AUDIO_CS}\n[RubixAudio]::Volume = ${v.toFixed(3)}`);
    return res.ok ? { ok: true, volume: v } : { ok: false, error: res.error };
  });

  registrar.handle("console:storage", async () => {
    const roots = isWin
      ? "CDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((l) => `${l}:\\`).filter((r) => fs.existsSync(r))
      : ["/"];
    const drives = [];
    for (const root of roots) {
      try {
        const s = await fs.promises.statfs(root);
        drives.push({ name: root, total: s.blocks * s.bsize, free: s.bavail * s.bsize });
      } catch (_) {}
    }
    return { ok: drives.length > 0, drives };
  });

  registrar.handle("console:system-info", () => ({
    ok: true,
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    cpu: (os.cpus()[0] || {}).model || "",
    totalMem: os.totalmem(),
    freeMem: os.freemem(),
    appVersion: app.getVersion(),
  }));

  registrar.handle("console:steam-installed", async () => {
    const ids = await steamInstalledIds();
    return ids ? { ok: true, appIds: ids } : { ok: false, error: "Steam installation not found" };
  });

  registrar.handle("console:game-running", async (_e, payload) => {
    if (!isWin) return { ok: true, supported: false, running: false };
    const appId = Number(payload && payload.steamAppId);
    if (Number.isInteger(appId) && appId > 0) {
      const res = await run("reg", ["query", `HKCU\\Software\\Valve\\Steam\\Apps\\${appId}`, "/v", "Running"]);
      return { ok: true, supported: res.ok, running: /Running\s+REG_DWORD\s+0x1\b/i.test(res.stdout) };
    }
    const exe = payload && typeof payload.exePath === "string" ? path.basename(payload.exePath) : "";
    if (/^[\w .()+-]+\.exe$/i.test(exe)) {
      const res = await run("tasklist", ["/FI", `IMAGENAME eq ${exe}`, "/NH", "/FO", "CSV"]);
      return { ok: true, supported: res.ok, running: res.stdout.toLowerCase().includes(`"${exe.toLowerCase()}"`) };
    }
    return { ok: true, supported: false, running: false };
  });

  registrar.handle("console:launch-with-args", async (_e, payload) => {
    const target = payload && typeof payload.path === "string" ? payload.path.trim() : "";
    if (!/\.exe$/i.test(target) || !path.isAbsolute(target) || !fs.existsSync(target)) {
      return { ok: false, error: "Launch arguments are only supported for local .exe games" };
    }
    try {
      const child = spawn(target, splitArgs(payload.args), {
        detached: true,
        stdio: "ignore",
        cwd: path.dirname(target),
      });
      return await new Promise(resolve => {
        child.once('error', error => resolve({ ok: false, error: error.message }));
        child.once('spawn', () => { child.unref(); resolve({ ok: true }); });
      });
    } catch (err) {
      return { ok: false, error: String(err && err.message) };
    }
  });

  registrar.handle("console:set-overlay-shortcut", (_e, accel) => {
    try {
      if (overlayAccelerator && globalShortcut.isRegistered(overlayAccelerator)) {
        globalShortcut.unregister(overlayAccelerator);
      }
    } catch (_) {}
    overlayAccelerator = typeof accel === "string" && accel.length > 0 && accel.length < 40 ? accel : null;
    return applyOverlayShortcut();
  });

  // main.cjs calls this after it re-registers the launcher hotkeys, which clears every shortcut.
  return { reapplyShortcuts: applyOverlayShortcut };
};
