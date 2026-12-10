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

export function writeBuildFeed() {
  const feed = resolveBuildFeed();
  const dir = path.join(desktopDir, 'build');
  const builder = JSON.parse(fs.readFileSync(path.join(desktopDir, 'electron-builder.json'), 'utf8'));
  const azureSignOptions = {
    endpoint: process.env.SIGNING_ENDPOINT?.trim(),
    codeSigningAccountName: process.env.SIGNING_ACCOUNT?.trim(),
    certificateProfileName: process.env.SIGNING_PROFILE?.trim(),
    publisherName: process.env.SIGNING_PUBLISHER?.trim(),
  };
  const signingFields = Object.values(azureSignOptions);
  if (signingFields.some(Boolean)) {
    if (!signingFields.every(Boolean)) {
      throw new Error('Cần đủ SIGNING_ENDPOINT, SIGNING_ACCOUNT, SIGNING_PROFILE và SIGNING_PUBLISHER để ký qua Azure.');
    }
    builder.forceCodeSigning = true;
    builder.win.azureSignOptions = azureSignOptions;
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
