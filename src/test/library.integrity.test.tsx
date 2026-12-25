import { act, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { readLibrary, writeLibrary, mergeSteamGames, mergeRecoveredGames } from '@/lib/library-storage';
import { STORAGE_KEY, type Game } from '@/lib/game-types';

const populated = (): Game[] => [
  ...Array.from({ length: 71 }, (_, i) => ({ id: `steam-${i}`, title: `Owned game ${i}`, steamAppId: i + 1, addedAt: i, cover: `file:cover-${i}`, path: `C:\\Games\\${i}.exe` })),
  { id: 'cities-custom', title: 'Cities: Skylines 2', path: 'D:\\Cities2.exe', addedAt: 72, playCount: 11, cover: 'file:custom' },
];
const historical = (): Game[] => [...populated(), ...Array.from({ length: 12 }, (_, i) => ({ id: `custom-${i}`, title: `Standalone ${i}`, path: `D:\\Standalone${i}.exe`, cover: `file:manual-${i}`, addedAt: 100+i, playCount: 5+i }))];
afterEach(() => localStorage.clear());
it('preserves 84 realistic records through Steam refresh, empty responses, restarts and recovery', () => {
  const original = historical(); localStorage.setItem(STORAGE_KEY, JSON.stringify(original));
  const incoming = Array.from({ length: 72 }, (_, i) => ({ appId: i+1, title: `Steam ${i}`, cover: 'remote.jpg', launchPath: 'steam://run', lastPlayedAt: 123 }));
  writeLibrary(mergeSteamGames(readLibrary(), incoming));
  for (const g of original.filter(g => !g.steamAppId)) expect(readLibrary().find(x => x.id === g.id)).toEqual(g);
  expect(readLibrary().find(g => g.id === 'steam-0').path).toBe(original[0].path);
  expect(readLibrary().find(g => g.id === 'steam-0').cover).toBe(original[0].cover);
  const raw = localStorage.getItem(STORAGE_KEY);
  writeLibrary(mergeSteamGames(readLibrary(), []));
  expect(localStorage.getItem(STORAGE_KEY)).toBe(raw);
  for (let i=0; i<4; i++) expect(readLibrary()).toHaveLength(85); // restart/offline read performs no write
  writeLibrary(mergeRecoveredGames(readLibrary(), historical()));
  expect(readLibrary()).toHaveLength(85);
});
it('blocks accidental ID loss even when replacement has more records', () => {
  const games = populated(); localStorage.setItem(STORAGE_KEY, JSON.stringify(games));
  expect(() => writeLibrary(games.slice(0,71).concat({ id:'replacement',title:'Other',addedAt:1 }, { id:'extra',title:'Extra',addedAt:2 }))).toThrow('Unexpected game removal');
  expect(readLibrary()).toEqual(games);
  expect(localStorage.getItem(`${STORAGE_KEY}:history:v1`)).toBeNull();
});
it('allows only explicit user deletions and retains an immutable historical copy', () => {
  const original = historical(); localStorage.setItem(STORAGE_KEY, JSON.stringify(original));
  writeLibrary(original.filter(g => g.id !== 'custom-0'), localStorage, { deletedIds: ['custom-0'] });
  writeLibrary(readLibrary().map(g => ({ ...g, favorite: true })));
  writeLibrary(readLibrary().map(g => ({ ...g, favorite: false })));
  const history = JSON.parse(localStorage.getItem(`${STORAGE_KEY}:history:v1`)!);
  expect(JSON.parse(history[0].raw)).toEqual(original);
  expect(history[0].deletedIds).toEqual(['custom-0']);
  expect(history).toHaveLength(1);
  expect(readLibrary()).toHaveLength(83);
});
it('rejects stale writers and malformed network data without any library or history replacement', () => {
  const games = historical(); const raw = JSON.stringify(games); localStorage.setItem(STORAGE_KEY, raw);
  expect(() => writeLibrary(games, localStorage, { expectedRaw: '[]' })).toThrow('changed elsewhere');
  expect(() => mergeSteamGames(games, [{ appId: NaN, title:'Bad' }])).toThrow('Invalid Steam response');
  expect(localStorage.getItem(STORAGE_KEY)).toBe(raw);
  expect(localStorage.getItem(`${STORAGE_KEY}:history:v1`)).toBeNull();
});
it('recovery appends missing originals without replacing existing IDs or current metadata', () => {
  const current = populated(); current[71] = { ...current[71], playCount:99 };
  const merged = mergeRecoveredGames(current,historical());
  expect(merged).toHaveLength(84); expect(merged.slice(0,72)).toEqual(current);
  expect(merged.slice(72)).toEqual(historical().slice(72));
});
it('history quota failure prevents committing recovery and retains current data', () => {
  const raw = JSON.stringify(populated()); const values = new Map([[STORAGE_KEY,raw]]);
  const storage = { getItem:(k:string)=>values.get(k)??null, setItem:(k:string,v:string)=>{if(k.endsWith(':history:v1'))throw Error('quota');values.set(k,v);} };
  expect(() => writeLibrary(historical(),storage)).toThrow('initial recovery snapshot');
  expect(values.get(STORAGE_KEY)).toBe(raw);
});
it('reproduces the pre-1.9.1 startup empty write, while synchronous startup performs none', () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const raw = JSON.stringify(historical()); localStorage.setItem(STORAGE_KEY,raw);
  const writes:string[]=[];
  function OldStartup() {
    const [games,setGames] = useState<Game[]>([]);
    useEffect(()=>{setGames(JSON.parse(localStorage.getItem(STORAGE_KEY)!));},[]);
    useEffect(()=>{const next=JSON.stringify(games);writes.push(next);localStorage.setItem(STORAGE_KEY,next);},[games]);
    return null;
  }
  const el=document.createElement('div');const root=createRoot(el);
  act(()=>root.render(<OldStartup/>));
  expect(writes[0]).toBe('[]'); expect(writes[1]).toBe(raw);
  act(()=>root.unmount());
  // Confirms a real destructive-write window, not that this caused the user's loss.
  writes.length=0; const nextRoot=createRoot(el);
  function CurrentStartup(){ const [games]=useState(()=>readLibrary()); useEffect(()=>{expect(games).toHaveLength(84);},[games]);return null; }
  act(()=>nextRoot.render(<CurrentStartup/>)); expect(writes).toEqual([]);expect(localStorage.getItem(STORAGE_KEY)).toBe(raw);act(()=>nextRoot.unmount());
});
it('retains the first historical baseline while bounding subsequent structural snapshots', () => {
  const original=historical();localStorage.setItem(STORAGE_KEY,JSON.stringify(original));
  for(let i=0;i<10;i++)writeLibrary([...readLibrary(),{id:`added-${i}`,title:`Added ${i}`,addedAt:i}]);
  const history=JSON.parse(localStorage.getItem(`${STORAGE_KEY}:history:v1`)!);
  expect(history.length).toBeLessThanOrEqual(4);expect(JSON.parse(history[0].raw)).toEqual(original);
  const before=localStorage.getItem(`${STORAGE_KEY}:history:v1`);
  for(let i=0;i<30;i++)writeLibrary(readLibrary().map(g=>({...g,playCount:i})));
  expect(localStorage.getItem(`${STORAGE_KEY}:history:v1`)).toBe(before);
  expect(readLibrary()).toHaveLength(94);
});
it('never lets an empty initial library displace the first populated recovery baseline', () => {
  localStorage.setItem(STORAGE_KEY,'[]');writeLibrary(populated());
  expect(localStorage.getItem(`${STORAGE_KEY}:history:v1`)).toBeNull();
  writeLibrary(readLibrary().map(g=>({...g,favorite:true})));
  const history=JSON.parse(localStorage.getItem(`${STORAGE_KEY}:history:v1`)!);
  expect(JSON.parse(history[0].raw)).toEqual(populated());
});