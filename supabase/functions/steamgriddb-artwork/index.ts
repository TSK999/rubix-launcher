// Square game artwork lookup through the SteamGridDB connection.
// POST { title, steamAppId?, extras? } -> { ok: true, url, size, candidates, hero?, logo? } | { ok: false, reason, candidates }
// Candidates are quality-checked from their pixels; the first provider result is never taken blindly.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { decode } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { bestCandidate, pickHero, pickLogo, rankCandidates, squareCandidates, uniqueTitleMatch, type Candidate } from "./match.ts";
import { inspectSquare } from "./quality.ts";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/udc_steamgriddb";
const SAFE = "types=static&nsfw=false&humor=false&epilepsy=false";
const FILTER = `dimensions=512x512,1024x1024&${SAFE}&limit=50`;
/** Judge one candidate from its small preview; an unreadable preview stays "unchecked" and ranks below clean art. */
async function inspect(candidate: Candidate): Promise<Candidate> {
  try {
    const response = await fetch(candidate.thumb, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) return candidate;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > 3 * 1024 * 1024) return candidate;
    const image = await decode(bytes);
    if (!("bitmap" in image) || image.width > 1200 || image.height > 1200) return candidate;
    return { ...candidate, ...inspectSquare(image.bitmap, image.width, image.height) };
  } catch { return candidate; }
}
const Body = z.object({
  title: z.string().trim().min(1).max(120),
  steamAppId: z.number().int().positive().max(2147483647).optional(),
  extras: z.boolean().optional(),
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

class ProviderError extends Error {
  constructor(public status: number, public details: string) { super(`SteamGridDB request failed [${status}]`); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
    const { data: user, error: authError } = await sb.auth.getUser(auth.slice(7));
    if (authError || !user?.user) return json({ error: "Unauthorized" }, 401);

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    const CONNECTION_KEY = Deno.env.get("UDC_STEAMGRIDDB_API_KEY");
    if (!LOVABLE_API_KEY || !CONNECTION_KEY) return json({ error: "Artwork service is not configured" }, 500);

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Invalid request", fields: parsed.error.flatten().fieldErrors }, 400);
    const { title, steamAppId, extras } = parsed.data;

    // 404 means "no such game here", an answer rather than a failure.
    const provider = async (path: string) => {
      const response = await fetch(`${GATEWAY_URL}${path}`, {
        headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "X-Connection-Api-Key": CONNECTION_KEY },
        signal: AbortSignal.timeout(10000),
      });
      if (response.status === 404) {
        // Only the provider's own JSON "not found" is an answer; any other 404 is a routing fault.
        const text = await response.text();
        let notFound = false;
        try { notFound = JSON.parse(text)?.success === false; } catch { /* not provider JSON */ }
        if (notFound) return undefined;
        throw new ProviderError(502, text.slice(0, 200));
      }
      if (!response.ok) throw new ProviderError(response.status, (await response.text()).slice(0, 500));
      const body = await response.json();
      if (body?.success !== true || !Array.isArray(body.data)) throw new ProviderError(502, JSON.stringify(body).slice(0, 500));
      return body.data as unknown[];
    };

    let scope: string;
    if (steamAppId) scope = `steam/${steamAppId}`;
    else {
      const results = await provider(`/search/autocomplete/${encodeURIComponent(title)}`);
      const gameId = uniqueTitleMatch(title, (results ?? []) as never[]);
      if (!gameId) return json({ ok: false, reason: "no-unique-match", candidates: [] });
      scope = `game/${gameId}`;
    }
    const [grids, heroes, logos] = await Promise.all([
      provider(`/grids/${scope}?${FILTER}`),
      extras ? provider(`/heroes/${scope}?${SAFE}`).catch(() => undefined) : undefined,
      extras ? provider(`/logos/${scope}?${SAFE}`).catch(() => undefined) : undefined,
    ]);
    const candidates = rankCandidates(await Promise.all(squareCandidates((grids ?? []) as never[]).map(inspect)));
    const best = bestCandidate(candidates);
    const more = { candidates, hero: pickHero((heroes ?? []) as never[]), logo: pickLogo((logos ?? []) as never[]) };
    return best ? json({ ok: true, url: best.url, size: best.size, ...more }) : json({ ok: false, reason: candidates.length ? "no-suitable-artwork" : "no-square-artwork", ...more });
  } catch (error) {
    if (error instanceof ProviderError) {
      console.error(`${error.message}: ${error.details}`);
      return json({ error: "Provider request failed", status: error.status, details: error.details }, error.status === 429 ? 429 : 502);
    }
    console.error("steamgriddb-artwork error:", error instanceof Error ? error.message : error);
    return json({ error: "Artwork lookup failed" }, 500);
  }
});
