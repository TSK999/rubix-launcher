import { writeLocalJson } from "@/lib/library-storage";
// Automatic game soundtracks: finds each library game's theme on KHInsider through the
// desktop app, scores the candidates deterministically and remembers the result locally.
// A soundtrack the user set by hand always wins; nothing here touches it.
import { useSyncExternalStore } from "react";
import type { Game } from "@/lib/game-types";

export type OstAlbum = { slug: string; title: string; platforms?: string; type?: string; year?: string };
export type OstTrack = { name: string; path: string; seconds: number };
export type OstCandidate = { album: string; albumTitle: string; name: string; path: string; score: number; auto: boolean };
export type OstEntry = {
  status: "matched" | "none" | "error";
  /** Game title the lookup was made for; a renamed game is looked up again. */
  title: string;
  checkedAt: number;
  candidates: OstCandidate[];
  index: number;
  url?: string;
  message?: string;
};

export type OstApi = {
  search: (query: string) => Promise<{ ok: boolean; error?: string; albums?: OstAlbum[] }>;
  album: (slug: string) => Promise<{ ok: boolean; error?: string; title?: string; tracks?: OstTrack[] }>;
  track: (path: string, fresh?: boolean) => Promise<{ ok: boolean; error?: string; url?: string }>;
};

export const ALBUM_MIN = 85;
export const TRACK_MIN = 55;
const MAX_CANDIDATES = 8;
const RETRY_NONE_MS = 14 * 864e5;

// ------------------------------------------------------------------ text

const ROMAN: Record<string, string> = { ii: "2", iii: "3", iv: "4", vi: "6", vii: "7", viii: "8", ix: "9", xi: "11", xii: "12", xiii: "13", xiv: "14", xv: "15", xvi: "16" };

/** Lower-case, accent-free, punctuation-free tokens with roman numerals as digits and "the" dropped. */
export const tokens = (s: string): string[] =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[™®©]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((t) => t && t !== "the")
    .map((t) => ROMAN[t] ?? t);

