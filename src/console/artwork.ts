import type { Game } from '@/lib/game-types';
import type { GameCustomization } from './customization';
import { supabase } from '@/integrations/supabase/client';

const squareArt = new Map<string, string>();
export type ArtSlot = 'cover' | 'background' | 'logo';
export const steamArt = (id: number, file: string) => `https://cdn.akamai.steamstatic.com/steam/apps/${id}/${file}`;
export const verifiedSteamId = (id?: number) => Number.isInteger(id) && id! > 0 && id! <= 2147483647;
/** Manual references always win. Steam has portrait capsules, not guaranteed square assets. */
/** A cover the owner uploaded themselves always outranks discovered artwork. */
const uploadedCover = (g: Game) => /^(data:|file:)/.test(g.cover ?? '') ? g.cover : undefined;
export function artworkFor(g: Game, c: GameCustomization) {
  const steam = (file: string) => verifiedSteamId(g.steamAppId) ? steamArt(g.steamAppId!, file) : undefined;
  const list = (...xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
  return {
    cover: list(c.cover, uploadedCover(g), squareArt.get(g.id), remoteSquare(g), g.cover?.includes('steamstatic.com') ? undefined : g.cover),
    background: list(c.background, steam('library_hero_2x.jpg'), steam('library_hero.jpg'), remoteExtra(g, 'h'), g.cover, c.cover),
    logo: list(c.logo, steam('logo.png'), remoteExtra(g, 'l')),
  };
}
export function suitableArtwork(slot: ArtSlot, width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || height <= 0) return false;
  const ratio = width / height;
  return slot === 'cover' ? width >= 256 && height >= 256 && ratio >= .9 && ratio <= 1.1
    : slot === 'background' ? width >= 960 && ratio >= 1.6 && ratio <= 3.6
    : width >= 256 && height >= 64 && ratio >= .5 && ratio <= 10;
}
// Memory references only; the desktop handler owns the bounded on-disk cache.
const resolved = new Map<string, string>();
const pending = new Map<string, Promise<string | undefined>>();
export const cachedArtwork = (url: string) => resolved.get(url);
export async function cacheArtwork(url: string, refresh = false) {
  const api = window.rubix?.console?.artworkGet;
  if (!api || !/^https:\/\/cdn\.akamai\.steamstatic\.com\/steam\/apps\/[1-9]\d{0,9}\/(library_600x900\.jpg|library_hero\.jpg|logo\.png|header\.jpg)$/.test(url)) return undefined;
  if (!refresh && resolved.has(url)) return resolved.get(url);
  if (pending.has(url)) return pending.get(url);
  const job = api({ url, refresh }).then(result => {
    if (result.ok && result.dataUrl) { resolved.delete(url); resolved.set(url, result.dataUrl);
      let bytes = [...resolved.values()].reduce((n,value) => n + value.length, 0);
      for (const [key,value] of resolved) { if (bytes <= 32 * 1024 * 1024) break; resolved.delete(key); bytes -= value.length; }
      return result.dataUrl; }
    return undefined;
  }).catch(() => undefined).finally(() => pending.delete(url));
  pending.set(url, job);
  return job;
}
// SteamGridDB artwork: only image addresses are remembered, in a bounded store separate from the library and customizations.
// v2: picks are quality-checked candidates, so earlier first-result picks are not reused.
const REMOTE_KEY = 'rubix-console-square-art:v2', REMOTE_MAX = 600, DAY = 86400000;
const REMOTE_URL = /^https:\/\/cdn2\.steamgriddb\.com\/grid\/[a-f0-9]{32}\.(png|jpg|jpeg|webp)$/;
const THUMB_URL = /^https:\/\/cdn2\.steamgriddb\.com\/(thumb|grid)\/[a-f0-9]{32}\.(png|jpg|jpeg|webp)$/;
const HERO_URL = /^https:\/\/cdn2\.steamgriddb\.com\/hero\/[a-f0-9]{32}\.(png|jpg|jpeg|webp)$/;
const LOGO_URL = /^https:\/\/cdn2\.steamgriddb\.com\/logo\/[a-f0-9]{32}\.png$/;
type RemoteEntry = { u?: string; h?: string; l?: string; t: number };
export type CoverCandidate = { url: string; thumb: string; size: number; quality: 'clean' | 'plain' | 'rejected' | 'unchecked'; reason?: string };
let remote: Map<string, RemoteEntry> | undefined;
const remoteKey = (g: Pick<Game, 'title' | 'steamAppId'>) => verifiedSteamId(g.steamAppId) ? `s:${g.steamAppId}` : `t:${(g.title ?? '').trim().toLowerCase()}`;
const allowed = (value: unknown, pattern: RegExp) => typeof value === 'string' && pattern.test(value) ? value : undefined;
function remoteStore() {
  if (remote) return remote;
  remote = new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(REMOTE_KEY) ?? '{}');
    for (const [key, entry] of Object.entries(saved as Record<string, RemoteEntry>))
      if (entry && Number.isFinite(entry.t)) remote.set(key, { u: allowed(entry.u, REMOTE_URL), h: allowed(entry.h, HERO_URL), l: allowed(entry.l, LOGO_URL), t: entry.t });
  } catch { /* an unreadable artwork cache is simply rebuilt */ }
  return remote;
}
function rememberRemote(key: string, found: Omit<RemoteEntry, 't'> = {}) {
  const store = remoteStore(); store.delete(key); store.set(key, { ...found, t: Date.now() });
  for (const oldest of store.keys()) { if (store.size <= REMOTE_MAX) break; store.delete(oldest); }
  try { localStorage.setItem(REMOTE_KEY, JSON.stringify(Object.fromEntries(store))); } catch { /* memory copy still serves this session */ }
}
const remoteSquare = (g: Game) => remoteStore().get(remoteKey(g))?.u;
const remoteExtra = (g: Game, kind: 'h' | 'l') => remoteStore().get(remoteKey(g))?.[kind];
/** Found artwork is reused for 30 days, "nothing found" for 7; failures are never remembered. */
const remoteFresh = (g: Game) => { const e = remoteStore().get(remoteKey(g)); return !!e && Date.now() - e.t < (e.u ? 30 : 7) * DAY; };
/** True while a tile is still waiting for its first artwork answer, so it can stay quiet instead of flashing a title. */
export const artworkPending = (g: Game, c: GameCustomization) => !c.cover && !uploadedCover(g) && !squareArt.has(g.id) && !!g.title?.trim() && !remoteStore().has(remoteKey(g)) && !lookupStopped;
let lookupStopped = false;
export const resetRemoteArtworkForTests = () => { remote = undefined; lookupStopped = false; };
type Lookup = { ok: boolean; candidates: CoverCandidate[] } | undefined;
/** One provider lookup. Steam games already have official backgrounds and logos, so only other games ask for them. */
async function lookup(game: Game): Promise<Lookup> {
  const steam = verifiedSteamId(game.steamAppId);
  const { data, error } = await supabase.functions.invoke('steamgriddb-artwork', {
    body: { title: game.title.trim().slice(0, 120), ...(steam ? { steamAppId: game.steamAppId } : { extras: true }) },
  });
  if (error || !data || typeof data.ok !== 'boolean') return undefined;
  const candidates: CoverCandidate[] = (Array.isArray(data.candidates) ? data.candidates : [])
    .filter((c: CoverCandidate) => c && REMOTE_URL.test(c.url) && THUMB_URL.test(c.thumb) && Number.isFinite(c.size) && ['clean', 'plain', 'rejected', 'unchecked'].includes(c.quality))
    .slice(0, 24).map((c: CoverCandidate) => ({ url: c.url, thumb: c.thumb, size: c.size, quality: c.quality, reason: typeof c.reason === 'string' ? c.reason.slice(0, 40) : undefined }));
  const url = data.ok ? allowed(data.url, REMOTE_URL) : undefined;
  if (data.ok && !url) return undefined; // An answer outside the allowlist is ignored, never remembered.
  rememberRemote(remoteKey(game), { u: url, h: allowed(data.hero, HERO_URL), l: allowed(data.logo, LOGO_URL) });
  window.dispatchEvent(new Event('rubix:artwork-discovered'));
  return { ok: !!url, candidates };
}
/** Every candidate for one game, best first, for choosing a cover by hand. Never changes the library or a manual cover. */
export async function coverCandidates(game: Game): Promise<CoverCandidate[] | undefined> {
  if (!game.title?.trim() || !(await supabase.auth.getSession()).data.session) return undefined;
  return (await lookup(game).catch(() => undefined))?.candidates;
}
async function warmRemoteSquares(games: Game[], customs: Record<string, GameCustomization>, signal: AbortSignal) {
  const wanted = games.filter(g => g.title?.trim() && !customs[g.id]?.cover && !uploadedCover(g) && !squareArt.has(g.id) && !remoteFresh(g));
  if (!wanted.length) return;
  if (!(await supabase.auth.getSession()).data.session) { lookupStopped = true; window.dispatchEvent(new Event('rubix:artwork-discovered')); return; }
  for (const game of wanted) {
    if (signal.aborted) return;
    if (squareArt.has(game.id) || remoteFresh(game)) continue;
    // Offline, signed out or provider trouble: stop quietly and retry on a later visit.
    if (!(await lookup(game))) { lookupStopped = true; window.dispatchEvent(new Event('rubix:artwork-discovered')); return; }
  }
}
/** Local Steam squares first, then SteamGridDB; cancellation stops scheduling and never alters library/customizations. */
export async function warmArtwork(games: Game[], customs: Record<string, GameCustomization>, signal: AbortSignal) {
  const desktop = !!window.rubix?.console?.artworkGet;
  if (desktop) for (const game of games.slice(0, 16)) {
    if (signal.aborted) return;
    if (customs[game.id]?.cover || squareArt.has(game.id)) continue;
    const result = await window.rubix?.console?.artworkDiscover?.({ title: game.title, ...(verifiedSteamId(game.steamAppId) ? { steamAppId: game.steamAppId } : {}) });
    if (result?.ok && result.dataUrl) { squareArt.set(game.id, result.dataUrl);
      let size = [...squareArt.values()].reduce((n,s) => n+s.length,0);
      for (const [id,image] of squareArt) { if (squareArt.size <= 32 && size <= 32*1024**2) break; squareArt.delete(id); size -= image.length; } window.dispatchEvent(new Event('rubix:artwork-discovered')); }
  }
  const squares = warmRemoteSquares(games, customs, signal).catch(() => undefined);
  if (!desktop) return squares;
  const urls = [...new Set(games.flatMap(g => Object.values(artworkFor(g, customs[g.id] ?? {})).flat()))]
    .filter(url => /^https:\/\/cdn\.akamai\.steamstatic\.com\/steam\/apps\/\d+\//.test(url));
  let cursor = 0;
  await Promise.all([0, 1].map(async () => {
    while (!signal.aborted && cursor < urls.length) await cacheArtwork(urls[cursor++]);
  }));
  await squares;
}
