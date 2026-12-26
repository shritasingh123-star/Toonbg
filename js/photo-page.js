import { APP_CONFIG } from './config.js';
import {
  downloadOriginalImage,
  extractRawImageUrl,
  fetchRemoteFileSize,
  formatBytes,
  getPreviewUrl,
  getThumbnailUrl,
} from './cloudinary.js';
import {
  getBackgroundById,
  getRelatedBackgrounds,
  getSelectedItemPreview,
  getUserRating,
  incrementBackgroundStat,
  incrementUniqueView,
  saveSelectedItemPreview,
  submitBackgroundRating,
} from './firebase-service.js';
import {
  escapeHtml,
  formatNumber,
  formatRating,
  getFavorites,
  injectShell,
  preloadImages,
  registerServiceWorker,
  renderAdSlot,
  renderBackgroundCard,
  setTopLoadingBar,
  showToast,
  toggleFavorite,
} from './utils.js';

const params = new URLSearchParams(window.location.search);
const photoId = params.get('id');

const els = {
  topAd: document.getElementById('detail-top-ad'),
  bottomAd: document.getElementById('detail-bottom-ad'),
  content: document.getElementById('detail-content'),
  relatedSection: document.getElementById('related-section'),
  relatedGrid: document.getElementById('related-grid'),
};

let currentItem = null;
let countdownTimer = null;
let isRatingSubmitting = false;

function renderDetailSkeleton() {
  return `
    <div class="detail-layout">
      <div class="skeleton-card" style="padding:14px;">
        <div class="skeleton-thumb shimmer" style="aspect-ratio:16/10; border-radius:12px;"></div>
        <div class="skeleton-body" style="padding:14px 4px 6px;">
          <div class="skeleton-line shimmer" style="width:72%; height:20px;"></div>
          <div class="skeleton-line shimmer" style="width:94%;"></div>
          <div class="skeleton-pills-row" style="margin-top:4px;">
            <div class="skeleton-pill shimmer" style="width:68px;"></div>
            <div class="skeleton-pill shimmer" style="width:82px;"></div>
          </div>
        </div>
      </div>
      <div class="skeleton-card" style="padding:18px;">
        <div class="skeleton-stats-row">
          <div class="skeleton-stat shimmer"></div>
          <div class="skeleton-stat shimmer"></div>
          <div class="skeleton-stat shimmer"></div>
        </div>
        <div class="skeleton-pill shimmer" style="width:100%; height:46px; margin:16px 0;"></div>
        <div class="skeleton-line shimmer" style="width:55%;"></div>
        <div class="skeleton-line shimmer" style="width:88%; margin-top:10px;"></div>
        <div class="skeleton-line shimmer" style="width:74%; margin-top:8px;"></div>
      </div>
    </div>
  `;
}

function updateSeoMeta(item) {
  document.title = `${item.title} - 2K HD | ${APP_CONFIG.siteName}`;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc && item.description) {
    metaDesc.setAttribute('content', item.description);
  }
}

function startDownloadCountdown(btn, timerWrap, timerText, progressFill) {
  if (!currentItem || countdownTimer) return;

  const totalSeconds = APP_CONFIG.downloadTimerSeconds;
  let remaining = totalSeconds;
  btn.disabled = true;
  timerWrap.style.display = 'block';
  timerText.textContent = `Preparing 2K HD file... ${remaining}s`;
  progressFill.style.width = '8%';

  countdownTimer = setInterval(async () => {
    remaining -= 1;
    const pct = Math.round(((totalSeconds - remaining) / totalSeconds) * 100);
    progressFill.style.width = `${pct}%`;

    if (remaining > 0) {
      timerText.textContent = `Preparing 2K HD file... ${remaining}s`;
      return;
    }

    clearInterval(countdownTimer);
    countdownTimer = null;
    timerText.textContent = 'Starting 2K HD download...';

    currentItem.downloads = Number(currentItem.downloads || 0) + 1;
    const dlCountEl = document.getElementById('stat-downloads');
    if (dlCountEl) {
      dlCountEl.textContent = `↓ ${formatNumber(currentItem.downloads)}`;
    }
    incrementBackgroundStat(currentItem.id, 'downloads');

    const ok = await downloadOriginalImage(currentItem, currentItem.title);
    showToast(ok ? '2K HD image saved to Downloads!' : 'Download started!');
    btn.disabled = false;
    btn.textContent = '↓ Download 2K HD Again';
    setTimeout(() => {
      timerWrap.style.display = 'none';
      progressFill.style.width = '0%';
    }, 1200);
  }, 1000);
}

