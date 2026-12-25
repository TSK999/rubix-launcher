import { STORAGE_KEY, type Game } from './game-types';

/** Invalid data is never silently replaced. Backups precede every library mutation. */
export function readLibrary(storage: Pick<Storage, 'getItem'> = localStorage): Game[] {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return [];
  const value = JSON.parse(raw);
  if (!Array.isArray(value) || value.some(g => !g || typeof g.id !== 'string' || typeof g.title !== 'string'))
    throw Error('Your saved library could not be read. It has been preserved; restore a backup before editing.');
  return value;
}
export function writeLibrary(games: Game[], storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
  readLibrary(storage); // Fail closed on corrupt or inaccessible storage.
  const previous = storage.getItem(STORAGE_KEY);
  const next = JSON.stringify(games);
  if (previous === next) return;
  if (previous !== null) {
    storage.setItem(`${STORAGE_KEY}:backup:v1`, previous);
    if (JSON.parse(previous).length > 0) storage.setItem(`${STORAGE_KEY}:last-populated:v1`, previous);
  }
  storage.setItem(STORAGE_KEY, next);
  storage.setItem(`${STORAGE_KEY}:schema`, '1');
}

/** Keep the previous JSON value before updating existing local Console preferences. */
export function writeLocalJson(key: string, value: unknown, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
  const previous = storage.getItem(key);
  const next = JSON.stringify(value);
  if (previous === next) return;
  if (previous !== null) {
    JSON.parse(previous); // A malformed value is preserved for recovery, never replaced by defaults.
    storage.setItem(`${key}:backup:v1`, previous);
  }
  storage.setItem(key, next);
}
