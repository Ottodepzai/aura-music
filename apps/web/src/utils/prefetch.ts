import type { Track } from '@auramix/shared';

const prefetchedSessionIds = new Set<string>();

export function prefetchTrackStreams(tracks: Array<Track | undefined | null>): void {
  const toWarm: string[] = [];
  for (const t of tracks) {
    if (!t || t.source === 'local' || t.source === 'demo') continue;
    const vid = (t.streamId || '').trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) continue;
    if (prefetchedSessionIds.has(vid)) continue;
    prefetchedSessionIds.add(vid);
    toWarm.push(vid);
    if (toWarm.length >= 3) break;
  }

  if (toWarm.length === 0) return;

  void fetch('/api/stream/prefetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoIds: toWarm }),
  }).catch(() => {
    for (const id of toWarm) prefetchedSessionIds.delete(id);
  });
}
