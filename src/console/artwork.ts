import type { Game } from '@/lib/game-types';
import type { GameCustomization } from './customization';

export type ArtSlot = 'cover' | 'background' | 'logo';
export const steamArt = (id: number, file: string) => `https://cdn.akamai.steamstatic.com/steam/apps/${id}/${file}`;
export const verifiedSteamId = (id?: number) => Number.isInteger(id) && id! > 0 && id! <= 2147483647;
/** Manual references always win. Steam has portrait capsules, not guaranteed square assets. */
export function artworkFor(g: Game, c: GameCustomization) {
  const steam = (file: string) => verifiedSteamId(g.steamAppId) ? steamArt(g.steamAppId!, file) : undefined;
  const list = (...xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
  return {
    cover: list(c.cover, g.cover, steam('library_600x900.jpg'), steam('header.jpg')),
    background: list(c.background, steam('library_hero.jpg'), g.cover, c.cover),
    logo: list(c.logo, steam('logo.png')),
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
/** Two serial workers; cancellation stops scheduling and never alters library/customizations. */
export async function warmArtwork(games: Game[], customs: Record<string, GameCustomization>, signal: AbortSignal) {
  if (!window.rubix?.console?.artworkGet) return;
  const urls = [...new Set(games.flatMap(g => Object.values(artworkFor(g, customs[g.id] ?? {})).flat()))]
    .filter(url => /^https:\/\/cdn\.akamai\.steamstatic\.com\/steam\/apps\/\d+\//.test(url));
  let cursor = 0;
  await Promise.all([0, 1].map(async () => {
    while (!signal.aborted && cursor < urls.length) await cacheArtwork(urls[cursor++]);
  }));
}
