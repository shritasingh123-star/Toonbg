import {
  findSimilarImages,
  formatPublicImageDetails,
  runSmartAiSearch,
  syncImagesFromFirestore,
  upsertImageInD1,
} from './ai-search.js';
import {
  deductCreditsAtomic,
  ensureGuestSession,
  getAiSettings,
  getTodayIstDate,
  refundCredits,
  saveAiSettings,
} from './credits.js';
import {
  checkRateLimit,
  sanitizeUserQuery,
  verifyFirebaseAdminRequest,
} from './security.js';
import { answerGeneralChat, classifyUserQuery } from './ai-chat-engine.js';

function jsonResponse(data, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  return new Response(JSON.stringify(data), { status, headers });
}

function getClientKey(request, guestId) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  return guestId ? `${guestId}:${ip}` : ip;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    try {
      if (path === '/api/health' && request.method === 'GET') {
        return jsonResponse({
          ok: true,
          hasDb: Boolean(env.DB),
          hasAi: Boolean(env.AI),
          hasGemini: Boolean(env.GEMINI_API_KEY),
        });
      }

      if (!env.DB) {
        return jsonResponse(
          { error: 'Cloudflare D1 database binding (DB) is not configured yet.' },
          503
        );
      }

      const settings = await getAiSettings(env.DB);

      if (path === '/api/settings/public' && request.method === 'GET') {
        return jsonResponse({
          aiEnabled: settings.ai_enabled,
          guestSearchEnabled: settings.guest_search_enabled,
          dailyCredits: settings.daily_credits,
          searchCost: settings.search_cost,
          similarCost: settings.similar_cost,
          categories: settings.categories,
        });
      }

      if (path === '/api/ai/credits' && request.method === 'GET') {
        const session = await ensureGuestSession(request, env, settings.daily_credits);
        const headers = session.setCookieHeader ? { 'Set-Cookie': session.setCookieHeader } : {};
        return jsonResponse(
          {
            creditBalance: session.creditBalance,
            dailyCredits: settings.daily_credits,
            lastResetDate: session.lastResetDate,
            searchCost: settings.search_cost,
            similarCost: settings.similar_cost,
            aiEnabled: settings.ai_enabled,
            guestSearchEnabled: settings.guest_search_enabled,
          },
          200,
          headers
        );
      }

      if (path === '/api/image/details' && request.method === 'GET') {
        const id = url.searchParams.get('id') || '';
        if (!id) return jsonResponse({ error: 'Missing image id' }, 400);

        let row = await env.DB.prepare('SELECT * FROM IMAGES WHERE id = ?').bind(id).first();
        if (!row) {
          await syncImagesFromFirestore(env, { forceReindex: false });
          row = await env.DB.prepare('SELECT * FROM IMAGES WHERE id = ?').bind(id).first();
        }
        if (!row) {
          return jsonResponse({ error: 'Some image details are not available.' }, 404);
        }
        return jsonResponse({ details: formatPublicImageDetails(row) });
      }

      if (path === '/api/ai/search' && request.method === 'POST') {
        const session = await ensureGuestSession(request, env, settings.daily_credits);
        const cookieHeaders = session.setCookieHeader ? { 'Set-Cookie': session.setCookieHeader } : {};

        if (!checkRateLimit(getClientKey(request, session.guestId), 20, 60000)) {
          return jsonResponse(
            { error: 'Too many requests. Please wait a moment and try again.' },
            429,
            cookieHeaders
          );
        }

        if (!settings.ai_enabled || !settings.guest_search_enabled) {
          return jsonResponse(
            { error: 'AI search is currently disabled by the administrator.' },
            503,
            cookieHeaders
          );
        }

        const body = await request.json().catch(() => ({}));
        const query = sanitizeUserQuery(body.query || '');
        if (!query || query.length < 2) {
          return jsonResponse(
            { error: 'Please describe the 2D cartoon background you are looking for.' },
            400,
            cookieHeaders
          );
        }

        const greetingMatch = query.match(
          /^(hi+|hay+|hey+|hello+|helo+|namaste|namaskar|good\s+(morning|afternoon|evening)|how\s+are\s+you|kaise\s+ho|kya\s+haal|yo|thanks|thank\s+you|dhanyavaad|help)\b[\s!.,?]*$/i
        );
        if (greetingMatch) {
          const isThanks = /thank|thanks|dhanyavaad/i.test(query);
          return jsonResponse(
            {
              isGreeting: true,
              conversationalReply: isThanks
                ? "You're welcome! Whenever you need a 2D cartoon background, just describe the scene — for example, 'Indian village mud house at sunrise, 16:9' — and I'll find the best matches from our library with full details."
                : "Hi! I'm ToonBG AI. Tell me what kind of 2D cartoon background you need — scene, objects, mood, or format (16:9 YouTube / 9:16 Shorts) — and I'll search our real library and show you the best match with full details.",
              results: [],
              summary: '',
              creditBalance: session.creditBalance,
              dailyCredits: settings.daily_credits,
              creditsUsed: 0,
            },
            200,
            cookieHeaders
          );
        }

        const deduction = await deductCreditsAtomic(
          env.DB,
          session.userId,
          settings.search_cost,
          'ai_search'
        );
        if (!deduction.ok) {
          return jsonResponse(
            {
              error:
                'Your free daily AI credits have finished for today. You can search again after the midnight IST daily reset.',
              creditBalance: deduction.remaining,
              dailyCredits: settings.daily_credits,
            },
            402,
            cookieHeaders
          );
        }

        try {
          if (classifyUserQuery(query) === 'chat') {
            const chatOut = await answerGeneralChat(env, query);
            return jsonResponse(
              {
                isChat: true,
                conversationalReply: chatOut.reply,
                provider: chatOut.provider,
                results: [],
                summary: '',
                creditBalance: deduction.remaining,
                dailyCredits: settings.daily_credits,
                creditsUsed: settings.search_cost,
              },
              200,
              cookieHeaders
            );
          }
          const searchResult = await runSmartAiSearch(env, settings, session.userId, query);
          return jsonResponse(
            {
              ...searchResult,
              creditBalance: deduction.remaining,
              dailyCredits: settings.daily_credits,
              creditsUsed: settings.search_cost,
            },
            200,
            cookieHeaders
          );
        } catch (searchErr) {
          await refundCredits(env.DB, session.userId, settings.search_cost, 'ai_search');
          return jsonResponse(
            {
              error: 'AI is temporarily unavailable right now. Please try again in a moment.',
              detail: String(searchErr?.message || 'Unknown error').slice(0, 180),
              creditBalance: session.creditBalance,
              dailyCredits: settings.daily_credits,
            },
            503,
            cookieHeaders
          );
        }
      }

      if (path === '/api/ai/similar' && request.method === 'POST') {
        const session = await ensureGuestSession(request, env, settings.daily_credits);
        const cookieHeaders = session.setCookieHeader ? { 'Set-Cookie': session.setCookieHeader } : {};

        if (!checkRateLimit(getClientKey(request, session.guestId), 20, 60000)) {
          return jsonResponse({ error: 'Too many requests. Please wait a moment.' }, 429, cookieHeaders);
        }

        if (!settings.ai_enabled || !settings.guest_search_enabled) {
          return jsonResponse({ error: 'AI is currently disabled by the administrator.' }, 503, cookieHeaders);
        }

        const body = await request.json().catch(() => ({}));
        const imageId = String(body.imageId || '').trim();
        if (!imageId) {
          return jsonResponse({ error: 'Missing imageId' }, 400, cookieHeaders);
        }

        const deduction = await deductCreditsAtomic(
          env.DB,
          session.userId,
          settings.similar_cost,
          'similar_search'
        );
        if (!deduction.ok) {
          return jsonResponse(
            {
              error:
                'Your free daily AI credits have finished for today. You can search again after the midnight IST daily reset.',
              creditBalance: deduction.remaining,
              dailyCredits: settings.daily_credits,
            },
            402,
            cookieHeaders
          );
        }

        try {
          const results = await findSimilarImages(env, imageId, 4);
          return jsonResponse(
            {
              results,
              creditBalance: deduction.remaining,
              dailyCredits: settings.daily_credits,
              creditsUsed: settings.similar_cost,
            },
            200,
            cookieHeaders
          );
        } catch {
          await refundCredits(env.DB, session.userId, settings.similar_cost, 'similar_search');
          return jsonResponse(
            {
              error: 'AI is temporarily unavailable right now. Please try again in a moment.',
              creditBalance: session.creditBalance,
            },
            503,
            cookieHeaders
          );
        }
      }

      // Admin-only routes below (Firebase ID Token verified)
      if (path.startsWith('/api/admin/')) {
        try {
          await verifyFirebaseAdminRequest(request);
        } catch (authErr) {
          return jsonResponse({ error: authErr.message || 'Unauthorized' }, 401);
        }

        if (path === '/api/admin/stats' && request.method === 'GET') {
          const todayIst = getTodayIstDate();
          const istMidnightMs = Date.parse(`${todayIst}T00:00:00+05:30`) || Date.now() - 86400000;

          const [imgAgg, userAgg, aiAgg, dailyAiAgg, failedAiAgg, creditAgg] = await Promise.all([
            env.DB.prepare('SELECT COUNT(*) as totalImages, COALESCE(SUM(downloads), 0) as totalDownloads FROM IMAGES').first(),
            env.DB.prepare('SELECT COUNT(*) as totalUsers FROM USERS').first(),
            env.DB.prepare('SELECT COUNT(*) as totalAiRequests FROM AI_USAGE').first(),
            env.DB.prepare('SELECT COUNT(*) as dailyAiSearches FROM AI_USAGE WHERE request_type = ? AND created_at >= ?')
              .bind('search_intent', istMidnightMs)
              .first(),
            env.DB.prepare('SELECT COUNT(*) as failedRequests FROM AI_USAGE WHERE status = ?').bind('failed').first(),
            env.DB.prepare('SELECT COALESCE(SUM(credits_used), 0) as creditsUsedToday FROM CREDIT_HISTORY WHERE created_at >= ? AND credits_used > 0')
              .bind(istMidnightMs)
              .first(),
          ]);

          return jsonResponse({
            totalImages: Number(imgAgg?.totalImages || 0),
            totalDownloads: Number(imgAgg?.totalDownloads || 0),
            totalUsers: Number(userAgg?.totalUsers || 0),
            dailyAiSearches: Number(dailyAiAgg?.dailyAiSearches || 0),
            totalAiRequests: Number(aiAgg?.totalAiRequests || 0),
            failedRequests: Number(failedAiAgg?.failedRequests || 0),
            creditsUsedToday: Number(creditAgg?.creditsUsedToday || 0),
            providers: {
              workersAiConfigured: Boolean(env.AI),
              geminiConfigured: Boolean(env.GEMINI_API_KEY),
              d1Configured: Boolean(env.DB),
              primaryProvider: settings.primary_provider,
            },
            settings,
          });
        }

        if (path === '/api/admin/settings' && request.method === 'GET') {
          return jsonResponse({ settings });
        }

        if (path === '/api/admin/settings' && request.method === 'POST') {
          const patch = await request.json().catch(() => ({}));
          const updated = await saveAiSettings(env.DB, patch);
          return jsonResponse({ settings: updated });
        }

        if (path === '/api/admin/index-image' && request.method === 'POST') {
          const body = await request.json().catch(() => ({}));
          if (!body.id || !body.imageUrl) {
            return jsonResponse({ error: 'Missing image id or imageUrl' }, 400);
          }
          try {
            const indexed = await upsertImageInD1(env, body, { generateMissingEmbedding: true });
            return jsonResponse({ ok: true, status: indexed.indexed ? 'indexed' : 'metadata_saved', details: indexed });
          } catch (err) {
            // Never delete image on processing failure; return non-destructive error status
            return jsonResponse({ ok: false, status: 'processing_failed', error: err.message }, 200);
          }
        }

        if (path === '/api/admin/scan-all' && request.method === 'POST') {
          const body = await request.json().catch(() => ({}));
          const summary = await syncImagesFromFirestore(env, {
            forceReindex: Boolean(body.forceReindex),
          });
          return jsonResponse({ ok: true, summary });
        }

        if (path === '/api/admin/image' && request.method === 'DELETE') {
          const id = url.searchParams.get('id') || '';
          if (!id) return jsonResponse({ error: 'Missing id' }, 400);
          await env.DB.prepare('DELETE FROM IMAGES WHERE id = ?').bind(id).run();
          return jsonResponse({ ok: true });
        }
      }

      return jsonResponse({ error: 'API route not found' }, 404);
    } catch (err) {
      return jsonResponse({ error: err?.message || 'Internal Server Error' }, 500);
    }
  },
};
