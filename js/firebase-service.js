import { APP_CONFIG, isFirebaseConfigured, normalizeCategoryName } from './config.js';
import { DEMO_BACKGROUNDS } from './demo-data.js';

const DEMO_STORAGE_KEY = 'toonbg_demo_items_v1';
const DEMO_AUTH_KEY = 'toonbg_demo_admin_v1';
const DEMO_REQUESTS_KEY = 'toonbg_demo_requests_v1';
const FEED_CACHE_KEY = 'toonbg_feed_cache_v1';
const FEED_DIRTY_KEY = 'toonbg_feed_dirty_v1';
const SELECTED_ITEM_KEY = 'toonbg_selected_item_v1';
const VIEWED_IDS_KEY = 'toonbg_viewed_ids_v1';
const RATED_MAP_KEY = 'toonbg_rated_map_v1';

let sdkPromise = null;

export function getFirebaseSdk() {
  if (!isFirebaseConfigured()) return Promise.resolve(null);
  if (sdkPromise) return sdkPromise;

  sdkPromise = (async () => {
    const imports = Promise.all([
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js'),
      import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
    ]);
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Firebase SDK load timeout')), 8000)
    );
    const [appMod, fsMod, authMod] = await Promise.race([imports, timeout]);

    const app = appMod.getApps().length
      ? appMod.getApp()
      : appMod.initializeApp(APP_CONFIG.firebase);

    return {
      app,
      db: fsMod.getFirestore(app),
      auth: authMod.getAuth(app),
      fs: fsMod,
      authMod,
    };
  })().catch((err) => {
    sdkPromise = null;
    throw err;
  });

  return sdkPromise;
}

// Start warming up Firebase SDK immediately in background
if (isFirebaseConfigured()) {
  getFirebaseSdk().catch(() => {});
}

export function getCachedFeed() {
  try {
    const raw = localStorage.getItem(FEED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.items) ? parsed.items : null;
  } catch {
    return null;
  }
}

export function saveCachedFeed(items) {
  try {
    localStorage.setItem(FEED_CACHE_KEY, JSON.stringify({ items: items.slice(0, 40), ts: Date.now() }));
    localStorage.removeItem(FEED_DIRTY_KEY);
  } catch {
    // ignore storage errors
  }
}

