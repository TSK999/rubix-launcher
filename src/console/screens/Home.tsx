import { memo, useEffect, useMemo, useState } from "react";
import { Gamepad2, LayoutGrid, MoreHorizontal, Play, Sparkles, Download, Star, RotateCcw, Info, SlidersHorizontal, Pin, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Game } from "@/lib/game-types";
import { getGameSource } from "@/lib/game-types";
import { formatPlaytime } from "@/hooks/useGamePlaytimes";
import { useConsole, setCustomization } from "../ConsoleContext";
import { Hints, NavButton, useAction, focusRing } from "../Focus";
import { SOURCE_LABEL, artworkFor, timeAgo, titleOf, useMediaUrl, useStamps, type GameStatus } from "../data";
import { Art, ContextMenu } from "../ui";
import { useConsoleSettings } from "../settings";
import { artworkPending } from "../artwork";
import { WelcomeHub } from "./WelcomeHub";

const MAX_TILES = 16;
const TILE = 7.5; // rem
const TILE_ACTIVE = 11.5; // rem
const GAP = 0.875; // rem

/** Pinned first, then most recently played, then the rest of the installed library. */
export const useCarouselGames = () => {
  const { games, customs, status } = useConsole();
  return useMemo(() => {
    const visible = games.filter((g) => !customs[g.id]?.hidden);
    const rank = (g: Game) => (customs[g.id]?.pinned ? 2 : 0) + (g.lastPlayedAt ? 1 : 0);
    return [...visible]
      .sort((a, b) => {
        const r = rank(b) - rank(a);
        if (r) return r;
        if (a.lastPlayedAt || b.lastPlayedAt) return (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0);
        const inst = Number(status(b) === "installed") - Number(status(a) === "installed");
        return inst || b.addedAt - a.addedAt;
      })
      .slice(0, MAX_TILES);
  }, [games, customs, status]);
};

export const STATUS_TEXT: Record<GameStatus, string> = {
  running: "Running",
  installed: "Installed",
  "not-installed": "Not installed",
  unknown: "Install status unavailable",
};

export const primaryLabel = (s: GameStatus) => (s === "running" ? "Resume" : s === "not-installed" ? "Install" : "Play");

/** Play, Resume or Install — whatever the game's state calls for. */
export const usePrimaryAction = () => {
  const { status, launch, resume } = useConsole();
  return (g: Game) => {
    if (status(g) === "not-installed" && g.steamAppId) {
      const uri = `steam://install/${g.steamAppId}`;
      if (window.rubix?.isElectron) void window.rubix.launchGame(uri);
      else window.open(uri, "_blank");
      return;
    }
    if (status(g) === "running") { void resume(g); return; }
    launch(g);
  };
};

const Tile = memo(function Tile({
  active,
  label,
  onSelect,
  onConfirm,
  children,
  navDefault,
  gameId,
}: {
  active: boolean;
  label: string;
  onSelect: () => void;
  onConfirm: () => void;
  children: React.ReactNode;
  navDefault?: boolean;
  gameId?: string;
}) {
  return (
    <NavButton
      aria-label={label}
      data-game-tile={gameId}
      navDefault={navDefault}
      onFocus={onSelect}
      onClick={onConfirm}
      style={{ width: `${active ? TILE_ACTIVE : TILE}rem`, height: `${active ? TILE_ACTIVE : TILE}rem` }}
      className={cn(
        "relative shrink-0 overflow-hidden rounded-2xl bg-foreground/10 transition-[width,height,opacity,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
        active ? "opacity-100" : "opacity-75",
      )}
    >
      {children}
    </NavButton>
  );
});

