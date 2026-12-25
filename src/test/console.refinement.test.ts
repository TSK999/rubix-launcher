import { describe, expect, it, vi, afterEach } from 'vitest';
import { artworkFor, cacheArtwork, suitableArtwork, warmArtwork } from '@/console/artwork';
import { launchReadiness, sessionWarnings } from '@/console/sessions';
import type { Game } from '@/lib/game-types';
afterEach(() => { delete window.rubix; });
describe('1.9.2 artwork protections', () => {
  it('preserves every manual override and the original library cover', () => {
    const game = { id:'g', title:'Game', steamAppId: 123, cover:'original.png' } as Game;
    const custom = {cover:'file:manual',background:'file:hero',logo:'file:logo'};
    const result = artworkFor(game,custom);
    expect(result.cover[0]).toBe('file:manual'); expect(result.background[0]).toBe('file:hero'); expect(result.logo[0]).toBe('file:logo');
    expect(game.cover).toBe('original.png'); expect(result.cover).toContain('original.png');
  });
  it('never invents an asset identifier from a title or invalid Steam id', () => {
    expect(artworkFor({ title:'Game',steamAppId: -1 } as Game,{}).logo).toEqual([]);
    expect(artworkFor({ title:'Game',steamAppId: NaN } as Game,{}).background).toEqual([]);
  });
  it('rejects stretched, tiny and incorrectly proportioned automatic artwork', () => {
    expect(suitableArtwork('cover',512,512)).toBe(true);
    expect(suitableArtwork('cover',600,900)).toBe(false);
    expect(suitableArtwork('cover',64,64)).toBe(false);
    expect(suitableArtwork('background',1920,1080)).toBe(true);
    expect(suitableArtwork('background',512,512)).toBe(false);
    expect(suitableArtwork('logo',1024,256)).toBe(true);
    expect(suitableArtwork('logo',100,20)).toBe(false);
  });
  it('deduplicates requests and reuses the successful desktop cache without touching the library', async () => {
    const get = vi.fn().mockResolvedValue({ok:true,dataUrl:'data:image/png;base64,AAAA'});
    window.rubix = {console:{artworkGet:get}} as any;
    const url='https://cdn.akamai.steamstatic.com/steam/apps/123/logo.png';
    const library=localStorage.getItem('rubix-launcher-games');
    expect(await Promise.all([cacheArtwork(url),cacheArtwork(url)])).toEqual(['data:image/png;base64,AAAA','data:image/png;base64,AAAA']);
    await cacheArtwork(url); expect(get).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('rubix-launcher-games')).toBe(library);
    await cacheArtwork('https://untrusted.example/logo.png'); expect(get).toHaveBeenCalledTimes(1);
  });
});
describe('honest launch and live-session limits', () => {
  it('does not report ready for a process without a responsive game window', () => {
    expect(launchReadiness()).toBe('waiting');
    expect(launchReadiness({id:'g',running:true,window:false,responsive:true})).toBe('initializing');
    expect(launchReadiness({id:'g',running:true,window:true,responsive:false})).toBe('initializing');
    expect(launchReadiness({id:'g',running:true,window:true,responsive:true})).toBe('ready');
  });
  it('counts only live games, sums measured memory, and warns without closing anything', () => {
    const sessions=[{id:'g',running:true,window:true,memory:100},{id:'h',running:false,window:false,memory:200}];
    expect(sessionWarnings(sessions,1,1024)).toEqual({count:1,memory:100,overLimit:true,lowMemory:true});
    expect(sessionWarnings(sessions,3)).toEqual({count:1,memory:100,overLimit:false,lowMemory:false});
    expect(sessions[0].running).toBe(true);
  });
});

import { catalogueArtworkIds } from '@/console/playerLibrary';
it('discovers only real artist coverArt references across the complete catalogue page', () => {
  const items = Array.from({length:40},(_,i)=>({id:`artist-${i}`,name:`Artist ${i}`,coverArt:`portrait-${i}`}));
  expect(catalogueArtworkIds({items})).toHaveLength(40);
  expect(catalogueArtworkIds({items:[{id:'artist-without-portrait',name:'Artist'}]})).toEqual([]);
});

it('discovers a highlighted custom game outside the initial warm-up list without replacing manual art', async () => {
  const discover=vi.fn(async()=>({ok:true,dataUrl:'data:image/png;base64,AAAA'}));
  window.rubix={console:{artworkGet:vi.fn(async()=>({ok:false})),artworkDiscover:discover}} as any;
  const game={id:'highlighted-84',title:'Custom Game',addedAt:1} as Game;
  await warmArtwork([game],{},new AbortController().signal);
  expect(discover).toHaveBeenCalledWith({title:'Custom Game'});
  expect(artworkFor(game,{}).cover[0]).toBe('data:image/png;base64,AAAA');
  expect(artworkFor(game,{cover:'file:manual'}).cover[0]).toBe('file:manual');
});
