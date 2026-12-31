import { act } from 'react';
import { createRoot } from 'react-dom/client';
const mounted: { root: ReturnType<typeof createRoot>; el: HTMLElement }[] = [];
function render(node: React.ReactNode) {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el); mounted.push({root,el});
  act(() => root.render(node));
  return { rerender: (next: React.ReactNode) => act(() => root.render(next)) };
}
function cleanup() { for (const {root,el} of mounted.splice(0)) { act(() => root.unmount()); el.remove(); } }
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ custom:{} as Record<string, unknown>, launch:vi.fn(), update:vi.fn(), scan:{ok:true,sessions:[] as any[],freeMem:8*1024**3}, focus:vi.fn(),ctx:null as any, refetch:vi.fn(), suppress:vi.fn() }));
vi.mock('@/hooks/useRubixAuth',()=>({useRubixAuth:()=>({user:null,profile:null})}));
vi.mock('@/hooks/useGamePlaytimes',()=>({useGamePlaytimes:()=>new Map()}));
vi.mock('@/lib/launch-game',()=>({launchLibraryGame:h.launch}));
vi.mock('@/console/data',()=>({canDetectRunning:()=>true,statusOf:()=> 'installed',updateLibraryGame:h.update,useLibraryGames:()=>[{id:'g',title:'Game',path:'C:\\Games\\Game.exe'}],useSpotify:()=>({track:null}),useSteamInstalled:()=>null}));
vi.mock('@/console/customization',()=>({getCustomization:()=>h.custom,setCustomization:vi.fn(),useCustomizations:()=>({})}));
vi.mock('@/console/settings',()=>({setPreferredInterface:vi.fn(),useConsoleSettings:()=>({sessionLimit:3,autoSoundtracks:false,musicEnabled:false,ambienceEnabled:false})}));
vi.mock('@/console/playerConnect',()=>({usePlayerConnect:()=>({playing:false})}));
vi.mock('@/console/autoOst',()=>({autoThemeOf:()=>null,refreshTheme:vi.fn(),syncSoundtracks:vi.fn(),useOstEntries:()=>({})}));
vi.mock('@/console/input',()=>({onAnyInput:()=>()=>{}}));
vi.mock('@/console/sfx',()=>({createConsoleTrack:vi.fn(),playSfx:vi.fn(),preloadSoundtrack:vi.fn()}));
vi.mock('@/console/sessions',async importOriginal => ({...await importOriginal<any>(),useGameSessions:()=>({data:h.scan,refetch:h.refetch})}));
vi.mock('@/console/audio',()=>({ThemeMusicManager:class { state={}; subscribe=()=>()=>{};getState=()=>this.state;setMasterVolume(){}setAmbientVolume(){}setSuppressed=h.suppress;select(){}dispose(){}unlock(){} }}));
import { ConsoleProvider, useConsole } from '@/console/ConsoleContext';
function Probe(){h.ctx=useConsole(); return <div>{h.ctx.launching ? 'launching':'idle'}</div>;}
const mount=()=>{ if (!h.refetch.getMockImplementation()) h.refetch.mockImplementation(async()=>({data:h.scan})); return render(<MemoryRouter><ConsoleProvider><Probe /></ConsoleProvider></MemoryRouter>); };
const game={id:'g',title:'Game',path:'C:\\Games\\Game.exe'} as any;
afterEach(()=>{h.custom={};cleanup();vi.useRealTimers();vi.clearAllMocks();h.refetch.mockReset();h.scan={ok:true,sessions:[],freeMem:8*1024**3};delete window.rubix;});
it('clears a rejected launch and leaves the saved library intact',async()=>{
  const library='[{"id":"keep","title":"Manual game"}]';localStorage.setItem('rubix-launcher-games',library);
  h.launch.mockRejectedValueOnce(Error('missing executable'));mount();
  await act(async()=>h.ctx.launch(game));
  expect(h.ctx.launching).toBeNull();expect(h.update).not.toHaveBeenCalled();expect(localStorage.getItem('rubix-launcher-games')).toBe(library);
});
it('escape invalidates an in-flight result without changing game history',async()=>{
  let complete:any;h.launch.mockImplementationOnce(()=>new Promise(resolve=>complete=resolve));mount();
  await act(async()=>{ await h.ctx.launch(game); });expect(h.ctx.launching.id).toBe('g');
  act(()=>h.ctx.cancelLaunch());await act(async()=>complete({ok:true}));
  expect(h.ctx.launching).toBeNull();expect(h.update).not.toHaveBeenCalled();
});
it('waits for a responsive window and hands off once, not on a timer',async()=>{
  h.launch.mockResolvedValue({ok:true});h.focus.mockResolvedValue({ok:true});
  window.rubix={console:{sessions:vi.fn(),resumeGame:h.focus}} as any;
  const view=mount();await act(async()=>h.ctx.launch(game));expect(h.ctx.launching).not.toBeNull();
  h.scan={...h.scan,sessions:[{id:'g',running:true,window:true,responsive:false}]};view.rerender(<MemoryRouter><ConsoleProvider><Probe /></ConsoleProvider></MemoryRouter>);
  expect(h.focus).not.toHaveBeenCalled();expect(h.ctx.launching).not.toBeNull();
  h.scan={...h.scan,sessions:[{id:'g',running:true,window:true,responsive:true}]};
  await act(async()=>view.rerender(<MemoryRouter><ConsoleProvider><Probe /></ConsoleProvider></MemoryRouter>));
  expect(h.ctx.launching).toBeNull();expect(h.focus).toHaveBeenCalledTimes(1);
  h.scan={...h.scan};await act(async()=>view.rerender(<MemoryRouter><ConsoleProvider><Probe /></ConsoleProvider></MemoryRouter>));expect(h.focus).toHaveBeenCalledTimes(1);
});
it('bounds a slow launch and never terminates a process on timeout',async()=>{
  vi.useFakeTimers();h.launch.mockImplementationOnce(()=>new Promise(()=>{}));mount();await act(async()=>{ await h.ctx.launch(game); });
  act(()=>vi.advanceTimersByTime(180000));expect(h.ctx.launching).toBeNull();expect(h.update).not.toHaveBeenCalled();
});
it('never starts a duplicate when the current scan reports a running game',async()=>{
  h.scan={...h.scan,sessions:[{id:'g',running:true,window:true,responsive:true}]};mount();await act(async()=>h.ctx.launch(game));expect(h.launch).not.toHaveBeenCalled();
});

