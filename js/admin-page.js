import { APP_CONFIG, isCloudinaryConfigured, isFirebaseConfigured, normalizeCategoryName } from './config.js';
import { extractRawImageUrl, formatBytes, getThumbnailUrl, uploadToCloudinary } from './cloudinary.js';
import {
  createBackground,
  deleteBackground,
  fetchBackgroundsPage,
  signInAdmin,
  signOutAdmin,
  subscribeAuthState,
  updateBackground,
} from './firebase-service.js';
import { escapeHtml, formatNumber, injectShell, showToast } from './utils.js';

const els = {
  authLoading: document.getElementById('admin-auth-loading'),
  loginSection: document.getElementById('admin-login-section'),
  dashboardSection: document.getElementById('admin-dashboard-section'),
  loginForm: document.getElementById('admin-login-form'),
  loginPassword: document.getElementById('login-password'),
  togglePwBtn: document.getElementById('toggle-pw-btn'),
  adminEmailBadge: document.getElementById('admin-email-badge'),
  logoutBtn: document.getElementById('admin-logout-btn'),
  configAlert: document.getElementById('admin-config-alert'),
  uploadForm: document.getElementById('upload-form'),
  fileInput: document.getElementById('file-input'),
  fileQueuePreview: document.getElementById('file-queue-preview'),
  uploadBtn: document.getElementById('upload-submit-btn'),
  uploadProgressWrap: document.getElementById('upload-progress-wrap'),
  uploadProgressBar: document.getElementById('upload-progress-bar'),
  uploadStatusText: document.getElementById('upload-status-text'),
  categorySelect: document.getElementById('upload-category'),
  titleInput: document.getElementById('upload-title'),
  descInput: document.getElementById('upload-description'),
  tagsInput: document.getElementById('upload-tags'),
  orientationSelect: document.getElementById('upload-orientation'),
  resolutionInput: document.getElementById('upload-resolution'),
  detectedFormatHint: document.getElementById('detected-format-hint'),
  statTotal: document.getElementById('stat-total'),
  statDownloads: document.getElementById('stat-downloads'),
  statViews: document.getElementById('stat-views'),
  statMode: document.getElementById('stat-mode'),
  adminSearch: document.getElementById('admin-search'),
  adminList: document.getElementById('admin-list'),
  editModal: document.getElementById('edit-modal'),
  editForm: document.getElementById('edit-form'),
  closeEditBtn: document.getElementById('close-edit-btn'),
  editCategorySelect: document.getElementById('edit-category'),
};

let adminItems = [];
let selectedFiles = [];
let currentAdminUser = null;

async function getAdminAuthHeaders() {
  if (currentAdminUser && typeof currentAdminUser.getIdToken === 'function') {
    const token = await currentAdminUser.getIdToken();
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  }
  return { 'Content-Type': 'application/json' };
}

