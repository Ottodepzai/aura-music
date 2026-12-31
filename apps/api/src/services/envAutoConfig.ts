import { execFile, execFileSync } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { MachineEnvSummary, MachineNetworkEndpoint } from '@auramix/shared';
import { ensureLocalTlsCredentials, type LocalTlsCredentials } from './localTls.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const HARVESTABLE_KEYS = [
  'PORT',
  'AURAMIX_PORT',
  'AURAMIX_HTTPS_PORT',
  'AURAMIX_HOST',
  'AURAMIX_PUBLIC_ORIGIN',
  'AURAMIX_AUTO_ORIGIN',
  'SPOTIFY_CLIENT_ID',
  'SPOTIFY_CLIENT_SECRET',
  'DISCORD_CLIENT_ID',
  'AURAMIX_GH_REPO',
  'AURAMIX_UPDATE_URL',
] as const;

const VIRTUAL_ADAPTER_RE =
  /vethernet|wsl|docker|vmware|virtualbox|vbox|hyper-v|loopback|radmin|hamachi|npcap|bluetooth/i;
const VPN_ADAPTER_RE = /tailscale|zerotier|wireguard|tun|tap/i;
const WIFI_ADAPTER_RE = /wi-?fi|wlan|wireless|airport|en0|wlan0/i;

export interface DetectedInterface {
  name: string;
  ip: string;
  kind: 'lan' | 'vpn';
  score: number;
}

interface RuntimeServerState {
  dataDir: string;
  httpPort: number;
  httpsPort: number | null;
  onTlsUpdated?: ((creds: LocalTlsCredentials) => void) | null;
}

let runtimeState: RuntimeServerState = {
  dataDir: '',
  httpPort: 3001,
  httpsPort: null,
  onTlsUpdated: null,
};

let latestSummary: MachineEnvSummary | null = null;
let latestTlsCreds: LocalTlsCredentials | null = null;
let lastWindowsRegOrigin = '';

