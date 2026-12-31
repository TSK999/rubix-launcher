import { useEffect, useState, useRef, useLayoutEffect } from "react";
import { Gamepad2, Search as SearchIcon, Settings as SettingsIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { ConsoleProvider, SECTIONS, useConsole, type Section } from "@/console/ConsoleContext";
import { FocusScope, Glyph, NavButton, useAction, useGlobalAction } from "@/console/Focus";
import { focusFirst, onAnyInput, startInput, usePad } from "@/console/input";
import { playSfx } from "@/console/sfx";
import { setPreferredInterface, useConsoleSettings } from "@/console/settings";
import { artworkFor, titleOf, useClock } from "@/console/data";
import { Art } from "@/console/ui";
import { Backdrop, EmptyLibrary, Home } from "@/console/screens/Home";
import { Library } from "@/console/screens/Library";
import { Details } from "@/console/screens/Details";
import { Customize } from "@/console/screens/Customize";
import { Media } from "@/console/screens/Media";
import { Search } from "@/console/screens/Search";
import { Settings } from "@/console/screens/Settings";
import { ControlCentre } from "@/console/screens/ControlCentre";
import { GameSplashImage } from "@/components/GameSplashImage";
import { splashOf, type ResolvedSplash } from "@/lib/game-splash";

const STARTUP_SEEN = "rubix:console-startup-seen";

/** The Rubix mark: a cube drawn from three faces. */
const RubixCube = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
    <polygon points="50,6 90,28 50,50 10,28" className="fill-primary" />
    <polygon points="10,28 50,50 50,94 10,72" className="fill-primary/60" />
    <polygon points="90,28 50,50 50,94 90,72" className="fill-primary/30" />
    <g className="stroke-background" strokeWidth="2" fill="none">
      <path d="M23.3 20.7 63.3 42.7M36.7 13.3 76.7 35.3M63.3 13.3 23.3 35.3M76.7 20.7 36.7 42.7" />
      <path d="M10 42.7 50 64.7 90 42.7M10 57.3 50 79.3 90 57.3M23.3 35.3v44M36.7 42.7v44M63.3 42.7v44M76.7 35.3v44" />
    </g>
  </svg>
);

const Startup = ({ onDone }: { onDone: () => void }) => {
  useEffect(() => {
    playSfx("startup");
    const t = window.setTimeout(onDone, 2200);
    const off = onAnyInput(onDone);
    return () => {
      window.clearTimeout(t);
      void off();
    };
  }, [onDone]);
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-background" role="status" aria-label="Rubix is starting">
      {/* Owns focus while it plays, so the button press that skips it doesn't also act on the home screen. */}
      <FocusScope>
        <NavButton navDefault onClick={onDone} aria-label="Skip intro" className="console-logo block text-center focus:shadow-none">
          <RubixCube className="mx-auto h-32 w-32" />
          <span className="mt-6 block text-3xl font-light tracking-[0.5em]">RUBIX</span>
        </NavButton>
      </FocusScope>
    </div>
  );
};

const LABEL: Record<Section, string> = { games: "Games", media: "Media", search: "Search", settings: "Settings" };

