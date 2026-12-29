const FIRESTORE_BASE =
  'https://firestore.googleapis.com/v1/projects/anti-gravity-6c9f0/databases/(default)/documents/backgrounds';

const CATEGORY_ALIASES = {
  'Village / Gaon': 'Village',
  'Jungle / Forest': 'Jungle & Forest',
  'Mahal / Royal': 'Royal Palace',
  'City / Market': 'City & Street',
  'School / College': 'School',
};

function normalizeCategory(cat) {
  return CATEGORY_ALIASES[cat] || cat || 'Village';
}

function parseFirestoreValue(val) {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return Date.parse(val.timestampValue) || 0;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map(parseFirestoreValue).filter((x) => x !== undefined);
  }
  return undefined;
}

export function parseResolutionDims(resolutionStr) {
  const m = String(resolutionStr || '').match(/(\d{3,5})\s*[×xX*]\s*(\d{3,5})/);
  if (!m) return { width: 0, height: 0 };
  return { width: Number(m[1]), height: Number(m[2]) };
}

export function calculateAspectRatio(width, height, fallbackOrientation = '') {
  if (width > 0 && height > 0) {
    const ratio = width / height;
    if (Math.abs(ratio - 16 / 9) < 0.14) return '16:9';
    if (Math.abs(ratio - 9 / 16) < 0.14) return '9:16';
    if (Math.abs(ratio - 4 / 3) < 0.08) return '4:3';
    if (Math.abs(ratio - 1) < 0.08) return '1:1';
    const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
    const g = gcd(width, height);
    return `${Math.round(width / g)}:${Math.round(height / g)}`;
  }
  return fallbackOrientation || 'Not Available';
}

