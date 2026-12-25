import { afterEach, expect, it, vi } from 'vitest';
const h=vi.hoisted(()=>({getUser:vi.fn(()=>new Promise(()=>{}))}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{auth:{getUser:h.getUser}}}));
import {launchLibraryGame} from '@/lib/launch-game';
const game={id:'shared',title:'Game',path:'C:\\Games\\Game.exe',addedAt:1};
afterEach(()=>{delete window.rubix;localStorage.clear();vi.clearAllMocks();});
it('starts native game without waiting for unrelated account/stamp requests',async()=>{
  const start=vi.fn(async()=>({ok:true}));window.rubix={isElectron:true,launchGame:start} as any;
  const result=await launchLibraryGame(game);expect(result.ok).toBe(true);expect(start).toHaveBeenCalledWith(game.path);
});
it('serializes a concurrent launch for the same permanent game ID',async()=>{
  let complete:any;const start=vi.fn(()=>new Promise(resolve=>complete=resolve));window.rubix={isElectron:true,launchGame:start} as any;
  const first=launchLibraryGame(game);const second=await launchLibraryGame(game);
  expect(second.ok).toBe(false);expect(start).toHaveBeenCalledTimes(1);complete({ok:true});await first;
});
it('uses the existing mapped game window instead of launching a duplicate from Desktop',async()=>{
  localStorage.setItem('rubix-launcher-games',JSON.stringify([game]));
  const start=vi.fn();const resume=vi.fn(async()=>({ok:true}));
  window.rubix={isElectron:true,launchGame:start,console:{sessions:vi.fn(async()=>({ok:true,sessions:[{id:'shared',running:true,exePath:game.path}]})),resumeGame:resume}} as any;
  expect((await launchLibraryGame(game)).message).toBe('Resumed Game');expect(resume).toHaveBeenCalledWith({exePath:game.path});expect(start).not.toHaveBeenCalled();
});
