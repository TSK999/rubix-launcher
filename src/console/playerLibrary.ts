import { validTrack, type Track } from './playerProtocol';
export type LibraryPage = { name?: string; items?: { id: string; name: string; artist?: string; coverArt?: string }[]; tracks?: Track[]; image?: string };
export function validLibraryPage(value: unknown): value is LibraryPage {
  if (!value || typeof value !== 'object' || Array.isArray(value) || JSON.stringify(value).length > 240000) return false;
  const v = value as LibraryPage;
  const text = (s: unknown) => typeof s === 'string' && s.length <= 1024;
  return (v.name === undefined || text(v.name)) &&
    (v.items === undefined || (Array.isArray(v.items) && v.items.length <= 40 && v.items.every(i => i && text(i.id) && text(i.name) && !/[:/?#\\]/.test(i.id) && (i.artist === undefined || text(i.artist)) && (i.coverArt === undefined || (text(i.coverArt) && !/[:/?#\\]/.test(i.coverArt)))))) &&
    (v.tracks === undefined || (Array.isArray(v.tracks) && v.tracks.length <= 500 && v.tracks.every(validTrack))) &&
    (v.image === undefined || (typeof v.image === 'string' && v.image.length <= 165000 && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(v.image)));
}

/** Only server-supplied coverArt IDs identify portraits; never substitute album covers or guess artist IDs. */
export const catalogueArtworkIds = (page: LibraryPage) => [...new Set((page.items ?? []).flatMap(item => item.coverArt ? [item.coverArt] : []))];
