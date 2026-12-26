import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { exportLibrary, importLibrary, parseLibraryArchive, type LibraryArchive } from '@/lib/library-transfer';
import { readLibrary, writeLibrary } from '@/lib/library-storage';
import { getCustomizations, setCustomization } from '@/console/customization';
import { STORAGE_KEY } from '@/lib/game-types';
const game = (id: string) => ({ id, title: id, addedAt: 1, path: `C:\\Games\\${id}.exe`, playCount: 7, cover: 'manual.png' });
const archive = (): LibraryArchive => ({format:'rubix-library', version:1,games:[game('new')],customizations:{new:{soundtrack:{src:'https://example.org/audio.mp3'},logo:'manual-logo.png'}},files:{},playtime:[{game_key:'new',total_seconds:123}]});
afterEach(()=>{localStorage.clear();vi.unstubAllGlobals();});
it('round-trips every game field, soundtrack metadata and playtime reference without account credentials',async()=>{
  localStorage.setItem(STORAGE_KEY,JSON.stringify([game('existing')]));
  localStorage.setItem('rubix:console-game-custom',JSON.stringify({existing:{launchArgs:'-offline',soundtrack:{src:'https://example.org/theme.mp3'}}}));
  localStorage.setItem('auth-token','must-not-export');
  const exported=await exportLibrary([{game_key:'existing',total_seconds:321}]);
  expect(parseLibraryArchive(JSON.stringify(exported))).toEqual(exported);
  expect(exported.games).toEqual([game('existing')]);expect(exported.playtime[0]).toEqual({game_key:'existing',total_seconds:321});
  expect(JSON.stringify(exported)).not.toContain('must-not-export');
});
it('imports additively with current IDs, paths, overrides and play counts winning',async()=>{
  const current=[game('existing')];const raw=JSON.stringify(current);localStorage.setItem(STORAGE_KEY,raw);
  localStorage.setItem('rubix:console-game-custom',JSON.stringify({existing:{logo:'keep.png'}}));
  const incoming=archive();incoming.games.push({...game('existing'),path:'bad.exe',playCount:0});incoming.customizations.existing={logo:'replace.png'};
  expect(await importLibrary(incoming,raw)).toBe(1);expect(readLibrary()).toEqual([...current,game('new')]);
  expect(JSON.parse(localStorage.getItem('rubix:console-game-custom')!).existing).toEqual({logo:'keep.png'});
  expect(getCustomizations().new?.logo).toBe('manual-logo.png');
  setCustomization('existing', { pinned: true });
  expect(JSON.parse(localStorage.getItem('rubix:console-game-custom')!).new.logo).toBe('manual-logo.png');
  expect(JSON.parse(localStorage.getItem('rubix:library-import:undo:v1')!).games).toBe(raw);
});
it('rejects invalid files, duplicate permanent IDs and stale import review without mutations',async()=>{
  const raw=JSON.stringify([game('keep')]);localStorage.setItem(STORAGE_KEY,raw);
  await expect(importLibrary(archive(),'[]')).rejects.toThrow('changed since review');
  const bad=archive();bad.games.push(game('new'));expect(()=>parseLibraryArchive(JSON.stringify(bad))).toThrow('Invalid');
  const files=archive();files.files={'file:x':'https://private.example'};expect(()=>parseLibraryArchive(JSON.stringify(files))).toThrow('Invalid uploaded');
  expect(localStorage.getItem(STORAGE_KEY)).toBe(raw);
});
it('embeds uploaded artwork and imports it under a new non-colliding file key',async()=>{
  const clone = globalThis.structuredClone;
  vi.stubGlobal('structuredClone', (value: unknown) => value instanceof Blob ? value : clone(value));
  const incoming=archive();incoming.files={'file:original':'data:image/png;base64,iVBORw0KGgo='};incoming.customizations.new={cover:'file:original'};
  await importLibrary(incoming,null);
  const imported=JSON.parse(localStorage.getItem('rubix:console-game-custom')!).new.cover;
  expect(imported).toMatch(/^file:import:/);expect(imported).not.toBe('file:original');
  const exported=await exportLibrary();expect(exported.files[imported]).toBe(incoming.files['file:original']);
});
it('retains a healthier permanent-ID backup after intentional deletions and later updates',()=>{
  const original=[game('a'),game('b')];localStorage.setItem(STORAGE_KEY,JSON.stringify(original));
  writeLibrary([game('a')],localStorage,{deletedIds:['b']});
  writeLibrary([{...game('a'),playCount:8}]);
  expect(JSON.parse(localStorage.getItem(`${STORAGE_KEY}:backup:v1`)!)).toEqual(original);
  expect(JSON.parse(localStorage.getItem(`${STORAGE_KEY}:last-populated:v1`)!)).toEqual(original);
});

it("does not accumulate imported media on duplicate or failed commits",async()=>{
  const count=()=>new Promise<number>(resolve=>{
    const req=indexedDB.open("rubix-console",1);
    req.onsuccess=()=>{const r=req.result.transaction("files").objectStore("files").count();
      r.onsuccess=()=>{resolve(r.result); req.result.close();};};
  });
  const a=archive();a.files={"file:x":"data:image/png;base64,AAAA"};a.customizations.new={cover:"file:x"};
  await importLibrary(a,null); const n=await count();
  const raw=localStorage.getItem(STORAGE_KEY);
  expect(await importLibrary(a,raw)).toBe(0);
  expect(await count()).toBe(n);
  a.games=[game("other")];a.customizations={other:{cover:"file:x"}};
  const fail=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw Error("quota");});
  try {await expect(importLibrary(a,raw)).rejects.toThrow("quota");}
  finally {fail.mockRestore();}
  expect(await count()).toBe(n);
});
