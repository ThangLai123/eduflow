/* ============================================================================
 * EduFlow V2 – Safe Static-Only Service Worker
 * ============================================================================
 * SECURITY CONTRACT:
 * 1. ONLY caches verified same-origin static assets (hashed /assets/*,
 *    /fonts/*, /branding/*, app icons, manifest.webmanifest).
 * 2. STRICTLY NETWORK-ONLY (NEVER cached):
 *    - Any cross-origin request (Supabase, Gemini, payOS, CDNs)
 *    - Any non-GET request (POST/PUT/PATCH/DELETE)
 *    - Any request carrying Authorization header / JWT
 *    - Any /rest/v1, /auth/v1, /functions/v1, /storage/v1, /realtime/v1, /api/
 *    - HTML navigation documents (always fetched fresh from network so auth,
 *      pricing, entitlements, and bundle references are never stale)
 * 3. NEVER auto-skips waiting unexpectedly while a teacher is editing; waits
 *    for explicit { type: 'SKIP_WAITING' } from the user update banner.
 * ========================================================================== */

const STATIC_CACHE_PREFIX = 'eduflow-static-';
const STATIC_CACHE_VERSION = 'v1';
const STATIC_CACHE_NAME = `${STATIC_CACHE_PREFIX}${STATIC_CACHE_VERSION}`;

const CORE_STATIC_ASSETS = [
  '/manifest.webmanifest',
  '/branding/eduflow-icon.png',
  '/branding/eduflow-logo.png',
  '/android-chrome-192x192.png',
  '/android-chrome-512x512.png',
  '/maskable-icon-512x512.png',
  '/apple-touch-icon.png',
];

const BLOCKED_PATH_PREFIXES = [
  '/rest/v1',
  '/auth/v1',
  '/functions/v1',
  '/storage/v1',
  '/realtime/v1',
  '/api/',
];

const ALLOWED_STATIC_PREFIXES = [
  '/assets/',
  '/fonts/',
  '/branding/',
];

const ALLOWED_EXACT_PATHS = new Set([
  '/manifest.webmanifest',
  '/favicon.ico',
  '/favicon-16x16.png',
  '/favicon-32x32.png',
  '/favicon-48x48.png',
  '/apple-touch-icon.png',
  '/android-chrome-192x192.png',
  '/android-chrome-512x512.png',
  '/maskable-icon-512x512.png',
]);

function isCacheableStaticRequest(request) {
  if (!request || request.method !== 'GET') return false;
  if (request.mode === 'navigate') return false;
  if (request.headers && request.headers.get('authorization')) return false;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }

  // Strictly same-origin only (never cache Supabase / payOS / Gemini / external hosts)
  if (url.origin !== self.location.origin) return false;

  // Never cache any sensitive/dynamic API route
  if (BLOCKED_PATH_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    return false;
  }

  if (ALLOWED_EXACT_PATHS.has(url.pathname)) return true;
  if (ALLOWED_STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    return true;
  }

  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE_NAME)
      .then((cache) => cache.addAll(CORE_STATIC_ASSETS))
      .catch(() => undefined)
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (!isCacheableStaticRequest(request)) {
    return;
  }

  const url = new URL(request.url);
  const isImmutableAsset =
    url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/');

  if (isImmutableAsset) {
    // Cache-first for Vite content-hashed bundles & static fonts
    event.respondWith(
      caches.open(STATIC_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
          cache.put(request, response.clone()).catch(() => undefined);
        }
        return response;
      })
    );
    return;
  }

  // Stale-while-revalidate for icons, branding images, and manifest
  event.respondWith(
    caches.open(STATIC_CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      const networkPromise = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            cache.put(request, response.clone()).catch(() => undefined);
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkPromise;
    })
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'CLEAR_USER_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(STATIC_CACHE_PREFIX))
            .map((key) => caches.delete(key))
        )
      )
    );
  }
});
