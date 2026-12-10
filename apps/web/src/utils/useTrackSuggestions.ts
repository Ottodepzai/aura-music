import type { Track } from '@auramix/shared';
import { useEffect, useState } from 'react';

export function useTrackSuggestions(query: string, source = 'all') {
  const term = query.trim();
  const key = `${source}:${term}`;
  const enabled = term.length >= 2 && term.length <= 160 && !/^(https?:\/\/|spotify:)/i.test(term);
  const [result, setResult] = useState<{ key: string; tracks: Track[] } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/search/suggestions?q=${encodeURIComponent(term)}&source=${encodeURIComponent(source)}`, { signal: controller.signal });
        const data = response.ok ? await response.json() as { tracks: Track[] } : { tracks: [] };
        if (!controller.signal.aborted) setResult({ key, tracks: data.tracks });
      } catch {
        if (!controller.signal.aborted) setResult({ key, tracks: [] });
      }
    }, 320);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term, source, key, enabled]);
  return { tracks: enabled && result?.key === key ? result.tracks : [], pending: enabled && result?.key !== key };
}
