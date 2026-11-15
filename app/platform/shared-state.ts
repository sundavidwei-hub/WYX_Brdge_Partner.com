"use client";

/**
 * Cross-device shared review workspace.
 *
 * The platform stores all demonstration data in the browser. This module is the
 * bridge: it publishes a compact manifest (module keys plus a document index)
 * to the server and restores that manifest into another browser.
 *
 * Document bytes are deliberately NOT part of the restore. A real workspace can
 * hold >1 GB of PDFs; shipping all of it through the home tunnel on every page
 * load made reviews fail outright. Instead the manifest arrives in seconds and
 * each document is fetched from the server only when someone opens it. The
 * resolver below is registered into the eTMF filesystem so an ordinary
 * open / download / content-search transparently pulls the missing bytes.
 *
 * The module keys are written to BOTH storage namespaces. Staff sessions read
 * raw `wyx-*` keys; CRC / CRA demo sessions read `wyxdemo::wyx-*` keys from a
 * separate sandboxed view. Writing only one of them used to make the published
 * workspace invisible to CRA reviewers.
 *
 * This is a demonstration convenience, not a regulated record: the snapshot is
 * a single replaceable server file, with no per-user attribution, no conflict
 * resolution and no tamper evidence.
 */

import { DEMO_SANDBOX_PREFIX, rawLocalStorage, readPlatformSession } from "./platform-access";

export type SharedBlobDescriptor = { key: string; id: string; mime: string; size: number };

export type SharedWorkspace = {
  format: "wyx-shared-workspace/2";
  publishedAt: string;
  publishedBy: string;
  reviewCode: string;
  tier: "staff" | "demo";
  keys: Record<string, string>;
  blobs: SharedBlobDescriptor[];
  counts: {
    keys: number;
    blobs: number;
    activity: number;
    files: number;
    bytes: number;
    requested: number;
    pending: number;
  };
};

export type SharedMetadata = {
  published: boolean;
  publishedAt?: string;
  publishedBy?: string;
  counts?: SharedWorkspace["counts"];
};

export type PublishResult = SharedMetadata & {
  ok: true;
  reviewCode: string;
  available: string[];
  pending: number;
};

export type PublishProgress = { done: number; total: number; label: string };

export type PublishOptions = {
  /** Per-run upload budget. Publishing is resumable: another run continues. */
  maxUploadBytes?: number;
  onProgress?: (progress: PublishProgress) => void;
};

const SKIP_KEYS = new Set(["wyx-platform-session-v1"]);
const APPLIED_KEY = "wyxSharedReviewApplied";
const APPLIED_STORAGE_KEY = "wyxSharedAppliedAt";
const PUBLISHER_KEY = "wyxSharedPublisher";
const CODE_KEY = "wyxSharedReviewCode";
const MAX_BLOB_BYTES = 60 * 1024 * 1024;
const DEFAULT_UPLOAD_BUDGET = 256 * 1024 * 1024;

/** eTMF IndexedDB names are scoped by access tier. */
export type EtmfScope = "staff" | "demo";

function currentTier(): EtmfScope {
  return readPlatformSession()?.tier === "demo" ? "demo" : "staff";
}

function openFilesDb(scope: EtmfScope): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`wyx-etmf-${scope}`, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("eTMF file store is blocked by another tab"));
  });
}

function readBlob(db: IDBDatabase, key: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      const request = db.transaction("files", "readonly").objectStore("files").get(key);
      request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function listBlobs(db: IDBDatabase): Promise<SharedBlobDescriptor[]> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("files", "readonly");
    const store = transaction.objectStore("files");
    const keysRequest = store.getAllKeys();
    const valuesRequest = store.getAll();
    transaction.oncomplete = () => {
      const keys = keysRequest.result as IDBValidKey[];
      const values = valuesRequest.result as Blob[];
      resolve(
        keys
          .map((key, index) => ({ key: String(key), blob: values[index] }))
          .filter((item) => item.blob instanceof Blob && item.key.length <= 120)
          .map(({ key, blob }) => ({ key, id: "", mime: blob.type || "application/octet-stream", size: blob.size })),
      );
    };
    transaction.onerror = () => reject(transaction.error);
  });
}

function writeBlob(db: IDBDatabase, key: string, blob: Blob): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction("files", "readwrite");
      transaction.objectStore("files").put(blob, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    } catch (error) {
      reject(error);
    }
  });
}

function collectKeys(): Record<string, string> {
  const store = window.localStorage;
  const keys: Record<string, string> = {};
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (!key || !key.startsWith("wyx-") || key.startsWith(DEMO_SANDBOX_PREFIX) || SKIP_KEYS.has(key)) continue;
    const value = store.getItem(key);
    if (value !== null) keys[key] = value;
  }
  return keys;
}

