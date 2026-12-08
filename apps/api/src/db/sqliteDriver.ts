import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export interface SqlRunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface SqlPreparedStatement {
  get: (...params: unknown[]) => unknown;
  all: (...params: unknown[]) => unknown[];
  run: (...params: unknown[]) => SqlRunResult;
}

export interface UniversalSqliteDb {
  exec: (sql: string) => void;
  pragma: (sql: string, opts?: { simple?: boolean }) => unknown;
  prepare: (sql: string) => SqlPreparedStatement;
  transaction: <TArgs extends unknown[], TRet>(
    fn: (...args: TArgs) => TRet
  ) => (...args: TArgs) => TRet;
  close: () => void;
}

function sanitizeParamValue(val: unknown): unknown {
  if (val === undefined) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  return val;
}

function normalizeArgs(params: unknown[], allowedNamedKeys?: Set<string> | null): unknown[] {
  if (
    params.length === 1 &&
    params[0] !== null &&
    typeof params[0] === 'object' &&
    !Array.isArray(params[0]) &&
    !(params[0] instanceof Uint8Array)
  ) {
    const src = params[0] as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src)) {
      if (allowedNamedKeys && allowedNamedKeys.size > 0 && !allowedNamedKeys.has(k)) {
        continue;
      }
      clean[k] = sanitizeParamValue(v);
    }
    return [clean];
  }
  return params.map(sanitizeParamValue);
}

/**
 * ABI-independent SQLite connection driver:
 * Prefers Node 22.5+ / Electron 35+ built-in `node:sqlite` (`DatabaseSync`) so packaged
 * desktop `.exe` builds require ZERO C++ native `.node` compilation on any Windows PC,
 * with automatic fallback to `better-sqlite3` if run on older Node runtimes.
 */
export function openUniversalSqlite(dbPath: string): UniversalSqliteDb {
  try {
    const nodeSqlite = require('node:sqlite') as {
      DatabaseSync: new (path: string, options?: { timeout?: number }) => {
        exec: (sql: string) => void;
        prepare: (sql: string) => {
          setAllowBareNamedParameters?: (allow: boolean) => void;
          setAllowUnknownNamedParameters?: (allow: boolean) => void;
          get: (...args: unknown[]) => unknown;
          all: (...args: unknown[]) => unknown[];
          run: (...args: unknown[]) => { changes: number | bigint; lastInsertRowid: number | bigint };
        };
        close: () => void;
      };
    };

    const raw = new nodeSqlite.DatabaseSync(dbPath, { timeout: 5000 });
    let txDepth = 0;

    const prepare = (sql: string): SqlPreparedStatement => {
      const stmt = raw.prepare(sql);
      stmt.setAllowBareNamedParameters?.(true);
      stmt.setAllowUnknownNamedParameters?.(true);
      const matches = [...sql.matchAll(/[@:$]([A-Za-z0-9_]+)/g)];
      const allowedKeys = matches.length > 0 ? new Set(matches.map((m) => m[1]!)) : null;
      return {
        get: (...params: unknown[]) => stmt.get(...normalizeArgs(params, allowedKeys)),
        all: (...params: unknown[]) => stmt.all(...normalizeArgs(params, allowedKeys)),
        run: (...params: unknown[]) => {
          const res = stmt.run(...normalizeArgs(params, allowedKeys));
          return {
            changes: Number(res.changes ?? 0),
            lastInsertRowid: res.lastInsertRowid,
          };
        },
      };
    };

    return {
      exec: (sql: string) => raw.exec(sql),
      pragma: (sql: string, opts?: { simple?: boolean }) => {
        const trimmed = sql.trim();
        if (trimmed.includes('=')) {
          raw.exec(`PRAGMA ${trimmed}`);
          return undefined;
        }
        const row = raw.prepare(`PRAGMA ${trimmed}`).get() as Record<string, unknown> | undefined;
        if (opts?.simple) {
          return row ? Object.values(row)[0] : undefined;
        }
        return row ? [row] : [];
      },
      prepare,
      transaction: <TArgs extends unknown[], TRet>(fn: (...args: TArgs) => TRet) => {
        return (...args: TArgs): TRet => {
          const sp = `sp_${txDepth}`;
          if (txDepth === 0) {
            raw.exec('BEGIN IMMEDIATE');
          } else {
            raw.exec(`SAVEPOINT ${sp}`);
          }
          txDepth++;
          try {
            const out = fn(...args);
            txDepth--;
            if (txDepth === 0) {
              raw.exec('COMMIT');
            } else {
              raw.exec(`RELEASE SAVEPOINT ${sp}`);
            }
            return out;
          } catch (err) {
            txDepth--;
            try {
              if (txDepth === 0) {
                raw.exec('ROLLBACK');
              } else {
                raw.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
                raw.exec(`RELEASE SAVEPOINT ${sp}`);
              }
            } catch {
              // ignore rollback error
            }
            throw err;
          }
        };
      },
      close: () => raw.close(),
    };
  } catch {
    const BetterSqlite3 = require('better-sqlite3') as new (path: string) => UniversalSqliteDb;
    return new BetterSqlite3(dbPath);
  }
}
