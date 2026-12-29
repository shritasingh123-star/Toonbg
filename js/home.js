import { APP_CONFIG } from './config.js';
import { getThumbnailUrl } from './cloudinary.js';
import {
  fetchBackgroundsPage,
  getCachedFeed,
  isFeedDirty,
  saveSelectedItemPreview,
  submitBackgroundRequest,
} from './firebase-service.js';
import {
  escapeHtml,
  getCategoryIcon,
  getFavorites,
  injectShell,
  mountAdSlot,
  loadDynamicCategories,
  preloadImages,
  registerServiceWorker,
  renderBackgroundCard,
  setTopLoadingBar,
  showToast,
  toggleFavorite,
} from './utils.js';
import { initStudioShowcase } from './showcase.js';

const state = {
  items: [],
  nextCursor: null,
  loading: false,
  requestSeq: 0,
  category: 'All',
  orientation: 'All',
  search: '',
  onlyFavorites: false,
};

const els = {
  topAd: document.getElementById('home-top-ad'),
  socialAd: document.getElementById('social-banner-ad'),
  chips: document.getElementById('category-chips'),
  sidebarList: document.getElementById('desktop-category-list'),
  formatPills: document.querySelectorAll('.format-pill'),
  searchInput: document.getElementById('search-input'),
  searchForm: document.getElementById('search-form'),
  favFilterBtn: document.getElementById('fav-filter-btn'),
  resultsInfo: document.getElementById('results-info'),
  filterSection: document.getElementById('filter-bar'),
  grid: document.getElementById('gallery-grid'),
  loadMoreBtn: document.getElementById('load-more-btn'),
  openRequestBtn: document.getElementById('open-request-btn'),
  requestModal: document.getElementById('request-modal'),
  closeRequestBtn: document.getElementById('close-request-btn'),
  requestForm: document.getElementById('request-form'),
};

function restoreStateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q');
  const cat = params.get('cat');
  const fmt = params.get('fmt');
  const fav = params.get('fav');

  if (q !== null) {
    state.search = q;
    els.searchInput.value = q;
  }
  if (cat && APP_CONFIG.categories.includes(cat)) {
    state.category = cat;
  }
  if (fmt && ['All', '16:9', '9:16'].includes(fmt)) {
    state.orientation = fmt;
    els.formatPills.forEach((p) => p.classList.toggle('active', p.dataset.format === fmt));
  }
  if (fav === '1') {
    state.onlyFavorites = true;
    els.favFilterBtn.classList.add('active');
  }
}

function syncStateToUrl() {
  const params = new URLSearchParams();
  if (state.search.trim()) params.set('q', state.search.trim());
  if (state.category !== 'All') params.set('cat', state.category);
  if (state.orientation !== 'All') params.set('fmt', state.orientation);
  if (state.onlyFavorites) params.set('fav', '1');

  const query = params.toString();
  const nextUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
  window.history.replaceState(null, '', nextUrl);
}

function hasDefaultFilters() {
  return (
    state.category === 'All' &&
    state.orientation === 'All' &&
    !state.search.trim() &&
    !state.onlyFavorites
  );
}

function renderCategories() {
  const chipsMarkup = APP_CONFIG.categories
    .map(
      (cat) => `
      <button
        type="button"
        class="chip ${state.category === cat ? 'active' : ''}"
        data-category="${escapeHtml(cat)}"
      ><span>${getCategoryIcon(cat)}</span> ${escapeHtml(cat)}</button>
    `
    )
    .join('');

  if (els.chips) els.chips.innerHTML = chipsMarkup;

  if (els.sidebarList) {
    els.sidebarList.innerHTML = APP_CONFIG.categories
      .map(
        (cat) => `
        <button
          type="button"
          class="sidebar-item ${state.category === cat ? 'active' : ''}"
          data-category="${escapeHtml(cat)}"
        >
          <span class="sidebar-icon">${getCategoryIcon(cat)}</span>
          <span>${escapeHtml(cat)}</span>
        </button>
      `
      )
      .join('');
  }
}