/**
 * Publish the workspace. The manifest is sent first so metadata is live within
 * seconds; documents then upload one by one. Only documents missing on the
 * server are sent, so a very large library can be published over several runs.
 */
export async function publishSharedWorkspace(
  password: string,
  options: PublishOptions = {},
): Promise<PublishResult> {
  const tier = currentTier();
  const keys = collectKeys();
  const db = await openFilesDb(tier);
  let descriptors: SharedBlobDescriptor[] = [];
  try {
    descriptors = await listBlobs(db);
  } catch {
    descriptors = [];
  }

  const manifestResponse = await fetch("/api/shared-state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin", password, tier, keys, blobs: descriptors }),
    cache: "no-store",
  });
  const result = (await manifestResponse.json().catch(() => ({}))) as PublishResult & { error?: string };
  if (!manifestResponse.ok || !result.ok) {
    db.close();
    throw new Error(result.error || `Publish failed (HTTP ${manifestResponse.status}).`);
  }
  // This browser is the source of truth. Never auto-overwrite it with a
  // published snapshot on a later visit.
  try { rawLocalStorage()?.setItem(PUBLISHER_KEY, "1"); } catch { /* non-fatal */ }

  const available = new Set(result.available || []);
  const missing = descriptors.filter((item) => !available.has(item.key));
  const budget = options.maxUploadBytes ?? DEFAULT_UPLOAD_BUDGET;
  let uploaded = 0;
  let spent = 0;

  for (let index = 0; index < missing.length; index += 1) {
    const descriptor = missing[index];
    options.onProgress?.({ done: index, total: missing.length, label: `Publishing documents ${index + 1}/${missing.length}` });
    if (descriptor.size > MAX_BLOB_BYTES) continue;
    if (spent + descriptor.size > budget) break;
    const blob = await readBlob(db, descriptor.key);
    if (!blob) continue;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const response = await fetch(
      `/api/shared-state?upload=${encodeURIComponent(descriptor.key)}&mime=${encodeURIComponent(descriptor.mime || "application/octet-stream")}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "x-wyx-admin-password": password },
        body: bytes,
        cache: "no-store",
      },
    );
    if (!response.ok) continue;
    uploaded += 1;
    spent += bytes.length;
  }
  db.close();
  options.onProgress?.({ done: missing.length, total: missing.length, label: "Workspace published" });

  return {
    ...result,
    pending: Math.max(0, (result.pending || 0) - uploaded),
    // Surface the extra detail without changing the server's own counts.
    counts: result.counts ? { ...result.counts, blobs: (result.counts.blobs || 0) + uploaded } : result.counts,
  } as PublishResult;
}

export async function fetchSharedMetadata(): Promise<SharedMetadata> {
  const response = await fetch("/api/shared-state", { cache: "no-store" });
  if (!response.ok) throw new Error("Unable to reach the shared workspace service.");
  return (await response.json()) as SharedMetadata;
}

export async function fetchSharedWorkspace(code: string): Promise<SharedWorkspace> {
  const response = await fetch(`/api/shared-state?code=${encodeURIComponent(code)}`, { cache: "no-store" });
  const result = (await response.json().catch(() => ({}))) as SharedWorkspace & { error?: string };
  if (!response.ok || result.format !== "wyx-shared-workspace/2") {
    throw new Error(result.error || "This review link is invalid or the published workspace needs to be refreshed.");
  }
  return result;
}

/**
 * Restore module keys instantly. Both storage namespaces are written so the
 * same workspace appears for staff and for CRC / CRA demonstration accounts.
 * Document bytes are intentionally left to the on-demand resolver.
 */
export async function applySharedWorkspace(workspace: SharedWorkspace): Promise<void> {
  const store = rawLocalStorage();
  if (!store) throw new Error("Browser storage is unavailable.");

  const incoming = new Set(Object.keys(workspace.keys));
  const stale: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (!key) continue;
    const isCompany = key.startsWith("wyx-") && !SKIP_KEYS.has(key);
    const isDemo = key.startsWith(DEMO_SANDBOX_PREFIX + "wyx-") && !SKIP_KEYS.has(key.slice(DEMO_SANDBOX_PREFIX.length));
    if ((isCompany || isDemo) && !incoming.has(isDemo ? key.slice(DEMO_SANDBOX_PREFIX.length) : key)) stale.push(key);
  }
  stale.forEach((key) => store.removeItem(key));

  for (const [key, value] of Object.entries(workspace.keys)) {
    store.setItem(key, value);
    store.setItem(DEMO_SANDBOX_PREFIX + key, value);
  }
  store.setItem(APPLIED_STORAGE_KEY, workspace.publishedAt);
  store.setItem(DEMO_SANDBOX_PREFIX + APPLIED_STORAGE_KEY, workspace.publishedAt);

  try {
    sessionStorage.setItem(APPLIED_KEY, workspace.publishedAt);
  } catch { /* non-fatal */ }
  rememberReviewCode(workspace.reviewCode);
  missingKeys.clear();
}

/** Has this browser already restored a published workspace at least once? */
export function hasRestoredWorkspace(): boolean {
  const store = rawLocalStorage();
  if (!store) return false;
  return Boolean(store.getItem(APPLIED_STORAGE_KEY) || store.getItem(DEMO_SANDBOX_PREFIX + APPLIED_STORAGE_KEY));
}

/** Does this browser already hold an eTMF tree of its own (i.e. is it the publisher)? */
export function hasLocalWorkspace(): boolean {
  const store = rawLocalStorage();
  if (!store) return false;
  return Boolean(
    store.getItem("wyx-etmf-tree-v3") ||
    store.getItem(DEMO_SANDBOX_PREFIX + "wyx-etmf-tree-v3"),
  );
}

/** The browser that published a workspace must not restore over its own edits. */
export function isPublisherBrowser(): boolean {
  try {
    return rawLocalStorage()?.getItem(PUBLISHER_KEY) === "1";
  } catch {
    return false;
  }
}

// ---- On-demand document fetch ------------------------------------------------

const missingKeys = new Set<string>();
const inFlight = new Map<string, Promise<Blob | null>>();

/**
 * Direct, navigable URL for a published document. The eTMF reader and the
 * "Open full screen" link use this so the browser streams the PDF instead of
 * blocking on a full JavaScript fetch through the home tunnel.
 */
export function sharedBlobUrl(key: string): string | null {
  const code = currentReviewCode();
  if (!code) return null;
  // The `.pdf` path is cacheable at the CDN edge; `/api/*` is not. The server
  // validates the review code before serving the document.
  return `/shared-doc.pdf?code=${encodeURIComponent(code)}&key=${encodeURIComponent(key)}`;
}

/** Blob resolver used by the eTMF filesystem when a payload is not local. */
export async function ensureSharedBlob(scope: EtmfScope, key: string): Promise<Blob | null> {
  const cacheKey = `${scope}:${key}`;
  if (missingKeys.has(cacheKey)) return null;
  const active = inFlight.get(cacheKey);
  if (active) return active;

  const task = (async (): Promise<Blob | null> => {
    const db = await openFilesDb(scope);
    try {
      const local = await readBlob(db, key);
      if (local) return local;
      const code = currentReviewCode();
      if (!code) {
        missingKeys.add(cacheKey);
        return null;
      }
      // A tunnel hiccup (502/504) or a dropped connection is transient. Only a
      // definitive 404 means "not published" — never cache a network failure
      // for the rest of the session, or the document stays dead until reload.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const response = await fetch(
            `/api/shared-state?code=${encodeURIComponent(code)}&blob=${encodeURIComponent(key)}`,
            { cache: "force-cache" },
          );
          if (response.status === 404) {
            missingKeys.add(cacheKey);
            return null;
          }
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          if (!blob.size) {
            missingKeys.add(cacheKey);
            return null;
          }
          await writeBlob(db, key, blob).catch(() => undefined);
          return blob;
        } catch {
          if (attempt === 1) return null;
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      }
      return null;
    } finally {
      db.close();
      inFlight.delete(cacheKey);
    }
  })();
  inFlight.set(cacheKey, task);
  return task;
}