function renderStarsMarkup(userStars, rating) {
  const starsHtml = [1, 2, 3, 4, 5]
    .map(
      (n) => `
      <button
        type="button"
        class="star-btn ${n <= userStars ? 'filled' : ''}"
        data-rate="${n}"
        ${userStars ? 'disabled' : ''}
        aria-label="Rate ${n} star${n > 1 ? 's' : ''}"
      >★</button>
    `
    )
    .join('');

  return `
    <div class="rating-box">
      <div class="rating-head">
        <span id="rating-prompt-text">${userStars ? `You rated ${userStars}/5` : 'Rate this background'}</span>
        <span id="rating-summary-text" style="color:var(--text-muted); font-size:0.8rem;">
          ${rating.count ? `${rating.avg} (${rating.count})` : 'No ratings yet'}
        </span>
      </div>
      <div class="stars-row" id="stars-row">${starsHtml}</div>
    </div>
  `;
}

function deriveRealSpecs(item, resolvedBytes = 0) {
  const m = String(item.resolution || '').match(/(\d{3,5})\s*[×xX*]\s*(\d{3,5})/);
  const width = m ? Number(m[1]) : 0;
  const height = m ? Number(m[2]) : 0;
  const cleanUrl = String(item.imageUrl || '').split('?')[0].toLowerCase();
  const format = cleanUrl.endsWith('.png')
    ? 'PNG'
    : cleanUrl.endsWith('.webp')
    ? 'WEBP'
    : cleanUrl.endsWith('.jpg') || cleanUrl.endsWith('.jpeg')
    ? 'JPG'
    : 'Not Available';
  const maxDim = Math.max(width, height);
  const quality =
    maxDim >= 2000
      ? '2K HD'
      : maxDim >= 1920
      ? 'Full HD'
      : maxDim >= 1000
      ? 'HD'
      : maxDim > 0
      ? 'Standard'
      : 'Not Available';
  const bytes = resolvedBytes || item.fileSizeBytes || 0;
  const uploadDate = item.createdAt
    ? new Date(Number(item.createdAt)).toISOString().slice(0, 10)
    : 'Not Available';
  return {
    widthLabel: width ? `${width} px` : 'Not Available',
    heightLabel: height ? `${height} px` : 'Not Available',
    resolutionLabel: width && height ? `${width} × ${height}` : (item.resolution || 'Not Available'),
    aspectRatio: item.orientation || 'Not Available',
    format,
    quality,
    fileSizeLabel: bytes > 0 ? formatBytes(bytes) : 'Not Available',
    uploadDate,
  };
}