const TopBar = () => {
  const c = useConsole();
  const clock = useClock();
  const pad = usePad();
  const tab = (s: Section, body: React.ReactNode, extra = "") => (
    <NavButton
      key={s}
      aria-label={LABEL[s]}
      aria-current={c.section === s}
      onClick={() => c.setSection(s)}
      className={cn(
        "rounded-full px-5 py-2 text-xl focus:bg-foreground focus:text-background",
        c.section === s ? "font-semibold text-foreground" : "text-foreground/55",
        extra,
      )}
    >
      {body}
    </NavButton>
  );
  return (
    <header className="flex items-center justify-between px-[5vw] pb-5 pt-[4vh]" data-nav-row="" data-nav-group="">
      <div className="flex items-center gap-2">
        <Glyph action="l1" className="mr-2 text-sm opacity-60" />
        {tab("games", "Games")}
        {tab("media", "Media")}
        <Glyph action="r1" className="ml-2 text-sm opacity-60" />
      </div>
      <div className="flex items-center gap-2">
        {tab("search", <SearchIcon className="h-6 w-6" />, "px-3")}
        {tab("settings", <SettingsIcon className="h-6 w-6" />, "px-3")}
        <NavButton
          aria-label="Open Control Centre"
          onClick={() => c.setControlCentre(true)}
          className="ml-2 h-11 w-11 overflow-hidden rounded-full bg-foreground/15 text-lg font-semibold"
        >
          {c.profile?.avatar_url ? (
            <img src={c.profile.avatar_url} alt="" className="h-full w-full object-cover" />
          ) : (
            (c.profile?.username ?? "R").slice(0, 1).toUpperCase()
          )}
        </NavButton>
        {pad.connected && <Gamepad2 className="ml-3 h-5 w-5 text-foreground/60" aria-label="Controller connected" />}
        <time className="ml-3 text-xl tabular-nums">{clock}</time>
      </div>
    </header>
  );
};

const SectionSwitcher = () => {
  const c = useConsole();
  const go = (by: number) => {
    const next = SECTIONS[(SECTIONS.indexOf(c.section) + by + SECTIONS.length) % SECTIONS.length];
    playSfx("move");
    c.setSection(next);
  };
  useAction("l1", () => go(-1));
  useAction("r1", () => go(1));
  // Land on the new section's first item.
  useEffect(() => {
    focusFirst();
  }, [c.section]);
  return null;
};