export function invalidateFeedCache() {
  try {
    localStorage.removeItem(FEED_CACHE_KEY);
    localStorage.setItem(FEED_DIRTY_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

export function isFeedDirty() {
  try {
    return Boolean(localStorage.getItem(FEED_DIRTY_KEY));
  } catch {
    return false;
  }
}

export function saveSelectedItemPreview(item) {
  try {
    if (item?.id) sessionStorage.setItem(SELECTED_ITEM_KEY, JSON.stringify(item));
  } catch {
    // ignore
  }
}

export function getSelectedItemPreview(id) {
  try {
    const raw = sessionStorage.getItem(SELECTED_ITEM_KEY);
    if (!raw) return null;
    const item = JSON.parse(raw);
    return item?.id === id ? item : null;
  } catch {
    return null;
  }
}

function getDemoItems() {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors
  }
  return [...DEMO_BACKGROUNDS];
}

function saveDemoItems(items) {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export function parseTagsInput(raw) {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  }
  return String(raw || '')
    .split(/[,#\n]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}

function matchesFilter(item, { category = 'All', orientation = 'All', search = '', onlyFavorites = false, favoriteIds = [] }) {
  if (onlyFavorites && !favoriteIds.includes(item.id)) return false;

  if (category && category !== 'All') {
    const itemCat = normalizeCategoryName(item.category);
    const targetCat = normalizeCategoryName(category);
    if (itemCat !== targetCat) return false;
  }

  if (orientation && orientation !== 'All' && item.orientation !== orientation) return false;

  if (search && search.trim()) {
    const tokens = search
      .trim()
      .toLowerCase()
      .split(/[\s,#]+/)
      .filter(Boolean);

    const haystack = [
      item.title,
      item.description,
      item.category,
      normalizeCategoryName(item.category),
      item.orientation,
      item.resolution,
      ...(Array.isArray(item.tags) ? item.tags : []),
    ]
      .join(' ')
      .toLowerCase();

    if (!tokens.every((token) => haystack.includes(token))) {
      return false;
    }
  }

  return true;
}

function normalizeDoc(docSnap) {
  const data = docSnap.data();
  const createdAt = data.createdAt?.toMillis ? data.createdAt.toMillis() : (data.createdAt || Date.now());
  return {
    id: docSnap.id,
    title: data.title || 'Untitled 2D Background',
    description: data.description || '',
    category: normalizeCategoryName(data.category),
    rawCategory: data.category || 'Village',
    orientation: data.orientation || '16:9',
    cropAspect: data.cropAspect || '',
    resolution: data.resolution || '2560 × 1440 (2K HD)',
    fileSizeBytes: Number(data.fileSizeBytes || 0),
    tags: Array.isArray(data.tags) ? data.tags : parseTagsInput(data.tags),
    imageUrl: data.imageUrl || '',
    publicId: data.publicId || '',
    downloads: Number(data.downloads || 0),
    views: Number(data.views || 0),
    ratingSum: Number(data.ratingSum || 0),
    ratingCount: Number(data.ratingCount || 0),
    createdAt,
  };
}

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${APP_CONFIG.firebase.projectId}/databases/(default)/documents/backgrounds`;

function parseRestValue(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return Date.parse(v.timestampValue) || 0;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(parseRestValue).filter((x) => x !== undefined);
  return undefined;
}

function normalizeRestDoc(doc) {
  const f = doc.fields || {};
  const createdAt = parseRestValue(f.createdAt) || Date.parse(doc.createTime) || Date.now();
  return {
    id: doc.name.split('/').pop(),
    title: parseRestValue(f.title) || 'Untitled 2D Background',
    description: parseRestValue(f.description) || '',
    category: normalizeCategoryName(parseRestValue(f.category)),
    rawCategory: parseRestValue(f.category) || 'Village',
    orientation: parseRestValue(f.orientation) || '16:9',
    cropAspect: parseRestValue(f.cropAspect) || '',
    resolution: parseRestValue(f.resolution) || '2560 × 1440 (2K HD)',
    fileSizeBytes: Number(parseRestValue(f.fileSizeBytes) || 0),
    tags: Array.isArray(parseRestValue(f.tags)) ? parseRestValue(f.tags) : [],
    imageUrl: parseRestValue(f.imageUrl) || '',
    publicId: parseRestValue(f.publicId) || '',
    downloads: Number(parseRestValue(f.downloads) || 0),
    views: Number(parseRestValue(f.views) || 0),
    ratingSum: Number(parseRestValue(f.ratingSum) || 0),
    ratingCount: Number(parseRestValue(f.ratingCount) || 0),
    createdAt,
  };
}

async function fetchAllDocsRest() {
  const docs = [];
  let pageToken = '';
  for (let i = 0; i < 10; i += 1) {
    const url = pageToken
      ? `${FIRESTORE_REST_BASE}?pageSize=100&pageToken=${encodeURIComponent(pageToken)}`
      : `${FIRESTORE_REST_BASE}?pageSize=100`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`Firestore REST ${res.status}`);
      const data = await res.json();
      for (const doc of data.documents || []) docs.push(normalizeRestDoc(doc));
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    } finally {
      clearTimeout(timer);
    }
  }
  return docs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function fetchBackgroundsPage({
  pageSize = APP_CONFIG.pageSize,
  cursor = null,
  category = 'All',
  orientation = 'All',
  search = '',
  onlyFavorites = false,
  favoriteIds = [],
} = {}) {
  // Fast REST path: works even if the Firebase JS SDK CDN is slow or blocked
  try {
    const all = await fetchAllDocsRest();
    const filtered = all.filter((item) =>
      matchesFilter(item, { category, orientation, search, onlyFavorites, favoriteIds })
    );
    const offset = typeof cursor === 'number' ? cursor : 0;
    const items = filtered.slice(offset, offset + pageSize);
    const nextCursor = offset + items.length < filtered.length ? offset + items.length : null;
    if (!cursor) saveCachedFeed(items);
    return { items, nextCursor, isDemo: false };
  } catch {
    // Fall back to Firebase JS SDK if REST is unavailable
  }

  const sdk = await getFirebaseSdk();

  if (!sdk) {
    const all = getDemoItems()
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .filter((item) => matchesFilter(item, { category, orientation, search, onlyFavorites, favoriteIds }));

    const offset = typeof cursor === 'number' ? cursor : 0;
    const items = all.slice(offset, offset + pageSize);
    const nextCursor = offset + items.length < all.length ? offset + items.length : null;
    return { items, nextCursor, isDemo: true };
  }

  const { db, fs } = sdk;
  const colRef = fs.collection(db, 'backgrounds');
  const hasFilter = (category && category !== 'All') || (orientation && orientation !== 'All') || Boolean(search?.trim()) || onlyFavorites;

  const collected = [];
  let currentCursor = cursor;
  let hasMoreInDb = true;
  let rounds = 0;
  const maxRounds = hasFilter ? 15 : 1;

  while (collected.length < pageSize && hasMoreInDb && rounds < maxRounds) {
    rounds += 1;
    const batchLimit = hasFilter ? 40 : pageSize;
    const constraints = [fs.orderBy('createdAt', 'desc'), fs.limit(batchLimit)];
    if (currentCursor) {
      constraints.splice(1, 0, fs.startAfter(currentCursor));
    }

    const q = fs.query(colRef, ...constraints);
    const snap = await fs.getDocs(q);

    if (snap.empty) {
      hasMoreInDb = false;
      break;
    }

    for (const docSnap of snap.docs) {
      currentCursor = docSnap;
      const item = normalizeDoc(docSnap);
      if (matchesFilter(item, { category, orientation, search, onlyFavorites, favoriteIds })) {
        collected.push(item);
        if (collected.length >= pageSize) break;
      }
    }

    if (snap.docs.length < batchLimit) {
      hasMoreInDb = false;
    }
  }

  if (!hasFilter && !cursor && collected.length > 0) {
    saveCachedFeed(collected);
  }

  return {
    items: collected,
    nextCursor: hasMoreInDb ? currentCursor : null,
    isDemo: false,
  };
}

export async function getBackgroundById(id) {
  if (!id) return null;
  const sdk = await getFirebaseSdk();

  if (!sdk) {
    return getDemoItems().find((item) => item.id === id) || null;
  }

  const { db, fs } = sdk;
  const snap = await fs.getDoc(fs.doc(db, 'backgrounds', id));
  return snap.exists() ? normalizeDoc(snap) : null;
}

export async function getRelatedBackgrounds(category, excludeId, maxItems = 4) {
  const { items } = await fetchBackgroundsPage({ pageSize: maxItems + 2, category });
  return items.filter((item) => item.id !== excludeId).slice(0, maxItems);
}

function getViewedSet() {
  try {
    return new Set(JSON.parse(localStorage.getItem(VIEWED_IDS_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

export function hasViewedBackground(id) {
  return getViewedSet().has(id);
}

function markViewedBackground(id) {
  try {
    const set = getViewedSet();
    set.add(id);
    const arr = Array.from(set).slice(-500);
    localStorage.setItem(VIEWED_IDS_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

export async function incrementUniqueView(id) {
  if (!id || hasViewedBackground(id)) return false;
  markViewedBackground(id);
  await incrementBackgroundStat(id, 'views');
  return true;
}

export async function incrementBackgroundStat(id, field) {
  if (!id || !['views', 'downloads'].includes(field)) return;
  const sdk = await getFirebaseSdk();

  if (!sdk) {
    const items = getDemoItems();
    const target = items.find((i) => i.id === id);
    if (target) {
      target[field] = Number(target[field] || 0) + 1;
      saveDemoItems(items);
    }
    return;
  }

  try {
    const { db, fs } = sdk;
    await fs.updateDoc(fs.doc(db, 'backgrounds', id), {
      [field]: fs.increment(1),
    });
    invalidateFeedCache();
  } catch {
    // Non-fatal
  }
}

export function getUserRating(id) {
  try {
    const map = JSON.parse(localStorage.getItem(RATED_MAP_KEY) || '{}');
    return Number(map[id] || 0);
  } catch {
    return 0;
  }
}

export function rollbackUserRating(id) {
  try {
    const map = JSON.parse(localStorage.getItem(RATED_MAP_KEY) || '{}');
    delete map[id];
    localStorage.setItem(RATED_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export async function submitBackgroundRating(id, stars) {
  const cleanStars = Math.max(1, Math.min(5, Math.round(Number(stars || 0))));
  if (!id || getUserRating(id) > 0) {
    throw new Error('You have already rated this background.');
  }

  try {
    const map = JSON.parse(localStorage.getItem(RATED_MAP_KEY) || '{}');
    map[id] = cleanStars;
    localStorage.setItem(RATED_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }

  const sdk = await getFirebaseSdk();
  if (!sdk) {
    const items = getDemoItems();
    const target = items.find((i) => i.id === id);
    if (target) {
      target.ratingSum = Number(target.ratingSum || 0) + cleanStars;
      target.ratingCount = Number(target.ratingCount || 0) + 1;
      saveDemoItems(items);
    }
    invalidateFeedCache();
    return cleanStars;
  }

  try {
    const { db, fs } = sdk;
    await fs.updateDoc(fs.doc(db, 'backgrounds', id), {
      ratingSum: fs.increment(cleanStars),
      ratingCount: fs.increment(1),
    });
    invalidateFeedCache();
    return cleanStars;
  } catch (err) {
    rollbackUserRating(id);
    throw err;
  }
}

export async function createBackground(payload) {
  const sdk = await getFirebaseSdk();
  const cleanTags = parseTagsInput(payload.tags);

  if (!sdk) {
    const items = getDemoItems();
    const newItem = {
      id: `demo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: payload.title,
      description: payload.description || '',
      category: normalizeCategoryName(payload.category),
      orientation: payload.orientation || '16:9',
      cropAspect: payload.cropAspect || '',
      resolution: payload.resolution || '2560 × 1440 (2K HD)',
      fileSizeBytes: Number(payload.fileSizeBytes || 0),
      tags: cleanTags,
      imageUrl: payload.imageUrl,
      publicId: payload.publicId || '',
      downloads: 0,
      views: 0,
      ratingSum: 0,
      ratingCount: 0,
      createdAt: Date.now(),
    };
    items.unshift(newItem);
    saveDemoItems(items);
    invalidateFeedCache();
    return newItem;
  }

  const { db, fs } = sdk;
  const docData = {
    title: payload.title,
    description: payload.description || '',
    category: normalizeCategoryName(payload.category),
    orientation: payload.orientation || '16:9',
    cropAspect: payload.cropAspect || '',
    resolution: payload.resolution || '2560 × 1440 (2K HD)',
    fileSizeBytes: Number(payload.fileSizeBytes || 0),
    tags: cleanTags,
    imageUrl: payload.imageUrl,
    publicId: payload.publicId || '',
    downloads: 0,
    views: 0,
    ratingSum: 0,
    ratingCount: 0,
    createdAt: fs.serverTimestamp(),
  };

  const docRef = await fs.addDoc(fs.collection(db, 'backgrounds'), docData);
  invalidateFeedCache();
  return { id: docRef.id, ...docData, createdAt: Date.now() };
}

export async function updateBackground(id, payload) {
  const sdk = await getFirebaseSdk();
  const cleanTags = parseTagsInput(payload.tags);

  if (!sdk) {
    const items = getDemoItems();
    const idx = items.findIndex((i) => i.id === id);
    if (idx !== -1) {
      items[idx] = { ...items[idx], ...payload, category: normalizeCategoryName(payload.category), tags: cleanTags };
      saveDemoItems(items);
    }
    invalidateFeedCache();
    return;
  }

  const { db, fs } = sdk;
  const updates = {
    title: payload.title,
    description: payload.description || '',
    category: normalizeCategoryName(payload.category),
    orientation: payload.orientation,
    resolution: payload.resolution,
    tags: cleanTags,
  };
  if (typeof payload.cropAspect === 'string') {
    updates.cropAspect = payload.cropAspect;
  }
  await fs.updateDoc(fs.doc(db, 'backgrounds', id), updates);
  invalidateFeedCache();
}

export async function deleteBackground(id) {
  const sdk = await getFirebaseSdk();
  if (!sdk) {
    const items = getDemoItems().filter((i) => i.id !== id);
    saveDemoItems(items);
    invalidateFeedCache();
    return;
  }
  const { db, fs } = sdk;
  await fs.deleteDoc(fs.doc(db, 'backgrounds', id));
  invalidateFeedCache();
}

export async function submitBackgroundRequest({ name, sceneIdea, ratio, email }) {
  const sdk = await getFirebaseSdk();
  const entry = {
    name: name || 'Creator',
    sceneIdea,
    ratio: ratio || '16:9',
    email: email || '',
    createdAt: Date.now(),
  };

  if (!sdk) {
    const existing = JSON.parse(localStorage.getItem(DEMO_REQUESTS_KEY) || '[]');
    existing.unshift(entry);
    localStorage.setItem(DEMO_REQUESTS_KEY, JSON.stringify(existing));
    return;
  }

  const { db, fs } = sdk;
  await fs.addDoc(fs.collection(db, 'requests'), {
    ...entry,
    createdAt: fs.serverTimestamp(),
  });
}

export function isAuthorizedAdmin(user) {
  if (!user) return false;
  if (!APP_CONFIG.adminEmails || APP_CONFIG.adminEmails.length === 0) return true;
  return APP_CONFIG.adminEmails.includes((user.email || '').toLowerCase());
}

export async function signInAdmin(email, password) {
  const sdk = await getFirebaseSdk();
  if (!sdk) {
    if (!email || !password) throw new Error('Email and password are required.');
    const demoUser = { email, uid: 'demo-admin', isDemo: true };
    localStorage.setItem(DEMO_AUTH_KEY, JSON.stringify(demoUser));
    return demoUser;
  }

  const { auth, authMod } = sdk;
  const cred = await authMod.signInWithEmailAndPassword(auth, email, password);
  if (!isAuthorizedAdmin(cred.user)) {
    await authMod.signOut(auth);
    throw new Error('This email is not in the authorized admin list.');
  }
  return cred.user;
}

export async function signOutAdmin() {
  const sdk = await getFirebaseSdk();
  if (!sdk) {
    localStorage.removeItem(DEMO_AUTH_KEY);
    return;
  }
  await sdk.authMod.signOut(sdk.auth);
}

export async function subscribeAuthState(callback) {
  const sdk = await getFirebaseSdk();
  if (!sdk) {
    const saved = localStorage.getItem(DEMO_AUTH_KEY);
    callback(saved ? JSON.parse(saved) : null);
    return () => {};
  }

  return sdk.authMod.onAuthStateChanged(sdk.auth, (user) => {
    callback(user && isAuthorizedAdmin(user) ? user : null);
  });
}
