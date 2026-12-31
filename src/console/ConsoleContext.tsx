import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useRubixAuth, type RubixProfile } from "@/hooks/useRubixAuth";
import { useGamePlaytimes } from "@/hooks/useGamePlaytimes";
import type { GamePlaytime } from "@/lib/passport";
import type { Game } from "@/lib/game-types";
import { launchLibraryGame } from "@/lib/launch-game";
import { ensureDetectedSplash, splashHoldMs, splashOf } from "@/lib/game-splash";
import { ThemeMusicManager, type MusicState, type TrackSource } from "./audio";
import { createConsoleTrack, playSfx, preloadSoundtrack } from "./sfx";
import { autoThemeOf, refreshTheme, syncSoundtracks, useOstEntries } from "./autoOst";
import { getCustomization, setCustomization, useCustomizations, type GameCustomization } from "./customization";
import { canDetectRunning, statusOf, updateLibraryGame, useLibraryGames, useSpotify, useSteamInstalled, type GameStatus } from "./data";
import { onAnyInput } from "./input";
import { setPreferredInterface, useConsoleSettings } from "./settings";
import { usePlayerConnect } from "./playerConnect";
import { warmArtwork } from "./artwork";
import { useGameSessions, resumeMethod, launchReadiness, sessionWarnings } from "./sessions";

export type Section = "games" | "media" | "search" | "settings";
export const SECTIONS: Section[] = ["games", "media", "search", "settings"];

export type View =
  | { type: "library" }
  | { type: "details"; id: string }
  | { type: "customize"; id: string };

/** What the home carousel is pointing at. */
export type HomeTile = "welcome" | "library" | string;

type Ctx = {
  userId?: string;
  profile: RubixProfile | null;
  games: Game[];
  customs: Record<string, GameCustomization>;
  playtimes: Map<string, GamePlaytime>;
  status: (g: Game) => GameStatus;
  runningId: string | null;
  sessions: ReturnType<typeof useGameSessions>;
  player: ReturnType<typeof usePlayerConnect>;
  resume: (g: Game) => Promise<void>;
  launching: Game | null;
  cancelLaunch: () => void;
  launch: (g: Game) => void;
  toggleFavorite: (g: Game) => void;
  section: Section;
  setSection: (s: Section) => void;
  views: View[];
  openView: (v: View) => void;
  closeView: () => void;
  goHome: () => void;
  homeTile: HomeTile;
  setHomeTile: (t: HomeTile) => void;
  controlCentre: boolean;
  setControlCentre: (open: boolean) => void;
  music: MusicState;
  /** Game whose theme should be playing; null means the Rubix ambience. */
  themeGame: Game | null;
  /** Temporarily silence themes, e.g. while previewing a soundtrack. */
  holdMusic: (on: boolean) => void;
  spotify: ReturnType<typeof useSpotify>;
  exitToDesktop: () => void;
  /** Rendering is wound down while a game has the screen. */
  suspended: boolean;
};

const ConsoleContext = createContext<Ctx | null>(null);

export const useConsole = () => {
  const ctx = useContext(ConsoleContext);
  if (!ctx) throw new Error("useConsole must be used within ConsoleProvider");
  return ctx;
};

const AMBIENT_THEMES = ["dusk", "aurora", "orbit"] as const;

/** Picks which of a game's tracks to play for this highlight. */
const themeSourceFor = (g: Game, c: GameCustomization, autoUrl?: string): TrackSource | null => {
  const st = c.soundtrack;
  // A soundtrack set by hand always wins over the automatically found one.
  if (!st?.src) return autoUrl ? { id: `${g.id}:${autoUrl}`, kind: "url", src: autoUrl, start: 0, volume: 0.8, loop: true } : null;
  const options = [st.src, ...st.alternates.map((a) => a.src)];
  const src = options[Math.floor(Math.random() * options.length)];
  return { id: `${g.id}:${src}`, kind: "url", src, start: src === st.src ? st.start : 0, volume: st.volume, loop: st.loop };
};

