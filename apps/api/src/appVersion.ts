import { createRequire } from 'node:module';

export const appVersion: string = process.env.AURAMIX_APP_VERSION ||
  createRequire(import.meta.url)('../package.json').version;
