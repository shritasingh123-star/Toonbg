import { downloadOriginalImage, getThumbnailUrl } from './cloudinary.js';
import { incrementBackgroundStat } from './firebase-service.js';
import { escapeHtml, formatNumber, showToast } from './utils.js';

let chatState = {
  open: false,
  loading: false,
  creditsLoaded: false,
  creditBalance: null,
  dailyCredits: 20,
  searchCost: 1,
  similarCost: 1,
  aiEnabled: true,
  guestSearchEnabled: true,
};

function renderCreditsBadge() {
  const badge = document.getElementById('ai-credits-badge');
  if (!badge) return;
  if (chatState.creditBalance === null) {
    badge.textContent = 'Credits: --';
  } else {
    badge.textContent = `⚡ ${chatState.creditBalance}/${chatState.dailyCredits} Credits`;
  }
}

async function fetchCreditsStatus() {
  try {
    const res = await fetch('/api/ai/credits', { credentials: 'same-origin' });
    if (!res.ok) return;
    const data = await res.json();
    chatState.creditsLoaded = true;
    chatState.creditBalance = data.creditBalance;
    chatState.dailyCredits = data.dailyCredits ?? 20;
    chatState.searchCost = data.searchCost ?? 1;
    chatState.similarCost = data.similarCost ?? 1;
    chatState.aiEnabled = data.aiEnabled !== false;
    chatState.guestSearchEnabled = data.guestSearchEnabled !== false;
    renderCreditsBadge();
  } catch {
    // Worker not deployed yet or offline; fail gracefully when user sends a message
  }
}

function appendMessage(role, htmlContent) {
  const list = document.getElementById('ai-chat-messages');
  if (!list) return null;
  const wrap = document.createElement('div');
  wrap.className = `ai-msg ai-msg-${role}`;
  wrap.innerHTML = htmlContent;
  list.appendChild(wrap);
  list.scrollTop = list.scrollHeight;
  return wrap;
}

function renderResultCard(item) {
  const thumb = getThumbnailUrl({ imageUrl: item.imageUrl });
  const ratingText =
    item.totalRatings > 0 ? `★ ${Number(item.averageRating).toFixed(1)} (${item.totalRatings})` : '★ New';
  const badgeMarkup = item.isBestMatch
    ? '<span class="ai-badge-best">★ Best Match</span>'
    : item.isAlternative
    ? '<span class="ai-badge-alt">Similar Alternative</span>'
    : '';

  return `
    <div class="ai-result-card" data-ai-card="${escapeHtml(item.id)}">
      <div class="ai-result-thumb-wrap">
        <img
          src="${escapeHtml(thumb)}"
          data-fb="${escapeHtml(item.imageUrl)}"
          onerror="if(this.dataset.fb&&this.src!==this.dataset.fb){this.src=this.dataset.fb;}"
          alt="${escapeHtml(item.name)}"
          draggable="false"
        />
        ${badgeMarkup}
        <span class="ai-badge-quality">${escapeHtml(item.quality || 'Not Available')}</span>
      </div>
      <div class="ai-result-body">
        <div class="ai-result-title">${escapeHtml(item.name)}</div>
        <p class="ai-result-desc">${escapeHtml(item.description === 'Not Available' ? '2D Cartoon Background' : item.description)}</p>
        <div class="ai-result-specs">
          <span>${escapeHtml(item.resolution)}</span>
          <span>• ${escapeHtml(item.fileSizeLabel)}</span>
          <span>• ${escapeHtml(item.aspectRatio)}</span>
          <span>• ${escapeHtml(item.format)}</span>
        </div>
        <div class="ai-result-specs">
          <span>↓ ${formatNumber(item.downloads)}</span>
          <span>• ${escapeHtml(ratingText)}</span>
          <span>• ${escapeHtml(item.category)}</span>
        </div>
        <details class="ai-details-full">
          <summary>Full Details</summary>
          <div class="ai-details-grid">
            <div class="ai-detail-item full"><strong>Image Name</strong>${escapeHtml(item.name || 'Not Available')}</div>
            <div class="ai-detail-item full"><strong>Description</strong>${escapeHtml(item.description || 'Not Available')}</div>
            <div class="ai-detail-item"><strong>Original Resolution</strong>${escapeHtml(item.resolution || 'Not Available')}</div>
            <div class="ai-detail-item"><strong>Width × Height</strong>${escapeHtml(String(item.width || 'Not Available'))} × ${escapeHtml(String(item.height || 'Not Available'))}</div>
            <div class="ai-detail-item"><strong>File Size</strong>${escapeHtml(item.fileSizeLabel || 'Not Available')}</div>
            <div class="ai-detail-item"><strong>Aspect Ratio</strong>${escapeHtml(item.aspectRatio || 'Not Available')}</div>
            <div class="ai-detail-item"><strong>File Format</strong>${escapeHtml(item.format || 'Not Available')}</div>
            <div class="ai-detail-item"><strong>Total Downloads</strong>${formatNumber(item.downloads || 0)}</div>
            <div class="ai-detail-item"><strong>Average Rating</strong>${Number(item.totalRatings) > 0 ? Number(item.averageRating).toFixed(1) + '/5' : 'Not Available'}</div>
            <div class="ai-detail-item"><strong>Total Ratings</strong>${formatNumber(item.totalRatings || 0)}</div>
            <div class="ai-detail-item"><strong>Quality</strong>${escapeHtml(item.quality || 'Not Available')}</div>
            <div class="ai-detail-item"><strong>Upload Date</strong>${escapeHtml(item.uploadDate || 'Not Available')}</div>
            <div class="ai-detail-item"><strong>Category</strong>${escapeHtml(item.category || 'Not Available')}</div>
            <div class="ai-detail-item full"><strong>Tags</strong>${escapeHtml((item.tags && item.tags.length) ? item.tags.join(', ') : 'Not Available')}</div>
          </div>
        </details>
        <div class="ai-result-actions">
          <a href="photo.html?id=${encodeURIComponent(item.id)}" class="btn btn-secondary btn-sm">View Details</a>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            data-ai-dl="${escapeHtml(item.id)}"
            data-ai-url="${escapeHtml(item.imageUrl)}"
            data-ai-name="${escapeHtml(item.name)}"
          >Download</button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-ai-similar="${escapeHtml(item.id)}"
          >Similar (${chatState.similarCost} Cr)</button>
        </div>
      </div>
    </div>
  `;
}

