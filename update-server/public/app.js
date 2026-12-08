const $ = (sel) => document.querySelector(sel);

let latestState = null;
let ymlManuallyEdited = false;

function formatMB(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 3200);
}

function getAdminHeaders(extra = {}) {
  const tok = ($('#inp-token')?.value || '').trim();
  return tok ? { ...extra, 'x-admin-token': tok } : extra;
}

// Tab Switching
document.querySelectorAll('.nav-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-pill').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const target = btn.dataset.tab;
    ['public', 'admin', 'deploy'].forEach((id) => {
      const panel = $(`#tab-${id}`);
      if (id === target) panel.classList.remove('hidden');
      else panel.classList.add('hidden');
    });
  });
});

async function refreshPortal() {
  try {
    const resp = await fetch('/api/release-info');
    const data = await resp.json();
    if (!data.ok) return;
    latestState = data;

    const { meta, feedUrl, downloadUrl, latestYmlRaw, files, requiresToken } = data;

    $('#pub-version-badge').textContent = `● Phiên bản v${meta.version} (${meta.channel || 'stable'})`;
    $('#pub-delta-badge').textContent = meta.hasBlockmap
      ? '⚡ Delta Blockmap Sẵn Sàng'
      : '📦 Full Installer Package';
    $('#pub-title').textContent = meta.title || 'AuraMix Ultimate Studio Noir';
    $('#pub-download-btn').href = `${downloadUrl}?download=1`;
    $('#pub-download-btn').textContent = `⬇ Tải AuraMix v${meta.version} cho Windows (.exe)`;
    $('#pub-feed-url').textContent = feedUrl;
    $('#pub-notes').textContent = meta.releaseNotes || 'Phiên bản chính thức ổn định.';
    $('#pub-date').textContent = meta.releaseDate
      ? `Cập nhật: ${new Date(meta.releaseDate).toLocaleString('vi-VN')}`
      : '';

    $('#meta-exe').textContent = meta.exeFile || '--';
    $('#meta-size').textContent = formatMB(meta.sizeBytes);
    $('#meta-blockmap').textContent = meta.hasBlockmap ? 'Có (.blockmap Delta)' : 'Chưa có';
    $('#meta-sha512').textContent = meta.sha512 || 'Chưa đồng bộ file .exe';

    const listEl = $('#pub-files-list');
    listEl.innerHTML = '';
    (files || []).forEach((f) => {
      const row = document.createElement('div');
      row.className = 'file-row';
      row.innerHTML = `
        <a href="${f.url}" target="_blank" rel="noreferrer">${f.name}</a>
        <span style="color: var(--muted); font-family: monospace;">${formatMB(f.sizeBytes)}</span>
      `;
      listEl.appendChild(row);
    });

    if (requiresToken) {
      $('#token-field-wrap').classList.remove('hidden');
    }

    // Populate Admin Form
    $('#inp-version').value = meta.version || '1.0.0';
    $('#inp-title').value = meta.title || 'AuraMix Ultimate Studio Noir';
    $('#inp-notes').value = meta.releaseNotes || '';
    $('#inp-public-url').value = meta.publicFeedUrl || feedUrl;
    $('#inp-yml').value = latestYmlRaw || '';
    ymlManuallyEdited = false;
  } catch (err) {
    console.error('Failed to load release info', err);
  }
}

$('#inp-yml').addEventListener('input', () => {
  ymlManuallyEdited = true;
});

function bumpSemver(partIdx) {
  const cur = ($('#inp-version').value || '1.0.0').trim();
  const nums = cur.split('.').map((n) => Number.parseInt(n, 10) || 0);
  while (nums.length < 3) nums.push(0);
  nums[partIdx] += 1;
  if (partIdx === 1) nums[2] = 0;
  $('#inp-version').value = `${nums[0]}.${nums[1]}.${nums[2]}`;
  ymlManuallyEdited = false;
}

$('#bump-patch-btn').addEventListener('click', () => bumpSemver(2));
$('#bump-minor-btn').addEventListener('click', () => bumpSemver(1));

