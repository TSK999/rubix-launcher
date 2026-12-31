// Per-game custom splash screens, shared by Desktop Mode and Console Mode.
// The image is copied into Rubix storage (the same uploaded-file store as artwork); game folders are only read.
import type { Game } from "@/lib/game-types";
import { deleteFile, getCustomization, setCustomization, storeFile } from "@/console/customization";

export type SplashFit = "fill" | "fit" | "stretch";
export type GameSplash = {
  /** `file:<key>` reference into Rubix storage. */
  src: string;
  /** Original file name, for display only. */
  name?: string;
  fit?: SplashFit;
  indicator?: boolean;
  minSeconds?: number;
  /** Set when the image was found in the game's folder rather than chosen by hand. */
  detected?: boolean;
};
export type ResolvedSplash = Required<Pick<GameSplash, "src" | "fit" | "indicator" | "minSeconds">> & Pick<GameSplash, "name" | "detected">;

export const SPLASH_FITS: { value: SplashFit; label: string; hint: string }[] = [
  { value: "fill", label: "Fill", hint: "Covers the screen; edges may be cropped" },
  { value: "fit", label: "Fit", hint: "Shows the whole image; bars may appear" },
  { value: "stretch", label: "Stretch", hint: "Covers the screen; proportions may change" },
];
export const SPLASH_FIT_CLASS: Record<SplashFit, string> = { fill: "object-cover", fit: "object-contain", stretch: "object-fill" };
export const SPLASH_ACCEPT = ".png,.jpg,.jpeg,.webp";
export const SPLASH_MAX_BYTES = 25 * 1024 * 1024;
export const SPLASH_MAX_SECONDS = 15;
export const SPLASH_DEFAULT_SECONDS = 2;
/** How long either interface waits for a game window before giving up. Nothing is closed when it passes. */
export const SPLASH_TIMEOUT_MS = 180_000;

const clampSeconds = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.min(SPLASH_MAX_SECONDS, Math.max(0, Math.round(n))) : SPLASH_DEFAULT_SECONDS);

/** The splash a game will show, with defaults applied; `null` when it has none. */
export const splashOf = (custom?: { splash?: GameSplash } | null): ResolvedSplash | null => {
  const s = custom?.splash;
  if (!s || typeof s.src !== "string" || !s.src.startsWith("file:")) return null;
  return {
    src: s.src,
    name: s.name,
    detected: s.detected,
    fit: s.fit === "fit" || s.fit === "stretch" ? s.fit : "fill",
    indicator: s.indicator === true,
    minSeconds: clampSeconds(s.minSeconds),
  };
};

export const nextFit = (fit: SplashFit, direction: 1 | -1): SplashFit => {
  const order = SPLASH_FITS.map((f) => f.value);
  return order[(order.indexOf(fit) + direction + order.length) % order.length];
};

/** Milliseconds the splash still has to stay up to honour its minimum display time. */
export const splashHoldMs = (shownAt: number, minSeconds: number | undefined, now: number) =>
  Math.max(0, shownAt + (minSeconds ?? 0) * 1000 - now);

export const sniffImage = (bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null => {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length > 8 && bytes[0] === 0x89 && text(1, 4) === "PNG") return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 12 && text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  return null;
};

const head = (file: Blob) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file.slice(0, 16));
  });

/** Why a file can't be used as a splash, or `null` when it can. Checks the contents, not only the name. */
export const splashFileProblem = async (file: File): Promise<string | null> => {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name)) return "Choose a PNG, JPG or WebP image.";
  if (file.size > SPLASH_MAX_BYTES) return "This image is larger than 25 MB.";
  try {
    if (!sniffImage(await head(file))) return "This file is not a PNG, JPG or WebP image.";
  } catch {
    return "This file could not be read.";
  }
  return null;
};

/** Copies the image into Rubix storage and makes it the game's splash, keeping its scaling and timing. */
export const saveSplashFile = async (gameId: string, file: File, detected = false): Promise<{ ok: boolean; error?: string }> => {
  const problem = await splashFileProblem(file);
  if (problem) return { ok: false, error: problem };
  const previous = getCustomization(gameId).splash;
  let ref: string;
  try {
    ref = await storeFile(gameId, "splash", file);
  } catch {
    return { ok: false, error: "The image could not be saved to Rubix storage." };
  }
  const { fit, indicator, minSeconds } = previous ?? {};
  const saved = setCustomization(gameId, { splash: { fit, indicator, minSeconds, src: ref, name: file.name, detected: detected || undefined }, splashAuto: undefined });
  if (!saved) {
    await deleteFile(ref);
    return { ok: false, error: "The splash setting could not be saved." };
  }
  if (previous?.src && previous.src !== ref) await deleteFile(previous.src);
  return { ok: true };
};

