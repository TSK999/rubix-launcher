import { useState } from 'react';
import { toast } from 'sonner';
import { useConsole } from '../ConsoleContext';
import { ActionRow, InfoRow, StepperRow, ToggleRow, Unavailable } from '../ui';
import type { CommandType } from '../playerProtocol';
export function PlayerControls() {
  const { player } = useConsole();
  const state = player.state;
  const [category, setCategory] = useState('albums');
  const [offset, setOffset] = useState(0);
  const capabilities = player.devices.find(d => d.deviceId === player.target)?.capabilities || [];
  const catalog = capabilities.includes('library');
  const command = (type: CommandType, payload = {}) => void player.command(type, payload).catch((e: Error) => toast.error(e.message));
  return <div className="space-y-1">
    <p className="text-sm uppercase tracking-widest text-primary">Rubix Connect · {player.status} · {player.transport}</p>
    {player.devices.map(d => <ActionRow key={d.deviceId} label={d.name} value={player.target === d.deviceId ? 'Connected' : 'Select device'} onClick={() => player.setTarget(d.deviceId)} />)}
    {!player.devices.length && <Unavailable>{player.error || 'Open Rubix Player and sign in to the same account. Online playback devices connect automatically.'}</Unavailable>}
    {catalog && <>
      <div data-nav-row="" className="flex gap-2">{['albums','artists','playlists'].map(scope => <ActionRow key={scope} label={`Browse ${scope}`} onClick={() => { setCategory(scope); setOffset(0); command('library_request', { scope, offset: 0 }); }} />)}</div>
      {player.library && <div className="max-h-64 overflow-y-auto">
        {player.library.data.name && <p className="text-lg">{player.library.data.name}</p>}
        {player.library.data.items?.map(item => <ActionRow key={item.id} label={item.name} value={item.artist} onClick={() => command('library_request', { scope: player.library!.scope === 'artists' ? 'artist' : player.library!.scope === 'playlists' ? 'playlist' : 'album', id: item.id })} />)}
        {player.library.data.tracks?.map((t,i, tracks) => <ActionRow key={t.id} label={t.title} value="Play in Player" onClick={() => state && command('queue', { tracks, index: i, serverId: state.serverId })} />)}
        {!player.library.data.items?.length && !player.library.data.tracks?.length && <p className="text-sm text-foreground/60">No items on this page.</p>}
        {['albums','artists','playlists'].includes(player.library.scope) && <ActionRow label="Next library page" onClick={() => { const next = offset + 40; setOffset(next); command('library_request', { scope: category, offset: next }); }} />}
      </div>}
    </>}
    {state && <>
      {player.artwork && <img src={player.artwork} alt="Player album artwork" className="h-24 w-24 rounded-lg object-cover" />}
      {catalog && state.track?.coverArt && <ActionRow label="Show album artwork" onClick={() => command('library_request', { scope: 'artwork', id: state.track!.coverArt })} />}
      <InfoRow label={state.track?.title || 'Nothing queued'} value={state.track?.artist || state.status} />
      <div data-nav-row="" className="flex gap-2">
        <ActionRow label="Previous" onClick={() => command('previous')} />
        <ActionRow label={state.status === 'playing' ? 'Pause Player' : 'Play Player'} onClick={() => command(state.status === 'playing' ? 'pause' : 'play')} />
        <ActionRow label="Next" onClick={() => command('next')} />
      </div>
      {capabilities.includes('volume') && <StepperRow label="Player volume" display={`${Math.round(state.volume * 100)}%`} onStep={d => command('volume', { volume: Math.max(0, Math.min(1, state.volume + d * 0.1)) })} />}
      <ToggleRow label="Shuffle" value={state.shuffle} onChange={shuffle => command('shuffle', { shuffle })} />
      <ActionRow label="Repeat" value={state.repeat} onClick={() => command('repeat', { repeat: state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off' })} />
      <p className="pt-2 text-sm text-foreground/60">{state.queue.length} tracks · Playback stays in Rubix Player</p>
      <div className="max-h-48 overflow-y-auto">
        {state.queue.map((t, i) => <ActionRow key={`${i}:${t.id}`} label={`${i === state.index ? '▶ ' : ''}${t.title}`} value={t.artist} onClick={() => command('queue', { tracks: state.queue, index: i, serverId: state.serverId })} />)}
      </div>
    </>}
  </div>;
}
