import { installNativeBridge, isStandalone } from './bridge';
import { handleStandaloneApi } from './router';
import { StandaloneEventSource } from './sync';

/**
 * Requests the iOS loopback server answers directly (audio bytes, cover images, downloads).
 * Everything else under /api is served in-page by `handleStandaloneApi`.
 */
function decodedTail(pathname: string, prefix: string): string {
  try {
    return decodeURIComponent(pathname.slice(prefix.length));
  } catch {
    return pathname.slice(prefix.length);
  }
}

function isLoopbackPath(pathname: string): boolean {
  if (pathname === '/api/cover' || pathname === '/api/cover/artwork') return true;
  if (pathname.startsWith('/api/download/')) return !decodedTail(pathname, '/api/download/').startsWith('demo:');
  if (pathname.startsWith('/api/tiktok/download-')) return true;
  if (pathname.startsWith('/api/stream/')) {
    if (pathname === '/api/stream/prefetch' || pathname === '/api/stream/resolve-play') return false;
    return !decodedTail(pathname, '/api/stream/').startsWith('demo:');
  }
  return false;
}

function requestUrl(input: RequestInfo | URL): URL | null {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, location.href);
    if (url.origin !== location.origin) return null;
    if (!url.pathname.startsWith('/api/')) return null;
    return url;
  } catch {
    return null;
  }
}

function toInit(input: RequestInfo | URL, init?: RequestInit): RequestInit {
  if (init || typeof input === 'string' || input instanceof URL) return init ?? {};
  const request = input;
  const out: RequestInit & { duplex?: string } = {
    method: request.method,
    headers: request.headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.clone().body,
    signal: request.signal,
    duplex: 'half',
  };
  return out;
}

function installFetchRouter(): void {
  const originalFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = requestUrl(input);
    if (!url || isLoopbackPath(url.pathname)) return originalFetch(input, init);
    return handleStandaloneApi(`${url.pathname}${url.search}`, toInit(input, init)).catch((err: unknown) => {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      return new Response(
        JSON.stringify({ error: err instanceof Error ? err.message : 'Standalone request failed' }),
        { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      );
    });
  }) as typeof window.fetch;
}

function disableServiceWorker(): void {
  // The native shell ships the exact bundle for the installed app version; a service worker would
  // only keep serving the previous build's cached files after an app update.
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    navigator.serviceWorker.register = () =>
      Promise.resolve({ unregister: () => Promise.resolve(true) } as unknown as ServiceWorkerRegistration);
  } catch {
    // ignore
  }
  try {
    void navigator.serviceWorker
      .getRegistrations?.()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  } catch {
    // ignore
  }
}

if (isStandalone()) {
  disableServiceWorker();
  installNativeBridge();
  installFetchRouter();
  try {
    window.EventSource = StandaloneEventSource as unknown as typeof EventSource;
  } catch {
    Object.defineProperty(window, 'EventSource', { value: StandaloneEventSource, configurable: true, writable: true });
  }
}