const LaunchTransition = () => {
  const c = useConsole();
  const game = c.launching;
  const [origin, setOrigin] = useState("inset(10% 75% 65% 5% round 1rem)");
  useLayoutEffect(() => {
    if (!game) return;
    const tile = document.querySelector(`[data-game-tile="${CSS.escape(game.id)}"]`);
    if (!tile) return;
    const box = tile.getBoundingClientRect();
    setOrigin(`inset(${box.top}px ${Math.max(0, innerWidth-box.right)}px ${Math.max(0, innerHeight-box.bottom)}px ${box.left}px round 1rem)`);
  }, [game]);
  useEffect(() => {
    if (!game) return;
    document.body.dataset.consoleLaunching = "1";
    return () => { delete document.body.dataset.consoleLaunching; };
  }, [game]);
  // A custom splash replaces the key art. If its image can't be shown, the normal launch screen is used instead.
  const [brokenSplash, setBrokenSplash] = useState<string | null>(null);
  const configured = game ? splashOf(c.customs[game.id]) : null;
  const splash = configured && configured.src !== brokenSplash ? configured : null;
  const lastSplash = useRef<ResolvedSplash | null>(null);
  if (game) lastSplash.current = splash;
  // Fades out instead of cutting to the launcher. The fading layer takes no input and removes itself.
  const [leaving, setLeaving] = useState<ResolvedSplash | null>(null);
  useEffect(() => {
    if (game) { setLeaving(null); return; }
    const last = lastSplash.current;
    lastSplash.current = null;
    if (!last) return;
    setLeaving(last);
    const t = window.setTimeout(() => setLeaving(null), 450);
    return () => window.clearTimeout(t);
  }, [game]);
  const splashActive = !!game && !!splash;
  useEffect(() => {
    if (!splashActive) return;
    void window.rubix?.console?.splashMode?.(true);
    return () => { void window.rubix?.console?.splashMode?.(false); };
  }, [splashActive]);
  if (!game) return leaving ? (
    <div className="game-splash-leave pointer-events-none fixed inset-0 z-[80]" aria-hidden="true">
      <GameSplashImage splash={{ ...leaving, indicator: false }} />
    </div>
  ) : null;
  const custom = c.customs[game.id] ?? {};
  const art = artworkFor(game, custom);
  if (splash) return (
    <FocusScope onBack={c.cancelLaunch} className="console-fade-in-fast fixed inset-0 z-[80] overflow-hidden bg-background" role="status" aria-label="Launching game">
      {/* The selected tile opens into the splash, the same way it opens into key art. */}
      <div className="console-launch-reveal absolute inset-0" style={{ "--launch-origin": origin } as React.CSSProperties}>
        <GameSplashImage splash={splash} onError={() => setBrokenSplash(splash.src)} />
      </div>
      <NavButton navDefault aria-label="Return to Console" onClick={c.cancelLaunch} className="absolute bottom-[5vh] right-[5vw] flex items-center gap-2 rounded-full bg-background/45 px-4 py-2 text-base text-foreground/70 backdrop-blur-md focus:text-foreground focus:shadow-none">
        <Glyph action="back" />
        Cancel
      </NavButton>
    </FocusScope>
  );
  return (
    <FocusScope onBack={c.cancelLaunch} className="console-fade-in-fast fixed inset-0 z-[80] overflow-hidden bg-background" role="status" aria-label="Launching game">
      {/* The selected tile opens into the game's own key art, which keeps slowly pushing in until the game takes over. */}
      <div className="console-launch-reveal absolute inset-0" style={{ "--launch-origin": origin } as React.CSSProperties}>
        <Art slot="background" sources={art.background} alt="" eager className="console-launch-push h-full w-full object-cover" />
      </div>
      <div className="absolute inset-0 bg-gradient-to-r from-background/80 via-background/20 to-transparent" aria-hidden="true" />
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-background/90 to-transparent" aria-hidden="true" />
      <div className="console-launch-title absolute bottom-[11vh] left-[6vw] max-w-[44vw]">
        <Art slot="logo" sources={art.logo} alt={titleOf(game, custom)} eager className="max-h-[22vh] max-w-full object-contain object-left drop-shadow-[0_0.5rem_2rem_hsl(var(--background)/0.85)]">
          <h1 className="text-7xl font-light leading-tight">{titleOf(game, custom)}</h1>
        </Art>
        <div className="console-launch-beat mt-8 h-0.5 w-16 rounded-full bg-foreground/80" aria-hidden="true" />
      </div>
      <NavButton navDefault aria-label="Return to Console" onClick={c.cancelLaunch} className="absolute bottom-[5vh] right-[5vw] flex items-center gap-2 rounded-full px-3 py-2 text-base text-foreground/60 focus:text-foreground/90 focus:shadow-none">
        <Glyph action="back" />
        Cancel
      </NavButton>
    </FocusScope>
  );
};