$('#copy-feed-btn').addEventListener('click', async () => {
  const url = $('#pub-feed-url').textContent;
  await navigator.clipboard.writeText(url);
  showToast('Đã sao chép URL nguồn Auto-Update!');
});

$('#save-release-btn').addEventListener('click', async () => {
  const payload = {
    version: $('#inp-version').value.trim(),
    title: $('#inp-title').value.trim(),
    releaseNotes: $('#inp-notes').value.trim(),
    publicFeedUrl: $('#inp-public-url').value.trim(),
    customLatestYml: ymlManuallyEdited ? $('#inp-yml').value : null,
  };
  const resp = await fetch('/api/admin/save-metadata', {
    method: 'POST',
    headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await resp.json();
  if (resp.ok && data.ok) {
    showToast(data.message || 'Đã xuất bản phiên bản mới!');
    await refreshPortal();
  } else {
    showToast(data.error || 'Lưu thất bại');
  }
});

$('#sync-local-btn').addEventListener('click', async () => {
  const resp = await fetch('/api/admin/sync-local-release', {
    method: 'POST',
    headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      version: $('#inp-version').value.trim() || undefined,
      releaseNotes: $('#inp-notes').value.trim() || undefined,
    }),
  });
  const data = await resp.json();
  if (resp.ok && data.ok) {
    showToast(data.message);
    await refreshPortal();
  } else {
    showToast(data.error || 'Đồng bộ thất bại');
  }
});

$('#bind-app-btn').addEventListener('click', async () => {
  const feedUrl = $('#inp-public-url').value.trim();
  const resp = await fetch('/api/admin/bind-app-feed', {
    method: 'POST',
    headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ feedUrl }),
  });
  const data = await resp.json();
  if (resp.ok && data.ok) {
    showToast(data.message);
    await refreshPortal();
  } else {
    showToast(data.error || 'Không thể gắn URL');
  }
});

// Drag & Drop / Multi-file Streaming Upload (.exe + .blockmap)
const dropzone = $('#upload-dropzone');
const picker = $('#file-picker');

dropzone.addEventListener('click', () => picker.click());
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  if (e.dataTransfer?.files?.length) {
    void uploadFiles(Array.from(e.dataTransfer.files));
  }
});
picker.addEventListener('change', () => {
  if (picker.files?.length) {
    void uploadFiles(Array.from(picker.files));
    picker.value = '';
  }
});

async function uploadSingleFile(file) {
  const wrap = $('#upload-progress-wrap');
  const fill = $('#upload-fill');
  const nameEl = $('#upload-filename');
  const pctEl = $('#upload-pct');

  wrap.style.display = 'block';
  nameEl.textContent = `Đang tải lên ${file.name}...`;
  pctEl.textContent = '0%';
  fill.style.width = '0%';

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/admin/upload/${encodeURIComponent(file.name)}`);
    const tok = ($('#inp-token')?.value || '').trim();
    if (tok) xhr.setRequestHeader('x-admin-token', tok);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100);
        pctEl.textContent = `${pct}%`;
        fill.style.width = `${pct}%`;
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText));
      } else {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Network upload error'));
    xhr.send(file);
  });
}

async function uploadFiles(files) {
  // Upload .blockmap first if both .exe and .blockmap are dropped together so hasBlockmap detects true immediately!
  const sorted = [...files].sort((a, b) =>
    a.name.endsWith('.blockmap') ? -1 : b.name.endsWith('.blockmap') ? 1 : 0
  );
  try {
    for (const f of sorted) {
      await uploadSingleFile(f);
    }
    showToast(`Đã tải lên ${sorted.length} tệp & cập nhật latest.yml thành công!`);
    await refreshPortal();
  } catch (err) {
    showToast(err.message || 'Tải tệp lên thất bại');
  } finally {
    setTimeout(() => {
      $('#upload-progress-wrap').style.display = 'none';
    }, 1500);
  }
}

void refreshPortal();
