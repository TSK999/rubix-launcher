import { describe, expect, it } from "vitest";
import { ALBUM_MIN, TRACK_MIN, cleanTitle, findSoundtrack, rankCandidates, scoreAlbum, scoreTrack, searchQueries, type OstApi, type OstTrack } from "@/console/autoOst";

const album = (title: string, type = "Soundtrack") => ({ slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), title, type });
const track = (name: string, seconds = 180): OstTrack => ({ name, path: `/game-soundtracks/album/x/${encodeURIComponent(name)}.mp3`, seconds });

describe("automatic soundtrack matching", () => {
  it("normalises store titles and builds alternative search names", () => {
    expect(cleanTitle("The Witcher® 3: Wild Hunt - Game of the Year Edition")).toBe("The Witcher 3: Wild Hunt");
    expect(cleanTitle("DARK SOULS™: REMASTERED")).toBe("DARK SOULS");
    expect(searchQueries("The Witcher 3: Wild Hunt")).toEqual(["The Witcher 3: Wild Hunt", "The Witcher 3", "witcher 3 wild hunt"]);
  });

  it("accepts the game's own album with confidence", () => {
    expect(scoreAlbum("Hollow Knight", album("Hollow Knight Original Soundtrack (2017)"))).toBeGreaterThanOrEqual(ALBUM_MIN);
    expect(scoreAlbum("Final Fantasy VII", album("Final Fantasy 7 (gamerip)"))).toBeGreaterThanOrEqual(ALBUM_MIN);
    expect(scoreAlbum("DARK SOULS™: REMASTERED", album("Dark Souls"))).toBe(100);
  });

  it("rejects sequels, remixes and other games", () => {
    expect(scoreAlbum("Portal", album("Portal 2"))).toBe(0);
    expect(scoreAlbum("Portal 2", album("Portal"))).toBe(0);
    expect(scoreAlbum("Hollow Knight", album("Hollow Knight Piano Collections"))).toBe(0);
    expect(scoreAlbum("Celeste", album("Celeste B-Sides", "Remix"))).toBe(0);
    expect(scoreAlbum("Doom", album("Quake"))).toBe(0);
    // A subtitled follow-up is never confident enough to assign automatically.
    expect(scoreAlbum("Hollow Knight", album("Hollow Knight Silksong"))).toBeLessThan(ALBUM_MIN);
  });

  it("prefers menu, title and main-theme tracks and rejects jingles, dialogue and effects", () => {
    const s = (name: string, i = 5, seconds = 180) => scoreTrack("Hades", track(name, seconds), i);
    expect(s("Main Menu")).toBeGreaterThan(s("Title Screen"));
    expect(s("Title Screen")).toBeGreaterThan(s("Main Theme"));
    expect(s("Main Theme")).toBeGreaterThan(s("Opening"));
    expect(s("Opening")).toBeGreaterThan(s("Out of Tartarus"));
    expect(s("Out of Tartarus")).toBeLessThan(TRACK_MIN);
    expect(s("Out of Tartarus", 0)).toBeGreaterThanOrEqual(TRACK_MIN); // first track is the fallback
    expect(s("Main Theme (Remix)")).toBe(0);
    expect(s("Zagreus Voice Lines")).toBe(0);
    expect(s("Sound Effects Collection")).toBe(0);
    expect(s("Title Jingle", 0, 8)).toBe(0);
    expect(s("Title", 0, 12)).toBe(0);
  });

  it("gives the same ranking every time", () => {
    const input = [{ album: album("Hades Original Soundtrack"), score: 100, tracks: [track("No Escape"), track("Main Theme"), track("Main Menu")] }];
    const a = rankCandidates("Hades", input);
    expect(a.map((c) => c.name)).toEqual(["Main Menu", "Main Theme", "No Escape"]);
    expect(rankCandidates("Hades", input)).toEqual(a);
  });

  const api = (over: Partial<OstApi> = {}): OstApi => ({
    search: async () => ({ ok: true, albums: [album("Hades II"), album("Hades Original Soundtrack")] }),
    album: async () => ({ ok: true, tracks: [track("No Escape"), track("Main Theme")] }),
    track: async (path) => ({ ok: true, url: `https://cdn.example/${path.split("/").pop()}` }),
    ...over,
  });

  it("assigns a confident match that has playable audio", async () => {
    const e = await findSoundtrack("Hades", api(), 1);
    expect(e.status).toBe("matched");
    expect(e.candidates[e.index].name).toBe("Main Theme");
    expect(e.candidates[e.index].albumTitle).toBe("Hades Original Soundtrack");
    expect(e.url).toContain("Main%20Theme.mp3");
  });

  it("falls back to the next confident track when the first has no audio", async () => {
    const e = await findSoundtrack("Hades", api({ track: async (p) => (p.includes("Main%20Theme") ? { ok: false } : { ok: true, url: "https://cdn.example/a.mp3" }) }), 1);
    expect(e.status).toBe("matched");
    expect(e.candidates[e.index].name).toBe("No Escape");
  });

  it("assigns nothing for a missing soundtrack or a wrong sequel", async () => {
    const none = await findSoundtrack("Hades", api({ search: async () => ({ ok: true, albums: [album("Hades II")] }) }), 1);
    expect(none.status).toBe("none");
    expect(none.url).toBeUndefined();
  });

  it("reports an unavailable source as an error instead of a miss", async () => {
    const e = await findSoundtrack("Hades", api({ search: async () => ({ ok: false, error: "offline" }) }), 1);
    expect(e).toMatchObject({ status: "error", message: "offline" });
  });
});
