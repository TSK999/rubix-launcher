import { readLibrary, writeLibrary } from "@/lib/library-storage";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { STORAGE_KEY, getGameSource, type Game, type GameSource } from "@/lib/game-types";
import { fetchCatalog, fetchEarned } from "@/lib/passport";
import { fetchMyRubixFriends } from "@/lib/rubix-profile";
import { controlSpotify, fetchMySpotifyConnection, fetchNowPlaying, type SpotifyControlAction } from "@/lib/spotify";
import { resolveMediaUrl, type GameCustomization } from "./customization";

// ---- The launcher's one game library (localStorage), shared with Desktop Mode ----

const GAMES_EVENT = "rubix:games-changed";
let gamesRaw: string | null = null;
let gamesParsed: Game[] = [];

const readGames = (): Game[] => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    /* storage blocked */
  }
  if (raw !== gamesRaw) {
    gamesRaw = raw;
    try {
      gamesParsed = readLibrary();
    } catch {
      /* Preserve the last valid snapshot on corrupt storage. */
    }
  }
  return gamesParsed;
};

const subscribeGames = (l: () => void) => {
  window.addEventListener(GAMES_EVENT, l);
  window.addEventListener("storage", l);
  return () => {
    window.removeEventListener(GAMES_EVENT, l);
    window.removeEventListener("storage", l);
  };
};

export const updateLibraryGame = (id: string, patch: Partial<Game> | ((g: Game) => Partial<Game>)) => {
  const next = readGames().map((g) => (g.id === id ? { ...g, ...(typeof patch === "function" ? patch(g) : patch) } : g));
  writeLibrary(next);
  window.dispatchEvent(new Event(GAMES_EVENT));
};

export const useLibraryGames = () => useSyncExternalStore(subscribeGames, readGames, readGames);

// ---- Artwork ----

const steamArt = (id: number, file: string) => `https://cdn.akamai.steamstatic.com/steam/apps/${id}/${file}`;

/** Ordered artwork candidates; the first that loads is shown. */
export const artworkFor = (g: Game, c: GameCustomization) => {
  const list = (...xs: (string | undefined)[]) => xs.filter((x): x is string => !!x);
  return {
    cover: list(c.cover, g.steamAppId ? steamArt(g.steamAppId, "library_600x900.jpg") : undefined, g.cover),
    background: list(c.background, g.steamAppId ? steamArt(g.steamAppId, "library_hero.jpg") : undefined, c.cover, g.cover),
    logo: list(c.logo, g.steamAppId ? steamArt(g.steamAppId, "logo.png") : undefined),
  };
};

export const titleOf = (g: Game, c: GameCustomization) => c.displayName?.trim() || g.title;

/** Resolves an uploaded-file reference (or plain URL) to something loadable. */
export const useMediaUrl = (ref?: string) => {
  const [url, setUrl] = useState<string | undefined>(ref && !ref.startsWith("file:") ? ref : undefined);
  useEffect(() => {
    let live = true;
    if (!ref) return setUrl(undefined);
    if (!ref.startsWith("file:")) return setUrl(ref);
    setUrl(undefined);
    resolveMediaUrl(ref).then(
      (u) => live && setUrl(u),
      () => live && setUrl(undefined),
    );
    return () => {
      live = false;
    };
  }, [ref]);
  return url;
};

// ---- Install / running state ----

export type GameStatus = "running" | "installed" | "not-installed" | "unknown";

export const SOURCE_LABEL: Record<GameSource, string> = {
  steam: "Steam",
  epic: "Epic Games",
  ea: "EA app",
  xbox: "Xbox",
  riot: "Riot",
  other: "Other",
};

/**
 * `steamInstalled` is null when the desktop app can't tell us (browser, or Steam not found).
 * Epic, EA, Xbox and Riot entries only ever come from an installed-games scan.
 */
export const statusOf = (g: Game, steamInstalled: Set<number> | null, runningId: string | null): GameStatus => {
  if (runningId === g.id) return "running";
  const source = getGameSource(g);
  if (source === "steam") {
    if (!steamInstalled) return "unknown";
    return steamInstalled.has(g.steamAppId!) ? "installed" : "not-installed";
  }
  if (source !== "other") return "installed";
  if (!g.path) return "unknown";
  return "installed";
};

