import { toast } from "sonner";
import { writeLocalJson } from "@/lib/library-storage";
import { useSyncExternalStore } from "react";

export type Soundtrack = {
  /** A remote URL the user is authorised to use, or `file:<key>` for an uploaded file. */
  src: string;
  label?: string;
  start: number; // seconds
  volume: number; // 0..1
  loop: boolean;
  /** Extra tracks; one is picked at random each time the game is highlighted. */
  alternates: { src: string; label?: string }[];
};

export type GameCustomization = {
  cover?: string;
  /** Square-tile focal position in percent; absent preserves centered cropping. */
  coverCropX?: number;
  coverCropY?: number;
  background?: string;
  logo?: string;
  displayName?: string;
  hidden?: boolean; // hidden from the home carousel
  pinned?: boolean;
  launchArgs?: string;
  soundtrack?: Soundtrack;
  /** `false` turns automatic soundtrack discovery off for this game. */
  autoSoundtrack?: boolean;
  /** Custom splash shown full screen from Play until the game window is ready. */
  splash?: import("@/lib/game-splash").GameSplash;
  /** `false` after the owner removed a splash: one found in the game folder is not picked up again by itself. */
  splashAuto?: boolean;
};

type CustomMap = Record<string, GameCustomization>;

const KEY = "rubix:console-game-custom";
const DB_NAME = "rubix-console";
const STORE = "files";

const read = (): CustomMap => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
};

let current = read();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const reloadCustomizations = () => {
  current = read();
  listeners.forEach(l => l());
};

export const getCustomizations = () => current;
export const getCustomization = (gameId: string): GameCustomization => current[gameId] ?? {};

export const setCustomization = (gameId: string, patch: Partial<GameCustomization>) => {
  const next = { ...(current[gameId] ?? {}), ...patch };
  (Object.keys(next) as (keyof GameCustomization)[]).forEach((k) => {
    if (next[k] === undefined || next[k] === "") delete next[k];
  });
  const updated = { ...current, [gameId]: next };
  try { writeLocalJson(KEY, updated); }
  catch { toast.error("Customization not saved. Check storage and retry."); return false; }
  current = updated;
  listeners.forEach((l) => l());
  return true;
};

export const useCustomizations = () => useSyncExternalStore(subscribe, getCustomizations, getCustomizations);

// ---- Uploaded files (artwork and audio) live in IndexedDB: too large for localStorage. ----

const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const req = fn(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(req.result);
    transaction.onabort = () => reject(transaction.error);
    db.close();
  });
};

export const AUDIO_ACCEPT = ".mp3,.wav,.ogg,.flac,audio/mpeg,audio/wav,audio/ogg,audio/flac";
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

/** Stores an uploaded file and returns the `file:<key>` reference to keep in a customization. */
export const storeFile = async (gameId: string, slot: string, file: File): Promise<string> => {
  const key = `${gameId}:${slot}:${Date.now()}`;
  await tx("readwrite", (s) => s.put(file, key));
  return `file:${key}`;
};

export const deleteFile = async (ref?: string) => {
  if (!ref?.startsWith("file:")) return;
  const url = urlCache.get(ref);
  if (url) URL.revokeObjectURL(url);
  urlCache.delete(ref);
  try {
    await tx("readwrite", (s) => s.delete(ref.slice(5)));
  } catch {
    /* already gone */
  }
};

const urlCache = new Map<string, string>();

/** Turns a stored reference into something an <img> or <audio> can load. */
export const resolveMediaUrl = async (ref: string): Promise<string> => {
  if (!ref.startsWith("file:")) return ref;
  const cached = urlCache.get(ref);
  if (cached) return cached;
  const blob = await tx<Blob | undefined>("readonly", (s) => s.get(ref.slice(5)));
  if (!blob) throw new Error("The uploaded file is no longer available");
  const concurrent = urlCache.get(ref);
  if (concurrent) return concurrent;
  const url = URL.createObjectURL(blob);
  urlCache.set(ref, url);
  return url;
};

/** Whether this browser/desktop build can decode the given audio file type. */
export const canPlayAudio = (file: File): boolean => {
  const type =
    file.type ||
    { mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac" }[
      file.name.split(".").pop()?.toLowerCase() ?? ""
    ] ||
    "";
  if (!type) return false;
  return document.createElement("audio").canPlayType(type) !== "";
};
