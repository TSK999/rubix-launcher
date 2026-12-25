import { afterEach, describe, expect, it } from 'vitest';
import { readLibrary, writeLibrary, writeLocalJson } from '@/lib/library-storage';
import { STORAGE_KEY } from '@/lib/game-types';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { initialize } = require('../../electron/persistence.cjs');
const game = { id: 'g', title: 'Hades', path: 'C:\\Games\\Hades.exe', favorite: true, addedAt: 1 };
const dirs: string[] = [];
afterEach(() => { localStorage.clear(); dirs.splice(0).forEach(d => rmSync(d, { recursive: true, force: true })); });
describe('non-destructive 1.9.1 storage', () => {
  it('reads a populated library synchronously and backs it up before changes', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([game]));
    expect(readLibrary()).toEqual([game]);
    writeLibrary([{ ...game, playCount: 2 }]);
    expect(JSON.parse(localStorage.getItem(`${STORAGE_KEY}:backup:v1`)!)).toEqual([game]);
    expect(readLibrary()[0].path).toBe(game.path);
  });
  it('never overwrites a corrupt library with an empty default', () => {
    localStorage.setItem(STORAGE_KEY, '{interrupted');
    expect(() => writeLibrary([])).toThrow();
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{interrupted');
  });
  it('does not write the library if its backup cannot be written', () => {
    const values = new Map([[STORAGE_KEY, JSON.stringify([game])]]);
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: () => { throw Error('disk full'); } };
    expect(() => writeLibrary([], storage, { deletedIds: ['g'] })).toThrow('disk full');
    expect(JSON.parse(values.get(STORAGE_KEY)!)).toEqual([game]);
  });
  it('keeps automatic soundtracks and manual overrides with their previous values', () => {
    for (const key of ['rubix:console-ost', 'rubix:console-game-custom', 'rubix:console-settings']) {
      const original = { g: { soundtrack: { src: 'file:manual', volume: .4 }, url: 'https://audio.example/theme' } };
      localStorage.setItem(key, JSON.stringify(original));
      writeLocalJson(key, { ...original, theme: 'aurora' });
      expect(JSON.parse(localStorage.getItem(key + ':backup:v1')!)).toEqual(original);
      expect(JSON.parse(localStorage.getItem(key)!).g.soundtrack.src).toBe('file:manual');
    }
  });
  const setup = () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'rubix-upgrade-')); dirs.push(root);
    const old = path.join(root, 'rubix-launcher'); mkdirSync(path.join(old, 'Local Storage'), { recursive: true });
    writeFileSync(path.join(old, 'Local Storage', 'sample.ldb'), 'populated-library-fixture');
    mkdirSync(path.join(old, 'IndexedDB')); writeFileSync(path.join(old, 'IndexedDB', 'artwork'), 'custom-artwork-fixture');
    const app = { getPath: (key: string) => key === 'appData' ? root : old, setName() {}, setPath: (_k: string, _v: string) => {}, setAppUserModelId() {} };
    return { root, old, app, canonical: path.join(root, 'RUBIX Launcher') };
  };
  it('copies the whole legacy profile and preserves originals and IndexedDB', () => {
    const f = setup(); initialize(f.app, { info() {}, warn() {} });
    expect(readFileSync(path.join(f.canonical, 'Local Storage', 'sample.ldb'), 'utf8')).toBe('populated-library-fixture');
    expect(readFileSync(path.join(f.canonical, 'IndexedDB', 'artwork'), 'utf8')).toBe('custom-artwork-fixture');
    expect(existsSync(f.old)).toBe(true);
    const record = JSON.parse(readFileSync(path.join(f.canonical, 'rubix-storage-migration.json'), 'utf8'));
    expect(readFileSync(path.join(record.backup, 'IndexedDB', 'artwork'), 'utf8')).toBe('custom-artwork-fixture');
    initialize(f.app, { info() {}, warn() {} });
    expect(readFileSync(path.join(f.canonical, 'IndexedDB', 'artwork'), 'utf8')).toBe('custom-artwork-fixture');
  });
  it('recovers an interrupted staging copy without deleting it or replacing an existing destination', () => {
    const f = setup(); mkdirSync(f.canonical + '.migration-staging');
    initialize(f.app, { info() {}, warn() {} });
    writeFileSync(path.join(f.canonical, 'keep'), 'newer');
    initialize(f.app, { info() {}, warn() {} });
    expect(readFileSync(path.join(f.canonical, 'keep'), 'utf8')).toBe('newer');
    expect(existsSync(f.old)).toBe(true);
  });
  it('recovers into an empty canonical folder left by a failed update without discarding it', () => {
    const f = setup(); mkdirSync(f.canonical); writeFileSync(path.join(f.canonical,'keep-empty-profile'),'preserved');
    initialize(f.app,{info(){},warn(){}});
    expect(readFileSync(path.join(f.canonical,'Local Storage','sample.ldb'),'utf8')).toBe('populated-library-fixture');
    expect(existsSync(f.old)).toBe(true);
  });

});
