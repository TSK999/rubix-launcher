import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { STORAGE_KEY, getGameSource, type Game } from "@/lib/game-types";

export type Rarity = "common" | "rare" | "epic" | "legendary";

export type PassportStamp = {
  id: string;
  code: string;
  name: string;
  description: string;
  icon_emoji: string;
  rarity: Rarity;
  criteria_type:
    | "first_launch"
    | "playtime_hours"
    | "launches_count"
    | "games_owned"
    | "friends_added"
    | "signup"
    | "manual"
    | "source_games";
  criteria_value: number;
  game_key: string | null;
  sort_order: number;
};

export type EarnedStamp = {
  id: string;
  stamp_id: string;
  game_key: string | null;
  earned_at: string;
};

export type GamePlaytime = {
  game_key: string;
  title_snapshot: string | null;
  total_seconds: number;
  launch_count: number;
  longest_session_seconds: number;
  first_launched_at: string;
  last_launched_at: string;
};

export const RARITY_RING: Record<Rarity, string> = {
  common: "ring-muted-foreground/40",
  rare: "ring-sky-400/70",
  epic: "ring-fuchsia-400/80",
  legendary: "ring-amber-400 shadow-[0_0_24px_hsl(45_100%_60%/0.55)]",
};

export const RARITY_LABEL: Record<Rarity, string> = {
  common: "Common",
  rare: "Rare",
  epic: "Epic",
  legendary: "Legendary",
};

export const RARITY_TEXT: Record<Rarity, string> = {
  common: "text-muted-foreground",
  rare: "text-sky-300",
  epic: "text-fuchsia-300",
  legendary: "text-amber-300",
};

export const fetchCatalog = async (): Promise<PassportStamp[]> => {
  const { data } = await supabase
    .from("passport_stamps")
    .select("*")
    .order("sort_order");
  return (data ?? []) as PassportStamp[];
};

export const fetchEarned = async (userId: string): Promise<EarnedStamp[]> => {
  const { data } = await supabase
    .from("user_passport_stamps")
    .select("id, stamp_id, game_key, earned_at")
    .eq("user_id", userId);
  return (data ?? []) as EarnedStamp[];
};

export const fetchPlaytime = async (userId: string): Promise<GamePlaytime[]> => {
  const { data } = await supabase
    .from("user_game_playtime")
    .select(
      "game_key, title_snapshot, total_seconds, launch_count, longest_session_seconds, first_launched_at, last_launched_at",
    )
    .eq("user_id", userId);
  return (data ?? []) as GamePlaytime[];
};

export const PLAYTIME_UPDATED_EVENT = "rubix:playtime-updated";
const emitPlaytimeUpdated = () => {
  try {
    window.dispatchEvent(new CustomEvent(PLAYTIME_UPDATED_EVENT));
  } catch {
    /* SSR-safe */
  }
};

const showStampToast = (s: PassportStamp) => {
  toast.success(`Stamp earned — ${s.name}`, {
    description: `${s.icon_emoji}  ${s.description}`,
    duration: 6000,
  });
};

const awardStamps = async (
  userId: string,
  stamps: PassportStamp[],
  gameKey: string | null,
) => {
  if (stamps.length === 0) return;
  for (const s of stamps) {
    const { data, error } = await supabase.rpc("claim_passport_stamp", {
      _stamp_id: s.id,
      _game_key: s.game_key ?? gameKey ?? null,
    });
    if (!error && data === true) showStampToast(s);
  }
};

type EvalContext = {
  userId: string;
  gameKey?: string | null;
  ownedGamesCount?: number;
  friendsCount?: number;
};

const getEarnedCodes = async (userId: string): Promise<Set<string>> => {
  const { data } = await supabase
    .from("user_passport_stamps")
    .select("game_key, stamp:passport_stamps(code)")
    .eq("user_id", userId);
  const set = new Set<string>();
  (data ?? []).forEach((r: any) => {
    const code = r.stamp?.code;
    if (!code) return;
    set.add(`${code}|${r.game_key ?? ""}`);
  });
  return set;
};

export type LauncherSourceCounts = Record<string, number> & { total: number };

export const readLauncherLibrary = (): {
  total: number;
  bySource: Record<string, number>;
  sourcesPresent: Set<string>;
} => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list: Game[] = raw ? JSON.parse(raw) : [];
    const bySource: Record<string, number> = {};
    list.forEach((g) => {
      const src = getGameSource(g);
      bySource[src] = (bySource[src] ?? 0) + 1;
    });
    return {
      total: list.length,
      bySource,
      sourcesPresent: new Set(Object.keys(bySource)),
    };
  } catch {
    return { total: 0, bySource: {}, sourcesPresent: new Set() };
  }
};

