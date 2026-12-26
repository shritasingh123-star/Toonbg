import { buildGuestCookieHeader, signGuestId, verifyGuestCookie } from './security.js';

export const DEFAULT_CATEGORIES = [
  'All',
  'Village',
  'Jungle & Forest',
  'Royal Palace',
  'City & Street',
  'School',
  'Indoor & Room',
  'Night & Horror',
  'Hospital & Police',
  'Fantasy & Magic',
];

export const DEFAULT_AI_SETTINGS = {
  ai_enabled: true,
  guest_search_enabled: true,
  daily_credits: 20,
  search_cost: 1,
  similar_cost: 1,
  recommendation_cost: 1,
  details_cost: 0,
  primary_provider: 'workers_ai',
  gemini_fallback_enabled: true,
  categories: DEFAULT_CATEGORIES,
};

export function getTodayIstDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export async function getAiSettings(db) {
  const settings = { ...DEFAULT_AI_SETTINGS, categories: [...DEFAULT_CATEGORIES] };
  if (!db) return settings;

  try {
    const { results } = await db.prepare('SELECT key, value FROM AI_SETTINGS').all();
    for (const row of results || []) {
      if (row.key === 'ai_enabled') settings.ai_enabled = row.value === 'true';
      else if (row.key === 'guest_search_enabled') settings.guest_search_enabled = row.value === 'true';
      else if (row.key === 'gemini_fallback_enabled') settings.gemini_fallback_enabled = row.value === 'true';
      else if (row.key === 'primary_provider') settings.primary_provider = row.value || 'workers_ai';
      else if (['daily_credits', 'search_cost', 'similar_cost', 'recommendation_cost', 'details_cost'].includes(row.key)) {
        const parsed = Number(row.value);
        if (Number.isFinite(parsed) && parsed >= 0) settings[row.key] = Math.floor(parsed);
      } else if (row.key === 'categories') {
        try {
          const arr = JSON.parse(row.value);
          if (Array.isArray(arr) && arr.length) {
            settings.categories = arr.includes('All') ? arr : ['All', ...arr];
          }
        } catch {
          // keep default
        }
      }
    }
  } catch {
    // Table may not exist yet before schema init
  }
  return settings;
}

