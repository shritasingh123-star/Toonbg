import { APP_CONFIG, isCloudinaryConfigured, isFirebaseConfigured } from './config.js';
import { extractRawImageUrl, getThumbnailUrl } from './cloudinary.js';

const FAV_KEY = 'toonbg_favorites_v1';

const CATEGORY_ICONS = {
  All: '✨',
  Village: '🏡',
  'Jungle & Forest': '🌿',
  'Royal Palace': '🏰',
  'City & Street': '🏙️',
  School: '🏫',
  'Indoor & Room': '🛋️',
  'Night & Horror': '🌙',
  'Hospital & Police': '🏥',
  'Fantasy & Magic': '🪄',
};

export function getCategoryIcon(cat) {
  return CATEGORY_ICONS[cat] || '🎨';
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatNumber(num) {
  const n = Number(num || 0);
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
}

export function formatRating(item) {
  const count = Number(item?.ratingCount || 0);
  const sum = Number(item?.ratingSum || 0);
  if (!count) return { avg: 'New', count: 0 };
  return { avg: (sum / count).toFixed(1), count };
}

export function showToast(message) {
  let toast = document.getElementById('global-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'global-toast';
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 2600);
}

export function getFavorites() {
  try {
    return JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
  } catch {
    return [];
  }
}

export function toggleFavorite(id) {
  const favs = getFavorites();
  const exists = favs.includes(id);
  const next = exists ? favs.filter((f) => f !== id) : [...favs, id];
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return !exists;
}

export function renderAdSlot(slotKey) {
  const snippet = APP_CONFIG.ads?.slots?.[slotKey];
  if (!snippet) return '';
  return `<div class="ad-slot">${snippet}</div>`;
}

/** Injects <script> tags from an ad snippet, since innerHTML does not execute scripts. */
export function mountAdSlot(container, slotKey) {
  if (!container) return;
  const snippet = APP_CONFIG.ads?.slots?.[slotKey];
  if (!snippet) return;
  container.innerHTML = '';
  const holder = document.createElement('div');
  holder.className = 'ad-slot';
  holder.innerHTML = snippet;
  container.appendChild(holder);
  holder.querySelectorAll('script').forEach((old) => {
    const script = document.createElement('script');
    for (const attr of old.attributes) script.setAttribute(attr.name, attr.value);
    if (old.textContent) script.textContent = old.textContent;
    old.replaceWith(script);
  });
}

/**
 * Preloads a list of image URLs so cards or detail views appear all at once
 * instead of popping in piece-by-piece.
 */
export function preloadImages(urls, timeoutMs = 4500) {
  const unique = [...new Set(urls.filter(Boolean))];
  if (!unique.length) return Promise.resolve();

  const tasks = unique.map(
    (src) =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = resolve;
        img.onerror = resolve;
        img.src = src;
      })
  );

  const timeout = new Promise((resolve) => setTimeout(resolve, timeoutMs));
  return Promise.race([Promise.all(tasks), timeout]);
}

export function setTopLoadingBar(active) {
  const bar = document.getElementById('top-progress-bar');
  if (!bar) return;
  bar.classList.toggle('active', Boolean(active));
}

export function renderBackgroundCard(item, favoritesSet) {
  const thumb = getThumbnailUrl(item);
  const rawUrl = extractRawImageUrl(item);
  const isFav = favoritesSet.has(item.id);
  const isPortrait = item.orientation === '9:16';
  const rating = formatRating(item);

  return `
    <article class="bg-card" data-item-id="${escapeHtml(item.id)}">
      <div class="card-thumb-wrap ${isPortrait ? 'portrait' : ''}">
        <a href="photo.html?id=${encodeURIComponent(item.id)}" data-open-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.title)}">
          <img
            class="card-thumb"
            src="${escapeHtml(thumb)}"
            data-fb="${escapeHtml(rawUrl)}"
            onerror="if(this.dataset.fb&&this.src!==this.dataset.fb){this.src=this.dataset.fb;}"
            alt="${escapeHtml(item.title)}"
            draggable="false"
            decoding="async"
            loading="lazy"
          />
        </a>
        <div class="card-top-overlay">
          <button
            type="button"
            class="card-fav-pill ${isFav ? 'active' : ''}"
            data-fav-id="${escapeHtml(item.id)}"
            title="Save background"
            aria-label="Save background"
          >${isFav ? '♥' : '♡'} <span>${formatNumber(item.downloads)}</span></button>
          <span class="badge-hd">2K HD • ${escapeHtml(item.orientation || '16:9')}</span>
        </div>
      </div>
      <a href="photo.html?id=${encodeURIComponent(item.id)}" data-open-id="${escapeHtml(item.id)}" class="card-body">
        <h3 class="card-title">${escapeHtml(item.title)}</h3>
        <div class="card-meta">
          <span class="card-cat">${escapeHtml(item.category)}</span>
          <span class="card-stats">★ ${escapeHtml(rating.avg)} • 👁 ${formatNumber(item.views)}</span>
        </div>
      </a>
    </article>
  `;
}