export function detectImageFormat(imageUrl) {
  const clean = String(imageUrl || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'PNG';
  if (clean.endsWith('.webp')) return 'WEBP';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'JPG';
  return 'Not Available';
}

export function determineQualityLabel(width, height) {
  const maxDim = Math.max(Number(width || 0), Number(height || 0));
  if (maxDim >= 2000) return '2K HD';
  if (maxDim >= 1920) return 'Full HD';
  if (maxDim >= 1000) return 'HD';
  if (maxDim > 0) return 'Standard';
  return 'Not Available';
}

export function buildImageIndexText(img) {
  const tags = Array.isArray(img.tags) ? img.tags : [];
  return [
    `Title: ${img.name || ''}`,
    `Category: ${img.category || ''}`,
    `Description: ${img.description || ''}`,
    `Tags: ${tags.join(', ')}`,
    `Aspect Ratio: ${img.aspect_ratio || ''}`,
    `Quality: ${img.quality_label || ''}`,
    `Format: ${img.format || ''}`,
  ]
    .join(' | ')
    .trim();
}

export async function generateEmbedding(env, text) {
  if (!env.AI || !text) return null;
  try {
    const res = await env.AI.run('@cf/baai/bge-m3', { text: [text] });
    const vec = res?.data?.[0];
    return Array.isArray(vec) && vec.length ? vec : null;
  } catch {
    return null;
  }
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom ? dot / denom : 0;
}

export async function upsertImageInD1(env, rawDoc, { generateMissingEmbedding = true } = {}) {
  const db = env.DB;
  const dims = parseResolutionDims(rawDoc.resolution);
  const width = Number(rawDoc.width || dims.width || 0);
  const height = Number(rawDoc.height || dims.height || 0);
  const aspectRatio = calculateAspectRatio(width, height, rawDoc.orientation);
  const format = detectImageFormat(rawDoc.imageUrl || rawDoc.image_url);
  const qualityLabel = determineQualityLabel(width, height);
  const category = normalizeCategory(rawDoc.category);
  const tagsArr = Array.isArray(rawDoc.tags) ? rawDoc.tags : [];
  const name = rawDoc.title || rawDoc.name || 'Untitled Background';
  const description = rawDoc.description || '';
  const imageUrl = rawDoc.imageUrl || rawDoc.image_url || '';
  const ratingCount = Number(rawDoc.ratingCount ?? rawDoc.total_ratings ?? 0);
  const ratingSum = Number(rawDoc.ratingSum || 0);
  const avgRating =
    rawDoc.average_rating !== undefined
      ? Number(rawDoc.average_rating)
      : ratingCount > 0
      ? Number((ratingSum / ratingCount).toFixed(2))
      : 0;

  let fileSize = Number(rawDoc.fileSizeBytes ?? rawDoc.file_size ?? 0);
  if (!fileSize && imageUrl && !imageUrl.startsWith('data:')) {
    try {
      const head = await fetch(imageUrl, { method: 'HEAD' });
      const len = Number(head.headers.get('content-length') || 0);
      if (len > 0) fileSize = len;
    } catch {
      // keep 0 -> Not Available
    }
  }

  const existing = await db
    .prepare('SELECT embedding_json, name, description, tags, category FROM IMAGES WHERE id = ?')
    .bind(rawDoc.id)
    .first();

  const tagsJson = JSON.stringify(tagsArr);
  const metadataChanged =
    !existing ||
    existing.name !== name ||
    existing.description !== description ||
    existing.tags !== tagsJson ||
    existing.category !== category;

  let embeddingJson = existing?.embedding_json || '';
  if (generateMissingEmbedding && (!embeddingJson || metadataChanged)) {
    const vec = await generateEmbedding(
      env,
      buildImageIndexText({ name, category, description, tags: tagsArr, aspect_ratio: aspectRatio, quality_label: qualityLabel, format })
    );
    if (vec) embeddingJson = JSON.stringify(vec);
  }

  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO IMAGES (
        id, name, description, image_url, file_size, width, height, aspect_ratio, format,
        category, tags, upload_date, downloads, views, average_rating, total_ratings,
        quality_label, embedding_json, indexed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        description = excluded.description,
        image_url = excluded.image_url,
        file_size = CASE WHEN excluded.file_size > 0 THEN excluded.file_size ELSE IMAGES.file_size END,
        width = CASE WHEN excluded.width > 0 THEN excluded.width ELSE IMAGES.width END,
        height = CASE WHEN excluded.height > 0 THEN excluded.height ELSE IMAGES.height END,
        aspect_ratio = excluded.aspect_ratio,
        format = excluded.format,
        category = excluded.category,
        tags = excluded.tags,
        downloads = excluded.downloads,
        views = excluded.views,
        average_rating = excluded.average_rating,
        total_ratings = excluded.total_ratings,
        quality_label = excluded.quality_label,
        embedding_json = CASE WHEN excluded.embedding_json != '' THEN excluded.embedding_json ELSE IMAGES.embedding_json END,
        indexed_at = excluded.indexed_at`
    )
    .bind(
      rawDoc.id,
      name,
      description,
      imageUrl,
      fileSize,
      width,
      height,
      aspectRatio,
      format,
      category,
      tagsJson,
      Number(rawDoc.createdAt || rawDoc.upload_date || now),
      Number(rawDoc.downloads || 0),
      Number(rawDoc.views || 0),
      avgRating,
      ratingCount,
      qualityLabel,
      embeddingJson,
      now
    )
    .run();

  return {
    id: rawDoc.id,
    name,
    indexed: Boolean(embeddingJson),
    width,
    height,
    fileSize,
    aspectRatio,
    format,
  };
}

export async function fetchAllFirestoreDocs() {
  const docs = [];
  let pageToken = '';
  let safety = 0;

  while (safety < 20) {
    safety += 1;
    const url = pageToken
      ? `${FIRESTORE_BASE}?pageSize=100&pageToken=${encodeURIComponent(pageToken)}`
      : `${FIRESTORE_BASE}?pageSize=100`;
    const res = await fetch(url);
    if (!res.ok) break;
    const data = await res.json();
    for (const doc of data.documents || []) {
      const id = doc.name.split('/').pop();
      const f = doc.fields || {};
      docs.push({
        id,
        title: parseFirestoreValue(f.title) || 'Untitled Background',
        description: parseFirestoreValue(f.description) || '',
        imageUrl: parseFirestoreValue(f.imageUrl) || '',
        fileSizeBytes: parseFirestoreValue(f.fileSizeBytes) || 0,
        resolution: parseFirestoreValue(f.resolution) || '',
        orientation: parseFirestoreValue(f.orientation) || '',
        cropAspect: parseFirestoreValue(f.cropAspect) || '',
        category: parseFirestoreValue(f.category) || 'Village',
        tags: parseFirestoreValue(f.tags) || [],
        downloads: parseFirestoreValue(f.downloads) || 0,
        views: parseFirestoreValue(f.views) || 0,
        ratingSum: parseFirestoreValue(f.ratingSum) || 0,
        ratingCount: parseFirestoreValue(f.ratingCount) || 0,
        createdAt: parseFirestoreValue(f.createdAt) || Date.parse(doc.createTime) || Date.now(),
      });
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  return docs;
}

export async function syncImagesFromFirestore(env, { forceReindex = false } = {}) {
  let firestoreDocs = [];
  try {
    firestoreDocs = await fetchAllFirestoreDocs();
  } catch (err) {
    return { totalFound: 0, processed: 0, failed: 0, syncError: err?.message || 'Firestore sync failed', results: [] };
  }
  const db = env.DB;

  const { results: existingRows } = await db
    .prepare('SELECT id, embedding_json, indexed_at FROM IMAGES')
    .all();
  const existingMap = new Map((existingRows || []).map((r) => [r.id, r]));

  const summary = { totalFound: firestoreDocs.length, processed: 0, failed: 0, results: [] };
  const liveIds = new Set();

  for (const doc of firestoreDocs) {
    liveIds.add(doc.id);
    const prev = existingMap.get(doc.id);
    const needsFullSync = forceReindex || !prev || !prev.embedding_json;

    if (!needsFullSync) {
      // Lightweight stats refresh (downloads, views, rating) without regenerating embeddings
      const ratingCount = Number(doc.ratingCount || 0);
      const avgRating = ratingCount > 0 ? Number((Number(doc.ratingSum || 0) / ratingCount).toFixed(2)) : 0;
      await db
        .prepare('UPDATE IMAGES SET downloads = ?, views = ?, average_rating = ?, total_ratings = ? WHERE id = ?')
        .bind(Number(doc.downloads || 0), Number(doc.views || 0), avgRating, ratingCount, doc.id)
        .run();
      continue;
    }

    try {
      const res = await upsertImageInD1(env, doc, { generateMissingEmbedding: true });
      summary.processed += 1;
      summary.results.push({ ...res, status: 'ok' });
    } catch (err) {
      summary.failed += 1;
      summary.results.push({ id: doc.id, name: doc.title, status: 'error', error: err.message });
    }
  }

  // Remove deleted docs from search index
  for (const existingId of existingMap.keys()) {
    if (!liveIds.has(existingId)) {
      await db.prepare('DELETE FROM IMAGES WHERE id = ?').bind(existingId).run();
    }
  }

  return summary;
}

async function logAiUsage(db, { userId, provider, model, requestType, status }) {
  try {
    await db
      .prepare('INSERT INTO AI_USAGE (id, user_id, provider, model, request_type, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), userId, provider, model, requestType, status, Date.now())
      .run();
  } catch {
    // non-fatal
  }
}

const WORKERS_AI_MODELS = [
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/meta/llama-3.1-8b-instruct',
  '@cf/meta/llama-3.2-3b-instruct',
  '@cf/google/gemma-3-12b-it',
];

async function parseIntentWithWorkersAi(env, query, categories) {
  const systemPrompt = `You are ToonBG AI search parser for a 2D Cartoon Background library.
Available categories: ${categories.filter((c) => c !== 'All').join(', ')}.
The user may write in English, Hindi, or Hinglish.
Extract ONLY valid JSON (no markdown, no explanation) with these exact keys:
{
  "englishQuery": "concise English search description of scene, objects, environment, time of day, weather, mood",
  "keywords": ["lowercase", "english", "synonyms", "objects", "and", "hinglish", "terms"],
  "category": "exact category from list above or empty string",
  "aspectRatio": "16:9 or 9:16 or empty string",
  "summary": "short 1-sentence English summary of what you looked for"
}`;

  let lastError;
  for (const model of WORKERS_AI_MODELS) {
    try {
      const response = await env.AI.run(model, {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: query },
        ],
        max_tokens: 240,
        temperature: 0.1,
      });
      const rawText = response?.response || '';
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('Malformed Workers AI intent response');
      const parsed = JSON.parse(jsonMatch[0]);
      if (!parsed || !parsed.englishQuery && !(parsed.keywords || []).length) {
        throw new Error('Empty Workers AI intent response');
      }
      return { parsed, model, provider: 'workers_ai' };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Workers AI models unavailable');
}

const FALLBACK_TERMS = {
  village: ['village', 'gaon', 'gaav', 'gram', 'mud', 'mitti', 'kacha', 'kaccha', 'field', 'khet', 'farm', 'rural', 'house', 'ghar', 'road', 'sadak', 'tree', 'ped', 'bhoot', 'hut', 'jhopdi'],
  'Jungle & Forest': ['jungle', 'forest', 'jangal', 'ped', 'tree', 'woods', 'nature', 'plants', 'leaves', 'wild'],
  'Royal Palace': ['palace', 'mahal', 'royal', 'king', 'queen', 'raj', 'maharaja', 'castle', 'fort', 'kila', 'haveli', 'wedding', 'shaadi'],
  'City & Street': ['city', 'shehar', 'shahar', 'street', 'gali', 'market', 'bazaar', 'road', 'shop', 'town', 'building'],
  School: ['school', 'skool', 'classroom', 'class', 'board', 'student', 'teacher', 'college', 'padhai'],
  'Indoor & Room': ['room', 'kamra', 'bedroom', 'home', 'ghar', 'indoor', 'kitchen', 'bed', 'window', 'interior', 'office'],
  'Night & Horror': ['night', 'raat', 'dark', 'andhera', 'horror', 'darr', 'daravna', 'scary', 'ghost', 'bhoot', 'moon', 'chand', 'cremation', 'grave', 'cemetery', 'haunted'],
  'Hospital & Police': ['hospital', 'aspatral', 'doctor', 'medical', 'police', 'than', 'jail', 'ambulance', 'emergency'],
  'Fantasy & Magic': ['fantasy', 'magic', 'jadu', 'dragon', 'castle', 'fairy', 'space', 'galaxy', 'sky', 'rainbow', 'dream'],
};

function buildFallbackIntent(query, categories) {
  const q = String(query || '').toLowerCase();
  const validCats = (categories || []).filter((c) => c !== 'All');
  let bestCat = '';
  let bestScore = 0;
  const keywordHits = [];

  for (const [cat, terms] of Object.entries(FALLBACK_TERMS)) {
    const score = terms.reduce((n, t) => n + (q.includes(t) ? 1 : 0), 0);
    if (score > bestScore && validCats.some((c) => c.toLowerCase() === cat.toLowerCase())) {
      bestScore = score;
      bestCat = cat;
    }
    for (const t of terms) if (q.includes(t)) keywordHits.push(t);
  }

  const extraWords = q
    .replace(/[^\p{L}\p{N}\s:]/gu, ' ')
    .split(/[\s,।.!?]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'want', 'chahiye', 'mujhe', 'ek', 'aapko', 'background', 'cartoon', '2d', 'png', 'hd'].includes(w));

  const aspectRatio = /9\s*:\s*16|shorts|reels|vertical/i.test(q)
    ? '9:16'
    : /16\s*:\s*9|youtube|landscape|horizontal/i.test(q)
    ? '16:9'
    : '';

  return {
    englishQuery: [bestCat, ...new Set([...keywordHits, ...extraWords])].join(' ').trim() || q,
    keywords: [...new Set([...keywordHits, ...extraWords])].slice(0, 24),
    category: bestCat,
    aspectRatio,
    summary: `Searching the library for ${bestCat || 'matching'} scenes based on your description.`,
  };
}

async function parseIntentWithGemini(env, query, categories) {
  if (!env.GEMINI_API_KEY) throw new Error('Gemini API key is not configured');
  const model = 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

  const prompt = `You are ToonBG AI search parser for a 2D Cartoon Background library.
Available categories: ${categories.filter((c) => c !== 'All').join(', ')}.
User query (may be Hindi, Hinglish, or English): "${query}"
Return ONLY valid JSON with keys:
{"englishQuery":"...","keywords":["..."],"category":"exact category or empty","aspectRatio":"16:9 or 9:16 or empty","summary":"short 1-sentence English summary"}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
    }),
  });
  if (!res.ok) throw new Error(`Gemini error (${res.status})`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('Malformed Gemini response');
  return { parsed: JSON.parse(jsonMatch[0]), model, provider: 'gemini' };
}

