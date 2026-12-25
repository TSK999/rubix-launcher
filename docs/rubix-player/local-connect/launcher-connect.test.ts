// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ apply: vi.fn(), library: vi.fn(), authorized: true }));
vi.mock('../src/services/rubix/localPlayer', () => ({ applyLocalCommand: f.apply, applyTransferredState: vi.fn(), verifyDestination: vi.fn(), pauseLocal: vi.fn(), resumeLocal: vi.fn() }));
vi.mock('../src/services/rubix/launcherLibrary', () => ({ launcherLibrary: f.library }));
vi.mock('../src/services/rubix/localConnect', () => ({ startLocalConnect: vi.fn(), publishLocal: vi.fn() }));
vi.mock('../src/services/rubix/client', () => ({ rubixClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ in: async () => ({ error: null, data: f.authorized ? [{ revoked_at: null }, { revoked_at: null }] : [] }) }) }) }) }) }));
vi.mock('../src/services/rubix/identity', () => ({ deviceIdentity: () => '22222222-2222-4222-8222-222222222222', linkedServer: () => null, platform: () => 'windows', capabilities: () => ['playback','library'] }));
vi.mock('../src/services/rubix/handoff', () => ({ confirmedHandoff: vi.fn() }));
import { ConnectRuntime, useConnect } from '../src/services/rubix/connect';
import { makeCommand, type CommandType } from '../src/services/rubix/protocol';
const user = '11111111-1111-4111-8111-111111111111';
const source = '33333333-3333-4333-8333-333333333333';
beforeEach(() => { f.authorized = true; f.apply.mockReset().mockResolvedValue(undefined); f.library.mockReset().mockResolvedValue({ items: [] }); useConnect.setState({ devices: [] }); });
it('acknowledges authorized local controls even before presence sync and without waiting for state broadcasts', async () => {
  const runtime = new ConnectRuntime(user, 'test');
  vi.spyOn(runtime, 'publish').mockImplementation(() => new Promise(() => {}));
  const cases: [CommandType, Record<string, unknown>][] = [['play',{}],['pause',{}],['next',{}],['previous',{}],['volume',{volume:.4}],['shuffle',{shuffle:true}],['repeat',{repeat:'all'}],['queue',{tracks:[{id:'song',title:'Theme'}],index:0,serverId:user}]];
  for (const [type, payload] of cases) {
    const cmd = makeCommand(source, runtime.device, type, payload, null);
    const ack = await runtime.receive(cmd, true);
    expect(ack).toMatchObject({ ok: true, commandId: cmd.id, sourceDeviceId: runtime.device, targetDeviceId: source });
  }
  expect(f.apply).toHaveBeenCalledTimes(cases.length);
});
it('rejects revoked/unregistered callers with an explicit negative acknowledgement and does not execute', async () => {
  f.authorized = false;
  const runtime = new ConnectRuntime(user, 'test');
  const ack = await runtime.receive(makeCommand(source, runtime.device, 'pause', {}, null), true);
  expect(ack).toMatchObject({ ok: false, error: 'Device has been revoked.' });
  expect(f.apply).not.toHaveBeenCalled();
});
it('returns execution failures and deduplicates retried commands instead of faking success', async () => {
  f.apply.mockRejectedValue(Error('Audio device unavailable'));
  const runtime = new ConnectRuntime(user, 'test');
  const cmd = makeCommand(source, runtime.device, 'play', {}, null);
  expect(await runtime.receive(cmd, true)).toMatchObject({ ok:false, error:'Audio device unavailable' });
  expect(await runtime.receive(cmd, true)).toMatchObject({ ok:false, commandId:cmd.id });
  expect(f.apply).toHaveBeenCalledTimes(1);
});
it('routes catalogue and artwork requests to Player and acknowledges their bounded results', async () => {
  const runtime = new ConnectRuntime(user, 'test');
  for (const payload of [{scope:'albums',offset:0},{scope:'artwork',id:'cover-1'}]) {
    expect(await runtime.receive(makeCommand(source, runtime.device, 'library_request', payload, null), true)).toMatchObject({ ok:true });
  }
  expect(f.library).toHaveBeenCalledTimes(2);
});