export function publishedBlobKeys(workspace: SharedWorkspace | null): string[] {
  return workspace?.blobs.map((item) => item.key) || [];
}

// ---- Review code helpers -----------------------------------------------------

export function reviewCodeFromUrl(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("review") || "";
}

export function reviewUrl(code: string): string {
  return `${window.location.origin}/platform?review=${encodeURIComponent(code)}`;
}

export function rememberReviewCode(code: string): void {
  try {
    const store = rawLocalStorage();
    if (!store) return;
    store.setItem(CODE_KEY, code);
    store.setItem(DEMO_SANDBOX_PREFIX + CODE_KEY, code);
  } catch { /* non-fatal */ }
}

export function storedReviewCode(): string {
  try {
    return rawLocalStorage()?.getItem(CODE_KEY) || "";
  } catch {
    return "";
  }
}

export function currentReviewCode(): string {
  return reviewCodeFromUrl() || storedReviewCode();
}

export function sharedReviewAppliedAt(): string {
  const store = rawLocalStorage();
  if (store) {
    const value = store.getItem(APPLIED_STORAGE_KEY);
    if (value) return value;
  }
  try {
    return sessionStorage.getItem(APPLIED_KEY) || "";
  } catch {
    return "";
  }
}

export function clearReviewParam(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete("review");
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

export function formatSharedBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