export const ConsoleProvider = ({ children }: { children: ReactNode }) => {
  const navigate = useNavigate();
  const { user, profile } = useRubixAuth();
  const settings = useConsoleSettings();
  const games = useLibraryGames();
  const customs = useCustomizations();
  const [artworkRevision, setArtworkRevision] = useState(0);
  useEffect(() => { const refresh = () => setArtworkRevision(n => n + 1); window.addEventListener("rubix:artwork-discovered", refresh); return () => window.removeEventListener("rubix:artwork-discovered", refresh); }, []);
  const playtimes = useGamePlaytimes();
  const steamInstalled = useSteamInstalled();
  const spotify = useSpotify(user?.id);
  const player = usePlayerConnect(user?.id);


  const [section, setSectionState] = useState<Section>("games");
  const [views, setViews] = useState<View[]>([]);
  const [homeTile, setHomeTile] = useState<HomeTile>("welcome");
  const [controlCentre, setControlCentreState] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [launching, setLaunching] = useState<Game | null>(null);
  const sessions = useGameSessions(games, launching ? 1000 : 5000);
  const [suspended, setSuspended] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    const timer = window.setTimeout(() => void warmArtwork(games, customs, abort.signal), 2500);
    return () => { abort.abort(); window.clearTimeout(timer); };
  }, [games, customs]);

  // ------------------------------------------------------------------ music
  const musicRef = useRef<ThemeMusicManager>();
  if (!musicRef.current) musicRef.current = new ThemeMusicManager(createConsoleTrack);
  const manager = musicRef.current;
  const music = useSyncExternalStore(manager.subscribe, manager.getState, manager.getState);

  useEffect(() => () => manager.dispose(), [manager]);
  useEffect(() => manager.setMasterVolume(settings.musicVolume), [manager, settings.musicVolume]);
  useEffect(() => manager.setAmbientVolume(settings.ambienceVolume), [manager, settings.ambienceVolume]);
  const ambient = useMemo<TrackSource | null>(() => {
    if (!settings.ambienceEnabled) return null;
    if (settings.ambienceTheme === "custom") return settings.ambienceFile ? { id: `ambient:${settings.ambienceFile}`, kind: "url", channel: "ambient", src: settings.ambienceFile, loop: true } : null;
    const theme = settings.ambienceTheme === "random" ? AMBIENT_THEMES[Math.floor(Math.random() * AMBIENT_THEMES.length)] : settings.ambienceTheme;
    return { id: `rubix-ambient:${theme}`, kind: "ambient", ambientTheme: theme, volume: 0.8 };
  }, [settings.ambienceEnabled, settings.ambienceTheme, settings.ambienceFile]);
  useEffect(() => manager.setSuppressed("disabled", !settings.musicEnabled && !settings.ambienceEnabled), [manager, settings.musicEnabled, settings.ambienceEnabled]);
  // Personal music always wins over automatic game themes.
  const personalPlaying = !!spotify.track?.is_playing || player.playing;
  useEffect(() => manager.setSuppressed("personal", personalPlaying), [manager, personalPlaying]);
  // Browsers refuse audio before the first interaction; retry as soon as there is one.
  useEffect(() => {
    const off = onAnyInput(() => manager.unlock());
    return () => void off();
  }, [manager]);
  const ost = useOstEntries();
  /** Address of the automatically found theme, when automatic soundtracks apply to this game. */
  const autoUrlOf = useCallback(
    (gameId: string) =>
      settings.autoSoundtracks && customs[gameId]?.autoSoundtrack !== false ? autoThemeOf(gameId, ost)?.url : undefined,
    [settings.autoSoundtracks, ost, customs],
  );

  const topView = views[views.length - 1];
  const themeGame = useMemo(() => {
    const id = topView && topView.type !== "library" ? topView.id : section === "games" && !topView ? homeTile : null;
    return (id && games.find((g) => g.id === id)) || null;
  }, [topView, section, homeTile, games]);

  useEffect(() => {
    if (!themeGame) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => void warmArtwork([themeGame], customs, abort.signal), 600);
    return () => { abort.abort(); window.clearTimeout(timer); };
  }, [themeGame, customs]);

  const themeAuto = themeGame ? autoUrlOf(themeGame.id) : undefined;
  const themeKey = themeGame ? `${themeGame.id}|${JSON.stringify(customs[themeGame.id]?.soundtrack ?? null)}|${themeAuto ?? ""}` : "ambient";
  useEffect(() => {
    const source = themeGame && settings.musicEnabled ? themeSourceFor(themeGame, getCustomization(themeGame.id), themeAuto) : null;
    manager.select(source ?? ambient);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manager, themeKey, ambient, settings.musicEnabled]);

  // Warm up the neighbours of the highlighted tile.
  useEffect(() => {
    if (!themeGame) return;
    const i = games.findIndex((g) => g.id === themeGame.id);
    [games[i - 1], games[i + 1]].forEach((g) => g && void preloadSoundtrack(customs[g.id]?.soundtrack?.src || autoUrlOf(g.id)));
  }, [themeGame, games, customs, autoUrlOf]);

  // Look up themes in the background for every game without one, including games added later.
  useEffect(() => {
    if (!settings.autoSoundtracks) return;
    const timer = window.setTimeout(() => syncSoundtracks(games, (id) => !!customs[id]?.soundtrack?.src || customs[id]?.autoSoundtrack === false), 2000);
    return () => window.clearTimeout(timer);
  }, [games, customs, settings.autoSoundtracks]);

  const refreshedRef = useRef(new Set<string>());
  useEffect(() => {
    if (!music.error) return;
    // An automatic theme's stream address may have gone stale: fetch a fresh one once, quietly.
    if (themeGame && themeAuto && !getCustomization(themeGame.id).soundtrack?.src && !refreshedRef.current.has(themeGame.id)) {
      refreshedRef.current.add(themeGame.id);
      void refreshTheme(themeGame.id);
      return;
    }
    toast.error("Soundtrack unavailable", { description: music.error });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [music.error]);

  const holdMusic = useCallback((on: boolean) => manager.setSuppressed("hidden", on), [manager]);

  // ------------------------------------------------------- launch + return
  const launchedRef = useRef<{ id: string; at: number; seenRunning: boolean; blurred: boolean; accepted: boolean; handedOff: boolean; goneAt: number } | null>(null);

  const launchTimer = useRef<number | null>(null);
  useEffect(() => () => { if (launchTimer.current !== null) window.clearTimeout(launchTimer.current); }, []);
  const finishSession = useCallback(() => {
    if (launchTimer.current !== null) { window.clearTimeout(launchTimer.current); launchTimer.current = null; }
    launchedRef.current = null;
    setRunningId(null);
    setSuspended(false);
    manager.setSuppressed("launch", false);
  }, [manager]);

  const cancelled = useRef(false);
  const cancelLaunch = useCallback(() => {
    cancelled.current = true;
    setLaunching(null);
    finishSession();
  }, [finishSession]);

  const preflight = useRef(false);
  const launch = useCallback(async (g: Game) => {
    if (preflight.current) return;
    if (launchedRef.current && !launchedRef.current.seenRunning && !launchedRef.current.blurred) { toast("A game launch is already being tracked. Return to the interface first."); return; }
    preflight.current = true;
    // The launch screen answers the press at once; the safety checks below run underneath it.
    cancelled.current = false;
    playSfx("confirm");
    setLaunching(g);
    const stop = () => setLaunching(cur => (cur?.id === g.id ? null : cur));
    let latest = sessions.data;
    try {
      if (window.rubix?.console?.sessions) {
        const scan = await sessions.refetch({throwOnError:true});
        if (scan.isError || !scan.data?.ok) throw Error("Scan unavailable");
        latest = scan.data;
      }
    } catch { stop(); toast.error("Could not check running games", { description: "Use Alt+Tab to check for an existing game before trying again." }); return; }
    finally { preflight.current = false; }
    if (window.rubix?.console?.sessions && latest?.ok === false) { stop(); toast.error("Game process detection is unavailable", { description: "No second instance was started. Check running games with Alt+Tab." }); return; }
    finishSession();
    if (latest?.sessions?.some(s => s.id === g.id && s.running)) { stop(); toast("This game is already running. Use Resume or Alt+Tab."); return; }
    const warning = sessionWarnings(latest?.sessions ?? [], settings.sessionLimit, latest?.freeMem);
    if (warning.overLimit || warning.lowMemory) { stop(); toast.error("Close an active game before starting another", { description: warning.lowMemory ? "Less than 2 GB of memory is available." : "Your active-session limit has been reached." }); return; }
    if (cancelled.current) return; // Cancel was pressed while the checks ran
    void ensureDetectedSplash(g); // a splash found in the game folder fades in as soon as it is copied
    manager.setSuppressed("launch", true);
    const attempt = { id: g.id, at: Date.now(), seenRunning: false, blurred: false, accepted: false, handedOff: false, goneAt: 0 };
    launchedRef.current = attempt;
    launchTimer.current = window.setTimeout(() => {
      if (launchedRef.current !== attempt || attempt.handedOff) return;
      if (attempt.seenRunning || attempt.blurred) { setLaunching(null); return; }
      cancelLaunch(); toast.error("Game window could not be confirmed", { description: "Check the game launcher or sign-in prompt. No game has been terminated." });
    }, 180000);
    void launchLibraryGame(g, { args: getCustomization(g.id).launchArgs, processChecked: true }).then(res => {
      if (launchedRef.current !== attempt) return;
      if (res.ok) {
        attempt.accepted = true;
        updateLibraryGame(g.id, x => ({ lastPlayedAt: Date.now(), playCount: (x.playCount ?? 0) + 1 }));
        if (!window.rubix?.console?.sessions) { setLaunching(null); finishSession(); }
        else void sessions.refetch();
      } else {
        cancelLaunch();
        if (res.kind === "info") toast(res.message, { description: res.description });
        else toast.error(res.message, { description: res.description });
        playSfx("error");
      }
    }).catch((error: Error) => {
      if (launchedRef.current !== attempt) return;
      cancelLaunch(); toast.error("Could not start the game", { description: error.message }); playSfx("error");
    });
  }, [manager, sessions.data, sessions.refetch, settings.sessionLimit, finishSession, cancelLaunch]);

  // One authoritative session scan drives both the tiles and launch coordination.
  useEffect(() => {
    const attempt = launchedRef.current;
    if (!attempt || !attempt.accepted || !sessions.data?.ok) return;
    const current = sessions.data.sessions.find(s => s.id === attempt.id);
    if (current?.running) {
      attempt.seenRunning = true; attempt.goneAt = 0; setRunningId(attempt.id);
      if (launchReadiness(current) === "ready" && !attempt.handedOff) {
        attempt.handedOff = true;
        const handOff = () => {
          if (launchedRef.current !== attempt) return; // cancelled, or the game closed, while the splash was held
          setLaunching(null);
          const game = games.find(g => g.id === attempt.id);
          // Never steal focus from an external sign-in prompt or an already foregrounded game.
          if (!attempt.blurred && (current.exePath || game?.path) && /\.exe$/i.test(current.exePath || game!.path!)) {
            void window.rubix?.console?.resumeGame?.({ exePath: current.exePath || game?.path }).then(res => {
              if (launchedRef.current !== attempt) return;
              if (res.ok && settings.minimizeOnLaunch) void window.rubix?.console?.minimize();
              if (!res.ok) toast("Game is ready — use Alt+Tab", { description: res.error });
            }).catch(() => toast("Game is ready — use Alt+Tab"));
          }
        };
        // A custom splash stays up for its minimum display time, counted from the moment Play was pressed.
        const hold = splashHoldMs(attempt.at, splashOf(getCustomization(attempt.id))?.minSeconds, Date.now());
        if (hold > 0) window.setTimeout(handOff, hold); else handOff();
      }
    } else if (attempt.seenRunning) {
      // A wrapper or compatibility layer (such as Vodka) exits once it has handed over to the real game.
      // Keep a custom splash up until another window is in front, or for a short grace period at most.
      if (!attempt.handedOff && !attempt.blurred && splashOf(getCustomization(attempt.id))) {
        attempt.goneAt ||= Date.now();
        if (Date.now() - attempt.goneAt < 8000) return;
      }
      setLaunching(null); finishSession();
      void window.rubix?.console?.restore();
    }
  }, [sessions.data, games, settings.minimizeOnLaunch, finishSession]);

  // Without process detection, coming back to the launcher window ends the session.
  useEffect(() => {
    const onBlur = () => {
      const s = launchedRef.current;
      if (s) {
        s.blurred = true;
        // Native process readiness owns handoff; unrelated windows (including Start) do not.
        if (!window.rubix?.console?.sessions) { setLaunching(null); setSuspended(true); }
      }
    };
    const onFocus = () => {
      manager.setSuppressed("launch", false);
      setSuspended(false);
      const s = launchedRef.current;
      if (!s) return;
      const game = games.find((g) => g.id === s.id);
      if (game && canDetectRunning(game)) {
        // Process detection decides; just resume drawing while the user is looking.
        setSuspended(false);
        manager.setSuppressed("launch", false);
        return;
      }
      if (s.blurred || Date.now() - s.at > 20_000) finishSession();
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, [games, finishSession, manager]);

  const resume = useCallback(async (g: Game) => {
    const live = sessions.data?.sessions?.find(s => s.id === g.id);
    if (!live?.running) { toast("This session is no longer running. Select Play to start it again."); return; }
    setControlCentreState(false);
    await window.rubix?.console?.overlayMode?.(false);
    const executable = live.exePath || g.path;
    const method = resumeMethod({ path: executable }, live.supported);
    if (method === "launcher") {
      toast("Use Alt+Tab to return to this launcher-managed game", { description: "Its executable window cannot be verified; Rubix will not launch a duplicate." });
      return;
    }
    const res = method === "native" ? await window.rubix?.console?.resumeGame?.({ exePath: executable }) : null;
    if (!res?.ok) { toast.error("Could not return to the game", { description: res?.error || "Use Alt+Tab to return to the game." }); return; }
    manager.setSuppressed("launch", true);
    void window.rubix?.console?.minimize();
  }, [sessions.data, manager]);

  // --------------------------------------------------------------- navigation
  const setSection = useCallback((s: Section) => {
    playSfx("tab");
    setViews([]);
    setSectionState(s);
  }, []);
  const openView = useCallback((v: View) => setViews((vs) => [...vs, v]), []);
  const closeView = useCallback(() => setViews((vs) => vs.slice(0, -1)), []);
  const goHome = useCallback(() => {
    setViews([]);
    setSectionState("games");
    setControlCentreState(false);
  }, []);
  const setControlCentre = useCallback((open: boolean) => {
    playSfx(open ? "open" : "close");
    setControlCentreState(open);
  }, []);

  const exitToDesktop = useCallback(() => {
    setPreferredInterface("desktop");
    void window.rubix?.console?.setFullscreen(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    navigate("/");
  }, [navigate]);

  const toggleFavorite = useCallback((g: Game) => {
    updateLibraryGame(g.id, { favorite: !g.favorite });
    toast(g.favorite ? "Removed from favourites" : "Added to favourites");
  }, []);

  const status = useCallback((g: Game) => statusOf(g, steamInstalled, sessions.data?.sessions?.find(s => s.id === g.id && s.running)?.id || runningId), [steamInstalled, runningId, sessions.data]);

  const value = useMemo<Ctx>(
    () => ({
      userId: user?.id,
      profile,
      games,
      customs,
      playtimes,
      status,
      runningId,
      sessions,
      player,
      resume,
      launching,
      cancelLaunch,
      launch,
      toggleFavorite,
      section,
      setSection,
      views,
      openView,
      closeView,
      goHome,
      homeTile,
      setHomeTile,
      controlCentre,
      setControlCentre,
      music,
      themeGame,
      holdMusic,
      spotify,
      exitToDesktop,
      suspended,
    }),
    [artworkRevision, user?.id, profile, games, customs, playtimes, status, sessions, player, resume, runningId, launching, cancelLaunch, launch, toggleFavorite, section, setSection, views, openView, closeView, goHome, homeTile, controlCentre, setControlCentre, music, themeGame, holdMusic, spotify, exitToDesktop, suspended],
  );

  return <ConsoleContext.Provider value={value}>{children}</ConsoleContext.Provider>;
};

export { setCustomization };
