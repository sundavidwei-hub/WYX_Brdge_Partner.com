/* WYX service worker — resilience without stale shells.
 *
 * Rule: HTML and RSC payloads are never served from cache. A cached shell from
 * an older build references asset hashes that no longer exist, which makes React
 * hydrate against mismatched markup and blank the page (#418). Only immutable
 * build assets and the offline company page are cached.
 */
const CACHE = "wyx-clinical-v3";
const OFFLINE_SHELL = "/wyx-company.html";
const CACHEABLE = /^\/(assets\/|favicon\.svg$|manifest\.webmanifest$|wyx-company\.html$)/;

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.add(OFFLINE_SHELL).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigations and RSC payloads: always from the network.
  const isNavigation = request.mode === "navigate";
  if (isNavigation || url.searchParams.has("_rsc")) {
    event.respondWith(
      fetch(request, { cache: "no-store" }).catch(() =>
        isNavigation
          ? caches.match(OFFLINE_SHELL).then(hit => hit || Response.error())
          : Response.error()
      )
    );
    return;
  }

  if (!CACHEABLE.test(url.pathname)) return;

  event.respondWith(
    fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => undefined);
      }
      return response;
    }).catch(() => caches.match(request).then(hit => hit || Response.error()))
  );
});
