/** @param {'github' | 'generic'} provider @param {string} target */
export function normalizeFeedTarget(provider, target) {
  const value = target.trim();
  if (provider === 'github') {
    // Accept a repository slug, its clone URL, or a link copied from Releases.
    const match = /^(?:https?:\/\/github\.com\/)?([a-z\d](?:[a-z\d-]*[a-z\d])?)\/([a-z\d._-]+)(?:\/releases(?:[/?#].*)?)?\/?$/i.exec(value);
    const repo = match?.[2]?.replace(/\.git$/i, '');
    if (!match || !repo || repo === '.' || repo === '..') {
      throw new Error('Nhập tên-chủ-kho/tên-kho hoặc đường dẫn kho trên github.com.');
    }
    return `${match[1]}/${repo}`;
  }
  let url;
  try {
    url = new URL(value);
  } catch { /* the validation below supplies the field error */ }
  if (provider !== 'generic' || !url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Nhập địa chỉ HTTP hoặc HTTPS của thư mục chứa latest.yml.');
  }
  url.hash = '';
  url.pathname = url.pathname.replace(/(?:\/latest\.yml)?\/?$/i, '/');
  return url.href;
}

/** @param {'github' | 'generic'} provider @param {string} target */
export function getReleasePage(provider, target) {
  const normalized = normalizeFeedTarget(provider, target);
  return provider === 'github'
    ? `https://github.com/${normalized}/releases/latest`
    : normalized.replace(/\/releases\/$/i, '/');
}