it('keeps a live launcher-managed session and music suppression after the readiness deadline', async () => {
  vi.useFakeTimers(); h.launch.mockResolvedValue({ok:true});
  window.rubix={console:{sessions:vi.fn(),restore:vi.fn()}} as any;
  const view=mount(); await act(async()=>h.ctx.launch(game));
  h.scan={...h.scan,sessions:[{id:'g',running:true,window:false,responsive:false}]};
  view.rerender(<MemoryRouter><ConsoleProvider><Probe /></ConsoleProvider></MemoryRouter>);
  h.suppress.mockClear();act(()=>vi.advanceTimersByTime(180000));
  expect(h.ctx.launching).toBeNull();expect(h.suppress).not.toHaveBeenCalledWith('launch',false);
  h.scan={...h.scan,sessions:[{id:'g',running:false,window:false}]};
  view.rerender(<MemoryRouter><ConsoleProvider><Probe /></ConsoleProvider></MemoryRouter>);
  expect(window.rubix!.console!.restore).toHaveBeenCalledTimes(1);
  expect(h.suppress).toHaveBeenCalledWith('launch',false);
});

it('keeps native loading presentation on an unrelated window blur until process readiness', async () => {
  h.launch.mockResolvedValue({ok:true}); window.rubix={console:{sessions:vi.fn()}} as any;
  h.refetch.mockResolvedValue({data:h.scan}); mount(); await act(async()=>h.ctx.launch(game));
  act(()=>window.dispatchEvent(new Event('blur')));
  expect(h.ctx.launching).not.toBeNull();
});
it('blocks a duplicate that appeared after the previous UI scan', async () => {
  window.rubix={console:{sessions:vi.fn()}} as any;
  h.refetch.mockResolvedValue({data:{ok:true,sessions:[{id:'g',running:true}],freeMem:8*1024**3}});
  mount(); await act(async()=>h.ctx.launch(game)); expect(h.launch).not.toHaveBeenCalled();
});

it("never launches from a failed refetch containing stale success data",async()=>{
  window.rubix={console:{sessions:vi.fn()}} as unknown as typeof window.rubix;
  h.refetch.mockResolvedValue({isError:true,data:h.scan});mount();
  await act(async()=>h.ctx.launch(game));
  expect(h.launch).not.toHaveBeenCalled();
});

