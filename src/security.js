const FIREBASE_PROJECT_ID = 'anti-gravity-6c9f0';
const ADMIN_EMAIL = 'shritasingh123@gmail.com';
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const GUEST_COOKIE_NAME = 'toonbg_guest';

let cachedJwks = null;
let cachedJwksExpiry = 0;

// Lightweight per-isolate rate limiter (sliding 60s window)
const rateBuckets = new Map();

export function checkRateLimit(key, maxRequests = 25, windowMs = 60000) {
  const now = Date.now();
  const bucket = rateBuckets.get(key) || [];
  const fresh = bucket.filter((ts) => now - ts < windowMs);
  if (fresh.length >= maxRequests) {
    rateBuckets.set(key, fresh);
    return false;
  }
  fresh.push(now);
  rateBuckets.set(key, fresh);
  if (rateBuckets.size > 2000) {
    const firstKey = rateBuckets.keys().next().value;
    if (firstKey) rateBuckets.delete(firstKey);
  }
  return true;
}

export function sanitizeUserQuery(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/ignore (all )?(previous|above) instructions/gi, '')
    .replace(/system prompt|reveal api key|print env/gi, '')
    .trim()
    .slice(0, 500);
}

function toBase64Url(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function getHmacKey(env) {
  const secret = env.COOKIE_SECRET || `${FIREBASE_PROJECT_ID}:${env.CLOUDFLARE_ACCOUNT_ID || 'local-fallback-secret'}`;
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signGuestId(guestId, env) {
  const key = await getHmacKey(env);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(guestId));
  return `${guestId}.${toBase64Url(sig)}`;
}

export async function verifyGuestCookie(request, env) {
  const cookieHeader = request.headers.get('Cookie') || '';
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${GUEST_COOKIE_NAME}=([^;]+)`));
  if (!match) return null;

  const raw = decodeURIComponent(match[1]);
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  const [guestId, sigB64] = parts;
  if (!guestId || !sigB64) return null;

  try {
    const key = await getHmacKey(env);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(sigB64),
      new TextEncoder().encode(guestId)
    );
    return valid ? guestId : null;
  } catch {
    return null;
  }
}

export function buildGuestCookieHeader(signedValue, requestUrl) {
  const isHttps = new URL(requestUrl).protocol === 'https:';
  const parts = [
    `${GUEST_COOKIE_NAME}=${encodeURIComponent(signedValue)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=31536000',
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

async function fetchFirebaseJwks() {
  const now = Date.now();
  if (cachedJwks && now < cachedJwksExpiry) {
    return cachedJwks;
  }
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error('Failed to fetch Firebase public keys');
  const data = await res.json();
  const cc = res.headers.get('Cache-Control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  cachedJwks = data.keys || [];
  cachedJwksExpiry = now + ttlMs;
  return cachedJwks;
}

export async function verifyFirebaseAdminRequest(request) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new Error('Missing admin authorization token');
  }
  const token = authHeader.slice(7).trim();
  const segments = token.split('.');
  if (segments.length !== 3) {
    throw new Error('Invalid token format');
  }

  const [headerB64, payloadB64, sigB64] = segments;
  const header = JSON.parse(new TextDecoder().decode(fromBase64Url(headerB64)));
  const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64)));

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Invalid token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Invalid token issuer');
  }
  if (!payload.sub || payload.exp <= nowSec || payload.iat > nowSec + 300) {
    throw new Error('Token expired or not yet valid');
  }
  if ((payload.email || '').toLowerCase() !== ADMIN_EMAIL) {
    throw new Error('Unauthorized admin email');
  }

  const keys = await fetchFirebaseJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Matching signing key not found');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const isValid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    fromBase64Url(sigB64),
    signedData
  );
  if (!isValid) {
    throw new Error('Invalid token signature');
  }

  return payload;
}