export async function parseUserIntent(env, settings, userId, query) {
  const categories = settings.categories || [];
  const primary = settings.primary_provider || 'workers_ai';
  const canUseGemini = Boolean(env.GEMINI_API_KEY) && (primary === 'gemini' || settings.gemini_fallback_enabled);

  const tryWorkers = async () => {
    if (!env.AI) throw new Error('Workers AI binding unavailable');
    const out = await parseIntentWithWorkersAi(env, query, categories);
    await logAiUsage(env.DB, { userId, provider: out.provider, model: out.model, requestType: 'search_intent', status: 'success' });
    return out;
  };

  const tryGemini = async () => {
    const out = await parseIntentWithGemini(env, query, categories);
    await logAiUsage(env.DB, { userId, provider: out.provider, model: out.model, requestType: 'search_intent', status: 'success' });
    return out;
  };

  try {
    if (primary === 'gemini' && canUseGemini) {
      return await tryGemini();
    }
    return await tryWorkers();
  } catch (err) {
    await logAiUsage(env.DB, {
      userId,
      provider: primary,
      model: primary === 'gemini' ? 'gemini-3.5-flash-lite' : '@cf/meta/llama-3.1-8b-instruct',
      requestType: 'search_intent',
      status: 'failed',
    });

    // Try backup only if configured and enabled by Admin
    if (primary === 'workers_ai' && canUseGemini) {
      try {
        return await tryGemini();
      } catch {
        await logAiUsage(env.DB, { userId, provider: 'gemini', model: 'gemini-3.5-flash-lite', requestType: 'search_intent', status: 'failed' });
      }
    } else if (primary === 'gemini' && env.AI) {
      try {
        return await tryWorkers();
      } catch {
        await logAiUsage(env.DB, { userId, provider: 'workers_ai', model: '@cf/meta/llama-3.1-8b-instruct', requestType: 'search_intent', status: 'failed' });
      }
    }
    // Built-in multilingual intent parser keeps search working against the real library
    // even when external AI providers are temporarily unavailable.
    await logAiUsage(env.DB, {
      userId,
      provider: 'built_in',
      model: 'local_intent_parser',
      requestType: 'search_intent',
      status: 'fallback',
    });
    return {
      parsed: buildFallbackIntent(query, categories),
      model: 'local_intent_parser',
      provider: 'built_in',
    };
  }
}

