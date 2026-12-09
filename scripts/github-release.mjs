import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

export async function verifyRelease(directory, version) {
  const name = `AuraMix-Setup-${version}.exe`;
  const manifest = yaml.load(fs.readFileSync(path.join(directory, 'latest.yml'), 'utf8'));
  const installer = path.join(directory, name);
  const entry = manifest?.files?.find(file => file.url === name);
  if (manifest?.version !== version || manifest.path !== name || !entry ||
      entry.size !== fs.statSync(installer).size || !fs.statSync(installer + '.blockmap').size) {
    throw new Error('Bộ cài, blockmap và latest.yml không cùng phiên bản hoặc thiếu dữ liệu.');
  }
  const hash = createHash('sha512');
  for await (const chunk of fs.createReadStream(installer)) hash.update(chunk);
  const digest = hash.digest('base64');
  if (digest !== entry.sha512 || digest !== manifest.sha512) throw new Error('SHA-512 của bộ cài không khớp latest.yml.');
  return [name, name + '.blockmap', 'latest.yml'];
}

// Keep incomplete uploads in a draft. A retry replaces assets on that draft only.
export async function publishRelease(repo, version, directory, names, token) {
  const api = `https://api.github.com/repos/${repo}/releases`;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'AuraMix-Release',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  async function request(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers } });
    if (!response.ok) throw new Error(`GitHub HTTP ${response.status}: ${await response.text()}`);
    return response.status === 204 ? null : response.json();
  }
  function json(method, body) {
    return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  }
  const tag = `v${version}`;
  let release;
  for (let page = 1; ; page++) {
    const releases = await request(`${api}?per_page=100&page=${page}`);
    release = releases.find(item => item.tag_name === tag);
    if (release || releases.length < 100) break;
  }
  if (release && !release.draft) {
    const hasAllAssets = names.every((n) =>
      release.assets?.some((a) => a.name === n && a.state === 'uploaded')
    );
    if (process.env.GITHUB_ACTIONS === 'true' && hasAllAssets) {
      console.log(`[AuraMix] ${tag} đã có sẵn đầy đủ tệp phát hành trên GitHub Releases.`);
      return;
    }
    throw new Error(`${tag} đã được phát hành. Hãy chọn số phiên bản mới.`);
  }
  if (!release) {
    const target = repo.toLowerCase() === process.env.GITHUB_REPOSITORY?.toLowerCase()
      ? process.env.GITHUB_SHA : undefined;
    release = await request(api, json('POST', {
      tag_name: tag, name: `AuraMix ${tag}`, target_commitish: target, draft: true,
    }));
  }
  for (const name of names) {
    const previous = release.assets.find(asset => asset.name === name);
    if (previous) await request(`${api}/assets/${previous.id}`, { method: 'DELETE' });
    const url = new URL(release.upload_url.split('{')[0]);
    url.searchParams.set('name', name);
    const file = path.join(directory, name);
    console.log(`[AuraMix] Uploading ${name}`);
    const asset = await request(url, {
      method: 'POST', headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(fs.statSync(file).size),
      },
      body: fs.createReadStream(file), duplex: 'half',
    });
    if (asset.state !== 'uploaded' || asset.size !== fs.statSync(file).size) {
      throw new Error(`GitHub chưa nhận đủ tệp ${name}.`);
    }
  }
  const published = await request(`${api}/${release.id}`, json('PATCH', { draft: false, make_latest: 'legacy' }));
  console.log(`[AuraMix] Published ${published.html_url}`);
}
