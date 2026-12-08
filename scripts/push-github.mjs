#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishRelease, verifyRelease } from './github-release.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const REPO = 'Ottodepzai/aura-music';
const OWNER = 'Ottodepzai';
const REMOTE_URL = `https://${OWNER}@github.com/${REPO}.git`;
// Official GitHub CLI public OAuth Device Flow Client ID
const DEVICE_FLOW_CLIENT_ID = '178c6fc778ccc68e1d6a';
const noBrowserOpen = process.argv.includes('--no-open');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function canPushWithToken(token) {
  if (!token) return false;
  try {
    const resp = await fetch(`https://api.github.com/repos/${REPO}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'AuraMix-Publisher',
      },
    });
    if (!resp.ok) return false;
    const data = await resp.json();
    return Boolean(data?.permissions?.push);
  } catch {
    return false;
  }
}

function readStoredGcmToken() {
  try {
    const out = spawnSync('git', ['credential', 'fill'], {
      cwd: root,
      input: `protocol=https\nhost=github.com\nusername=${OWNER}\n\n`,
      encoding: 'utf8',
      env: { ...process.env, GCM_INTERACTIVE: 'never', GIT_TERMINAL_PROMPT: '0' },
      timeout: 4000,
    });
    if (out.status !== 0 || !out.stdout) return '';
    const map = Object.fromEntries(
      out.stdout
        .trim()
        .split(/\r?\n/)
        .map((line) => {
          const i = line.indexOf('=');
          return i > 0 ? [line.slice(0, i), line.slice(i + 1)] : null;
        })
        .filter(Boolean)
    );
    return map.username?.toLowerCase() === OWNER.toLowerCase() ? map.password || '' : '';
  } catch {
    return '';
  }
}

function saveTokenToGcm(token) {
  try {
    spawnSync('git', ['credential', 'approve'], {
      cwd: root,
      input: `protocol=https\nhost=github.com\nusername=${OWNER}\npassword=${token}\n\n`,
      encoding: 'utf8',
      env: { ...process.env, GCM_INTERACTIVE: 'never', GIT_TERMINAL_PROMPT: '0' },
      timeout: 4000,
    });
  } catch {
    // non-fatal if GCM store unavailable
  }
}

async function authenticateViaDeviceFlow() {
  const initResp = await fetch('https://github.com/login/device/code', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: DEVICE_FLOW_CLIENT_ID,
      scope: 'repo workflow',
    }),
  });
  if (!initResp.ok) {
    throw new Error(`Không thể khởi tạo GitHub Device Flow (HTTP ${initResp.status}).`);
  }
  const initData = await initResp.json();
  const { device_code, user_code, verification_uri, expires_in = 900 } = initData;
  let intervalSec = Number(initData.interval) || 5;

  console.log('========================================================================');
  console.log(`  XÁC THỰC TÀI KHOẢN GITHUB "${OWNER}" (MỘT LẦN DUY NHẤT)`);
  console.log(`  1. Mở đường dẫn : ${verification_uri}`);
  console.log(`  2. Nhập mã xác nhận: ${user_code}`);
  console.log('  3. Bấm "Continue" -> "Authorize" để tự động đẩy code & bộ cài v1.0.2!');
  console.log('========================================================================\n');

  if (!noBrowserOpen && process.platform === 'win32') {
    try {
      spawnSync('clip', [], { input: user_code, encoding: 'utf8' });
      console.log(`  (Đã tự sao chép mã ${user_code} vào Clipboard — bạn chỉ cần Ctrl+V trên trình duyệt!)\n`);
      spawnSync('cmd.exe', ['/c', 'start', '', verification_uri], { stdio: 'ignore' });
    } catch {
      // ignore
    }
  }

  const deadline = Date.now() + expires_in * 1000;
  while (Date.now() < deadline) {
    await sleep(intervalSec * 1000);
    const pollResp = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: DEVICE_FLOW_CLIENT_ID,
        device_code,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
    });
    if (!pollResp.ok) continue;
    const pollData = await pollResp.json();
    if (pollData.access_token) {
      saveTokenToGcm(pollData.access_token);
      return pollData.access_token;
    }
    if (pollData.error === 'slow_down') {
      intervalSec += 5;
    } else if (pollData.error && pollData.error !== 'authorization_pending') {
      throw new Error(`Xác thực GitHub bị hủy hoặc hết hạn (${pollData.error}).`);
    }
  }
  throw new Error('Đã hết thời gian chờ nhập mã xác thực GitHub Device Flow.');
}

function pushGitWithToken(token) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auramix-askpass-'));
  const askPassJs = path.join(tmpDir, 'askpass.cjs');
  const askPassCmd = path.join(tmpDir, 'askpass.cmd');
  fs.writeFileSync(
    askPassJs,
    `const p = (process.argv[2] || '').toLowerCase();
process.stdout.write(p.includes('username') ? '${OWNER}' : (process.env.AURAMIX_EPHEMERAL_GH_TOKEN || ''));
`,
    'utf8'
  );
  fs.writeFileSync(
    askPassCmd,
    `@echo off\r\n"${process.execPath}" "${askPassJs}" %*\r\n`,
    'ascii'
  );

  try {
    spawnSync('git', ['config', 'http.sslBackend', 'openssl'], { cwd: root });
    const rem = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' });
    if (rem.status !== 0) {
      spawnSync('git', ['remote', 'add', 'origin', REMOTE_URL], { cwd: root });
    } else if (rem.stdout.trim() !== REMOTE_URL) {
      spawnSync('git', ['remote', 'set-url', 'origin', REMOTE_URL], { cwd: root });
    }

    const res = spawnSync(
      'git',
      ['-c', 'http.sslBackend=openssl', '-c', 'credential.helper=', 'push', '-u', 'origin', 'main'],
      {
        cwd: root,
        stdio: 'inherit',
        env: {
          ...process.env,
          GIT_ASKPASS: askPassCmd,
          GIT_TERMINAL_PROMPT: '0',
          GCM_INTERACTIVE: 'never',
          AURAMIX_EPHEMERAL_GH_TOKEN: token,
        },
      }
    );
    return res.status === 0;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const version = (pkg.version || '1.0.2').replace(/^v/, '');
  const releaseDir = path.join(root, 'release');

  console.log(`\n[AuraMix] Chuẩn bị phát hành v${version} lên https://github.com/${REPO} ...\n`);

  let token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || readStoredGcmToken();
  if (!(await canPushWithToken(token))) {
    token = await authenticateViaDeviceFlow();
    if (!(await canPushWithToken(token))) {
      throw new Error(
        `Tài khoản vừa xác thực không có quyền ghi vào kho ${REPO}. Hãy đăng nhập đúng tài khoản ${OWNER}.`
      );
    }
  } else {
    console.log(`[1/3] Đã xác nhận quyền ghi GitHub cho tài khoản ${OWNER}.`);
  }

  console.log(`\n[2/3] Đang đẩy toàn bộ mã nguồn nhánh main lên https://github.com/${REPO} ...`);
  if (!pushGitWithToken(token)) {
    throw new Error('Đẩy mã nguồn git push thất bại.');
  }

  console.log(
    `\n[3/3] Đang kiểm tra SHA-512 và tải AuraMix-Setup-${version}.exe, .blockmap & latest.yml lên GitHub Releases...`
  );
  const names = await verifyRelease(releaseDir, version);
  await publishRelease(REPO, version, releaseDir, names, token);

  console.log('\n========================================================================');
  console.log(`  HOÀN TẤT 100%! Mã nguồn & Bản phát hành v${version} đã lên GitHub:`);
  console.log(`  • Kho mã nguồn : https://github.com/${REPO}`);
  console.log(`  • Bản phát hành: https://github.com/${REPO}/releases/tag/v${version}`);
  console.log('========================================================================\n');
}

main().catch((err) => {
  console.error('\n[AuraMix GitHub Publish Lỗi]:', err instanceof Error ? err.message : err);
  process.exit(1);
});