export function formatPublicImageDetails(row, extras = {}) {
  let tags = [];
  try {
    tags = JSON.parse(row.tags || '[]');
  } catch {
    tags = [];
  }

  const width = Number(row.width || 0);
  const height = Number(row.height || 0);
  const fileSizeBytes = Number(row.file_size || 0);
  const downloads = Number(row.downloads || 0);
  const totalRatings = Number(row.total_ratings || 0);
  const avgRating = Number(row.average_rating || 0);

  return {
    id: row.id,
    name: row.name || 'Not Available',
    description: row.description || 'Not Available',
    imageUrl: row.image_url || '',
    resolution: width > 0 && height > 0 ? `${width} × ${height}` : 'Not Available',
    width: width > 0 ? width : 'Not Available',
    height: height > 0 ? height : 'Not Available',
    fileSizeBytes,
    fileSizeLabel: fileSizeBytes > 0 ? formatBytesShort(fileSizeBytes) : 'Not Available',
    aspectRatio: row.aspect_ratio || 'Not Available',
    format: row.format || 'Not Available',
    downloads,
    averageRating: totalRatings > 0 ? avgRating : 0,
    totalRatings,
    quality: row.quality_label || 'Not Available',
    uploadDate: row.upload_date ? new Date(Number(row.upload_date)).toISOString().slice(0, 10) : 'Not Available',
    category: row.category || 'Not Available',
    tags: tags.length ? tags : [],
    ...extras,
  };
}

