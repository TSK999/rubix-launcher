// Platform-independent view of the native game services (pause, per-game volume, GPU load, Home button).
// The interface only talks to this contract; Windows supplies it today through electron/native/.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Game } from "@/lib/game-types";

export type GameNativeStatus = {
  ok: boolean;
  error?: string;
  running?: boolean;
  paused?: boolean;
  pauseSupported?: boolean;
  pauseReason?: string;
  /** 0–1, the game's own slider in the system mixer. Missing until the game has produced sound. */
  volume?: number;
  /** Percent of the 3D engine used by this game. Missing on the first reading or without counters. */
  gpu?: number;
  /** Dedicated video memory in bytes. */
  vram?: number;
};

const isExe = (g?: Pick<Game, "path">) => typeof g?.path === "string" && /^[a-z]:\\.+\.exe$/i.test(g.path);

export function useGameNative(game: Game | undefined, active: boolean) {
  const api = window.rubix?.console;
  const qc = useQueryClient();
  const key = ["console", "game-native", game?.id, game?.path];
  const query = useQuery({
    queryKey: key,
    enabled: active && !!api?.gameStatus && isExe(game),
    refetchInterval: 3000,
    queryFn: () => api!.gameStatus!({ exePath: game!.path }),
  });
  const run = async (call: Promise<{ ok: boolean; error?: string }> | undefined) => {
    const res = (await call) ?? { ok: false, error: "Requires the Rubix desktop app on Windows." };
    await qc.invalidateQueries({ queryKey: key });
    return res;
  };
  return {
    status: query.data?.ok ? query.data : undefined,
    available: !!api?.gameStatus && isExe(game),
    pause: () => run(api?.pauseGame?.({ exePath: game?.path })),
    unpause: () => run(api?.unpauseGame?.({ exePath: game?.path })),
    setVolume: (value: number) => run(api?.setGameVolume?.({ exePath: game?.path, value })),
  };
}

/** What the Control Centre says about pausing; never offers an action the platform refused. */
export function pauseState(status?: GameNativeStatus) {
  if (!status?.running) return { action: null, text: "Not available — use the game's pause menu" } as const;
  if (status.paused) return { action: "resume", text: "Paused by Rubix" } as const;
  if (status.pauseSupported) return { action: "pause", text: "Running" } as const;
  return { action: null, text: status.pauseReason || "Not available for this game" } as const;
}

/** Controller input can only be kept from a game by pausing it; otherwise say so plainly. */
export const inputIsolation = (status?: GameNativeStatus) =>
  status?.paused ? "Game execution is paused; controller input isolation is not verified" : "Game may still receive controller input";

export const stepVolume = (current: number, direction: 1 | -1) => Math.min(1, Math.max(0, Math.round((current + direction * 0.1) * 10) / 10));

export const formatVram = (bytes: number) => (bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(1)} GB` : `${Math.round(bytes / 1048576)} MB`);
