// Spotify OAuth flow: start (returns auth URL) and callback (exchanges code for tokens)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SPOTIFY_CLIENT_ID = Deno.env.get("SPOTIFY_CLIENT_ID")!;
const SPOTIFY_CLIENT_SECRET = Deno.env.get("SPOTIFY_CLIENT_SECRET")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const SCOPES = [
  "user-read-email",
  "user-read-private",
  "user-read-currently-playing",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-recently-played",
].join(" ");

const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/spotify-auth/callback`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const url = new URL(req.url);
  const path = url.pathname.split("/").pop();

  try {
    // ── Start OAuth: returns the Spotify authorize URL ─────────────────
    if (path === "start") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) {
        return json({ error: "Not authenticated" }, 401);
      }
      const supa = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData, error: userError } = await supa.auth.getUser();
      if (userError || !userData.user) {
        return json({ error: "Not authenticated" }, 401);
      }

      const body = await req.json().catch(() => ({}));
      const origin = req.headers.get("Origin") || "";
      const returnTo = normalizeReturnTo(body.returnTo, origin);
      // state encodes user id + return path so callback can attribute tokens
      const state = await signState({ uid: userData.user.id, returnTo });

      const params = new URLSearchParams({
        response_type: "code",
        client_id: SPOTIFY_CLIENT_ID,
        scope: SCOPES,
        redirect_uri: REDIRECT_URI,
        state,
        show_dialog: "true",
      });

      return json({ url: `https://accounts.spotify.com/authorize?${params}` });
    }

    // ── OAuth callback from Spotify ────────────────────────────────────
    if (path === "callback") {
      const code = url.searchParams.get("code");
      const stateRaw = url.searchParams.get("state");
      const errParam = url.searchParams.get("error");

      if (errParam || !code || !stateRaw) {
        return htmlRedirect(appendSpotifyStatus("/", "error"));
      }

      let state: { uid: string; returnTo: string };
      try {
        state = await verifyState(stateRaw);
      } catch {
        return htmlRedirect(appendSpotifyStatus("/", "error"));
      }

      // Exchange code for tokens
      const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization:
            "Basic " +
            btoa(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`),
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
        }),
      });

      if (!tokenRes.ok) {
        console.error("Token exchange failed", await tokenRes.text());
        return htmlRedirect(appendSpotifyStatus(state.returnTo, "error"));
      }

      const tokens = await tokenRes.json() as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
        scope: string;
      };

      // Fetch profile
      const meRes = await fetch("https://api.spotify.com/v1/me", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (!meRes.ok) {
        console.error("Profile fetch failed", await meRes.text());
        return htmlRedirect(appendSpotifyStatus(state.returnTo, "error"));
      }
      const me = await meRes.json();

      // Upsert connection using service role (we trust state.uid because only this fn knows the secret)
      const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
      const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();

      const { error: upsertError } = await admin
        .from("spotify_connections")
        .upsert(
          {
            user_id: state.uid,
            spotify_id: me.id,
            spotify_username: me.id,
            display_name: me.display_name ?? me.id,
            avatar_url: me.images?.[0]?.url ?? null,
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_at: expiresAt,
            scope: tokens.scope,
          },
          { onConflict: "user_id" },
        );

      if (upsertError) {
        console.error("Upsert failed", upsertError);
        return htmlRedirect(appendSpotifyStatus(state.returnTo, "error"));
      }

      return htmlRedirect(appendSpotifyStatus(state.returnTo, "linked"));
    }

    return json({ error: "Unknown path" }, 404);
  } catch (e) {
    console.error("spotify-auth error", e);
    return json({ error: String(e) }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeReturnTo(value: unknown, origin: string) {
  const site = Deno.env.get("RUBIX_SITE_URL") || "https://rubixlauncher.lovable.app";
  const allowed = [new URL(site).origin,...(Deno.env.get("RUBIX_RETURN_ORIGINS") || "").split(",").filter(Boolean)];
  try {
    const url = new URL(typeof value === "string" ? value : "/", allowed.includes(origin) ? origin : site);
    if (allowed.includes(url.origin) && url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* use trusted default */ }
  return site;
}

function appendSpotifyStatus(target: string, status: "linked" | "error") {
  try {
    const parsed = new URL(target, "http://rubix.local");
    parsed.searchParams.set("spotify", status);
    if (target.startsWith("http://") || target.startsWith("https://")) {
      return parsed.toString();
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return `/?spotify=${status}`;
  }
}

function htmlRedirect(target: string) {
  return Response.redirect(normalizeReturnTo(target, ""), 303);
}

// HMAC-signed OAuth state to prevent forgery (callback would otherwise trust
// a base64 payload claiming any uid + returnTo). Uses the service role key as
// the HMAC secret since it is already a server-only value.
async function getStateKey(): Promise<CryptoKey> {
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
async function signState(payload: { uid: string; returnTo: string }): Promise<string> {
  const key = await getStateKey();
  const nonce = crypto.randomUUID();
  const expires = Date.now()+600000;
  const admin = createClient(SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY);
  const {error}=await admin.from("spotify_login_attempts").insert({nonce, user_id:payload.uid,expires_at:new Date(expires).toISOString()});
  if(error) throw Error("Unable to start login");
  const body = b64urlEncode(new TextEncoder().encode(JSON.stringify({...payload,nonce,expires})));
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const sig = b64urlEncode(new Uint8Array(sigBuf));
  return `${body}.${sig}`;
}
async function verifyState(raw: string): Promise<{ uid: string; returnTo: string }> {
  const [body, sig] = raw.split(".");
  if (!body || !sig) throw new Error("malformed state");
  const key = await getStateKey();
  const ok = await crypto.subtle.verify(
    "HMAC",
    key,
    b64urlDecode(sig),
    new TextEncoder().encode(body),
  );
  if (!ok) throw new Error("bad signature");
  const state=JSON.parse(new TextDecoder().decode(b64urlDecode(body)));
  if (!state.nonce || !(state.expires>Date.now())) throw Error("Expired login");
  const admin=createClient(SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY);
  const {data,error}=await admin.from("spotify_login_attempts").delete().eq("nonce",state.nonce).eq("user_id",state.uid).select("nonce").single();
  if(error || !data) throw Error("Invalid login");
  return state;
}
