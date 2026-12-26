import { useSyncExternalStore } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type RubixProfile = {
  id: string;
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  steam_id: string | null;
};

// One auth subscription and one profile request shared by all consumers.
// Network errors never clear local libraries or other preferences.
type AuthSnapshot = { session: Session | null; user: User | null; profile: RubixProfile | null; loading: boolean };
let snapshot: AuthSnapshot = { session: null, user: null, profile: null, loading: true };
const listeners = new Set<() => void>();
let unsubscribe: (() => void) | undefined;
let generation = 0;
const publish = (patch: Partial<AuthSnapshot>) => { snapshot = { ...snapshot, ...patch }; listeners.forEach(fn => fn()); };
const profileRequests = new Map<string, Promise<void>>();
const fetchProfile = (userId: string, stamp = generation): Promise<void> => {
  const existing = profileRequests.get(userId);
  if (existing) return existing;
  const request = (async () => {
  const { data, error } = await supabase.from("profiles")
    .select("id, user_id, username, display_name, avatar_url, steam_id").eq("user_id", userId).maybeSingle();
  if (!error && data && snapshot.user?.id === userId && stamp <= generation) publish({ profile: data as RubixProfile });
  })().finally(() => { profileRequests.delete(userId); });
  profileRequests.set(userId, request);
  return request;
};
const accept = (session: Session | null) => {
  const changed = snapshot.user?.id !== session?.user.id;
  if (changed) void import("@/lib/passport").then(m=>m.playtimeAccount(snapshot.user?.id)).catch(()=>console.warn("Playtime unavailable"));
  const stamp = ++generation;
  publish({ session, user: session?.user ?? null, loading: false, ...(changed || !session ? { profile: null } : {}) });
  if (session?.user && (changed || !snapshot.profile)) void fetchProfile(session.user.id, stamp).catch(() => {});
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  if (!unsubscribe) {
    let active = true;
    // A signed-out result from an earlier subscription is stale: re-check before the login gate decides.
    if (!snapshot.session) snapshot = { ...snapshot, loading: true };
    const stamp = generation;
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      // Keep requests outside the auth callback to avoid holding its lock.
      queueMicrotask(() => { if (active) accept(session); });
    });
    unsubscribe = () => { active = false; sub.subscription.unsubscribe(); };
    void supabase.auth.getSession().then(({ data }) => {
      if (active && generation === stamp) accept(data.session);
    }).catch(() => { if (active) publish({ loading: false }); });
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) { unsubscribe?.(); unsubscribe = undefined; }
  };
};
export const useRubixAuth = () => {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  return { ...state, refreshProfile: async () => { if (state.user) await fetchProfile(state.user.id); } };
};
