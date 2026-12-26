import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { catalogueArtworkIds, validLibraryPage, type LibraryPage } from "./playerLibrary";
import { makeCommand, validPresence, validState, type CommandType, type ConnectState, type DevicePresence, type CommandAck } from "./playerProtocol";

/** Reject stale or replayed epochs, including progress from a previous playback session. */
export function acceptPlayerState(previous: ConnectState | undefined, next: unknown, retired: Set<string>): next is ConnectState {
  if (!validState(next)) return false;
  if (retired.has(next.epoch)) return false;
  if (previous?.epoch === next.epoch && next.revision <= previous.revision) return false;
  if (previous && previous.epoch !== next.epoch) retired.add(previous.epoch);
  return true;
}
export const personalMusicPlaying = (states: Record<string, ConnectState>, now = Date.now()) =>
  Object.values(states).some(s => ["playing", "loading"].includes(s.status) && now - s.timestamp < 20_000);

export function hasPlayerSession(token?: string) {
  try {
    const claims = JSON.parse(atob(token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof claims.session_id === "string" && /^[a-f0-9-]{36}$/i.test(claims.session_id);
  } catch { return false; }
}

function deviceIdentity(userId: string) {
  const key = `rubix:console-player-device:${userId}`;
  let id = localStorage.getItem(key);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(key, id); }
  return id;
}

export function usePlayerConnect(userId?: string) {
  const [library, setLibrary] = useState<{ deviceId: string; scope: string; data: LibraryPage } | null>(null);
  const [artworks, setArtworks] = useState<Record<string, string>>({});
  const [artwork, setArtwork] = useState<{ deviceId: string; image: string } | null>(null);
  const [devices, setDevices] = useState<DevicePresence[]>([]);
  const [states, setStates] = useState<Record<string, ConnectState>>({});
  const [target, setTarget] = useState<string | null>(null);
  const [status, setStatus] = useState("offline");
  const [error, setError] = useState<string | null>(null);
  const [transport, setTransport] = useState("realtime");
  const [playing, setPlaying] = useState(false);
  const sendRef = useRef<(target: string, type: CommandType, payload?: Record<string, unknown>) => Promise<void>>();
  useEffect(() => {
    setLibrary(null); setArtwork(null); setArtworks({});
    setDevices([]); setStates({}); setTarget(null); setPlaying(false); setError(null);
    if (!userId) { setStatus("signed-out"); return; }
    let stopped = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const id = deviceIdentity(userId);
    const live: Record<string, ConnectState> = {};
    const retired = new Map<string, Set<string>>();
    let peers: DevicePresence[] = [];
    let localDevice: string | null = null;
    const native = window.rubix?.console;
    let latestLibrary = "";
    const latestArtwork = new Map<string, string>();
    const covers = new Map<string, string>();
    const libraryRequests = new Map<string, { peer: string; scope: string; id?: string }>();
    const receiveLibrary = (value: unknown) => {
      if (!value || typeof value !== "object") return;
      const event = value as { version: number; commandId: string; sourceDeviceId: string; targetDeviceId: string; scope: string; data: unknown };
      const expected = libraryRequests.get(event.commandId);
      if (!expected || event.version !== 1 || event.sourceDeviceId !== expected.peer || event.targetDeviceId !== id || event.scope !== expected.scope || !validLibraryPage(event.data)) return;
      libraryRequests.delete(event.commandId);
      if (event.scope === "artwork" && event.data.image && expected.id) { const image = event.data.image; setArtworks(old => {
          const next = {...old};
          const key = expected.peer + ":" + expected.id;
          delete next[key];
          next[key] = image;
          let size = 0;
          for (const k of Object.keys(next).reverse()) if ((size += next[k].length) > 8*1024*1024) delete next[k];
          return next;
        }); }
      if (event.data.items) {
        const ids = catalogueArtworkIds(event.data);
        // Serial requests respect the existing ACK limit and cover every visible catalogue item.
        void (async () => { for (const artId of ids) {
          if (stopped || latestLibrary !== event.commandId) break;
          try { await send(expected.peer, 'library_request', { scope: 'artwork', id: artId }); } catch { /* portrait remains unavailable, playback unaffected */ }
        } })();
      }
      if (event.scope === "artwork" && event.data.image && latestArtwork.get(expected.peer) === event.commandId) setArtwork({ deviceId: expected.peer, image: event.data.image });
      else if (latestLibrary === event.commandId) setLibrary({ deviceId: expected.peer, scope: event.scope, data: event.data });
    };
    const pending = new Map<string, { target: string; timer: ReturnType<typeof setTimeout>; resolve: () => void; reject: (e: Error) => void }>();
    const publish = () => { if (!stopped) { setStates(old=>Object.keys(old).length===Object.keys(live).length && Object.keys(live).every(k=>old[k]===live[k]) ? old : {...live}); setPlaying(personalMusicPlaying(live)); } };
    const send = async (peer: string, type: CommandType, payload: Record<string, unknown> = {}, nowPlaying = false) => {
      if (stopped || (!channel && localDevice !== peer) || !peers.some(d => d.deviceId === peer)) throw Error("Player is offline.");
      if (pending.size >= 32) throw Error("Too many pending Player commands.");
      const command = makeCommand(id, peer, type, payload, live[peer]?.playbackSessionId ?? null);
      if (type === "library_request") {
        libraryRequests.set(command.id, { peer, scope: String(payload.scope), id: typeof payload.id === "string" ? payload.id : undefined });
        if (payload.scope === "artwork" && nowPlaying) latestArtwork.set(peer, command.id);
        if (payload.scope !== "artwork") { latestLibrary = command.id; setLibrary(null); }
        while (libraryRequests.size > 32) libraryRequests.delete(libraryRequests.keys().next().value!);
      }
      return new Promise<void>((resolve, reject) => {
        const fail = (message: string) => { const p = pending.get(command.id); if (!p) return; clearTimeout(p.timer); pending.delete(command.id); p.reject(Error(message)); };
        const timer = setTimeout(() => fail("Player did not acknowledge the command; its outcome is unconfirmed."), 14000);
        pending.set(command.id, { target: peer, timer, resolve, reject });
        void (async () => {
          if (localDevice === peer && native?.playerLocalSend) {
            const result = await native.playerLocalSend(command);
            if (result.ok) return;
            localDevice = null; setTransport("realtime");
          }
          if (!channel) { fail("Player transport disconnected."); return; }
          const result = await channel.send({ type: "broadcast", event: "player_command", payload: command });
          if (result !== "ok") fail("Could not deliver the Player command.");
        })().catch(() => fail("Could not deliver the Player command."));
      });
    };
    sendRef.current = send;
    const receive = (next: unknown) => {
      if (!validState(next) || !peers.some(d => d.deviceId === next.deviceId)) return;
      const seen = retired.get(next.deviceId) ?? new Set<string>();
      retired.set(next.deviceId, seen);
      if (!acceptPlayerState(live[next.deviceId], next, seen)) return;
      live[next.deviceId] = next; publish();
      const cover = next.track?.coverArt || '';
      if (covers.get(next.deviceId) !== cover) {
        covers.set(next.deviceId, cover);
        setArtwork(null);
        if (cover && peers.find(p => p.deviceId === next.deviceId)?.capabilities.includes('library'))
          void send(next.deviceId, 'library_request', { scope: 'artwork', id: cover }, true).catch(() => {});
      }
    };
    const ack = (value: unknown) => {
      const a = value as CommandAck;
      const p = pending.get(a?.commandId);
      if (!p || a.version !== 1 || a.targetDeviceId !== id || a.sourceDeviceId !== p.target || typeof a.ok !== "boolean") return;
      clearTimeout(p.timer); pending.delete(a.commandId);
      if (a.ok) p.resolve(); else p.reject(Error(a.error || "Player refused the command."));
    };
    const offLocal = native?.onPlayerLocalEvent?.(event => {
      if (stopped) return;
      if (event.type === "offline") {
        const disconnected = localDevice; localDevice = null; setTransport("realtime");
        for (const [key, p] of pending) if (p.target === disconnected) { clearTimeout(p.timer); pending.delete(key); p.reject(Error("Local Player disconnected; command outcome is unconfirmed.")); }
      }
      else if (event.type === "player_state") receive(event.payload);
      else if (event.type === "player_ack") ack(event.payload);
      else if (event.type === "player_library") receiveLibrary(event.payload);
    });
    let connectingLocal = false;
    const discoverLocal = async () => {
      if (stopped || localDevice || connectingLocal || !native?.playerLocalConnect) return;
      connectingLocal = true;
      try {
        const result = await native.playerLocalConnect(userId);
        if (!stopped && result.ok && result.deviceId) { localDevice = result.deviceId; setTransport("local IPC"); }
      } finally { connectingLocal = false; }
    };
    void discoverLocal().catch(() => {});
    const discovery = setInterval(() => void discoverLocal().catch(() => {}), 15000);
    setStatus("connecting");
    void (async () => {
      const session = (await supabase.auth.getSession()).data.session;
      if (stopped) return;
      if (!hasPlayerSession(session?.access_token)) throw Error("A full account session is required to connect Player. Sign in again in the desktop app.");
      await supabase.realtime.setAuth(session!.access_token);
      // Existing Player requires the source controller device to be registered under this auth session.
      const metadata = { name: "Rubix Launcher", platform: window.rubix?.isElectron ? "windows" : "web",
        client_version: import.meta.env.VITE_APP_VERSION || "development", capabilities: [] as Json, last_seen_at: new Date().toISOString() };
      const existing = await supabase.from("player_devices").select("device_id").eq("user_id", userId).eq("device_id", id).maybeSingle();
      if (stopped) return;
      if (existing.error) throw Error("Player device access could not be checked.");
      let registrationError = existing.data ? null : (await supabase.from("player_devices").insert({ user_id: userId, device_id: id, ...metadata })).error;
      if (existing.data || registrationError?.code === "23505") {
        // Existing grants intentionally prohibit UPDATE of ownership/primary-key columns.
        const result = await supabase.from("player_devices").update(metadata).eq("user_id", userId).eq("device_id", id);
        registrationError = result.error;
      }
      if (stopped) return;
      if (registrationError) throw Error("Player device registration was refused. Check this account's device access.");
      channel = supabase.channel(`connect:user:${userId}`, { config: { private: true, broadcast: { ack: true, self: false }, presence: { key: id } } });
      channel.on("presence", { event: "sync" }, () => {
        if (stopped || !channel) return;
        const previous = peers;
        peers = [...new Map((Object.values(channel.presenceState()).flat() as unknown[]).filter(validPresence).filter(d => d.deviceId !== id && d.capabilities.includes("playback")).map(d => [d.deviceId, d])).values()];
        setDevices(peers);
        setTarget(old => peers.some(d => d.deviceId === old) ? old : peers[0]?.deviceId ?? null);
        for (const key of Object.keys(live)) if (!peers.some(d => d.deviceId === key)) delete live[key];
        publish();
        for (const d of peers) if (!previous.some(p => p.deviceId === d.deviceId)) void send(d.deviceId, "state_request").catch(() => {});
      }).on("broadcast", { event: "player_state" }, ({ payload }) => receive(payload))
        .on("broadcast", { event: "player_progress" }, ({ payload }) => {
          if (!payload || typeof payload !== "object" || "queue" in payload || "track" in payload) return;
          const prev = live[payload.deviceId];
          if (prev && prev.epoch === payload.epoch && prev.playbackSessionId === payload.playbackSessionId) receive({ ...prev, ...payload });
        }).on("broadcast", { event: "player_ack" }, ({ payload }) => ack(payload))
        .on("broadcast", { event: "player_library" }, ({ payload }) => receiveLibrary(payload))
        .subscribe(state => {
          if (stopped) return;
          setStatus(state === "SUBSCRIBED" ? "online" : "offline");
          if (state === "SUBSCRIBED") {
            setError(null);
            void channel!.track({ deviceId: id, name: "Rubix Launcher", platform: window.rubix?.isElectron ? "windows" : "web", version: import.meta.env.VITE_APP_VERSION || "development", capabilities: [], serverId: null });
            for (const d of peers) void send(d.deviceId, "state_request").catch(() => {});
          } else if (["CLOSED", "CHANNEL_ERROR", "TIMED_OUT"].includes(state)) {
            pending.forEach(p => { clearTimeout(p.timer); p.reject(Error("Player disconnected; command outcome is unconfirmed.")); }); pending.clear();
            peers = []; for (const key of Object.keys(live)) delete live[key];
            setDevices([]); setTarget(null); publish();
            setError("Player connection is unavailable. Local game soundtracks remain available.");
          }
        });
    })().catch(e => { if (!stopped) { setStatus("offline"); setError(e.message); } });
    const timer = setInterval(publish, 2000);
    const heartbeat = setInterval(() => {
      if (!channel || stopped) return;
      void supabase.from("player_devices").update({ last_seen_at: new Date().toISOString() }).eq("user_id", userId).eq("device_id", id).then(() => {});
    }, 30000);
    return () => {
      stopped = true; offLocal?.(); clearInterval(discovery); void native?.playerLocalDisconnect?.(); clearInterval(timer); clearInterval(heartbeat); sendRef.current = undefined;
      pending.forEach(p => { clearTimeout(p.timer); p.reject(Error("Player connection closed.")); }); pending.clear();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [userId]);
  const state = target ? states[target] : undefined;
  return { devices, states, state, target, setTarget, status, error, playing, transport, artworks: Object.fromEntries(Object.entries(artworks).filter(([k])=>target && k.startsWith(target+":")).map(([k,v])=>[k.slice(k.indexOf(":")+1),v])), library: library?.deviceId === target ? library : null, artwork: artwork?.deviceId === target ? artwork.image : null,
    command: (type: CommandType, payload: Record<string, unknown> = {}) => target && sendRef.current ? sendRef.current(target, type, payload) : Promise.reject(Error("No online Player selected.")) };
}
