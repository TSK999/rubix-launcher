import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Game } from "@/lib/game-types";
import { readLibrary } from "@/lib/library-storage";
import { launchReadiness } from "@/console/sessions";
import { splashVerdict, type ResolvedSplash, type SplashVerdict, type SplashWatch } from "@/lib/game-splash";
import { GameSplashImage } from "@/components/GameSplashImage";

type Props = { game: Game; splash: ResolvedSplash; outcome: SplashWatch["outcome"]; onDone: () => void };

/**
 * Desktop Mode's splash: the main window goes borderless and full screen, shows the image, and steps aside
 * once the game's own window is ready. Every exit path (ready, failed, cancelled, timed out, unmounted)
 * restores the window, so nothing invisible is ever left covering the screen.
 */
export const GameSplashOverlay = ({ game, splash, outcome, onDone }: Props) => {
  const api = window.rubix?.console;
  const detectable = !!api?.sessions && ((typeof game.path === "string" && /\.exe$/i.test(game.path)) || Number.isInteger(game.steamAppId));
  const [leaving, setLeaving] = useState(false);
  const watch = useRef({ startedAt: Date.now(), readiness: "waiting" as SplashWatch["readiness"], seenRunning: false, blurred: false, scanFailures: 0, exePath: undefined as string | undefined, goneAt: 0, done: false, scanning: false });
  const live = useRef({ outcome, onDone });
  live.current = { outcome, onDone };
  const cancelRef = useRef<HTMLButtonElement>(null);

  const finish = useCallback(
    (reason: SplashVerdict | "cancel") => {
      const s = watch.current;
      if (s.done) return;
      s.done = true;
      const leave = () => {
        setLeaving(true);
        window.setTimeout(() => live.current.onDone(), 320);
      };
      if (reason === "timeout") toast.error("Game window could not be confirmed", { description: "Check the game's launcher or sign-in prompt. No game has been closed." });
      // Bring the game forward once, and only if Rubix is still the window in front.
      if (reason === "ready" && document.hasFocus() && s.exePath && /\.exe$/i.test(s.exePath) && api?.resumeGame) {
        void Promise.race([api.resumeGame({ exePath: s.exePath }), new Promise((r) => window.setTimeout(r, 1500))]).catch(() => undefined).then(leave);
      } else leave();
    },
    [api],
  );

  useEffect(() => {
    void api?.splashMode?.(true);
    cancelRef.current?.focus();
    const onBlur = () => (watch.current.blurred = true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish("cancel");
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey, true);
    const scan = async () => {
      const s = watch.current;
      if (s.done || s.scanning || live.current.outcome !== "accepted" || !detectable) return;
      s.scanning = true;
      try {
        const res = await api!.sessions!(readLibrary().map((g) => ({ id: g.id, exePath: g.path, steamAppId: g.steamAppId })));
        if (!res?.ok) s.scanFailures++;
        else {
          const session = res.sessions.find((x) => x.id === game.id);
          s.scanFailures = 0;
          s.readiness = launchReadiness(session);
          if (session?.running) {
            s.seenRunning = true;
            s.goneAt = 0;
            s.exePath = session.exePath || game.path;
          } else if (s.seenRunning && !s.goneAt) s.goneAt = Date.now();
        }
      } catch {
        s.scanFailures++;
      } finally {
        s.scanning = false;
      }
    };
    const tick = window.setInterval(() => {
      const s = watch.current;
      const verdict = splashVerdict({ outcome: live.current.outcome, detectable, readiness: s.readiness, seenRunning: s.seenRunning, blurred: s.blurred, scanFailures: s.scanFailures, goneMs: s.goneAt ? Date.now() - s.goneAt : 0, elapsedMs: Date.now() - s.startedAt, minMs: splash.minSeconds * 1000 });
      if (verdict !== "hold") finish(verdict);
    }, 250);
    const poll = window.setInterval(() => void scan(), 2000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKey, true);
      void api?.splashMode?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      role="status"
      aria-label={`Starting ${game.title}`}
      className={`fixed inset-0 z-[100] bg-background transition-opacity duration-300 ${leaving ? "pointer-events-none opacity-0" : "animate-enter opacity-100"}`}
    >
      <GameSplashImage splash={splash} onError={() => finish("stopped")} />
      <button
        ref={cancelRef}
        type="button"
        onClick={() => finish("cancel")}
        className="absolute bottom-6 right-6 rounded-full bg-background/50 px-4 py-2 text-sm text-foreground/70 backdrop-blur-md transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Dismiss <span className="ml-1 text-foreground/45">Esc</span>
      </button>
    </div>
  );
};
