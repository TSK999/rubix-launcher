import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Disc3, ListMusic, Pause, Play, Repeat, Shuffle, SkipBack, SkipForward } from 'lucide-react';
import { useConsole } from '../ConsoleContext';
import { NavButton } from '../Focus';
import { StepperRow, Unavailable } from '../ui';
import { interpolatePosition, type CommandType } from '../playerProtocol';
import { cn } from '@/lib/utils';

export function PlayerControls({ compact = true }: { compact?: boolean }) {
  const { player } = useConsole();
  const state = player.state;
  const [category, setCategory] = useState('albums');
  const [offset, setOffset] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const capabilities = player.devices.find(d => d.deviceId === player.target)?.capabilities || [];
  const catalog = capabilities.includes('library');
  const command = (type: CommandType, payload = {}) => void player.command(type, payload).catch((e: Error) => toast.error(e.message));
  useEffect(() => {
    if (!compact && catalog && player.target) command('library_request', { scope: 'albums', offset: 0 });
    // Once for each selected device, not on every position update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.target, catalog, compact]);
  const round = 'grid h-14 w-14 shrink-0 place-items-center rounded-full bg-foreground/10 focus:bg-foreground focus:text-background';
  const button = (label: string, icon: React.ReactNode, type: CommandType, payload = {}, active = false) =>
    <NavButton aria-label={label} aria-pressed={active} className={cn(round, active && 'text-primary')} onClick={() => command(type, payload)}>{icon}</NavButton>;
  const time = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
  const position = state ? interpolatePosition(state) : 0;
  return <section className="relative isolate min-w-0 space-y-6" aria-label="Rubix Player controls">
    {!compact && player.artwork && <div className="pointer-events-none absolute -inset-8 -z-10 overflow-hidden opacity-20" aria-hidden="true"><img src={player.artwork} alt="" className="h-full w-full scale-110 object-cover blur-3xl" /></div>}
    {player.devices.length > 1 && <div data-nav-row="" className="flex gap-3">{player.devices.map(d => <NavButton key={d.deviceId} aria-pressed={player.target === d.deviceId} className="rounded-full bg-foreground/10 px-5 py-2" onClick={() => player.setTarget(d.deviceId)}>{d.name}</NavButton>)}</div>}
    {!player.devices.length && <Unavailable>Open Rubix Player and sign in to the same account. Your music stays in Player; connection details are in Settings.</Unavailable>}
    {state && <>
      <div className={cn('flex min-w-0 items-center gap-8', compact ? 'gap-4' : 'py-4')}>
        <div className={cn('shrink-0 overflow-hidden rounded-xl bg-foreground/10 shadow-2xl', compact ? 'h-24 w-24' : 'h-64 w-64')}>
          {player.artwork ? <img src={player.artwork} alt="Player album artwork" className="h-full w-full object-cover" /> : <Disc3 className="h-full w-full p-8 text-foreground/40" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-[0.2em] text-primary">{state.status === 'playing' ? 'Now playing' : state.status} · Rubix Player</p>
          <h1 className={cn('mt-3 truncate font-light', compact ? 'text-2xl' : 'text-5xl')}>{state.track?.title || 'Nothing queued'}</h1>
          <p className="mt-2 truncate text-xl text-foreground/65">{state.track?.artist}</p>
          {state.duration > 0 && <div className="mt-6 max-w-xl">
            <div role="progressbar" aria-label="Playback timeline" aria-valuemin={0} aria-valuemax={state.duration} aria-valuenow={Math.floor(position)} className="h-1 overflow-hidden rounded-full bg-foreground/20"><div className="h-full bg-foreground transition-[width] duration-1000" style={{ width: `${Math.min(100, position / state.duration * 100)}%` }} /></div>
            <div className="mt-2 flex justify-between text-xs tabular-nums text-foreground/55"><span>{time(position)}</span><span>{time(state.duration)}</span></div>
          </div>}
          <div data-nav-row="" className="mt-5 flex flex-wrap gap-3">
            {button('Previous', <SkipBack className="h-5 w-5" />, 'previous')}
            {button(state.status === 'playing' ? 'Pause Player' : 'Play Player', state.status === 'playing' ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6" />, state.status === 'playing' ? 'pause' : 'play')}
            {button('Next', <SkipForward className="h-5 w-5" />, 'next')}
            {capabilities.includes('shuffle') && button('Shuffle', <Shuffle className="h-5 w-5" />, 'shuffle', { shuffle: !state.shuffle }, state.shuffle)}
            {capabilities.includes('repeat') && button(`Repeat: ${state.repeat}`, <Repeat className="h-5 w-5" />, 'repeat', { repeat: state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off' }, state.repeat !== 'off')}
            <NavButton aria-label="Expand queue" aria-expanded={queueOpen} className={round} onClick={() => setQueueOpen(!queueOpen)}><ListMusic className="h-5 w-5" /></NavButton>
          </div>
        </div>
      </div>
      {capabilities.includes('volume') && <div className="max-w-xl"><StepperRow label="Player volume" display={`${Math.round(state.volume * 100)}%`} onStep={d => command('volume', { volume: Math.max(0, Math.min(1, state.volume + d * 0.1)) })} /></div>}
      {queueOpen && <div className="rubix-scroll-dark max-h-64 space-y-1 overflow-y-auto" aria-label="Player queue">{state.queue.map((t, i) => <NavButton key={`${i}:${t.id}`} className="flex w-full min-w-0 items-center gap-4 rounded-lg px-4 py-3 text-left focus:bg-foreground/15" onClick={() => command('queue', { tracks: state.queue, index: i, serverId: state.serverId })}><span className="w-6 shrink-0 text-primary">{i === state.index ? '▶' : i + 1}</span><span className="min-w-0"><span className="block truncate">{t.title}</span><span className="block truncate text-sm text-foreground/55">{t.artist}</span></span></NavButton>)}</div>}
    </>}
    {catalog && !compact && <>
      <div data-nav-row="" className="flex gap-6">{['albums', 'artists', 'playlists'].map(scope => <NavButton key={scope} aria-label={`Browse ${scope}`} aria-pressed={category === scope} className={cn('rounded-full px-5 py-2 text-lg capitalize focus:bg-foreground/15', category === scope ? 'text-foreground' : 'text-foreground/50')} onClick={() => { setCategory(scope); setOffset(0); command('library_request', { scope, offset: 0 }); }}>{scope}</NavButton>)}</div>
      <div data-nav-row="" className="rubix-scroll-dark flex gap-5 overflow-x-auto py-3">
        {player.library?.data.items?.map(item => <NavButton key={item.id} className="w-44 shrink-0 rounded-lg p-2 text-left focus:bg-foreground/10" onClick={() => command('library_request', { scope: player.library!.scope === 'artists' ? 'artist' : player.library!.scope === 'playlists' ? 'playlist' : 'album', id: item.id })}><div className="mb-3 grid h-36 place-items-center rounded-lg bg-foreground/10">{item.coverArt && player.artworks[item.coverArt] ? <img src={player.artworks[item.coverArt]} alt="" className="h-full w-full rounded-lg object-cover" /> : <Disc3 className="h-12 w-12 text-foreground/40" />}</div><span className="block truncate text-lg">{item.name}</span><span className="block truncate text-sm text-foreground/55">{item.artist}</span></NavButton>)}
      </div>
      {player.library?.data.name && <h2 className="text-2xl font-light">{player.library.data.name}</h2>}
      {player.library?.data.tracks?.map((t, i, tracks) => <NavButton key={t.id} className="block w-full truncate rounded-lg px-4 py-3 text-left focus:bg-foreground/10" onClick={() => state && command('queue', { tracks, index: i, serverId: state.serverId })}>{t.title}</NavButton>)}
      {player.library && ['albums','artists','playlists'].includes(player.library.scope) && player.library.data.items?.length === 40 && <NavButton className="rounded-full bg-foreground/10 px-6 py-3" onClick={() => { const next = offset + 40; setOffset(next); command('library_request', { scope: category, offset: next }); }}>Next library page</NavButton>}
    </>}
  </section>;
}