function findMonorepoRoot(startDirs: readonly string[]): string | null {
  for (const start of startDirs) {
    let dir = path.resolve(start);
    for (let depth = 0; depth < 6; depth++) {
      const pkgPath = path.join(dir, 'package.json');
      const envExamplePath = path.join(dir, '.env.example');
      if (fs.existsSync(envExamplePath)) return dir;
      if (fs.existsSync(pkgPath)) {
        try {
          const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { workspaces?: unknown };
          if (Array.isArray(pkg.workspaces)) return dir;
        } catch {
          // ignore
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

function isDirWritable(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveMachineEnvPaths(dataDir: string): {
  primaryEnvPath: string;
  mirrorEnvPaths: string[];
  searchEnvPaths: string[];
} {
  const resolvedDataDir = dataDir ? path.resolve(dataDir) : path.resolve(process.cwd(), 'data');
  const appDataRoot = path.dirname(resolvedDataDir);
  const appDataEnv = path.join(appDataRoot, '.env');
  const dataInnerEnv = path.join(resolvedDataDir, '.env');
  const homeEnv = path.join(os.homedir(), '.auramix.env');
  const cwdEnv = path.resolve(process.cwd(), '.env');

  // Isolated CI smoke-test sandboxes must never modify workspace .env files
  if (process.env.AURAMIX_SMOKE_TEST_OUT) {
    return {
      primaryEnvPath: appDataEnv,
      mirrorEnvPaths: [],
      searchEnvPaths: [appDataEnv, dataInnerEnv],
    };
  }

  const repoRoot = findMonorepoRoot([process.cwd(), __dirname]);
  const repoEnv = repoRoot ? path.join(repoRoot, '.env') : null;
  const isDesktop = process.env.AURAMIX_DESKTOP === '1';

  let primaryEnvPath = appDataEnv;
  const mirrorEnvPaths: string[] = [];

  if (!isDesktop && repoEnv && isDirWritable(path.dirname(repoEnv))) {
    primaryEnvPath = repoEnv;
  } else if (isDirWritable(appDataRoot)) {
    primaryEnvPath = appDataEnv;
    if (repoEnv && repoEnv !== appDataEnv && fs.existsSync(repoEnv) && isDirWritable(path.dirname(repoEnv))) {
      mirrorEnvPaths.push(repoEnv);
    }
  } else {
    primaryEnvPath = dataInnerEnv;
  }

  const searchSet = new Set<string>();
  for (const candidate of [primaryEnvPath, repoEnv, cwdEnv, appDataEnv, dataInnerEnv, homeEnv]) {
    if (candidate) searchSet.add(path.resolve(candidate));
  }

  return {
    primaryEnvPath,
    mirrorEnvPaths,
    searchEnvPaths: [...searchSet],
  };
}

export function parseDotEnvText(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = withoutExport.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let val = withoutExport.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    } else {
      const hashIdx = val.indexOf(' #');
      if (hashIdx >= 0) val = val.slice(0, hashIdx).trim();
    }
    out[key] = val;
  }
  return out;
}

function readWindowsUserRegistryEnv(): Record<string, string> {
  if (process.platform !== 'win32' || process.env.AURAMIX_SMOKE_TEST_OUT) return {};
  try {
    const stdout = execFileSync('reg', ['query', 'HKCU\\Environment'], {
      encoding: 'utf8',
      timeout: 1200,
      windowsHide: true,
    });
    const out: Record<string, string> = {};
    const wanted = new Set<string>(HARVESTABLE_KEYS);
    for (const line of stdout.split(/\r?\n/)) {
      const match = /^\s+([A-Za-z0-9_]+)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/.exec(line);
      if (!match) continue;
      const key = match[1];
      const value = match[2]?.trim();
      if (key && value && wanted.has(key)) {
        out[key] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function persistWindowsUserRegistryVars(vars: Record<string, string>): void {
  if (
    process.platform !== 'win32' ||
    process.env.GITHUB_ACTIONS === 'true' ||
    process.env.AURAMIX_SMOKE_TEST_OUT
  ) {
    return;
  }
  const sig = JSON.stringify(vars);
  if (sig === lastWindowsRegOrigin) return;
  lastWindowsRegOrigin = sig;

  for (const [key, value] of Object.entries(vars)) {
    if (!value) continue;
    void execFileAsync(
      'reg',
      ['add', 'HKCU\\Environment', '/v', key, '/t', 'REG_SZ', '/d', value, '/f'],
      { timeout: 2500, windowsHide: true }
    ).catch(() => {});
  }
}

/**
 * Uses an unconnected UDP socket `connect()` syscall to query the OS kernel routing table
 * for the machine's active outbound LAN IPv4 address (<1ms, zero network packets sent).
 */
export async function detectPrimaryOutboundIpv4(): Promise<string | null> {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    let settled = false;
    const finish = (ip: string | null) => {
      if (settled) return;
      settled = true;
      try {
        sock.close();
      } catch {
        // ignore
      }
      resolve(ip);
    };
    const timer = setTimeout(() => finish(null), 150);
    sock.once('error', () => {
      clearTimeout(timer);
      finish(null);
    });
    try {
      sock.connect(53, '1.1.1.1', () => {
        clearTimeout(timer);
        try {
          const addr = sock.address();
          const ip = typeof addr === 'object' ? addr.address : null;
          finish(ip && !ip.startsWith('127.') && ip !== '0.0.0.0' ? ip : null);
        } catch {
          finish(null);
        }
      });
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

function isCgnatTailscaleIp(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  return parts[0] === 100 && (parts[1] ?? 0) >= 64 && (parts[1] ?? 0) <= 127;
}

export async function detectMachineIpv4Interfaces(): Promise<{
  routedIp: string | null;
  interfaces: DetectedInterface[];
}> {
  const routedIp = await detectPrimaryOutboundIpv4();
  const nets = os.networkInterfaces();
  const seenIps = new Set<string>();
  const list: DetectedInterface[] = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      const family = String(addr.family);
      if ((family !== 'IPv4' && family !== '4') || addr.internal) continue;
      const ip = addr.address;
      if (!ip || ip.startsWith('127.') || ip.startsWith('169.254.') || seenIps.has(ip)) continue;

      // Skip VirtualBox Host-Only default gateway (192.168.56.1) unless it is the only routed IP
      if (ip === '192.168.56.1' && ip !== routedIp) continue;
      if (VIRTUAL_ADAPTER_RE.test(name) && ip !== routedIp) continue;

      seenIps.add(ip);
      const isVpn = VPN_ADAPTER_RE.test(name) || isCgnatTailscaleIp(ip);
      let score = isVpn ? 35 : 60;
      if (ip === routedIp) score += 120;
      if (WIFI_ADAPTER_RE.test(name)) score += 45;
      if (ip.startsWith('192.168.')) score += 30;
      else if (ip.startsWith('10.')) score += 20;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) score += 15;

      list.push({
        name,
        ip,
        kind: isVpn ? 'vpn' : 'lan',
        score,
      });
    }
  }

  if (routedIp && !seenIps.has(routedIp) && net.isIP(routedIp) === 4) {
    list.push({
      name: 'Primary Network',
      ip: routedIp,
      kind: isCgnatTailscaleIp(routedIp) ? 'vpn' : 'lan',
      score: 200,
    });
  }

  list.sort((a, b) => b.score - a.score);
  return { routedIp, interfaces: list };
}

async function detectLocalExternalHttpsTunnel(
  httpPort: number,
  httpsPort: number | null
): Promise<{ name: string; origin: string } | null> {
  if (process.env.AURAMIX_SMOKE_TEST_OUT) return null;

  // 1. Check local ngrok agent API (127.0.0.1:4040) if running on this machine
  try {
    const resp = await fetch('http://127.0.0.1:4040/api/tunnels', {
      signal: AbortSignal.timeout(320),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        tunnels?: Array<{ public_url?: string; config?: { addr?: string } }>;
      };
      for (const t of data.tunnels ?? []) {
        if (!t.public_url?.startsWith('https://')) continue;
        const addr = t.config?.addr ?? '';
        if (
          addr.includes(String(httpPort)) ||
          (httpsPort && addr.includes(String(httpsPort)))
        ) {
          return { name: 'ngrok HTTPS Tunnel', origin: new URL(t.public_url).origin };
        }
      }
    }
  } catch {
    // ngrok not running
  }

  // 2. Check Tailscale MagicDNS HTTPS certificate domain if tailscale is active
  try {
    const { stdout } = await execFileAsync('tailscale', ['status', '--json'], {
      timeout: 700,
      windowsHide: true,
    });
    const parsed = JSON.parse(stdout) as {
      BackendState?: string;
      CertDomains?: string[];
      Self?: { DNSName?: string; Online?: boolean };
    };
    if (parsed.BackendState === 'Running' && parsed.Self?.Online) {
      const certDomain = parsed.CertDomains?.[0] || parsed.Self.DNSName?.replace(/\.$/, '');
      if (certDomain && certDomain.endsWith('.ts.net') && (parsed.CertDomains?.length ?? 0) > 0) {
        return { name: 'Tailscale HTTPS', origin: `https://${certDomain}` };
      }
    }
  } catch {
    // tailscale not installed or inactive
  }

  return null;
}

function isCustomExternalHttpsOrigin(rawOrigin: string | undefined, autoFlag: string | undefined): boolean {
  if (!rawOrigin || autoFlag === '1') return false;
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local')) return false;
    if (net.isIP(host) !== 0) return false;
    return true;
  } catch {
    return false;
  }
}

function formatEnvValue(val: string): string {
  if (!val) return '';
  if (/[\s#"']/.test(val)) {
    return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return val;
}

function upsertEnvFile(filePath: string, managedVars: Record<string, string>, hostname: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });

  const managedKeys = Object.keys(managedVars);
  const writtenKeys = new Set<string>();
  const outputLines: string[] = [];

  if (fs.existsSync(filePath)) {
    const existing = fs.readFileSync(filePath, 'utf8');
    for (const line of existing.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.startsWith('# Auto-configured by AuraMix for machine:')) {
        continue;
      }
      const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = withoutExport.indexOf('=');
      if (!trimmed.startsWith('#') && eqIdx > 0) {
        const key = withoutExport.slice(0, eqIdx).trim();
        if (key in managedVars) {
          if (!writtenKeys.has(key)) {
            outputLines.push(`${key}=${formatEnvValue(managedVars[key] ?? '')}`);
            writtenKeys.add(key);
          }
          continue;
        }
      }
      outputLines.push(line);
    }
  } else {
    outputLines.push('# AuraMix Ultimate — Per-Machine Auto-Detected Environment Configuration');
  }

  while (outputLines.length > 0 && outputLines[outputLines.length - 1]?.trim() === '') {
    outputLines.pop();
  }

  const headerLine = `# Auto-configured by AuraMix for machine: ${hostname}`;
  if (!outputLines.includes(headerLine)) {
    outputLines.unshift(headerLine);
  }

  for (const key of managedKeys) {
    if (!writtenKeys.has(key)) {
      outputLines.push(`${key}=${formatEnvValue(managedVars[key] ?? '')}`);
      writtenKeys.add(key);
    }
  }

  const finalContent = `${outputLines.join('\n')}\n`;
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, finalContent, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

/**
 * Step 1 (Pre-bind): Searches existing `.env` files and Windows User Registry on this machine,
 * populating `process.env` so `PORT`, `SPOTIFY_CLIENT_ID`, etc. take effect immediately.
 */
export function preloadMachineEnvironment(dataDir: string): {
  preferredHttpPort: number;
  preferredHttpsPort: number;
  envFilePath: string;
} {
  const { primaryEnvPath, searchEnvPaths } = resolveMachineEnvPaths(dataDir);
  const mergedFromFiles: Record<string, string> = {};

  // Read from lowest priority to highest priority so primaryEnvPath wins over fallbacks
  for (const file of [...searchEnvPaths].reverse()) {
    if (!fs.existsSync(file)) continue;
    try {
      const parsed = parseDotEnvText(fs.readFileSync(file, 'utf8'));
      for (const [k, v] of Object.entries(parsed)) {
        if (v !== '') mergedFromFiles[k] = v;
      }
    } catch {
      // ignore unreadable file
    }
  }

  const winReg = readWindowsUserRegistryEnv();
  for (const key of HARVESTABLE_KEYS) {
    const current = process.env[key]?.trim();
    if (current) continue;
    const candidate = mergedFromFiles[key]?.trim() || winReg[key]?.trim();
    if (candidate) {
      process.env[key] = candidate;
    }
  }

  const preferredHttpPort =
    Number.parseInt(process.env.AURAMIX_PORT || process.env.PORT || '3001', 10) || 3001;
  const preferredHttpsPort =
    Number.parseInt(process.env.AURAMIX_HTTPS_PORT || '3443', 10) || 3443;

  return {
    preferredHttpPort,
    preferredHttpsPort,
    envFilePath: primaryEnvPath,
  };
}

/**
 * Step 2 (Boot & Live Re-Scan): Detects the machine's current active Wi-Fi/LAN/VPN IPs & tunnels,
 * ensures the SAN TLS certificate covers all machine IPs, updates `process.env.AURAMIX_PUBLIC_ORIGIN`
 * in memory, and writes the resolved configuration into the machine's `.env` file.
 */
export async function syncMachineEnvironment(opts?: {
  dataDir?: string;
  httpPort?: number;
  httpsPort?: number | null;
  onTlsUpdated?: ((creds: LocalTlsCredentials) => void) | null;
  forceAutoOrigin?: boolean;
}): Promise<MachineEnvSummary> {
  if (opts?.dataDir !== undefined) runtimeState.dataDir = opts.dataDir;
  if (opts?.httpPort !== undefined) runtimeState.httpPort = opts.httpPort;
  if (opts?.httpsPort !== undefined) runtimeState.httpsPort = opts.httpsPort;
  if (opts?.onTlsUpdated !== undefined) runtimeState.onTlsUpdated = opts.onTlsUpdated;

  const dataDir = runtimeState.dataDir || path.resolve(process.cwd(), 'data');
  const httpPort = runtimeState.httpPort || 3001;
  const httpsPort = runtimeState.httpsPort;
  const hostname = os.hostname() || 'auramix-host';

  const { primaryEnvPath, mirrorEnvPaths } = resolveMachineEnvPaths(dataDir);
  const { interfaces } = await detectMachineIpv4Interfaces();
  const primaryIp = interfaces[0]?.ip ?? null;

  // Ensure per-machine TLS certificate covers all currently detected IPv4 interfaces
  const tlsDir = path.join(dataDir, 'tls');
  let tlsReady = false;
  try {
    const prevFp = latestTlsCreds?.fingerprintSha256;
    const creds = ensureLocalTlsCredentials(
      tlsDir,
      interfaces.map((i) => i.ip),
      [hostname]
    );
    latestTlsCreds = creds;
    tlsReady = true;
    if (prevFp && prevFp !== creds.fingerprintSha256 && runtimeState.onTlsUpdated) {
      runtimeState.onTlsUpdated(creds);
    }
  } catch (err) {
    console.warn('[AuraMix AutoEnv] Local TLS generation warning:', err);
  }

  const tunnel = await detectLocalExternalHttpsTunnel(httpPort, httpsPort);
  const existingOrigin = process.env.AURAMIX_PUBLIC_ORIGIN?.trim();
  const existingAutoFlag = opts?.forceAutoOrigin ? '1' : process.env.AURAMIX_AUTO_ORIGIN?.trim();

  let publicOrigin: string | null = null;
  let originSource: MachineEnvSummary['originSource'] = 'auto-lan-https';
  let autoOriginFlag = '1';

  if (!opts?.forceAutoOrigin && isCustomExternalHttpsOrigin(existingOrigin, existingAutoFlag)) {
    publicOrigin = new URL(existingOrigin!).origin;
    originSource = 'custom-env';
    autoOriginFlag = '0';
  } else if (tunnel) {
    publicOrigin = tunnel.origin;
    originSource = 'auto-tunnel';
    autoOriginFlag = '1';
  } else if (httpsPort && primaryIp) {
    publicOrigin = `https://${primaryIp}:${httpsPort}`;
    originSource = 'auto-lan-https';
    autoOriginFlag = '1';
  } else if (httpsPort) {
    publicOrigin = `https://localhost:${httpsPort}`;
    originSource = 'auto-lan-https';
    autoOriginFlag = '1';
  }

  const endpoints: MachineNetworkEndpoint[] = [];
  if (originSource === 'custom-env' && publicOrigin) {
    endpoints.push({
      name: 'Custom HTTPS Proxy',
      ip: new URL(publicOrigin).hostname,
      url: publicOrigin,
      kind: 'custom',
      preferred: true,
    });
  }
  if (tunnel) {
    endpoints.push({
      name: tunnel.name,
      ip: new URL(tunnel.origin).hostname,
      url: tunnel.origin,
      kind: 'tunnel',
      preferred: endpoints.length === 0,
    });
  }
  // Phones on the same Wi-Fi should use plain http:// to avoid self-signed TLS prompts
  if (httpPort && originSource !== 'custom-env') {
    for (const iface of interfaces) {
      endpoints.push({
        name: iface.name,
        ip: iface.ip,
        url: `http://${iface.ip}:${httpPort}`,
        kind: iface.kind,
        preferred: endpoints.length === 0,
      });
    }
  }
  if (httpsPort) {
    for (const iface of interfaces) {
      const url = `https://${iface.ip}:${httpsPort}`;
      endpoints.push({
        name: iface.name,
        ip: iface.ip,
        url,
        kind: iface.kind,
        preferred: endpoints.length === 0,
      });
    }
  }

  const spotifyClientId = process.env.SPOTIFY_CLIENT_ID?.trim() || '';
  const spotifyClientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim() || '';
  const discordClientId = process.env.DISCORD_CLIENT_ID?.trim() || '503557087041683458';
  const hostBind = process.env.AURAMIX_HOST?.trim() || '0.0.0.0';

  // Apply live to process.env immediately
  process.env.PORT = String(httpPort);
  process.env.AURAMIX_ACTIVE_PORT = String(httpPort);
  process.env.AURAMIX_HOST = hostBind;
  if (httpsPort) {
    process.env.AURAMIX_HTTPS_PORT = String(httpsPort);
  }
  if (publicOrigin) {
    process.env.AURAMIX_PUBLIC_ORIGIN = publicOrigin;
  }
  process.env.AURAMIX_AUTO_ORIGIN = autoOriginFlag;
  process.env.DISCORD_CLIENT_ID = discordClientId;

  const managedVars: Record<string, string> = {
    PORT: String(httpPort),
    AURAMIX_HTTPS_PORT: httpsPort ? String(httpsPort) : '3443',
    AURAMIX_HOST: hostBind,
    AURAMIX_PUBLIC_ORIGIN: publicOrigin ?? '',
    AURAMIX_AUTO_ORIGIN: autoOriginFlag,
    SPOTIFY_CLIENT_ID: spotifyClientId,
    SPOTIFY_CLIENT_SECRET: spotifyClientSecret,
    DISCORD_CLIENT_ID: discordClientId,
  };

  try {
    upsertEnvFile(primaryEnvPath, managedVars, hostname);
    for (const mirror of mirrorEnvPaths) {
      try {
        upsertEnvFile(mirror, managedVars, hostname);
      } catch {
        // ignore secondary mirror write failure
      }
    }
  } catch (err) {
    console.warn('[AuraMix AutoEnv] Could not write .env file:', err);
  }

  // On Windows PCs, also keep AuraMix-namespaced HKCU\Environment vars synced automatically
  if (publicOrigin) {
    persistWindowsUserRegistryVars({
      AURAMIX_PUBLIC_ORIGIN: publicOrigin,
      AURAMIX_PORT: String(httpPort),
      ...(httpsPort ? { AURAMIX_HTTPS_PORT: String(httpsPort) } : {}),
    });
  }

  const summary: MachineEnvSummary = {
    hostname,
    envFilePath: primaryEnvPath,
    httpPort,
    httpsPort,
    publicOrigin,
    originSource,
    primaryIp,
    spotifyConfigured: Boolean(spotifyClientId && spotifyClientSecret),
    discordClientId,
    tlsCertReady: tlsReady,
    endpoints,
    syncedAt: new Date().toISOString(),
  };

  latestSummary = summary;
  return summary;
}

export async function updateMachineEnvOverrides(patch: {
  publicOrigin?: string | null;
  autoOrigin?: boolean;
  spotifyClientId?: string;
  spotifyClientSecret?: string;
}): Promise<MachineEnvSummary> {
  if (patch.spotifyClientId !== undefined) {
    process.env.SPOTIFY_CLIENT_ID = patch.spotifyClientId.trim();
  }
  if (patch.spotifyClientSecret !== undefined) {
    process.env.SPOTIFY_CLIENT_SECRET = patch.spotifyClientSecret.trim();
  }

  if (patch.autoOrigin || patch.publicOrigin === '' || patch.publicOrigin === null) {
    process.env.AURAMIX_AUTO_ORIGIN = '1';
    delete process.env.AURAMIX_PUBLIC_ORIGIN;
    return syncMachineEnvironment({ forceAutoOrigin: true });
  }

  if (typeof patch.publicOrigin === 'string' && patch.publicOrigin.trim()) {
    const parsed = new URL(patch.publicOrigin.trim());
    if (parsed.protocol !== 'https:') {
      throw new Error('AURAMIX_PUBLIC_ORIGIN must start with https://');
    }
    process.env.AURAMIX_PUBLIC_ORIGIN = parsed.origin;
    process.env.AURAMIX_AUTO_ORIGIN = '0';
  }

  return syncMachineEnvironment();
}

export function getCachedMachineEnvSummary(): MachineEnvSummary | null {
  return latestSummary;
}

export function getActiveLocalTlsCredentials(): LocalTlsCredentials | null {
  return latestTlsCreds;
}