const EDITION = /\s*[-:–—(]?\s*\b(?:game of the year|goty|definitive|complete|deluxe|ultimate|enhanced|special|anniversary|gold|legendary|standard|digital|premium|collector'?s|[a-z0-9']+)?\s*edition\b\)?/gi;
const TRAILING = /\s*[-:–—(]?\s*\b(?:goty|remastered|remaster|hd|director'?s cut)\b\)?\s*$/i;

/** The game's own name without store decorations such as "Definitive Edition". */
export const cleanTitle = (title: string) =>
  title.replace(/[™®©]/g, "").replace(EDITION, "").replace(TRAILING, "").replace(/\s+/g, " ").trim() || title.trim();

/** Search phrases to try, most specific first. */
export const searchQueries = (title: string): string[] => {
  const clean = cleanTitle(title);
  const base = clean.split(/\s*[:–—]\s+|\s+-\s+/)[0].trim();
  const plain = tokens(clean).join(" ");
  const out: string[] = [];
  [clean, base, plain].forEach((q) => {
    if (q.length >= 2 && !out.some((o) => o.toLowerCase() === q.toLowerCase())) out.push(q);
  });
  return out;
};

// ---------------------------------------------------------------- scoring

const ALBUM_NOISE = new Set(["original", "soundtrack", "soundtracks", "ost", "official", "game", "video", "videogame", "music", "score", "gamerip", "album", "sound", "track", "tracks", "ost", "bgm", "audio"]);
const ALBUM_MINOR = new Set(["remastered", "remaster", "hd", "definitive", "edition", "complete", "anniversary", "extended", "deluxe", "digital", "expanded", "full", "windows", "pc", "steam", "switch", "ps4", "ps5", "xbox"]);
const ALBUM_REJECT = new Set(["remix", "remixes", "remixed", "arrange", "arranged", "arrangement", "arrangements", "piano", "tribute", "cover", "covers", "karaoke", "drama", "vocal", "jazz", "lofi", "medley", "trailer", "trailers", "demo", "beta", "prototype", "unreleased", "sfx", "voice", "voices", "effects", "dialogue", "mobile", "pachinko", "reimagined", "rearranged", "symphonic", "concert", "live"]);

const indexOfRun = (hay: string[], needle: string[]) => {
  for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((t, j) => hay[i + j] === t)) return i;
  return -1;
};
const isYear = (t: string) => /^(19[7-9]\d|20\d\d)$/.test(t);

/** 0–100: how sure we are that this album is the soundtrack of exactly this game. */
export const scoreAlbum = (gameTitle: string, album: OstAlbum): number => {
  const game = tokens(cleanTitle(gameTitle));
  if (!game.length) return 0;
  if (/arrang|remix|inspired|compilation/i.test(album.type ?? "")) return 0;
  // Bracketed parts of an album name are platforms, years and rip notes.
  const core = tokens(album.title.replace(/[([][^)\]]*[)\]]/g, " ")).filter((t) => !ALBUM_NOISE.has(t) || game.includes(t));
  if (!core.length) return 0;

  const at = indexOfRun(core, game);
  if (at >= 0) {
    const extras = [...core.slice(0, at), ...core.slice(at + game.length)];
    let score = 100;
    for (const t of extras) {
      if (ALBUM_REJECT.has(t)) return 0;
      if (/^\d+$/.test(t) && !isYear(t)) return 0; // a numbered sequel
      if (isYear(t)) continue;
      score -= ALBUM_MINOR.has(t) ? 4 : 20;
    }
    if (/gamerip/i.test(`${album.type ?? ""} ${album.title}`)) score -= 2; // prefer the official release
    return Math.max(0, score);
  }
  // The album carries a shorter form of the name ("Civilization VI" for "Sid Meier's Civilization VI").
  // Never confident enough to assign on its own, but offered under "Find another theme".
  const back = indexOfRun(game, core);
  if (back < 0 || core.length < 2) return 0;
  const missing = [...game.slice(0, back), ...game.slice(back + core.length)];
  if (missing.some((t) => /^\d+$/.test(t))) return 0; // a different numbered entry
  return Math.round(50 + 30 * (core.length / game.length));
};

const TRACK_REJECT = /\b(voices?|dialogues?|dialogs?|sfx|sound effects?|effects|jingles?|fanfare|game over|trailers?|remix(es|ed)?|arranged?|arrangement|karaoke|drama|interview|commentary|short ver(sion)?|tv size|demo|beta|unused|stinger|sound test|cutscene|ringtone|preview)\b/;
const TRACK_WEAK = /\b(reprise|ending|credits|staff roll|epilogue|finale|boss|battle|death|defeat|victory|shop)\b/;

/** 0–100: how well a track fits as the theme heard while the game is highlighted. */
export const scoreTrack = (gameTitle: string, track: OstTrack, index: number): number => {
  const game = tokens(cleanTitle(gameTitle)).join(" ");
  const n = tokens(track.name.replace(/^\s*\d+\s*[-.)]?\s+/, "")).join(" ");
  if (!n || TRACK_REJECT.test(n)) return 0;
  if (track.seconds > 0 && track.seconds < 40) return 0; // jingles and stingers
  let score: number;
  if (/\bmain menu\b|\bmenu (theme|music|screen|bgm)\b/.test(n)) score = 100;
  else if (/\btitle (screen|theme|music|bgm|menu)\b/.test(n)) score = 96;
  else if (/\bmain theme\b/.test(n)) score = 94;
  else if (n === game || n === `${game} theme` || n === `theme of ${game}` || n === `${game} main title`) score = 92;
  else if (/\bmenu\b/.test(n)) score = 90;
  else if (/\b(main )?titles?\b/.test(n)) score = 88;
  else if (/\b(opening|intro|introduction|prologue|overture)\b/.test(n)) score = 80;
  else if (/\btheme\b/.test(n)) score = 62;
  else if (index === 0) score = 58;
  else score = 20;
  if (TRACK_WEAK.test(n)) score = Math.min(score, 30);
  if (track.seconds > 600) score -= 15;
  return Math.max(0, score);
};

