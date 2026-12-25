import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ player: {} as any }));
vi.mock('@/console/ConsoleContext', () => ({ useConsole: () => ({player:h.player}) }));
import { PlayerControls } from '@/console/screens/PlayerControls';
it('presents artwork, timeline and expandable queue with acknowledged controls', async () => {
  h.player = { devices:[{deviceId:'player',name:'Player',capabilities:['playback','volume','shuffle','repeat','queue']}], target:'player', command:vi.fn(()=>Promise.resolve()), artwork:'data:image/png;base64,AAAA',artworks:{}, state:{status:'playing',track:{title:'Theme',artist:'Artist'},position:12,duration:120,timestamp:Date.now(),audio:{speed:1},queue:[{id:'song',title:'Theme',artist:'Artist'}],index:0,serverId:'server',volume:.5,shuffle:false,repeat:'off'} };
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(PlayerControls,{compact:false})));
  expect(el.querySelector('img')?.getAttribute('src')).toBe(h.player.artwork);
  expect(el.querySelector('[aria-label="Playback timeline"]')?.getAttribute('aria-valuemax')).toBe('120');
  const pause=el.querySelector('[aria-label="Pause Player"]') as HTMLButtonElement;
  await act(async()=>pause.click());expect(h.player.command).toHaveBeenCalledWith('pause',{});
  await act(async()=>(el.querySelector('[aria-label="Expand queue"]') as HTMLButtonElement).click());
  expect(el.querySelector('[aria-label="Player queue"]')?.textContent).toContain('Theme');
  act(()=>root.unmount());el.remove();
});
