import { createHash, randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import type { HttpBindings } from '@hono/node-server';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { AURAMIX_DATA_DIR, withAccountDatabase } from '../db/sqlite.js';
import { openUniversalSqlite } from '../db/sqliteDriver.js';
import { discordRpcManager } from '../services/discordRpc.js';

export type AccountEnv = { Bindings: HttpBindings };
const accounts = openUniversalSqlite(path.join(AURAMIX_DATA_DIR, 'accounts.db'));
accounts.pragma('journal_mode = WAL');
accounts.pragma('foreign_keys = ON');
accounts.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL
  );
`);
const cookieName = 'auramix_session';
const sessionSeconds = 30 * 24 * 60 * 60;
const attempts = new Map<string, { start: number; count: number }>();
let pending = 0;
const dummySalt = randomBytes(16).toString('hex');
const passwordHash = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  derive(password, salt, 64, { N: 32768, r: 8, p: 2, maxmem: 64 * 1024 * 1024 }, (error, key) => {
    if (error) reject(error);
    else resolve(key);
  });
});

interface Account {
  id: string;
  username: string;
}

function digest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function getAccount(c: Context<AccountEnv>): Account | undefined {
  const token = getCookie(c, cookieName);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return;
  return accounts.prepare(`
    SELECT accounts.id, username FROM sessions JOIN accounts ON accounts.id = account_id
    WHERE token_hash = ? AND expires_at > ?
  `).get(digest(token), Date.now()) as Account | undefined;
}

export function isLocalAccountRequest(c: Context<AccountEnv>): boolean {
  const address = c.env?.incoming?.socket.remoteAddress;
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address ?? '') &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(c.req.url).hostname);
}

export function getPublicOrigin(): URL | null {
  try {
    const url = new URL(process.env.AURAMIX_PUBLIC_ORIGIN ?? '');
    if (url.protocol === 'https:' && !url.username && !url.password) return url;
  } catch { /* public HTTPS hosting is optional */ }
  return null;
}

function secureOrigin(c: Context<AccountEnv>): boolean {
  const external = getPublicOrigin();
  const url = new URL(c.req.url);
  const encryptedSocket = Boolean(
    (c.env?.incoming?.socket as { encrypted?: boolean } | undefined)?.encrypted
  );
  if (url.protocol === 'https:' || encryptedSocket) return true;
  if (!external) return false;
  const address = c.env?.incoming?.socket.remoteAddress;
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address ?? '') &&
    c.req.header('X-Forwarded-Proto') === 'https' && external.host === url.host;
}

function sameOrigin(c: Context<AccountEnv>): boolean {
  if (c.req.header('Sec-Fetch-Site') === 'cross-site') return false;
  const origin = c.req.header('Origin');
  const url = new URL(c.req.url);
  if (secureOrigin(c)) url.protocol = 'https:';
  return !origin || origin === url.origin;
}

export const requireAccount: MiddlewareHandler<AccountEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  const session = getAccount(c);
  if (!session) return c.json({ error: 'sign_in_required' }, 401);
  if (!isLocalAccountRequest(c) && !secureOrigin(c)) return c.json({ error: 'https_required' }, 403);
  if (!sameOrigin(c)) return c.json({ error: 'invalid_origin' }, 403);
  const expected = c.req.header('X-AuraMix-Account');
  if (expected && expected !== session.id) return c.json({ error: 'account_changed' }, 409);
  await withAccountDatabase(session.id, next);
};

export const accountRoutes = new Hono<AccountEnv>();
accountRoutes.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  if (!sameOrigin(c)) return c.json({ error: 'invalid_origin' }, 403);
  await next();
});

accountRoutes.get('/session', (c) => c.json({
  account: getAccount(c) ?? null,
  canAuthenticate: isLocalAccountRequest(c) || secureOrigin(c),
}));

accountRoutes.use('/:action', bodyLimit({ maxSize: 4096 }));
accountRoutes.post('/:action', async (c) => {
  const action = c.req.param('action');
  if (action === 'logout') {
    const token = getCookie(c, cookieName);
    const account = getAccount(c);
    const expected = c.req.header('X-AuraMix-Account');
    if (expected && account && account.id !== expected) return c.json({ error: 'account_changed' }, 409);
    if (isLocalAccountRequest(c) && account?.id === 'legacy') discordRpcManager.endSession();
    if (token) accounts.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(token));
    deleteCookie(c, cookieName, { path: '/', secure: secureOrigin(c) });
    return c.json({ ok: true });
  }
  if (action !== 'register' && action !== 'login') return c.notFound();
  const local = isLocalAccountRequest(c);
  const secure = secureOrigin(c);
  if (!local && !secure) return c.json({ error: 'https_required' }, 403);
  if (getAccount(c)) return c.json({ error: 'already_signed_in' }, 409);
  const body = await c.req.json().catch(() => null);
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = body?.password;
  if (!/^[a-z0-9][a-z0-9_.-]{2,29}$/.test(username) || typeof password !== 'string' ||
      password.length < 10 || password.length > 128) {
    return c.json({ error: 'invalid_credentials' }, 400);
  }

  const now = Date.now();
  for (const [key, entry] of attempts) if (now - entry.start >= 60_000) attempts.delete(key);
  const key = c.env?.incoming?.socket.remoteAddress ?? 'local';
  const limit = attempts.get(key) ?? { start: now, count: 0 };
  if (limit.count >= 12 || pending >= 4) return c.json({ error: 'too_many_attempts' }, 429);
  limit.count++;
  attempts.set(key, limit);
  pending++;

  let account: Account | undefined;
  try {
    if (action === 'register') {
      const salt = randomBytes(16).toString('hex');
      const hash = (await passwordHash(password, salt)).toString('hex');
      // The first account created directly on the host inherits the pre-account library.
      const id = randomBytes(16).toString('hex');
      account = accounts.prepare(`
        INSERT INTO accounts (id, username, salt, password_hash)
        VALUES (CASE WHEN ? AND NOT EXISTS (SELECT 1 FROM accounts WHERE id = 'legacy')
                     THEN 'legacy' ELSE ? END, ?, ?, ?)
        ON CONFLICT (username) DO NOTHING RETURNING id, username
      `).get(local, id, username, salt, hash) as Account | undefined;
      if (!account) return c.json({ error: 'username_unavailable' }, 409);
    } else {
      const row = accounts.prepare('SELECT * FROM accounts WHERE username = ?').get(username) as
        (Account & { salt: string; password_hash: string }) | undefined;
      const actual = await passwordHash(password, row?.salt ?? dummySalt);
      if (!timingSafeEqual(actual, row ? Buffer.from(row.password_hash, 'hex') : Buffer.alloc(64)) || !row) {
        return c.json({ error: 'incorrect_credentials' }, 401);
      }
      account = { id: row.id, username: row.username };
    }
  } finally {
    pending--;
  }

  const token = randomBytes(32).toString('hex');
  accounts.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  accounts.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), account.id, now + sessionSeconds * 1000);
  setCookie(c, cookieName, token, {
    httpOnly: true, sameSite: 'Strict', secure, path: '/', maxAge: sessionSeconds,
  });
  return c.json({ account });
});
