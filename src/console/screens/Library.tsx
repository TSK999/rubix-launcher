import { useMemo, useState } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { getGameSource, type Game, type GameSource } from "@/lib/game-types";
import { formatPlaytime } from "@/hooks/useGamePlaytimes";
import { useConsole } from "../ConsoleContext";
import { FocusScope, Hints, NavButton, useAction } from "../Focus";
import { SOURCE_LABEL, artworkFor, titleOf } from "../data";
import { Art, TextPrompt } from "../ui";

type Filter = "all" | "installed" | "favorites" | "recent";
type Sort = "name" | "playtime" | "installed";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All games" },
  { id: "installed", label: "Installed" },
  { id: "favorites", label: "Favourites" },
  { id: "recent", label: "Recently played" },
];
const SORTS: Sort[] = ["name", "playtime", "installed"];
const SORT_LABEL: Record<Sort, string> = { name: "Name", playtime: "Playtime", installed: "Installed first" };
const RECENT_MS = 30 * 24 * 3600 * 1000;

export const filterAndSortGames = (
  games: Game[],
  opts: {
    filter: Filter;
    platform: GameSource | null;
    collection: string | null;
    query: string;
    sort: Sort;
    title: (g: Game) => string;
    seconds: (g: Game) => number;
    installed: (g: Game) => boolean;
    now?: number;
  },
) => {
  const now = opts.now ?? Date.now();
  const q = opts.query.trim().toLowerCase();
  const list = games.filter((g) => {
    if (opts.filter === "installed" && !opts.installed(g)) return false;
    if (opts.filter === "favorites" && !g.favorite) return false;
    if (opts.filter === "recent" && !(g.lastPlayedAt && now - g.lastPlayedAt < RECENT_MS)) return false;
    if (opts.platform && getGameSource(g) !== opts.platform) return false;
    if (opts.collection && g.genre !== opts.collection) return false;
    if (q && !opts.title(g).toLowerCase().includes(q)) return false;
    return true;
  });
  const byName = (a: Game, b: Game) => opts.title(a).localeCompare(opts.title(b));
  return list.sort((a, b) => {
    if (opts.sort === "playtime") return opts.seconds(b) - opts.seconds(a) || byName(a, b);
    if (opts.sort === "installed") return Number(opts.installed(b)) - Number(opts.installed(a)) || byName(a, b);
    return byName(a, b);
  });
};

