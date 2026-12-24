// Central theme-music manager for Console Mode.
// One track is ever "wanted"; anything else is on its way out. All timing goes
// through setTimeout/setInterval so the rules below are unit-testable.

export const SELECT_DELAY_MS = 600;
export const CROSSFADE_MS = 1500;
/** A track already fading out is hurried along when yet another switch happens. */
export const QUICK_FADE_MS = 200;
const TICK_MS = 50;

export type TrackSource = {
  /** Identity of what should be playing — the same id never restarts. */
  id: string;
  kind: "url" | "ambient";
  channel?: "ambient" | "theme";
  ambientTheme?: "dusk" | "aurora" | "orbit";
  /** Stored reference or remote URL (kind "url"). */
  src?: string;
  start?: number;
  volume?: number;
  loop?: boolean;
};

export interface Track {
  /** Starts playback. Rejects with a NotAllowedError-like error when autoplay is blocked. */
  play(): Promise<void>;
  setVolume(v: number): void;
  stop(): void;
}

type Live = { track: Track; source: TrackSource; gain: number; target: number; rate: number; started: boolean };

export type MusicState = {
  /** Autoplay was refused; the next user input should call `unlock()`. */
  blocked: boolean;
  playingId: string | null;
  error: string | null;
};

export type SuppressReason = "personal" | "launch" | "disabled" | "hidden";

export class ThemeMusicManager {
  private wanted: TrackSource | null = null;
  private current: Live | null = null;
  private leaving = new Set<Live>();
  private delayTimer: ReturnType<typeof setTimeout> | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private token = 0;
  private master = 1;
  private ambientMaster = 1;
  private suppress = new Set<SuppressReason>();
  private listeners = new Set<() => void>();
  state: MusicState = { blocked: false, playingId: null, error: null };

  constructor(private createTrack: (source: TrackSource) => Track) {}

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getState = () => this.state;

  private setState(patch: Partial<MusicState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Highlighting a game: its theme starts only once the selection has settled. */
  select(source: TrackSource | null) {
    this.wanted = source;
    if (this.delayTimer) clearTimeout(this.delayTimer);
    this.delayTimer = setTimeout(() => {
      this.delayTimer = null;
      this.apply();
    }, SELECT_DELAY_MS);
  }

  setMasterVolume(v: number) {
    this.master = Math.max(0, Math.min(1, v));
    this.pushVolumes();
  }

  setAmbientVolume(v: number) {
    this.ambientMaster = Math.max(0, Math.min(1, v));
    this.pushVolumes();
  }

  /** Personal music, a running game or the music setting silence themes without losing the selection. */
  setSuppressed(reason: SuppressReason, on: boolean) {
    const had = this.suppress.size > 0;
    if (on) this.suppress.add(reason);
    else this.suppress.delete(reason);
    const has = this.suppress.size > 0;
    if (had !== has) this.apply();
  }

  isSuppressed = () => this.suppress.size > 0;

  /** Retry after the browser refused autoplay. */
  unlock() {
    if (!this.state.blocked) return;
    this.setState({ blocked: false });
    this.apply();
  }

  private apply() {
    const target = this.suppress.size > 0 ? null : this.wanted;
    if (target && this.current && this.current.source.id === target.id) { this.current.source = target; this.pushVolumes(); return; }
    const token = ++this.token; // anything still loading for an older selection is now stale
    if (this.current) this.retire(this.current);
    this.current = null;
    if (!target) {
      this.setState({ playingId: null });
      return;
    }
    let track: Track;
    try {
      track = this.createTrack(target);
    } catch (e) {
      this.setState({ playingId: null, error: e instanceof Error ? e.message : "Could not load audio" });
      return;
    }
    const live: Live = { track, source: target, gain: 0, target: 1, rate: TICK_MS / CROSSFADE_MS, started: false };
    this.current = live;
    track.setVolume(0);
    track.play().then(
      () => {
        if (token !== this.token) {
          track.stop();
          return;
        }
        live.started = true;
        this.setState({ playingId: target.id, blocked: false, error: null });
        this.ensureTicker();
      },
      (err: unknown) => {
        track.stop();
        if (token !== this.token) return;
        this.current = null;
        const name = (err as { name?: string } | null)?.name;
        if (name === "NotAllowedError") this.setState({ blocked: true, playingId: null });
        else this.setState({ playingId: null, error: err instanceof Error ? err.message : "Could not play audio" });
      },
    );
  }

  private retire(live: Live) {
    if (!live.started) {
      live.track.stop();
      return;
    }
    // Only one track may fade out at full length; older ones are hurried.
    this.leaving.forEach((l) => (l.rate = Math.max(l.rate, TICK_MS / QUICK_FADE_MS)));
    live.target = 0;
    this.leaving.add(live);
    this.ensureTicker();
  }

  private volumeOf(live: Live) {
    return live.gain * (live.source.channel === "ambient" || live.source.kind === "ambient" ? this.ambientMaster : this.master) * (live.source.volume ?? 1);
  }

  private pushVolumes() {
    if (this.current?.started) this.current.track.setVolume(this.volumeOf(this.current));
    this.leaving.forEach((l) => l.track.setVolume(this.volumeOf(l)));
  }

  private ensureTicker() {
    if (this.ticker) return;
    this.ticker = setInterval(() => this.tick(), TICK_MS);
  }

  private tick() {
    let busy = false;
    const cur = this.current;
    if (cur?.started && cur.gain < cur.target) {
      cur.gain = Math.min(cur.target, cur.gain + cur.rate);
      cur.track.setVolume(this.volumeOf(cur));
      busy = busy || cur.gain < cur.target;
    }
    this.leaving.forEach((l) => {
      l.gain = Math.max(0, l.gain - l.rate);
      l.track.setVolume(this.volumeOf(l));
      if (l.gain <= 0) {
        l.track.stop();
        this.leaving.delete(l);
      } else busy = true;
    });
    if (!busy && this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }

  /** Number of tracks that can currently make sound (for tests and diagnostics). */
  liveCount() {
    return (this.current ? 1 : 0) + this.leaving.size;
  }

  dispose() {
    this.token++;
    if (this.delayTimer) clearTimeout(this.delayTimer);
    if (this.ticker) clearInterval(this.ticker);
    this.delayTimer = null;
    this.ticker = null;
    this.current?.track.stop();
    this.leaving.forEach((l) => l.track.stop());
    this.current = null;
    this.leaving.clear();
    this.listeners.clear();
  }
}
