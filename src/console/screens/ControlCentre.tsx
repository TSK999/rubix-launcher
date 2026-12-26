import { signOutHere } from "@/lib/account-actions";
import { sessionWarnings } from "../sessions";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PlayerControls } from "./PlayerControls";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bell, Download, Gamepad2, Home, Layers, Music2, Pause, Play, Power, SkipBack, SkipForward, SlidersHorizontal, UserRound, Users, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { uploadScreenshot } from "@/lib/game-user-data";
import { acceptFriendRequest } from "@/lib/rubix-profile";
import { useUploads } from "@/lib/upload-manager";
import { useConsole } from "../ConsoleContext";
import { FocusScope, Hints, NavButton } from "../Focus";
import { usePad } from "../input";
import { formatVram, inputIsolation, pauseState, stepVolume, useGameNative } from "../native";
import { ALL_SHORTCUTS, updateSettings, useConsoleSettings, type ShortcutId } from "../settings";
import { artworkFor, formatBytes, timeAgo, titleOf, useClock, usePlayerHistory, useUpdater } from "../data";
import { ActionRow, Art, InfoRow, StepperRow, ToggleRow, Unavailable } from "../ui";
import { openSpotifyApp, useSpotifyControls } from "./Media";
import { SystemVolumeRow, useFullscreen } from "./Settings";
import { useOnlineFriends } from "./WelcomeHub";

const ICONS: Record<ShortcutId, typeof Home> = {
  home: Home,
  switcher: Layers,
  notifications: Bell,
  friends: Users,
  downloads: Download,
  music: Music2,
  audio: Volume2,
  controller: Gamepad2,
  profile: UserRound,
  quick: SlidersHorizontal,
  power: Power,
};

const pct = (v: number) => `${Math.round(v * 100)}%`;
const step = (v: number, d: number) => Math.min(1, Math.max(0, +(v + d * 0.1).toFixed(2)));

