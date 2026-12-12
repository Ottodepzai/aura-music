import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeFeedTarget } from '../../../packages/shared/src/updateFeed.js';

const desktopDir = fileURLToPath(new URL('../', import.meta.url));

export function resolveBuildFeed(env = process.env) {
  const defaults = JSON.parse(fs.readFileSync(path.join(desktopDir, 'extra/update-config.json'), 'utf8'));
  const repo = env.AURAMIX_GH_REPO?.trim();
  const url = env.AURAMIX_UPDATE_URL?.trim();
  if (repo && url) throw new Error('Chỉ chọn một nguồn cập nhật: AURAMIX_GH_REPO hoặc AURAMIX_UPDATE_URL.');
  let { feedProvider, feedTarget } = defaults;
  if (url) {
    feedProvider = 'generic';
    feedTarget = url;
  } else if (repo || (!feedTarget && env.GITHUB_REPOSITORY)) {
    feedProvider = 'github';
    feedTarget = repo || env.GITHUB_REPOSITORY;
  }
  if (feedProvider === 'github' && feedTarget === '') return { feedProvider, feedTarget };
  return { feedProvider, feedTarget: normalizeFeedTarget(feedProvider, feedTarget) };
}

export function resolveWindowsSigning(env = process.env) {
  const endpoint = env.SIGNING_ENDPOINT?.trim();
  const codeSigningAccountName = env.SIGNING_ACCOUNT?.trim();
  const certificateProfileName = env.SIGNING_PROFILE?.trim();
  const publisherName = env.SIGNING_PUBLISHER?.trim();
  const certificateSha1 = env.SIGNING_CERT_SHA1?.replace(/\s/g, '').toUpperCase();
  const usesAzure = Boolean(endpoint || codeSigningAccountName || certificateProfileName);
  if (usesAzure && certificateSha1) {
    throw new Error('Chọn một nguồn ký: hồ sơ Azure hoặc chứng chỉ trong Windows Certificate Store.');
  }
  if (certificateSha1) {
    if (!/^[A-F0-9]{40}$/.test(certificateSha1) || !publisherName) {
      throw new Error('Ký qua Windows cần SIGNING_CERT_SHA1 gồm 40 ký tự hex và SIGNING_PUBLISHER khớp chứng chỉ.');
    }
    return {
      publisherName,
      certificateSha1,
      options: { signtoolOptions: { certificateSha1, publisherName, signingHashAlgorithms: ['sha256'] } },
    };
  }
  if (!usesAzure && !publisherName) return null;
  if (!endpoint || !codeSigningAccountName || !certificateProfileName || !publisherName) {
    throw new Error('Ký qua Azure cần SIGNING_ENDPOINT, SIGNING_ACCOUNT, SIGNING_PROFILE và SIGNING_PUBLISHER.');
  }
  return {
    publisherName,
    options: { azureSignOptions: { endpoint, codeSigningAccountName, certificateProfileName, publisherName } },
  };
}

export function writeBuildFeed() {
  const feed = resolveBuildFeed();
  const dir = path.join(desktopDir, 'build');
  const builder = JSON.parse(fs.readFileSync(path.join(desktopDir, 'electron-builder.json'), 'utf8'));
  if (process.env.AURAMIX_RELEASE_NOTES_FILE) {
    const releaseNotes = fs.readFileSync(process.env.AURAMIX_RELEASE_NOTES_FILE, 'utf8').trim();
    builder.releaseInfo = { releaseNotes };
  }
  const signing = resolveWindowsSigning();
  if (signing) {
    builder.forceCodeSigning = true;
    Object.assign(builder.win, signing.options);
  }
  if (feed.feedProvider === 'github' && feed.feedTarget) {
    const [owner, repo] = feed.feedTarget.split('/');
    builder.publish = [{ provider: 'github', owner, repo }];
  } else {
    // NSIS needs a publish provider to emit latest.yml and the updater cache settings.
    // An unbound build never contacts this reserved domain. The user selects a feed first.
    builder.publish = [{ provider: 'generic', url: feed.feedTarget || 'https://unconfigured.invalid/' }];
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'update-config.json'), JSON.stringify(feed, null, 2));
  fs.writeFileSync(path.join(dir, 'electron-builder.generated.json'), JSON.stringify(builder, null, 2));
}