export const combine = (album: number, track: number) => Math.round(album * 0.6 + track * 0.4);

/** Ranks every usable track of the given albums; same input always gives the same order. */
export const rankCandidates = (
  gameTitle: string,
  albums: { album: OstAlbum; score: number; tracks: OstTrack[] }[],
): OstCandidate[] => {
  const all: (OstCandidate & { order: number })[] = [];
  albums.forEach(({ album, score: a, tracks }, ai) =>
    tracks.forEach((t, ti) => {
      const s = scoreTrack(gameTitle, t, ti);
      if (s <= 0) return;
      all.push({ album: album.slug, albumTitle: album.title, name: t.name, path: t.path, score: combine(a, s), auto: a >= ALBUM_MIN && s >= TRACK_MIN, order: ai * 1000 + ti });
    }),
  );
  return all
    .sort((x, y) => Number(y.auto) - Number(x.auto) || y.score - x.score || x.order - y.order)
    .slice(0, MAX_CANDIDATES)
    .map(({ order: _order, ...c }) => c);
};

/** Looks one game up. Network trouble gives "error" (retried later); no good match gives "none". */
export const findSoundtrack = async (title: string, api: OstApi, now = Date.now()): Promise<OstEntry> => {
  const base = { title, checkedAt: now, candidates: [] as OstCandidate[], index: 0 };
  const scored = new Map<string, { album: OstAlbum; score: number }>();
  for (const q of searchQueries(title)) {
    const res = await api.search(q);
    if (!res.ok) return { ...base, status: "error", message: res.error };
    (res.albums ?? []).forEach((album) => {
      const score = scoreAlbum(title, album);
      if (score > 0 && !scored.has(album.slug)) scored.set(album.slug, { album, score });
    });
    if ([...scored.values()].some((a) => a.score >= ALBUM_MIN)) break;
  }
  // Two best albums at most: every album is another page to load.
  const ranked = [...scored.values()].sort((a, b) => b.score - a.score);
  const sure = ranked.filter((a) => a.score >= ALBUM_MIN);
  // With a confident album the doubtful ones (a follow-up, a shorter name) are not worth a request.
  const best = (sure.length ? sure : ranked).slice(0, 2);
  if (!best.length) return { ...base, status: "none" };

  const withTracks: { album: OstAlbum; score: number; tracks: OstTrack[] }[] = [];
  for (const b of best) {
    const res = await api.album(b.album.slug);
    if (!res.ok) return { ...base, status: "error", message: res.error };
    withTracks.push({ ...b, tracks: res.tracks ?? [] });
  }
  const candidates = rankCandidates(title, withTracks);
  // Only a confident match with audio that actually resolves is assigned.
  for (let i = 0; i < candidates.length && i < 3; i++) {
    if (!candidates[i].auto) break;
    const res = await api.track(candidates[i].path);
    if (res.ok && res.url) return { ...base, status: "matched", candidates, index: i, url: res.url };
  }
  return { ...base, status: "none", candidates };
};

// ------------------------------------------------------------------ store

const KEY = "rubix:console-ost";
type OstMap = Record<string, OstEntry>;

const read = (): OstMap => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
};

let entries = read();
let progress = { running: false, done: 0, total: 0, current: "" };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const save = (next: OstMap) => {
  entries = next;
  try {
    writeLocalJson(KEY, entries);
  } catch {
    /* storage full — matches stay for this session */
  }
  emit();
};
const setEntry = (gameId: string, entry: OstEntry) => save({ ...entries, [gameId]: entry });
const setProgress = (p: Partial<typeof progress>) => {
  progress = { ...progress, ...p };
  emit();
};

export const getOstEntries = () => entries;
export const useOstEntries = () => useSyncExternalStore(subscribe, getOstEntries, getOstEntries);
export const useOstProgress = () => useSyncExternalStore(subscribe, () => progress, () => progress);

