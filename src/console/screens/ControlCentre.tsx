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
import { artworkFor, timeAgo, titleOf, usePlayerHistory, useUpdater } from "../data";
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

export const ControlCentre = () => {
  const c = useConsole();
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
  const game = running.find(g => g.id === c.runningId) || running[0];
  const gameNative = useGameNative(game, true);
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
          void native?.closeGame?.({ exePath: game.path }).then(res => { setConfirmClose(false); if (!res.ok) toast.error(res.error || 'Game refused to close'); else toast('Close requested — save any in-game prompts.'); });
        }} />
        {confirmClose && <ActionRow label="Cancel close" onClick={() => setConfirmClose(false)} />}
      </>}
    </>,
    switcher: (running.length || recent.length) ? (
      <div className="flex gap-3" data-nav-row="">
        {[...running, ...recent.filter(g => !running.some(r => r.id === g.id))].map((g) => {
          const title = titleOf(g, c.customs[g.id] ?? {});
          return (
            <NavButton
              key={g.id}
              aria-label={title}
              onClick={() => {
                close();
                if (running.some(r => r.id === g.id)) void c.resume(g);
                else c.launch(g);
              }}
              className="w-32 text-left"
            >
              <span className="block h-32 overflow-hidden rounded-lg bg-foreground/10">
                <Art sources={artworkFor(g, c.customs[g.id] ?? {}).cover} alt="" className="h-full w-full object-cover" />
              </span>
              <span className="mt-1 block truncate text-sm">{title}</span>
              <span className={cn("block text-xs", c.runningId === g.id ? "text-primary" : "text-foreground/55")}>
                {running.some(r => r.id === g.id) ? (c.sessions.data?.sessions.find(s => s.id === g.id)?.window ? "Quick Resume · Running" : "Running · use Alt+Tab") : timeAgo(g.lastPlayedAt)}
              </span>
            </NavButton>
          );
        })}
      </div>
    ) : (
      <Unavailable>Games you've played recently appear here so you can jump back in.</Unavailable>
    ),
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
        <ActionRow label="Sign out" danger onClick={() => void supabase.auth.signOut()} />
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

  return (
    <div className="console-fade-in-fast fixed inset-0 z-50 flex flex-col justify-end bg-background/55">
      <button type="button" aria-label="Close Control Centre" tabIndex={-1} className="flex-1" onClick={returnToGame} />
      <FocusScope onBack={returnToGame} className="console-rise max-h-[95vh] overflow-y-auto bg-background/85 px-[5vw] pb-8 pt-6 backdrop-blur-2xl">
        <div className="mx-auto mb-6 min-h-[11rem] max-w-3xl space-y-2">
          <p className="text-sm uppercase tracking-[0.2em] text-foreground/55">{ALL_SHORTCUTS.find((x) => x.id === active)?.label}</p>
          {panels[active]}
        </div>
        <div className="flex justify-center gap-3" data-nav-row="">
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
                }}
                onClick={() => (sc.id === "home" ? c.goHome() : setActive(sc.id))}
                className={cn(
                  "relative grid h-16 w-16 place-items-center rounded-full focus:bg-foreground focus:text-background",
                  active === sc.id ? "bg-foreground/25" : "bg-foreground/10",
                )}
              >
                <Icon className="h-7 w-7" />
                {sc.id === "notifications" && notifications > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs text-primary-foreground">
                    {notifications}
                  </span>
                )}
              </NavButton>
            );
          })}
        </div>
        <Hints className="mt-5 justify-center" items={[{ action: "back", label: "Close" }]} />
      </FocusScope>
    </div>
  );
};