export const Library = () => {
  const c = useConsole();
  const [filter, setFilter] = useState<Filter>("all");
  const [platform, setPlatform] = useState<GameSource | null>(null);
  const [collection, setCollection] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("name");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);

  const platforms = useMemo(() => Array.from(new Set(c.games.map(getGameSource))), [c.games]);
  const collections = useMemo(
    () => Array.from(new Set(c.games.map((g) => g.genre).filter((x): x is string => !!x))).sort(),
    [c.games],
  );
  const list = useMemo(
    () =>
      filterAndSortGames(c.games, {
        filter,
        platform,
        collection,
        query,
        sort,
        title: (g) => titleOf(g, c.customs[g.id] ?? {}),
        seconds: (g) => c.playtimes.get(g.id)?.total_seconds ?? 0,
        installed: (g) => ["installed", "running"].includes(c.status(g)),
      }),
    [c.games, c.customs, c.playtimes, c.status, filter, platform, collection, query, sort],
  );

  const cycle = <T,>(items: T[], cur: T) => items[(items.indexOf(cur) + 1) % items.length];
  const chip = "shrink-0 rounded-full px-5 py-2 text-base focus:bg-foreground focus:text-background";

  return (
    <FocusScope onBack={c.closeView} className="absolute inset-0 z-30 flex flex-col bg-background/80 px-[5vw] pt-[5vh] backdrop-blur-2xl">
      <LibraryActions onSearch={() => setSearching(true)} onSort={() => setSort(cycle(SORTS, sort))} />
      <div className="mb-5 flex items-end justify-between">
        <h1 className="text-5xl font-light">Game Library</h1>
        <p className="text-lg text-foreground/60">
          {list.length} of {c.games.length}
        </p>
      </div>
      <div className="mb-3 flex gap-2 overflow-x-auto pb-1" data-nav-row="">
        {FILTERS.map((f) => (
          <NavButton
            key={f.id}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn(chip, filter === f.id ? "bg-primary" : "bg-foreground/10")}
          >
            {f.label}
          </NavButton>
        ))}
        <NavButton
          onClick={() => setPlatform(cycle<GameSource | null>([null, ...platforms], platform))}
          className={cn(chip, platform ? "bg-primary" : "bg-foreground/10")}
        >
          Platform: {platform ? SOURCE_LABEL[platform] : "All"}
        </NavButton>
        {collections.length > 0 && (
          <NavButton
            onClick={() => setCollection(cycle<string | null>([null, ...collections], collection))}
            className={cn(chip, collection ? "bg-primary" : "bg-foreground/10")}
          >
            Collection: {collection ?? "All"}
          </NavButton>
        )}
        <NavButton onClick={() => setSort(cycle(SORTS, sort))} className={cn(chip, "bg-foreground/10")}>
          Sort: {SORT_LABEL[sort]}
        </NavButton>
        <NavButton onClick={() => setSearching(true)} className={cn(chip, query ? "bg-primary" : "bg-foreground/10")}>
          {query ? `Search: ${query}` : "Search"}
        </NavButton>
      </div>

      <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-16 pt-2">
        {list.length === 0 ? (
          <p className="pt-16 text-center text-xl text-foreground/60">
            {c.games.length === 0 ? "Your library is empty. Import games in Desktop Mode." : "No games match these filters."}
          </p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-4">
            {list.map((g, i) => {
              const title = titleOf(g, c.customs[g.id] ?? {});
              const secs = c.playtimes.get(g.id)?.total_seconds;
              return (
                <NavButton
                  key={g.id}
                  navDefault={i === 0}
                  aria-label={title}
                  onClick={() => c.openView({ type: "details", id: g.id })}
                  style={{ contentVisibility: "auto", containIntrinsicSize: "9.5rem 16rem" }}
                  className="scroll-my-8 rounded-xl p-1.5 text-left focus:bg-foreground/10"
                >
                  <span className="relative block aspect-square overflow-hidden rounded-lg bg-foreground/10">
                    <Art tile crop={{ x: c.customs[g.id]?.coverCropX, y: c.customs[g.id]?.coverCropY }} sources={artworkFor(g, c.customs[g.id] ?? {}).cover} alt="" className="h-full w-full object-cover">
                      <span className="grid h-full place-items-center p-3 text-center text-sm text-foreground/70">{title}</span>
                    </Art>
                    {g.favorite && <Star className="absolute right-2 top-2 h-4 w-4 fill-current drop-shadow" />}
                  </span>
                  <span className="mt-2 block truncate text-sm">{title}</span>
                  <span className="block truncate text-xs text-foreground/55">
                    {SOURCE_LABEL[getGameSource(g)]}
                    {secs ? ` · ${formatPlaytime(secs)}` : ""}
                  </span>
                </NavButton>
              );
            })}
          </div>
        )}
      </div>
      <Hints
        className="absolute bottom-[2.5vh] right-[5vw]"
        items={[
          { action: "triangle", label: "Search" },
          { action: "square", label: "Sort" },
          { action: "back", label: "Back" },
        ]}
      />
      {searching && (
        <TextPrompt
          title="Search library"
          initial={query}
          live={setQuery}
          onSubmit={(v) => {
            setQuery(v);
            setSearching(false);
          }}
          onClose={() => setSearching(false)}
        />
      )}
    </FocusScope>
  );
};

const LibraryActions = ({ onSearch, onSort }: { onSearch: () => void; onSort: () => void }) => {
  useAction("triangle", onSearch);
  useAction("square", onSort);
  return null;
};
