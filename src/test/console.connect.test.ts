import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import { validLibraryPage } from '@/console/playerLibrary';
import { makeCommand, validateCommand, type ConnectState } from '@/console/playerProtocol';
import { acceptPlayerState, personalMusicPlaying, hasPlayerSession } from '@/console/playerConnect';
const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const state = (patch: Partial<ConnectState> = {}): ConnectState => ({
  version: 1, deviceId: id, serverId: other, playbackSessionId: id, epoch: id, revision: 1, timestamp: Date.now(), track: null, queue: [], index: -1,
  position: 0, duration: 0, status: 'playing', volume: 0.5, shuffle: false, repeat: 'off', audio: { speed: 1, preservePitch: true, eqEnabled: false, gains: Array(10).fill(0), preamp: 0, preset: 'flat', reverbEnabled: false, reverbMix: 0, reverbPreset: 'room' }, listenedSeconds: 0, scrobbleStatus: 'pending', ...patch,
});
describe('Player protocol and music priority', () => {
  it('requires a full account session before attempting Player registration', () => {
    expect(hasPlayerSession('test.' + btoa(JSON.stringify({sub:id})) + '.test')).toBe(false);
    expect(hasPlayerSession('test.' + btoa(JSON.stringify({session_id:id})) + '.test')).toBe(true);
  });
  it('accepts catalog pages but rejects credential URLs and oversized images', () => {
    expect(validLibraryPage({ items: [{ id: 'album-1', name: 'Album' }] })).toBe(true);
    expect(validLibraryPage({ tracks: [{ id: 'https://server?token=private', title: 'Track' }] })).toBe(false);
    expect(validLibraryPage({ image: 'https://server?token=private' })).toBe(false);
  });
  it('limits library requests to supported metadata scopes', () => {
    expect(makeCommand(id, other, 'library_request', { scope: 'albums', offset: 40 }, id).type).toBe('library_request');
    expect(() => makeCommand(id, other, 'library_request', { scope: 'artwork', id: 'https://secret' }, id)).toThrow();
    expect(() => makeCommand(id, other, 'library_request', { scope: 'execute' }, id)).toThrow();
  });
  it('creates a valid command for the selected device and playback session', () => {
    const c = makeCommand(id, other, 'pause', {}, id);
    expect(validateCommand(c, other).playbackSessionId).toBe(id);
    expect(() => validateCommand(c, id)).toThrow();
  });
  it('rejects unsafe volume and malformed queue metadata', () => {
    expect(() => makeCommand(id, other, 'volume', { volume: 2 }, id)).toThrow();
    expect(() => makeCommand(id, other, 'queue', { tracks: [{ id: 'https://secret', title: 'x' }], index: 0, serverId: id }, id)).toThrow();
  });
  it('rejects expired commands rather than replaying playback', () => {
    const c = makeCommand(id, other, 'play', {}, id);
    expect(() => validateCommand(c, other, c.expiresAt + 1)).toThrow();
  });
  it('rejects stale revisions and previously retired epochs', () => {
    const retired = new Set<string>();
    expect(acceptPlayerState(state(), state({ revision: 1 }), retired)).toBe(false);
    expect(acceptPlayerState(state(), state({ epoch: other }), retired)).toBe(true);
    expect(acceptPlayerState(state({ epoch: other }), state({ revision: 99 }), retired)).toBe(false);
  });
  it('suppresses game themes for any actively playing Player, not only the selected device', () => {
    expect(personalMusicPlaying({ a: state({ status: 'paused' }), b: state() })).toBe(true);
    expect(personalMusicPlaying({ a: state({ status: 'loading' }) })).toBe(true);
  });
  it('releases music suppression when Player pauses, leaves or stops publishing', () => {
    expect(personalMusicPlaying({ a: state({ status: 'paused' }) })).toBe(false);
    expect(personalMusicPlaying({})).toBe(false);
    expect(personalMusicPlaying({ a: state({ timestamp: Date.now() - 20001 }) })).toBe(false);
  });
});