async function indexImageInBackend(item) {
  try {
    const headers = await getAdminAuthHeaders();
    if (!headers.Authorization) return null;
    const res = await fetch('/api/admin/index-image', {
      method: 'POST',
      headers,
      body: JSON.stringify(item),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function removeImageFromBackend(id) {
  try {
    const headers = await getAdminAuthHeaders();
    if (!headers.Authorization) return;
    await fetch(`/api/admin/image?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers,
    });
  } catch {
    // non-fatal
  }
}

async function loadAiAdminStats() {
  const notice = document.getElementById('ai-backend-notice');
  try {
    const headers = await getAdminAuthHeaders();
    if (!headers.Authorization) {
      if (notice) notice.textContent = 'Demo Mode: Connect Firebase & Cloudflare Worker D1 to manage live AI stats.';
      return;
    }
    const res = await fetch('/api/admin/stats', { headers });
    if (!res.ok) {
      if (notice) notice.textContent = 'AI backend (Worker + D1) not yet connected. Configure D1 & deploy via GitHub (see SETUP.md).';
      return;
    }
    const data = await res.json();
    const p = data.providers || {};
    if (notice) {
      notice.textContent = `D1: ${p.d1Configured ? 'Connected' : 'Missing'} • Workers AI: ${p.workersAiConfigured ? 'Active' : 'Missing'} • Gemini Secret: ${p.geminiConfigured ? 'Set' : 'Not set'}`;
    }
    document.getElementById('ai-stat-users').textContent = formatNumber(data.totalUsers);
    document.getElementById('ai-stat-daily-searches').textContent = formatNumber(data.dailyAiSearches);
    document.getElementById('ai-stat-total-req').textContent = formatNumber(data.totalAiRequests);
    document.getElementById('ai-stat-failed').textContent = formatNumber(data.failedRequests);
    document.getElementById('ai-stat-credits-used').textContent = formatNumber(data.creditsUsedToday);

    const s = data.settings;
    if (s) {
      document.getElementById('ai-daily-credits').value = s.daily_credits ?? 20;
      document.getElementById('ai-search-cost').value = s.search_cost ?? 1;
      document.getElementById('ai-similar-cost').value = s.similar_cost ?? 1;
      document.getElementById('ai-rec-cost').value = s.recommendation_cost ?? 1;
      document.getElementById('ai-primary-provider').value = s.primary_provider || 'workers_ai';
      document.getElementById('ai-enabled-select').value = String(Boolean(s.ai_enabled));
      document.getElementById('ai-guest-select').value = String(Boolean(s.guest_search_enabled));
      document.getElementById('ai-gemini-fallback').value = String(Boolean(s.gemini_fallback_enabled));
      if (Array.isArray(s.categories) && s.categories.length) {
        APP_CONFIG.categories = s.categories;
        populateCategorySelects();
        document.getElementById('ai-categories-input').value = s.categories.filter((c) => c !== 'All').join(', ');
      }
    }
  } catch {
    if (notice) notice.textContent = 'AI backend (Worker + D1) is not active on this host yet.';
  }
}

function filenameToTitle(filename) {
  return filename
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function readImageMeta(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      URL.revokeObjectURL(url);
      resolve({
        width: w,
        height: h,
        orientation: h > w ? '9:16' : '16:9',
        resolution: `${w} × ${h} (${w >= 2000 || h >= 2000 ? '2K HD' : 'HD'})`,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 2560, height: 1440, orientation: '16:9', resolution: '2560 × 1440 (2K HD)' });
    };
    img.src = url;
  });
}

function fileToDemoDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(file);
  });
}

function populateCategorySelects() {
  const options = APP_CONFIG.categories
    .filter((c) => c !== 'All')
    .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    .join('');
  els.categorySelect.innerHTML = options;
  els.editCategorySelect.innerHTML = options;
}

function renderStatusAlert() {
  const fbOk = isFirebaseConfigured();
  const clOk = isCloudinaryConfigured();
  els.statMode.textContent = fbOk && clOk ? 'Live Cloud' : 'Demo Mode';

  if (fbOk && clOk) {
    els.configAlert.innerHTML = '';
    return;
  }

  const missing = [];
  if (!fbOk) missing.push('Firebase Config');
  if (!clOk) missing.push('Cloudinary Settings');
  els.configAlert.innerHTML = `
    <div class="license-box" style="background: rgba(245, 158, 11, 0.12); border-color: rgba(245, 158, 11, 0.4); color: #fde68a; margin-bottom: 18px;">
      <strong>Setup Pending (${escapeHtml(missing.join(' + '))}):</strong>
      Running in Demo Mode. Add your live keys in <code>js/config.js</code>.
    </div>
  `;
}

async function handleFileSelection() {
  selectedFiles = Array.from(els.fileInput.files || []);
  if (!selectedFiles.length) {
    els.fileQueuePreview.innerHTML = '';
    if (els.detectedFormatHint) els.detectedFormatHint.textContent = '';
    return;
  }

  const firstMeta = await readImageMeta(selectedFiles[0]);
  els.resolutionInput.value = firstMeta.resolution;
  if (els.detectedFormatHint) {
    els.detectedFormatHint.textContent = `Detected ratio: ${firstMeta.orientation} (${firstMeta.width}×${firstMeta.height}, ${formatBytes(selectedFiles[0].size)})`;
  }
  if (!els.titleInput.value.trim() && selectedFiles.length === 1) {
    els.titleInput.value = filenameToTitle(selectedFiles[0].name);
  }

  els.fileQueuePreview.innerHTML = `
    <div style="font-size:0.84rem; color:#7dd3fc; margin-top:8px;">
      Selected ${selectedFiles.length} file${selectedFiles.length > 1 ? 's' : ''}:
      ${selectedFiles.map((f) => escapeHtml(f.name)).join(', ')}
    </div>
  `;
}

async function handleUploadSubmit(e) {
  e.preventDefault();
  if (!selectedFiles.length) {
    showToast('Please select at least 1 photo from your gallery.');
    return;
  }

  const baseTitle = els.titleInput.value.trim();
  const description = els.descInput.value.trim();
  const category = els.categorySelect.value;
  const tags = els.tagsInput.value;
  const chosenMode = els.orientationSelect.value;
  const useCloudinary = isCloudinaryConfigured();

  els.uploadBtn.disabled = true;
  els.uploadProgressWrap.style.display = 'block';

  let uploadedCount = 0;

  try {
    for (let i = 0; i < selectedFiles.length; i += 1) {
      const file = selectedFiles[i];
      const meta = await readImageMeta(file);
      const itemTitle =
        selectedFiles.length === 1 && baseTitle
          ? baseTitle
          : baseTitle
          ? `${baseTitle} (${i + 1})`
          : filenameToTitle(file.name);

      els.uploadStatusText.textContent = `Uploading ${i + 1}/${selectedFiles.length}: ${itemTitle}`;
      els.uploadProgressBar.style.width = '5%';

      let imageUrl = '';
      let publicId = '';
      let fileSizeBytes = file.size || 0;

      if (useCloudinary) {
        const clRes = await uploadToCloudinary(file, (pct) => {
          els.uploadProgressBar.style.width = `${pct}%`;
        });
        imageUrl = clRes.imageUrl;
        publicId = clRes.publicId;
        fileSizeBytes = clRes.bytes || file.size || 0;
      } else {
        imageUrl = await fileToDemoDataUrl(file);
        els.uploadProgressBar.style.width = '100%';
      }

      const finalOrientation = chosenMode === 'auto' ? meta.orientation : chosenMode;
      const cropAspect =
        chosenMode !== 'auto' && chosenMode !== meta.orientation ? chosenMode : '';

      const finalResolution =
        selectedFiles.length === 1 && els.resolutionInput.value.trim() && !cropAspect
          ? els.resolutionInput.value.trim()
          : cropAspect === '9:16'
          ? '1440 × 2560 (2K HD)'
          : cropAspect === '16:9'
          ? '2560 × 1440 (2K HD)'
          : meta.resolution;

      const created = await createBackground({
        title: itemTitle,
        description,
        category,
        orientation: finalOrientation,
        cropAspect,
        resolution: finalResolution,
        fileSizeBytes,
        tags,
        imageUrl,
        publicId,
      });

      // Index metadata + AI embedding in D1 without blocking or deleting on failure
      const indexRes = await indexImageInBackend({
        ...created,
        width: cropAspect === '9:16' ? 1440 : cropAspect === '16:9' ? 2560 : meta.width,
        height: cropAspect === '9:16' ? 2560 : cropAspect === '16:9' ? 1440 : meta.height,
      });
      if (indexRes && indexRes.ok === false) {
        showToast(`Saved "${itemTitle}" (AI index pending: ${indexRes.status})`);
      }

      uploadedCount += 1;
    }

    showToast(`${uploadedCount} background${uploadedCount > 1 ? 's' : ''} published!`);
    els.uploadForm.reset();
    selectedFiles = [];
    els.fileQueuePreview.innerHTML = '';
    if (els.detectedFormatHint) els.detectedFormatHint.textContent = '';
    await loadAdminList();
  } catch (err) {
    showToast(err.message || 'Upload failed');
  } finally {
    els.uploadBtn.disabled = false;
    setTimeout(() => {
      els.uploadProgressWrap.style.display = 'none';
      els.uploadProgressBar.style.width = '0%';
    }, 1200);
  }
}

function renderAdminList() {
  const q = (els.adminSearch.value || '').trim().toLowerCase();
  const filtered = q
    ? adminItems.filter((item) =>
        `${item.title} ${item.category} ${(item.tags || []).join(' ')}`.toLowerCase().includes(q)
      )
    : adminItems;

  const totalDl = adminItems.reduce((acc, i) => acc + Number(i.downloads || 0), 0);
  const totalViews = adminItems.reduce((acc, i) => acc + Number(i.views || 0), 0);
  els.statTotal.textContent = formatNumber(adminItems.length);
  els.statDownloads.textContent = formatNumber(totalDl);
  els.statViews.textContent = formatNumber(totalViews);

  if (!filtered.length) {
    els.adminList.innerHTML = '<div class="empty-state">No backgrounds found.</div>';
    return;
  }

  els.adminList.innerHTML = filtered
    .map(
      (item) => `
      <div class="admin-item">
        <img
          src="${escapeHtml(getThumbnailUrl(item))}"
          data-fb="${escapeHtml(extractRawImageUrl(item))}"
          onerror="if(this.dataset.fb&&this.src!==this.dataset.fb){this.src=this.dataset.fb;}"
          alt="${escapeHtml(item.title)}"
        />
        <div class="admin-item-info">
          <div style="font-weight:700;">${escapeHtml(item.title)}</div>
          <div style="font-size:0.8rem; color:var(--text-muted);">
            ${escapeHtml(item.category)} • ${escapeHtml(item.orientation)} • ↓ ${formatNumber(item.downloads)} • 👁 ${formatNumber(item.views)}
          </div>
        </div>
        <div class="admin-item-actions">
          <a href="photo.html?id=${encodeURIComponent(item.id)}" class="btn btn-secondary btn-sm">View</a>
          <button type="button" class="btn btn-secondary btn-sm" data-edit-id="${escapeHtml(item.id)}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-delete-id="${escapeHtml(item.id)}">Delete</button>
        </div>
      </div>
    `
    )
    .join('');
}

async function loadAdminList() {
  const res = await fetchBackgroundsPage({ pageSize: 100 });
  adminItems = res.items;
  renderAdminList();
}

function openEditModal(id) {
  const item = adminItems.find((i) => i.id === id);
  if (!item) return;
  document.getElementById('edit-id').value = item.id;
  document.getElementById('edit-title').value = item.title;
  document.getElementById('edit-description').value = item.description || '';
  document.getElementById('edit-category').value = normalizeCategoryName(item.category);
  document.getElementById('edit-orientation').value = item.orientation || '16:9';
  document.getElementById('edit-crop-mode').value = item.cropAspect ? 'force' : 'keep';
  document.getElementById('edit-resolution').value = item.resolution || '2560 × 1440 (2K HD)';
  document.getElementById('edit-tags').value = (item.tags || []).join(', ');
  els.editModal.classList.add('open');
}

function setupEvents() {
  els.togglePwBtn?.addEventListener('click', () => {
    const isHidden = els.loginPassword.type === 'password';
    els.loginPassword.type = isHidden ? 'text' : 'password';
    els.togglePwBtn.textContent = isHidden ? 'Hide' : 'Show';
  });

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const password = els.loginPassword.value;
    try {
      await signInAdmin(email, password);
      showToast('Admin login successful');
    } catch (err) {
      showToast(err.message || 'Login failed');
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    await signOutAdmin();
    showToast('Logged out');
  });

  els.fileInput.addEventListener('change', handleFileSelection);
  els.uploadForm.addEventListener('submit', handleUploadSubmit);
  els.adminSearch.addEventListener('input', renderAdminList);

  els.adminList.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit-id]');
    if (editBtn) {
      openEditModal(editBtn.dataset.editId);
      return;
    }

    const delBtn = e.target.closest('[data-delete-id]');
    if (delBtn) {
      const id = delBtn.dataset.deleteId;
      delBtn.disabled = true;
      delBtn.textContent = 'Deleting...';
      try {
        await deleteBackground(id);
        await removeImageFromBackend(id);
        showToast('Background deleted');
        await loadAdminList();
      } catch (err) {
        showToast(err.message || 'Delete failed');
        delBtn.disabled = false;
        delBtn.textContent = 'Delete';
      }
    }
  });

  els.closeEditBtn.addEventListener('click', () => els.editModal.classList.remove('open'));
  els.editModal.addEventListener('click', (e) => {
    if (e.target === els.editModal) els.editModal.classList.remove('open');
  });

  els.editForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('edit-id').value;
    const orientation = document.getElementById('edit-orientation').value;
    const cropMode = document.getElementById('edit-crop-mode').value;
    try {
      const payload = {
        title: document.getElementById('edit-title').value.trim(),
        description: document.getElementById('edit-description').value.trim(),
        category: document.getElementById('edit-category').value,
        orientation,
        cropAspect: cropMode === 'force' ? orientation : '',
        resolution: document.getElementById('edit-resolution').value.trim(),
        tags: document.getElementById('edit-tags').value,
      };
      await updateBackground(id, payload);
      const existing = adminItems.find((i) => i.id === id);
      if (existing) {
        indexImageInBackend({ ...existing, ...payload });
      }
      els.editModal.classList.remove('open');
      showToast('Background updated!');
      await loadAdminList();
    } catch (err) {
      showToast(err.message || 'Update failed');
    }
  });

  document.getElementById('ai-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const headers = await getAdminAuthHeaders();
      const catsRaw = document.getElementById('ai-categories-input').value;
      const categories = catsRaw
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          daily_credits: Number(document.getElementById('ai-daily-credits').value),
          search_cost: Number(document.getElementById('ai-search-cost').value),
          similar_cost: Number(document.getElementById('ai-similar-cost').value),
          recommendation_cost: Number(document.getElementById('ai-rec-cost').value),
          primary_provider: document.getElementById('ai-primary-provider').value,
          ai_enabled: document.getElementById('ai-enabled-select').value === 'true',
          guest_search_enabled: document.getElementById('ai-guest-select').value === 'true',
          gemini_fallback_enabled: document.getElementById('ai-gemini-fallback').value === 'true',
          categories: categories.length ? categories : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save AI settings');
      showToast('AI & Credit settings saved!');
      await loadAiAdminStats();
    } catch (err) {
      showToast(err.message || 'Failed to save AI settings');
    }
  });

  document.getElementById('ai-scan-all-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const statusEl = document.getElementById('ai-scan-status');
    btn.disabled = true;
    btn.textContent = 'Scanning...';
    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.textContent = 'Scanning Firestore library and generating AI embeddings...';
    }
    try {
      const headers = await getAdminAuthHeaders();
      const res = await fetch('/api/admin/scan-all', {
        method: 'POST',
        headers,
        body: JSON.stringify({ forceReindex: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Scan failed');
      const s = data.summary || {};
      if (statusEl) {
        statusEl.textContent = `Done! Found: ${s.totalFound || 0} • Indexed: ${s.processed || 0} • Failed: ${s.failed || 0}`;
      }
      showToast(`Indexed ${s.processed || 0} images!`);
      await loadAiAdminStats();
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message || 'Scan failed';
      showToast(err.message || 'Scan failed');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Scan & Index All Images';
    }
  });
}

function init() {
  injectShell('admin');
  populateCategorySelects();
  renderStatusAlert();
  setupEvents();

  subscribeAuthState(async (user) => {
    currentAdminUser = user;
    if (els.authLoading) els.authLoading.style.display = 'none';
    if (user) {
      els.loginSection.style.display = 'none';
      els.dashboardSection.style.display = 'block';
      els.adminEmailBadge.textContent = user.email || 'Admin';
      await Promise.all([loadAdminList(), loadAiAdminStats()]);
    } else {
      els.loginSection.style.display = 'block';
      els.dashboardSection.style.display = 'none';
    }
  });
}

init();