const withSplash = (minSeconds: number) => ({ splash: { src: 'file:g:splash:1', minSeconds } });
const again = () => <MemoryRouter><ConsoleProvider><Probe /></ConsoleProvider></MemoryRouter>;
it('holds a custom splash for its minimum display time, then hands off to the game once', async () => {
  vi.useFakeTimers(); h.custom = withSplash(4);
  h.launch.mockResolvedValue({ok:true}); h.focus.mockResolvedValue({ok:true});
  window.rubix={console:{sessions:vi.fn(),resumeGame:h.focus}} as never;
  const view=mount(); await act(async()=>h.ctx.launch(game));
  h.scan={...h.scan,sessions:[{id:'g',running:true,window:true,responsive:true}]};
  await act(async()=>view.rerender(again()));
  expect(h.ctx.launching).not.toBeNull(); expect(h.focus).not.toHaveBeenCalled();
  await act(async()=>{ vi.advanceTimersByTime(3900); });
  expect(h.ctx.launching).not.toBeNull();
  await act(async()=>{ vi.advanceTimersByTime(200); });
  expect(h.ctx.launching).toBeNull(); expect(h.focus).toHaveBeenCalledTimes(1);
});
it('cancelling during the minimum display time removes the splash and never pulls the game forward', async () => {
  vi.useFakeTimers(); h.custom = withSplash(10);
  h.launch.mockResolvedValue({ok:true}); h.focus.mockResolvedValue({ok:true});
  window.rubix={console:{sessions:vi.fn(),resumeGame:h.focus}} as never;
  const view=mount(); await act(async()=>h.ctx.launch(game));
  h.scan={...h.scan,sessions:[{id:'g',running:true,window:true,responsive:true}]};
  await act(async()=>view.rerender(again()));
  act(()=>h.ctx.cancelLaunch()); expect(h.ctx.launching).toBeNull();
  await act(async()=>{ vi.advanceTimersByTime(11000); });
  expect(h.focus).not.toHaveBeenCalled();
});
it('keeps a custom splash briefly when a wrapper process exits, and drops it once another window is in front', async () => {
  vi.useFakeTimers(); h.custom = withSplash(0);
  h.launch.mockResolvedValue({ok:true}); window.rubix={console:{sessions:vi.fn(),restore:vi.fn()}} as never;
  const view=mount(); await act(async()=>h.ctx.launch(game));
  h.scan={...h.scan,sessions:[{id:'g',running:true,window:false,responsive:false}]}; await act(async()=>view.rerender(again()));
  h.scan={...h.scan,sessions:[{id:'g',running:false,window:false}]}; await act(async()=>view.rerender(again()));
  expect(h.ctx.launching).not.toBeNull(); // the wrapper is gone, the real game is still coming up
  act(()=>window.dispatchEvent(new Event('blur')));
  h.scan={...h.scan}; await act(async()=>view.rerender(again()));
  expect(h.ctx.launching).toBeNull();
});
it('a failed launch removes a custom splash immediately', async () => {
  h.custom = withSplash(10); h.launch.mockResolvedValue({ok:false,kind:'error',message:'Failed'});
  mount(); await act(async()=>h.ctx.launch(game));
  expect(h.ctx.launching).toBeNull();
});
it('shows the launch screen on the first press, before the running-games check has answered', async () => {
  window.rubix={console:{sessions:vi.fn()}} as never;
  let answer: (v: unknown) => void = () => {};
  h.refetch.mockReturnValue(new Promise(r => { answer = r; }));
  h.launch.mockResolvedValue({ok:true}); mount();
  act(()=>{ void h.ctx.launch(game); });
  expect(h.ctx.launching).not.toBeNull(); expect(h.launch).not.toHaveBeenCalled();
  await act(async()=>{ answer({data:h.scan}); });
  expect(h.launch).toHaveBeenCalledTimes(1); expect(h.ctx.launching).not.toBeNull();
});
it('takes the launch screen down again when the check finds the game already running', async () => {
  window.rubix={console:{sessions:vi.fn()}} as never;
  h.refetch.mockResolvedValue({data:{ok:true,sessions:[{id:'g',running:true}],freeMem:8*1024**3}});
  mount(); await act(async()=>h.ctx.launch(game));
  expect(h.ctx.launching).toBeNull(); expect(h.launch).not.toHaveBeenCalled();
});
it('does not start the game when Cancel is pressed while the check is still running', async () => {
  window.rubix={console:{sessions:vi.fn()}} as never;
  let answer: (v: unknown) => void = () => {};
  h.refetch.mockReturnValue(new Promise(r => { answer = r; }));
  mount(); act(()=>{ void h.ctx.launch(game); });
  act(()=>h.ctx.cancelLaunch());
  await act(async()=>{ answer({data:h.scan}); });
  expect(h.launch).not.toHaveBeenCalled(); expect(h.ctx.launching).toBeNull();
});
