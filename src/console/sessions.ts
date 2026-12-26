import { useQuery } from '@tanstack/react-query';
import type { Game } from '@/lib/game-types';
export function useGameSessions(games: Game[], interval = 5000) {
  return useQuery({ queryKey: ['console', 'sessions', games.map(g => `${g.id}:${g.path || ''}:${g.steamAppId || ''}`).join('|')],
    enabled: !!window.rubix?.console?.sessions,
    refetchInterval: interval,
    queryFn: () => window.rubix!.console!.sessions!(games.map(g => ({ id: g.id, exePath: g.path, steamAppId: g.steamAppId }))),
  });
}

/** A launcher URI can ask its launcher to refocus an existing game; never spawn a second executable on resume failure. */
export function resumeMethod(game: Pick<Game, 'path'>, supported?: boolean) {
  if (typeof game.path === 'string' && /^[a-z][a-z0-9+.-]*:\/\//i.test(game.path)) return 'launcher' as const;
  if (supported !== false && typeof game.path === 'string' && /\.exe$/i.test(game.path)) return 'native' as const;
  return 'unsupported' as const;
}

export type LiveSession = { id: string; running: boolean; window: boolean; responsive?: boolean; memory?: number };
export const launchReadiness = (session?: LiveSession) => !session?.running ? 'waiting' : session.window && session.responsive ? 'ready' : 'initializing';
export function sessionWarnings(sessions: LiveSession[], limit: number, freeMem?: number) {
  const running = sessions.filter(s => s.running);
  return { count: running.length, memory: running.reduce((n,s) => n + (s.memory ?? 0), 0), overLimit: running.length >= limit, lowMemory: freeMem !== undefined && freeMem < 2 * 1024 ** 3 };
}