export const ControlCentre = ({ frame }: { frame?: string | null }) => {
  const c = useConsole();
  const clock = useClock();
  const s = useConsoleSettings();
  const pad = usePad();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const shortcuts = ALL_SHORTCUTS.filter((x) => !s.hiddenShortcuts.includes(x.id));
  const [active, setActive] = useState<ShortcutId>(shortcuts[0]?.id ?? "home");
  const [confirmPower, setConfirmPower] = useState<"sleep" | "restart" | "shutdown" | null>(null);
  const [fullscreen, setFullscreen] = useFullscreen();
  const { online, requests } = useOnlineFriends();
  const uploads = useUploads();
  const updater = useUpdater();
  const { data: history } = usePlayerHistory(c.userId);
  const control = useSpotifyControls();
  const native = window.rubix?.console;
  const battery = useQuery({ queryKey: ['console', 'battery'], enabled: !!native?.controllerBattery, queryFn: () => native!.controllerBattery!(), refetchInterval: 30000 });
  const [confirmClose, setConfirmClose] = useState(false);
  const running = c.games.filter(g => c.sessions.data?.sessions?.some(s => s.id === g.id && s.running));
  const [closeId, setCloseId] = useState<string | null>(null);
  const warnings = sessionWarnings(c.sessions.data?.sessions ?? [], s.sessionLimit, c.sessions.data?.freeMem);
  const game = running.find(g => g.id === c.runningId) || running[0];
  const observed = c.sessions.data?.sessions.find(s => s.id === game?.id && s.running)?.exePath;
  const gameNative = useGameNative(game && observed ? {...game,path:observed} : game, true);
  const pause = pauseState(gameNative.status);
  const close = () => {
    c.setControlCentre(false);
    void native?.overlayMode?.(false);
  };
  const returnToGame = () => game ? void c.resume(game) : close();
  const track = c.spotify.track;

  const recent = [...c.games].filter((g) => g.lastPlayedAt).sort((a, b) => b.lastPlayedAt! - a.lastPlayedAt!).slice(0, 5);
  const activeUploads = uploads.filter((u) => ["queued", "preparing", "uploading", "processing"].includes(u.status));
  const notifications = requests.length + (updater?.status === "downloaded" ? 1 : 0);

  const power = async (action: "sleep" | "restart" | "shutdown") => {
    setConfirmPower(null);
    const res = await native!.power(action);
    if (!res.ok) toast.error("Windows refused that power action", { description: res.error });
  };
  const round = "grid h-12 w-12 place-items-center rounded-full bg-foreground/15 focus:bg-foreground focus:text-background";

  const panels: Record<ShortcutId, React.ReactNode> = {
    home: <>
      {game && <ActionRow label={`Resume ${titleOf(game, c.customs[game.id] ?? {})}`} onClick={() => void c.resume(game)} />}
      <ActionRow label="Go to the home screen" onClick={() => { close(); c.goHome(); }} />
      {game && <Unavailable>Works best with borderless or windowed games; exclusive fullscreen can hide this screen. The game keeps running while you are here.</Unavailable>}
      {game && <>
        <InfoRow label="Game memory" value={`${Math.round((c.sessions.data?.sessions.find(s => s.id === game.id)?.memory || 0) / 1048576)} MB`} />
        {window.rubix?.screenshots && <ActionRow label="Take screenshot" onClick={() => {
          void (async () => {
            if (!c.userId) throw Error('Sign in to save screenshots');
            const shot = await window.rubix!.screenshots.capture();
            if (!shot?.ok || !shot.dataUrl) throw Error('Could not capture screenshot');
            const blob = await (await fetch(shot.dataUrl)).blob();
            await uploadScreenshot(c.userId, game.id, blob, { width: shot.width, height: shot.height, name: `screenshot-${Date.now()}.png` });
            await qc.invalidateQueries({ queryKey: ['console', 'screenshots', c.userId] });
            toast.success(`Screenshot saved to ${game.title}`);
          })().catch((e: Error) => toast.error(e.message));
        }} />}
        {gameNative.available && <>
          {pause.action === "pause" && <ActionRow label="Pause game" hint="Freezes the game until you return. Online sessions may disconnect." onClick={() => void gameNative.pause().then(res => { if (!res.ok) toast.error(res.error || "Couldn't pause the game"); })} />}
          {pause.action === "resume" && <ActionRow label="Unpause game" onClick={() => void gameNative.unpause()} />}
          <InfoRow label="Game pause" value={pause.text} />
          <InfoRow label="Controller input" value={inputIsolation(gameNative.status)} />
          {gameNative.status?.volume !== undefined && <StepperRow label="Game volume" display={pct(gameNative.status.volume)} onStep={(d) => void gameNative.setVolume(stepVolume(gameNative.status!.volume!, d)).then(res => { if (!res.ok) toast.error(res.error || "Couldn't change the game volume"); })} />}
          {gameNative.status?.gpu !== undefined && <InfoRow label="Graphics card load" value={`${Math.round(gameNative.status.gpu)}%`} />}
          {gameNative.status?.vram !== undefined && <InfoRow label="Video memory" value={formatVram(gameNative.status.vram)} />}
        </>}
        {!gameNative.available && <InfoRow label="Game pause" value="Not available — use the game's pause menu" />}
        <ActionRow label={confirmClose ? 'Confirm close game' : 'Close game'} danger onClick={() => {
          if (!confirmClose) { setConfirmClose(true); return; }
          void native?.closeGame?.({ exePath: c.sessions.data?.sessions.find(s => s.id === game.id)?.exePath || game.path }).then(res => { setConfirmClose(false); if (!res.ok) toast.error(res.error || 'Game refused to close'); else toast('Close requested — save any in-game prompts.'); });
        }} />
        {confirmClose && <ActionRow label="Cancel close" onClick={() => setConfirmClose(false)} />}
      </>}
    </>,
    switcher: <>
      {!!running.length && <InfoRow label={`Active sessions · ${running.length} / ${s.sessionLimit}`} value={warnings.memory ? `${formatBytes(warnings.memory)} measured` : "Memory unavailable"} />}
      {(warnings.lowMemory || warnings.overLimit) && <Unavailable>{warnings.lowMemory ? "Low system memory — save your progress and close a game." : "Session limit reached — close a game before starting another."} Rubix never closes games automatically.</Unavailable>}
      {!!running.length && <div className="space-y-3">{running.map(g => {
        const session = c.sessions.data!.sessions.find(s => s.id === g.id)!;
        const title = titleOf(g, c.customs[g.id] ?? {});
        return <div key={g.id} data-nav-row="" className="flex items-center gap-4 rounded-xl bg-foreground/5 p-3">
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg"><Art tile crop={{ x: c.customs[g.id]?.coverCropX, y: c.customs[g.id]?.coverCropY }} sources={artworkFor(g, c.customs[g.id] ?? {}).cover} alt="" className="h-full w-full object-cover" /></div>
          <div className="min-w-0 flex-1"><p className="truncate text-lg">{title}</p><p className="text-sm text-foreground/55">{session.window ? session.responsive ? "Running · ready to resume" : "Window not responding" : "Running · window not confirmed"}{session.memory !== undefined ? ` · ${formatBytes(session.memory)}` : ""}</p></div>
          <NavButton aria-label={`Resume ${title}`} className="rounded-full bg-foreground/10 px-5 py-3" onClick={() => void c.resume(g)}>Resume</NavButton>
          <NavButton aria-label={closeId === g.id ? `Confirm close ${title}` : `Close ${title}`} disabled={!session.supported || !session.window} className="rounded-full bg-foreground/10 px-5 py-3 text-destructive" onClick={() => {
            if (closeId !== g.id) { setCloseId(g.id); return; }
            void native?.closeGame?.({ exePath: session.exePath || g.path }).then(res => { setCloseId(null); if (!res.ok) toast.error(res.error || "Game refused to close"); else { toast("Close requested — answer any in-game prompts."); void c.sessions.refetch(); } }).catch(() => toast.error("Could not request close"));
          }}> {closeId === g.id ? "Confirm close" : "Close"}</NavButton>
          {closeId === g.id && <NavButton className="rounded-full px-3 py-3" onClick={() => setCloseId(null)}>Cancel</NavButton>}
        </div>;
      })}</div>}
      {!!recent.filter(g => !running.some(r => r.id === g.id)).length && <div className="flex gap-4 overflow-x-auto p-2" data-nav-row="">{recent.filter(g => !running.some(r => r.id === g.id)).map(g => <NavButton key={g.id} aria-label={titleOf(g, c.customs[g.id] ?? {})} onClick={() => { close(); c.launch(g); }} className="w-28 shrink-0 text-left"><span className="block h-28 overflow-hidden rounded-lg bg-foreground/10"><Art tile crop={{ x: c.customs[g.id]?.coverCropX, y: c.customs[g.id]?.coverCropY }} sources={artworkFor(g, c.customs[g.id] ?? {}).cover} alt="" className="h-full w-full object-cover" /></span><span className="mt-2 block truncate text-sm">{titleOf(g, c.customs[g.id] ?? {})}</span><span className="text-xs text-foreground/50">{timeAgo(g.lastPlayedAt)}</span></NavButton>)}</div>}
      {!running.length && !recent.length && <Unavailable>No live sessions. Recent games appear here after you play.</Unavailable>}
      {c.sessions.data?.ok === false && <Unavailable>Native session detection is unavailable. Use Alt+Tab to switch games.</Unavailable>}
    </>,
    notifications: (
      <>
        {requests.map((r) => (
          <ActionRow
            key={r.row.id}
            label={`${r.profile.display_name || r.profile.username} sent a friend request`}
            value="Accept"
            onClick={() =>
              void acceptFriendRequest(r.row.id).then(
                () => {
                  toast.success("Friend request accepted");
                  void qc.invalidateQueries({ queryKey: ["console", "friends"] });
                },
                () => toast.error("Couldn't accept the request"),
              )
            }
          />
        ))}
        {updater?.status === "downloaded" && (
          <ActionRow label={`Rubix ${updater.version ?? "update"} is ready`} value="Restart and install" onClick={() => void window.rubix?.updater.install()} />
        )}
        {notifications === 0 && <Unavailable>You're all caught up.</Unavailable>}
      </>
    ),
    friends: (
      <>
        {online.slice(0, 5).map((f) => (
          <InfoRow key={f.profile.user_id} label={f.profile.display_name || f.profile.username} value={f.presence?.game ? `Playing ${f.presence.game}` : "Online"} />
        ))}
        {online.length === 0 && <Unavailable>None of your friends are online.</Unavailable>}
        <ActionRow label="Open Rubix Messaging" hint="Opens in Desktop Mode" onClick={() => navigate("/messages")} />
      </>
    ),
    downloads: (
      <>
        {updater?.status === "downloading" && <InfoRow label="Launcher update" value={`${updater.percent ?? 0}%`} />}
        {updater?.status === "error" && <InfoRow label="Launcher update" value={updater.message ?? "Failed"} />}
        {activeUploads.map((u) => (
          <InfoRow key={u.id} label={`Uploading ${u.title}`} value={pct(u.progress)} />
        ))}
        {!activeUploads.length && updater?.status !== "downloading" && <Unavailable>Nothing is downloading or uploading.</Unavailable>}
        {window.rubix?.updater ? (
          <ActionRow label="Check for launcher updates" value={updater?.status === "checking" ? "Checking…" : updater?.status === "not-available" ? "Up to date" : undefined} onClick={() => void window.rubix?.updater.check()} />
        ) : (
          <Unavailable>Launcher updates are handled by the desktop app. Game downloads are managed by each game's own launcher.</Unavailable>
        )}
      </>
    ),
    music: c.player.devices.length ? <PlayerControls /> : track ? (
      <div className="flex items-center gap-5">
        {track.album_art && <img src={track.album_art} alt="" className="h-28 w-28 rounded-lg object-cover" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-2xl">{track.name}</p>
          <p className="truncate text-foreground/65">{track.artists}</p>
          {!!track.duration_ms && (
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-foreground/20">
              <div className="h-full bg-foreground" style={{ width: `${Math.min(100, ((track.progress_ms ?? 0) / track.duration_ms) * 100)}%` }} />
            </div>
          )}
          <div className="mt-3 flex items-center gap-3" data-nav-row="">
            <NavButton aria-label="Previous track" className={round} onClick={() => void control("previous")}>
              <SkipBack className="h-5 w-5" />
            </NavButton>
            <NavButton aria-label={track.is_playing ? "Pause" : "Play"} className={round} onClick={() => void control(track.is_playing ? "pause" : "play")}>
              {track.is_playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </NavButton>
            <NavButton aria-label="Next track" className={round} onClick={() => void control("next")}>
              <SkipForward className="h-5 w-5" />
            </NavButton>
            <NavButton className="rounded-full bg-foreground/15 px-5 py-3 focus:bg-foreground focus:text-background" onClick={() => void c.spotify.control({ action: "volume", volume_percent: 30 }).catch(() => toast.error("Spotify didn't respond"))}>
              Quieter
            </NavButton>
            <NavButton className="rounded-full bg-foreground/15 px-5 py-3 focus:bg-foreground focus:text-background" onClick={() => void c.spotify.control({ action: "volume", volume_percent: 80 }).catch(() => toast.error("Spotify didn't respond"))}>
              Louder
            </NavButton>
          </div>
          <p className="mt-2 text-xs text-foreground/55">Your music has priority: game themes stay off while it plays.</p>
        </div>
      </div>
    ) : (
      <>
        {history?.[0] && <InfoRow label={`Last on Rubix Player: ${history[0].title}`} value={timeAgo(history[0].started_at)} />}
        <Unavailable>
          {c.spotify.connected ? "Nothing is playing on Spotify." : "Connect Spotify in the Media tab to control your music here."} Game themes play while your own music is off.
        </Unavailable>
        <ActionRow label="Open Spotify" onClick={openSpotifyApp} />
      </>
    ),
    audio: (
      <>
        <StepperRow label="Game theme music" display={s.musicEnabled ? pct(s.musicVolume) : "Off"} onStep={(d) => updateSettings({ musicEnabled: true, musicVolume: step(s.musicVolume, d) })} />
        <StepperRow label="Navigation sounds" display={s.sfxEnabled ? pct(s.sfxVolume) : "Off"} onStep={(d) => updateSettings({ sfxEnabled: true, sfxVolume: step(s.sfxVolume, d) })} />
        <SystemVolumeRow />
      </>
    ),
    controller: (
      <>
        <InfoRow label="Controller" value={pad.connected ? pad.name || "Connected" : "Not connected"} />
        {pad.connected && <InfoRow label="Layout" value={pad.kind === "playstation" ? "PlayStation" : "Xbox / generic"} />}
        {battery.data?.dualsense?.map((b, i) => <InfoRow key={`ds${i}`} label={`DualSense ${b.bluetooth ? '(Bluetooth)' : '(USB)'}`} value={`${b.percent}%${b.charging ? ' · charging' : ''}`} />)}
        {battery.data?.dualsense?.length ? null : battery.data?.controllers?.length ? battery.data.controllers.map(b => <InfoRow key={b.index} label={`XInput controller ${b.index + 1}`} value={b.wired ? 'Wired' : b.level} />) : <Unavailable>Battery information is unavailable for this controller.</Unavailable>}
      </>
    ),
    profile: (
      <>
        <InfoRow label={c.profile?.display_name || c.profile?.username || "Rubix account"} value={c.profile ? `@${c.profile.username}` : ""} />
        {c.profile && <ActionRow label="View profile" hint="Opens in Desktop Mode" onClick={() => navigate(`/u/${c.profile!.username}`)} />}
        <ActionRow label="Sign out" danger onClick={() => void signOutHere()} />
      </>
    ),
    quick: (
      <>
        <ToggleRow label="Game theme music" value={s.musicEnabled} onChange={(v) => updateSettings({ musicEnabled: v })} />
        <ToggleRow label="Dynamic backgrounds" value={s.dynamicBackgrounds} onChange={(v) => updateSettings({ dynamicBackgrounds: v })} />
        <ToggleRow label="Fullscreen" value={fullscreen} onChange={(v) => void setFullscreen(v)} />
        <ActionRow
          label="All settings"
          onClick={() => {
            close();
            c.setSection("settings");
          }}
        />
      </>
    ),
    power: confirmPower ? (
      <>
        <p className="mb-2 text-lg">
          {confirmPower === "sleep" ? "Put this PC to sleep?" : confirmPower === "restart" ? "Restart this PC? Unsaved work in other apps will be lost." : "Shut down this PC? Unsaved work in other apps will be lost."}
        </p>
        <ActionRow navDefault label="Cancel" onClick={() => setConfirmPower(null)} />
        <ActionRow danger label={confirmPower === "sleep" ? "Sleep" : confirmPower === "restart" ? "Restart" : "Shut down"} onClick={() => void power(confirmPower)} />
      </>
    ) : (
      <>
        <ActionRow label="Switch to Desktop Mode" onClick={c.exitToDesktop} />
        {native ? (
          <>
            <ActionRow label="Sleep" onClick={() => setConfirmPower("sleep")} />
            <ActionRow label="Restart PC" onClick={() => setConfirmPower("restart")} />
            <ActionRow label="Shut down PC" onClick={() => setConfirmPower("shutdown")} />
          </>
        ) : (
          <Unavailable>Sleep, restart and shut down need the Rubix desktop app on Windows.</Unavailable>
        )}
      </>
    ),
  };

  const gameTitle = game ? titleOf(game, c.customs[game.id] ?? {}) : "";
  return (
    <div className="console-fade-in-fast fixed inset-0 z-50 flex flex-col justify-end">
      {/* In front of a game: the last frame of the game itself, never the launcher's own background. */}
      {frame && <img src={frame} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-background via-background/75 to-background/30" aria-hidden="true" />
      <button type="button" aria-label="Close Control Centre" tabIndex={-1} className="relative flex-1" onClick={returnToGame} />
      <header className="pointer-events-none absolute inset-x-[5vw] top-[5vh] flex items-start justify-between">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-medium uppercase tracking-[0.25em] text-foreground/60">{game ? "Now playing" : "Control Centre"}</p>
          {game && (
            <Art slot="logo" sources={artworkFor(game, c.customs[game.id] ?? {}).logo} alt={gameTitle} eager className="max-h-20 max-w-[22rem] object-contain object-left drop-shadow-[0_0.25rem_1rem_hsl(var(--background)/0.9)]">
              <p className="truncate text-4xl font-light">{gameTitle}</p>
            </Art>
          )}
        </div>
        <time className="text-2xl font-light tabular-nums">{clock}</time>
      </header>
      <FocusScope onBack={returnToGame} className="console-rise relative px-[5vw] pb-[3.5vh]">
        <div className="mb-6 flex items-end justify-center gap-5">
          {running.map((g) => {
            const title = titleOf(g, c.customs[g.id] ?? {});
            return (
              <NavButton key={g.id} aria-label={`Resume ${title}`} onClick={() => void c.resume(g)} className="w-[13rem] shrink-0 overflow-hidden rounded-2xl bg-background/70 text-left ring-1 ring-foreground/10">
                <span className="block aspect-square overflow-hidden bg-foreground/10">
                  <Art tile crop={{ x: c.customs[g.id]?.coverCropX, y: c.customs[g.id]?.coverCropY }} sources={artworkFor(g, c.customs[g.id] ?? {}).cover} alt="" eager className="h-full w-full object-cover" />
                </span>
                <span className="block px-4 py-3">
                  <span className="block truncate text-base">{title}</span>
                  <span className="flex items-center gap-2 text-sm text-primary"><Play className="h-3.5 w-3.5 fill-current" />Resume</span>
                </span>
              </NavButton>
            );
          })}
          <section aria-label={ALL_SHORTCUTS.find((x) => x.id === active)?.label} className="max-h-[52vh] min-h-[13rem] w-[46rem] max-w-full overflow-y-auto rounded-2xl bg-background/75 p-6 ring-1 ring-foreground/10">
            <p className="mb-4 text-xs font-medium uppercase tracking-[0.25em] text-foreground/55">{ALL_SHORTCUTS.find((x) => x.id === active)?.label}</p>
            <div key={active} className="console-fade-in-fast space-y-2">{panels[active]}</div>
          </section>
        </div>
        <div className="mx-auto flex w-fit gap-3 rounded-full bg-background/70 p-2 ring-1 ring-foreground/10" data-nav-row="">
          {shortcuts.map((sc, i) => {
            const Icon = ICONS[sc.id];
            return (
              <NavButton
                key={sc.id}
                navDefault={i === 0}
                aria-label={sc.label}
                aria-current={active === sc.id}
                onFocus={() => {
                  setActive(sc.id);
                  setConfirmPower(null);
                  setCloseId(null);
                }}
                onClick={() => setActive(sc.id)}
                className={cn(
                  "relative grid h-16 w-16 place-items-center rounded-full transition-transform duration-150 focus:scale-110 focus:bg-foreground focus:text-background",
                  active === sc.id ? "bg-foreground/20" : "text-foreground/75",
                )}
              >
                <Icon className="h-7 w-7" strokeWidth={1.75} />
                {sc.id === "notifications" && notifications > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs text-primary-foreground">
                    {notifications}
                  </span>
                )}
              </NavButton>
            );
          })}
        </div>
        <Hints className="mt-4 justify-center" items={[{ action: "confirm", label: "Select" }, { action: "back", label: game ? "Back to game" : "Close" }]} />
      </FocusScope>
    </div>
  );
};
