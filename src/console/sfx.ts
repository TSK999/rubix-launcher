// All Rubix console sounds are synthesised in the browser — no audio files, no third-party assets.
import { resolveMediaUrl } from "./customization";
import type { Track, TrackSource } from "./audio";
import { getSettings } from "./settings";

let ctx: AudioContext | null = null;
const audioCtx = (): AudioContext | null => {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
};

export type Sfx = "move" | "confirm" | "back" | "open" | "close" | "error" | "startup" | "tab" | "notification";

// Every interface sound goes through one bus: a gentle low-pass takes the edge off, and a limiter keeps
// overlapping cues (fast scrolling, startup chord) at one consistent level instead of clipping.
let bus: { ctx: AudioContext; input: GainNode } | null = null;
const sfxBus = (c: AudioContext): AudioNode => {
  if (bus?.ctx === c) return bus.input;
  const input = c.createGain();
  if (!c.createDynamicsCompressor || !c.createBiquadFilter) {
    input.connect(c.destination);
  } else {
    const soften = c.createBiquadFilter();
    soften.type = "lowpass";
    soften.frequency.value = 5200;
    soften.Q.value = 0.5;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.knee.value = 10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.14;
    input.connect(soften).connect(limiter).connect(c.destination);
  }
  bus = { ctx: c, input };
  return input;
};

/** Low notes sound quieter than high ones at the same level; this evens the cues out. */
export const loudnessGain = (freq: number) => Math.min(1.5, Math.max(0.7, Math.pow(660 / freq, 0.35)));

const tone = (c: AudioContext, freq: number, at: number, dur: number, peak: number, type: OscillatorType = "sine", glideTo?: number) => {
  const osc = c.createOscillator();
  const gain = c.createGain();
  const level = peak * loudnessGain(glideTo ? Math.sqrt(freq * glideTo) : freq);
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, at + dur);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(sfxBus(c));
  osc.start(at);
  osc.stop(at + dur + 0.05);
};

let lastMove = 0;
export const playSfx = (name: Sfx) => {
  if (name === "move") { const now = performance.now(); if (now - lastMove < 65) return; lastMove = now; }
  const s = getSettings();
  if (!s.sfxEnabled || s.sfxVolume <= 0) return;
  const c = audioCtx();
  if (!c) return;
  if (c.state !== "running") {
    // Not unlocked yet — wake it for next time and skip this one.
    void c.resume().catch(() => {});
    return;
  }
  const v = s.sfxVolume * 0.22;
  const t = c.currentTime;
  switch (name) {
    case "move":
      tone(c, 880, t, 0.06, v * 0.5, "sine", 990);
      break;
    case "confirm":
      tone(c, 660, t, 0.09, v, "triangle");
      tone(c, 990, t + 0.05, 0.14, v * 0.8, "sine");
      break;
    case "back":
      tone(c, 520, t, 0.12, v * 0.8, "sine", 330);
      break;
    case "open":
      tone(c, 392, t, 0.16, v * 0.7, "sine", 784);
      break;
    case "close":
      tone(c, 784, t, 0.14, v * 0.6, "sine", 392);
      break;
    case "error":
      tone(c, 246.94, t, 0.16, v * 0.6, "sine", 220);
      tone(c, 293.66, t + 0.04, 0.12, v * 0.35, "sine");
      break;
    case "tab":
      tone(c, 587.33, t, 0.1, v * 0.55, "sine", 783.99);
      break;
    case "notification":
      tone(c, 659.25, t, 0.18, v * 0.65);
      tone(c, 880, t + 0.09, 0.22, v * 0.5);
      break;
    case "startup":
      [261.63, 392, 523.25, 783.99].forEach((f, i) => tone(c, f, t + i * 0.16, 1.6 - i * 0.2, v * 1.2, "sine"));
      break;
  }
};

/** Wakes the audio engine from a user gesture so later sounds are allowed. */
export const primeAudio = () => {
  void audioCtx()?.resume().catch(() => {});
};

const notAllowed = () => Object.assign(new Error("Audio is blocked until you press a button"), { name: "NotAllowedError" });

/** Default Rubix ambience: a slow, generated pad. */
class AmbientTrack implements Track {
  constructor(private source: TrackSource) {}
  private nodes: AudioNode[] = [];
  private oscs: OscillatorNode[] = [];
  private out: GainNode | null = null;

