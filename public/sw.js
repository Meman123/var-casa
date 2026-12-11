/* Solo recursos públicos enumerados. Nunca guardar HTML SSR, API o sesiones. */
const CACHE_PREFIX = 'var-casa-pwa-static-';
const CACHE_NAME = `${CACHE_PREFIX}v1.5-1`;
// Cloudflare sirve offline.html mediante la URL canónica /offline, sin redirigir.
const OFFLINE = '/offline';
const STATIC_FILES = new Map([
  [OFFLINE, 'text/html'],
  ['/icons/icon-192.png', 'image/png'],
  ['/icons/icon-512.png', 'image/png'],
  ['/icons/icon-maskable-512.png', 'image/png'],
  ['/icons/apple-touch-icon.png', 'image/png'],
]);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    for (const [path, type] of STATIC_FILES) {
      const url = new URL(path, self.location.origin).href;
      // Sin cookies, sin redirecciones a login y sin reutilizar HTTP obsoleto.
      const response = await fetch(url, { credentials: 'omit', redirect: 'error', cache: 'reload' });
      if (!response.ok || response.redirected || response.url !== url || response.headers.get('Content-Type')?.split(';')[0].trim() !== type) {
        throw new Error('Recurso público PWA no disponible.');
      }
      await cache.put(url, response);
    }
    // Sin skipWaiting: una actualización no reemplaza al worker de un formulario abierto.
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  // No respondWith, lectura de body ni reintentos para POST/PUT/PATCH/DELETE.
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (STATIC_FILES.has(url.pathname) && !url.search && !request.headers.has('Range')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return await cache.match(url.href) ?? fetch(request);
    })());
    return;
  }

  // Los bundles de Astro siguen la política HTTP estática existente; no Cache Storage.
  if (url.pathname.startsWith('/_astro/')) return;
  event.respondWith((async () => {
    try {
      return await fetch(request, { cache: 'no-store' });
    } catch (error) {
      // Solo navegación de documentos. API y fetch de ClientRouter fallan normalmente;
      // el router de Astro recurre a una navegación completa si no puede obtener HTML.
      const api = url.pathname === '/api' || url.pathname.startsWith('/api/');
      if (request.mode !== 'navigate' || api) throw error;
      const cache = await caches.open(CACHE_NAME);
      const offline = await cache.match(new URL(OFFLINE, self.location.origin).href);
      if (!offline) throw error;
      return new Response(offline.body, {
        status: 503,
        headers: {
          'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': "default-src 'none'; manifest-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        },
      });
    }
  })());
});
