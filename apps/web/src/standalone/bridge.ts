export interface NativeFetchPayload {
  status: number;
  headers: Record<string, string>;
  body: string;
}

declare global {
  interface Window {
    __AURA_STANDALONE__?: boolean;
    __auramixNativeResolve?: (id: number, result: NativeFetchPayload) => void;
    __auramixNativeReject?: (id: number, message: string) => void;
    webkit?: {
      messageHandlers?: Record<string, { postMessage: (message: unknown) => void }>;
    };
  }
}

interface PendingRequest {
  resolve: (result: NativeFetchPayload) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<number, PendingRequest>();
let nextId = 1;
const REQUEST_TIMEOUT_MS = 30_000;

export function hasNativeBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.webkit?.messageHandlers?.auramix?.postMessage === 'function'
  );
}

export function isStandalone(): boolean {
  return typeof window !== 'undefined' && window.__AURA_STANDALONE__ === true && hasNativeBridge();
}

export function installNativeBridge(): void {
  window.__auramixNativeResolve = (id, result) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    entry.resolve(result);
  };
  window.__auramixNativeReject = (id, message) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    entry.reject(new TypeError(message || 'Native request failed'));
  };
}

function serializeHeaders(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key] = value;
    });
  } else if (Array.isArray(headers)) {
    for (const [key, value] of headers) out[key] = value;
  } else {
    for (const [key, value] of Object.entries(headers)) {
      if (value !== undefined) out[key] = String(value);
    }
  }
  return out;
}

function absoluteUrl(input: string | URL): string {
  try {
    return new URL(typeof input === 'string' ? input : input.toString(), location.href).toString();
  } catch {
    return typeof input === 'string' ? input : input.toString();
  }
}

function requestNative(
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: string,
  timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<NativeFetchPayload> {
  return new Promise((resolve, reject) => {
    const handler = window.webkit?.messageHandlers?.auramix;
    if (!handler) {
      reject(new TypeError('AuraMix native bridge is unavailable'));
      return;
    }
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new TypeError('Native request timed out'));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    const message: Record<string, unknown> = { type: 'nativeFetch', id, url, method, headers };
    if (body !== undefined) message.body = body;
    handler.postMessage(message);
  });
}

const WEB_UPDATE_TIMEOUT_MS = 10 * 60_000;

/**
 * Downloads an `AuraMix-WebDist-*.zip` bundle through the iOS host, unpacks it into
 * Application Support and asks the shell to reload the WebView onto the new bundle.
 */
export function installWebUpdate(
  url: string,
  version: string,
  timeoutMs: number = WEB_UPDATE_TIMEOUT_MS
): Promise<{ ok: boolean; version: string }> {
  return new Promise((resolve, reject) => {
    const handler = window.webkit?.messageHandlers?.auramix;
    if (!handler) {
      reject(new TypeError('AuraMix native bridge is unavailable'));
      return;
    }
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new TypeError('Web update timed out'));
    }, timeoutMs);
    pending.set(id, {
      resolve: (payload) => {
        try {
          const parsed = JSON.parse(payload.body || '{}') as { ok?: boolean; version?: string };
          resolve({ ok: parsed.ok !== false, version: parsed.version || version });
        } catch {
          resolve({ ok: true, version });
        }
      },
      reject,
      timer,
    });
    handler.postMessage({ type: 'installWebUpdate', id, url: absoluteUrl(url), version });
  });
}

/**
 * Performs an HTTP request through the iOS host (URLSession) so no browser CORS/ATS rules apply.
 * Used for all outer-world traffic in standalone mode: InnerTube, lyrics, Spotify embeds, scrobbling…
 */
export async function nativeFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const url = absoluteUrl(input);
  const method = (init.method || 'GET').toUpperCase();
  const headers = serializeHeaders(init.headers);
  let body: string | undefined;
  if (typeof init.body === 'string') body = init.body;
  else if (init.body instanceof URLSearchParams) body = init.body.toString();

  const result = await requestNative(url, method, headers, body);
  if (!Number.isFinite(result.status) || result.status < 200 || result.status > 599) {
    throw new TypeError(`Native request failed (${result.status})`);
  }
  const nullBody = result.status === 204 || result.status === 205 || result.status === 304;
  return new Response(nullBody ? null : result.body, {
    status: result.status,
    headers: result.headers || {},
  });
}

export async function nativeFetchJson<T>(input: string | URL, init: RequestInit = {}): Promise<T> {
  const response = await nativeFetch(input, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${absoluteUrl(input)}`);
  return JSON.parse(text) as T;
}
