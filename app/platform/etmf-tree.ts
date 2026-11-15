"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import { sopLabel, sopSections } from "./sop-library";
import { recordActivity } from "./activity-log";

/**
 * eTMF folder model.
 *
 * The tree is a flat list of nodes with a `parentId`, the same shape a file
 * manager uses: folders own children, files own a payload. Metadata lives in
 * localStorage (so the demonstration sandbox shim isolates it like every other
 * `wyx-*` key); uploaded payloads live in IndexedDB, which is why the database
 * name is scoped by access tier rather than shared between demo and staff.
 */

export type EtmfEntryKind = "folder" | "file";

export type EtmfEntry = {
  id: string;
  kind: EtmfEntryKind;
  name: string;
  parentId: string | null;
  note?: string;
  /** Friendlier display text for library documents (filename stays in `name`). */
  label?: string;
  href?: string;
  mime?: string;
  size?: number;
  storageKey?: string;
  /** True when the payload only survives this browser session (no IndexedDB). */
  volatile?: boolean;
  /**
   * Set by the published workspace repair when the original bytes could not be
   * recovered on the host. Metadata stays visible, but there is no document to
   * open; the UI says so instead of presenting a dead link.
   */
  unavailable?: boolean;
  source: "library" | "upload";
  /** Controlled structure: cannot be deleted or moved. */
  system?: boolean;
  /** Administrator-only: hidden from every non-admin role. */
  restricted?: boolean;
  /** Explicit sibling order; unset entries sort after seeded ones. */
  order?: number;
  createdAt: string;
  createdBy: string;
};

export type EtmfClipboard = { mode: "copy" | "cut"; id: string };
export type EtmfScope = "demo" | "staff";

const TREE_KEY = "wyx-etmf-tree-v3";
const SEEDED_AT = "2026-01-01T00:00:00.000Z";
export const ROOT_ORDER = ["wyx", "trial-specific", "master-document", "advanced"];

export const displayName = (entry: EtmfEntry) => entry.label || entry.name;

/**
 * "The same file" — identical name (case-insensitive), byte size, MIME type and
 * source. Used by every copy path so a folder can only ever hold one copy of a
 * document; the caller is told which files were refused instead of duplicating.
 */
export const sameDocument = (a: EtmfEntry, b: EtmfEntry) =>
  displayName(a).trim().toLowerCase() === displayName(b).trim().toLowerCase() &&
  (a.size ?? -1) === (b.size ?? -1) &&
  (a.mime ?? "") === (b.mime ?? "") &&
  (a.href ?? "") === (b.href ?? "");

/** Result of a dry-run copy: what would be created and which files already exist. */
export type EtmfCopyPreview = {
  /** Documents already present in the destination — these will NOT be copied. */
  duplicates: EtmfEntry[];
  /** Documents that would be copied. */
  toCopy: number;
  /** Folders that would be created (same-named folders are merged instead). */
  folders: number;
  /** Documents in the source selection, duplicates included. */
  totalDocs: number;
};

export const extensionOf = (entry: EtmfEntry) =>
  entry.kind === "file" && entry.name.includes(".")
    ? entry.name.slice(entry.name.lastIndexOf(".") + 1).toUpperCase().slice(0, 4)
    : "FILE";

const folder = (
  id: string,
  name: string,
  parentId: string | null,
  note: string,
  order: number,
  system = true,
  restricted = false,
): EtmfEntry => ({
  id,
  kind: "folder",
  name,
  parentId,
  note,
  order,
  source: "library",
  system,
  restricted,
  createdAt: SEEDED_AT,
  createdBy: "WYX",
});

const libraryFile = (section: string, file: string, index: number): EtmfEntry => ({
  id: `wyx-sop-${section.toLowerCase()}-${String(index + 1).padStart(2, "0")}`,
  kind: "file",
  name: file,
  label: sopLabel(file),
  parentId: `wyx-sop-${section.toLowerCase()}`,
  href: `/docs/SOP/${section}/${file}`,
  mime: "application/pdf",
  source: "library",
  createdAt: SEEDED_AT,
  createdBy: "WYX",
});

export function seedEntries(): EtmfEntry[] {
  const entries: EtmfEntry[] = [
    folder("wyx", "WYX", null, "Company-controlled quality system", 1),
    folder("wyx-training", "Training Material", "wyx", "Training decks, job aids and competency records", 1),
    folder("wyx-sop", "SOP", "wyx", "Controlled standard operating procedures", 2),
  ];
  sopSections.forEach((section, index) => {
    entries.push(folder(`wyx-sop-${section.code.toLowerCase()}`, section.code, "wyx-sop", section.name, index + 1));
    section.files.forEach((file, index) => entries.push(libraryFile(section.code, file, index)));
  });
  entries.push(
    folder("trial-specific", "Trial specific", null, "Documents filed against a single study, site or subject", 2),
    folder("master-document", "Master Document", null, "Master and template documents shared across studies", 3, true, true),
    folder("advanced", "Advanced", null, "Reference sets: validation, migration and system evidence", 4, true, true),
  );
  return entries;
}