export async function saveAiSettings(db, patch) {
  const now = Date.now();
  const entries = [];
  const allowedBool = ['ai_enabled', 'guest_search_enabled', 'gemini_fallback_enabled'];
  const allowedNum = ['daily_credits', 'search_cost', 'similar_cost', 'recommendation_cost', 'details_cost'];

  for (const key of allowedBool) {
    if (typeof patch[key] === 'boolean') {
      entries.push([key, String(patch[key])]);
    }
  }
  for (const key of allowedNum) {
    if (patch[key] !== undefined && Number.isFinite(Number(patch[key]))) {
      const val = Math.max(0, Math.min(1000, Math.floor(Number(patch[key]))));
      entries.push([key, String(val)]);
    }
  }
  if (typeof patch.primary_provider === 'string' && ['workers_ai', 'gemini'].includes(patch.primary_provider)) {
    entries.push(['primary_provider', patch.primary_provider]);
  }
  if (Array.isArray(patch.categories)) {
    const clean = [...new Set(patch.categories.map((c) => String(c).trim()).filter(Boolean))];
    if (!clean.includes('All')) clean.unshift('All');
    entries.push(['categories', JSON.stringify(clean)]);
  }

  for (const [key, value] of entries) {
    await db
      .prepare(
        'INSERT INTO AI_SETTINGS (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      )
      .bind(key, value, now)
      .run();
  }
  return getAiSettings(db);
}

export async function ensureGuestSession(request, env, dailyAllowance = 20) {
  const db = env.DB;
  let guestId = await verifyGuestCookie(request, env);
  let setCookieHeader = null;

  if (!guestId) {
    guestId = `guest_${crypto.randomUUID()}`;
    const signed = await signGuestId(guestId, env);
    setCookieHeader = buildGuestCookieHeader(signed, request.url);
  }

  const now = Date.now();
  const todayIst = getTodayIstDate();

  let user = await db.prepare('SELECT id, guest_id, status FROM USERS WHERE guest_id = ?').bind(guestId).first();
  if (!user) {
    const userId = crypto.randomUUID();
    await db
      .prepare('INSERT INTO USERS (id, guest_id, created_at, status) VALUES (?, ?, ?, ?)')
      .bind(userId, guestId, now, 'active')
      .run();
    user = { id: userId, guest_id: guestId, status: 'active' };
  }

  let creditRow = await db
    .prepare('SELECT id, credit_balance, last_reset_date FROM DAILY_CREDITS WHERE user_id = ?')
    .bind(user.id)
    .first();

  if (!creditRow) {
    const creditId = crypto.randomUUID();
    await db
      .prepare(
        'INSERT INTO DAILY_CREDITS (id, user_id, credit_balance, last_reset_date, updated_at) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(creditId, user.id, dailyAllowance, todayIst, now)
      .run();
    creditRow = { id: creditId, credit_balance: dailyAllowance, last_reset_date: todayIst };
  } else if (creditRow.last_reset_date !== todayIst) {
    // Midnight IST daily reset (unused credits do not carry forward)
    await db
      .prepare(
        'UPDATE DAILY_CREDITS SET credit_balance = ?, last_reset_date = ?, updated_at = ? WHERE user_id = ?'
      )
      .bind(dailyAllowance, todayIst, now, user.id)
      .run();
    creditRow.credit_balance = dailyAllowance;
    creditRow.last_reset_date = todayIst;
  }

  return {
    userId: user.id,
    guestId,
    status: user.status,
    creditBalance: Number(creditRow.credit_balance),
    lastResetDate: creditRow.last_reset_date,
    setCookieHeader,
  };
}

export async function deductCreditsAtomic(db, userId, cost, action) {
  const cleanCost = Math.max(0, Math.floor(Number(cost || 0)));
  const now = Date.now();

  if (cleanCost === 0) {
    const row = await db
      .prepare('SELECT credit_balance FROM DAILY_CREDITS WHERE user_id = ?')
      .bind(userId)
      .first();
    return { ok: true, remaining: Number(row?.credit_balance || 0) };
  }

  const res = await db
    .prepare(
      'UPDATE DAILY_CREDITS SET credit_balance = credit_balance - ?, updated_at = ? WHERE user_id = ? AND credit_balance >= ?'
    )
    .bind(cleanCost, now, userId, cleanCost)
    .run();

  if (!res?.meta?.changes) {
    const row = await db
      .prepare('SELECT credit_balance FROM DAILY_CREDITS WHERE user_id = ?')
      .bind(userId)
      .first();
    return { ok: false, remaining: Number(row?.credit_balance || 0) };
  }

  await db
    .prepare('INSERT INTO CREDIT_HISTORY (id, user_id, action, credits_used, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), userId, action, cleanCost, now)
    .run();

  const updated = await db
    .prepare('SELECT credit_balance FROM DAILY_CREDITS WHERE user_id = ?')
    .bind(userId)
    .first();

  return { ok: true, remaining: Number(updated?.credit_balance || 0) };
}

export async function refundCredits(db, userId, cost, action) {
  const cleanCost = Math.max(0, Math.floor(Number(cost || 0)));
  if (!cleanCost) return;
  const now = Date.now();
  await db
    .prepare('UPDATE DAILY_CREDITS SET credit_balance = credit_balance + ?, updated_at = ? WHERE user_id = ?')
    .bind(cleanCost, now, userId)
    .run();
  await db
    .prepare('INSERT INTO CREDIT_HISTORY (id, user_id, action, credits_used, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), userId, `${action}_refund`, -cleanCost, now)
    .run();
}
