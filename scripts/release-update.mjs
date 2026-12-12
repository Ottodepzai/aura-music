#!/usr/bin/env node
import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { resolveBuildFeed, resolveWindowsSigning } from '../apps/desktop/scripts/build-feed.mjs';
import { checkPublishedRelease, publishRelease, verifyRelease } from './github-release.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = rel => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
const writeJson = (rel, obj) => fs.writeFileSync(path.join(root, rel), JSON.stringify(obj, null, 2) + '\n');

function resolveGitHubToken(env, feedTarget) {
  if (env.GH_TOKEN || env.GITHUB_TOKEN) return env.GH_TOKEN || env.GITHUB_TOKEN;
  const owner = (feedTarget || '').split('/')[0];
  if (!owner) return '';
  try {
    const out = spawnSync('git', ['credential', 'fill'], {
      input: `protocol=https\nhost=github.com\nusername=${owner}\n\n`,
      encoding: 'utf8',
      timeout: 45000,
    });
    if (out.status !== 0 || !out.stdout) return '';
    const map = Object.fromEntries(
      out.stdout
        .trim()
        .split(/\r?\n/)
        .map((line) => {
          const idx = line.indexOf('=');
          return idx > 0 ? [line.slice(0, idx), line.slice(idx + 1)] : null;
        })
        .filter(Boolean)
    );
    return map.username?.toLowerCase() === owner.toLowerCase() ? map.password || '' : '';
  } catch {
    return '';
  }
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    repo: { type: 'string' }, url: { type: 'string' }, publish: { type: 'boolean' }, 'skip-build': { type: 'boolean' },
  } });
  const version = (positionals[0] ?? readJson('apps/desktop/package.json').version).replace(/^v/, '');
  if (positionals.length > 1 || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error('Nhập phiên bản ổn định dạng 1.2.3 hoặc v1.2.3.');
  }
  const env = { ...process.env };
  const notesPath = path.join(root, '.github', 'release-notes', `${version}.md`);
  const releaseNotes = fs.existsSync(notesPath) ? fs.readFileSync(notesPath, 'utf8').trim() : undefined;
  if (releaseNotes) env.AURAMIX_RELEASE_NOTES_FILE = notesPath;
  if (values.repo !== undefined && values.url !== undefined) throw new Error('Chỉ chọn --repo hoặc --url.');
  if (values.repo !== undefined) {
    if (!values.repo.trim()) throw new Error('Thiếu tên kho sau --repo.');
    env.AURAMIX_GH_REPO = values.repo;
    delete env.AURAMIX_UPDATE_URL;
  }
  if (values.url !== undefined) {
    if (!values.url.trim()) throw new Error('Thiếu địa chỉ sau --url.');
    env.AURAMIX_UPDATE_URL = values.url;
    delete env.AURAMIX_GH_REPO;
  }
  const feed = resolveBuildFeed(env);
  const token = values.publish ? resolveGitHubToken(env, feed.feedTarget) : (env.GH_TOKEN || env.GITHUB_TOKEN);
  if (values.publish && (feed.feedProvider !== 'github' || !feed.feedTarget || !token)) {
    throw new Error('--publish cần đăng nhập GitHub tài khoản chủ kho (hoặc đặt GH_TOKEN có quyền Contents: write).');
  }
  if (values.publish && process.env.GITHUB_ACTIONS === 'true' &&
      await checkPublishedRelease(feed.feedTarget, version, token)) return;
  const signing = resolveWindowsSigning(env);

  const lock = readJson('package-lock.json');
  for (const dir of ['', 'apps/api', 'apps/web', 'apps/desktop', 'packages/shared']) {
    const rel = path.join(dir, 'package.json');
    const pkg = readJson(rel);
    if (pkg.version !== version) writeJson(rel, { ...pkg, version });
    lock.packages[dir].version = version;
  }
  lock.version = version;
  writeJson('package-lock.json', lock);
  const directory = path.join(root, 'release');
  if (!values['skip-build']) {
    const oldManifest = path.join(directory, 'latest.yml');
    // Older releases hard-linked the portal's live manifest to the build output.
    if (fs.existsSync(oldManifest) && fs.statSync(oldManifest).nlink > 1) fs.unlinkSync(oldManifest);
    console.log(`[AuraMix] Building v${version} (${feed.feedTarget || 'chọn kho GitHub trong Cài đặt'})`);
    execSync('npm run desktop:build', { cwd: root, stdio: 'inherit', env });
  }
  const names = await verifyRelease(directory, version, releaseNotes);
  console.log(`[AuraMix] Verified SHA-512 and release files in ${directory}`);
  if (signing) {
    const verification = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      [
        "$ErrorActionPreference = 'Stop'",
        "Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1')",
        '$sig = Get-AuthenticodeSignature -LiteralPath $env:AURAMIX_INSTALLER',
        "if ($sig.Status -ne 'Valid') { throw ('Invalid installer signature: ' + $sig.Status) }",
        "if (!$sig.TimeStamperCertificate) { throw 'Installer signature does not have a verified timestamp' }",
        "if ($sig.SignerCertificate.GetNameInfo('SimpleName', $false) -cne $env:AURAMIX_SIGNER_NAME) { throw 'Installer publisher does not match SIGNING_PUBLISHER' }",
        "if ($env:AURAMIX_SIGNER_THUMBPRINT -and $sig.SignerCertificate.Thumbprint -ne $env:AURAMIX_SIGNER_THUMBPRINT) { throw 'Installer did not use the selected certificate' }",
      ].join('\n'),
    ], {
      stdio: 'inherit',
      env: {
        ...env,
        AURAMIX_INSTALLER: path.join(directory, names[0]),
        AURAMIX_SIGNER_NAME: signing.publisherName,
        AURAMIX_SIGNER_THUMBPRINT: signing.certificateSha1 ?? '',
      },
    });
    if (verification.status !== 0) throw new Error('Bộ cài chưa vượt qua kiểm tra chữ ký Authenticode.');
  }

  if (values.publish) {
    await publishRelease(feed.feedTarget, version, directory, names, token, releaseNotes);
  } else if (feed.feedProvider === 'generic') {
    const portal = path.join(root, 'update-server/releases');
    fs.mkdirSync(portal, { recursive: true });
    for (const name of names) {
      const next = path.join(portal, name + '.tmp');
      fs.copyFileSync(path.join(directory, name), next);
      fs.renameSync(next, path.join(portal, name));
    }
  }
}

main().catch(err => {
  console.error('[AuraMix Release]', err.message);
  process.exitCode = 1;
});
