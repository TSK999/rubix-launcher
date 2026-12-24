import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CROSSFADE_MS, SELECT_DELAY_MS, ThemeMusicManager, type Track, type TrackSource } from "@/console/audio";

class FakeTrack implements Track {
  volume = -1;
  stopped = false;
  constructor(public source: TrackSource) {}
  play = vi.fn(() => Promise.resolve());
  setVolume(v: number) {
    this.volume = v;
  }
  stop() {
    this.stopped = true;
  }
}

const game = (id: string): TrackSource => ({ id, kind: "url", src: `https://example.test/${id}.mp3` });

describe("console theme music", () => {
  let created: FakeTrack[];
  let music: ThemeMusicManager;

  beforeEach(() => {
    vi.useFakeTimers();
    created = [];
    music = new ThemeMusicManager((s) => {
      const t = new FakeTrack(s);
      created.push(t);
      return t;
    });
  });
  afterEach(() => {
    music.dispose();
    vi.useRealTimers();
  });

  it("uses independent ambience volume and crossfades to game themes", async () => {
    music.setMasterVolume(0.9);
    music.setAmbientVolume(0.2);
    music.select({ id: "ambient", kind: "ambient" });
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS + CROSSFADE_MS + 50);
    expect(created[0].volume).toBeCloseTo(0.2);
    music.select(game("game"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS + CROSSFADE_MS + 50);
    expect(created[0].stopped).toBe(true);
    expect(created[1].volume).toBeCloseTo(0.9);
  });

  it("personal music also suppresses local custom ambience", async () => {
    music.setSuppressed("personal", true);
    music.select({ id: "local", kind: "url", channel: "ambient", src: "file:ambient" });
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS + CROSSFADE_MS);
    expect(created).toHaveLength(0);
    music.setSuppressed("personal", false);
    await vi.advanceTimersByTimeAsync(CROSSFADE_MS + 50);
    expect(created).toHaveLength(1);
  });

  it("waits 600 ms after a game is highlighted before starting its theme", async () => {
    music.select(game("a"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS - 1);
    expect(created).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(created.map((t) => t.source.id)).toEqual(["a"]);
  });

  it("only loads the last game when scrolling quickly past several", async () => {
    music.select(game("a"));
    await vi.advanceTimersByTimeAsync(200);
    music.select(game("b"));
    await vi.advanceTimersByTimeAsync(200);
    music.select(game("c"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS);
    expect(created.map((t) => t.source.id)).toEqual(["c"]);
  });

  it("crossfades over 1.5 seconds and then releases the old track", async () => {
    music.select(game("a"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS + CROSSFADE_MS);
    expect(created[0].volume).toBeCloseTo(1, 5);

    music.select(game("b"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS + CROSSFADE_MS / 2);
    expect(created[0].volume).toBeGreaterThan(0.3);
    expect(created[0].volume).toBeLessThan(0.7);
    expect(created[1].volume).toBeGreaterThan(0.3);
    expect(created[0].stopped).toBe(false);

    await vi.advanceTimersByTimeAsync(CROSSFADE_MS / 2 + 50);
    expect(created[0].stopped).toBe(true);
    expect(created[1].volume).toBeCloseTo(1, 5);
    expect(music.liveCount()).toBe(1);
  });

  it("never lets soundtracks pile up while switching repeatedly", async () => {
    for (const id of ["a", "b", "c", "d", "e"]) {
      music.select(game(id));
      await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS + 100);
      expect(music.liveCount()).toBeLessThanOrEqual(3);
    }
    await vi.advanceTimersByTimeAsync(CROSSFADE_MS + 100);
    expect(music.liveCount()).toBe(1);
    expect(created.filter((t) => !t.stopped).map((t) => t.source.id)).toEqual(["e"]);
  });

  it("does not restart the theme when the same game is highlighted again", async () => {
    music.select(game("a"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS);
    music.select(game("a"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS);
    expect(created).toHaveLength(1);
  });

  it("gives personal music priority over game themes", async () => {
    music.setSuppressed("personal", true);
    music.select(game("a"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS + CROSSFADE_MS);
    expect(created).toHaveLength(0);

    music.setSuppressed("personal", false);
    await vi.advanceTimersByTimeAsync(CROSSFADE_MS);
    expect(created.map((t) => t.source.id)).toEqual(["a"]);

    music.setSuppressed("personal", true);
    await vi.advanceTimersByTimeAsync(CROSSFADE_MS + 50);
    expect(created[0].stopped).toBe(true);
    expect(music.liveCount()).toBe(0);
  });

  it("fades the theme out for a game launch and brings it back afterwards", async () => {
    music.select(game("a"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS + CROSSFADE_MS);
    music.setSuppressed("launch", true);
    await vi.advanceTimersByTimeAsync(CROSSFADE_MS + 50);
    expect(created[0].stopped).toBe(true);
    music.setSuppressed("launch", false);
    await vi.advanceTimersByTimeAsync(CROSSFADE_MS);
    expect(created).toHaveLength(2);
    expect(created[1].source.id).toBe("a");
    expect(created[1].volume).toBeCloseTo(1, 5);
  });

  it("reports blocked autoplay and retries on unlock", async () => {
    let allow = false;
    music.dispose();
    music = new ThemeMusicManager((s) => {
      const t = new FakeTrack(s);
      t.play = vi.fn(() =>
        allow ? Promise.resolve() : Promise.reject(Object.assign(new Error("blocked"), { name: "NotAllowedError" })),
      );
      created.push(t);
      return t;
    });
    music.select(game("a"));
    await vi.advanceTimersByTimeAsync(SELECT_DELAY_MS);
    expect(music.getState().blocked).toBe(true);
    allow = true;
    music.unlock();
    await vi.advanceTimersByTimeAsync(CROSSFADE_MS);
    expect(music.getState()).toMatchObject({ blocked: false, playingId: "a" });
  });
});
