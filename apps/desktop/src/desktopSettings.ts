import { normalizeFeedTarget } from '@auramix/shared';

export interface FeedConfig {
  feedProvider: 'github' | 'generic';
  feedTarget: string;
}

export interface DesktopConfig extends FeedConfig {
  feedCustomized: boolean;
  autoDownload: boolean;
  autoInstallOnQuit: boolean;
  minimizeToTray: boolean;
  launchOnStartup: boolean;
}

export function readDesktopSettings(defaults: FeedConfig, raw: Partial<DesktopConfig>): DesktopConfig {
  let feed = defaults;
  let feedCustomized = false;
  // Older builds also saved the bundled localhost feed when changing unrelated preferences.
  const oldDefault = defaults.feedProvider === 'github' && raw.feedCustomized === undefined &&
    raw.feedProvider === 'generic' && typeof raw.feedTarget === 'string' &&
    raw.feedTarget.replace(/\/$/, '') === 'http://localhost:4010/releases';
  if (raw.feedCustomized !== false && !oldDefault && raw.feedTarget &&
      (raw.feedProvider === 'github' || raw.feedProvider === 'generic')) {
    try {
      feed = { feedProvider: raw.feedProvider, feedTarget: normalizeFeedTarget(raw.feedProvider, raw.feedTarget) };
      feedCustomized = true;
    } catch { /* use the bundled feed if the old setting is malformed */ }
  }
  return {
    ...feed, feedCustomized,
    autoDownload: typeof raw.autoDownload === 'boolean' ? raw.autoDownload : true,
    autoInstallOnQuit: typeof raw.autoInstallOnQuit === 'boolean' ? raw.autoInstallOnQuit : true,
    minimizeToTray: typeof raw.minimizeToTray === 'boolean' ? raw.minimizeToTray : true,
    launchOnStartup: raw.launchOnStartup === true,
  };
}
