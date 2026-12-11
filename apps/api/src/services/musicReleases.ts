import type { MusicReleases, Track } from '@auramix/shared';
import { searchStandardYouTube } from './youtube.js';

const sevenDays = 7 * 86_400_000;
const notASingle = /\b(?:nonstop|playlist|megamix|mashup|compilation|reaction|karaoke|trailer|teaser|reupload|re-upload|fanmade|fan-made|fan edit|cover|interview|music news|ai movie|ai girl group|ai generated|ai-generated)\b|\b\d+\s+(?:min(?:ute)?s?|hours?)\s+ago\b|liên khúc|tổng hợp/i;
const officialVideo = /\b(?:mv|m\/v|music video|official video|official (?:[\w-]+ ){0,3}mv)\b/i;
const officialSong = /\b(?:official (?:audio|visuali[sz]er|lyrics?|lyric video|live performance)|audio official)\b/i;
const musicQueries = [
  ['nhạc Việt V-pop official MV', 'video'], ['official music video new single', 'video'], ['K-pop official MV', 'video'],
  ['V-pop official audio visualizer nhạc Việt', 'song'], ['official audio new music', 'song'],
] as const;

export function isRecentUpload(track: Track, now = Date.now()): boolean {
  const published = Date.parse(track.publishedAt ?? '');
  return Number.isFinite(published) && published <= now && now - published <= sevenDays;
}

export function newestSingleUploads(tracks: Track[], limit: number): Track[] {
  const now = Date.now();
  const unique = new Map<string, Track>();
  for (const track of tracks) {
    if (!isRecentUpload(track, now) || track.duration < 55 || track.duration > 540 || notASingle.test(track.title)) continue;
    if (!unique.has(track.streamId)) unique.set(track.streamId, track);
  }
  return [...unique.values()].sort((a, b) => Date.parse(b.publishedAt!) - Date.parse(a.publishedAt!)).slice(0, limit);
}

let cache: { expires: number; data: MusicReleases } | undefined;
let pending: Promise<MusicReleases> | undefined;

export function loadMusicReleases(): Promise<MusicReleases> {
  if (cache && cache.expires > Date.now()) {
    return Promise.resolve({
      songs: cache.data.songs.filter((track) => isRecentUpload(track)),
      videos: cache.data.videos.filter((track) => isRecentUpload(track)),
    });
  }
  pending ??= Promise.all(musicQueries.map(async ([query, kind]) => {
    const tracks = await searchStandardYouTube(query, 24, 'week');
    return { kind, tracks };
  })).then((groups) => {
    const videoResults = groups.filter(({ kind }) => kind === 'video').flatMap(({ tracks }) => tracks);
    const songResults = groups.filter(({ kind }) => kind === 'song').flatMap(({ tracks }) => tracks);
    const videos = newestSingleUploads(videoResults.filter((track) => officialVideo.test(track.title)), 36);
    const audio = newestSingleUploads(songResults.filter((track) => officialSong.test(track.title)), 32);
    const songs = audio.length >= 8 ? audio : newestSingleUploads([...audio, ...videos], 32);
    const data = { songs, videos };
    if (videos.length || songs.length) cache = { data, expires: Date.now() + 15 * 60_000 };
    return data;
  }).finally(() => { pending = undefined; });
  return pending;
}
