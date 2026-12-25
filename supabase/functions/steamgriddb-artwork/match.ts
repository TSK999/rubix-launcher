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