async function handleAiSearch(queryText) {
  const clean = queryText.trim();
  if (!clean || chatState.loading) return;

  appendMessage('user', `<div class="ai-bubble">${escapeHtml(clean)}</div>`);

  chatState.loading = true;
  const sendBtn = document.getElementById('ai-send-btn');
  if (sendBtn) sendBtn.disabled = true;

  const loadingMsg = appendMessage(
    'bot',
    `<div class="ai-bubble ai-loading-bubble">
      <div class="skeleton-line shimmer" style="width:72%; margin-bottom:8px;"></div>
      <div class="skeleton-line shimmer" style="width:48%;"></div>
    </div>`
  );

  try {
    const res = await fetch('/api/ai/search', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: clean }),
    });
    const data = await res.json().catch(() => ({}));

    if (typeof data.creditBalance === 'number') {
      chatState.creditBalance = data.creditBalance;
      chatState.dailyCredits = data.dailyCredits ?? chatState.dailyCredits;
      renderCreditsBadge();
    }

    if (!res.ok) {
      loadingMsg.innerHTML = `<div class="ai-bubble ai-error-bubble">${escapeHtml(
        data.error || 'AI is temporarily unavailable. Please try again later.'
      )}</div>`;
      return;
    }

    if (data.isGreeting || data.isChat) {
      loadingMsg.innerHTML = `<div class="ai-bubble">${escapeHtml(
        data.conversationalReply || "Hi! Describe the 2D cartoon background you need and I'll find the best matches from our library."
      )}</div>`;
      return;
    }

    const items = data.results || [];
    if (!items.length) {
      loadingMsg.innerHTML = `<div class="ai-bubble">${escapeHtml(
        data.summary || 'No matching background was found in our library. Please try different keywords.'
      )}</div>`;
      return;
    }

    loadingMsg.innerHTML = `
      <div class="ai-bubble">
        <div style="margin-bottom:8px;">${escapeHtml(data.summary || 'Here are the best matches from ToonBG Studio:')}</div>
        <div class="ai-results-list">${items.map(renderResultCard).join('')}</div>
      </div>
    `;
  } catch {
    loadingMsg.innerHTML = `<div class="ai-bubble ai-error-bubble">AI service is temporarily unavailable. Please try again shortly.</div>`;
  } finally {
    chatState.loading = false;
    if (sendBtn) sendBtn.disabled = false;
    const list = document.getElementById('ai-chat-messages');
    if (list) list.scrollTop = list.scrollHeight;
  }
}