export const entryById = (entries: EtmfEntry[], id: string) => entries.find(entry => entry.id === id);

export const childrenOf = (entries: EtmfEntry[], parentId: string | null) =>
  entries
    .filter(entry => entry.parentId === parentId)
    .sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === "folder" ? -1 : 1;
      const leftOrder = typeof left.order === "number" ? left.order : 999;
      const rightOrder = typeof right.order === "number" ? right.order : 999;
      if (leftOrder !== rightOrder) return leftOrder - rightOrder;
      return displayName(left).localeCompare(displayName(right), "en");
    });

/**
 * Entries a role is allowed to see. Administrators see the full tree, including
 * the `restricted` root folders (Master Document, Advanced). Every other role
 * loses those roots and everything nested beneath them, so the documents are
 * never rendered, counted or reachable for non-admins.
 */
export const computeVisibleEntries = (entries: EtmfEntry[], canManage: boolean): EtmfEntry[] => {
  if (canManage) return entries;
  const blocked = new Set<string>();
  entries.forEach(entry => {
    if (entry.parentId === null && entry.restricted) blocked.add(entry.id);
  });
  let changed = true;
  while (changed) {
    changed = false;
    for (const entry of entries) {
      if (entry.parentId && blocked.has(entry.parentId) && !blocked.has(entry.id)) {
        blocked.add(entry.id);
        changed = true;
      }
    }
  }
  return entries.filter(entry => !blocked.has(entry.id));
};

export const pathOf = (entries: EtmfEntry[], id: string): EtmfEntry[] => {
  const chain: EtmfEntry[] = [];
  let cursor = entryById(entries, id);
  const guard = new Set<string>();
  while (cursor && !guard.has(cursor.id)) {
    guard.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? entryById(entries, cursor.parentId) : undefined;
  }
  return chain;
};

export const descendantIds = (entries: EtmfEntry[], id: string): string[] => {
  const collected: string[] = [];
  const walk = (parentId: string) => {
    entries
      .filter(entry => entry.parentId === parentId)
      .forEach(entry => {
        collected.push(entry.id);
        if (entry.kind === "folder") walk(entry.id);
      });
  };
  walk(id);
  return collected;
};

export const fileCountIn = (entries: EtmfEntry[], id: string) => {
  const scope = new Set([id, ...descendantIds(entries, id)]);
  return entries.reduce(
    (total, entry) => (entry.kind === "file" && entry.parentId && scope.has(entry.parentId) ? total + 1 : total),
    0,
  );
};

/** True when `candidateId` is `ancestorId` or sits underneath it. */
export const isWithin = (entries: EtmfEntry[], candidateId: string, ancestorId: string) => {
  if (candidateId === ancestorId) return true;
  return descendantIds(entries, ancestorId).includes(candidateId);
};

