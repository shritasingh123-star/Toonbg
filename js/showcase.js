import { buildCloudinaryUrl, extractRawImageUrl } from './cloudinary.js';
import { fetchBackgroundsPage } from './firebase-service.js';
import { escapeHtml } from './utils.js';

let started = false;

function showcaseUrl(item) {
  const raw = extractRawImageUrl(item);
  if (!raw) return '';
  return buildCloudinaryUrl(raw, 'w_1200,f_auto,q_auto,c_limit');
}

export function initStudioShowcase() {
  if (started) return;
  started = true;

  const root = document.getElementById('studio-showcase');
  const layerA = document.getElementById('showcase-layer-a');
  const layerB = document.getElementById('showcase-layer-b');
  const titleEl = document.getElementById('showcase-title');
  const metaEl = document.getElementById('showcase-meta');
  const viewBtn = document.getElementById('showcase-view-btn');
  if (!root || !layerA || !layerB || !viewBtn) return;

  let items = [];
  let index = 0;
  let activeLayer = layerA;
  let timer = null;
  const INTERVAL_MS = 10000;

  function updateInfo(item) {
    if (titleEl) titleEl.textContent = item.title || 'Untitled Background';
    if (metaEl) {
      metaEl.textContent = [item.category, item.orientation, '2K HD'].filter(Boolean).join(' • ');
    }
    viewBtn.dataset.id = item.id || '';
  }

  function preloadNext() {
    if (items.length < 2) return;
    const next = items[(index + 1) % items.length];
    const img = new Image();
    img.decoding = 'async';
    img.src = showcaseUrl(next);
  }

  function showNext() {
    if (items.length < 2) return;
    const nextIndex = (index + 1) % items.length;
    const nextItem = items[nextIndex];
    const nextLayer = activeLayer === layerA ? layerB : layerA;
    const url = showcaseUrl(nextItem);
    if (!url) return;

    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      nextLayer.src = url;
      nextLayer.alt = nextItem.title || '2D Cartoon Background';
      // Crossfade: only opacity animates (GPU friendly, smooth on mobile)
      nextLayer.classList.add('visible');
      activeLayer.classList.remove('visible');
      activeLayer = nextLayer;
      index = nextIndex;
      updateInfo(nextItem);
      preloadNext();
    };
    img.src = url;
  }

  function schedule() {
    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      if (!document.hidden) showNext();
    }, INTERVAL_MS);
  }

  async function loadItems() {
    try {
      const res = await fetchBackgroundsPage({ pageSize: 40 });
      const fresh = (res.items || []).filter((i) => i.imageUrl);
      if (fresh.length) items = fresh;
    } catch {
      // Keep current list on temporary network failure
    }
    if (!items.length) return;

    index = 0;
    const first = items[0];
    const url = showcaseUrl(first);
    layerA.src = url;
    layerA.alt = first.title || '2D Cartoon Background';
    layerB.classList.remove('visible');
    layerA.classList.add('visible');
    activeLayer = layerA;
    updateInfo(first);
    preloadNext();
    schedule();
  }

  viewBtn.addEventListener('click', () => {
    const id = viewBtn.dataset.id;
    if (id) window.location.href = `photo.html?id=${encodeURIComponent(id)}`;
  });

  // Refresh the library list when returning from Admin upload or photo page
  window.addEventListener('pageshow', () => loadItems());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && items.length) preloadNext();
  });

  loadItems();
}