export const updateSplash = (gameId: string, patch: Pick<GameSplash, "fit" | "indicator" | "minSeconds">) => {
  const current = getCustomization(gameId).splash;
  if (!current) return false;
  return setCustomization(gameId, { splash: { ...current, ...patch } });
};

/** Removes only Rubix's copy. A splash in the game folder is left alone and not picked up again by itself. */
export const removeSplash = async (gameId: string) => {
  const current = getCustomization(gameId).splash;
  if (!setCustomization(gameId, { splash: undefined, splashAuto: false })) return false;
  await deleteFile(current?.src);
  return true;
};

const fromDataUrl = (dataUrl: string, name: string): File | null => {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i.exec(dataUrl);
  if (!match) return null;
  const raw = atob(match[2]);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new File([bytes], name, { type: match[1] });
};

export type DetectResult = "applied" | "none" | "unavailable" | "error";
const detectSource = (game: Pick<Game, "path" | "steamAppId">) => {
  const exePath = typeof game.path === "string" && /^[a-z]:\\.+\.exe$/i.test(game.path) ? game.path : undefined;
  const steamAppId = Number.isInteger(game.steamAppId) && game.steamAppId! > 0 ? game.steamAppId : undefined;
  return exePath || steamAppId ? { exePath, steamAppId } : null;
};
/** Whether this game has a folder Rubix can look in (a local executable or an installed Steam game). */
export const canDetectSplash = (game: Pick<Game, "path" | "steamAppId">) => !!window.rubix?.console?.splashDetect && !!detectSource(game);

/** Looks in the game's own folder for a splash image and copies it into Rubix storage. Read-only on the game. */
export const detectSplash = async (game: Pick<Game, "id" | "path" | "steamAppId">): Promise<DetectResult> => {
  const api = window.rubix?.console?.splashDetect;
  const source = detectSource(game);
  if (!api || !source) return "unavailable";
  try {
    const res = await api(source);
    if (!res?.ok) return "error";
    if (!res.found || !res.dataUrl) return "none";
    const file = fromDataUrl(res.dataUrl, (res.name || "splash.png").slice(0, 120));
    if (!file) return "none";
    return (await saveSplashFile(game.id, file, true)).ok ? "applied" : "error";
  } catch {
    return "error";
  }
};

const autoTried = new Map<string, Promise<void>>();
/**
 * One automatic look per game per session, and only while the game has no splash and the owner
 * has not removed one. Never replaces a splash that is already set.
 */
export const ensureDetectedSplash = (game: Pick<Game, "id" | "path" | "steamAppId">): Promise<void> => {
  const custom = getCustomization(game.id);
  if (custom.splash || custom.splashAuto === false || !canDetectSplash(game)) return Promise.resolve();
  let job = autoTried.get(game.id);
  if (!job) {
    job = detectSplash(game).then(() => undefined);
    autoTried.set(game.id, job);
  }
  return job;
};
export const resetSplashDetectionForTests = () => autoTried.clear();

// ---- When the splash comes down (Desktop Mode; Console Mode has its own launch tracking). ----

export type SplashWatch = {
  /** The launch request itself: still starting, accepted by the system, or refused / already running. */
  outcome: "starting" | "accepted" | "stopped";
  /** Whether Rubix can see this game's process and window. */
  detectable: boolean;
  readiness: "waiting" | "initializing" | "ready";
  seenRunning: boolean;
  /** Another window (a launcher, a sign-in prompt or the game) came in front of Rubix. */
  blurred: boolean;
  scanFailures: number;
  /** Milliseconds since a process that had been seen disappeared again; 0 while it is still there. */
  goneMs: number;
  elapsedMs: number;
  minMs: number;
};
export type SplashVerdict = "hold" | "ready" | "stopped" | "ended" | "handoff" | "timeout";

export const splashVerdict = (w: SplashWatch): SplashVerdict => {
  if (w.outcome === "stopped") return "stopped"; // a failed launch never keeps the screen covered
  if (w.elapsedMs >= SPLASH_TIMEOUT_MS) return "timeout";
  if (w.outcome === "starting" || w.elapsedMs < w.minMs) return "hold";
  if (w.readiness === "ready") return "ready";
  // The process that was started is gone. A wrapper or compatibility layer (such as Vodka) exits like this
  // after handing over to the real game, so wait for another window or a short grace period before leaving.
  if (w.seenRunning && w.readiness === "waiting") return w.blurred || w.goneMs >= 8000 ? "ended" : "hold";
  // No window signal available: leave once something else is in front, or after a short grace period.
  if (!w.detectable) return w.blurred || w.elapsedMs >= 20_000 ? "handoff" : "hold";
  if (w.scanFailures >= 3) return "handoff";
  return "hold";
};