export const useSteamInstalled = () => {
  const { data } = useQuery({
    queryKey: ["console", "steam-installed"],
    queryFn: async () => {
      const res = await window.rubix?.console?.steamInstalled();
      return res?.ok && res.appIds ? res.appIds : null;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
  return useMemo(() => (data ? new Set(data) : null), [data]);
};

/** Whether the desktop app can watch this game's process. */
export const canDetectRunning = (g: Game) =>
  !!window.rubix?.console && (!!g.steamAppId || (!!g.path && /\.exe$/i.test(g.path)));

// ---- Social / music ----

export const useFriends = (userId?: string) =>
  useQuery({
    queryKey: ["console", "friends", userId],
    enabled: !!userId,
    queryFn: () => fetchMyRubixFriends(userId!),
    refetchInterval: 60_000,
  });

export const useSpotify = (userId?: string) => {
  const qc = useQueryClient();
  const connection = useQuery({
    queryKey: ["console", "spotify-connection", userId],
    enabled: !!userId,
    queryFn: fetchMySpotifyConnection,
    staleTime: 5 * 60_000,
  });
  const connected = !!connection.data;
  const now = useQuery({
    queryKey: ["console", "spotify-now", userId],
    enabled: !!userId && connected,
    queryFn: async () => (await fetchNowPlaying([userId!])).get(userId!) ?? null,
    refetchInterval: 10_000,
  });
  const control = useCallback(
    async (cmd: SpotifyControlAction) => {
      await controlSpotify(cmd);
      window.setTimeout(() => void qc.invalidateQueries({ queryKey: ["console", "spotify-now", userId] }), 600);
    },
    [qc, userId],
  );
  const track = now.data ?? null;
  const loading = connection.isLoading;
  return useMemo(() => ({ connected, loading, track, control }), [connected, loading, track, control]);
};

export type UpdaterStatus = { status: string; percent?: number; version?: string; message?: string };

/** Launcher update progress from the desktop app; null in the browser. */
export const useUpdater = () => {
  const [state, setState] = useState<UpdaterStatus | null>(null);
  useEffect(() => {
    const updater = window.rubix?.updater;
    if (!updater) return;
    return updater.onStatus(({ status, payload }: { status: string; payload?: Record<string, unknown> }) =>
      setState({
        status,
        percent: typeof payload?.percent === "number" ? payload.percent : undefined,
        version: typeof payload?.version === "string" ? payload.version : undefined,
        message: typeof payload?.message === "string" ? payload.message : undefined,
      }),
    );
  }, []);
  return state;
};

export type PlayerEvent = { event_id: string; title: string; artist: string; album: string; started_at: string };

/** Listening history written by Rubix Player (Navidrome) for this account. */
export const usePlayerHistory = (userId?: string) =>
  useQuery({
    queryKey: ["console", "player-history", userId],
    enabled: !!userId,
    queryFn: async (): Promise<PlayerEvent[]> => {
      const { data, error } = await supabase
        .from("player_listen_events")
        .select("event_id, title, artist, album, started_at")
        .order("started_at", { ascending: false })
        .order("event_id", { ascending: false })
        .limit(40);
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 60_000,
  });

export const useStamps = (userId?: string) =>
  useQuery({
    queryKey: ["console", "stamps", userId],
    enabled: !!userId,
    queryFn: async () => {
      const [catalog, earned] = await Promise.all([fetchCatalog(), fetchEarned(userId!)]);
      const byId = new Map(catalog.map((s) => [s.id, s]));
      return earned
        .map((e) => ({ ...e, stamp: byId.get(e.stamp_id) }))
        .filter((e) => !!e.stamp)
        .sort((a, b) => b.earned_at.localeCompare(a.earned_at));
    },
    staleTime: 60_000,
  });

export const useRecentScreenshots = (userId?: string) =>
  useQuery({
    queryKey: ["console", "screenshots", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("game_screenshots_user")
        .select("id, storage_path, game_key, taken_at")
        .eq("user_id", userId!)
        .order("taken_at", { ascending: false })
        .limit(6);
      if (error) throw error;
      return Promise.all(
        (data ?? []).map(async (r) => {
          const { data: signed } = await supabase.storage.from("game-screenshots").createSignedUrl(r.storage_path, 3600);
          return { ...r, url: signed?.signedUrl ?? "" };
        }),
      );
    },
    staleTime: 5 * 60_000,
  });

// ---- Formatting ----

export const timeAgo = (ts?: number | string | null) => {
  if (!ts) return "Never";
  const ms = Date.now() - (typeof ts === "number" ? ts : new Date(ts).getTime());
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(Date.now() - ms).toLocaleDateString();
};

export const formatBytes = (n: number) => {
  const gb = n / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(gb >= 100 ? 0 : 1)} GB` : `${Math.round(n / 1024 ** 2)} MB`;
};

export const useClock = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  return now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};