export const Home = () => {
  const c = useConsole();
  const settings = useConsoleSettings();
  const tiles = useCarouselGames();
  const primary = usePrimaryAction();
  const [menuFor, setMenuFor] = useState<Game | null>(null);
  const { data: stamps } = useStamps(c.userId);

  // A selected game that left the carousel (hidden or removed) falls back to the hub.
  const ids = ["welcome", ...tiles.map((g) => g.id), "library"];
  const index = Math.max(0, ids.indexOf(c.homeTile));
  useEffect(() => {
    if (!ids.includes(c.homeTile)) c.setHomeTile("welcome");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join("|"), c.homeTile]);

  const game = tiles.find((g) => g.id === c.homeTile) ?? null;
  const custom = game ? (c.customs[game.id] ?? {}) : {};
  const art = game ? artworkFor(game, custom) : null;
  const gameStatus = game ? c.status(game) : null;
  const playtime = game ? c.playtimes.get(game.id) : undefined;
  const earned = game ? (stamps ?? []).filter((s) => s.game_key === game.id) : [];

  useAction("triangle", () => game && c.openView({ type: "details", id: game.id }), !!game);
  useAction("square", () => game && c.toggleFavorite(game), !!game);
  useAction("options", () => game && setMenuFor(game), !!game);

  return (
    <div className="flex h-full flex-col">
      <div className="overflow-hidden pl-[5vw] pt-2" data-nav-row="" data-nav-noscroll="">
        <div
          className="flex items-start transition-transform duration-300 ease-out"
          style={{ gap: `${GAP}rem`, transform: `translateX(-${Math.max(0, index - 1) * (TILE + GAP)}rem)`, height: `${TILE_ACTIVE + 0.5}rem`, paddingTop: "0.3rem", paddingLeft: "0.3rem" }}
        >
          <Tile
            navDefault
            active={c.homeTile === "welcome"}
            label="Welcome Hub"
            onSelect={() => c.setHomeTile("welcome")}
            onConfirm={() => c.setHomeTile("welcome")}
          >
            <span className="grid h-full w-full place-items-center bg-gradient-to-br from-primary to-primary/50">
              <Sparkles className="h-[36%] w-[36%]" strokeWidth={1.5} />
            </span>
          </Tile>
          {tiles.map((g) => (
            <Tile
              key={g.id}
              gameId={g.id}
              active={c.homeTile === g.id}
              label={titleOf(g, c.customs[g.id] ?? {})}
              onSelect={() => c.setHomeTile(g.id)}
              onConfirm={() => (c.homeTile === g.id ? primary(g) : c.setHomeTile(g.id))}
            >
              <Art
                sources={artworkFor(g, c.customs[g.id] ?? {}).cover}
                alt=""
                tile
                crop={{ x: c.customs[g.id]?.coverCropX, y: c.customs[g.id]?.coverCropY }}
                className="h-full w-full object-cover"
              >
                {/* Quiet while the first artwork answer is on its way; a title only when there is genuinely no cover. */}
                {!artworkPending(g, c.customs[g.id] ?? {}) && (
                  <span className="grid h-full w-full place-items-center bg-gradient-to-br from-foreground/10 to-transparent p-3 text-center text-sm font-medium leading-tight text-foreground/80">
                    {titleOf(g, c.customs[g.id] ?? {})}
                  </span>
                )}
              </Art>
              {c.status(g) === "running" && <span className="absolute bottom-2 left-2 grid h-7 w-7 place-items-center rounded-full bg-background/75 backdrop-blur" aria-label="Live session"><RotateCcw className="h-4 w-4" /></span>}
              {g.favorite && <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-background/60 backdrop-blur"><Star className="h-3.5 w-3.5 fill-current" /></span>}
            </Tile>
          ))}
          <Tile
            active={c.homeTile === "library"}
            label="Game Library"
            onSelect={() => c.setHomeTile("library")}
            onConfirm={() => c.openView({ type: "library" })}
          >
            <span className="grid h-full w-full place-items-center bg-foreground/10 backdrop-blur-md">
              <LayoutGrid className="h-[36%] w-[36%]" strokeWidth={1.5} />
            </span>
          </Tile>
        </div>
      </div>

      <p key={`title-${c.homeTile}`} className="console-fade-in-fast pl-[5vw] pt-3 text-xl font-medium" style={{ marginLeft: `${Math.min(index, 1) * (TILE + GAP) + 0.3}rem` }}>
        {game ? titleOf(game, custom) : c.homeTile === "library" ? "Game Library" : "Welcome Hub"}
      </p>

      {c.homeTile === "welcome" && <WelcomeHub />}

      {c.homeTile === "library" && (
        <div className="mt-auto px-[5vw] pb-[9vh]">
          <h1 className="text-6xl font-light">Game Library</h1>
          <p className="mt-3 text-xl text-foreground/70">
            {c.games.length} {c.games.length === 1 ? "game" : "games"} across every connected launcher
          </p>
          <NavButton
            onClick={() => c.openView({ type: "library" })}
            className="mt-8 rounded-full bg-foreground/15 px-14 py-4 text-xl font-semibold focus:bg-foreground focus:text-background"
          >
            Open library
          </NavButton>
        </div>
      )}

      {game && art && gameStatus && (
        <div key={game.id} className="console-fade-in-fast mt-auto flex items-end justify-between gap-12 px-[5vw] pb-[7vh]">
          <div className="min-w-0 max-w-[46vw]">
            <Art slot="logo" sources={art.logo} alt={titleOf(game, custom)} eager className="mb-6 max-h-36 w-full max-w-[28rem] object-contain object-left drop-shadow-[0_0.25rem_1.5rem_hsl(var(--background)/0.8)]">
              <h1 className="mb-5 text-6xl font-light leading-tight">{titleOf(game, custom)}</h1>
            </Art>
            {game.description && <p className="mb-6 line-clamp-2 text-lg text-foreground/80">{game.description}</p>}
            <div className="flex items-center gap-4" data-nav-row="">
              <NavButton
                onClick={() => primary(game)}
                className="flex items-center gap-3 rounded-full bg-foreground/15 px-16 py-4 text-xl font-semibold backdrop-blur-md focus:bg-foreground focus:text-background"
              >
                {gameStatus === "not-installed" ? <Download className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />}
                {primaryLabel(gameStatus)}
              </NavButton>
              <NavButton
                aria-label="More options"
                onClick={() => setMenuFor(game)}
                className="grid h-14 w-14 place-items-center rounded-full bg-foreground/15 backdrop-blur-md focus:bg-foreground focus:text-background"
              >
                <MoreHorizontal className="h-6 w-6" />
              </NavButton>
            </div>
          </div>

          <dl className="grid shrink-0 grid-cols-2 gap-x-10 gap-y-5 text-right">
            <Stat label="Playtime" value={playtime ? formatPlaytime(playtime.total_seconds) : "Not played yet"} />
            <Stat label="Last played" value={timeAgo(game.lastPlayedAt)} />
            <Stat label={SOURCE_LABEL[getGameSource(game)]} value={STATUS_TEXT[gameStatus]} accent={gameStatus === "running"} />
            <Stat label="Passport stamps" value={earned.length ? `${earned.length} earned` : "None yet"} />
          </dl>
        </div>
      )}

      {game && (
        <Hints
          className="absolute bottom-[2.5vh] right-[5vw]"
          items={[
            { action: "triangle", label: "Game hub" },
            { action: "square", label: game.favorite ? "Unfavourite" : "Favourite" },
            { action: "options", label: "Options" },
          ]}
        />
      )}

      {c.music.blocked && settings.musicEnabled && (
        <p className="absolute bottom-[2.5vh] left-[5vw] text-sm text-foreground/60">Press any button to turn on music</p>
      )}

      {menuFor && (
        <ContextMenu
          title={titleOf(menuFor, c.customs[menuFor.id] ?? {})}
          subtitle={SOURCE_LABEL[getGameSource(menuFor)]}
          onClose={() => setMenuFor(null)}
          items={[
            { icon: <Info />, label: "Game hub", onSelect: () => c.openView({ type: "details", id: menuFor.id }) },
            { icon: <SlidersHorizontal />, label: "Customise", hint: "Artwork, music", onSelect: () => c.openView({ type: "customize", id: menuFor.id }) },
            { icon: <Star />, label: menuFor.favorite ? "Remove from favourites" : "Add to favourites", onSelect: () => c.toggleFavorite(menuFor) },
            {
              icon: <Pin />,
              label: c.customs[menuFor.id]?.pinned ? "Unpin from home" : "Pin to home",
              onSelect: () => setCustomization(menuFor.id, { pinned: !c.customs[menuFor.id]?.pinned }),
            },
            { icon: <EyeOff />, label: "Hide from home", onSelect: () => setCustomization(menuFor.id, { hidden: true }) },
          ]}
        />
      )}
    </div>
  );
};

const Stat = ({ label, value, accent }: { label: string; value: string; accent?: boolean }) => (
  <div>
    <dt className="text-sm uppercase tracking-[0.18em] text-foreground/55">{label}</dt>
    <dd className={cn("mt-1 text-xl", accent && "text-primary")}>{value}</dd>
  </div>
);

/** Fullscreen artwork behind everything, cross-fading as the selection changes. */
export const Backdrop = () => {
  const c = useConsole();
  const settings = useConsoleSettings();
  const game = c.themeGame;
  const sources = useMemo(
    () => (game && settings.dynamicBackgrounds ? artworkFor(game, c.customs[game.id] ?? {}).background : []),
    [game, c.customs, settings.dynamicBackgrounds],
  );
  // Settle before loading a large image, so scrolling fast doesn't fetch every background.
  // The previous picture stays underneath until the next one has faded in: no flash of empty background.
  const [layers, setLayers] = useState<{ key: string; sources: string[] }[]>([]);
  const key = game ? `${game.id}|${sources.join("|")}` : "none";
  useEffect(() => {
    const t = window.setTimeout(() => setLayers((prev) => (prev[prev.length - 1]?.key === key ? prev : [...prev.slice(-1), { key, sources }])), 220);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (layers.length < 2) return;
    const t = window.setTimeout(() => setLayers((prev) => prev.slice(-1)), 900);
    return () => window.clearTimeout(t);
  }, [layers]);

  // Warm the neighbouring games' backgrounds.
  const next = useNeighbourBackground();
  useMediaUrlPreload(next);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-background" aria-hidden="true">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_20%,hsl(var(--primary)/0.22),transparent_60%)]" />
      {layers.map((layer) => (
        // An artwork layer stays see-through until its picture has loaded, so the previous one never blinks to black.
        <div key={layer.key} className={cn("console-fade-in absolute inset-0", !layer.sources.length && "bg-background")}>
          {!layer.sources.length && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_20%,hsl(var(--primary)/0.22),transparent_60%)]" />}
          {layer.sources.length > 0 && <Art slot="background" sources={layer.sources} alt="" eager className="console-drift absolute inset-0 h-full w-full object-cover" />}
        </div>
      ))}
      <div className="absolute inset-0 bg-gradient-to-r from-background/85 via-background/35 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-background via-background/20 to-background/60" />
    </div>
  );
};

const useNeighbourBackground = () => {
  const c = useConsole();
  const tiles = useCarouselGames();
  const i = tiles.findIndex((g) => g.id === c.homeTile);
  const next = i === -1 ? tiles[0] : tiles[i + 1];
  return next ? artworkFor(next, c.customs[next.id] ?? {}).background[0] : undefined;
};

const useMediaUrlPreload = (ref?: string) => {
  const url = useMediaUrl(ref);
  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.decoding = "async";
    img.src = url;
  }, [url]);
};

export const EmptyLibrary = () => (
  <div className="grid flex-1 place-items-center text-center">
    <div>
      <Gamepad2 className="mx-auto mb-4 h-14 w-14 text-foreground/50" />
      <p className="text-2xl">Your library is empty</p>
      <p className="mt-2 text-lg text-foreground/60">Import your games in Desktop Mode and they appear here.</p>
    </div>
  </div>
);

export { focusRing };
