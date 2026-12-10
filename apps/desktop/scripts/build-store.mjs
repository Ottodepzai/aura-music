import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Arch, build, Platform } from 'electron-builder';

const projectDir = fileURLToPath(new URL('..', import.meta.url));
const { values } = parseArgs({ options: { preview: { type: 'boolean' } } });

function storeField(key) {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Thiếu ${key}. Dùng thông tin Product identity trong Partner Center hoặc thêm --preview để tạo gói thử.`);
  return value;
}

const identity = values.preview
  ? {
      identityName: 'AuraMix.LocalPreview',
      publisher: 'CN=AuraMix Local Preview',
      publisherDisplayName: 'AuraMix Local Preview',
      displayName: 'AuraMix Preview',
    }
  : {
      identityName: storeField('STORE_IDENTITY_NAME'),
      publisher: storeField('STORE_PUBLISHER'),
      publisherDisplayName: storeField('STORE_PUBLISHER_DISPLAY_NAME'),
      displayName: storeField('STORE_DISPLAY_NAME'),
    };

const extractor = path.join(projectDir, 'extra/bin/yt-dlp.exe');
if (fs.statSync(extractor).size <= 5_000_000) throw new Error('Gói Store cần có bản yt-dlp.exe độc lập.');
await build({
  projectDir,
  targets: Platform.WINDOWS.createTarget('appx', Arch.x64),
  publish: 'never',
  config: {
    extends: path.join(projectDir, 'electron-builder.json'),
    directories: { output: values.preview ? '../../release/store-preview' : '../../release/store' },
    extraMetadata: { distribution: 'microsoft-store' },
    win: { signExecutable: false },
    appx: {
      ...identity,
      applicationId: 'AuraMix',
      artifactName: values.preview ? 'AuraMix-Preview-${version}-${arch}.${ext}' : 'AuraMix-Store-${version}-${arch}.${ext}',
      languages: ['vi-VN', 'en-US'],
      backgroundColor: '#101116',
      minVersion: '10.0.17763.0',
    },
  },
});