function renderGrid() {
  const favSet = new Set(getFavorites());

  if (!state.items.length && !state.loading) {
    els.grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <h3>No backgrounds found</h3>
        <p style="margin: 6px 0 14px;">Try another keyword or clear active filters.</p>
        <button type="button" class="btn btn-secondary btn-sm" id="reset-filters-btn">Reset Filters</button>
      </div>
    `;
    document.getElementById('reset-filters-btn')?.addEventListener('click', resetFilters);
    return;
  }

  const chunks = [];
  const adSlotsToMount = [];
  state.items.forEach((item, index) => {
    chunks.push(renderBackgroundCard(item, favSet));
    if (APP_CONFIG.ads?.slots?.inFeed && (index + 1) % 6 === 0) {
      chunks.push('<div class="infeed-ad-card" data-ad-slot="inFeed"></div>');
      adSlotsToMount.push('inFeed');
    }
  });

  els.grid.innerHTML = chunks.join('');
  // Execute ad scripts after innerHTML so the provider actually loads
  els.grid.querySelectorAll('[data-ad-slot]').forEach((box) => {
    mountAdSlot(box, box.dataset.adSlot);
  });
  els.grid.classList.remove('reveal-ready');
  requestAnimationFrame(() => els.grid.classList.add('reveal-ready'));
}

function renderSkeletons(count = 6) {
  const cards = Array.from({ length: count })
    .map(
      () => `
      <div class="skeleton-card">
        <div class="skeleton-thumb shimmer"></div>
        <div class="skeleton-body">
          <div class="skeleton-row">
            <div class="skeleton-avatar shimmer"></div>
            <div class="skeleton-line shimmer" style="width:45%;"></div>
          </div>
          <div class="skeleton-line shimmer" style="width:92%;"></div>
          <div class="skeleton-line shimmer" style="width:68%;"></div>
          <div class="skeleton-stats-row">
            <div class="skeleton-stat shimmer"></div>
            <div class="skeleton-stat shimmer"></div>
            <div class="skeleton-stat shimmer"></div>
          </div>
          <div class="skeleton-pill shimmer"></div>
        </div>
      </div>
    `
    )
    .join('');

  return `
    <div class="skeleton-header-block" style="grid-column: 1 / -1;">
      <div class="skeleton-line shimmer" style="width: 140px; height: 10px;"></div>
      <div class="skeleton-line shimmer" style="width: min(100%, 460px); height: 30px;"></div>
      <div class="skeleton-line shimmer" style="width: min(100%, 340px); height: 14px;"></div>
      <div class="skeleton-search shimmer"></div>
      <div class="skeleton-video-banner shimmer"></div>
      <div class="skeleton-pills-row">
        <div class="skeleton-pill shimmer"></div>
        <div class="skeleton-pill shimmer" style="width:92px;"></div>
        <div class="skeleton-pill shimmer" style="width:68px;"></div>
        <div class="skeleton-pill shimmer" style="width:84px;"></div>
      </div>
    </div>
    ${cards}
  `;
}

async function loadPage(reset = false, { silent = false } = {}) {
  if (!reset && state.loading) return;

  const seq = ++state.requestSeq;
  state.loading = true;
  setTopLoadingBar(true);
  if (reset) syncStateToUrl();

  if (reset && !silent) {
    state.items = [];
    state.nextCursor = null;
    els.resultsInfo.textContent = 'Loading backgrounds...';
    els.loadMoreBtn.style.display = 'none';
  } else if (!reset) {
    els.loadMoreBtn.disabled = true;
    els.loadMoreBtn.textContent = 'Loading...';
  }

  try {
    const res = await fetchBackgroundsPage({
      pageSize: APP_CONFIG.pageSize,
      cursor: reset ? null : state.nextCursor,
      category: state.category,
      orientation: state.orientation,
      search: state.search,
      onlyFavorites: state.onlyFavorites,
      favoriteIds: getFavorites(),
    });

    if (seq !== state.requestSeq) return;

    await preloadImages(res.items.slice(0, 4).map((item) => getThumbnailUrl(item)), 1000);
    if (seq !== state.requestSeq) return;

    state.items = reset ? res.items : [...state.items, ...res.items];
    state.nextCursor = res.nextCursor;
    state.loading = false;
    setTopLoadingBar(false);

    renderGrid();
    els.resultsInfo.textContent = `${state.items.length} background${state.items.length === 1 ? '' : 's'}`;
    els.loadMoreBtn.style.display = state.nextCursor ? 'inline-flex' : 'none';
    els.loadMoreBtn.textContent = 'Load More';
  } catch (err) {
    if (seq !== state.requestSeq) return;
    state.loading = false;
    setTopLoadingBar(false);
    showToast(err.message || 'Failed to load backgrounds');
    if (reset && !state.items.length) {
      renderGrid();
    }
  } finally {
    if (seq === state.requestSeq) {
      els.loadMoreBtn.disabled = false;
    }
  }
}

function resetFilters() {
  state.category = 'All';
  state.orientation = 'All';
  state.search = '';
  state.onlyFavorites = false;
  els.searchInput.value = '';
  els.favFilterBtn.classList.remove('active');
  els.formatPills.forEach((p) => p.classList.toggle('active', p.dataset.format === 'All'));
  renderCategories();
  loadPage(true);
}

function handleCategoryClick(e) {
  const btn = e.target.closest('[data-category]');
  if (!btn) return;
  state.category = btn.dataset.category;
  renderCategories();
  loadPage(true);
}

function setupEvents() {
  els.chips?.addEventListener('click', handleCategoryClick);
  els.sidebarList?.addEventListener('click', handleCategoryClick);

  els.formatPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      state.orientation = pill.dataset.format;
      els.formatPills.forEach((p) => p.classList.toggle('active', p === pill));
      loadPage(true);
    });
  });

  els.searchForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.search = els.searchInput.value;
    loadPage(true);
  });

  let searchDebounce;
  els.searchInput?.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      state.search = els.searchInput.value;
      loadPage(true);
    }, 260);
  });

  els.favFilterBtn.addEventListener('click', () => {
    state.onlyFavorites = !state.onlyFavorites;
    els.favFilterBtn.classList.toggle('active', state.onlyFavorites);
    loadPage(true);
  });

  els.grid.addEventListener('click', (e) => {
    const favBtn = e.target.closest('[data-fav-id]');
    if (favBtn) {
      e.preventDefault();
      e.stopPropagation();
      const id = favBtn.dataset.favId;
      const added = toggleFavorite(id);
      const targetItem = state.items.find((i) => i.id === id);
      const count = targetItem ? targetItem.downloads : 0;
      favBtn.classList.toggle('active', added);
      favBtn.innerHTML = `${added ? '♥' : '♡'} <span>${escapeHtml(String(count))}</span>`;
      showToast(added ? 'Saved to Favorites' : 'Removed from Favorites');
      if (state.onlyFavorites && !added) {
        loadPage(true);
      }
      return;
    }

    const openLink = e.target.closest('[data-open-id]');
    if (openLink) {
      const id = openLink.dataset.openId;
      const found = state.items.find((i) => i.id === id);
      if (found) saveSelectedItemPreview(found);
    }
  });

  els.loadMoreBtn.addEventListener('click', () => loadPage(false));

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && state.nextCursor && !state.loading) {
          loadPage(false);
        }
      },
      { rootMargin: '250px' }
    );
    observer.observe(els.loadMoreBtn);
  }

  // Auto-refresh when returning from photo.html or admin.html (including bfcache Back navigation)
  // while keeping the user's current search input & filters intact.
  const handleReturnRefresh = () => {
    if (isFeedDirty()) {
      loadPage(true, { silent: state.items.length > 0 });
    }
  };

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      loadPage(true, { silent: state.items.length > 0 });
    } else {
      handleReturnRefresh();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) handleReturnRefresh();
  });

  els.openRequestBtn?.addEventListener('click', () => els.requestModal.classList.add('open'));
  els.closeRequestBtn?.addEventListener('click', () => els.requestModal.classList.remove('open'));
  els.requestModal?.addEventListener('click', (e) => {
    if (e.target === els.requestModal) els.requestModal.classList.remove('open');
  });

  els.requestForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(els.requestForm);
    try {
      await submitBackgroundRequest({
        name: fd.get('name'),
        sceneIdea: fd.get('sceneIdea'),
        ratio: fd.get('ratio'),
        email: fd.get('email'),
      });
      els.requestForm.reset();
      els.requestModal.classList.remove('open');
      showToast('Scene request submitted!');
    } catch (err) {
      showToast(err.message || 'Could not submit request');
    }
  });
}

let bootFinished = false;
const bootStartedAt = performance.now();
function finishBoot() {
  if (bootFinished) return;
  // Keep the reference loading screen visible for ~2s, then reveal everything in one frame
  const elapsed = performance.now() - bootStartedAt;
  if (elapsed < 950) {
    setTimeout(finishBoot, 950 - elapsed);
    return;
  }
  bootFinished = true;
  document.body.classList.remove('is-booting');
  document.getElementById('boot-skeleton')?.remove();
  const layout = document.querySelector('.app-layout');
  if (layout) {
    layout.classList.remove('reveal-ready');
    requestAnimationFrame(() => layout.classList.add('reveal-ready'));
  }
}

function init() {
  injectShell('home');
  // Header search form is injected by injectShell, so bind it after the shell exists
  els.searchForm = document.getElementById('search-form');
  els.searchInput = document.getElementById('search-input');
  registerServiceWorker();
  initStudioShowcase();
  mountAdSlot(els.topAd, 'homeTop');
  mountAdSlot(els.socialAd, 'socialBanner');
  restoreStateFromUrl();
  renderCategories();
  loadDynamicCategories().then(() => renderCategories());
  setupEvents();

  const cached = hasDefaultFilters() && !isFeedDirty() ? getCachedFeed() : null;
  let initialLoad;
  if (cached && cached.length) {
    state.items = cached;
    renderGrid();
    els.resultsInfo.textContent = `${cached.length} background${cached.length === 1 ? '' : 's'}`;
    initialLoad = loadPage(true, { silent: true });
  } else {
    initialLoad = loadPage(true);
  }
  // Reveal everything together once ready, with a safety timeout
  initialLoad.finally(finishBoot);
  setTimeout(finishBoot, 1600);
}

init();
