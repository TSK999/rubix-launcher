import { beforeEach, expect, it, vi } from 'vitest';
import type { Game } from '@/lib/game-types';
import { normalizeTitle, pickSquare, uniqueTitleMatch } from '../../supabase/functions/steamgriddb-artwork/match';

const invoke = vi.fn();
const getSession = vi.fn(async () => ({ data: { session: { access_token: 't' } } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: () => getSession() }, functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
import { artworkFor, resetRemoteArtworkForTests, warmArtwork } from '@/console/artwork';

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
  expect(invoke).toHaveBeenCalledWith('steamgriddb-artwork', { body: { title: 'Cities: Skylines 2' } });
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
  localStorage.setItem('rubix-console-square-art:v1', JSON.stringify({ 't:minecraft': { u: URL_A, t: Date.now() } }));
  resetRemoteArtworkForTests();
  expect(artworkFor(game, {}).cover[0]).toBe('data:image/png;base64,AAAA');
});
