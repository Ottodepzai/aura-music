import type { ResolvedStreamInfo } from './youtube.js';

const CHUNK_BYTES = 1024 * 1024;

function isMedia(response: Response): boolean {
  const type = response.headers.get('content-type') || '';
  return /^(audio\/|video\/(mp4|webm)|application\/octet-stream)/i.test(type);
}

function matchesRange(response: Response, start: number, end: number, total: number): boolean {
  return response.status === 206 && isMedia(response) &&
    response.headers.get('content-range')?.toLowerCase() === `bytes ${start}-${end}/${total}`;
}

/** Stream the first bytes immediately. Fetch at most two bounded ranges ahead, in file order. */
export async function openAudioDownload(source: ResolvedStreamInfo, client: AbortSignal): Promise<Response> {
  const stop = new AbortController();
  const signal = AbortSignal.any([client, stop.signal]);
  const total = source.contentLength;
  if (source.requiresChunking) throw new Error('A full-track audio URL is required');
  const ranged = total !== undefined && total > CHUNK_BYTES;
  const firstEnd = ranged ? CHUNK_BYTES - 1 : 0;

  async function request(range?: string) {
    const headers = new Headers(source.httpHeaders);
    if (range) headers.set('Range', range);
    const timeout = setTimeout(() => stop.abort(new Error('Audio source timed out')), 12000);
    try { return await fetch(source.url, { headers, signal }); }
    finally { clearTimeout(timeout); }
  }

  let first = await request(ranged ? `bytes=0-${firstEnd}` : undefined);
  if (ranged && first.status === 416) {
    await first.body?.cancel();
    first = await request();
  }
  const declared = first.headers.get('content-length');
  if (first.status === 200 && first.body && isMedia(first) &&
      (!total || !declared || Number(declared) === total)) {
    return first;
  }
  if (!ranged || !first.body || !matchesRange(first, 0, firstEnd, total)) {
    stop.abort();
    throw new Error(`Incomplete or unavailable audio source (HTTP ${first.status})`);
  }

  async function loadRange(start: number) {
    const end = Math.min(start + CHUNK_BYTES - 1, total! - 1);
    const part = await request(`bytes=${start}-${end}`);
    if (!matchesRange(part, start, end, total!)) {
      await part.body?.cancel();
      throw new Error('Audio source returned a different byte range');
    }
    const bytes = new Uint8Array(await part.arrayBuffer());
    if (bytes.length !== end - start + 1) throw new Error('Incomplete audio range');
    return bytes;
  }

  const firstReader = first.body.getReader();
  let firstLength = 0;
  let readingFirst = true;
  let nextStart = firstEnd + 1;
  const pending: Promise<Uint8Array>[] = [];
  function prefetch() {
    while (pending.length < 2 && nextStart < total!) {
      const part = loadRange(nextStart);
      void part.catch(() => {}); // Observed in order by pull(), including failures that arrive early.
      pending.push(part);
      nextStart += CHUNK_BYTES;
    }
  }

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        prefetch();
        if (readingFirst) {
          const { done, value } = await firstReader.read();
          if (!done) {
            firstLength += value.length;
            if (firstLength > firstEnd + 1) throw new Error('Invalid first audio range');
            controller.enqueue(value);
            return;
          }
          if (firstLength !== firstEnd + 1) throw new Error('Incomplete first audio range');
          readingFirst = false;
        }
        const part = pending.shift();
        if (part) controller.enqueue(await part);
        else controller.close();
      } catch (err) {
        stop.abort();
        controller.error(err);
      }
    },
    cancel() { stop.abort(); },
  });
  return new Response(body, { headers: {
    'Content-Type': first.headers.get('content-type') || source.mimeType,
    'Content-Length': String(total),
  } });
}
