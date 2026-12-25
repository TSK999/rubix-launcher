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
export function writeLibrary(games: Game[], storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage, options: { deletedIds?: string[]; expectedRaw?: string | null } = {}) {
  const existing = readLibrary(storage); // Fail closed on corrupt or inaccessible storage.
  const previous = storage.getItem(STORAGE_KEY);
  if ('expectedRaw' in options && previous !== options.expectedRaw) throw Error('The library changed elsewhere. Reload before saving; existing records are preserved.');
  if (!Array.isArray(games) || games.some(g => !g || typeof g.id !== 'string' || typeof g.title !== 'string') || new Set(games.map(g => g.id)).size !== games.length)
    throw Error('Invalid library update; existing records are preserved.');
  const ids = new Set(games.map(g => g.id));
  const deleted = new Set(options.deletedIds ?? []);
  if (existing.some(g => !ids.has(g.id) && !deleted.has(g.id))) throw Error('Unexpected game removal blocked. Reload the library before saving.');
  const next = JSON.stringify(games);
  if (previous === next) return;
  if (previous !== null) {
    // Preserve the first historical baseline forever; bounded structural history avoids quota exhaustion.
    const key = `${STORAGE_KEY}:history:v1`;
    const history = JSON.parse(storage.getItem(key) ?? '[]');
    if (!Array.isArray(history)) throw Error('Library history is unreadable; no changes were saved.');
    const membership = (raw: string) => JSON.parse(raw).map((g: Game) => g.id).sort().join('|');
    const structural = !history.length || membership(previous) !== membership(next);
    if (existing.length > 0 && structural && !history.some(s => s.raw === previous)) {
      const candidate = [...history, { at: Date.now(), raw: previous, deletedIds: options.deletedIds ?? [] }];
      while (candidate.length > 4 || (candidate.length > 1 && JSON.stringify(candidate).length > 512 * 1024)) candidate.splice(1, 1);
      try { storage.setItem(key, JSON.stringify(candidate)); }
      catch (error) { if (!history.length) throw Error(`Could not preserve the initial recovery snapshot; library unchanged. Export a backup before editing. ${error instanceof Error ? error.message : ''}`); }
    }
    for (const key of [`${STORAGE_KEY}:backup:v1`, `${STORAGE_KEY}:last-populated:v1`]) {
      const saved = storage.getItem(key);
      if (saved !== null) {
        const list = JSON.parse(saved);
        if (!Array.isArray(list)) throw Error('Recovery backup is unreadable; library unchanged.');
        // Never replace a healthier snapshot with one missing any of its permanent IDs.
        const previousIds = new Set(existing.map(g => g.id));
        if (list.some(g => !previousIds.has(g.id))) continue;
      }
      if (existing.length > 0 || saved === null) storage.setItem(key, previous);
    }
  }
  storage.setItem(`${STORAGE_KEY}:schema`, '1');
  // One atomic localStorage replacement, only after all recovery prerequisites succeed.
  storage.setItem(STORAGE_KEY, next);
}

/** Recovery adds missing IDs only. Current records win, including every user override. */
export function mergeRecoveredGames(current: Game[], recovered: Game[]): Game[] {
  const ids = new Set(current.map(g => g.id));
  const added = recovered.filter(g => { if (ids.has(g.id)) return false; ids.add(g.id); return true; });
  return [...current, ...added];
}

export type SteamSyncGame = { appId: number; title: string; cover?: string; launchPath?: string; lastPlayedAt?: number; description?: string; genre?: string; developer?: string };
/** Synchronisation never removes games or replaces existing paths/manual artwork. */
export function mergeSteamGames(current: Game[], incoming: SteamSyncGame[], refresh = true): Game[] {
  const next = [...current];
  for (const s of incoming) {
    if (!Number.isInteger(s.appId) || s.appId <= 0 || typeof s.title !== 'string') throw Error('Invalid Steam response; library unchanged.');
    const index = next.findIndex(g => g.steamAppId === s.appId);
    if (index >= 0) {
      if (refresh) { const g = next[index]; next[index] = { ...g, cover: g.cover || s.cover, path: g.path || s.launchPath,
        description: g.description || s.description, genre: g.genre || s.genre, developer: g.developer || s.developer,
        lastPlayedAt: Math.max(g.lastPlayedAt ?? 0, s.lastPlayedAt ?? 0) || undefined }; }
    } else next.unshift({ id: crypto.randomUUID(), title: s.title, cover: s.cover, path: s.launchPath, steamAppId: s.appId,
      addedAt: Date.now(), lastPlayedAt: s.lastPlayedAt, description: s.description, genre: s.genre, developer: s.developer });
  }
  return next;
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
