// Automatic game soundtracks: looks albums and tracks up on KHInsider for Console Mode.
// Three narrow IPC methods (search, album, track); pages load one at a time in a hidden,
// sandboxed browser window (the site sits behind a browser check that plain HTTP requests fail),
// throttled and cached on disk. Audio is never saved — only the stream address is returned.
const { app, ipcMain, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const ORIGIN = "https://downloads.khinsider.com";
const GAP_MS = 1500; // minimum pause between page loads
const PAGE_TIMEOUT_MS = 25000;
const TTL = { search: 30 * 864e5, album: 30 * 864e5, track: 7 * 864e5 };
const MAX_CACHE = 3000;

// ---- Page scripts: run inside the loaded page and return plain data. ----
const READY = `(() => !/just a moment|attention required/i.test(document.title) && !!document.body && document.readyState !== "loading")()`;

const SEARCH_JS = `(() => {
  const albumPath = /^\\/game-soundtracks\\/album\\/([^\\/?#]+)\\/?$/;
  const here = location.pathname.match(albumPath);
  if (here) { // a single hit redirects straight to the album
    const h = document.querySelector("#pageContent h2, h2");
    return [{ slug: here[1], title: (h ? h.textContent : here[1]).trim(), platforms: "", type: "", year: "" }];
  }
  const out = [], seen = new Set();
  const rows = document.querySelectorAll("table.albumList tr");
  const scan = rows.length ? Array.from(rows) : Array.from(document.querySelectorAll("#pageContent a, a")).map((a) => a.closest("tr") || a);
  for (const row of scan) {
    const links = row.matches && row.matches("a") ? [row] : Array.from(row.querySelectorAll("a[href*='/game-soundtracks/album/']"));
    const a = links.find((l) => l.textContent.trim()) ;
    if (!a) continue;
    const m = new URL(a.href, location.href).pathname.match(albumPath);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    const cells = row.querySelectorAll ? Array.from(row.querySelectorAll("td")).map((td) => td.textContent.replace(/\\s+/g, " ").trim()) : [];
    const title = a.textContent.replace(/\\s+/g, " ").trim();
    const rest = cells.filter((c) => c && c !== title);
    out.push({
      slug: m[1], title,
      platforms: rest.find((c) => !/^\\d{4}$/.test(c) && !/^(soundtrack|gamerip|arrangement|remix|single|compilation|inspired by)/i.test(c)) || "",
      type: rest.find((c) => /^(soundtrack|gamerip|arrangement|remix|single|compilation|inspired by)/i.test(c)) || "",
      year: rest.find((c) => /^\\d{4}$/.test(c)) || "",
    });
    if (out.length >= 40) break;
  }
  return out;
})()`;

const ALBUM_JS = `(() => {
  const h = document.querySelector("#pageContent h2, h2");
  const tracks = [], seen = new Set();
  const rows = document.querySelectorAll("#songlist tr");
  for (const row of rows) {
    const links = Array.from(row.querySelectorAll("a[href]")).filter((a) => /\\.(mp3|ogg|flac|m4a)$/i.test(new URL(a.href, location.href).pathname));
    if (!links.length) continue;
    const p = new URL(links[0].href, location.href).pathname;
    if (seen.has(p)) continue;
    seen.add(p);
    const texts = links.map((a) => a.textContent.replace(/\\s+/g, " ").trim()).filter(Boolean);
    const name = texts.find((t) => !/^\\d+:\\d\\d(:\\d\\d)?$/.test(t) && !/^[\\d.,]+\\s*[KMG]B$/i.test(t)) || decodeURIComponent(decodeURIComponent(p.split("/").pop())).replace(/\\.[a-z0-9]+$/i, "");
    const dur = texts.find((t) => /^\\d+:\\d\\d(:\\d\\d)?$/.test(t)) || "";
    const seconds = dur ? dur.split(":").reduce((s, x) => s * 60 + Number(x), 0) : 0;
    tracks.push({ name, path: p, seconds });
    if (tracks.length >= 400) break;
  }
  return { title: h ? h.textContent.replace(/\\s+/g, " ").trim() : "", tracks };
})()`;

const TRACK_JS = `(() => {
  const ok = (u) => /^https:\\/\\/[^\\s]+\\.(mp3|ogg|m4a)(\\?[^\\s]*)?$/i.test(u || "") && !/downloads\\.khinsider\\.com/i.test(u);
  const audio = document.querySelector("audio#audio, audio");
  if (audio && ok(audio.src)) return { url: audio.src };
  const src = document.querySelector("audio source");
  if (src && ok(src.src)) return { url: src.src };
  const a = Array.from(document.querySelectorAll("a[href]")).map((x) => x.href).find(ok);
  return { url: a || null };
})()`;

module.exports = function registerSoundtrackIpc(registrar = ipcMain) {
  const cacheFile = path.join(app.getPath("userData"), "khinsider-cache.json");
  let cache = {};
  try {
    cache = JSON.parse(fs.readFileSync(cacheFile, "utf8")) || {};
  } catch (_) {}
  let saveTimer = null;
  const saveCache = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      const keys = Object.keys(cache);
      if (keys.length > MAX_CACHE) {
        keys.sort((a, b) => cache[a].t - cache[b].t).slice(0, keys.length - MAX_CACHE).forEach((k) => delete cache[k]);
      }
      fs.writeFile(cacheFile, JSON.stringify(cache), () => {});
    }, 2000);
  };

  let win = null;
  let idleTimer = null;
  const getWin = () => {
    if (idleTimer) clearTimeout(idleTimer);
    // The hidden window is dropped after a minute without lookups.
    idleTimer = setTimeout(() => {
      if (win && !win.isDestroyed()) win.destroy();
      win = null;
    }, 60000);
    if (win && !win.isDestroyed()) return win;
    win = new BrowserWindow({
      show: false,
      width: 1024,
      height: 768,
      webPreferences: {
        partition: "persist:rubix-soundtracks",
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        images: false,
        backgroundThrottling: false,
      },
    });
    win.webContents.setAudioMuted(true);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    // Only the soundtrack site itself may be navigated to.
    win.webContents.on("will-navigate", (e, url) => {
      if (!url.startsWith(ORIGIN + "/")) e.preventDefault();
    });
    return win;
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let chain = Promise.resolve();
  let lastAt = 0;

  /** Loads one page (queued, throttled) and returns what `script` extracts from it. */
  const scrape = (pagePath, script) => {
    const job = chain.then(async () => {
      const wait = lastAt + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      const w = getWin();
      try {
        await Promise.race([
          w.loadURL(ORIGIN + pagePath).catch((err) => {
            // A redirect aborts the first load (ERR_ABORTED); the page still arrives.
            if (!/ERR_ABORTED/.test(String(err && err.message))) throw err;
          }),
          sleep(PAGE_TIMEOUT_MS).then(() => {
            throw new Error("timeout");
          }),
        ]);
        const deadline = Date.now() + PAGE_TIMEOUT_MS;
        for (;;) {
          const ready = await w.webContents.executeJavaScript(READY, true).catch(() => false);
          if (ready) break;
          if (Date.now() > deadline) throw new Error("The soundtrack source did not let the request through");
          await sleep(500);
        }
        if (!w.webContents.getURL().startsWith(ORIGIN + "/")) throw new Error("Unexpected page");
        return await w.webContents.executeJavaScript(script, true);
      } finally {
        lastAt = Date.now();
      }
    });
    chain = job.catch(() => {});
    return job;
  };

  const cached = async (kind, key, load) => {
    const k = `${kind}:${key}`;
    const hit = cache[k];
    if (hit && Date.now() - hit.t < TTL[kind]) return { ok: true, cached: true, ...hit.v };
    try {
      const v = await load();
      cache[k] = { t: Date.now(), v };
      saveCache();
      return { ok: true, cached: false, ...v };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  };

  const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
  // /game-soundtracks/album/<slug>/<file>, the file part still percent-encoded as the site links it.
  const TRACK_PATH = /^\/game-soundtracks\/album\/[A-Za-z0-9][A-Za-z0-9._-]{0,200}\/[A-Za-z0-9%._~!'()*+,;=@&$-]{1,400}$/;

  registrar.handle("console:ost-search", (_e, query) => {
    if (typeof query !== "string") return { ok: false, error: "Invalid query" };
    const q = query.replace(/\s+/g, " ").trim().slice(0, 100);
    if (q.length < 2) return { ok: false, error: "Invalid query" };
    return cached("search", q.toLowerCase(), async () => ({
      albums: (await scrape(`/search?search=${encodeURIComponent(q)}`, SEARCH_JS)) || [],
    }));
  });

  registrar.handle("console:ost-album", (_e, slug) => {
    if (typeof slug !== "string" || !SLUG.test(slug)) return { ok: false, error: "Invalid album" };
    return cached("album", slug, async () => {
      const res = await scrape(`/game-soundtracks/album/${slug}`, ALBUM_JS);
      const tracks = ((res && res.tracks) || []).filter((t) => TRACK_PATH.test(t.path));
      return { title: (res && res.title) || "", tracks };
    });
  });

  registrar.handle("console:ost-track", (_e, payload) => {
    const p = payload && typeof payload.path === "string" ? payload.path : "";
    if (!TRACK_PATH.test(p)) return { ok: false, error: "Invalid track" };
    if (payload.fresh) delete cache[`track:${p}`];
    return cached("track", p, async () => {
      const res = await scrape(p, TRACK_JS);
      if (!res || !res.url) throw new Error("No playable audio on that page");
      return { url: res.url };
    });
  });

  app.on("before-quit", () => {
    if (win && !win.isDestroyed()) win.destroy();
  });
};