export function applyCopyProtection() {
  if (window.__toonbgCopyGuard) return;
  window.__toonbgCopyGuard = true;

  const isEditable = (el) => {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
  };

  document.addEventListener('contextmenu', (e) => {
    if (!isEditable(e.target)) {
      e.preventDefault();
    }
  });

  document.addEventListener('selectstart', (e) => {
    if (!isEditable(e.target)) {
      e.preventDefault();
    }
  });

  document.addEventListener('copy', (e) => {
    if (!isEditable(e.target)) {
      e.preventDefault();
    }
  });

  document.addEventListener('dragstart', (e) => {
    if (e.target?.tagName === 'IMG') {
      e.preventDefault();
    }
  });
}

export async function loadDynamicCategories() {
  try {
    const res = await fetch('/api/settings/public');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.categories) && data.categories.length) {
        APP_CONFIG.categories = data.categories;
      }
    }
  } catch {
    // Fallback to APP_CONFIG.categories
  }
  return APP_CONFIG.categories;
}

export function injectShell(activePage = 'home') {
  applyCopyProtection();
  if (activePage !== 'admin') {
    import('./ai-chat.js').then((mod) => mod.initAiChatAssistant()).catch(() => {});
  }

  const headerEl = document.getElementById('site-header');
  const footerEl = document.getElementById('site-footer');
  const bannerEl = document.getElementById('mode-banner');

  if (bannerEl) {
    const fbLive = isFirebaseConfigured();
    const clLive = isCloudinaryConfigured();
    if (!fbLive || !clLive) {
      bannerEl.innerHTML = `
        <div class="mode-banner">
          Demo Preview Mode: Add Firebase &amp; Cloudinary keys in <code>js/config.js</code> to go live.
        </div>
      `;
    } else {
      bannerEl.innerHTML = '';
    }
  }

  if (headerEl) {
    headerEl.className = 'site-header';
    headerEl.innerHTML = `
      <div class="container header-inner">
        <a href="index.html" class="brand">
          <span class="brand-logo brand-logo-img"><img src="./assets/logo.jpg" alt="ToonBG Studio" onerror="this.parentElement.textContent='🎨';" /></span>
          <span class="brand-text">
            <strong>${escapeHtml(APP_CONFIG.siteName)}</strong>
            <span class="brand-sub">2D Cartoon • 2K HD</span>
          </span>
        </a>
        ${
          activePage === 'home'
            ? `<form id="search-form" class="search-box header-search-box">
                <input id="search-input" type="search" placeholder="Search scenes... (e.g. village, poor house, jungle, night)" aria-label="Search backgrounds" />
                <button type="submit" class="btn btn-primary btn-sm">Search</button>
              </form>`
            : ''
        }
        <nav class="nav-links" aria-label="Main Navigation">
          <a href="index.html" class="nav-link ${activePage === 'home' ? 'active' : ''}">Home</a>
          <a href="about.html" class="nav-link ${activePage === 'about' ? 'active' : ''}">About</a>
          <a href="privacy.html" class="nav-link ${activePage === 'privacy' ? 'active' : ''}">Privacy</a>
          <a href="about.html" class="header-round-icon" title="Profile" aria-label="Profile">👤</a>
          <a href="contact.html" class="header-round-icon" title="Notifications & Requests" aria-label="Notifications">🔔</a>
        </nav>
      </div>
      <div class="top-progress-bar" id="top-progress-bar"></div>
    `;
  }

  if (footerEl) {
    footerEl.className = 'site-footer';
    footerEl.innerHTML = `
      <div class="container footer-grid">
        <div>
          <strong id="secret-admin-trigger" style="cursor:default;">${escapeHtml(APP_CONFIG.siteName)}</strong>
          <p class="footer-sub">Free 2K HD 2D Cartoon Backgrounds for Creators</p>
        </div>
        <div class="footer-links">
          <a href="about.html">About</a>
          <a href="privacy.html">Privacy</a>
          <a href="terms.html">License</a>
          <a href="contact.html">Contact</a>
        </div>
      </div>
    `;

    const trigger = document.getElementById('secret-admin-trigger');
    let taps = 0;
    let tapTimer = null;
    trigger?.addEventListener('click', () => {
      taps += 1;
      clearTimeout(tapTimer);
      if (taps >= 3) {
        window.location.href = 'admin.html';
        return;
      }
      tapTimer = setTimeout(() => {
        taps = 0;
      }, 1200);
    });

  }
}

export function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}
