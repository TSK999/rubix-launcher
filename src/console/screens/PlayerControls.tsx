import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Disc3, ListMusic, Loader2, Pause, Play, Repeat, Shuffle, SkipBack, SkipForward, X } from 'lucide-react';
import { useConsole } from '../ConsoleContext';
import { FocusScope, NavButton } from '../Focus';
import { StepperRow, Unavailable } from '../ui';
import { interpolatePosition, type CommandType } from '../playerProtocol';
import { cn } from '@/lib/utils';

const time = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
export function PlayerControls({ compact = true }: { compact?: boolean }) {
  const { player } = useConsole();
  const state = player.state;
  const [category, setCategory] = useState('albums');
  const [offset, setOffset] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const selected = useRef<HTMLButtonElement | null>(null);
  const selectedId = useRef<string | null>(null);
  const catalogRoot = useRef<HTMLElement | null>(null);
  const [clock, setClock] = useState(Date.now());
  const requestId = useRef(0);
  const capabilities = player.devices.find(d => d.deviceId === player.target)?.capabilities || [];
  const catalog = capabilities.includes('library');
  const command = (type: CommandType, payload = {}) => void player.command(type, payload).catch((e: Error) => toast.error(e.message));
  const request = (scope: string, page = offset, id?: string) => {
    const ticket = ++requestId.current;
    setLoading(true); setCatalogError('');
    void player.command('library_request', { scope, ...(id ? { id } : { offset: page }) }).catch((e: Error) => {
      if (requestId.current !== ticket) return;
      setCatalogError(e.message); setLoading(false);
    });
  };
  useEffect(() => {
    setBrowsing(false); setOffset(0); setCategory('albums'); setQueueOpen(false);
    if (!compact && catalog && player.target) request('albums', 0);
    return () => { requestId.current++; };
    // Device-specific presentation only; wire protocol stays unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.target, catalog, compact]);
  useEffect(() => { if (player.library) setLoading(false); }, [player.library]);
  useEffect(() => {
    if (state?.status !== 'playing') return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [state?.status]);
  const position = state ? interpolatePosition(state, Math.max(clock, state.timestamp)) : 0;
  const round = 'grid h-14 w-14 shrink-0 place-items-center rounded-full bg-foreground/10 focus:bg-foreground focus:text-background';
  const button = (label: string, icon: React.ReactNode, type: CommandType, payload = {}, active = false) =>
    <NavButton aria-label={label} aria-pressed={active} className={cn(round, active && 'text-primary')} onClick={() => command(type, payload)}>{icon}</NavButton>;
  const backToCatalog = () => { setBrowsing(false); request(category, offset); };
  useEffect(() => {
    if (browsing || loading || !selectedId.current) return;
    const button = Array.from(catalogRoot.current?.querySelectorAll<HTMLButtonElement>("[data-catalog-id]") ?? []).find(b => b.dataset.catalogId === selectedId.current);
    button?.focus();
  }, [browsing, loading, player.library]);
  const content = <>
    {loading && <p role="status" className="flex items-center gap-3 py-6 text-foreground/55"><Loader2 className="h-5 w-5 animate-spin" />Loading Player library…</p>}
    {catalogError && <Unavailable>{catalogError}</Unavailable>}
    {!loading && !catalogError && player.library?.data.name && <h2 className="mb-4 text-2xl font-light">{player.library.data.name}</h2>}
    {!loading && !catalogError && player.library?.scope === "artists" && player.library.data.items?.length && !player.library.data.items.some(item => item.coverArt) ? <p className="text-sm text-foreground/50">This Player version does not supply artist portraits. Playback and browsing remain available.</p> : null}
    {!loading && !catalogError && <div data-nav-row="" className="rubix-scroll-dark flex gap-5 overflow-x-auto p-2 pb-5">
      {player.library?.data.items?.map(item => <NavButton key={item.id} data-catalog-id={item.id} className="w-44 shrink-0 rounded-xl p-2 text-left focus:bg-foreground/10" onClick={e => {
        selected.current = e.currentTarget; selectedId.current = item.id;
        setBrowsing(true);
        request(player.library!.scope === 'artists' ? 'artist' : player.library!.scope === 'playlists' ? 'playlist' : 'album', 0, item.id);
      }}><div className="mb-3 grid h-36 place-items-center overflow-hidden rounded-xl bg-foreground/10">{item.coverArt && player.artworks[item.coverArt] ? <img src={player.artworks[item.coverArt]} alt="" className="h-full w-full object-cover" /> : <Disc3 className="h-12 w-12 text-foreground/40" />}</div><span className="block truncate text-lg">{item.name}</span><span className="block truncate text-sm text-foreground/55">{item.artist}</span></NavButton>)}
    </div>}
    {!loading && !catalogError && player.library?.data.tracks?.map((t, i, tracks) => <NavButton key={t.id} disabled={!state} className="flex w-full min-w-0 items-center gap-4 rounded-lg px-4 py-3 text-left focus:bg-foreground/10" onClick={() => state && command('queue', { tracks, index: i, serverId: state.serverId })}><span className="w-6 shrink-0 text-foreground/40">{i + 1}</span><span className="min-w-0 flex-1 truncate">{t.title}</span>{t.duration !== undefined && <span className="text-sm tabular-nums text-foreground/50">{time(t.duration)}</span>}</NavButton>)}
    {!loading && !catalogError && player.library && !player.library.data.items?.length && !player.library.data.tracks?.length && <Unavailable>No items in this Player library.</Unavailable>}
  </>;
  return <section ref={catalogRoot} className="relative isolate min-w-0 space-y-6" aria-label="Rubix Player controls">
    {!compact && player.artwork && <div className="pointer-events-none absolute -inset-8 -z-10 overflow-hidden opacity-20" aria-hidden="true"><img src={player.artwork} alt="" className="h-full w-full scale-110 object-cover blur-3xl" /></div>}
    {player.devices.length > 1 && <div data-nav-row="" className="flex gap-3">{player.devices.map(d => <NavButton key={d.deviceId} aria-pressed={player.target === d.deviceId} className="rounded-full bg-foreground/10 px-5 py-2" onClick={() => player.setTarget(d.deviceId)}>{d.name}</NavButton>)}</div>}
    {!player.devices.length && <Unavailable>Open Rubix Player and sign in to the same account. Your music stays in Player; connection details are in Settings.</Unavailable>}
    {!!player.devices.length && !state && <Unavailable>Waiting for playback state from Player. No playback has been confirmed.</Unavailable>}
    {player.error && <Unavailable>{player.error}</Unavailable>}
    {state && <>
      <div className={cn('flex min-w-0 items-center gap-8', compact ? 'gap-4' : 'py-4')}>
        <div className={cn('shrink-0 overflow-hidden rounded-xl bg-foreground/10 shadow-2xl', compact ? 'h-24 w-24' : 'h-[min(22vw,16rem)] w-[min(22vw,16rem)]')}>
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
            <NavButton aria-label="Expand queue" aria-expanded={queueOpen} disabled={!capabilities.includes('queue')} className={round} onClick={() => setQueueOpen(true)}><ListMusic className="h-5 w-5" /></NavButton>
          </div>
          {capabilities.includes('volume') && <div className="mt-5 max-w-xl"><StepperRow label="Player volume" display={`${Math.round(state.volume * 100)}%`} onStep={d => command('volume', { volume: Math.max(0, Math.min(1, state.volume + d * 0.1)) })} /></div>}
        </div>
      </div>
      {queueOpen && <div className="fixed inset-0 z-[60] bg-background/50" onClick={() => setQueueOpen(false)}><FocusScope onBack={() => setQueueOpen(false)} onClick={e => e.stopPropagation()} className="absolute bottom-[4vh] right-[3vw] top-[4vh] flex w-[min(30rem,88vw)] flex-col rounded-2xl bg-background/95 p-6 shadow-2xl backdrop-blur-2xl" role="dialog" aria-label="Player queue">
        <div className="mb-5 flex items-center justify-between"><h2 className="text-2xl font-light">Playback queue</h2><NavButton navDefault aria-label="Close queue" onClick={() => setQueueOpen(false)} className="rounded-full p-3"><X className="h-5 w-5" /></NavButton></div>
        <div className="rubix-scroll-dark min-h-0 flex-1 space-y-2 overflow-y-auto p-2" onClick={e => e.stopPropagation()}>{state.queue.map((t, i) => <NavButton key={`${i}:${t.id}`} aria-current={i === state.index ? 'true' : undefined} className={cn('flex w-full min-w-0 items-center gap-3 rounded-lg p-3 text-left focus:bg-foreground/15', i === state.index && 'bg-primary/10')} onClick={() => command('queue', { tracks: state.queue, index: i, serverId: state.serverId })}>
          <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-foreground/10">{t.coverArt && player.artworks[t.coverArt] ? <img src={player.artworks[t.coverArt]} alt="" className="h-full w-full object-cover" /> : <Disc3 className="h-6 w-6 text-foreground/40" />}</span>
          <span className="min-w-0 flex-1"><span className="block truncate">{t.title}</span><span className="block truncate text-sm text-foreground/55">{t.artist}</span></span>
          {t.duration !== undefined && <span className="text-xs tabular-nums text-foreground/50">{time(t.duration)}</span>}
          {i === state.index ? <span className="flex h-5 w-5 shrink-0 items-end gap-0.5 text-primary" aria-label={state.status === 'playing' ? 'Playing' : 'Paused'}>{[0,1,2].map(n => <span key={n} className={cn('w-1 rounded-sm bg-current', state.status === 'playing' && 'console-equalizer')} style={{ height: `${[50,100,70][n]}%`, animationDelay: `${n * .15}s` }} />)}</span> : <span className="w-5 text-center text-xs text-foreground/40">{i + 1}</span>}
        </NavButton>)}</div>
        {!state.queue.length && <Unavailable>No tracks queued in Player.</Unavailable>}
      </FocusScope></div>}
    </>}
    {catalog && !compact && <>
      <div data-nav-row="" className="flex gap-6">{['albums', 'artists', 'playlists'].map(scope => <NavButton key={scope} aria-label={`Browse ${scope}`} aria-pressed={category === scope} className={cn('rounded-full px-5 py-2 text-lg capitalize focus:bg-foreground/15', category === scope ? 'text-foreground' : 'text-foreground/50')} onClick={() => { selected.current = null; selectedId.current = null; setBrowsing(false); setCategory(scope); setOffset(0); request(scope, 0); }}>{scope}</NavButton>)}</div>
      {browsing ? <FocusScope onBack={backToCatalog} autoFocus={true}><NavButton navDefault onClick={backToCatalog} className="mb-4 flex items-center gap-2 rounded-full bg-foreground/10 px-5 py-3"><ArrowLeft className="h-5 w-5" />Back to {category}</NavButton>{content}</FocusScope> : content}
      {!browsing && !loading && player.library && ['albums','artists','playlists'].includes(player.library.scope) && <div data-nav-row="" className="flex gap-3">{offset > 0 && <NavButton className="rounded-full bg-foreground/10 px-6 py-3" onClick={() => { const next = Math.max(0, offset - 40); setOffset(next); request(category, next); }}>Previous library page</NavButton>}{player.library.data.items?.length === 40 && <NavButton className="rounded-full bg-foreground/10 px-6 py-3" onClick={() => { const next = offset + 40; setOffset(next); request(category, next); }}>Next library page</NavButton>}</div>}
    </>}
  </section>;
}
