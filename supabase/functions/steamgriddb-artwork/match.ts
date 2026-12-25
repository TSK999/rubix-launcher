// Pure matching rules for SteamGridDB results; shared by the function and its tests.
const ROMAN: Record<string, string> = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };
/** Case, punctuation and II/2-style numerals are the only differences tolerated between titles. */
export const normalizeTitle = (title: string) =>
  title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[™®©]/g, "")
    .split(/[^a-z0-9]+/).filter(Boolean).map((word) => ROMAN[word] ?? word).join(" ");

export interface SearchResult { id: number; name: string; verified?: boolean }
/** A title maps to a game only when exactly one verified entry carries the same normalized name. */
export function uniqueTitleMatch(title: string, results: SearchResult[]): number | undefined {
  const wanted = normalizeTitle(title);
  if (!wanted) return undefined;
  const hits = results.filter((r) => r?.verified === true && Number.isInteger(r.id) && r.id > 0 && typeof r.name === "string" && normalizeTitle(r.name) === wanted);
  return hits.length === 1 ? hits[0].id : undefined;
}

export interface Grid { url?: string; width?: number; height?: number; nsfw?: boolean; humor?: boolean; epilepsy?: boolean; mime?: string }
export const GRID_URL = /^https:\/\/cdn2\.steamgriddb\.com\/grid\/[a-f0-9]{32}\.(png|jpg|jpeg|webp)$/;
/** First (best ranked) genuinely square, static, safe image; never a portrait to be cropped. */
export function pickSquare(grids: Grid[]): { url: string; size: number } | undefined {
  const grid = grids.find((g) => g && g.width === g.height && Number.isInteger(g.width) && g.width! >= 512 && g.width! <= 4096 &&
    !g.nsfw && !g.humor && !g.epilepsy && ["image/png", "image/jpeg", "image/webp"].includes(g.mime ?? "") && typeof g.url === "string" && GRID_URL.test(g.url));
  return grid ? { url: grid.url!, size: grid.width! } : undefined;
}

// ---- Ranked candidates -------------------------------------------------------------------------
import type { Quality } from "./quality.ts";
export interface RawGrid extends Grid { thumb?: string; language?: string; style?: string }
export interface Candidate { url: string; thumb: string; size: number; quality: Quality | "unchecked"; reason?: string }
export const THUMB_URL = /^https:\/\/cdn2\.steamgriddb\.com\/(thumb|grid)\/[a-f0-9]{32}\.(png|jpg|jpeg|webp)$/;
const SAFE_MIME = ["image/png", "image/jpeg", "image/webp"];
/** Every genuinely square, static, safe image, in provider order; quality is judged afterwards. */
export function squareCandidates(grids: RawGrid[], limit = 12): Candidate[] {
  const seen = new Set<string>();
  return grids.filter((g) => g && g.width === g.height && Number.isInteger(g.width) && g.width! >= 512 && g.width! <= 4096 &&
    !g.nsfw && !g.humor && !g.epilepsy && SAFE_MIME.includes(g.mime ?? "") && typeof g.url === "string" && GRID_URL.test(g.url) &&
    !seen.has(g.url) && !!seen.add(g.url))
    .slice(0, limit)
    .map((g) => ({ url: g.url!, thumb: typeof g.thumb === "string" && THUMB_URL.test(g.thumb) ? g.thumb : g.url!, size: g.width!, quality: "unchecked" as const }));
}
const RANK: Record<Candidate["quality"], number> = { clean: 0, unchecked: 1, plain: 2, rejected: 9 };
/** Clean art first, then higher resolution, then provider order. Rejected images are never chosen automatically. */
export function rankCandidates(candidates: Candidate[]): Candidate[] {
  return candidates.map((c, i) => ({ c, i }))
    .sort((a, b) => RANK[a.c.quality] - RANK[b.c.quality] || Math.min(b.c.size, 1024) - Math.min(a.c.size, 1024) || a.i - b.i)
    .map((x) => x.c);
}
export const bestCandidate = (ranked: Candidate[]) => ranked.find((c) => c.quality !== "rejected");

export const HERO_URL = /^https:\/\/cdn2\.steamgriddb\.com\/hero\/[a-f0-9]{32}\.(png|jpg|jpeg|webp)$/;
export const LOGO_URL = /^https:\/\/cdn2\.steamgriddb\.com\/logo\/[a-f0-9]{32}\.png$/;
const usable = (g: RawGrid) => g && !g.nsfw && !g.humor && !g.epilepsy && typeof g.url === "string" && Number.isInteger(g.width) && Number.isInteger(g.height);
/** Widescreen background without a baked-in logo: compressed formats first, to keep 4K backgrounds light. */
export function pickHero(heroes: RawGrid[]): string | undefined {
  const ok = heroes.filter((g) => usable(g) && HERO_URL.test(g.url!) && SAFE_MIME.includes(g.mime ?? "") && g.width! >= 1920 && g.width! / g.height! >= 1.6 && g.width! / g.height! <= 3.6 && g.style !== "blurred");
  const weight = (g: RawGrid) => (g.mime === "image/png" ? (g.width! > 1920 ? 3 : 2) : g.width! > 1920 ? 0 : 1);
  return ok.map((g, i) => ({ g, i })).sort((a, b) => weight(a.g) - weight(b.g) || a.i - b.i)[0]?.g.url;
}
/** Transparent logo: the official mark before a white variant, in the interface language, at a sane size. */
export function pickLogo(logos: RawGrid[]): string | undefined {
  const ok = logos.filter((g) => usable(g) && LOGO_URL.test(g.url!) && g.mime === "image/png" && (!g.language || g.language === "en") &&
    g.width! >= 400 && g.width! <= 4096 && g.height! <= 4096 && g.width! / g.height! >= 1 && g.width! / g.height! <= 8 && (g.style === "official" || g.style === "white"));
  return ok.map((g, i) => ({ g, i })).sort((a, b) => Number(a.g.style !== "official") - Number(b.g.style !== "official") || a.i - b.i)[0]?.g.url;
}
