import { cacheArtwork, coverCandidates, type CoverCandidate } from "../artwork";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { searchRawg } from "@/lib/rawg";
import { useConsole, setCustomization } from "../ConsoleContext";
import { FocusScope, NavButton } from "../Focus";
import { AUDIO_ACCEPT, IMAGE_ACCEPT, canPlayAudio, deleteFile, resolveMediaUrl, storeFile, type Soundtrack } from "../customization";
import { artworkFor, titleOf, updateLibraryGame } from "../data";
import { autoThemeOf, nextTheme, ostApi, useOstEntries, useOstProgress } from "../autoOst";
import { useConsoleSettings } from "../settings";
import { GameSplashImage } from "@/components/GameSplashImage";
import { SPLASH_ACCEPT, SPLASH_FITS, SPLASH_MAX_SECONDS, canDetectSplash, detectSplash, ensureDetectedSplash, nextFit, removeSplash, saveSplashFile, splashOf, updateSplash } from "@/lib/game-splash";
import { ActionRow, Art, InfoRow, SectionTitle, StepperRow, TextPrompt, ToggleRow, Unavailable } from "../ui";

const EMPTY_TRACK: Soundtrack = { src: "", start: 0, volume: 0.8, loop: true, alternates: [] };
const describe = (ref?: string, label?: string) =>
  !ref ? "Automatic" : ref.startsWith("file:") ? (label ?? "Uploaded file") : ref.replace(/^https?:\/\//, "").slice(0, 34);

const COVER_LABEL: Record<CoverCandidate["quality"], string> = { clean: "Recommended", plain: "Plain", unchecked: "Not checked", rejected: "Not recommended" };

type Prompt = { title: string; initial: string; placeholder?: string; apply: (v: string) => void };

export const Customize = ({ id }: { id: string }) => {
  const c = useConsole();
  const game = c.games.find((g) => g.id === id);
  const custom = c.customs[id] ?? {};
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [artVersion, setArtVersion] = useState(0);
  const [refreshingArt, setRefreshingArt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [covers, setCovers] = useState<CoverCandidate[] | "loading" | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileTarget = useRef<{ accept: string; apply: (ref: string, name: string) => void; audio?: boolean; handle?: (file: File) => void } | null>(null);
  const [detecting, setDetecting] = useState(false);
  // A splash image sitting in the game folder is picked up once, unless the owner removed one before.
  useEffect(() => {
    if (game) void ensureDetectedSplash(game);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const track = custom.soundtrack ?? EMPTY_TRACK;
  const settings = useConsoleSettings();
  const ost = useOstEntries();
  const scan = useOstProgress();
  const [finding, setFinding] = useState(false);
  const autoOn = custom.autoSoundtrack !== false;
  const entry = ost[id];
  const auto = autoOn && settings.autoSoundtracks ? autoThemeOf(id, ost) : null;
  const canAuto = !!ostApi();
  /** What the preview button plays: the manual soundtrack, else the automatic one. */
  const previewSrc = track.src || auto?.url || "";
  const autoStatus = !canAuto
    ? "Needs the desktop app"
    : !settings.autoSoundtracks
      ? "Turned off in Settings"
      : !autoOn
        ? "Off for this game"
        : auto
          ? auto.name
          : scan.running && (!entry || scan.current === game?.title)
            ? "Searching…"
            : entry?.status === "error"
              ? "Source unavailable — will retry"
              : entry
                ? "No confident match"
                : "Waiting to be scanned";

  const stopPreview = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPreviewing(false);
    c.holdMusic(false);
  };
  useEffect(() => () => {
    audioRef.current?.pause();
    c.holdMusic(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = track.volume;
  }, [track.volume]);

  if (!game) return null;
  const art = artworkFor(game, custom);
  const set = (patch: Parameters<typeof setCustomization>[1]) => setCustomization(id, patch);
  const setTrack = (patch: Partial<Soundtrack>) => set({ soundtrack: { ...track, ...patch } });

  const pickFile = (accept: string, apply: (ref: string, name: string) => void, audio = false) => {
    fileTarget.current = { accept, apply, audio };
    if (fileRef.current) {
      fileRef.current.accept = accept;
      fileRef.current.value = "";
      fileRef.current.click();
    }
  };
  const onFile = async (file?: File) => {
    const target = fileTarget.current;
    if (!file || !target) return;
    if (target.handle) return target.handle(file);
    if (target.audio && !canPlayAudio(file)) {
      toast.error("This audio format can't be played here", { description: "Try MP3, WAV, OGG or FLAC." });
      return;
    }
    try {
      const ref = await storeFile(id, target.audio ? "audio" : "image", file);
      if ((target.apply(ref, file.name) as unknown) === false) await deleteFile(ref);
    } catch {
      toast.error("Couldn't save that file");
    }
  };

  const preview = async () => {
    if (previewing) return stopPreview();
    if (!previewSrc) return;
    try {
      c.holdMusic(true);
      const el = new Audio(await resolveMediaUrl(previewSrc));
      el.volume = track.volume;
      el.loop = track.loop;
      if (track.src) el.addEventListener("loadedmetadata", () => (el.currentTime = track.start), { once: true });
      el.addEventListener("ended", stopPreview);
      audioRef.current = el;
      await el.play();
      setPreviewing(true);
    } catch {
      stopPreview();
      toast.error("This soundtrack could not be played");
    }
  };

  const autoFill = async () => {
    setBusy(true);
    try {
      const [top] = await searchRawg(game.title, 1);
      if (!top) return void toast("No match found for this game");
      updateLibraryGame(id, {
        cover: game.cover ?? top.cover,
        genre: game.genre ?? top.genre,
        developer: game.developer ?? top.developer,
        description: game.description ?? top.description,
      });
      toast.success("Artwork and details updated");
    } catch {
      toast.error("Couldn't look this game up");
    } finally {
      setBusy(false);
    }
  };

  const imageRows = (label: string, key: "cover" | "background" | "logo") => (
    <div className="grid grid-cols-[1fr_auto_auto] gap-2" data-nav-row="">
      <ActionRow
        label={label}
        value={describe(custom[key])}
        onClick={() =>
          setPrompt({ title: `${label} image address`, initial: custom[key]?.startsWith("file:") ? "" : (custom[key] ?? ""), placeholder: "https://", apply: (v) => set({ [key]: v }) })
        }
      />
      <NavButton className="rounded-lg bg-foreground/10 px-5 text-base focus:bg-foreground focus:text-background" onClick={() => pickFile(IMAGE_ACCEPT, (ref) => set({ [key]: ref }))}>
        Upload
      </NavButton>
      <NavButton
        disabled={!custom[key]}
        className="rounded-lg bg-foreground/10 px-5 text-base focus:bg-foreground focus:text-background"
        onClick={() => {
          if (set({ [key]: undefined })) void deleteFile(custom[key]);
        }}
      >
        Reset
      </NavButton>
    </div>
  );

  const splash = splashOf(custom);
  const pickSplash = () => {
    fileTarget.current = {
      accept: SPLASH_ACCEPT,
      apply: () => undefined,
      handle: (file) => void saveSplashFile(id, file).then((res) => (res.ok ? toast.success("Splash screen updated") : toast.error("Splash not changed", { description: res.error }))),
    };
    if (fileRef.current) {
      fileRef.current.accept = SPLASH_ACCEPT;
      fileRef.current.value = "";
      fileRef.current.click();
    }
  };
  const findSplash = () => {
    setDetecting(true);
    void detectSplash(game)
      .then((res) => {
        if (res === "applied") toast.success("Splash image found and copied", { description: "The file in the game folder is unchanged." });
        else if (res === "none") toast("No splash image was found in this game's folder");
        else toast.error("The game folder could not be searched");
      })
      .finally(() => setDetecting(false));
  };

  const exeGame = !!game.path && /\.exe$/i.test(game.path);

  return (
    <FocusScope
      onBack={() => {
        stopPreview();
        c.closeView();
      }}
      className="console-fade-in-fast absolute inset-0 z-40 grid grid-cols-[minmax(0,1fr)_26rem] gap-10 bg-background/85 px-[5vw] py-[6vh] backdrop-blur-2xl"
    >
      <input ref={fileRef} type="file" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
      <div className="min-h-0 space-y-2 overflow-y-auto pr-3">
        <h1 className="mb-5 text-4xl font-light">Customise {titleOf(game, custom)}</h1>

        <SectionTitle>Appearance</SectionTitle>
        <ActionRow
          navDefault
          label="Display name"
          value={custom.displayName || game.title}
          onClick={() => setPrompt({ title: "Display name", initial: custom.displayName ?? game.title, apply: (v) => set({ displayName: v === game.title ? undefined : v }) })}
        />
        {imageRows("Cover artwork", "cover")}
        <ActionRow
          label="Choose cover from SteamGridDB"
          hint="Shows every square cover found for this game. Your choice is kept until you reset it."
          value={covers === "loading" ? "Searching…" : Array.isArray(covers) ? `${covers.length} found` : undefined}
          disabled={covers === "loading"}
          onClick={() => {
            setCovers("loading");
            void coverCandidates(game).then((list) => {
              setCovers(list ?? null);
              if (!list) toast("Covers couldn't be loaded. Sign in and check your connection.");
              else if (!list.length) toast("No square covers were found for this game.");
            });
          }}
        />
        {Array.isArray(covers) && covers.length > 0 && (
          <div className="flex gap-4 overflow-x-auto p-2" data-nav-row="">
            {covers.map((cover) => (
              <NavButton
                key={cover.url}
                aria-label={`Use this ${cover.size} pixel cover${cover.quality === "rejected" ? ", not recommended" : ""}`}
                aria-pressed={custom.cover === cover.url}
                onClick={() => {
                  set({ cover: cover.url, coverCropX: undefined, coverCropY: undefined });
                  toast.success("Cover updated");
                }}
                className={cn("w-36 shrink-0 overflow-hidden rounded-xl bg-foreground/10 text-left", custom.cover === cover.url && "ring-2 ring-primary")}
              >
                <img src={cover.thumb} alt="" loading="lazy" draggable={false} className="aspect-square w-full object-cover" />
                <span className="block px-3 py-2 text-xs text-foreground/70">
                  {cover.size}px · {COVER_LABEL[cover.quality]}
                </span>
              </NavButton>
            ))}
          </div>
        )}
        <StepperRow label="Cover crop horizontal" display={`${custom.coverCropX ?? 50}%`} onStep={d => set({ coverCropX: Math.max(0, Math.min(100, (custom.coverCropX ?? 50) + d * 10)) })} />
        <StepperRow label="Cover crop vertical" display={`${custom.coverCropY ?? 50}%`} onStep={d => set({ coverCropY: Math.max(0, Math.min(100, (custom.coverCropY ?? 50) + d * 10)) })} />
        {imageRows("Fullscreen background", "background")}
        {imageRows("Transparent logo", "logo")}
        <ActionRow label="Refresh official artwork" hint="Refreshes only the local Steam cache. Your overrides and original files stay unchanged." disabled={refreshingArt || !game.steamAppId || !window.rubix?.console?.artworkGet} value={refreshingArt ? "Refreshing…" : undefined} onClick={() => {
          setRefreshingArt(true);
          const candidates = artworkFor(game, {}).background.concat(artworkFor(game, {}).cover, artworkFor(game, {}).logo);
          void Promise.all([...new Set(candidates)].map(url => cacheArtwork(url, true))).then(results => {
            setArtVersion(v => v + 1);
            if (!results.some(Boolean)) toast("No official artwork could be retrieved. Existing artwork is unchanged.");
          }).finally(() => setRefreshingArt(false));
        }} />
        {game.steamAppId && <div className="py-3"><p className="mb-3 text-sm text-foreground/55">Official alternatives — selecting one replaces only the cover reference, never deletes your uploaded file.</p><div data-nav-row="" className="flex gap-4 p-2">{artworkFor(game, {}).cover.filter(url => url.includes("steamstatic.com")).map((url, i) => <NavButton key={url} aria-label={`Use Steam artwork ${i + 1}`} className="w-28 overflow-hidden rounded-lg bg-foreground/10" onClick={() => set({ cover: url })}><span className="block h-28"><Art key={artVersion} tile sources={[url]} alt="" className="h-full w-full object-cover" /></span></NavButton>)}</div></div>}
        <ActionRow label="Fill in missing artwork and details" hint="Looks the game up in the launcher's game database" disabled={busy} onClick={() => void autoFill()} />

        <div className="pt-4">
          <SectionTitle>Splash screen</SectionTitle>
        </div>
        <div className="grid grid-cols-[1fr_auto_auto] gap-2" data-nav-row="">
          <ActionRow
            label="Splash image"
            hint="PNG, JPG or WebP. Shown full screen from Play until the game window is ready."
            value={splash ? `${splash.name ?? "Uploaded image"}${splash.detected ? " · from game folder" : ""}` : "None"}
            onClick={pickSplash}
          />
          <NavButton className="rounded-lg bg-foreground/10 px-5 text-base focus:bg-foreground focus:text-background" onClick={pickSplash}>
            {splash ? "Replace" : "Choose"}
          </NavButton>
          <NavButton
            disabled={!splash}
            className="rounded-lg bg-foreground/10 px-5 text-base focus:bg-foreground focus:text-background"
            onClick={() => void removeSplash(id).then((ok) => ok && toast("Splash screen removed"))}
          >
            Remove
          </NavButton>
        </div>
        <ActionRow
          label="Find in game folder"
          hint="Looks for a splash image such as xbs_splash.png beside the game. The game's files are only read, never changed."
          value={detecting ? "Searching…" : undefined}
          disabled={detecting || !canDetectSplash(game)}
          onClick={findSplash}
        />
        {!canDetectSplash(game) && (
          <Unavailable>
            {window.rubix?.console?.splashDetect
              ? "This game is started by another launcher, so Rubix does not know its folder. Choose an image yourself instead."
              : "Searching the game folder needs the Rubix desktop app on Windows. You can still choose an image yourself."}
          </Unavailable>
        )}
        <StepperRow
          label="Scaling"
          hint={splash ? SPLASH_FITS.find((f) => f.value === splash.fit)?.hint : undefined}
          display={splash ? SPLASH_FITS.find((f) => f.value === splash.fit)!.label : "Fill"}
          disabled={!splash}
          onStep={(d) => splash && updateSplash(id, { fit: nextFit(splash.fit, d) })}
        />
        <ToggleRow label="Loading indicator" hint="A thin moving line along the bottom edge" value={!!splash?.indicator} disabled={!splash} onChange={(v) => updateSplash(id, { indicator: v })} />
        <StepperRow
          label="Minimum display time"
          hint="The splash stays at least this long, even if the game is ready sooner"
          display={`${splash?.minSeconds ?? 2}s`}
          disabled={!splash}
          onStep={(d) => splash && updateSplash(id, { minSeconds: Math.min(SPLASH_MAX_SECONDS, Math.max(0, splash.minSeconds + d)) })}
        />

        <div className="pt-4">
          <SectionTitle>Soundtrack</SectionTitle>
        </div>
        <ToggleRow
          label="Automatic soundtrack"
          hint="Finds this game's theme on KHInsider and plays it when the game is highlighted"
          value={autoOn}
          onChange={(v) => {
            stopPreview();
            set({ autoSoundtrack: v ? undefined : false });
          }}
        />
        <InfoRow label="Detected track" value={track.src && auto ? `${auto.name} (replaced by your own)` : autoStatus} />
        {auto && <InfoRow label="Album" value={`${auto.album} · ${auto.score}% match`} />}
        <ActionRow
          label="Find another theme"
          hint={entry?.candidates.length ? `${entry.candidates.length} possible tracks found` : undefined}
          value={finding ? "Looking…" : undefined}
          disabled={finding || !canAuto || !autoOn || !settings.autoSoundtracks || !!track.src || (entry?.candidates.length ?? 0) < 2}
          onClick={() => {
            stopPreview();
            setFinding(true);
            void nextTheme(id)
              .then((ok) => !ok && toast("No other playable theme was found"))
              .finally(() => setFinding(false));
          }}
        />
        {!canAuto && <Unavailable>Automatic soundtracks are looked up by the Rubix desktop app (1.9.0 or newer). In the browser only a soundtrack you set yourself plays.</Unavailable>}
        <div className="grid grid-cols-[1fr_auto_auto] gap-2" data-nav-row="">
          <ActionRow
            label="Manual override"
            hint="Use audio you own or are authorised to use"
            value={track.src ? describe(track.src, track.label) : auto ? "Automatic" : "Rubix ambience"}
            onClick={() =>
              setPrompt({ title: "Soundtrack address (MP3, WAV, OGG or FLAC)", initial: track.src.startsWith("file:") ? "" : track.src, placeholder: "https://", apply: (v) => setTrack({ src: v, label: undefined }) })
            }
          />
          <NavButton className="rounded-lg bg-foreground/10 px-5 text-base focus:bg-foreground focus:text-background" onClick={() => pickFile(AUDIO_ACCEPT, (ref, name) => setTrack({ src: ref, label: name }), true)}>
            Upload
          </NavButton>
          <NavButton
            disabled={!track.src}
            className="rounded-lg bg-foreground/10 px-5 text-base focus:bg-foreground focus:text-background"
            onClick={() => {
              stopPreview();
              if (!set({ soundtrack: undefined })) return;
              void deleteFile(track.src);
              track.alternates.forEach((a) => void deleteFile(a.src));
            }}
          >
            Reset to automatic
          </NavButton>
        </div>
        <StepperRow label="Start position" display={`${track.start}s`} disabled={!track.src} onStep={(d) => setTrack({ start: Math.max(0, track.start + d * 5) })} />
        <StepperRow label="Soundtrack volume" display={`${Math.round(track.volume * 100)}%`} disabled={!track.src} onStep={(d) => setTrack({ volume: Math.min(1, Math.max(0.1, +(track.volume + d * 0.1).toFixed(2))) })} />
        <ToggleRow label="Loop" value={track.loop} disabled={!track.src} onChange={(v) => setTrack({ loop: v })} />
        {track.alternates.map((a, i) => (
          <ActionRow
            key={a.src}
            label={`Alternative track ${i + 1}`}
            value={`${describe(a.src, a.label)} · remove`}
            onClick={() => {
              if (setTrack({ alternates: track.alternates.filter((x) => x !== a) })) void deleteFile(a.src);
            }}
          />
        ))}
        <div className="grid grid-cols-2 gap-2" data-nav-row="">
          <ActionRow
            label="Add alternative from address"
            disabled={!track.src}
            onClick={() => setPrompt({ title: "Alternative track address", initial: "", placeholder: "https://", apply: (v) => v && setTrack({ alternates: [...track.alternates, { src: v }] }) })}
          />
          <ActionRow label="Upload alternative" disabled={!track.src} onClick={() => pickFile(AUDIO_ACCEPT, (ref, name) => setTrack({ alternates: [...track.alternates, { src: ref, label: name }] }), true)} />
        </div>

        <div className="pt-4">
          <SectionTitle>Library</SectionTitle>
        </div>
        <ToggleRow label="Favourite" value={!!game.favorite} onChange={() => c.toggleFavorite(game)} />
        <ToggleRow label="Show on home" value={!custom.hidden} onChange={(v) => set({ hidden: !v })} />
        <ToggleRow label="Pin to the front of home" value={!!custom.pinned} onChange={(v) => set({ pinned: v })} />
        {exeGame && window.rubix?.console ? (
          <ActionRow label="Launch arguments" value={custom.launchArgs || "None"} onClick={() => setPrompt({ title: "Launch arguments", initial: custom.launchArgs ?? "", placeholder: "-windowed -novid", apply: (v) => set({ launchArgs: v }) })} />
        ) : (
          <Unavailable>
            Launch arguments work for games started from a local .exe in the Rubix desktop app. This game is started
            by its own launcher{window.rubix?.console ? "" : " or you are in the browser"}.
          </Unavailable>
        )}
      </div>

      <aside key={artVersion} className="flex min-h-0 flex-col">
        <SectionTitle>Live preview</SectionTitle>
        <div className="relative aspect-video overflow-hidden rounded-xl bg-foreground/10">
          <Art slot="background" sources={art.background} alt="" eager className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-transparent" />
          <div className="absolute bottom-3 left-4 right-4">
            <Art slot="logo" sources={art.logo} alt="" eager className="max-h-14 max-w-[60%] object-contain object-left">
              <p className="truncate text-2xl font-light">{titleOf(game, custom)}</p>
            </Art>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-4">
          <span className="h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-foreground/10">
            <Art tile crop={{ x: custom.coverCropX, y: custom.coverCropY }} sources={art.cover} alt="" eager className="h-full w-full object-cover" />
          </span>
          <NavButton
            disabled={!previewSrc}
            onClick={() => void preview()}
            className={cn("flex flex-1 items-center justify-center gap-2 rounded-full bg-foreground/15 py-4 text-lg focus:bg-foreground focus:text-background")}
          >
            {previewing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            {previewing ? "Stop preview" : "Preview soundtrack"}
          </NavButton>
        </div>
        {splash && (
          <div className="mt-5">
            <SectionTitle>Splash preview</SectionTitle>
            <div className="relative aspect-video overflow-hidden rounded-xl bg-foreground/10" data-testid="splash-preview">
              <GameSplashImage splash={splash} />
            </div>
          </div>
        )}
        <p className="mt-4 text-sm text-foreground/55">
          Changes save as you make them. Uploads open your computer's file picker.
        </p>
      </aside>

      {prompt && (
        <TextPrompt
          title={prompt.title}
          initial={prompt.initial}
          placeholder={prompt.placeholder}
          onClose={() => setPrompt(null)}
          onSubmit={(v) => {
            prompt.apply(v);
            setPrompt(null);
          }}
        />
      )}
    </FocusScope>
  );
};