async function handleSimilarSearch(imageId) {
  if (!imageId || chatState.loading) return;
  chatState.loading = true;
  const loadingMsg = appendMessage(
    'bot',
    `<div class="ai-bubble ai-loading-bubble">
      <div class="skeleton-line shimmer" style="width:65%; margin-bottom:8px;"></div>
      <div class="skeleton-line shimmer" style="width:45%;"></div>
    </div>`
  );

  try {
    const res = await fetch('/api/ai/similar', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageId }),
    });
    const data = await res.json().catch(() => ({}));

    if (typeof data.creditBalance === 'number') {
      chatState.creditBalance = data.creditBalance;
      renderCreditsBadge();
    }

    if (!res.ok) {
      loadingMsg.innerHTML = `<div class="ai-bubble ai-error-bubble">${escapeHtml(
        data.error || 'Could not find similar images right now.'
      )}</div>`;
      return;
    }

    const items = data.results || [];
    if (!items.length) {
      loadingMsg.innerHTML = `<div class="ai-bubble">No similar backgrounds found in the library yet.</div>`;
      return;
    }

    loadingMsg.innerHTML = `
      <div class="ai-bubble">
        <div style="margin-bottom:8px;">Similar backgrounds from our library:</div>
        <div class="ai-results-list">${items.map(renderResultCard).join('')}</div>
      </div>
    `;
  } catch {
    loadingMsg.innerHTML = `<div class="ai-bubble ai-error-bubble">AI service is temporarily unavailable.</div>`;
  } finally {
    chatState.loading = false;
    const list = document.getElementById('ai-chat-messages');
    if (list) list.scrollTop = list.scrollHeight;
  }
}

export function initAiChatAssistant() {
  if (document.getElementById('toonbg-ai-fab')) return;

  const root = document.createElement('div');
  root.id = 'toonbg-ai-root';
  root.innerHTML = `
    <button type="button" id="toonbg-ai-fab" class="ai-fab" aria-label="Open ToonBG AI Assistant">
      <span class="ai-fab-icon">✨</span>
      <span class="ai-fab-label">ToonBG AI</span>
    </button>

    <section id="ai-chat-window" class="ai-chat-window" aria-label="ToonBG AI Assistant" aria-hidden="true">
      <header class="ai-chat-header">
        <div>
          <div class="ai-chat-title">✨ ToonBG AI</div>
          <span id="ai-credits-badge" class="ai-credits-pill">Credits: --</span>
        </div>
        <button type="button" id="ai-close-btn" class="btn btn-secondary btn-sm" aria-label="Close AI Chat">✕</button>
      </header>

      <div id="ai-chat-messages" class="ai-chat-messages">
        <div class="ai-msg ai-msg-bot">
          <div class="ai-bubble">
            Hi! I'm <strong>ToonBG AI</strong>. Tell me the 2D cartoon background you're looking for — in English or Hindi — and I'll find the best matching scenes from our library with full details.
            <div class="ai-quick-prompts">
              <button type="button" class="ai-quick-chip" data-quick="2D cartoon Indian village mud house 16:9">🏡 Village Mud House</button>
              <button type="button" class="ai-quick-chip" data-quick="Scary dark haunted forest night moon">🌙 Horror Jungle Night</button>
            </div>
          </div>
        </div>
      </div>

      <form id="ai-chat-form" class="ai-chat-input-bar">
        <input
          id="ai-chat-input"
          type="text"
          class="input"
          placeholder="Describe your scene (e.g. village house 16:9)..."
          maxlength="400"
          autocomplete="off"
        />
        <button type="submit" id="ai-send-btn" class="btn btn-primary btn-sm">Send</button>
      </form>
    </section>
  `;

  document.body.appendChild(root);

  const fab = document.getElementById('toonbg-ai-fab');
  const win = document.getElementById('ai-chat-window');
  const closeBtn = document.getElementById('ai-close-btn');
  const form = document.getElementById('ai-chat-form');
  const input = document.getElementById('ai-chat-input');
  const messagesEl = document.getElementById('ai-chat-messages');

  const toggleChat = (open) => {
    chatState.open = open;
    win.classList.toggle('open', open);
    win.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open) {
      if (!chatState.creditsLoaded) fetchCreditsStatus();
      setTimeout(() => input.focus(), 120);
    }
  };

  fab.addEventListener('click', () => toggleChat(!chatState.open));
  closeBtn.addEventListener('click', () => toggleChat(false));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = input.value;
    if (!val.trim()) return;
    input.value = '';
    handleAiSearch(val);
  });

  messagesEl.addEventListener('click', async (e) => {
    const quick = e.target.closest('[data-quick]');
    if (quick) {
      handleAiSearch(quick.dataset.quick);
      return;
    }

    const dlBtn = e.target.closest('[data-ai-dl]');
    if (dlBtn) {
      const id = dlBtn.dataset.aiDl;
      const url = dlBtn.dataset.aiUrl;
      const name = dlBtn.dataset.aiName;
      dlBtn.disabled = true;
      incrementBackgroundStat(id, 'downloads');
      const ok = await downloadOriginalImage(url, name);
      showToast(ok ? 'Image saved to Downloads!' : 'Download started!');
      dlBtn.disabled = false;
      return;
    }

    const simBtn = e.target.closest('[data-ai-similar]');
    if (simBtn) {
      handleSimilarSearch(simBtn.dataset.aiSimilar);
    }
  });
}
