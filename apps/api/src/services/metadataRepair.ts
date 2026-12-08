import type { Track } from '@auramix/shared';
import { listPlaylists, upsertPlaylist } from '../db/sqlite.js';
import {
  isOfficialSquareAlbumUrl,
  resolveOfficialSquareArtwork,
  unwrapCoverProxyUrl,
  upgradeToHighResSquareUrl,
} from './artwork.js';

let backfillPromise: Promise<number> | null = null;

/**
 * Automatic background backfill for existing SQLite playlists:
 * Upgrades any track that:
 *  - reuses the parent playlist cover (`t.coverUrl === pl.coverUrl`),
 *  - uses a 16:9 YouTube `ytimg.com` video thumbnail instead of official 1:1 square album art,
 *  - uses low-res `100x100bb` / `=w120-h120` URLs, or
 *  - has a placeholder `"Spotify Playlist"` album string.
 */
export function runPlaylistMetadataBackfill(): Promise<number> {
  if (backfillPromise) return backfillPromise;

  backfillPromise = (async (): Promise<number> => {
    const playlists = listPlaylists();
    let totalRepaired = 0;

    for (const pl of playlists) {
      if (pl.tracks.length === 0) continue;
      const plRawCover = upgradeToHighResSquareUrl(unwrapCoverProxyUrl(pl.coverUrl));

      const needsTrackRepair = (t: Track): boolean => {
        if (t.source === 'demo' || t.source === 'local') return false;
        const raw = unwrapCoverProxyUrl(t.coverUrl);
        const hiRes = upgradeToHighResSquareUrl(raw);
        if (!t.coverUrl || t.coverUrl === pl.coverUrl || (plRawCover && hiRes === plRawCover)) {
          return true;
        }
        if (!isOfficialSquareAlbumUrl(hiRes)) {
          return true; // upgrades 16:9 ytimg thumbnails to iTunes/Deezer/Spotify 1:1 square art!
        }
        if (raw !== hiRes) {
          return true; // upgrades 100x100bb -> 600x600bb or w120 -> w544
        }
        if (!t.album || t.album === 'Spotify Playlist') {
          return true;
        }
        return false;
      };

      if (!pl.tracks.some(needsTrackRepair)) continue;

      console.log(
        `[ArtworkBackfill] Resolving high-res 1:1 official square avatars for playlist "${pl.name}" (${pl.tracks.length} tracks)...`
      );

      const updatedTracks: Track[] = [...pl.tracks];
      const batchSize = 8;

      for (let i = 0; i < updatedTracks.length; i += batchSize) {
        const slice = updatedTracks.slice(i, i + batchSize);
        const repairedSlice = await Promise.all(
          slice.map(async (track): Promise<Track> => {
            if (!needsTrackRepair(track)) return track;

            const resolved = await resolveOfficialSquareArtwork(track, pl.coverUrl);
            let nextAlbum = track.album;
            if (!nextAlbum || nextAlbum === 'Spotify Playlist') {
              if (resolved.albumName) {
                nextAlbum = resolved.albumName;
              } else {
                const cleanBase = track.title.replace(/\s*[-([].*$/, '').trim();
                nextAlbum = cleanBase ? `${cleanBase} - Single` : 'Single';
              }
            }

            if (resolved.coverUrl !== track.coverUrl || nextAlbum !== track.album) {
              totalRepaired++;
            }
            return {
              ...track,
              coverUrl: resolved.coverUrl,
              album: nextAlbum,
            };
          })
        );

        for (let k = 0; k < repairedSlice.length; k++) {
          updatedTracks[i + k] = repairedSlice[k]!;
        }
      }

      upsertPlaylist({
        ...pl,
        tracks: updatedTracks,
      });
    }

    if (totalRepaired > 0) {
      console.log(
        `[ArtworkBackfill] Upgraded ${totalRepaired} tracks to official high-res 1:1 square album avatars in SQLite!`
      );
    }
    return totalRepaired;
  })().finally(() => {
    backfillPromise = null;
  });

  return backfillPromise;
}