export function uniqueName(entries: EtmfEntry[], parentId: string | null, desired: string, ignoreId?: string) {
  const taken = new Set(
    entries
      .filter(entry => entry.parentId === parentId && entry.id !== ignoreId)
      .map(entry => entry.name.toLowerCase()),
  );
  if (!taken.has(desired.toLowerCase())) return desired;
  const dot = desired.lastIndexOf(".");
  const base = dot > 0 ? desired.slice(0, dot) : desired;
  const suffix = dot > 0 ? desired.slice(dot) : "";
  for (let index = 2; index < 500; index += 1) {
    const candidate = `${base} (${index})${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return desired;
}

const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/* ------------------------------------------------------------------ */
/* Metadata persistence                                                */
/* ------------------------------------------------------------------ */

const isEntry = (value: unknown): value is EtmfEntry => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<EtmfEntry>;
  return (
    typeof candidate.id === "string" &&
    (candidate.kind === "folder" || candidate.kind === "file") &&
    typeof candidate.name === "string" &&
    (candidate.parentId === null || typeof candidate.parentId === "string")
  );
};

export function loadTree(): EtmfEntry[] {
  if (typeof window === "undefined") return seedEntries();
  try {
    const raw = window.localStorage.getItem(TREE_KEY);
    if (!raw) return seedEntries();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return seedEntries();
    const entries = parsed.filter(isEntry);
    if (!entries.some(entry => entry.kind === "folder" && entry.parentId === null)) return seedEntries();
    // Trees saved before the explicit ordering landed get their seed order back.
    const seededOrder = new Map(seedEntries().map(entry => [entry.id, entry.order]));
    return entries.map(entry => {
      const order = seededOrder.get(entry.id);
      return entry.order === undefined && order !== undefined ? { ...entry, order } : entry;
    });
  } catch {
    return seedEntries();
  }
}

const saveTree = (entries: EtmfEntry[]) => {
  try {
    window.localStorage.setItem(TREE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
};

/* ------------------------------------------------------------------ */
/* Payload storage (IndexedDB per access tier, session fallback)       */
/* ------------------------------------------------------------------ */

const DB_VERSION = 1;
const dbPromises = new Map<string, Promise<IDBDatabase | null>>();
const sessionBlobs = new Map<string, Blob>();
const urlCache = new Map<string, string>();

function openDb(scope: EtmfScope): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  const cached = dbPromises.get(scope);
  if (cached) return cached;
  const promise = new Promise<IDBDatabase | null>(resolve => {
    try {
      const request = indexedDB.open(`wyx-etmf-${scope}`, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  dbPromises.set(scope, promise);
  return promise;
}

async function putBlob(scope: EtmfScope, key: string, blob: Blob): Promise<boolean> {
  const db = await openDb(scope);
  if (!db) {
    sessionBlobs.set(key, blob);
    return false;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("files", "readwrite");
      transaction.objectStore("files").put(blob, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    return true;
  } catch {
    sessionBlobs.set(key, blob);
    return false;
  }
}

/**
 * Optional remote payload resolver. A reviewer's browser holds only the
 * published workspace metadata; document bytes are pulled from the shared
 * workspace service when a file is opened, downloaded or content-searched.
 * Registered by the platform shell — the filesystem stays storage-agnostic.
 */
export type RemoteBlobResolver = (scope: EtmfScope, key: string) => Promise<Blob | null>;
/**
 * Builds a directly navigable URL for a published document. Reviewers use this
 * for the inline reader and "Open full screen": the browser can stream the PDF
 * progressively instead of waiting for a full JS fetch of a 40 MB file.
 */
export type RemoteBlobUrlBuilder = (key: string) => string | null;
let remoteBlobResolver: RemoteBlobResolver | null = null;
let remoteBlobUrl: RemoteBlobUrlBuilder | null = null;
export function registerRemoteBlobResolver(
  resolver: RemoteBlobResolver | null,
  urlBuilder: RemoteBlobUrlBuilder | null = null,
): void {
  remoteBlobResolver = resolver;
  remoteBlobUrl = urlBuilder;
}

/** Bytes held by this browser only — no network fetch. */
async function getLocalBlob(scope: EtmfScope, key: string): Promise<Blob | null> {
  const db = await openDb(scope);
  if (db) {
    try {
      const record = await new Promise<Blob | null>((resolve, reject) => {
        const transaction = db.transaction("files", "readonly");
        const request = transaction.objectStore("files").get(key);
        request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
        request.onerror = () => reject(request.error);
      });
      if (record) return record;
    } catch {
      // fall through to the session store
    }
  }
  return sessionBlobs.get(key) ?? null;
}

async function getBlob(scope: EtmfScope, key: string): Promise<Blob | null> {
  const local = await getLocalBlob(scope, key);
  if (local) return local;
  if (remoteBlobResolver) {
    try {
      const remote = await remoteBlobResolver(scope, key);
      if (remote) return remote;
    } catch {
      // A missing or unreachable document is simply not available in this view.
    }
  }
  return null;
}

async function deleteBlob(scope: EtmfScope, key: string) {
  const cached = urlCache.get(`${scope}:${key}`);
  if (cached) {
    URL.revokeObjectURL(cached);
    urlCache.delete(`${scope}:${key}`);
  }
  sessionBlobs.delete(key);
  const db = await openDb(scope);
  if (!db) return;
  try {
    const transaction = db.transaction("files", "readwrite");
    transaction.objectStore("files").delete(key);
  } catch {
    // deleting a missing payload is not an error worth surfacing
  }
}

/* ------------------------------------------------------------------ */
/* Hook                                                                */
/* ------------------------------------------------------------------ */

export type EtmfFs = {
  entries: EtmfEntry[];
  /** Entries the current role may see (restricted roots hidden for non-admins). */
  visibleEntries: EtmfEntry[];
  currentId: string;
  currentFolder: EtmfEntry;
  selectedId: string;
  /** Access tier for the active session; used to read the correct blob store. */
  scope: EtmfScope;
  clipboard: EtmfClipboard | null;
  expanded: Record<string, boolean>;
  dragOverId: string;
  notice: string;
  menu: { x: number; y: number; id: string } | null;
  canManage: boolean;
  setSelectedId: (id: string) => void;
  setDragOverId: (id: string) => void;
  openMenu: (x: number, y: number, id: string) => void;
  closeMenu: () => void;
  flash: (message: string) => void;
  toggleFolder: (id: string) => void;
  openFolder: (id: string) => void;
  createFolder: (name: string, parentId?: string) => boolean;
  renameEntry: (id: string, name: string) => boolean;
  removeEntry: (id: string) => boolean;
  moveTo: (id: string, targetId: string) => boolean;
  copyTo: (id: string, targetId: string) => Promise<boolean>;
  /** Dry run: what a copy would create, and which documents already exist there. */
  previewCopy: (id: string, targetId: string) => EtmfCopyPreview;
  copySelection: (id?: string) => void;
  cutSelection: (id?: string) => void;
  paste: (targetId?: string) => Promise<void>;
  uploadFiles: (files: File[], targetId?: string) => Promise<void>;
  dropOn: (event: DragEvent<HTMLElement>, targetId: string) => void;
  resolveUrl: (entry: EtmfEntry) => Promise<string | null>;
  download: (id: string) => Promise<void>;
  resetLibrary: () => void;
};

/**
 * Read the raw payload Blob for an entry, whether it is a controlled library
 * document (served from `href`) or an uploaded file (IndexedDB / session store).
 * The eTMF search uses this to inspect file contents; it never returns an
 * object URL, so callers own the bytes and there is no URL to revoke.
 */
export async function readEntryBlob(entry: EtmfEntry, scope: EtmfScope): Promise<Blob | null> {
  // A published storageKey is the authoritative copy: it is immutable, carries
  // the correct MIME type and works on a reviewer's device. Static hrefs are
  // only a fallback for older workspace snapshots.
  const key = entry.storageKey || entry.id;
  const stored = await getBlob(scope, key);
  if (stored) return stored;
  if (entry.href) {
    try {
      const response = await fetch(entry.href);
      if (response.ok) return await response.blob();
    } catch {
      // fall through to null
    }
  }
  return null;
}

export function useEtmfFileSystem(options: {
  canManage: boolean;
  actor: string;
  scope: EtmfScope;
}): EtmfFs {
  const { canManage, actor, scope } = options;
  const [entries, setEntries] = useState<EtmfEntry[]>(() => loadTree());
  const [currentId, setCurrentId] = useState("wyx");
  const [selectedId, setSelectedId] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ wyx: true, "wyx-sop": false });
  const [clipboard, setClipboard] = useState<EtmfClipboard | null>(null);
  const [dragOverId, setDragOverId] = useState("");
  const [notice, setNotice] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstRender = useRef(true);

  const visibleEntries = useMemo(() => computeVisibleEntries(entries, canManage), [entries, canManage]);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    saveTree(entries);
  }, [entries]);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  const flash = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 5000);
  }, []);

  const currentFolder = useMemo(() => {
    const entry = entryById(entries, currentId);
    if (entry && entry.kind === "folder") return entry;
    return entryById(entries, "wyx") || entries.find(item => item.kind === "folder" && item.parentId === null)!;
  }, [entries, currentId]);

  const deny = useCallback(() => {
    flash("Only the administrator credential can change the eTMF.");
    return false;
  }, [flash]);

  const openFolder = useCallback((id: string) => {
    const target = entryById(entries, id);
    if (!target || target.kind !== "folder") return;
    setCurrentId(id);
    setSelectedId("");
    setMenu(null);
    setExpanded(previous => {
      const next = { ...previous, [id]: true };
      pathOf(entries, id).forEach(node => {
        if (node.kind === "folder") next[node.id] = true;
      });
      return next;
    });
  }, [entries]);

  const toggleFolder = useCallback((id: string) => {
    setExpanded(previous => ({ ...previous, [id]: !previous[id] }));
  }, []);

  const createFolder = useCallback((name: string, parentId?: string) => {
    if (!canManage) return deny();
    const clean = name.trim().replace(/[\\/]/g, "-");
    if (!clean) {
      flash("A folder name is required.");
      return false;
    }
    const requested = parentId ? entryById(entries, parentId) : undefined;
    const parent = requested && requested.kind === "folder" ? requested : currentFolder;
    const id = newId("folder");
    const finalName = uniqueName(entries, parent.id, clean);
    setEntries(previous => [
      ...previous,
      {
        id,
        kind: "folder",
        name: finalName,
        parentId: parent.id,
        source: "upload",
        createdAt: new Date().toISOString(),
        createdBy: actor,
      },
    ]);
    setExpanded(previous => ({ ...previous, [parent.id]: true }));
    setSelectedId(id);
    flash(`Created folder "${finalName}" in ${parent.name}.`);
    recordActivity({database:"eTMF",action:"Created folder",detail:`"${finalName}" in ${parent.name}`});
    return true;
  }, [actor, canManage, currentFolder, deny, entries, flash]);

  const renameEntry = useCallback((id: string, name: string) => {
    if (!canManage) return deny();
    const entry = entryById(entries, id);
    if (!entry) return false;
    const clean = name.trim().replace(/[\\/]/g, "-");
    if (!clean) {
      flash("A name is required.");
      return false;
    }
    const hasExtension = /\.[A-Za-z0-9]{1,6}$/.test(clean);
    const renamed =
      entry.kind === "file" && !hasExtension && /\.[A-Za-z0-9]{1,6}$/.test(entry.name)
        ? `${clean}${entry.name.slice(entry.name.lastIndexOf("."))}`
        : clean;
    const finalName = uniqueName(entries, entry.parentId, renamed, id);
    setEntries(previous =>
      previous.map(item =>
        item.id === id ? { ...item, name: finalName, label: item.kind === "file" ? undefined : item.label } : item,
      ),
    );
    flash(`Renamed to "${finalName}".`);
    recordActivity({database:"eTMF",action:"Renamed",detail:`"${finalName}"`});
    return true;
  }, [canManage, deny, entries, flash]);

  const removeEntry = useCallback((id: string) => {
    if (!canManage) return deny();
    const entry = entryById(entries, id);
    if (!entry) return false;
    if (!entry.parentId || (entry.kind === "folder" && entry.system)) {
      flash("The controlled TMF structure cannot be deleted. Delete documents or folders you created instead.");
      return false;
    }
    const ids = new Set([id, ...descendantIds(entries, id)]);
    const removed = entries.filter(item => ids.has(item.id));
    removed.forEach(item => {
      const key = item.storageKey;
      if (key) void deleteBlob(scope, key);
    });
    setEntries(previous => previous.filter(item => !ids.has(item.id)));
    recordActivity({database:"eTMF",action:"Deleted",detail:`"${displayName(entry)}"${removed.length>1?` + ${removed.length-1} item(s)`:""}`});
    if (ids.has(currentId)) setCurrentId(entry.parentId || "wyx");
    if (ids.has(selectedId)) setSelectedId("");
    flash(
      removed.length > 1
        ? `Deleted "${displayName(entry)}" and ${removed.length - 1} item(s) inside it.`
        : `Deleted "${displayName(entry)}".`,
    );
    return true;
  }, [canManage, currentId, deny, entries, flash, scope, selectedId]);

  const moveTo = useCallback((id: string, targetId: string) => {
    if (!canManage) return deny();
    const entry = entryById(entries, id);
    const target = entryById(entries, targetId);
    if (!entry || !target || target.kind !== "folder") {
      flash("Choose a folder first.");
      return false;
    }
    if (entry.parentId === targetId) {
      flash(`"${displayName(entry)}" is already in ${target.name}.`);
      return false;
    }
    if (entry.kind === "folder" && isWithin(entries, targetId, id)) {
      flash("A folder cannot be moved inside itself.");
      return false;
    }
    if (!entry.parentId || (entry.kind === "folder" && entry.system)) {
      flash("The four top-level folders and the controlled SOP structure stay where they are.");
      return false;
    }
    const name = uniqueName(entries, targetId, entry.name, id);
    setEntries(previous => previous.map(item => (item.id === id ? { ...item, parentId: targetId, name } : item)));
    setExpanded(previous => ({ ...previous, [targetId]: true }));
    flash(`Moved "${displayName(entry)}" to ${target.name}.`);
    recordActivity({database:"eTMF",action:"Moved",detail:`"${displayName(entry)}" → ${target.name}`});
    return true;
  }, [canManage, deny, entries, flash]);

  const copySelection = useCallback((id?: string) => {
    const target = id || selectedId;
    if (!target) {
      flash("Select a document or folder first.");
      return;
    }
    const entry = entryById(entries, target);
    setClipboard({ mode: "copy", id: target });
    if (entry) {
      const docs = entry.kind === "folder" ? fileCountIn(entries, entry.id) : 1;
      flash(
        `Copied "${displayName(entry)}"${docs ? ` (${docs} document${docs === 1 ? "" : "s"})` : ""}. ` +
          "Choose a destination and press Paste — or use Copy to… to copy it straight into a folder.",
      );
    } else {
      flash("Copied. Choose a destination and press Paste.");
    }
  }, [entries, flash, selectedId]);

  const cutSelection = useCallback((id?: string) => {
    const target = id || selectedId;
    if (!target) {
      flash("Select a document or folder first.");
      return;
    }
    const entry = entryById(entries, target);
    setClipboard({ mode: "cut", id: target });
    flash(
      entry
        ? `Cut "${displayName(entry)}". Choose a destination and press Paste.`
        : "Cut. Choose a destination and press Paste.",
    );
  }, [entries, flash, selectedId]);

  /**
   * Deep-copy a folder (with every nested file) or a single document into a
   * destination folder. Two rules keep the copy clean:
   *   • an identical document already present at the destination is skipped;
   *   • a folder with the same name is merged into rather than duplicated.
   * `created`, `copied`, `skipped` and `folders` are filled as it recurses so the
   * caller can report exactly what happened.
   */
  const copyInto = useCallback(async (
    sourceId: string,
    parentId: string,
    snapshot: EtmfEntry[],
    created: EtmfEntry[],
    stats: { copied: number; skipped: number; folders: number },
  ): Promise<void> => {
    const source = entryById(snapshot, sourceId);
    if (!source) return;
    const working = [...snapshot, ...created];

    if (source.kind === "file") {
      const duplicate = working.some(item =>
        item.kind === "file" &&
        item.parentId === parentId &&
        sameDocument(item, source),
      );
      if (duplicate) {
        stats.skipped += 1;
        return;
      }
      const copyId = newId("file");
      const copy: EtmfEntry = {
        ...source,
        id: copyId,
        parentId,
        system: false,
        restricted: false,
        order: undefined,
        createdAt: new Date().toISOString(),
        createdBy: actor,
      };
      if (source.storageKey) {
        const blob = await getBlob(scope, source.storageKey);
        if (blob) {
          copy.storageKey = copyId;
          copy.volatile = !(await putBlob(scope, copyId, blob));
        } else {
          // Never let the copy alias the source payload key: deleting one would
          // otherwise destroy the other. A missing payload stays missing.
          copy.storageKey = undefined;
          copy.volatile = true;
        }
      }
      created.push(copy);
      stats.copied += 1;
      return;
    }

    const folders = working.filter(item => item.kind === "folder" && item.parentId === parentId);
    let destination = folders.find(
      item => item.name.trim().toLowerCase() === source.name.trim().toLowerCase(),
    );
    if (!destination) {
      destination = {
        ...source,
        id: newId("folder"),
        parentId,
        name: uniqueName(working, parentId, source.name),
        system: false,
        restricted: false,
        order: undefined,
        createdAt: new Date().toISOString(),
        createdBy: actor,
      };
      created.push(destination);
      stats.folders += 1;
    }
    const children = snapshot.filter(item => item.parentId === source.id);
    for (const child of children) {
      await copyInto(child.id, destination.id, snapshot, created, stats);
    }
  }, [actor, scope]);

  const summarizeCopy = useCallback(
    (
      verb: "Copied" | "Pasted",
      sourceName: string,
      targetName: string,
      outcome: { copied: number; skipped: number; folders: number },
    ) => {
      const parts = [
        outcome.copied ? `${outcome.copied} document${outcome.copied === 1 ? "" : "s"}` : "",
        outcome.folders ? `${outcome.folders} folder${outcome.folders === 1 ? "" : "s"}` : "",
      ].filter(Boolean);
      const body = parts.length ? parts.join(" and ") : "no new items";
      const skipped = outcome.skipped
        ? ` ${outcome.skipped} identical document${outcome.skipped === 1 ? " was" : "s were"} already there and skipped.`
        : "";
      return `${verb} "${sourceName}" — ${body} into ${targetName}.${skipped}`;
    },
    [],
  );

  const copyEntry = useCallback(async (id: string, targetId: string) => {
    const created: EtmfEntry[] = [];
    const stats = { copied: 0, skipped: 0, folders: 0 };
    await copyInto(id, targetId, entries, created, stats);
    return { created, ...stats };
  }, [copyInto, entries]);

  /**
   * Dry-run the same walk `copyInto` performs, without touching storage, so the
   * UI can warn *before* a copy starts: "these documents already exist here and
   * will not be copied again". The merge rule for same-named folders is mirrored
   * exactly, otherwise a nested duplicate check could disagree with the copy.
   */
  const previewCopy = useCallback((id: string, targetId: string): EtmfCopyPreview => {
    const result: EtmfCopyPreview = { duplicates: [], toCopy: 0, folders: 0, totalDocs: 0 };
    const planned: EtmfEntry[] = [];
    const walk = (sourceId: string, parentId: string) => {
      const source = entryById(entries, sourceId);
      if (!source) return;
      const working = [...entries, ...planned];
      if (source.kind === "file") {
        result.totalDocs += 1;
        const duplicate = working.some(item =>
          item.kind === "file" && item.parentId === parentId && sameDocument(item, source),
        );
        if (duplicate) {
          result.duplicates.push(source);
          return;
        }
        result.toCopy += 1;
        planned.push({ ...source, id: `preview-file-${planned.length}`, parentId });
        return;
      }
      const folders = working.filter(item => item.kind === "folder" && item.parentId === parentId);
      const merged = folders.find(item => item.name.trim().toLowerCase() === source.name.trim().toLowerCase());
      let destinationId = merged?.id;
      if (!destinationId) {
        destinationId = `preview-folder-${planned.length}`;
        planned.push({ ...source, id: destinationId, parentId });
        result.folders += 1;
      }
      for (const child of entries.filter(item => item.parentId === source.id)) {
        walk(child.id, destinationId);
      }
    };
    walk(id, targetId);
    return result;
  }, [entries]);

  const paste = useCallback(async (targetId?: string) => {
    if (!canManage) {
      deny();
      return;
    }
    if (!clipboard) {
      flash("Nothing has been copied yet.");
      return;
    }
    const requested = targetId ? entryById(entries, targetId) : undefined;
    const target = requested && requested.kind === "folder" ? requested : currentFolder;
    const source = entryById(entries, clipboard.id);
    if (!source) {
      setClipboard(null);
      flash("The copied item no longer exists.");
      return;
    }
    if (clipboard.mode === "cut") {
      const moved = moveTo(clipboard.id, target.id);
      if (moved) setClipboard(null);
      return;
    }
    if (source.kind === "folder" && isWithin(entries, target.id, clipboard.id)) {
      flash("A folder cannot be pasted inside itself.");
      return;
    }
    const outcome = await copyEntry(clipboard.id, target.id);
    if (!outcome.created.length) {
      flash(
        outcome.skipped
          ? `Nothing new to paste: ${outcome.skipped} identical document${outcome.skipped === 1 ? " already exists" : "s already exist"} in ${target.name}.`
          : "Nothing to paste.",
      );
      return;
    }
    setEntries(previous => [...previous, ...outcome.created]);
    recordActivity({database:"eTMF",action:"Pasted",detail:`"${displayName(source)}" → ${target.name} (${outcome.copied} docs, ${outcome.folders} folders${outcome.skipped?`, ${outcome.skipped} skipped`:""})`});
    flash(summarizeCopy("Pasted", displayName(source), target.name, outcome));
  }, [canManage, clipboard, copyEntry, currentFolder, deny, entries, flash, moveTo, summarizeCopy]);

  // Deep-copy an entry (folder + every nested file) into a target folder. Used by
  // the "Copy" context action and by an Alt/Option-drag, so a folder and all of its
  // documents land in the destination together.
  const copyTo = useCallback(async (id: string, targetId: string) => {
    if (!canManage) return deny();
    const source = entryById(entries, id);
    const target = entryById(entries, targetId);
    if (!source || !target || target.kind !== "folder") {
      flash("Choose a folder first.");
      return false;
    }
    if (source.kind === "folder" && isWithin(entries, targetId, id)) {
      flash("A folder cannot be copied inside itself.");
      return false;
    }
    const outcome = await copyEntry(id, targetId);
    if (!outcome.created.length) {
      flash(
        outcome.skipped
          ? `Nothing new to copy: ${outcome.skipped} identical document${outcome.skipped === 1 ? " already exists" : "s already exist"} in ${target.name}.`
          : "Nothing to copy.",
      );
      return false;
    }
    setEntries(previous => [...previous, ...outcome.created]);
    recordActivity({database:"eTMF",action:"Copied",detail:`"${displayName(source)}" → ${target.name} (${outcome.copied} docs, ${outcome.folders} folders${outcome.skipped?`, ${outcome.skipped} skipped`:""})`});
    setExpanded(previous => ({ ...previous, [targetId]: true }));
    flash(summarizeCopy("Copied", displayName(source), target.name, outcome));
    return true;
  }, [canManage, copyEntry, deny, entries, flash, summarizeCopy]);

  const uploadFiles = useCallback(async (files: File[], targetId?: string) => {
    if (!canManage) {
      deny();
      return;
    }
    if (!files.length) return;
    const destination = entryById(entries, targetId || currentId);
    if (!destination || destination.kind !== "folder") {
      flash("Open a folder before uploading.");
      return;
    }
    const created: EtmfEntry[] = [];
    let rejected = 0;
    let duplicates = 0;
    for (const file of files) {
      if (file.size > 40 * 1024 * 1024) {
        rejected += 1;
        continue;
      }
      const mime = file.type || "application/octet-stream";
      // A folder holds one copy of a document: re-uploading the identical file
      // is refused (and reported) instead of adding "name (2).pdf".
      const alreadyThere = [...entries, ...created].some(item =>
        item.kind === "file" &&
        item.parentId === destination.id &&
        displayName(item).trim().toLowerCase() === file.name.trim().toLowerCase() &&
        (item.size ?? -1) === file.size &&
        (item.mime ?? "") === mime,
      );
      if (alreadyThere) {
        duplicates += 1;
        continue;
      }
      const id = newId("file");
      const persisted = await putBlob(scope, id, file);
      created.push({
        id,
        kind: "file",
        name: uniqueName([...entries, ...created], destination.id, file.name),
        parentId: destination.id,
        mime,
        size: file.size,
        storageKey: id,
        volatile: !persisted,
        source: "upload",
        createdAt: new Date().toISOString(),
        createdBy: actor,
      });
    }
    const duplicateNote = duplicates
      ? ` ${duplicates} file(s) already exist in ${destination.name} and were not added again.`
      : "";
    if (!created.length) {
      if (duplicates) {
        flash(`Nothing was uploaded.${duplicateNote}`);
        return;
      }
      flash("Nothing was uploaded. Files above 40 MB are not accepted in this browser workspace.");
      return;
    }
    setEntries(previous => [...previous, ...created]);
    recordActivity({database:"eTMF",action:"Uploaded files",detail:`${created.length} file(s) to ${destination.name}${duplicates?`, ${duplicates} duplicate(s) rejected`:""}`});
    setCurrentId(destination.id);
    setSelectedId(created[0].id);
    const skipped = rejected ? ` ${rejected} file(s) were over 40 MB and skipped.` : "";
    const volatile = created.some(item => item.volatile)
      ? " Browser storage is unavailable, so these files last for this session only."
      : "";
    flash(`Uploaded ${created.length} file(s) to ${destination.name}.${duplicateNote}${skipped}${volatile}`);
  }, [actor, canManage, currentId, deny, entries, flash, scope]);

  const dropOn = useCallback((event: DragEvent<HTMLElement>, targetId: string) => {
    const files = Array.from(event.dataTransfer.files || []);
    setDragOverId("");
    if (files.length) {
      void uploadFiles(files, targetId);
      return;
    }
    const dragged = event.dataTransfer.getData("application/x-wyx-etmf");
    if (dragged) {
      // Hold Alt/Option while dropping to copy (folder + its files) instead of move.
      if (event.altKey) void copyTo(dragged, targetId);
      else moveTo(dragged, targetId);
    }
  }, [moveTo, copyTo, uploadFiles]);

/**
 * The static host serves some PDFs as `application/octet-stream`, which makes
 * the browser download them instead of rendering inline. Re-type to the entry's
 * declared MIME so the eTMF reader shows a review-only inline view.
 */
function typedBlob(blob: Blob, entry: EtmfEntry): Blob {
  const type =
    entry.mime && entry.mime !== "application/octet-stream"
      ? entry.mime
      : blob.type && blob.type !== "application/octet-stream"
        ? blob.type
        : entry.name.toLowerCase().endsWith(".pdf")
          ? "application/pdf"
          : "application/octet-stream";
  return type !== blob.type ? blob.slice(0, blob.size, type) : blob;
}

const resolveUrl = useCallback(async (entry: EtmfEntry) => {
    const key = entry.storageKey || entry.id;
    const cacheKey = `${scope}:${key}`;
    const cached = urlCache.get(cacheKey);
    if (cached) return cached;

    // 1. Bytes already in this browser (the publisher, or a previously opened
    //    review document). Fastest and fully offline.
    const local = await getLocalBlob(scope, key);
    if (local) {
      const url = URL.createObjectURL(typedBlob(local, entry));
      urlCache.set(cacheKey, url);
      return url;
    }

    // 2. A published document. Point the reader straight at the shared
    //    workspace so the browser streams it instead of blocking on a full
    //    JavaScript fetch of a 40 MB payload through the home tunnel.
    if (entry.unavailable && !entry.href) return null;
    if (!entry.unavailable && remoteBlobUrl) {
      const remoteUrl = remoteBlobUrl(key);
      if (remoteUrl) return remoteUrl;
    }

    // 3. Legacy controlled-library entries that have no published blob yet.
    if (entry.href) {
      const hrefKey = `${scope}:href:${entry.href}`;
      const hrefCached = urlCache.get(hrefKey);
      if (hrefCached) return hrefCached;
      try {
        const response = await fetch(entry.href);
        if (!response.ok) return null;
        const url = URL.createObjectURL(typedBlob(await response.blob(), entry));
        urlCache.set(hrefKey, url);
        return url;
      } catch {
        return null;
      }
    }

    // 4. Last resort: pull the whole payload through the resolver.
    const remote = await getBlob(scope, key);
    if (!remote) return null;
    const url = URL.createObjectURL(typedBlob(remote, entry));
    urlCache.set(cacheKey, url);
    return url;
  }, [scope]);

  const download = useCallback(async (id: string) => {
    const entry = entryById(entries, id);
    if (!entry || entry.kind !== "file") return;
    if (!canManage) {
      deny();
      return;
    }
    const url = await resolveUrl(entry);
    if (!url) {
      flash("The file payload is no longer in this browser. Upload the document again.");
      return;
    }
    const link = document.createElement("a");
    link.href = url;
    link.download = entry.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, [canManage, deny, entries, flash, resolveUrl]);

  const resetLibrary = useCallback(() => {
    if (!canManage) {
      deny();
      return;
    }
    setEntries(seedEntries());
    setCurrentId("wyx");
    setSelectedId("");
    setClipboard(null);
    setMenu(null);
    flash("eTMF restored to the seeded structure and SOP library.");
  }, [canManage, deny, flash]);

  return {
    entries,
    visibleEntries,
    currentId,
    currentFolder,
    selectedId,
    scope,
    clipboard,
    expanded,
    dragOverId,
    notice,
    menu,
    canManage,
    setSelectedId,
    setDragOverId,
    openMenu: (x, y, id) => setMenu({ x, y, id }),
    closeMenu: () => setMenu(null),
    flash,
    toggleFolder,
    openFolder,
    createFolder,
    renameEntry,
    removeEntry,
    moveTo,
    copyTo,
    previewCopy,
    copySelection,
    cutSelection,
    paste,
    uploadFiles,
    dropOn,
    resolveUrl,
    download,
    resetLibrary,
  };
}
