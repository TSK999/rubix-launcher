// Square game artwork lookup through the SteamGridDB connection.
// POST { title: string, steamAppId?: number } -> { ok: true, url, size } | { ok: false, reason }
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { pickSquare, uniqueTitleMatch } from "./match.ts";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/udc_steamgriddb";
const FILTER = "dimensions=512x512,1024x1024&types=static&nsfw=false&humor=false&epilepsy=false";
const Body = z.object({
  title: z.string().trim().min(1).max(120),
  steamAppId: z.number().int().positive().max(2147483647).optional(),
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
    const { title, steamAppId } = parsed.data;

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

    let grids: unknown[] | undefined;
    if (steamAppId) {
      grids = await provider(`/grids/steam/${steamAppId}?${FILTER}`);
    } else {
      const results = await provider(`/search/autocomplete/${encodeURIComponent(title)}`);
      const gameId = uniqueTitleMatch(title, (results ?? []) as never[]);
      if (!gameId) return json({ ok: false, reason: "no-unique-match" });
      grids = await provider(`/grids/game/${gameId}?${FILTER}`);
    }
    const square = pickSquare((grids ?? []) as never[]);
    return square ? json({ ok: true, ...square }) : json({ ok: false, reason: "no-square-artwork" });
  } catch (error) {
    if (error instanceof ProviderError) {
      console.error(`${error.message}: ${error.details}`);
      return json({ error: "Provider request failed", status: error.status, details: error.details }, error.status === 429 ? 429 : 502);
    }
    console.error("steamgriddb-artwork error:", error instanceof Error ? error.message : error);
    return json({ error: "Artwork lookup failed" }, 500);
  }
});
