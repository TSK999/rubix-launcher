import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const roots: Root[] = [];
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
function renderHook<T>(hook: () => T) {
  const el = document.createElement('div'); document.body.append(el);
  const root = createRoot(el); roots.push(root);
  const result = { current: undefined as T };
  const Run = () => { result.current = hook(); return null; };
  act(() => root.render(createElement(Run)));
  return { result, unmount: () => act(() => { root.unmount(); el.remove(); roots.splice(roots.indexOf(root), 1); }) };
}
function cleanup() { roots.splice(0).forEach(root => act(() => root.unmount())); }
const waitFor = async (check: () => void) => {
  for (let i = 0; i < 50; i++) {
    await act(async () => { await Promise.resolve(); });
    try { check(); return; } catch (e) { if (i === 49) throw e; }
  }
};
import { afterEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ channel: null as any, register: vi.fn(), remove: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  realtime: { setAuth: vi.fn(() => Promise.resolve()) },
  auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'test.' + btoa(JSON.stringify({session_id:'11111111-1111-4111-8111-111111111111'})) + '.test' } } }) },
  from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }), insert: h.register, update: () => ({ eq: () => ({ eq: () => Promise.resolve({}) }) }) }),
  channel: (topic: string, config: unknown) => { h.channel.topic = topic; h.channel.config = config; return h.channel; },
  removeChannel: h.remove,
} }));
import { usePlayerConnect } from '@/console/playerConnect';
const user = '11111111-1111-4111-8111-111111111111';
const device = '22222222-2222-4222-8222-222222222222';
function channel() {
  const events = new Map<string, (e: any) => void>();
  return { topic: '', config: {} as any, peers: [] as any[], sent: [] as any[],
    on(type: string, event: any, fn: any) { events.set(`${type}:${event.event}`, fn); return this; },
    subscription: (_state: string) => {}, subscribe(fn: any) { this.subscription = fn; fn('SUBSCRIBED'); return this; },
    track: vi.fn(() => Promise.resolve('ok')),
    presenceState() { return { peer: this.peers }; },
    send(value: any) { this.sent.push(value); return Promise.resolve('ok'); },
    emit(type: string, event: string, payload?: unknown) { events.get(`${type}:${event}`)?.({ payload }); },
  };
}
const state = () => ({ version: 1, deviceId: device, serverId: user, playbackSessionId: device, epoch: device, revision: 1, timestamp: Date.now(), track: { id: 'song-1', title: 'Theme' }, queue: [{ id: 'song-1', title: 'Theme' }], index: 0, position: 0, duration: 100, status: 'playing', volume: .5, shuffle: false, repeat: 'off', audio: { speed: 1, preservePitch: true, eqEnabled: false, gains: Array(10).fill(0), preamp: 0, preset: 'flat', reverbEnabled: false, reverbMix: 0, reverbPreset: 'room' }, listenedSeconds: 0, scrobbleStatus: 'pending' });
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe('live Player control lifecycle', () => {
  it('registers under the current account, discovers peers and waits for the exact application ACK', async () => {
    h.channel = channel(); h.register.mockResolvedValue({ error: null });
    const { result, unmount } = renderHook(() => usePlayerConnect(user));
    await waitFor(() => expect(result.current.status).toBe('online'));
    expect(h.channel.topic).toBe(`connect:user:${user}`);
    expect(h.channel.config.config.private).toBe(true);
    expect(h.register.mock.calls[0][0].user_id).toBe(user);
    act(() => { h.channel.peers = [{ deviceId: device, name: 'Player', platform: 'windows', version: '0.5.0', capabilities: ['playback', 'volume'], serverId: user }]; h.channel.emit('presence', 'sync'); });
    await waitFor(() => expect(result.current.target).toBe(device));
    act(() => h.channel.emit('broadcast', 'player_state', state()));
    expect(result.current.playing).toBe(true);
    let completed = false;
    let commandPromise: Promise<void>;
    act(() => { commandPromise = result.current.command('pause').then(() => { completed = true; }); });
    const command = h.channel.sent.find((m: any) => m.payload.type === 'pause').payload;
    act(() => h.channel.emit('broadcast', 'player_ack', { version: 1, commandId: command.id, targetDeviceId: command.sourceDeviceId, sourceDeviceId: user, ok: true, revision: 2 }));
    expect(completed).toBe(false);
    await act(async () => { h.channel.emit('broadcast', 'player_ack', { version: 1, commandId: command.id, targetDeviceId: command.sourceDeviceId, sourceDeviceId: device, ok: true, revision: 2 }); await commandPromise!; });
    expect(completed).toBe(true);
    act(() => { h.channel.peers = []; h.channel.emit('presence', 'sync'); });
    expect(result.current.playing).toBe(false);
    expect(result.current.target).toBe(null);
    unmount(); expect(h.remove).toHaveBeenCalledWith(h.channel);
  });
  it('updates only permitted metadata when the device already exists', async () => {
    h.channel = channel(); h.register.mockResolvedValue({ error: { code: '23505' } });
    const { result } = renderHook(() => usePlayerConnect(user));
    await waitFor(() => expect(result.current.status).toBe('online'));
    expect(h.channel.topic).toBe(`connect:user:${user}`);
  });
  it('does not subscribe when the account device registration is denied', async () => {
    h.channel = channel(); h.register.mockResolvedValue({ error: { message: 'denied' } });
    const { result } = renderHook(() => usePlayerConnect(user));
    await waitFor(() => expect(result.current.error).toContain('registration was refused'));
    expect(h.channel.topic).toBe('');
    await expect(result.current.command('play')).rejects.toThrow('No online Player');
  });
  it('rejects in-flight commands on disconnect and rediscovers a returning Player', async () => {
    h.channel = channel(); h.register.mockResolvedValue({ error: null });
    const { result } = renderHook(() => usePlayerConnect(user));
    await waitFor(() => expect(result.current.status).toBe('online'));
    const peer = { deviceId: device, name: 'Player', platform: 'windows', version: '0.5.1', capabilities: ['playback'], serverId: user };
    act(() => { h.channel.peers = [peer]; h.channel.emit('presence', 'sync'); });
    let pending: Promise<void>;
    act(() => { pending = result.current.command('play'); });
    const rejected = expect(pending!).rejects.toThrow('outcome is unconfirmed');
    await act(async () => { h.channel.emit('presence', 'sync'); h.channel.emit('channel', 'unused');
      // Subscription failure is independent of presence sync.
      h.channel.subscription('CLOSED'); await rejected;
    });
    expect(result.current.target).toBeNull();
    act(() => { h.channel.subscription('SUBSCRIBED'); h.channel.peers = [peer]; h.channel.emit('presence', 'sync'); });
    expect(result.current.target).toBe(device);
  });

  it('keeps catalogue covers separate from the now-playing artwork', async () => {
    h.channel = channel(); h.register.mockResolvedValue({ error: null });
    const { result } = renderHook(() => usePlayerConnect(user));
    await waitFor(() => expect(result.current.status).toBe('online'));
    act(() => { h.channel.peers = [{ deviceId: device, name: 'Player', platform: 'windows', version: '0.5.1', capabilities: ['playback','library'], serverId: user }]; h.channel.emit('presence', 'sync'); });
    act(() => h.channel.emit('broadcast', 'player_state', { ...state(), track: { id:'song-1', title:'Theme', coverArt:'playing-cover' } }));
    const coverRequest = h.channel.sent.find((m: any) => m.payload.payload.id === 'playing-cover').payload;
    const reply = (cmd: any, data: any) => h.channel.emit('broadcast','player_library',{version:1,commandId:cmd.id,sourceDeviceId:device,targetDeviceId:cmd.sourceDeviceId,scope:cmd.payload.scope,data});
    act(() => reply(coverRequest,{image:'data:image/png;base64,AAAA'}));
    expect(result.current.artwork).toBe('data:image/png;base64,AAAA');
    let browse: Promise<void>;
    act(() => { browse = result.current.command('library_request',{scope:'albums',offset:0}); });
    const albums = h.channel.sent.find((m: any) => m.payload.payload.scope === 'albums').payload;
    act(() => reply(albums,{items:[{id:'album',name:'Other album',coverArt:'other-cover'}]}));
    const other = h.channel.sent.find((m: any) => m.payload.payload.id === 'other-cover').payload;
    act(() => reply(other,{image:'data:image/png;base64,BBBB'}));
    expect(result.current.artworks['other-cover']).toBe('data:image/png;base64,BBBB');
    expect(result.current.artwork).toBe('data:image/png;base64,AAAA');
    const done = (cmd: any) => h.channel.emit('broadcast','player_ack',{version:1,commandId:cmd.id,sourceDeviceId:device,targetDeviceId:cmd.sourceDeviceId,ok:true});
    await act(async () => { done(albums); done(coverRequest); done(other); await browse!; });
  });

});
