import { useMemo, useState } from "react";
import { Search as SearchIcon } from "lucide-react";
import { getGameSource } from "@/lib/game-types";
import { useConsole } from "../ConsoleContext";
import { NavButton } from "../Focus";
import { SOURCE_LABEL, artworkFor, titleOf } from "../data";
import { Art, TextPrompt } from "../ui";

export const Search = () => {
  const c = useConsole();
  const [query, setQuery] = useState("");
  const [typing, setTyping] = useState(false);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return c.games.filter((g) => titleOf(g, c.customs[g.id] ?? {}).toLowerCase().includes(q)).slice(0, 24);
  }, [query, c.games, c.customs]);

  return (
    <div className="flex h-full flex-col px-[5vw] pt-6">
      <NavButton
        navDefault
        onClick={() => setTyping(true)}
        className="flex w-full max-w-3xl items-center gap-4 rounded-full bg-foreground/10 px-8 py-5 text-left text-2xl focus:bg-foreground/20"
      >
        <SearchIcon className="h-6 w-6 text-foreground/60" />
        <span className={query ? "" : "text-foreground/45"}>{query || "Search your games"}</span>
      </NavButton>
      <div className="mt-8 min-h-0 flex-1 overflow-y-auto pb-12">
        {query && results.length === 0 && <p className="text-xl text-foreground/60">No games match “{query}”.</p>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-4 p-2">
          {results.map((g) => {
            const title = titleOf(g, c.customs[g.id] ?? {});
            return (
              <NavButton key={g.id} aria-label={title} onClick={() => c.openView({ type: "details", id: g.id })} className="rounded-xl p-1.5 text-left focus:bg-foreground/10">
                <span className="block aspect-square overflow-hidden rounded-lg bg-foreground/10">
                  <Art tile crop={{ x: c.customs[g.id]?.coverCropX, y: c.customs[g.id]?.coverCropY }} sources={artworkFor(g, c.customs[g.id] ?? {}).cover} alt="" className="h-full w-full object-cover">
                    <span className="grid h-full place-items-center p-3 text-center text-sm">{title}</span>
                  </Art>
                </span>
                <span className="mt-2 block truncate text-sm">{title}</span>
                <span className="block text-xs text-foreground/55">{SOURCE_LABEL[getGameSource(g)]}</span>
              </NavButton>
            );
          })}
        </div>
      </div>
      {typing && (
        <TextPrompt
          title="Search your games"
          initial={query}
          live={setQuery}
          onClose={() => setTyping(false)}
          onSubmit={(v) => {
            setQuery(v);
            setTyping(false);
          }}
        />
      )}
    </div>
  );
};
