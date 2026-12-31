import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCustomization, reloadCustomizations, resolveMediaUrl, setCustomization } from '@/console/customization';
import { SPLASH_TIMEOUT_MS, detectSplash, ensureDetectedSplash, nextFit, removeSplash, resetSplashDetectionForTests, saveSplashFile, sniffImage, splashFileProblem, splashHoldMs, splashOf, splashVerdict, updateSplash, type SplashWatch } from '@/lib/game-splash';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const WEBP = new Uint8Array([...'RIFF'].map(c => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map(c => c.charCodeAt(0)), [1, 2, 3, 4]));
const file = (name: string, bytes: Uint8Array, type = '') => new File([bytes as BlobPart], name, { type });
const dataUrl = (bytes: Uint8Array) => `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
const game = { id: 'g1', path: 'C:\\Games\\Halo\\halo.exe' };

beforeEach(() => { localStorage.clear(); reloadCustomizations(); resetSplashDetectionForTests(); URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn(); });
afterEach(() => { delete window.rubix; });

describe('splash settings', () => {
  it('defaults to Fill, no indicator and a 2 second minimum, and clamps stored values', () => {
    expect(splashOf({})).toBeNull();
    expect(splashOf({ splash: { src: 'https://example.com/a.png' } })).toBeNull(); // only Rubix-stored images
    expect(splashOf({ splash: { src: 'file:a' } })).toMatchObject({ fit: 'fill', indicator: false, minSeconds: 2 });
    expect(splashOf({ splash: { src: 'file:a', fit: 'fit', indicator: true, minSeconds: 99 } })).toMatchObject({ fit: 'fit', indicator: true, minSeconds: 15 });
    expect(splashOf({ splash: { src: 'file:a', fit: 'tile' as never, minSeconds: -4 } })).toMatchObject({ fit: 'fill', minSeconds: 0 });
    expect([nextFit('fill', 1), nextFit('fit', 1), nextFit('stretch', 1), nextFit('fill', -1)]).toEqual(['fit', 'stretch', 'fill', 'stretch']);
  });
  it('counts the minimum display time from the moment Play was pressed', () => {
    expect(splashHoldMs(1000, 3, 2500)).toBe(1500);
    expect(splashHoldMs(1000, 3, 9000)).toBe(0);
    expect(splashHoldMs(1000, 0, 1000)).toBe(0);
    expect(splashHoldMs(1000, undefined, 1000)).toBe(0);
  });
  it('accepts PNG, JPG, JPEG and WebP by content and rejects everything else', async () => {
    expect([sniffImage(PNG), sniffImage(JPG), sniffImage(WEBP), sniffImage(new Uint8Array(20))]).toEqual(['image/png', 'image/jpeg', 'image/webp', null]);
    for (const [name, bytes] of [['a.png', PNG], ['a.jpg', JPG], ['a.JPEG', JPG], ['a.webp', WEBP]] as const) expect(await splashFileProblem(file(name, bytes))).toBeNull();
    expect(await splashFileProblem(file('a.gif', PNG))).toMatch(/PNG, JPG or WebP/);
    expect(await splashFileProblem(file('a.bmp', PNG))).toMatch(/PNG, JPG or WebP/);
    expect(await splashFileProblem(file('renamed.png', new Uint8Array(40)))).toMatch(/not a PNG/);
  });
});

describe('splash storage', () => {
  it('stores the image in Rubix storage, keeps scaling and timing on replacement, and leaves other customization alone', async () => {
    setCustomization('g1', { cover: 'https://example.com/cover.png', displayName: 'Halo', launchArgs: '-windowed' });
    expect(await saveSplashFile('g1', file('first.png', PNG))).toEqual({ ok: true });
    const first = getCustomization('g1').splash!;
    expect(first.src).toMatch(/^file:g1:splash:/); expect(first.name).toBe('first.png');
    updateSplash('g1', { fit: 'fit', indicator: true, minSeconds: 6 });
    await new Promise(r => setTimeout(r, 2));
    expect((await saveSplashFile('g1', file('second.webp', WEBP))).ok).toBe(true);
    const second = getCustomization('g1').splash!;
    expect(second).toMatchObject({ name: 'second.webp', fit: 'fit', indicator: true, minSeconds: 6 });
    expect(second.src).not.toBe(first.src);
    await expect(resolveMediaUrl(first.src)).rejects.toThrow(); // the replaced copy is gone
    await expect(resolveMediaUrl(second.src)).resolves.toBe('blob:x');
    expect(getCustomization('g1')).toMatchObject({ cover: 'https://example.com/cover.png', displayName: 'Halo', launchArgs: '-windowed' });
    // Survives a restart: the setting is read back from saved storage.
    reloadCustomizations(); expect(getCustomization('g1').splash).toEqual(second);
  });
  it('refuses an unsupported file and keeps the current splash', async () => {
    await saveSplashFile('g1', file('ok.png', PNG)); const before = getCustomization('g1').splash;
    expect((await saveSplashFile('g1', file('movie.gif', PNG))).ok).toBe(false);
    expect(getCustomization('g1').splash).toEqual(before);
  });
  it('removal deletes only the stored copy, keeps other settings and stops automatic pick-up', async () => {
    setCustomization('g1', { background: 'https://example.com/bg.jpg' });
    await saveSplashFile('g1', file('ok.png', PNG)); const src = getCustomization('g1').splash!.src;
    expect(await removeSplash('g1')).toBe(true);
    expect(getCustomization('g1')).toEqual({ background: 'https://example.com/bg.jpg', splashAuto: false });
    await expect(resolveMediaUrl(src)).rejects.toThrow();
    expect(updateSplash('g1', { fit: 'fit' })).toBe(false);
  });
});

describe('splash found in the game folder', () => {
  const api = (result: unknown) => { const splashDetect = vi.fn(async () => result); window.rubix = { console: { splashDetect } } as never; return splashDetect; };
  it('copies a detected image into Rubix storage and marks where it came from', async () => {
    const call = api({ ok: true, found: true, name: 'xbs_splash.png', dataUrl: dataUrl(PNG) });
    expect(await detectSplash(game)).toBe('applied');
    expect(call).toHaveBeenCalledWith({ exePath: game.path, steamAppId: undefined });
    expect(getCustomization('g1').splash).toMatchObject({ name: 'xbs_splash.png', detected: true });
  });
  it('automatic pick-up runs once per game, never replaces a chosen splash and respects a removal', async () => {
    const call = api({ ok: true, found: true, name: 'xbs_splash.png', dataUrl: dataUrl(PNG) });
    await ensureDetectedSplash(game); await ensureDetectedSplash(game);
    expect(call).toHaveBeenCalledTimes(1);
    await saveSplashFile('g1', file('mine.jpg', JPG)); resetSplashDetectionForTests();
    await ensureDetectedSplash(game); expect(getCustomization('g1').splash!.name).toBe('mine.jpg');
    await removeSplash('g1'); resetSplashDetectionForTests();
    await ensureDetectedSplash(game); expect(getCustomization('g1').splash).toBeUndefined();
    expect(call).toHaveBeenCalledTimes(1);
  });
  it('reports nothing found, unknown folders and a missing desktop app without changing anything', async () => {
    api({ ok: true, found: false }); expect(await detectSplash(game)).toBe('none');
    expect(await detectSplash({ id: 'e', path: 'com.epicgames.launcher://apps/x' })).toBe('unavailable');
    api({ ok: true, found: true, name: 'x.png', dataUrl: 'data:text/html;base64,AAAA' }); expect(await detectSplash(game)).toBe('none');
    delete window.rubix; expect(await detectSplash(game)).toBe('unavailable');
    expect(getCustomization('g1')).toEqual({});
  });
});

describe('when the Desktop Mode splash comes down', () => {
  const base: SplashWatch = { outcome: 'accepted', detectable: true, readiness: 'waiting', seenRunning: false, blurred: false, scanFailures: 0, goneMs: 0, elapsedMs: 5000, minMs: 2000 };
  const v = (patch: Partial<SplashWatch>) => splashVerdict({ ...base, ...patch });
  it('stays up while the launch is starting and until the game window is ready', () => {
    expect(v({ outcome: 'starting' })).toBe('hold');
    expect(v({ readiness: 'waiting' })).toBe('hold');
    expect(v({ readiness: 'initializing', seenRunning: true })).toBe('hold');
    expect(v({ readiness: 'ready', seenRunning: true })).toBe('ready');
  });
  it('honours the minimum display time even when the game is ready sooner', () => {
    expect(v({ readiness: 'ready', elapsedMs: 1500 })).toBe('hold');
    expect(v({ readiness: 'ready', elapsedMs: 2000 })).toBe('ready');
  });
  it('a failed launch ends it at once, whatever the minimum is', () => {
    expect(v({ outcome: 'stopped', elapsedMs: 10, minMs: 15000 })).toBe('stopped');
  });
  it('gives up after the timeout instead of covering the screen forever', () => {
    expect(v({ elapsedMs: SPLASH_TIMEOUT_MS - 1 })).toBe('hold');
    expect(v({ elapsedMs: SPLASH_TIMEOUT_MS })).toBe('timeout');
    expect(v({ outcome: 'starting', elapsedMs: SPLASH_TIMEOUT_MS })).toBe('timeout');
  });
  it('external launchers with no window signal: leaves once another window is in front or after 20 seconds', () => {
    expect(v({ detectable: false })).toBe('hold');
    expect(v({ detectable: false, blurred: true })).toBe('handoff');
    expect(v({ detectable: false, elapsedMs: 20000 })).toBe('handoff');
  });
  it('a wrapper such as Vodka exiting does not end the splash until another window is in front or 8 seconds pass', () => {
    expect(v({ seenRunning: true, readiness: 'waiting', goneMs: 1000 })).toBe('hold');
    expect(v({ seenRunning: true, readiness: 'waiting', goneMs: 1000, blurred: true })).toBe('ended');
    expect(v({ seenRunning: true, readiness: 'waiting', goneMs: 8000 })).toBe('ended');
  });
  it('lets go when process detection keeps failing', () => {
    expect(v({ scanFailures: 2 })).toBe('hold');
    expect(v({ scanFailures: 3 })).toBe('handoff');
  });
});
