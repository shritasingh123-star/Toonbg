import { APP_CONFIG } from './config.js';

let initialized = false;

export function initVideoRotator() {
  if (initialized) return;
  initialized = true;

  const section = document.getElementById('hero-video-banner');
  const video = document.getElementById('showreel-video');
  const poster = section?.querySelector('.showreel-poster');
  const titleEl = document.getElementById('showreel-title');
  const dotsBox = document.getElementById('showreel-dots');
  const prevBtn = document.getElementById('showreel-prev-btn');
  const nextBtn = document.getElementById('showreel-next-btn');

  const videos = (APP_CONFIG.videos || []).filter((v) => v && v.src);
  if (!section || !video || videos.length === 0) {
    if (poster) poster.style.display = 'flex';
    if (video) video.style.display = 'none';
    if (dotsBox) dotsBox.style.display = 'none';
    if (prevBtn) prevBtn.style.display = 'none';
    if (nextBtn) nextBtn.style.display = 'none';
    return;
  }

  let index = 0;
  let retryTimer = null;

  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.loop = false;

  function renderDots() {
    if (!dotsBox) return;
    dotsBox.innerHTML = videos
      .map(
        (_, i) =>
          `<button type="button" class="showreel-dot ${i === index ? 'active' : ''}" data-slide="${i}" aria-label="Showreel ${i + 1}" style="transform:scale(${i === index ? 1.15 : 1});"></button>`
      )
      .join('');
  }

  function goTo(nextIndex) {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    index = ((nextIndex % videos.length) + videos.length) % videos.length;
    const item = videos[index];
    renderDots();
    if (titleEl) titleEl.textContent = item.title || `ToonBG Showreel ${index + 1}`;

    video.style.display = 'block';
    if (poster) poster.style.display = 'none';
    if (video.src !== item.src) {
      video.src = item.src;
      video.load();
    }
    const playPromise = video.play();
    if (playPromise && playPromise.catch) {
      playPromise.catch(() => {
        // Autoplay blocked: brief retry, otherwise keep branded poster visible
        retryTimer = setTimeout(() => video.play().catch(() => {
          video.style.display = 'none';
          if (poster) poster.style.display = 'flex';
        }), 250);
      });
    }
  }

  // Continuous rotation: video 1 -> video 2 -> video 1 ... with no long gap
  video.addEventListener('ended', () => goTo(index + 1));
  video.addEventListener('error', () => goTo(index + 1));

  nextBtn?.addEventListener('click', () => goTo(index + 1));
  prevBtn?.addEventListener('click', () => goTo(index - 1));
  dotsBox?.addEventListener('click', (e) => {
    const dot = e.target.closest('[data-slide]');
    if (dot) goTo(Number(dot.dataset.slide));
  });

  goTo(0);
}
