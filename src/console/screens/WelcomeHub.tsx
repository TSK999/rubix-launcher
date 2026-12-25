import { useMemo, useState } from "react";
import { Award, ChevronDown, ChevronUp, Gamepad2, Play, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatPlaytime } from "@/hooks/useGamePlaytimes";
import { useRichPresenceMap } from "@/lib/presence";
import { useUploads } from "@/lib/upload-manager";
import { useQuery } from "@tanstack/react-query";
import { useConsole } from "../ConsoleContext";
import { FocusScope, NavButton } from "../Focus";
import { usePad } from "../input";
import { ALL_WIDGETS, updateSettings, useConsoleSettings, type WidgetId } from "../settings";
import { SOURCE_LABEL, artworkFor, formatBytes, timeAgo, titleOf, useFriends, usePlayerHistory, useRecentScreenshots, useStamps, useUpdater } from "../data";
import { Art, glass } from "../ui";
import { artworkPending } from "../artwork";
import { getGameSource } from "@/lib/game-types";

const card = "min-w-0 overflow-hidden rounded-2xl bg-background/55 p-6 text-left ring-1 ring-foreground/10 backdrop-blur-xl";
const cardTitle = "mb-3 text-xs font-medium uppercase tracking-[0.2em] text-foreground/55";

export const useSystemInfo = () =>
  useQuery({
    queryKey: ["console", "system-info"],
    queryFn: async () => (await window.rubix?.console?.systemInfo()) ?? null,
    staleTime: 30_000,
  });

export const useOnlineFriends = () => {
  const c = useConsole();
  const { data } = useFriends(c.userId);
  const friends = useMemo(() => (data ?? []).filter((f) => f.kind === "friends"), [data]);
  const presence = useRichPresenceMap(friends.map((f) => f.profile.user_id));
  const online = friends
    .map((f) => ({ ...f, presence: presence.get(f.profile.user_id) }))
    .filter((f) => f.presence && f.presence.baseStatus !== "offline");
  return { friends, online, requests: (data ?? []).filter((f) => f.kind === "incoming") };
};

