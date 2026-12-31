import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

function githubHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'AuraMix-Release',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

export async function checkPublishedRelease(repo, version, token) {
  const tag = `v${version}`;
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, {
    headers: githubHeaders(token),
    cache: 'no-store',
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`Không kiểm tra được release ${tag} (GitHub HTTP ${response.status}).`);
  const release = await response.json();
  if (release.draft) return false;
  const name = `AuraMix-Setup-${version}.exe`;
  const names = [name, name + '.blockmap', 'latest.yml'];
  if (process.env.GITHUB_ACTIONS === 'true' && !release.prerelease && names.every((file) =>
    release.assets?.some((asset) => asset.name === file && asset.state === 'uploaded' && asset.size > 0)
  )) {
    console.log(`[AuraMix] ${tag} đã có sẵn đầy đủ tệp phát hành trên GitHub Releases.`);
    return true;
  }
  throw new Error(`${tag} đã được phát hành. Hãy chọn số phiên bản mới.`);
}

export async function verifyRelease(directory, version, releaseNotes) {
  const name = `AuraMix-Setup-${version}.exe`;
  const manifest = yaml.load(fs.readFileSync(path.join(directory, 'latest.yml'), 'utf8'));
  const installer = path.join(directory, name);
  const entry = manifest?.files?.find(file => file.url === name);
  if (manifest?.version !== version || manifest.path !== name || !entry ||
      entry.size !== fs.statSync(installer).size || !fs.statSync(installer + '.blockmap').size) {
    throw new Error('Bộ cài, blockmap và latest.yml không cùng phiên bản hoặc thiếu dữ liệu.');
  }
  if (releaseNotes && manifest.releaseNotes !== releaseNotes) throw new Error('Nội dung cập nhật trong latest.yml chưa khớp bản phát hành.');
  const hash = createHash('sha512');
  for await (const chunk of fs.createReadStream(installer)) hash.update(chunk);
  const digest = hash.digest('base64');
  if (digest !== entry.sha512 || digest !== manifest.sha512) throw new Error('SHA-512 của bộ cài không khớp latest.yml.');
  return [name, name + '.blockmap', 'latest.yml'];
}

// Keep incomplete uploads in a draft. A retry replaces assets on that draft only.
export async function publishRelease(repo, version, directory, names, token, releaseNotes) {
  if (await checkPublishedRelease(repo, version, token)) return;
  const api = `https://api.github.com/repos/${repo}/releases`;
  const headers = githubHeaders(token);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function request(url, options = {}, attempt = 1) {
    // Streamed asset uploads cannot be replayed; only retry requests with in-memory bodies.
    const canRetry = !(options.body && typeof options.body.pipe === 'function');
    const retry = async (label) => {
      if (!canRetry || attempt >= 4) return false;
      const delay = 3000 * 2 ** (attempt - 1);
      console.log(`[AuraMix] ${label} — thử lại sau ${delay / 1000}s (lần ${attempt + 1}/4)`);
      await sleep(delay);
      return true;
    };
    let response;
    try {
      response = await fetch(url, { ...options, headers: { ...headers, ...options.headers } });
    } catch (error) {
      if (await retry(`Lỗi mạng GitHub: ${error.message}`)) return request(url, options, attempt + 1);
      throw error;
    }
    if (!response.ok) {
      const text = await response.text();
      if (response.status >= 500 && response.status < 600 &&
          await retry(`GitHub HTTP ${response.status}`)) {
        return request(url, options, attempt + 1);
      }
      throw Object.assign(new Error(`GitHub HTTP ${response.status}: ${text}`), { status: response.status });
    }
    return response.status === 204 ? null : response.json();
  }
  function json(method, body) {
    return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  }
  const tag = `v${version}`;
  let release;
  for (let page = 1; ; page++) {
    const releases = await request(`${api}?per_page=100&page=${page}`);
    release = releases.find(item => item.tag_name === tag && item.draft);
    if (release || releases.length < 100) break;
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
  try {
    const published = await request(`${api}/${release.id}`, json('PATCH', {
      draft: false, make_latest: 'legacy', body: releaseNotes ?? release.body ?? undefined,
    }));
    console.log(`[AuraMix] Published ${published.html_url}`);
  } catch (error) {
    if (error.status === 422 && await checkPublishedRelease(repo, version, token)) return;
    throw error;
  }
}
