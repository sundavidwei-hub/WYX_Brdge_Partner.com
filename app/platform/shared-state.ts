"use client";

/**
 * Cross-device shared review workspace.
 *
 * The platform stores all demonstration data in the browser. This module is the
 * bridge: it collects the complete browser workspace (every `wyx-*` key plus
 * the eTMF file payloads held in IndexedDB), publishes it to the server, and
 * restores it into another browser from a private review link.
 *
 * This is a demonstration convenience, not a regulated record: the snapshot is
 * a single replaceable JSON file, it has no per-user attribution, no conflict
 * resolution and no tamper evidence. Production use requires server-side
 * persistence, authentication and an append-only audit trail.
 */

import { rawLocalStorage, readPlatformSession } from "./platform-access";

export type SharedBlob = { key: string; data: string; mime: string };

export type SharedSnapshot = {
  tier: "staff" | "demo";
  keys: Record<string, string>;
  blobs: SharedBlob[];
};

export type SharedWorkspace = SharedSnapshot & {
  format: "wyx-shared-workspace/1";
  publishedAt: string;
  publishedBy: string;
  reviewCode: string;
  counts: { keys: number; blobs: number; activity: number; files: number; bytes: number };
};

export type SharedMetadata = {
  published: boolean;
  publishedAt?: string;
  publishedBy?: string;
  counts?: SharedWorkspace["counts"];
};

export type PublishResult = SharedMetadata & { ok: true; reviewCode: string };

const SKIP_KEYS = new Set(["wyx-platform-session-v1"]);
const APPLIED_KEY = "wyxSharedReviewApplied";
const CODE_KEY = "wyxSharedReviewCode";
const MAX_BLOB_BYTES = 40 * 1024 * 1024;
const MAX_TOTAL_BYTES = 88 * 1024 * 1024;

function currentTier(): "staff" | "demo" {
  return readPlatformSession()?.tier === "demo" ? "demo" : "staff";
}

function blobToBase64(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  });
}

function base64ToBlob(data: string, mime: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mime || "application/octet-stream" });
}

function openFilesDb(tier: "staff" | "demo"): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`wyx-etmf-${tier}`, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("eTMF file store is blocked by another tab"));
  });
}

function getAll(db: IDBDatabase): Promise<{ key: string; blob: Blob }[]> {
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
          .filter((item) => item.blob instanceof Blob),
      );
    };
    transaction.onerror = () => reject(transaction.error);
  });
}

function replaceAll(db: IDBDatabase, blobs: SharedBlob[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("files", "readwrite");
    const store = transaction.objectStore("files");
    store.clear();
    for (const item of blobs) store.put(base64ToBlob(item.data, item.mime), item.key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** Collect every `wyx-*` key and every eTMF payload from this browser. */
export async function collectSharedSnapshot(): Promise<SharedSnapshot> {
  const tier = currentTier();
  const store = window.localStorage;
  const keys: Record<string, string> = {};
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (!key || !key.startsWith("wyx-") || key.startsWith("wyxdemo::") || SKIP_KEYS.has(key)) continue;
    const value = store.getItem(key);
    if (value !== null) keys[key] = value;
  }

  const blobs: SharedBlob[] = [];
  let total = JSON.stringify(keys).length;
  try {
    const db = await openFilesDb(tier);
    const records = await getAll(db);
    db.close();
    for (const record of records) {
      if (record.blob.size > MAX_BLOB_BYTES) continue;
      const data = await blobToBase64(record.blob);
      if (total + data.length > MAX_TOTAL_BYTES) continue;
      total += data.length;
      blobs.push({ key: record.key, data, mime: record.blob.type });
    }
  } catch {
    // A browser without IndexedDB can still publish the metadata-only workspace.
  }
  return { tier, keys, blobs };
}

export async function publishSharedWorkspace(
  snapshot: SharedSnapshot,
  password: string,
): Promise<PublishResult> {
  const response = await fetch("/api/shared-state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin", password, ...snapshot }),
    cache: "no-store",
  });
  const result = (await response.json().catch(() => ({}))) as PublishResult & { error?: string };
  if (!response.ok || !result.ok) throw new Error(result.error || `Publish failed (HTTP ${response.status}).`);
  return result;
}

export async function fetchSharedMetadata(): Promise<SharedMetadata> {
  const response = await fetch("/api/shared-state", { cache: "no-store" });
  if (!response.ok) throw new Error("Unable to reach the shared workspace service.");
  return (await response.json()) as SharedMetadata;
}

export async function fetchSharedWorkspace(code: string): Promise<SharedWorkspace> {
  const response = await fetch(`/api/shared-state?code=${encodeURIComponent(code)}`, { cache: "no-store" });
  const result = (await response.json().catch(() => ({}))) as SharedWorkspace & { error?: string };
  if (!response.ok || result.format !== "wyx-shared-workspace/1") {
    throw new Error(result.error || "This review link is invalid or expired.");
  }
  return result;
}

/** Replace this browser's workspace with the published one. Caller reloads after. */
export async function applySharedWorkspace(workspace: SharedWorkspace): Promise<void> {
  if (workspace.tier !== "staff") throw new Error("Only company workspaces can be restored.");
  const store = rawLocalStorage();
  if (!store) throw new Error("Browser storage is unavailable.");

  for (let index = store.length - 1; index >= 0; index -= 1) {
    const key = store.key(index);
    if (key && key.startsWith("wyx-") && !SKIP_KEYS.has(key) && !(key in workspace.keys)) {
      store.removeItem(key);
    }
  }
  for (const [key, value] of Object.entries(workspace.keys)) store.setItem(key, value);

  const db = await openFilesDb("staff");
  try {
    await replaceAll(db, workspace.blobs);
  } finally {
    db.close();
  }
  try {
    sessionStorage.setItem(APPLIED_KEY, workspace.publishedAt);
  } catch {
    // Reload still works; the guard simply cannot be remembered.
  }
}

export function reviewCodeFromUrl(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("review") || "";
}

export function reviewUrl(code: string): string {
  return `${window.location.origin}/platform?review=${encodeURIComponent(code)}`;
}

/** The issuing browser keeps the code locally so a page refresh still shows the link. */
export function rememberReviewCode(code: string): void {
  try {
    localStorage.setItem(CODE_KEY, code);
  } catch { /* non-fatal */ }
}

export function storedReviewCode(): string {
  try {
    return localStorage.getItem(CODE_KEY) || "";
  } catch {
    return "";
  }
}

export function currentReviewCode(): string {
  return reviewCodeFromUrl() || storedReviewCode();
}

export function sharedReviewAppliedAt(): string {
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