export const WelcomeHub = () => {
  const c = useConsole();
  const settings = useConsoleSettings();
  const pad = usePad();
  const [editing, setEditing] = useState(false);
  const { online } = useOnlineFriends();
  const { data: stamps } = useStamps(c.userId);
  const { data: shots } = useRecentScreenshots(c.userId);
  const { data: history } = usePlayerHistory(c.userId);
  const { data: system } = useSystemInfo();
  const uploads = useUploads();
  const updater = useUpdater();

  const recent = useMemo(
    () => [...c.games].filter((g) => g.lastPlayedAt).sort((a, b) => b.lastPlayedAt! - a.lastPlayedAt!).slice(0, 6),
    [c.games],
  );
  const suggestions = useMemo(
    () =>
      [...c.games]
        .filter((g) => !c.customs[g.id]?.hidden && c.status(g) !== "not-installed")
        .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || (a.lastPlayedAt ?? 0) - (b.lastPlayedAt ?? 0))
        .slice(0, 4),
    [c.games, c.customs, c.status],
  );
  const featured = recent[0];
  const totalSeconds = useMemo(() => Array.from(c.playtimes.values()).reduce((n, p) => n + p.total_seconds, 0), [c.playtimes]);
  const topGame = useMemo(
    () => Array.from(c.playtimes.values()).sort((a, b) => b.total_seconds - a.total_seconds)[0],
    [c.playtimes],
  );
  const activeUploads = uploads.filter((u) => ["queued", "preparing", "uploading", "processing"].includes(u.status));

  const gameRow = (list: typeof recent) => (
    <div className="-m-1 flex gap-3 overflow-x-auto p-1" data-nav-row="">
      {list.map((g) => (
        <NavButton
          key={g.id}
          aria-label={titleOf(g, c.customs[g.id] ?? {})}
          onClick={() => c.openView({ type: "details", id: g.id })}
          className="h-[6.5rem] w-[6.5rem] shrink-0 overflow-hidden rounded-xl bg-foreground/10"
        >
          <Art tile crop={{ x: c.customs[g.id]?.coverCropX, y: c.customs[g.id]?.coverCropY }} sources={artworkFor(g, c.customs[g.id] ?? {}).cover} alt="" className="h-full w-full object-cover">
            {!artworkPending(g, c.customs[g.id] ?? {}) && <span className="grid h-full place-items-center p-2 text-center text-xs leading-tight text-foreground/80">{titleOf(g, c.customs[g.id] ?? {})}</span>}
          </Art>
        </NavButton>
      ))}
    </div>
  );

  const widgets: Record<WidgetId, React.ReactNode> = {
    recent: featured ? (
      <NavButton
        aria-label={`Jump back in: ${titleOf(featured, c.customs[featured.id] ?? {})}`}
        onClick={() => c.openView({ type: "details", id: featured.id })}
        className="relative col-span-2 row-span-2 min-w-0 overflow-hidden rounded-2xl bg-background/55 text-left ring-1 ring-foreground/10"
      >
        <span className="absolute inset-0 bg-[radial-gradient(ellipse_at_75%_15%,hsl(var(--primary)/0.35),transparent_65%)]" />
        <Art slot="background" sources={artworkFor(featured, c.customs[featured.id] ?? {}).background} alt="" eager className="console-fade-in absolute inset-0 h-full w-full object-cover" />
        <span className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent" />
        <span className="absolute inset-x-7 bottom-6 flex items-end justify-between gap-6">
          <span className="min-w-0">
            <span className="mb-3 block text-xs font-medium uppercase tracking-[0.2em] text-foreground/70">Jump back in</span>
            <Art slot="logo" sources={artworkFor(featured, c.customs[featured.id] ?? {}).logo} alt="" eager className="max-h-20 max-w-[18rem] object-contain object-left drop-shadow-[0_0.25rem_1rem_hsl(var(--background)/0.9)]">
              <span className="block truncate text-4xl font-light">{titleOf(featured, c.customs[featured.id] ?? {})}</span>
            </Art>
            <span className="mt-3 block truncate text-base text-foreground/70">
              {[SOURCE_LABEL[getGameSource(featured)], `Played ${timeAgo(featured.lastPlayedAt)}`, c.playtimes.get(featured.id) && formatPlaytime(c.playtimes.get(featured.id)!.total_seconds)].filter(Boolean).join("  ·  ")}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2 rounded-full bg-foreground px-6 py-3 text-base font-semibold text-background">
            {c.status(featured) === "running" ? <RotateCcw className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
            {c.status(featured) === "running" ? "Resume" : "Open"}
          </span>
        </span>
      </NavButton>
    ) : (
      <div className={cn(card, "col-span-2 row-span-2 grid place-items-center")}>
        <p className="text-lg text-foreground/60">Games you play show up here.</p>
      </div>
    ),
    recommendations: (
      <div className={cn(card, "col-span-2")}>
        <p className={cardTitle}>{recent.length > 1 ? "Recently played" : "Play next from your library"}</p>
        {recent.length > 1 ? gameRow(recent.slice(1)) : suggestions.length ? gameRow(suggestions) : <p className="text-foreground/60">Add games in Desktop Mode to get suggestions.</p>}
      </div>
    ),
    playtime: (
      <NavButton className={cn(card, "focus:bg-foreground/15")} onClick={() => c.openView({ type: "library" })}>
        <p className={cardTitle}>Total playtime</p>
        <p className="text-5xl font-light">{totalSeconds ? formatPlaytime(totalSeconds) : "0m"}</p>
        {topGame && <p className="mt-2 truncate text-sm text-foreground/60">Most played: {topGame.title_snapshot}</p>}
      </NavButton>
    ),
    friends: (
      <NavButton className={cn(card, "focus:bg-foreground/15")} onClick={() => c.setControlCentre(true)}>
        <p className={cardTitle}>Friends online</p>
        <p className="text-5xl font-light">{online.length}</p>
        <p className="mt-2 truncate text-sm text-foreground/60">
          {online.length
            ? online
                .slice(0, 3)
                .map((f) => f.profile.display_name || f.profile.username)
                .join(", ")
            : "Nobody is online right now"}
        </p>
      </NavButton>
    ),
    achievements: (
      <div className={card}>
        <p className={cardTitle}>Passport stamps</p>
        {stamps?.length ? (
          <ul className="space-y-2">
            {stamps.slice(0, 2).map((s) => (
              <li key={s.id} className="flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/25 text-primary ring-1 ring-primary/40"><Award className="h-4 w-4" /></span>
                <span className="min-w-0">
                  <span className="block truncate">{s.stamp!.name}</span>
                  <span className="block text-xs text-foreground/55">{timeAgo(s.earned_at)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-foreground/60">Earn Passport stamps by playing.</p>
        )}
      </div>
    ),
    music: (
      <div className={card}>
        <p className={cardTitle}>Music</p>
        {c.spotify.track ? (
          <div className="flex items-center gap-3">
            {c.spotify.track.album_art && <img src={c.spotify.track.album_art} alt="" className="h-14 w-14 rounded" />}
            <span className="min-w-0">
              <span className="block truncate">{c.spotify.track.name}</span>
              <span className="block truncate text-sm text-foreground/60">{c.spotify.track.artists}</span>
              <span className="text-xs text-primary">{c.spotify.track.is_playing ? "Playing on Spotify" : "Paused"}</span>
            </span>
          </div>
        ) : history?.length ? (
          <>
            <p className="truncate">{history[0].title}</p>
            <p className="truncate text-sm text-foreground/60">{history[0].artist}</p>
            <p className="mt-1 text-xs text-foreground/55">Rubix Player · {timeAgo(history[0].started_at)}</p>
          </>
        ) : (
          <p className="text-foreground/60">Nothing playing.</p>
        )}
      </div>
    ),
    screenshots: (
      <div className={cn(card, "col-span-2")}>
        <p className={cardTitle}>Recent screenshots</p>
        {shots?.length ? (
          <div className="flex gap-3 overflow-x-auto">
            {shots.slice(0, 4).map((s) => (
              <img key={s.id} src={s.url} alt="" loading="lazy" className="h-[6.5rem] w-44 shrink-0 rounded-xl object-cover" />
            ))}
          </div>
        ) : (
          <p className="text-foreground/60">Screenshots you capture appear here.</p>
        )}
      </div>
    ),
    downloads: (
      <div className={card}>
        <p className={cardTitle}>Downloads</p>
        {updater?.status === "downloading" && <p>Launcher update · {updater.percent ?? 0}%</p>}
        {updater?.status === "downloaded" && <p>Launcher update ready to install</p>}
        {activeUploads.map((u) => (
          <p key={u.id} className="truncate">
            {u.title} · {Math.round(u.progress * 100)}%
          </p>
        ))}
        {!activeUploads.length && !["downloading", "downloaded"].includes(updater?.status ?? "") && (
          <p className="text-foreground/60">Nothing in progress.</p>
        )}
      </div>
    ),
    controller: (
      <div className={card}>
        <p className={cardTitle}>Controller</p>
        <p className="flex items-center gap-2">
          <Gamepad2 className="h-5 w-5" />
          <span className="truncate">{pad.connected ? pad.name || "Controller" : "No controller connected"}</span>
        </p>
        <p className="mt-2 text-sm text-foreground/60">
          {pad.connected ? "Battery level isn't reported by this controller connection." : "Press a button to connect."}
        </p>
      </div>
    ),
    system: (
      <div className={card}>
        <p className={cardTitle}>System</p>
        {system?.ok ? (
          <>
            <p className="truncate">{system.hostname}</p>
            <p className="mt-1 text-sm text-foreground/60">
              {formatBytes(system.totalMem - system.freeMem)} of {formatBytes(system.totalMem)} memory in use
            </p>
            <p className="text-sm text-foreground/60">Rubix {system.appVersion}</p>
          </>
        ) : (
          <p className="text-foreground/60">System details need the Rubix desktop app.</p>
        )}
      </div>
    ),
  };

  const visible = settings.widgetOrder.filter((w) => !settings.hiddenWidgets.includes(w));

  return (
    <div className="console-fade-in-fast mt-5 min-h-0 flex-1 overflow-y-auto px-[5vw] pb-10">
      <div className="mb-5 flex items-end justify-between">
        <div>
          <p className="mb-1 text-sm font-medium uppercase tracking-[0.2em] text-foreground/55">{new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="text-5xl font-light">
            Welcome back{c.profile ? `, ${c.profile.display_name || c.profile.username}` : ""}
          </h1>
        </div>
        <NavButton
          onClick={() => setEditing(true)}
          className="rounded-full bg-foreground/10 px-6 py-2.5 text-base backdrop-blur-md focus:bg-foreground focus:text-background"
        >
          Customise hub
        </NavButton>
      </div>
      <div className="grid grid-flow-dense auto-rows-[10.5rem] grid-cols-4 gap-4 p-1">
        {visible.map((w) => (
          <div key={w} className="contents">
            {widgets[w]}
          </div>
        ))}
      </div>
      {visible.length === 0 && <p className="text-lg text-foreground/60">Every widget is turned off.</p>}
      {editing && <WidgetEditor onClose={() => setEditing(false)} />}
    </div>
  );
};

const WidgetEditor = ({ onClose }: { onClose: () => void }) => {
  const settings = useConsoleSettings();
  const move = (id: WidgetId, by: number) => {
    const order = [...settings.widgetOrder];
    const i = order.indexOf(id);
    const j = i + by;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    updateSettings({ widgetOrder: order });
  };
  const toggle = (id: WidgetId) =>
    updateSettings({
      hiddenWidgets: settings.hiddenWidgets.includes(id)
        ? settings.hiddenWidgets.filter((w) => w !== id)
        : [...settings.hiddenWidgets, id],
    });
  const round = "grid h-10 w-10 place-items-center rounded-full bg-foreground/10 focus:bg-foreground focus:text-background";
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-background/70 backdrop-blur-md">
      <FocusScope onBack={onClose} className="console-pop max-h-[84vh] w-[38rem] overflow-y-auto rounded-2xl bg-background/90 p-6 ring-1 ring-foreground/10">
        <h2 className="mb-4 text-2xl">Customise Welcome Hub</h2>
        <div className="space-y-2">
          {settings.widgetOrder.map((id, i) => {
            const on = !settings.hiddenWidgets.includes(id);
            return (
              <div key={id} data-nav-row="" className={cn("flex items-center gap-3 rounded-lg px-4 py-3", glass)}>
                <span className={cn("flex-1 text-lg", !on && "text-foreground/45")}>
                  {ALL_WIDGETS.find((w) => w.id === id)?.label}
                </span>
                <NavButton aria-label="Move up" disabled={i === 0} className={round} onClick={() => move(id, -1)}>
                  <ChevronUp className="h-5 w-5" />
                </NavButton>
                <NavButton
                  aria-label="Move down"
                  disabled={i === settings.widgetOrder.length - 1}
                  className={round}
                  onClick={() => move(id, 1)}
                >
                  <ChevronDown className="h-5 w-5" />
                </NavButton>
                <NavButton
                  navDefault={i === 0}
                  role="switch"
                  aria-checked={on}
                  onClick={() => toggle(id)}
                  className={cn("w-20 rounded-full py-2 text-sm", on ? "bg-primary" : "bg-foreground/15")}
                >
                  {on ? "Shown" : "Hidden"}
                </NavButton>
              </div>
            );
          })}
        </div>
      </FocusScope>
    </div>
  );
};
