import { library } from '../navidrome/api';
import { coverUrl } from '../../stores/app';
import { safeTrack } from './protocol';
import type { Album, Artist, Playlist } from '../../types/music';
const album = (a: Album) => ({ id: a.id, name: a.name, artist: a.artist || '', coverArt: a.coverArt || '' });
const artist = (a: Artist) => ({ id: a.id, name: a.name });
const playlist = (a: Playlist) => ({ id: a.id, name: a.name });
export async function launcherLibrary(p: Record<string, unknown>) {
  const id = String(p.id || ''), offset = Number(p.offset || 0);
  switch (p.scope) {
    case 'albums': return { items: (await library.albums('alphabeticalByName', offset, 40)).map(album) };
    case 'artists': return { items: (await library.artists()).slice(offset, offset + 40).map(artist) };
    case 'playlists': return { items: (await library.playlists()).slice(offset, offset + 40).map(playlist) };
    case 'album': { const a = await library.album(id); return { name: a.name, tracks: (a.song || []).slice(0, 500).map(safeTrack) }; }
    case 'artist': { const a = await library.artist(id); return { name: a.name, items: (a.album || []).slice(0, 40).map(album) }; }
    case 'playlist': { const a = await library.playlist(id); return { name: a.name, tracks: (a.entry || []).slice(0, 500).map(safeTrack) }; }
    case 'artwork': {
      const url = coverUrl(id, 200); if (!url) throw Error('Artwork unavailable');
      const response = await fetch(url); if (!response.ok) throw Error('Artwork unavailable');
      const blob = await response.blob();
      if (blob.size > 120000 || !['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) throw Error('Artwork is too large or unsupported');
      const image = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(blob); });
      return { image };
    }
    default: throw Error('Unsupported library request');
  }
}
