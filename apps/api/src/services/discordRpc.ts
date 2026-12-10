import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { DiscordPresencePayload, DiscordPresenceStatus } from '@auramix/shared';

/**
 * Default public Discord Application ID for local music Rich Presence
 * (Users can also override with their own Discord Application Client ID in the UI).
 */
const DEFAULT_DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || '503557087041683458';

const OPCODE_HANDSHAKE = 0;
const OPCODE_FRAME = 1;
const OPCODE_CLOSE = 2;
const OPCODE_PING = 3;
const OPCODE_PONG = 4;

function getDiscordIpcPath(index: number): string {
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\discord-ipc-${index}`;
  }
  const dir =
    process.env.XDG_RUNTIME_DIR ||
    process.env.TMPDIR ||
    process.env.TMP ||
    process.env.TEMP ||
    os.tmpdir() ||
    '/tmp';
  return path.join(dir, `discord-ipc-${index}`);
}

function encodeIpcFrame(opcode: number, payload: Record<string, unknown>): Buffer {
  const json = JSON.stringify(payload);
  const body = Buffer.from(json, 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(opcode, 0);
  header.writeInt32LE(body.byteLength, 4);
  return Buffer.concat([header, body]);
}

/** Extracts direct external HTTPS image URL from `/api/cover?url=...` so Discord's CDN proxy renders album art! */
function resolveExternalHttpsCover(rawCoverUrl?: string): string {
  if (!rawCoverUrl) {
    return 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=512&q=80';
  }
  if (rawCoverUrl.startsWith('https://')) {
    return rawCoverUrl;
  }
  try {
    const parsed = new URL(rawCoverUrl, 'http://localhost:3001');
    const embedded = parsed.searchParams.get('url');
    if (embedded && embedded.startsWith('https://')) {
      return embedded;
    }
  } catch {
    // fallback below
  }
  return 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=512&q=80';
}

class LocalDiscordRichPresenceManager {
  private socket: net.Socket | null = null;
  private rxBuf: Buffer = Buffer.alloc(0);
  private connected = false;
  private connecting = false;
  private enabled = true;
  private clientId = DEFAULT_DISCORD_CLIENT_ID;
  private discordUser: string | null = null;
  private statusMessage = 'Ready to connect to Discord Desktop';
  private lastPayload: DiscordPresencePayload | null = null;
  private lastActivitySummary: DiscordPresenceStatus['lastActivity'] = null;
  private lastConnectAttemptMs = 0;
  private rejectedByDiscord = false;

  public getStatus(): DiscordPresenceStatus {
    return {
      enabled: this.enabled,
      connected: this.connected,
      clientId: this.clientId,
      discordUser: this.discordUser,
      statusMessage: this.statusMessage,
      lastActivity: this.lastActivitySummary,
    };
  }

  public endSession(): void {
    this.enabled = false;
    this.lastPayload = null;
    this.clearActivity();
    this.disconnectSocket();
    this.discordUser = null;
  }

  public async updatePresence(payload: DiscordPresencePayload): Promise<DiscordPresenceStatus> {
    const nextClientId = (payload.clientId || '').trim() || this.clientId || DEFAULT_DISCORD_CLIENT_ID;
    const clientChanged = nextClientId !== this.clientId;
    this.clientId = nextClientId;
    this.enabled = payload.enabled;
    this.lastPayload = payload;

    if (!this.enabled) {
      this.clearActivity();
      this.statusMessage = 'Discord Rich Presence paused by user';
      return this.getStatus();
    }

    if (clientChanged && this.socket) {
      this.disconnectSocket();
    }

    if (!this.connected && !this.connecting && Date.now() - this.lastConnectAttemptMs > 4500) {
      await this.tryConnect();
    }

    this.dispatchActivity(payload);
    return this.getStatus();
  }

  public async reconnectNow(customClientId?: string): Promise<DiscordPresenceStatus> {
    if (customClientId && customClientId.trim()) {
      this.clientId = customClientId.trim();
    }
    this.enabled = true;
    this.disconnectSocket();
    this.lastConnectAttemptMs = 0;
    await this.tryConnect();
    if (this.lastPayload) {
      this.dispatchActivity({ ...this.lastPayload, enabled: true });
    }
    return this.getStatus();
  }

  private disconnectSocket(): void {
    this.connected = false;
    this.connecting = false;
    this.rxBuf = Buffer.alloc(0);
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {
        // ignore
      }
      this.socket = null;
    }
  }

  private async tryConnect(): Promise<boolean> {
    if (this.connected || this.connecting) return this.connected;
    this.connecting = true;
    this.rejectedByDiscord = false;
    this.lastConnectAttemptMs = Date.now();

    for (let i = 0; i < 10; i++) {
      const pipePath = getDiscordIpcPath(i);
      const ok = await this.tryPipe(pipePath);
      if (ok) {
        this.connecting = false;
        return true;
      }
      if (this.rejectedByDiscord) {
        break;
      }
    }

    this.connecting = false;
    this.connected = false;
    if (!this.rejectedByDiscord) {
      this.statusMessage = 'Discord Desktop IPC not running (Live Preview active)';
    }
    return false;
  }

  private tryPipe(pipePath: string): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const sock = net.createConnection(pipePath);
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          sock.destroy();
          resolve(false);
        }
      }, 2000);

      sock.once('error', () => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          sock.destroy();
          resolve(false);
        }
      });

      sock.once('connect', () => {
        this.socket = sock;
        this.rxBuf = Buffer.alloc(0);

        sock.on('data', (chunk: Buffer) => {
          this.handleIncomingBytes(chunk, (readyOk) => {
            clearTimeout(timeout);
            if (!settled) {
              settled = true;
              resolve(readyOk);
            }
          });
        });

        sock.on('close', () => {
          if (this.socket === sock) {
            this.connected = false;
            this.socket = null;
            this.statusMessage = 'Discord IPC disconnected';
          }
        });

        sock.on('error', () => {
          if (this.socket === sock) {
            this.connected = false;
            this.socket = null;
          }
        });

        try {
          sock.write(
            encodeIpcFrame(OPCODE_HANDSHAKE, {
              v: 1,
              client_id: this.clientId,
            })
          );
        } catch {
          clearTimeout(timeout);
          if (!settled) {
            settled = true;
            sock.destroy();
            resolve(false);
          }
        }
      });
    });
  }

  private handleIncomingBytes(chunk: Buffer, onHandshakeResult?: (ok: boolean) => void): void {
    this.rxBuf = Buffer.concat([this.rxBuf, chunk]);

    while (this.rxBuf.byteLength >= 8) {
      const op = this.rxBuf.readInt32LE(0);
      const len = this.rxBuf.readInt32LE(4);
      if (len < 0 || len > 1024 * 1024) {
        this.disconnectSocket();
        onHandshakeResult?.(false);
        return;
      }
      if (this.rxBuf.byteLength < 8 + len) break;

      const rawJson = this.rxBuf.subarray(8, 8 + len).toString('utf8');
      this.rxBuf = this.rxBuf.subarray(8 + len);

      if (op === OPCODE_PING && this.socket) {
        try {
          this.socket.write(encodeIpcFrame(OPCODE_PONG, JSON.parse(rawJson || '{}')));
        } catch {
          // ignore
        }
        continue;
      }

      if (op === OPCODE_CLOSE) {
        this.rejectedByDiscord = true;
        this.statusMessage = 'Discord rejected Custom Client ID (leave blank for default)';
        this.disconnectSocket();
        onHandshakeResult?.(false);
        return;
      }

      if (op === OPCODE_FRAME) {
        try {
          const msg = JSON.parse(rawJson) as {
            cmd?: string;
            evt?: string;
            data?: {
              user?: { username?: string; global_name?: string };
              message?: string;
            };
          };
          if (msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
            this.connected = true;
            const u = msg.data?.user;
            this.discordUser = u?.global_name || u?.username || 'Discord User';
            this.statusMessage = `Connected to Discord (@${this.discordUser})`;
            onHandshakeResult?.(true);
          } else if (msg.evt === 'ERROR') {
            this.statusMessage = msg.data?.message || 'Discord RPC error';
            onHandshakeResult?.(false);
          }
        } catch {
          // ignore malformed frame
        }
      }
    }
  }

  private clearActivity(): void {
    this.lastActivitySummary = null;
    if (!this.connected || !this.socket) return;
    try {
      this.socket.write(
        encodeIpcFrame(OPCODE_FRAME, {
          cmd: 'SET_ACTIVITY',
          args: {
            pid: process.pid,
            activity: null,
          },
          nonce: crypto.randomUUID(),
        })
      );
    } catch {
      this.disconnectSocket();
    }
  }

  private dispatchActivity(p: DiscordPresencePayload): void {
    if (!p.title) {
      this.clearActivity();
      return;
    }

    const largeImage = resolveExternalHttpsCover(p.coverUrl);
    const keyTag = p.bpm && p.camelotKey ? ` • ${Math.round(p.bpm)} BPM [${p.camelotKey}]` : '';
    const details = `${p.title}`.slice(0, 120);
    const state = p.isTransitioning && p.incomingTitle
      ? `${p.artist || 'Unknown'} • Mixing → ${p.incomingTitle}`.slice(0, 120)
      : `${p.artist || 'Unknown Artist'}${keyTag}${p.isPlaying ? '' : ' (Paused)'}`.slice(0, 120);

    const nowMs = Date.now();
    const curSec = Math.max(0, p.currentTime ?? 0);
    const durSec = Math.max(0, p.duration ?? 0);
    const startMs = p.isPlaying ? Math.round(nowMs - curSec * 1000) : undefined;
    const endMs =
      p.isPlaying && durSec > curSec + 1
        ? Math.round(nowMs + (durSec - curSec) * 1000)
        : undefined;

    this.lastActivitySummary = {
      details,
      state,
      largeImage,
      startTimestamp: startMs,
      endTimestamp: endMs,
    };

    if (!this.connected || !this.socket) return;

    const activity: Record<string, unknown> = {
      name: 'AuraMix',
      type: 2, // Listening to AuraMix
      details,
      state,
      assets: {
        large_image: largeImage,
        large_text: `${p.album || 'AuraMix Ultimate'} • Dual-Deck Studio Noir`.slice(0, 120),
      },
    };

    if (startMs && endMs) {
      activity.timestamps = { start: startMs, end: endMs };
    }

    if (p.externalUrl && /^https:\/\//i.test(p.externalUrl)) {
      activity.buttons = [
        {
          label: 'Listen Track',
          url: p.externalUrl,
        },
      ];
    }

    try {
      this.socket.write(
        encodeIpcFrame(OPCODE_FRAME, {
          cmd: 'SET_ACTIVITY',
          args: {
            pid: process.pid,
            activity,
          },
          nonce: crypto.randomUUID(),
        })
      );
    } catch {
      this.disconnectSocket();
    }
  }
}

export const discordRpcManager = new LocalDiscordRichPresenceManager();
