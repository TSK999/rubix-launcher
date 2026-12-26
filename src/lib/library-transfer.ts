import { reloadCustomizations } from '@/console/customization';
import { STORAGE_KEY, type Game } from './game-types';
import { mergeRecoveredGames, readLibrary, writeLibrary } from './library-storage';

const CUSTOM = 'rubix:console-game-custom';
export type LibraryArchive = { format: 'rubix-library'; version: 1; games: Game[]; customizations: Record<string, unknown>; files: Record<string, string>; playtime: unknown[] };
const safeObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).some(k => ['__proto__', 'constructor', 'prototype'].includes(k));
export function parseLibraryArchive(text: string): LibraryArchive {
  if (text.length > 256 * 1024 * 1024) throw Error('Archive exceeds 256 MB.');
  const v = JSON.parse(text);
  if (v?.format !== 'rubix-library' || v.version !== 1 || !Array.isArray(v.games) || v.games.length > 5000 || v.games.some(g => !g || typeof g.id !== 'string' || !g.id || typeof g.title !== 'string') || new Set(v.games.map(g => g.id)).size !== v.games.length || !safeObject(v.customizations) || !safeObject(v.files) || !Array.isArray(v.playtime)) throw Error('Invalid Rubix library archive; nothing was imported.');
  if (Object.entries(v.files).some(([key, data]) => !key.startsWith('file:') || typeof data !== 'string' || !/^data:(image\/(png|jpeg|webp|gif)|audio\/[a-z0-9.+-]+|application\/octet-stream);base64,[a-z0-9+/=]*$/i.test(data))) throw Error('Invalid uploaded artwork/audio; nothing was imported.');
  if (refs([v.games, v.customizations]).some(ref => !(ref in v.files))) throw Error('Archive is missing an uploaded artwork/audio file.');
  return v;
}
function db() { return new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open('rubix-console', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
async function readFile(ref: string) { const d = await db(); try { return await new Promise<Blob>((resolve, reject) => { const r = d.transaction('files').objectStore('files').get(ref.slice(5)); r.onsuccess = () => r.result instanceof Blob ? resolve(r.result) : reject(Error(`Uploaded file missing: ${ref}`)); r.onerror = () => reject(r.error); }); } finally { d.close(); } }
const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
function refs(value: unknown): string[] { if (typeof value === 'string') return value.startsWith('file:') ? [value] : []; if (value && typeof value === 'object') return Object.values(value).flatMap(refs); return []; }
export async function exportLibrary(playtime: unknown[] = []): Promise<LibraryArchive> {
  const games = readLibrary();
  const customizations = JSON.parse(localStorage.getItem(CUSTOM) ?? '{}');
  if (!safeObject(customizations)) throw Error('Unreadable customizations; no incomplete export was created.');
  const files: Record<string, string> = {};
  for (const ref of new Set(refs([games, customizations]))) files[ref] = await dataUrl(await readFile(ref));
  const archive: LibraryArchive = { format: 'rubix-library', version: 1, games, customizations, files, playtime };
  parseLibraryArchive(JSON.stringify(archive)); return archive;
}
export async function importLibrary(archive: LibraryArchive, expectedRaw: string | null) {
  parseLibraryArchive(JSON.stringify(archive));
  if (localStorage.getItem(STORAGE_KEY) !== expectedRaw) throw Error('Library changed since review. Review the import again.');
  const current = readLibrary();
  const customRaw = localStorage.getItem(CUSTOM);
  const custom = JSON.parse(customRaw ?? '{}');
  if (!safeObject(custom)) throw Error('Unreadable customizations; no changes saved.');
  // New IDs for embedded files prevent overwriting existing user uploads, even on ID collision.
  const newGames = mergeRecoveredGames(current, archive.games).slice(current.length);
  const additions = Object.fromEntries(Object.entries(archive.customizations).filter(([id])=>!Object.prototype.hasOwnProperty.call(custom,id)));
  const needed = new Set(refs([newGames,additions]));
  const remap: Record<string, string> = Object.create(null);
  const d = await db();
  try {
    const decoded = Object.entries(archive.files).filter(([ref])=>needed.has(ref)).map(([ref, data]) => {
      const key = `import:${crypto.randomUUID()}`; remap[ref] = `file:${key}`;
      const [head, encoded] = data.split(','); const binary = atob(encoded); const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
      return [key, new Blob([bytes], { type: head.slice(5, head.indexOf(';')) })] as const;
    });
    await new Promise<void>((resolve, reject) => { const t = d.transaction('files', 'readwrite'); t.oncomplete = () => resolve(); t.onabort = t.onerror = () => reject(t.error); for (const [key, blob] of decoded) t.objectStore('files').add(blob, key); });
  } catch (error) { d.close(); throw error; }
  try {
  const replace = (v: unknown): any => typeof v === 'string' ? remap[v] ?? v : Array.isArray(v) ? v.map(replace) : safeObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, replace(x)])) : v;
  const recovered = newGames.map(g => replace(g) as Game);
  const next = mergeRecoveredGames(current, recovered);
  const merged = { ...replace(additions), ...custom }; // Existing overrides always win.
  // Prepare a complete undo snapshot before any local metadata mutation.
  const undo = JSON.stringify({ games: expectedRaw, customizations: customRaw });
  if (localStorage.getItem(STORAGE_KEY) !== expectedRaw || localStorage.getItem(CUSTOM) !== customRaw) throw Error('Library changed during import. Nothing was replaced.');
  if (newGames.length === 0 && !Object.keys(additions).length) return 0;
  localStorage.setItem('rubix:library-import:undo:v1', undo);
  localStorage.setItem(`${CUSTOM}:backup:v1`, customRaw ?? '{}');
  localStorage.setItem(CUSTOM, JSON.stringify(merged));
  reloadCustomizations();
  try { writeLibrary(next, localStorage, { expectedRaw }); }
  catch (error) { if (customRaw === null) localStorage.removeItem(CUSTOM); else localStorage.setItem(CUSTOM, customRaw); reloadCustomizations(); throw error; }
  } catch (error) {
    await new Promise<void>((resolve,reject)=>{
      const tx=d.transaction("files","readwrite");
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
      for(const id of Object.values(remap)) tx.objectStore("files").delete(id.slice(5));
    });
    throw error;
  } finally { d.close(); }
  window.dispatchEvent(new Event('rubix:games-changed'));
  return newGames.length;
}
export function downloadLibrary(archive: LibraryArchive) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'RUBIX-library-backup.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