function formatBytesShort(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export async function runSmartAiSearch(env, settings, userId, rawQuery) {
  // Ensure D1 image index is fresh (only indexes unindexed/updated items)
  await syncImagesFromFirestore(env, { forceReindex: false });

  const { results: rows } = await env.DB.prepare('SELECT * FROM IMAGES').all();
  if (!rows || !rows.length) {
    return {
      results: [],
      isAlternative: false,
      summary: 'No backgrounds are currently available in the library.',
      provider: settings.primary_provider,
    };
  }

  const intentOut = await parseUserIntent(env, settings, userId, rawQuery);
  const intent = intentOut.parsed || {};
  const searchText = [rawQuery, intent.englishQuery || '', ...(intent.keywords || [])].join(' ').trim();

  const queryVec = await generateEmbedding(env, searchText);
  if (queryVec) {
    await logAiUsage(env.DB, { userId, provider: 'workers_ai', model: '@cf/baai/bge-m3', requestType: 'embedding', status: 'success' });
  }

  const queryTokens = [
    ...rawQuery.toLowerCase().split(/[\s,।.!?]+/),
    ...(intent.keywords || []).map((k) => String(k).toLowerCase()),
  ]
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const uniqueTokens = [...new Set(queryTokens)];
  const requestedAspect = intent.aspectRatio === '16:9' || intent.aspectRatio === '9:16'
    ? intent.aspectRatio
    : /16\s*:\s*9|youtube|landscape/i.test(rawQuery)
    ? '16:9'
    : /9\s*:\s*16|shorts|reels|vertical/i.test(rawQuery)
    ? '9:16'
    : '';

  const scored = rows.map((row) => {
    let tags = [];
    try {
      tags = JSON.parse(row.tags || '[]');
    } catch {
      tags = [];
    }

    const haystack = [row.name, row.description, row.category, ...tags].join(' ').toLowerCase();
    let keywordHits = 0;
    for (const token of uniqueTokens) {
      if (haystack.includes(token)) keywordHits += 1;
    }
    const keywordScore = uniqueTokens.length ? Math.min(1, keywordHits / Math.min(uniqueTokens.length, 4)) : 0;

    let semanticScore = 0;
    if (queryVec && row.embedding_json) {
      try {
        const imgVec = JSON.parse(row.embedding_json);
        semanticScore = Math.max(0, cosineSimilarity(queryVec, imgVec));
      } catch {
        semanticScore = 0;
      }
    }

    const categoryBoost =
      intent.category && row.category.toLowerCase() === intent.category.toLowerCase() ? 10 : 0;

    let aspectAdjustment = 0;
    if (requestedAspect) {
      aspectAdjustment = row.aspect_ratio === requestedAspect ? 10 : -15;
    }

    // Small quality & real rating tie-breaker (relevance stays primary)
    const qualityScore = row.width >= 2000 ? 2 : row.width >= 1920 ? 1.5 : 0.5;
    const ratingScore = Number(row.total_ratings || 0) > 0 ? Number(row.average_rating || 0) * 0.5 : 0;
    const popularityScore = Math.min(1.5, Math.log10(Number(row.downloads || 0) + 1) * 0.6);

    const relevanceScore = semanticScore * 45 + keywordScore * 40 + categoryBoost + aspectAdjustment;
    const totalScore = relevanceScore + qualityScore + ratingScore + popularityScore;

    return {
      row,
      relevanceScore,
      totalScore,
      keywordHits,
      semanticScore,
    };
  });

  scored.sort((a, b) => b.totalScore - a.totalScore);

  const strongMatches = scored.filter((s) => s.keywordHits > 0 || s.semanticScore >= 0.44);
  const hasExactOrStrong = strongMatches.length > 0;
  const chosen = (hasExactOrStrong ? strongMatches : scored.filter((s) => s.semanticScore >= 0.28)).slice(0, 6);

  if (!chosen.length) {
    return {
      results: [],
      isAlternative: false,
      summary: 'No matching background was found for your query. Try different keywords.',
      provider: intentOut.provider,
    };
  }

  const results = chosen.map((entry, idx) =>
    formatPublicImageDetails(entry.row, {
      relevanceScore: Math.round(Math.max(0, Math.min(99, entry.totalScore))),
      isBestMatch: hasExactOrStrong && idx === 0,
      isAlternative: !hasExactOrStrong,
    })
  );

  return {
    results,
    isAlternative: !hasExactOrStrong,
    summary: hasExactOrStrong
      ? intent.summary || `Found ${results.length} matching 2D cartoon background${results.length > 1 ? 's' : ''}.`
      : 'No exact match found. Showing the closest alternative backgrounds from our library.',
    provider: intentOut.provider,
  };
}

export async function findSimilarImages(env, imageId, limit = 4) {
  await syncImagesFromFirestore(env, { forceReindex: false });
  const target = await env.DB.prepare('SELECT * FROM IMAGES WHERE id = ?').bind(imageId).first();
  if (!target) return [];

  const { results: others } = await env.DB.prepare('SELECT * FROM IMAGES WHERE id != ?').bind(imageId).all();
  if (!others || !others.length) return [];

  let targetVec = null;
  try {
    targetVec = target.embedding_json ? JSON.parse(target.embedding_json) : null;
  } catch {
    targetVec = null;
  }

  let targetTags = [];
  try {
    targetTags = JSON.parse(target.tags || '[]');
  } catch {
    targetTags = [];
  }

  const ranked = others.map((row) => {
    let sim = 0;
    if (targetVec && row.embedding_json) {
      try {
        sim = Math.max(0, cosineSimilarity(targetVec, JSON.parse(row.embedding_json)));
      } catch {
        sim = 0;
      }
    }
    let tags = [];
    try {
      tags = JSON.parse(row.tags || '[]');
    } catch {
      tags = [];
    }
    const sharedTags = tags.filter((t) => targetTags.includes(t)).length;
    const sameCategory = row.category === target.category ? 0.25 : 0;
    return { row, score: sim + sameCategory + sharedTags * 0.08 };
  });

  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, limit).map((r) => formatPublicImageDetails(r.row, { isAlternative: true }));
}
