import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Disc3, ListMusic, Music2, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import spotifyIcon from "@/assets/spotify-icon.png";
import { cn } from "@/lib/utils";
import { startSpotifyOAuth } from "@/lib/spotify";
import { useConsole } from "../ConsoleContext";
import { NavButton } from "../Focus";
import { timeAgo, usePlayerHistory } from "../data";
import { SectionTitle, Unavailable, glass } from "../ui";

import { PlayerControls } from "./PlayerControls";

type Tile = "now" | "player" | "spotify";

export const openSpotifyApp = () => {
  if (window.rubix?.isElectron) void window.rubix.launchGame("spotify://");
  else window.open("https://open.spotify.com", "_blank");
};

export const useSpotifyControls = () => {
  const { spotify } = useConsole();
  return (action: "play" | "pause" | "next" | "previous") =>
    spotify.control({ action }).catch((e: Error) =>
      toast.error("Spotify didn't respond", { description: e.message }),
    );
};

export const Media = () => {
  const c = useConsole();
  const [tile, setTile] = useState<Tile>("now");
  const { data: history, isError } = usePlayerHistory(c.userId);
  const control = useSpotifyControls();
  const track = c.spotify.track;

  const albums = useMemo(() => {
    const seen = new Map<string, { album: string; artist: string }>();
    (history ?? []).forEach((h) => h.album && !seen.has(h.album) && seen.set(h.album, { album: h.album, artist: h.artist }));
    return Array.from(seen.values()).slice(0, 10);
  }, [history]);

  const tiles: { id: Tile; label: string; icon: React.ReactNode }[] = [
    { id: "now", label: "Now Playing", icon: <Disc3 className="h-[40%] w-[40%]" /> },
    { id: "player", label: "Rubix Player", icon: <Music2 className="h-[40%] w-[40%]" /> },
    { id: "spotify", label: "Spotify", icon: <img src={spotifyIcon} alt="" className="h-10 w-10 object-contain" /> },
  ];
  const round = "grid h-14 w-14 place-items-center rounded-full bg-foreground/15 focus:bg-foreground focus:text-background";

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start gap-3 pl-[5vw] pt-2" data-nav-row="" style={{ height: "10.8rem", paddingTop: "0.3rem" }}>
        {tiles.map((t, i) => (
          <NavButton
            key={t.id}
            navDefault={i === 0}
            aria-label={t.label}
            onFocus={() => setTile(t.id)}
            onClick={() => (t.id === "spotify" ? openSpotifyApp() : setTile(t.id))}
            style={{ width: tile === t.id ? "10rem" : "6rem", height: tile === t.id ? "10rem" : "6rem" }}
            className={cn(
              "grid shrink-0 place-items-center overflow-hidden rounded-xl bg-foreground/10 transition-[width,height,opacity] duration-200",
              tile === t.id ? "opacity-100" : "opacity-70",
            )}
          >
            {t.id === "now" && track?.album_art ? <img src={track.album_art} alt="" className="h-full w-full object-cover" /> : t.icon}
          </NavButton>
        ))}
      </div>
      <p className="pl-[5vw] pt-3 text-xl font-medium">{tiles.find((t) => t.id === tile)?.label}</p>

      <div className="min-h-0 flex-1 overflow-y-auto px-[5vw] pb-12 pt-8">
        {tile === "now" &&
          (track ? (
            <div className="flex items-center gap-8">
              {track.album_art && <img src={track.album_art} alt="" className="h-56 w-56 rounded-xl object-cover shadow-2xl" />}
              <div className="min-w-0">
                <p className="text-sm uppercase tracking-[0.2em] text-primary">{track.is_playing ? "Playing on Spotify" : "Paused on Spotify"}</p>
                <h1 className="mt-2 truncate text-5xl font-light">{track.name}</h1>
                <p className="mt-2 truncate text-2xl text-foreground/70">{track.artists}</p>
                {!!track.duration_ms && (
                  <div className="mt-6 h-1 w-96 max-w-full overflow-hidden rounded-full bg-foreground/20">
                    <div className="h-full bg-foreground" style={{ width: `${Math.min(100, ((track.progress_ms ?? 0) / track.duration_ms) * 100)}%` }} />
                  </div>
                )}
                <div className="mt-6 flex gap-3" data-nav-row="">
                  <NavButton aria-label="Previous track" className={round} onClick={() => void control("previous")}>
                    <SkipBack className="h-6 w-6" />
                  </NavButton>
                  <NavButton aria-label={track.is_playing ? "Pause" : "Play"} className={round} onClick={() => void control(track.is_playing ? "pause" : "play")}>
                    {track.is_playing ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6" />}
                  </NavButton>
                  <NavButton aria-label="Next track" className={round} onClick={() => void control("next")}>
                    <SkipForward className="h-6 w-6" />
                  </NavButton>
                </div>
              </div>
            </div>
          ) : c.spotify.connected ? (
            <Unavailable>Nothing is playing on Spotify. Start music on any device and it appears here.</Unavailable>
          ) : (
            <div className="max-w-2xl space-y-4">
              <Unavailable>Connect Spotify to see and control what's playing from Console Mode.</Unavailable>
              <NavButton
                className="rounded-full bg-foreground/15 px-10 py-4 text-lg focus:bg-foreground focus:text-background"
                onClick={() =>
                  startSpotifyOAuth(window.location.href).then(
                    (url) => (window.location.href = url),
                    () => toast.error("Couldn't start the Spotify connection"),
                  )
                }
              >
                Connect Spotify
              </NavButton>
            </div>
          ))}

        {tile === "player" && (
          <div className="grid max-w-6xl grid-cols-2 gap-12">
            <section className="col-span-2 max-w-3xl"><PlayerControls /></section>
            <section>
              <SectionTitle>Recently played</SectionTitle>
              {isError ? (
                <Unavailable>Rubix Player history couldn't be loaded.</Unavailable>
              ) : history?.length ? (
                <ul className="space-y-1">
                  {history.slice(0, 12).map((h) => (
                    <li key={h.event_id} className={cn("flex items-center gap-4 rounded-lg px-4 py-3", glass)}>
                      <ListMusic className="h-5 w-5 shrink-0 text-foreground/50" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-lg">{h.title}</span>
                        <span className="block truncate text-sm text-foreground/60">{h.artist}</span>
                      </span>
                      <span className="shrink-0 text-sm text-foreground/50">{timeAgo(h.started_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Unavailable>No listening history yet. Tracks you play in Rubix Player with this account show up here.</Unavailable>
              )}
            </section>
            <section>
              <SectionTitle>Albums</SectionTitle>
              {albums.length ? (
                <ul className="grid grid-cols-2 gap-3">
                  {albums.map((a) => (
                    <li key={a.album} className={cn("rounded-lg p-4", glass)}>
                      <p className="truncate text-lg">{a.album}</p>
                      <p className="truncate text-sm text-foreground/60">{a.artist}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <Unavailable>Albums from your Rubix Player history appear here.</Unavailable>
              )}
            </section>
          </div>
        )}

        {tile === "spotify" && (
          <div className="max-w-2xl space-y-4">
            <h1 className="text-5xl font-light">Spotify</h1>
            <p className="text-xl text-foreground/70">
              {c.spotify.connected ? "Your Spotify account is connected." : "Spotify isn't connected to this Rubix account."}
            </p>
            <NavButton className="rounded-full bg-foreground/15 px-12 py-4 text-xl font-semibold focus:bg-foreground focus:text-background" onClick={openSpotifyApp}>
              Open Spotify
            </NavButton>
          </div>
        )}
      </div>
    </div>
  );
};