function renderDetail(item, { viewAdded = false, resolvedBytes = 0 } = {}) {
  const previewSrc = getPreviewUrl(item);
  const rawSrc = extractRawImageUrl(item);
  const favSet = new Set(getFavorites());
  const isFav = favSet.has(item.id);
  const rating = formatRating(item);
  const userStars = getUserRating(item.id);
  const displayViews = Number(item.views || 0) + (viewAdded ? 1 : 0);
  const specs = deriveRealSpecs(item, resolvedBytes);
  const sizeLabel = specs.fileSizeLabel;

  els.content.innerHTML = `
    <div class="detail-layout reveal-ready">
      <div class="preview-box">
        <div class="preview-img-wrap">
          <img
            src="${escapeHtml(previewSrc)}"
            data-fb="${escapeHtml(rawSrc)}"
            onerror="if(this.dataset.fb&&this.src!==this.dataset.fb){this.src=this.dataset.fb;}"
            alt="${escapeHtml(item.title)}"
            draggable="false"
          />
          <div class="card-top-overlay">
            <span class="badge-hd">2K HD • ${escapeHtml(item.orientation || '16:9')}</span>
          </div>
        </div>
        <div class="preview-meta">
          <h1>${escapeHtml(item.title)}</h1>
          <p>${escapeHtml(item.description || 'Clean 2D cartoon story background ready for YouTube videos, Shorts, and animation apps.')}</p>
        </div>
      </div>

      <aside class="detail-panel">
        <div class="stats-3col">
          <div class="stat-pill-box">
            <span class="stat-pill-value" id="stat-downloads">↓ ${formatNumber(item.downloads)}</span>
            <span class="stat-pill-label">Downloads</span>
          </div>
          <div class="stat-pill-box">
            <span class="stat-pill-value" id="stat-rating">★ ${escapeHtml(rating.avg)}</span>
            <span class="stat-pill-label" id="stat-rating-count">${rating.count ? `${rating.count} ratings` : 'Rating'}</span>
          </div>
          <div class="stat-pill-box">
            <span class="stat-pill-value" id="stat-file-size">${escapeHtml(sizeLabel)}</span>
            <span class="stat-pill-label">${escapeHtml(item.orientation || '16:9')} • 2K HD</span>
          </div>
        </div>

        <button type="button" id="download-2k-btn" class="btn btn-primary btn-download-hero">
          ↓ Download 2K HD Free
        </button>

        <div id="timer-box" class="timer-box" style="display:none;">
          <div id="timer-text" style="font-weight:700; font-size:0.9rem;">Preparing 2K HD file...</div>
          <div class="progress-track">
            <div id="timer-progress" class="progress-fill"></div>
          </div>
        </div>

        ${renderStarsMarkup(userStars, rating)}

        <div class="detail-info-row">
          <span>Category: <strong>${escapeHtml(item.category)}</strong></span>
          <span>Resolution: <strong>${escapeHtml(item.resolution || '2560 × 1440')}</strong></span>
          <span>Views: <strong>${formatNumber(displayViews)}</strong></span>
        </div>

        ${
          item.tags?.length
            ? `<div class="tags-list">
                ${item.tags.map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`).join('')}
              </div>`
            : ''
        }

        <div class="license-box">
          <strong>✓ Free for Creators:</strong> Safe to use in YouTube cartoon stories, Shorts, and animations.
        </div>

        <div class="detail-actions-row">
          <button type="button" id="detail-fav-btn" class="btn btn-secondary" style="flex:1;">
            ${isFav ? '♥ Saved' : '♡ Save'}
          </button>
          <button type="button" id="share-btn" class="btn btn-secondary" style="flex:1;">
            Share Link
          </button>
        </div>
      </aside>
    </div>

    <section class="panel details-full-section">
      <h2 style="font-size:1.1rem; margin-bottom:12px;">Complete Image Details</h2>
      <div class="details-15-grid">
        <div class="spec-item"><div class="spec-label">Image Name</div><div class="spec-value">${escapeHtml(item.title || 'Not Available')}</div></div>
        <div class="spec-item"><div class="spec-label">Category</div><div class="spec-value">${escapeHtml(item.category || 'Not Available')}</div></div>
        <div class="spec-item"><div class="spec-label">Original Resolution</div><div class="spec-value">${escapeHtml(specs.resolutionLabel)}</div></div>
        <div class="spec-item"><div class="spec-label">Width</div><div class="spec-value">${escapeHtml(specs.widthLabel)}</div></div>
        <div class="spec-item"><div class="spec-label">Height</div><div class="spec-value">${escapeHtml(specs.heightLabel)}</div></div>
        <div class="spec-item"><div class="spec-label">File Size</div><div class="spec-value" id="full-file-size">${escapeHtml(specs.fileSizeLabel)}</div></div>
        <div class="spec-item"><div class="spec-label">Aspect Ratio</div><div class="spec-value">${escapeHtml(specs.aspectRatio)}</div></div>
        <div class="spec-item"><div class="spec-label">File Format</div><div class="spec-value">${escapeHtml(specs.format)}</div></div>
        <div class="spec-item"><div class="spec-label">Quality</div><div class="spec-value">${escapeHtml(specs.quality)}</div></div>
        <div class="spec-item"><div class="spec-label">Total Downloads</div><div class="spec-value">${formatNumber(item.downloads)}</div></div>
        <div class="spec-item"><div class="spec-label">Average Rating</div><div class="spec-value">${rating.count ? `${rating.avg}/5` : 'Not Available'}</div></div>
        <div class="spec-item"><div class="spec-label">Total Ratings</div><div class="spec-value">${rating.count}</div></div>
        <div class="spec-item"><div class="spec-label">Upload Date</div><div class="spec-value">${escapeHtml(specs.uploadDate)}</div></div>
        <div class="spec-item"><div class="spec-label">Views</div><div class="spec-value">${formatNumber(displayViews)}</div></div>
        <div class="spec-item full-span"><div class="spec-label">Description</div><div class="spec-value" style="font-weight:500;">${escapeHtml(item.description || 'Not Available')}</div></div>
        <div class="spec-item full-span"><div class="spec-label">Tags</div><div class="spec-value" style="font-weight:500;">${escapeHtml(item.tags?.length ? item.tags.join(', ') : 'Not Available')}</div></div>
      </div>
    </section>
  `;

  const dlBtn = document.getElementById('download-2k-btn');
  const timerBox = document.getElementById('timer-box');
  const timerText = document.getElementById('timer-text');
  const timerProgress = document.getElementById('timer-progress');

  dlBtn.addEventListener('click', () =>
    startDownloadCountdown(dlBtn, timerBox, timerText, timerProgress)
  );

  const favBtn = document.getElementById('detail-fav-btn');
  favBtn.addEventListener('click', () => {
    const added = toggleFavorite(item.id);
    favBtn.textContent = added ? '♥ Saved' : '♡ Save';
    showToast(added ? 'Saved to Favorites' : 'Removed from Favorites');
  });

  document.getElementById('share-btn').addEventListener('click', async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: item.title, url: window.location.href });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('Link copied!');
    } catch {
      showToast('Copy link from your browser address bar');
    }
  });

  // Optimistic instant 0ms star rating update
  const starsRow = document.getElementById('stars-row');
  starsRow?.addEventListener('click', async (e) => {
    const starBtn = e.target.closest('[data-rate]');
    if (!starBtn || starBtn.disabled || isRatingSubmitting) return;

    const stars = Number(starBtn.dataset.rate);
    const prevSum = Number(item.ratingSum || 0);
    const prevCount = Number(item.ratingCount || 0);

    // Apply immediately to UI (0ms delay)
    isRatingSubmitting = true;
    item.ratingSum = prevSum + stars;
    item.ratingCount = prevCount + 1;
    const optimistic = formatRating(item);

    document.getElementById('stat-rating').textContent = `★ ${optimistic.avg}`;
    document.getElementById('stat-rating-count').textContent = `${optimistic.count} rating${optimistic.count === 1 ? '' : 's'}`;
    document.getElementById('rating-summary-text').textContent = `${optimistic.avg} (${optimistic.count})`;
    document.getElementById('rating-prompt-text').textContent = `You rated ${stars}/5`;
    starsRow.querySelectorAll('[data-rate]').forEach((btn) => {
      btn.disabled = true;
      btn.classList.toggle('filled', Number(btn.dataset.rate) <= stars);
    });
    showToast(`Rated ${stars}/5!`);

    try {
      await submitBackgroundRating(item.id, stars);
    } catch (err) {
      // Rollback if Firestore rejects
      item.ratingSum = prevSum;
      item.ratingCount = prevCount;
      const reverted = formatRating(item);
      document.getElementById('stat-rating').textContent = `★ ${reverted.avg}`;
      document.getElementById('stat-rating-count').textContent = reverted.count ? `${reverted.count} ratings` : 'Rating';
      document.getElementById('rating-summary-text').textContent = reverted.count ? `${reverted.avg} (${reverted.count})` : 'No ratings yet';
      document.getElementById('rating-prompt-text').textContent = 'Rate this background';
      starsRow.querySelectorAll('[data-rate]').forEach((btn) => {
        btn.disabled = false;
        btn.classList.remove('filled');
      });
      showToast(err.message || 'Could not save rating');
    } finally {
      isRatingSubmitting = false;
    }
  });
}

async function loadPage() {
  if (!photoId) {
    els.content.innerHTML = `
      <div class="empty-state" style="margin: 24px 0;">
        <h2>Background not found</h2>
        <p style="margin: 10px 0 18px;">Please select a 2D cartoon background from Explore.</p>
        <a href="index.html" class="btn btn-primary">Back to Explore</a>
      </div>
    `;
    return;
  }

  setTopLoadingBar(true);
  els.content.innerHTML = renderDetailSkeleton();
  els.relatedSection.style.display = 'none';

  // Start preloading main preview image at 0ms if clicked from Explore
  const cachedPreview = getSelectedItemPreview(photoId);
  const earlyImgPromise = cachedPreview
    ? preloadImages([getPreviewUrl(cachedPreview), extractRawImageUrl(cachedPreview)], 2200)
    : Promise.resolve();

  try {
    const [item] = await Promise.all([getBackgroundById(photoId), earlyImgPromise]);
    if (!item) {
      setTopLoadingBar(false);
      els.content.innerHTML = `
        <div class="empty-state" style="margin: 24px 0;">
          <h2>Background not available</h2>
          <p style="margin: 10px 0 18px;">This item may have been removed or the link is invalid.</p>
          <a href="index.html" class="btn btn-primary">Back to Explore</a>
        </div>
      `;
      return;
    }

    currentItem = item;
    updateSeoMeta(item);

    // Ensure the live preview image is ready before replacing skeleton so it reveals all at once
    if (!cachedPreview || cachedPreview.imageUrl !== item.imageUrl || cachedPreview.cropAspect !== item.cropAspect) {
      await preloadImages([getPreviewUrl(item), extractRawImageUrl(item)], 2400);
    }

    const viewAdded = await incrementUniqueView(item.id);
    setTopLoadingBar(false);
    renderDetail(item, { viewAdded });

    // Non-blocking enrichment: file size & related cards load smoothly without delaying the photo
    if (!item.fileSizeBytes) {
      fetchRemoteFileSize(item).then((bytes) => {
        if (!bytes) return;
        const label = formatBytes(bytes);
        const sizeEl = document.getElementById('stat-file-size');
        const fullSizeEl = document.getElementById('full-file-size');
        if (sizeEl) sizeEl.textContent = label;
        if (fullSizeEl) fullSizeEl.textContent = label;
      });
    }

    getRelatedBackgrounds(item.category, item.id, 4).then(async (related) => {
      if (!related.length) return;
      await preloadImages(related.map((r) => getThumbnailUrl(r)), 2000);
      const favSet = new Set(getFavorites());
      els.relatedGrid.innerHTML = related.map((r) => renderBackgroundCard(r, favSet)).join('');
      els.relatedSection.style.display = 'block';
    });
  } catch (err) {
    setTopLoadingBar(false);
    showToast(err.message || 'Error loading background');
  }
}

function init() {
  injectShell('home');
  registerServiceWorker();

  if (els.topAd) els.topAd.innerHTML = renderAdSlot('detailTop');
  if (els.bottomAd) els.bottomAd.innerHTML = renderAdSlot('detailBottom');

  els.relatedGrid?.addEventListener('click', (e) => {
    const openLink = e.target.closest('[data-open-id]');
    if (!openLink) return;
    // Save clicked related item if available via card DOM? Already fast via Firestore.
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) loadPage();
  });

  loadPage();
}

init();
