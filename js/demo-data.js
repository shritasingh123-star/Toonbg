function svgToDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

function makeSceneSvg({ skyTop, skyBottom, hill1, hill2, sunColor, accent, label, portrait = false }) {
  const w = portrait ? 720 : 1280;
  const h = portrait ? 1280 : 720;
  const horizon = Math.round(h * 0.62);
  return svgToDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${skyTop}"/>
          <stop offset="100%" stop-color="${skyBottom}"/>
        </linearGradient>
      </defs>
      <rect width="${w}" height="${h}" fill="url(#sky)"/>
      <circle cx="${Math.round(w * 0.78)}" cy="${Math.round(h * 0.22)}" r="${Math.round(w * 0.08)}" fill="${sunColor}" opacity="0.95"/>
      <ellipse cx="${Math.round(w * 0.24)}" cy="${Math.round(h * 0.2)}" rx="${Math.round(w * 0.11)}" ry="${Math.round(h * 0.04)}" fill="#ffffff" opacity="0.35"/>
      <ellipse cx="${Math.round(w * 0.52)}" cy="${Math.round(h * 0.14)}" rx="${Math.round(w * 0.09)}" ry="${Math.round(h * 0.032)}" fill="#ffffff" opacity="0.28"/>
      <path d="M0 ${horizon} Q ${w * 0.25} ${horizon - 90} ${w * 0.55} ${horizon - 15} T ${w} ${horizon - 40} L ${w} ${h} L 0 ${h} Z" fill="${hill1}"/>
      <path d="M0 ${horizon + 50} Q ${w * 0.35} ${horizon - 10} ${w * 0.68} ${horizon + 45} T ${w} ${horizon + 20} L ${w} ${h} L 0 ${h} Z" fill="${hill2}"/>
      <rect x="${Math.round(w * 0.12)}" y="${horizon - 40}" width="${Math.round(w * 0.18)}" height="${Math.round(h * 0.17)}" rx="10" fill="${accent}" stroke="#1a1a2e" stroke-width="6"/>
      <polygon points="${Math.round(w * 0.1)},${horizon - 36} ${Math.round(w * 0.21)},${horizon - 120} ${Math.round(w * 0.32)},${horizon - 36}" fill="#e76f51" stroke="#1a1a2e" stroke-width="6"/>
      <rect x="${Math.round(w * 0.18)}" y="${horizon + 15}" width="${Math.round(w * 0.055)}" height="${Math.round(h * 0.09)}" rx="4" fill="#582f0e"/>
      <rect x="24" y="${h - 68}" width="${Math.min(w - 48, 430)}" height="44" rx="22" fill="rgba(15,18,32,0.72)"/>
      <text x="46" y="${h - 40}" fill="#ffffff" font-family="sans-serif" font-size="22" font-weight="700">${label}</text>
    </svg>
  `);
}

export const DEMO_BACKGROUNDS = [
  {
    id: 'demo-village-morning',
    title: 'Sunrise Village Hut - 2D Cartoon Scene',
    description: 'Clean 2D animated village hut with warm sunrise sky, rolling green hills, and dirt path.',
    category: 'Village',
    orientation: '16:9',
    resolution: '2560 × 1440 (2K HD)',
    fileSizeBytes: 2450000,
    tags: ['village', 'hut', 'morning', 'rural', 'story', '2d background'],
    imageUrl: makeSceneSvg({
      skyTop: '#38bdf8',
      skyBottom: '#fde68a',
      hill1: '#65a30d',
      hill2: '#3f6212',
      sunColor: '#fde047',
      accent: '#f4a261',
      label: 'Demo 2K • Village Morning (16:9)',
    }),
    downloads: 1240,
    views: 4820,
    ratingSum: 235,
    ratingCount: 49,
    createdAt: Date.now() - 86400000 * 1,
  },
  {
    id: 'demo-jungle-adventure',
    title: 'Deep Green Jungle - Cartoon Story Backdrop',
    description: 'Lush 2D cartoon forest scene ideal for wildlife tales and animated story channels.',
    category: 'Jungle & Forest',
    orientation: '16:9',
    resolution: '2560 × 1440 (2K HD)',
    fileSizeBytes: 2890000,
    tags: ['jungle', 'forest', 'animals', 'trees', 'nature'],
    imageUrl: makeSceneSvg({
      skyTop: '#0ea5e9',
      skyBottom: '#bbf7d0',
      hill1: '#15803d',
      hill2: '#14532d',
      sunColor: '#fef08a',
      accent: '#84cc16',
      label: 'Demo 2K • Jungle Scene (16:9)',
    }),
    downloads: 980,
    views: 3410,
    ratingSum: 182,
    ratingCount: 38,
    createdAt: Date.now() - 86400000 * 2,
  },
  {
    id: 'demo-royal-palace',
    title: 'Royal Palace Courtyard - Evening Glow',
    description: 'Grand 2D animated royal palace backdrop for historical and folk cartoon episodes.',
    category: 'Royal Palace',
    orientation: '16:9',
    resolution: '2560 × 1440 (2K HD)',
    fileSizeBytes: 3120000,
    tags: ['palace', 'royal', 'king', 'courtyard', 'kingdom'],
    imageUrl: makeSceneSvg({
      skyTop: '#7c3aed',
      skyBottom: '#fdba74',
      hill1: '#d97706',
      hill2: '#92400e',
      sunColor: '#fde047',
      accent: '#fbbf24',
      label: 'Demo 2K • Royal Palace (16:9)',
    }),
    downloads: 865,
    views: 2940,
    ratingSum: 145,
    ratingCount: 30,
    createdAt: Date.now() - 86400000 * 3,
  },
  {
    id: 'demo-haunted-night',
    title: 'Moonlit Haunted Forest - Horror Story BG',
    description: 'Atmospheric moonlit 2D cartoon night background crafted for suspense and horror stories.',
    category: 'Night & Horror',
    orientation: '16:9',
    resolution: '2560 × 1440 (2K HD)',
    fileSizeBytes: 2150000,
    tags: ['night', 'horror', 'moon', 'scary', 'haunted'],
    imageUrl: makeSceneSvg({
      skyTop: '#090d1e',
      skyBottom: '#312e81',
      hill1: '#1e1b4b',
      hill2: '#0f172a',
      sunColor: '#e2e8f0',
      accent: '#475569',
      label: 'Demo 2K • Horror Night (16:9)',
    }),
    downloads: 1510,
    views: 5620,
    ratingSum: 294,
    ratingCount: 60,
    createdAt: Date.now() - 86400000 * 4,
  },
  {
    id: 'demo-city-shorts',
    title: 'Sunny City Street - Shorts & Reels Vertical BG',
    description: 'Vertical 9:16 2D cartoon city street scene designed for YouTube Shorts and Reels.',
    category: 'City & Street',
    orientation: '9:16',
    resolution: '1440 × 2560 (2K HD)',
    fileSizeBytes: 2340000,
    tags: ['city', 'street', 'shorts', 'reels', 'vertical', '9:16'],
    imageUrl: makeSceneSvg({
      skyTop: '#0284c7',
      skyBottom: '#bae6fd',
      hill1: '#64748b',
      hill2: '#334155',
      sunColor: '#fde047',
      accent: '#38bdf8',
      label: 'Demo 2K • City Shorts (9:16)',
      portrait: true,
    }),
    downloads: 720,
    views: 2180,
    ratingSum: 118,
    ratingCount: 25,
    createdAt: Date.now() - 86400000 * 5,
  },
];
