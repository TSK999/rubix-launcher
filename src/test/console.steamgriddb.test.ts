import { beforeEach, expect, it, vi } from 'vitest';
import type { Game } from '@/lib/game-types';
import { bestCandidate, normalizeTitle, pickHero, pickLogo, pickSquare, rankCandidates, squareCandidates, uniqueTitleMatch } from '../../supabase/functions/steamgriddb-artwork/match';

const invoke = vi.fn();
const getSession = vi.fn(async () => ({ data: { session: { access_token: 't' } } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: () => getSession() }, functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
import { artworkFor, coverCandidates, resetRemoteArtworkForTests, warmArtwork } from '@/console/artwork';
import { inspectSquare } from '../../supabase/functions/steamgriddb-artwork/quality';

const URL_A = 'https://cdn2.steamgriddb.com/grid/6f2372083d40ed692bc17fff9a476188.png';
const grid = (over = {}) => ({ url: URL_A, width: 1024, height: 1024, mime: 'image/png', nsfw: false, humor: false, epilepsy: false, ...over });
beforeEach(() => { localStorage.clear(); resetRemoteArtworkForTests(); invoke.mockReset(); getSession.mockClear(); (window as any).rubix = undefined; });

it('matches a custom title only to one verified entry with the same name, treating 2 and II alike', () => {
  expect(normalizeTitle('Cities: Skylines 2')).toBe(normalizeTitle('Cities: Skylines II'));
  const results = [{ id: 5387339, name: 'Cities: Skylines II', verified: true }, { id: 3192, name: 'Cities: Skylines', verified: true }];
  expect(uniqueTitleMatch('Cities: Skylines 2', results)).toBe(5387339);
  expect(uniqueTitleMatch('Cities', results)).toBeUndefined();
  expect(uniqueTitleMatch('Cities: Skylines', [...results, { id: 9, name: 'Cities Skylines', verified: true }])).toBeUndefined();
  expect(uniqueTitleMatch('Cities: Skylines', [{ id: 3192, name: 'Cities: Skylines', verified: false }])).toBeUndefined();
});

it('accepts only genuinely square, safe images from the provider CDN', () => {
  expect(pickSquare([grid({ width: 600, height: 900 }), grid()])).toEqual({ url: URL_A, size: 1024 });
  expect(pickSquare([grid({ width: 600, height: 900 })])).toBeUndefined();
  expect(pickSquare([grid({ nsfw: true }), grid({ url: 'https://evil.example/grid/6f2372083d40ed692bc17fff9a476188.png' })])).toBeUndefined();
});

it('uses a found square below manual artwork, remembers it, and never asks twice', async () => {
  invoke.mockResolvedValue({ data: { ok: true, url: URL_A, size: 1024 }, error: null });
  const game = { id: 'custom-1', title: 'Cities: Skylines 2', cover: 'https://example.com/wide.jpg', addedAt: 1 } as Game;
  await warmArtwork([game], {}, new AbortController().signal);
  expect(invoke).toHaveBeenCalledWith('steamgriddb-artwork', { body: { title: 'Cities: Skylines 2', extras: true } });
  expect(artworkFor(game, {}).cover).toEqual([URL_A, 'https://example.com/wide.jpg']);
  expect(artworkFor(game, { cover: 'file:manual' }).cover[0]).toBe('file:manual');
  resetRemoteArtworkForTests();
  await warmArtwork([game], {}, new AbortController().signal);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(artworkFor(game, {}).cover[0]).toBe(URL_A);
});

it('skips games with manual covers, rejects foreign addresses and does not remember failures', async () => {
  const manual = { id: 'm', title: 'Manual', addedAt: 1 } as Game, steam = { id: 's', title: 'Steam Game', steamAppId: 949230, addedAt: 1 } as Game;
  invoke.mockResolvedValueOnce({ data: { ok: true, url: 'https://evil.example/x.png' }, error: null });
  await warmArtwork([manual, steam], { m: { cover: 'file:manual' } }, new AbortController().signal);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith('steamgriddb-artwork', { body: { title: 'Steam Game', steamAppId: 949230 } });
  expect(artworkFor(steam, {}).cover).toEqual([]);
  invoke.mockResolvedValueOnce({ data: null, error: new Error('offline') });
  await warmArtwork([steam], {}, new AbortController().signal);
  invoke.mockResolvedValueOnce({ data: { ok: false, reason: 'no-square-artwork' }, error: null });
  await warmArtwork([steam], {}, new AbortController().signal);
  await warmArtwork([steam], {}, new AbortController().signal);
  expect(invoke).toHaveBeenCalledTimes(3);
});

it('makes no lookups while signed out', async () => {
  getSession.mockResolvedValueOnce({ data: { session: null } } as never);
  await warmArtwork([{ id: 'x', title: 'Game', addedAt: 1 } as Game], {}, new AbortController().signal);
  expect(invoke).not.toHaveBeenCalled();
});

it('keeps a cover uploaded in the game form ahead of provider artwork and does not look it up', async () => {
  const game = { id: 'up', title: 'Minecraft', cover: 'data:image/png;base64,AAAA', addedAt: 1 } as Game;
  await warmArtwork([game], {}, new AbortController().signal);
  expect(invoke).not.toHaveBeenCalled();
  localStorage.setItem('rubix-console-square-art:v2', JSON.stringify({ 't:minecraft': { u: URL_A, t: Date.now() } }));
  resetRemoteArtworkForTests();
  expect(artworkFor(game, {}).cover[0]).toBe('data:image/png;base64,AAAA');
});

// ---- Quality control: square dimensions alone are not a quality criterion ----
const SIZE = 200;
/** Synthetic cover: noisy artwork with optional flat regions painted over it. */
const picture = (paint: (x: number, y: number) => [number, number, number] | undefined) => {
  const px = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const art: [number, number, number] = [(x * 7 + y * 13) % 256, (x * 3 + y * 11 + 90) % 256, (x * 17 + y * 5 + 40) % 256];
    const [r, g, b] = paint(x, y) ?? art;
    px.set([r, g, b, 255], (y * SIZE + x) * 4);
  }
  return px;
};
it('rejects letterboxed screenshots, packaging spines, platform frames and flat logo banners, and keeps clean art', () => {
  expect(inspectSquare(picture(() => undefined), SIZE, SIZE)).toEqual({ quality: 'clean' });
  expect(inspectSquare(picture((_x, y) => (y < 30 || y >= 170 ? [0, 0, 0] : undefined)), SIZE, SIZE).quality).toBe('rejected');
  expect(inspectSquare(picture((x) => (x < 28 ? [20, 20, 24] : undefined)), SIZE, SIZE).quality).toBe('rejected');
  expect(inspectSquare(picture((x, y) => (x < 8 || y < 8 || x >= 192 || y >= 192 ? [22, 90, 140] : undefined)), SIZE, SIZE).quality).toBe('rejected');
  // A flat banner whose seam is partly hidden by a logo crossing it.
  const banner = inspectSquare(picture((x, y) => (y >= 150 ? (x > 50 && x < 150 && y < 175 ? [255, 200, 40] : [150, 60, 160]) : x > 80 && x < 120 && y > 140 ? [255, 200, 40] : undefined)), SIZE, SIZE);
  expect(banner).toEqual({ quality: 'rejected', reason: 'banner' });
});
it('ranks clean artwork above plain and unchecked, prefers higher resolution, and never auto-selects a rejected image', () => {
  const g = (n: number, over = {}) => grid({ url: `https://cdn2.steamgriddb.com/grid/${String(n).padStart(32, '0')}.png`, thumb: `https://cdn2.steamgriddb.com/thumb/${String(n).padStart(32, '0')}.jpg`, ...over });
  const list = squareCandidates([g(1), g(2, { width: 512, height: 512 }), g(3), g(3), g(4, { width: 600, height: 900 })]);
  expect(list.map(c => c.url.slice(-6, -4))).toEqual(['01', '02', '03']);
  const judged = [{ ...list[0], quality: 'rejected' as const }, { ...list[1], quality: 'clean' as const }, { ...list[2], quality: 'clean' as const }];
  expect(rankCandidates(judged).map(c => c.url.slice(-6, -4))).toEqual(['03', '02', '01']);
  expect(bestCandidate(rankCandidates(judged))?.url).toBe(list[2].url);
  expect(bestCandidate(rankCandidates([{ ...list[0], quality: 'rejected' as const }]))).toBeUndefined();
});
it('chooses a light widescreen background and an official English transparent logo', () => {
  const hero = (n: string, over = {}) => ({ url: `https://cdn2.steamgriddb.com/hero/${n.repeat(32)}.png`, width: 3840, height: 1240, mime: 'image/png', style: 'alternate', ...over });
  expect(pickHero([hero('a'), hero('b', { url: `https://cdn2.steamgriddb.com/hero/${'b'.repeat(32)}.jpg`, width: 1920, height: 620, mime: 'image/jpeg' }), hero('c', { nsfw: true })])).toBe(`https://cdn2.steamgriddb.com/hero/${'b'.repeat(32)}.jpg`);
  const logo = (n: string, over = {}) => ({ url: `https://cdn2.steamgriddb.com/logo/${n.repeat(32)}.png`, width: 1480, height: 592, mime: 'image/png', style: 'white', language: 'en', ...over });
  expect(pickLogo([logo('a', { width: 7555, height: 3023 }), logo('b'), logo('c', { style: 'official', language: 'ru' }), logo('d', { style: 'official' })])).toBe(`https://cdn2.steamgriddb.com/logo/${'d'.repeat(32)}.png`);
});
it('offers every candidate for a manual choice and gives non-Steam games a background and logo', async () => {
  const thumb = 'https://cdn2.steamgriddb.com/thumb/6f2372083d40ed692bc17fff9a476188.jpg', hero = `https://cdn2.steamgriddb.com/hero/${'a'.repeat(32)}.jpg`, logo = `https://cdn2.steamgriddb.com/logo/${'b'.repeat(32)}.png`;
  invoke.mockResolvedValue({ data: { ok: true, url: URL_A, size: 1024, hero, logo, candidates: [{ url: URL_A, thumb, size: 1024, quality: 'clean' }, { url: 'https://evil.example/a.png', thumb, size: 1024, quality: 'clean' }] }, error: null });
  const game = { id: 'c', title: 'Cities: Skylines 2', addedAt: 1 } as Game;
  expect(await coverCandidates(game)).toEqual([{ url: URL_A, thumb, size: 1024, quality: 'clean', reason: undefined }]);
  expect(artworkFor(game, {}).background).toEqual([hero]);
  expect(artworkFor(game, {}).logo).toEqual([logo]);
  expect(artworkFor(game, { cover: 'file:mine', logo: 'file:logo' })).toMatchObject({ cover: ['file:mine', URL_A], logo: ['file:logo', logo] });
});