/** The desktop app's lookup service, or null in the browser and in older desktop builds. */
export const ostApi = (): OstApi | null => {
  const b = typeof window !== "undefined" ? window.rubix?.console : undefined;
  if (!b?.ostSearch || !b.ostAlbum || !b.ostTrack) return null;
  return { search: b.ostSearch, album: b.ostAlbum, track: (path, fresh) => b.ostTrack!({ path, fresh }) };
};

// ---------------------------------------------------------------- scanner

type Wanted = { id: string; title: string };
const queue: Wanted[] = [];
const triedThisSession = new Set<string>();
let working = false;

const needsLookup = (g: Wanted, now: number) => {
  const e = entries[g.id];
  if (!e || e.title !== g.title) return true;
  if (e.status === "error") return !triedThisSession.has(g.id);
  if (e.status === "none") return now - e.checkedAt > RETRY_NONE_MS;
  return false;
};

const work = async () => {
  if (working) return;
  const api = ostApi();
  if (!api) return;
  working = true;
  let failures = 0;
  setProgress({ running: true, done: 0, total: queue.length });
  while (queue.length) {
    const g = queue.shift()!;
    setProgress({ current: g.title });
    triedThisSession.add(g.id);
    let entry: OstEntry;
    try {
      entry = await findSoundtrack(g.title, api);
    } catch (err) {
      entry = { status: "error", title: g.title, checkedAt: Date.now(), candidates: [], index: 0, message: String(err) };
    }
    setEntry(g.id, entry);
    failures = entry.status === "error" ? failures + 1 : 0;
    setProgress({ done: progress.done + 1 });
    // The source is down or refusing us: stop asking until the next start or a manual rescan.
    if (failures >= 3) queue.length = 0;
  }
  working = false;
  setProgress({ running: false, current: "" });
};

/** Queues every game that still needs a lookup. Called whenever the library changes, so new games are picked up. */
export const syncSoundtracks = (games: Pick<Game, "id" | "title">[], skip: (gameId: string) => boolean) => {
  const now = Date.now();
  let added = 0;
  games.forEach((g) => {
    if (skip(g.id) || queue.some((q) => q.id === g.id) || !needsLookup(g, now)) return;
    queue.push({ id: g.id, title: g.title });
    added++;
  });
  if (added && working) setProgress({ total: progress.total + added });
  if (added) void work();
};

/** Forgets every automatic match and looks the whole library up again. */
export const rescanSoundtracks = (games: Pick<Game, "id" | "title">[], skip: (gameId: string) => boolean) => {
  queue.length = 0;
  triedThisSession.clear();
  save({});
  syncSoundtracks(games, skip);
};

/** Moves a game to its next candidate track. Resolves false when there is nothing else playable. */
export const nextTheme = async (gameId: string): Promise<boolean> => {
  const api = ostApi();
  const e = entries[gameId];
  if (!api || !e || e.candidates.length < 2) return false;
  for (let step = 1; step < e.candidates.length; step++) {
    const index = (e.index + step) % e.candidates.length;
    const res = await api.track(e.candidates[index].path);
    if (res.ok && res.url) {
      setEntry(gameId, { ...e, status: "matched", index, url: res.url });
      return true;
    }
  }
  return false;
};

/** Stream addresses can go stale; asks the source for the current one. */
export const refreshTheme = async (gameId: string): Promise<boolean> => {
  const api = ostApi();
  const e = entries[gameId];
  const c = e?.candidates[e.index];
  if (!api || !e || !c) return false;
  const res = await api.track(c.path, true);
  if (!res.ok || !res.url || res.url === e.url) return false;
  setEntry(gameId, { ...e, url: res.url });
  return true;
};

/** What plays for a game when nothing was set by hand. */
export const autoThemeOf = (gameId: string, map: OstMap = entries) => {
  const e = map[gameId];
  const c = e?.status === "matched" && e.url ? e.candidates[e.index] : undefined;
  return c ? { url: e.url!, name: c.name, album: c.albumTitle, score: c.score } : null;
};