export const evaluateStamps = async (ctx: EvalContext) => {
  const { userId, gameKey } = ctx;
  const [catalog, earnedKeys, playtimes] = await Promise.all([
    fetchCatalog(),
    getEarnedCodes(userId),
    fetchPlaytime(userId),
  ]);

  const launcher = readLauncherLibrary();

  // Total owned = launcher library size (Steam + Epic + EA + Xbox + Riot + other)
  // plus any RUBIX store orders. This way every imported game counts.
  let ownedCount = ctx.ownedGamesCount;
  if (ownedCount === undefined) {
    const { count } = await supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "completed");
    ownedCount = (count ?? 0) + launcher.total;
  }

  let friendsCount = ctx.friendsCount;
  if (friendsCount === undefined) {
    const { count } = await supabase
      .from("rubix_friendships")
      .select("id", { count: "exact", head: true })
      .eq("status", "accepted");
    friendsCount = count ?? 0;
  }

  const playMap = new Map(playtimes.map((p) => [p.game_key, p]));
  const winners: PassportStamp[] = [];

  // Distinct non-"other" launcher sources connected
  const launcherSources = new Set(
    Object.keys(launcher.bySource).filter((s) => s !== "other"),
  );

  for (const s of catalog) {
    const isPerGameCriterion =
      s.criteria_type === "first_launch" ||
      s.criteria_type === "playtime_hours" ||
      s.criteria_type === "launches_count";

    // For source_games stamps, game_key holds the source name, not a game id
    const isSourceCriterion = s.criteria_type === "source_games";

    const effectiveKey = isSourceCriterion
      ? s.game_key
      : (s.game_key ?? gameKey ?? null);

    if (isPerGameCriterion && !effectiveKey) continue;
    if (isSourceCriterion && !s.game_key) continue;

    const lookupKey = `${s.code}|${effectiveKey ?? ""}`;
    if (earnedKeys.has(lookupKey)) continue;

    let won = false;
    switch (s.criteria_type) {
      case "signup":
        won = true;
        break;
      case "first_launch":
        won = !!(effectiveKey && playMap.get(effectiveKey));
        break;
      case "playtime_hours": {
        const p = effectiveKey ? playMap.get(effectiveKey) : null;
        won = !!p && p.total_seconds >= s.criteria_value * 3600;
        break;
      }
      case "launches_count": {
        const p = effectiveKey ? playMap.get(effectiveKey) : null;
        won = !!p && p.launch_count >= s.criteria_value;
        break;
      }
      case "games_owned":
        won = ownedCount >= s.criteria_value;
        break;
      case "friends_added":
        won = friendsCount >= s.criteria_value;
        break;
      case "source_games": {
        const src = s.game_key ?? "";
        won = (launcher.bySource[src] ?? 0) >= s.criteria_value;
        break;
      }
      case "manual":
        // Cross-platform auto-awards based on distinct launchers
        if (s.code === "cross_platform") {
          won = launcherSources.size >= s.criteria_value;
        } else if (s.code === "one_launcher") {
          // Requires all 5 supported launchers
          const required = ["steam", "epic", "ea", "xbox", "riot"];
          won = required.every((r) => launcherSources.has(r));
        }
        break;
    }

    if (won) winners.push({ ...s, game_key: effectiveKey });
  }

  await awardStamps(userId, winners, gameKey ?? null);
};


