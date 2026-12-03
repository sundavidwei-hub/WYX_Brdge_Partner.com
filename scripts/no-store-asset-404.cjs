'use strict';

// Preloaded by run-web.sh. Cloudflare caches a 404 for an /assets/* URL when a
// request lands during a deploy window. Because the asset is normally served with
// `immutable`, that negative entry survives hard refreshes and the platform never
// hydrates. This guard makes asset misses explicitly non-cacheable and keeps the
// /platform HTML fresh so a browser cannot keep an old snapshot of asset URLs.
const http = require('node:http');

function stripCacheHeaders(headers) {
  if (Array.isArray(headers)) {
    const out = [];
    for (let i = 0; i < headers.length; i += 2) {
      const name = String(headers[i]).toLowerCase();
      if (name === 'cache-control' || name === 'cdn-cache-control') continue;
      out.push(headers[i]);
      if (i + 1 < headers.length) out.push(headers[i + 1]);
    }
    return out;
  }
  if (headers && typeof headers === 'object') {
    const out = { ...headers };
    for (const key of Object.keys(out)) {
      const name = key.toLowerCase();
      if (name === 'cache-control' || name === 'cdn-cache-control') delete out[key];
    }
    return out;
  }
  return headers;
}

const originalWriteHead = http.ServerResponse.prototype.writeHead;

http.ServerResponse.prototype.writeHead = function patchedWriteHead(statusCode, ...args) {
  try {
    // Diagnostic marker: proves which origin actually produced a response.
    this.setHeader('X-WYX-Origin', 'mac-air');
    const url = (this.req && this.req.url) || '';
    const assetMiss = url.startsWith('/assets/') && (statusCode === 404 || statusCode === 410);
    const assetOk = url.startsWith('/assets/') && statusCode >= 200 && statusCode < 300;
    const platformHtml =
      (url === '/platform' || url.startsWith('/platform?')) && statusCode === 200;
    // The service worker must never be cached at the edge. A stale worker keeps
    // serving an old HTML shell after a deploy and blanks the platform.
    const workerScript = (url === '/sw.js' || url.startsWith('/sw.js?')) && statusCode === 200;
    if (workerScript) {
      this.setHeader('Cache-Control', 'no-store, max-age=0');
      this.setHeader('CDN-Cache-Control', 'no-store');
      const last = args.length - 1;
      if (last >= 0 && args[last] && typeof args[last] === 'object') {
        args[last] = stripCacheHeaders(args[last]);
      }
    }
    if (assetOk) {
      // Never let the edge cache a platform asset. A transient 404 cached under an
      // immutable URL survives hard refreshes and leaves the page blank. Browsers
      // still cache the bytes locally; only the CDN is told not to store them.
      this.setHeader('CDN-Cache-Control', 'no-store');
    }
    if (assetMiss || platformHtml) {
      this.setHeader('Cache-Control', 'no-store, max-age=0');
      if (assetMiss) this.setHeader('CDN-Cache-Control', 'no-store');
      const last = args.length - 1;
      if (last >= 0 && args[last] && typeof args[last] === 'object') {
        args[last] = stripCacheHeaders(args[last]);
      }
    }
  } catch {
    // A header guard must never break the response itself.
  }
  return originalWriteHead.call(this, statusCode, ...args);
};
