import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readLibrary, writeLibrary } from '@/lib/library-storage';
import { STORAGE_KEY, type Game } from '@/lib/game-types';
import { artworkFor, cacheArtwork } from '@/console/artwork';
import { useLibraryGames, updateLibraryGame } from '@/console/data';
import { filterAndSortGames } from '@/console/screens/Library';
import { getCustomization, setCustomization } from '@/console/customization';

const games: Game[] = [
  { id: 'steam', title: 'Steam game', steamAppId: 123, addedAt: 1 },
  { id: 'manual', title: 'Manual executable', path: 'C:\\Games\\Manual.exe', addedAt: 2, playCount: 7, lastPlayedAt: 123 },
  { id: 'no-id', title: 'No Steam ID', path: 'D:\\Games\\Standalone.exe', addedAt: 3 },
  { id: 'no-art', title: 'No artwork', addedAt: 4 },
  { id: 'uploaded', title: 'Uploaded artwork', cover: 'file:existing-cover', addedAt: 5 },
  { id: 'soundtrack', title: 'Custom soundtrack', path: 'C:\\Games\\Music.exe', addedAt: 6 },
];
const mounted: { root: ReturnType<typeof createRoot>; el: HTMLElement }[] = [];
function renderHook(hook: typeof useLibraryGames) {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const result = { current: [] as Game[] };
  function Probe() { result.current = hook(); return null; }
  const el = document.createElement('div'); document.body.append(el);
  const root = createRoot(el); const entry = { root, el }; mounted.push(entry);
  act(() => root.render(<Probe />));
  return { result, unmount: () => { act(() => root.unmount()); el.remove(); mounted.splice(mounted.indexOf(entry), 1); } };
}
function cleanup() { for (const { root, el } of mounted.splice(0)) { act(() => root.unmount()); el.remove(); } }
afterEach(() => { cleanup(); localStorage.clear(); delete window.rubix; });
describe('RC2 mixed library preservation', () => {
  it('keeps all entries on repeated reads without artwork or Steam membership requirements', () => {
    const raw = JSON.stringify(games);
    localStorage.setItem(STORAGE_KEY, raw);
    for (let i = 0; i < 3; i++) expect(readLibrary()).toEqual(games);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(raw);
    expect(filterAndSortGames(readLibrary(), { filter: 'all', platform: null, collection: null, query: '', sort: 'name', title: g => g.title, seconds: () => 0, installed: () => false }).map(g => g.id).sort()).toEqual(games.map(g => g.id).sort());
  });
  it('loads every entry in Console and preserves manual metadata through an update and remount', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(games));
    const first = renderHook(useLibraryGames);
    expect(first.result.current).toEqual(games);
    act(() => updateLibraryGame('steam', { favorite: true }));
    expect(first.result.current.find(g => g.id === 'manual')).toEqual(games[1]);
    first.unmount();
    const next = renderHook(useLibraryGames);
    expect(next.result.current).toHaveLength(6);
    expect(next.result.current.find(g => g.id === 'manual')).toEqual(games[1]);
    expect(JSON.parse(localStorage.getItem(`${STORAGE_KEY}:backup:v1`)!)).toEqual(games);
  });
  it('leaves library and backups untouched when all artwork retrieval fails', async () => {
    const raw = JSON.stringify(games);
    localStorage.setItem(STORAGE_KEY, raw);
    window.rubix = { console: { artworkGet: vi.fn().mockRejectedValue(Error('offline')) } } as any;
    await cacheArtwork('https://cdn.akamai.steamstatic.com/steam/apps/789/header.jpg');
    for (const game of readLibrary()) artworkFor(game, {});
    expect(readLibrary()).toEqual(games);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(raw);
    expect(localStorage.getItem(`${STORAGE_KEY}:backup:v1`)).toBeNull();
  });
  it('keeps manual covers, launch arguments and soundtracks when changing only crop position', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(games));
    const soundtrack = { src: 'file:existing-audio', start: 12, volume: .4, loop: true, alternates: [] };
    setCustomization('soundtrack', { cover: 'file:manual-cover', launchArgs: '--offline', soundtrack });
    setCustomization('soundtrack', { coverCropX: 20, coverCropY: 80 });
    expect(getCustomization('soundtrack')).toMatchObject({ cover: 'file:manual-cover', launchArgs: '--offline', soundtrack, coverCropX: 20, coverCropY: 80 });
    expect(artworkFor(games[5], getCustomization('soundtrack')).cover[0]).toBe('file:manual-cover');
    expect(readLibrary()).toEqual(games);
  });
  it('retains original records and last-populated backup before any library write', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(games));
    writeLibrary(games.map(g => g.id === 'steam' ? { ...g, favorite: true } : g));
    expect(JSON.parse(localStorage.getItem(`${STORAGE_KEY}:last-populated:v1`)!)).toEqual(games);
    expect(readLibrary().slice(1)).toEqual(games.slice(1));
  });
});