// A clock only runs between consecutive observations of this game on this device.
// Keep pending deltas per account so logout, network failure and retries do not lose time.
type Delta = { id: string; game: string; title: string; seconds: number; longest: number; starts: number };
type Session = { user: string; game: string; title: string; last: number; total: number; seen: boolean };
let active: Session | undefined;
let unsubscribe: (()=>void) | undefined;
let heartbeat: ReturnType<typeof setInterval> | undefined;
let owner: string | undefined;
const queues = new Map<string,Delta[]>();
const draining = new Set<string>();
const key = (uid:string) => "rubix:time:v2:"+uid;
function queue(uid:string) {
  if (!queues.has(uid)) {
    const saved = JSON.parse(localStorage.getItem(key(uid)) || "[]");
    if (!Array.isArray(saved)) throw Error("Invalid playtime queue");
    queues.set(uid,saved);
  }
  return queues.get(uid)!;
}
function persist(uid:string) {
  try { localStorage.setItem(key(uid), JSON.stringify(queue(uid))); }
  catch { console.warn("Pending playtime is in memory only"); }
}
function enqueue(s:Session, seconds:number, starts=0) {
  const list=queue(s.user);
  const tail=list[list.length-1];
  if (!starts && list.length > 1 && tail.game===s.game && !tail.starts) {
    tail.seconds+=seconds;
    tail.longest=Math.max(tail.longest,s.total);
  } else list.push({id:crypto.randomUUID(), game:s.game,title:s.title,seconds,longest:s.total,starts});
  persist(s.user);
}
// Older backends lack the idempotent RPC. Compare-and-swap there until migration.
async function applyDelta(uid:string,d:Delta) {
  // Not in the generated types until the release-integrity migration is applied.
  const {error}=await (supabase as unknown as { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string } | null }> }).rpc("apply_game_delta", {event_id:d.id, game:d.game, title:d.title, seconds:d.seconds, longest:d.longest, starts:d.starts});
  if (!error) return true;
  if (error.code!=="PGRST202" || owner!==uid) return false;
  const table=()=>supabase.from("user_game_playtime");
  const {data:row,error:readError}=await table().select("id,total_seconds,launch_count,longest_session_seconds").eq("user_id",uid).eq("game_key",d.game).maybeSingle();
  if (readError || owner!==uid) return false;
  const values={total_seconds:(row?.total_seconds??0)+d.seconds, launch_count:(row?.launch_count??0)+d.starts,
    longest_session_seconds:Math.max(row?.longest_session_seconds??0,d.longest),
    ...(d.starts?{title_snapshot:d.title,last_launched_at:new Date().toISOString()}:{})};
  const query=row ? table().update(values).eq("id",row.id).eq("total_seconds",row.total_seconds).eq("launch_count",row.launch_count)
    : table().insert({...values,user_id:uid,game_key:d.game});
  const result=await query.select("id").maybeSingle();
  return !result.error && !!result.data;
}
export async function flushCurrentSession(uid:string) {
  if (owner!==uid || draining.has(uid)) return;
  draining.add(uid);
  try {
    const list=queue(uid);
    while (list.length && owner===uid) {
      const d=list[0];
      if (!await applyDelta(uid,d)) return;
      list.shift(); persist(uid);
      if (owner===uid) {
        emitPlaytimeUpdated();
        void evaluateStamps({userId:uid,gameKey:d.game}).catch(()=>{ /* retry on next sync */ });
      }
    }
  } catch { console.warn("Playtime sync postponed"); }
  finally { draining.delete(uid); }
}
export function observeGames(ids:string[], now=Date.now()) {
  const s=active;
  if (!s || s.user!==owner) return;
  if (!ids.includes(s.game)) {
    if (s.seen || now-s.last>180000) void endCurrentSession(s.user);
    return;
  }
  if (s.seen) {
    const seconds=Math.floor((now-s.last)/1000);
    if (seconds>0 && seconds<=30) {
      s.total+=seconds; enqueue(s,seconds); s.last+=seconds*1000;
      return;
    }
  }
  s.seen=true; s.last=now;
}
export async function endCurrentSession(uid:string) {
  if (active?.user===uid) active=undefined;
  await flushCurrentSession(uid);
}
function teardown() {
  unsubscribe?.(); unsubscribe=undefined;
  clearInterval(heartbeat); heartbeat=undefined;
  active=undefined; owner=undefined;
}
export function startPlaytimeHeartbeat(uid:string) {
  if (owner===uid) return;
  teardown(); owner=uid;
  unsubscribe=window.rubix?.console?.onLiveGames?.(ids=>observeGames(ids));
  heartbeat=setInterval(()=>void flushCurrentSession(uid),60000);
}
export async function recordGameLaunch(uid:string,g:Game) {
  const {data}=await supabase.auth.getSession();
  if(data.session?.user.id!==uid) return;
  startPlaytimeHeartbeat(uid);
  active={user:uid,game:g.id,title:g.title,seen:false,last:Date.now(),total:0};
  enqueue(active,0,1);
  await flushCurrentSession(uid);
}
export function playtimeAccount(uid?:string) {
  if(owner!==uid) teardown();
  if(uid && localStorage.getItem(key(uid))) {
    startPlaytimeHeartbeat(uid);
    void flushCurrentSession(uid);
  }
}
export const sweepStampsOnLogin = async (userId:string) => {
  startPlaytimeHeartbeat(userId);
  void flushCurrentSession(userId);
  void evaluateStamps({userId});
};
