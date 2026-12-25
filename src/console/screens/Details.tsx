import { useMemo } from "react";
import { Award, Download, Play, RotateCcw, Settings2, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { getGameSource } from "@/lib/game-types";
import { formatPlaytime } from "@/hooks/useGamePlaytimes";
import { useGameUserData } from "@/hooks/useGameUserData";
import { useConsole } from "../ConsoleContext";
import { FocusScope, Hints, NavButton } from "../Focus";
import { SOURCE_LABEL, artworkFor, timeAgo, titleOf, useStamps } from "../data";
import { Art, SectionTitle } from "../ui";
import { STATUS_TEXT, primaryLabel, usePrimaryAction } from "./Home";
import { useOnlineFriends } from "./WelcomeHub";

export const Details = ({ id }: { id: string }) => {
  const c = useConsole();
  const game = c.games.find((g) => g.id === id) ?? null;
  const primary = usePrimaryAction();
  const { shots } = useGameUserData(game);
  const { data: stamps } = useStamps(c.userId);
  const { online } = useOnlineFriends();
  const custom = c.customs[id] ?? {};
  const title = game ? titleOf(game, custom) : "";
  const playing = useMemo(
    () => (game ? online.filter((f) => f.presence?.game && [game.title, title].includes(f.presence.game)) : []),
    [online, game, title],
  );

  if (!game) {
    return (
      <FocusScope onBack={c.closeView} className="absolute inset-0 z-30 grid place-items-center">
        <NavButton navDefault onClick={c.closeView} className="rounded-full bg-foreground/15 px-10 py-4 text-xl">
          This game is no longer in your library — go back
        </NavButton>
      </FocusScope>
    );
  }

  const art = artworkFor(game, custom);
  const status = c.status(game);
  const playtime = c.playtimes.get(game.id);
  const earned = (stamps ?? []).filter((s) => s.game_key === game.id);
  const pill = "flex items-center gap-3 rounded-full bg-foreground/15 px-8 py-4 text-lg backdrop-blur-md focus:bg-foreground focus:text-background";

  return (
    <FocusScope onBack={c.closeView} className="console-fade-in-fast absolute inset-0 z-30 overflow-y-auto">
      {/* Keeps the hub readable over any artwork without hiding it. */}
      <div className="pointer-events-none fixed inset-0 bg-gradient-to-r from-background/95 via-background/70 to-background/15" aria-hidden="true" />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-background to-transparent" aria-hidden="true" />
      <div className="relative max-w-[62vw] px-[5vw] pb-24 pt-[14vh]">
        <Art slot="logo" sources={art.logo} alt={title} eager className="mb-7 max-h-40 w-full max-w-[30rem] object-contain object-left drop-shadow-[0_0.25rem_1.5rem_hsl(var(--background)/0.8)]">
          <h1 className="mb-5 text-7xl font-light leading-tight">{title}</h1>
        </Art>
        <p className="mb-3 text-sm font-medium uppercase tracking-[0.2em] text-foreground/60">
          {[game.developer, game.genre, SOURCE_LABEL[getGameSource(game)]].filter(Boolean).join("  ·  ")}
        </p>
        {game.description && <p className="mb-8 max-w-3xl text-xl leading-relaxed text-foreground/85">{game.description}</p>}

        <div className="mb-10 flex flex-wrap gap-4" data-nav-row="">
          <NavButton navDefault onClick={() => primary(game)} className={cn(pill, "px-16 text-xl font-semibold")}>
            {status === "not-installed" ? <Download className="h-5 w-5" /> : status === "running" ? <RotateCcw className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />}
            {primaryLabel(status)}
          </NavButton>
          <NavButton onClick={() => c.toggleFavorite(game)} className={pill}>
            <Star className={cn("h-5 w-5", game.favorite && "fill-current")} />
            {game.favorite ? "Favourite" : "Add to favourites"}
          </NavButton>
          <NavButton onClick={() => c.openView({ type: "customize", id: game.id })} className={pill}>
            <Settings2 className="h-5 w-5" />
            Customise & launch options
          </NavButton>
        </div>

        <dl className="mb-12 flex divide-x divide-foreground/15">
          {[
            ["Playtime", playtime ? formatPlaytime(playtime.total_seconds) : "Not played yet"],
            ["Last played", timeAgo(game.lastPlayedAt)],
            ["Times launched", String(playtime?.launch_count ?? game.playCount ?? 0)],
            ["Status", STATUS_TEXT[status]],
          ].map(([label, value]) => (
            <div key={label} className="px-8 first:pl-0">
              <dt className="text-xs font-medium uppercase tracking-[0.2em] text-foreground/55">{label}</dt>
              <dd className={cn("mt-2 text-2xl font-light", label === "Status" && status === "running" && "text-primary")}>{value}</dd>
            </div>
          ))}
        </dl>

        <div className="grid grid-cols-2 gap-12">
          <section>
            <SectionTitle>Passport stamps</SectionTitle>
            {earned.length ? (
              <ul className="space-y-4">
                {earned.map((s) => (
                  <li key={s.id} className="flex items-center gap-4 text-lg">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary/25 text-primary ring-1 ring-primary/40"><Award className="h-5 w-5" /></span>
                    <span className="min-w-0">
                      <span className="block truncate">{s.stamp!.name}</span>
                      <span className="block truncate text-sm text-foreground/55">{s.stamp!.description}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-lg text-foreground/60">No stamps earned in this game yet.</p>
            )}
          </section>
          <section>
            <SectionTitle>Friends playing</SectionTitle>
            {playing.length ? (
              <ul className="space-y-2 text-lg">
                {playing.map((f) => (
                  <li key={f.profile.user_id}>{f.profile.display_name || f.profile.username}</li>
                ))}
              </ul>
            ) : (
              <p className="text-lg text-foreground/60">None of your friends are in this game right now.</p>
            )}
          </section>
        </div>

        <section className="mt-12">
          <SectionTitle>Screenshots</SectionTitle>
          {shots.length ? (
            <div className="-mx-2 flex gap-4 overflow-x-auto p-2" data-nav-row="">
              {shots.map((s) => (
                <NavButton
                  key={s.id}
                  aria-label={s.caption || "Screenshot"}
                  onClick={() => window.open(s.url, "_blank")}
                  className="h-44 w-80 shrink-0 overflow-hidden rounded-xl"
                >
                  <img src={s.url} alt={s.caption ?? ""} loading="lazy" className="h-full w-full object-cover" />
                </NavButton>
              ))}
            </div>
          ) : (
            <p className="text-lg text-foreground/60">Screenshots you capture in this game appear here.</p>
          )}
        </section>
      </div>
      <Hints className="fixed bottom-[2.5vh] right-[5vw]" items={[{ action: "back", label: "Back" }]} />
    </FocusScope>
  );
};