const Shell = () => {
  const c = useConsole();
  const settings = useConsoleSettings();
  const pad = usePad();
  const controlOpen = useRef(false); controlOpen.current = c.controlCentre;
  const lastNativeHome = useRef(0);
  const consoleState = useRef(c); consoleState.current = c;
  const [startup, setStartup] = useState(() => {
    try {
      return settings.startupSequence && sessionStorage.getItem(STARTUP_SEEN) !== "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.title = "RUBIX Console";
    setPreferredInterface("console");
    document.body.dataset.consoleMode = "1";
    const stop = startInput();
    if (settings.fullscreenOnStartup) void window.rubix?.console?.setFullscreen(true);
    return () => {
      stop();
      delete document.body.dataset.consoleMode;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Scale the whole interface with the screen: 16px at 1080p, 32px at 4K, 10.7px at 720p.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = `calc(clamp(10px, 1.4815vh, 40px) * ${settings.uiScale})`;
    return () => {
      root.style.fontSize = previous;
    };
  }, [settings.uiScale]);

  // System-wide shortcut that brings Console Mode back from inside a game.
  useEffect(() => {
    const native = window.rubix?.console;
    if (!native) return;
    void native.setOverlayShortcut(settings.overlayShortcut || null);
    const off = native.onOverlayShortcut(() => {
      lastNativeHome.current = Date.now();
      const current = consoleState.current;
      if (controlOpen.current) { const game = current.games.filter(g => current.sessions.data?.sessions.some(s => s.id === g.id && s.running)).sort((a,b) => Number(b.id === current.runningId) - Number(a.id === current.runningId))[0]; if (game) void current.resume(game); else current.setControlCentre(false); }
      else current.setControlCentre(true);
    });
    return () => {
      off();
      void native.setOverlayShortcut(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.overlayShortcut]);

  // Xbox Guide / DualSense PS button, also while a game is in front (Windows desktop only).
  useEffect(() => {
    const native = window.rubix?.console;
    if (!native?.homeWatch) return;
    void native.homeWatch(true);
    return () => { void native.homeWatch!(false); };
  }, []);

  useGlobalAction("home", () => {
    if (Date.now() - lastNativeHome.current < 500) return; // Native and browser may observe the same PS press.
    if (c.controlCentre) { const game = c.games.filter(g => c.sessions.data?.sessions.some(s => s.id === g.id && s.running)).sort((a,b) => Number(b.id === c.runningId) - Number(a.id === c.runningId))[0]; if (game) void c.resume(game); else c.setControlCentre(false); }
    else c.setControlCentre(true);
  });

  const nativeOverlay = c.controlCentre && !!c.sessions.data?.sessions?.some(s => s.running);
  useEffect(() => {
    if (!nativeOverlay) return;
    void window.rubix?.console?.overlayMode?.(true);
    return () => { void window.rubix?.console?.overlayMode?.(false); };
  }, [nativeOverlay]);
  // A still of the game, captured by the desktop app just before Console covers it. Held in memory only.
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => window.rubix?.console?.onOverlayFrame?.((data) => setFrame(typeof data === "string" && data.startsWith("data:image/") ? data : null)), []);
  useEffect(() => {
    if (!nativeOverlay) setFrame(null);
  }, [nativeOverlay]);
  const top = c.views[c.views.length - 1];
  const hideCursor = settings.hideCursor && pad.lastInput === "pad";

  return (
    <div
      className={cn(
        "console-root fixed inset-0 select-none overflow-hidden bg-background text-foreground",
        settings.reduceAnimations && "console-reduce",
        c.suspended && "console-paused",
        hideCursor && "console-no-cursor",
      )}
    >
      {!c.suspended && <Backdrop />}
      <FocusScope className={cn("relative flex h-full flex-col transition-opacity duration-200", (top || c.controlCentre) && "invisible", c.launching && "pointer-events-none opacity-0 scale-[0.98]")}>
        <SectionSwitcher />
        <TopBar />
        <main key={c.section} className="console-fade-in-fast relative min-h-0 flex-1">
          {c.section === "games" && (c.games.length === 0 && c.homeTile !== "welcome" ? <EmptyLibrary /> : <Home />)}
          {c.section === "media" && <Media />}
          {c.section === "search" && <Search />}
          {c.section === "settings" && <Settings />}
        </main>
      </FocusScope>
      {!c.controlCentre && c.views.map((v, i) => {
        // Only the top view is drawn; the ones beneath keep their place in the stack.
        const hidden = i !== c.views.length - 1;
        return (
          <div key={`${v.type}-${"id" in v ? v.id : ""}-${i}`} className={cn(hidden && "hidden")}>
            {v.type === "library" && <Library />}
            {v.type === "details" && <Details id={v.id} />}
            {v.type === "customize" && <Customize id={v.id} />}
          </div>
        );
      })}
      {c.controlCentre && <ControlCentre frame={nativeOverlay ? frame : null} />}
      <LaunchTransition />
      {startup && (
        <Startup
          onDone={() => {
            try {
              sessionStorage.setItem(STARTUP_SEEN, "1");
            } catch {
              /* ignore */
            }
            setStartup(false);
          }}
        />
      )}
    </div>
  );
};

const ConsolePage = () => (
  <ConsoleProvider>
    <Shell />
  </ConsoleProvider>
);

export default ConsolePage;
