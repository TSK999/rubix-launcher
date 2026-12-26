import { signOutHere } from "@/lib/account-actions";
import { useEffect, useMemo, useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { getGameSource } from "@/lib/game-types";
import { useConsole, setCustomization } from "../ConsoleContext";
import { NavButton } from "../Focus";
import { usePad } from "../input";
import { ALL_SHORTCUTS, resetSettings, updateSettings, useConsoleSettings } from "../settings";
import { SOURCE_LABEL, formatBytes } from "../data";
import { ostApi, rescanSoundtracks, useOstEntries, useOstProgress } from "../autoOst";
import { ActionRow, InfoRow, StepperRow, ToggleRow, Unavailable } from "../ui";
import { AUDIO_ACCEPT, canPlayAudio, storeFile } from "../customization";
import { STORAGE_KEY } from "@/lib/game-types";
import { downloadLibrary, exportLibrary, importLibrary, parseLibraryArchive, type LibraryArchive } from "@/lib/library-transfer";
import { playSfx } from "../sfx";
import { useSystemInfo } from "./WelcomeHub";

const CATEGORIES = [
  "Display",
  "Appearance",
  "Sound",
  "Controller",
  "Control Centre",
  "Accessibility",
  "Accounts",
  "Storage",
  "Startup",
  "Game library",
  "Network",
  "Desktop Mode",
] as const;
type Category = (typeof CATEGORIES)[number];

const OVERLAY_SHORTCUTS = ["Control+Shift+H", "Control+Alt+Home", "Alt+F1", ""];
const pct = (v: number) => `${Math.round(v * 100)}%`;
const step = (v: number, d: number, min = 0, max = 1, by = 0.1) => Math.min(max, Math.max(min, +(v + d * by).toFixed(2)));

export const useFullscreen = () => {
  const native = window.rubix?.console;
  const [on, setOn] = useState(!!document.fullscreenElement);
  useEffect(() => {
    if (native) return void native.windowState().then((s) => setOn(!!s.fullscreen));
    const sync = () => setOn(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [native]);
  const set = async (value: boolean) => {
    if (native) {
      const res = await native.setFullscreen(value);
      if (res.ok) setOn(value);
      return;
    }
    try {
      if (value) await document.documentElement.requestFullscreen();
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      toast.error("The browser refused fullscreen");
    }
  };
  return [on, set] as const;
};

export const useSystemVolume = () => {
  const native = window.rubix?.console;
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["console", "system-volume"],
    enabled: !!native,
    queryFn: async () => {
      const res = await native!.getVolume();
      return res.ok ? (res.volume ?? null) : null;
    },
  });
  const set = async (v: number) => {
    const res = await native!.setVolume(v);
    if (res.ok) qc.setQueryData(["console", "system-volume"], res.volume);
    else toast.error("Couldn't change the system volume", { description: res.error });
  };
  return { available: !!native, volume: data ?? null, set };
};

/** Global switch and rescan for automatically found game themes. */
const AmbienceRows = () => {
  const s = useConsoleSettings();
  const file = useRef<HTMLInputElement>(null);
  const themes = ["dusk", "aurora", "orbit", "random", "custom"] as const;
  return <>
    <ToggleRow label="Console ambience" value={s.ambienceEnabled} onChange={v => updateSettings({ ambienceEnabled: v })} />
    <ActionRow label="Ambient theme" value={s.ambienceTheme} onClick={() => updateSettings({ ambienceTheme: themes[(themes.indexOf(s.ambienceTheme) + 1) % themes.length] })} />
    <StepperRow label="Ambience volume" display={pct(s.ambienceVolume)} disabled={!s.ambienceEnabled} onStep={d => updateSettings({ ambienceVolume: step(s.ambienceVolume, d) })} />
    <input ref={file} type="file" accept={AUDIO_ACCEPT} className="hidden" aria-label="Custom ambient music file" onChange={async e => {
      const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
      if (f.size > 50 * 1024 * 1024 || !canPlayAudio(f)) { toast.error('Choose a supported audio file under 50 MB.'); return; }
      try { const src = await storeFile('console', 'ambience', f); updateSettings({ ambienceFile: src, ambienceTheme: 'custom', ambienceEnabled: true }); } catch { toast.error('Could not save the ambient file locally.'); }
    }} />
    <ActionRow label="Choose custom ambience" value={s.ambienceFile ? 'Local file saved' : 'Select audio file'} onClick={() => file.current?.click()} />
    <InfoRow label="Ambient audio" value="Original synthesized pads · no downloads" />
  </>;
};

const AutoSoundtrackRows = () => {
  const c = useConsole();
  const s = useConsoleSettings();
  const ost = useOstEntries();
  const scan = useOstProgress();
  const available = !!ostApi();
  const matched = c.games.filter((g) => ost[g.id]?.status === "matched").length;
  const skip = (id: string) => !!c.customs[id]?.soundtrack?.src || c.customs[id]?.autoSoundtrack === false;
  return (
    <>
      <ToggleRow
        label="Automatic soundtracks"
        hint="Finds each game's theme on KHInsider; soundtracks you set yourself are never replaced"
        value={s.autoSoundtracks}
        disabled={!s.musicEnabled}
        onChange={(v) => updateSettings({ autoSoundtracks: v })}
      />
      <ActionRow
        label="Rescan library"
        hint="Forgets the automatic matches and looks every game up again"
        value={scan.running ? `Scanning ${Math.min(scan.done + 1, scan.total)} of ${scan.total}` : `${matched} of ${c.games.length} games matched`}
        disabled={!available || !s.autoSoundtracks || !s.musicEnabled || scan.running}
        onClick={() => {
          rescanSoundtracks(c.games, skip);
          toast("Looking up soundtracks in the background");
        }}
      />
      {!available && <Unavailable>Automatic soundtracks are looked up by the Rubix desktop app (1.9.0 or newer) and are not available in the browser.</Unavailable>}
    </>
  );
};

export const SystemVolumeRow = () => {
  const vol = useSystemVolume();
  if (!vol.available) return <Unavailable>System volume needs the Rubix desktop app on Windows.</Unavailable>;
  if (vol.volume === null) return <Unavailable>System volume couldn't be read on this PC.</Unavailable>;
  return <StepperRow label="System volume" display={pct(vol.volume)} onStep={(d) => void vol.set(step(vol.volume!, d, 0, 1, 0.05))} />;
};

export const Settings = () => {
  const c = useConsole();
  const s = useConsoleSettings();
  const pad = usePad();
  const native = window.rubix?.console;
  const [backup, setBackup] = useState<LibraryArchive | null>(null);
  const [importReview, setImportReview] = useState<{ archive: LibraryArchive; raw: string | null } | null>(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<Category>("Display");
  const [fullscreen, setFullscreen] = useFullscreen();
  const [capturing, setCapturing] = useState(false);
  const { data: system } = useSystemInfo();
  const qc = useQueryClient();
  const { data: storage } = useQuery({
    queryKey: ["console", "storage"],
    enabled: !!native,
    queryFn: () => native!.storage(),
  });
  const { data: startup } = useQuery({
    queryKey: ["console", "startup"],
    enabled: !!native,
    queryFn: () => native!.getStartup(),
  });
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  // "Press a key" capture for the Control Centre shortcut.
  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (["Enter", " ", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Backspace"].includes(e.key)) {
        toast("That key is already used for navigation");
      } else updateSettings({ controlCentreKey: e.key });
      setCapturing(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturing]);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    c.games.forEach((g) => m.set(SOURCE_LABEL[getGameSource(g)], (m.get(SOURCE_LABEL[getGameSource(g)]) ?? 0) + 1));
    return Array.from(m.entries());
  }, [c.games]);
  const hiddenGames = c.games.filter((g) => c.customs[g.id]?.hidden);

  const reduceRow = (
    <ToggleRow label="Reduce animations" hint="Turns off motion and cross-fades" value={s.reduceAnimations} onChange={(v) => updateSettings({ reduceAnimations: v })} />
  );
  const scaleRow = (
    <StepperRow label="Interface size" display={pct(s.uiScale)} onStep={(d) => updateSettings({ uiScale: step(s.uiScale, d, 0.8, 1.3, 0.05) })} />
  );

  const panels: Record<Category, React.ReactNode> = {
    Display: (
      <>
        <ToggleRow label="Fullscreen" value={fullscreen} onChange={(v) => void setFullscreen(v)} />
        {scaleRow}
        <InfoRow label="Current resolution" value={`${Math.round(window.innerWidth * devicePixelRatio)} × ${Math.round(window.innerHeight * devicePixelRatio)}`} />
        <Unavailable>The screen resolution itself is set in Windows display settings; Console Mode scales to fit it.</Unavailable>
      </>
    ),
    Appearance: (
      <>
        <ToggleRow label="Dynamic backgrounds" hint="Show each game's artwork behind the home screen" value={s.dynamicBackgrounds} onChange={(v) => updateSettings({ dynamicBackgrounds: v })} />
        {reduceRow}
        <ToggleRow label="Startup animation" value={s.startupSequence} onChange={(v) => updateSettings({ startupSequence: v })} />
        <ActionRow
          label="Button prompts"
          value={{ auto: "Match controller", playstation: "PlayStation", xbox: "Xbox" }[s.glyphs]}
          onClick={() => updateSettings({ glyphs: s.glyphs === "auto" ? "playstation" : s.glyphs === "playstation" ? "xbox" : "auto" })}
        />
      </>
    ),
    Sound: (
      <>
        <ToggleRow label="Game theme music" hint="Plays the highlighted game's soundtrack" value={s.musicEnabled} onChange={(v) => updateSettings({ musicEnabled: v })} />
        <StepperRow label="Music volume" display={pct(s.musicVolume)} disabled={!s.musicEnabled} onStep={(d) => updateSettings({ musicVolume: step(s.musicVolume, d) })} />
        <AutoSoundtrackRows />
        <AmbienceRows />
        <ToggleRow label="Navigation sounds" value={s.sfxEnabled} onChange={(v) => updateSettings({ sfxEnabled: v })} />
        <StepperRow label="Navigation sound volume" display={pct(s.sfxVolume)} disabled={!s.sfxEnabled} onStep={(d) => updateSettings({ sfxVolume: step(s.sfxVolume, d) })} />
        <ActionRow label="Preview interface sounds" onClick={() => { playSfx("notification"); }} />
        <SystemVolumeRow />
      </>
    ),
    Controller: (
      <>
        <InfoRow label="Controller" value={pad.connected ? pad.name || "Connected" : "Not connected — press a button"} />
        {pad.connected && <InfoRow label="Layout" value={pad.kind === "playstation" ? "PlayStation" : "Xbox / generic"} />}
        <ToggleRow label="Hide mouse cursor while using a controller" value={s.hideCursor} onChange={(v) => updateSettings({ hideCursor: v })} />
        <ActionRow
          label="Control Centre key"
          hint="The PS and Xbox buttons are reserved by Windows, so a keyboard key opens the Control Centre too"
          value={capturing ? "Press a key…" : s.controlCentreKey}
          onClick={() => setCapturing(true)}
        />
        {native ? (
          <ActionRow
            label="Return to Rubix while in a game"
            hint="A system-wide shortcut that brings Console Mode back with the Control Centre open"
            value={s.overlayShortcut || "Off"}
            onClick={() => updateSettings({ overlayShortcut: OVERLAY_SHORTCUTS[(OVERLAY_SHORTCUTS.indexOf(s.overlayShortcut) + 1) % OVERLAY_SHORTCUTS.length] })}
          />
        ) : (
          <Unavailable>A shortcut that returns to Rubix from inside a game needs the desktop app.</Unavailable>
        )}
      </>
    ),
    "Control Centre": (
      <>
        {ALL_SHORTCUTS.map((sc) => (
          <ToggleRow
            key={sc.id}
            label={sc.label}
            value={!s.hiddenShortcuts.includes(sc.id)}
            onChange={(v) => updateSettings({ hiddenShortcuts: v ? s.hiddenShortcuts.filter((x) => x !== sc.id) : [...s.hiddenShortcuts, sc.id] })}
          />
        ))}
      </>
    ),
    Accessibility: (
      <>
        {reduceRow}
        {scaleRow}
        <ToggleRow label="Navigation sounds" hint="Audible feedback when focus moves" value={s.sfxEnabled} onChange={(v) => updateSettings({ sfxEnabled: v })} />
      </>
    ),
    Accounts: (
      <>
        <InfoRow label="Rubix Player connection" value={`${c.player.status} · ${c.player.transport}`} />
        {c.player.error && <Unavailable>{c.player.error}</Unavailable>}
        <InfoRow label="Rubix account" value={c.profile ? `@${c.profile.username}` : "Signed in"} />
        <InfoRow label="Steam" value={c.profile?.steam_id ? "Linked" : "Not linked"} />
        <InfoRow label="Spotify" value={c.spotify.connected ? "Connected" : "Not connected"} />
        <ActionRow label="Sign out" danger onClick={() => void signOutHere()} />
      </>
    ),
    Storage: (
      <>
        {storage?.ok ? (
          storage.drives.map((d) => <InfoRow key={d.name} label={`Drive ${d.name}`} value={`${formatBytes(d.free)} free of ${formatBytes(d.total)}`} />)
        ) : (
          <Unavailable>Drive space needs the Rubix desktop app.</Unavailable>
        )}
        <InfoRow label="Games in library" value={c.games.length} />
        <StepperRow label="Active-session limit" hint="Blocks new launches at this limit; never closes or suspends a game" display={String(s.sessionLimit)} onStep={d => updateSettings({ sessionLimit: Math.max(1, Math.min(8, s.sessionLimit + d)) })} />
      </>
    ),
    Startup: (
      <>
        <ToggleRow label="Start directly in Console Mode" value={s.startInConsole} onChange={(v) => updateSettings({ startInConsole: v })} />
        <ToggleRow label="Fullscreen when Console Mode opens" value={s.fullscreenOnStartup} onChange={(v) => updateSettings({ fullscreenOnStartup: v })} />
        <ToggleRow label="Minimise Rubix when a game starts" value={s.minimizeOnLaunch} disabled={!native} onChange={(v) => updateSettings({ minimizeOnLaunch: v })} />
        {native && startup?.ok ? (
          <ToggleRow
            label="Open Rubix when Windows starts"
            value={!!startup.openAtLogin}
            onChange={(v) => void native.setStartup(v).then(() => qc.invalidateQueries({ queryKey: ["console", "startup"] }))}
          />
        ) : (
          <Unavailable>Opening Rubix with Windows needs the desktop app.</Unavailable>
        )}
      </>
    ),
    "Game library": (
      <>
        {counts.length ? counts.map(([label, n]) => <InfoRow key={label} label={label} value={n} />) : <InfoRow label="Games" value="None yet" />}
        <ActionRow label="Prepare complete library export" disabled={transferBusy} onClick={() => {
          setTransferBusy(true); setBackup(null);
          void exportLibrary([...c.playtimes.values()]).then(setBackup).catch(e => toast.error(e.message)).finally(() => setTransferBusy(false));
        }} />
        {backup && <ActionRow label="Download library backup" hint={`${backup.games.length} games, artwork and soundtrack uploads included. Account playtime is included as a reference snapshot; it remains attached to your account.`} onClick={() => downloadLibrary(backup)} />}
        <input ref={importInput} type="file" accept=".json,application/json" aria-label="Library archive file" className="hidden" onChange={e => {
          const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
          if (file.size > 256 * 1024 * 1024) { toast.error("Archive exceeds 256 MB"); return; }
          void file.text().then(text => setImportReview({ archive: parseLibraryArchive(text), raw: localStorage.getItem(STORAGE_KEY) })).catch(e => toast.error(e.message));
        }} />
        <ActionRow label="Review library import" disabled={transferBusy} onClick={() => importInput.current?.click()} />
        {importReview && <>
          <InfoRow label="Import review" value={`${importReview.archive.games.filter(g => !c.games.some(x => x.id === g.id)).length} new games · existing games/overrides stay unchanged`} />
          <ActionRow label="Confirm additive import" disabled={transferBusy} onClick={() => {
            setTransferBusy(true);
            void importLibrary(importReview.archive, importReview.raw).then(n => { setImportReview(null); toast.success(`${n} games imported. Existing records and overrides were preserved.`); }).catch(e => toast.error(e.message)).finally(() => setTransferBusy(false));
          }} />
          <ActionRow label="Cancel library import" disabled={transferBusy} onClick={() => setImportReview(null)} />
        </>}
        <ActionRow label="Open Game Library" onClick={() => c.openView({ type: "library" })} />
        <ActionRow
          label="Show hidden games on home again"
          value={hiddenGames.length}
          disabled={!hiddenGames.length}
          onClick={() => hiddenGames.forEach((g) => setCustomization(g.id, { hidden: false }))}
        />
        <Unavailable>Importing from Steam, Epic, EA, Xbox and Riot is done in Desktop Mode; imported games appear here automatically.</Unavailable>
      </>
    ),
    Network: (
      <>
        <InfoRow label="Internet" value={online ? "Connected" : "Offline"} />
        {system?.ok ? (
          <>
            <InfoRow label="Device name" value={system.hostname} />
            <InfoRow label="System" value={system.platform} />
            <InfoRow label="Rubix version" value={system.appVersion} />
          </>
        ) : (
          <Unavailable>Device details need the Rubix desktop app.</Unavailable>
        )}
      </>
    ),
    "Desktop Mode": (
      <>
        <ActionRow label="Switch to Desktop Mode" hint="The regular launcher with every management tool" onClick={c.exitToDesktop} />
        <ActionRow
          label="Restore default console settings"
          danger
          onClick={() => {
            resetSettings();
            toast("Console settings restored");
          }}
        />
      </>
    ),
  };

  return (
    <div className="grid h-full grid-cols-[20rem_minmax(0,1fr)] gap-8 px-[5vw] pb-[4vh] pt-2">
      <nav data-nav-group="" className="space-y-1 overflow-y-auto rounded-2xl bg-background/55 p-3 ring-1 ring-foreground/10 backdrop-blur-xl">
        {CATEGORIES.map((cat, i) => (
          <NavButton
            key={cat}
            navDefault={i === 0}
            aria-current={category === cat}
            onFocus={() => setCategory(cat)}
            onClick={() => setCategory(cat)}
            className={cn(
              "block w-full rounded-xl px-5 py-3 text-left text-xl focus:bg-foreground focus:text-background focus:shadow-none",
              category === cat ? "bg-foreground/15 font-medium" : "text-foreground/70",
            )}
          >
            {cat}
          </NavButton>
        ))}
      </nav>
      <div className="overflow-y-auto rounded-2xl bg-background/55 px-8 pb-10 pt-7 ring-1 ring-foreground/10 backdrop-blur-xl">
        <div key={category} className="console-fade-in-fast max-w-3xl space-y-2">
          <h1 className="mb-5 text-4xl font-light">{category}</h1>
          {panels[category]}
        </div>
      </div>
    </div>
  );
};