  async play() {
    const c = audioCtx();
    if (!c) throw new Error("Audio is not supported here");
    if (c.state !== "running") {
      await c.resume().catch(() => {});
      if ((c.state as AudioContextState) !== "running") throw notAllowed();
    }
    const out = c.createGain();
    out.gain.value = 0;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 620;
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    lfo.frequency.value = 0.07;
    lfoGain.gain.value = 240;
    lfo.connect(lfoGain).connect(filter.frequency);
    lfo.start();
    this.oscs.push(lfo);
    // D minor 9, spread over two octaves and slightly detuned.
    (this.source.ambientTheme === "aurora" ? [65.41, 98, 130.81, 164.81, 196, 293.66] : this.source.ambientTheme === "orbit" ? [82.41, 123.47, 164.81, 196, 246.94, 369.99] : [73.42, 110, 146.83, 174.61, 220, 329.63]).forEach((f, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = i % 2 ? "sine" : "triangle";
      o.frequency.value = f;
      o.detune.value = (i - 2.5) * 4;
      g.gain.value = 0.055;
      o.connect(g).connect(filter);
      o.start();
      this.oscs.push(o);
      this.nodes.push(g);
    });
    filter.connect(out).connect(c.destination);
    this.nodes.push(filter, lfoGain, out);
    this.out = out;
  }
  setVolume(v: number) {
    const c = audioCtx();
    if (this.out && c) this.out.gain.setTargetAtTime(v, c.currentTime, 0.03);
  }
  stop() {
    this.oscs.forEach((o) => {
      try {
        o.stop();
      } catch {
        /* never started */
      }
    });
    this.nodes.forEach((n) => n.disconnect());
    this.oscs = [];
    this.nodes = [];
    this.out = null;
  }
}

// A few decoded-ahead elements for tiles next to the selection.
const preloaded = new Map<string, HTMLAudioElement>();
const PRELOAD_LIMIT = 4;

export const preloadSoundtrack = async (ref?: string) => {
  if (!ref || preloaded.has(ref)) return;
  try {
    const el = new Audio();
    el.preload = "auto";
    el.src = await resolveMediaUrl(ref);
    preloaded.set(ref, el);
    while (preloaded.size > PRELOAD_LIMIT) {
      const [oldest, node] = preloaded.entries().next().value as [string, HTMLAudioElement];
      node.removeAttribute("src");
      node.load();
      preloaded.delete(oldest);
    }
  } catch {
    /* preloading is best effort */
  }
};

class FileTrack implements Track {
  private el: HTMLAudioElement | null = null;
  private stopped = false;
  private pendingVolume = 0;
  constructor(private source: TrackSource) {}

  async play() {
    const ref = this.source.src ?? "";
    let el = preloaded.get(ref) ?? null;
    if (el) preloaded.delete(ref);
    else {
      el = new Audio();
      el.preload = "auto";
      el.src = await resolveMediaUrl(ref);
    }
    if (this.stopped) {
      el.removeAttribute("src");
      el.load();
      return;
    }
    this.el = el;
    el.loop = this.source.loop ?? true;
    el.volume = this.pendingVolume;
    const start = this.source.start ?? 0;
    if (start > 0) {
      const seek = () => {
        try {
          el.currentTime = start;
        } catch {
          /* not seekable — play from the beginning */
        }
      };
      if (el.readyState >= 1) seek();
      else el.addEventListener("loadedmetadata", seek, { once: true });
      // Loop back to the chosen starting point, not to 0.
      el.addEventListener("ended", () => {
        if (this.el === el && el.loop) seek();
      });
    }
    try {
      await el.play();
    } catch (err) {
      if ((err as { name?: string }).name === "NotAllowedError") throw err;
      throw new Error("This soundtrack could not be played. The file may be missing or in an unsupported format.");
    }
  }
  setVolume(v: number) {
    this.pendingVolume = Math.max(0, Math.min(1, v));
    if (this.el) this.el.volume = this.pendingVolume;
  }
  stop() {
    this.stopped = true;
    const el = this.el;
    this.el = null;
    if (!el) return;
    el.pause();
    el.removeAttribute("src");
    el.load();
  }
}

export const createConsoleTrack = (source: TrackSource): Track =>
  source.kind === "ambient" ? new AmbientTrack(source) : new FileTrack(source);
