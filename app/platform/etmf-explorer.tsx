"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";
import {
  childrenOf,
  displayName,
  entryById,
  extensionOf,
  fileCountIn,
  isWithin,
  pathOf,
  type EtmfEntry,
  type EtmfFs,
} from "./etmf-tree";
import { searchEtmf, type SearchHit } from "./etmf-search";

type ExplorerProps = {
  fs: EtmfFs;
  canManage: boolean;
  onOpen: (entry: EtmfEntry) => void;
  onNavigate: () => void;
};

const PDF_MIME = "application/pdf";

/** A pending copy that would hit documents already present in the destination. */
type CopyPrompt = {
  mode: "copy" | "paste";
  sourceId: string;
  targetId: string;
  duplicates: EtmfEntry[];
  toCopy: number;
  folders: number;
  totalDocs: number;
};

const formatSize = (bytes?: number) => {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const carriesPayload = (event: DragEvent<HTMLElement>) => {
  const types = Array.from(event.dataTransfer.types);
  return types.includes("Files") || types.includes("application/x-wyx-etmf");
};

const startDrag = (event: DragEvent<HTMLElement>, entry: EtmfEntry) => {
  event.stopPropagation();
  event.dataTransfer.setData("application/x-wyx-etmf", entry.id);
  event.dataTransfer.effectAllowed = "move";
};

const emptyHint = (folderId: string, canManage: boolean) => {
  if (!canManage) return "No documents have been filed in this folder yet.";
  switch (folderId) {
    case "wyx-training":
      return "Upload training decks, job aids and competency records here.";
    case "wyx-sop":
      return "Choose a series folder (CLN, CSV, OPS, PV, QMS) to read the controlled procedures, or upload a new revision.";
    case "trial-specific":
      return "Study-level master files belong here. Visit source documents filed automatically from EDC appear under STUDY DOCUMENTS in the left pane.";
    case "master-document":
      return "Templates and master documents reused across studies belong here.";
    case "advanced":
      return "Validation, migration and system evidence belong here.";
    default:
      return "Drag files from your computer into this window, or press Ctrl/Cmd+V to paste them into the current folder.";
  }
};

function TreeFolder({
  fs,
  entry,
  depth,
  onOpen,
  onNavigate,
}: ExplorerProps & { entry: EtmfEntry; depth: number }) {
  const visible = fs.visibleEntries;
  const children = childrenOf(visible, entry.id);
  const folders = children.filter(item => item.kind === "folder");
  const files = children.filter(item => item.kind === "file");
  const open = Boolean(fs.expanded[entry.id]);
  const active = fs.currentId === entry.id;
  const over = fs.dragOverId === entry.id;

  return (
    <div className="etmf-tree-node">
      <button
        className={`tree-row folder-row ${depth === 0 ? "root-row" : ""} ${active ? "active" : ""} ${over ? "drop-target" : ""}`}
        title={entry.note || entry.name}
        aria-expanded={open}
        draggable
        onDragStart={event => startDrag(event, entry)}
        onDragOver={event => {
          if (!carriesPayload(event)) return;
          event.preventDefault();
          if (fs.dragOverId !== entry.id) fs.setDragOverId(entry.id);
        }}
        onDragLeave={() => fs.setDragOverId("")}
        onDrop={event => {
          event.preventDefault();
          event.stopPropagation();
          fs.dropOn(event, entry.id);
          fs.openFolder(entry.id);
        }}
        onClick={event => {
          if ((event.target as HTMLElement).classList.contains("tree-caret")) {
            fs.toggleFolder(entry.id);
            return;
          }
          fs.setSelectedId(entry.id);
          fs.openFolder(entry.id);
          onNavigate();
        }}
        onContextMenu={event => {
          event.preventDefault();
          fs.setSelectedId(entry.id);
          fs.openMenu(event.clientX, event.clientY, entry.id);
        }}
      >
        <span className="tree-caret">{open ? "⌄" : "›"}</span>
        <span className={`tree-folder ${open ? "open" : ""}`} aria-hidden="true" />
        <span className="tree-name">{entry.name}</span>
        {entry.restricted && <span className="tree-lock" title="Administrator only">admin</span>}
        <span className="tree-count">({fileCountIn(visible, entry.id)})</span>
      </button>
      {open && (
        <div className="tree-branch">
          {folders.map(child => (
            <TreeFolder key={child.id} fs={fs} canManage={fs.canManage} onOpen={onOpen} onNavigate={onNavigate} entry={child} depth={depth + 1} />
          ))}
          {files.length > 0 && (
            <div className="sop-file-tree">
              {files.map(child => (
                <button
                  key={child.id}
                  className={`tree-row file-row ${fs.selectedId === child.id ? "selected" : ""}`}
                  title={`${displayName(child)} · ${child.source === "library" ? "controlled library" : "uploaded"}`}
                  draggable
                  onDragStart={event => startDrag(event, child)}
                  onClick={() => {
                    fs.setSelectedId(child.id);
                    onOpen(child);
                  }}
                  onContextMenu={event => {
                    event.preventDefault();
                    fs.setSelectedId(child.id);
                    fs.openMenu(event.clientX, event.clientY, child.id);
                  }}
                >
                  <span className={child.mime === PDF_MIME ? "tree-pdf" : "tree-file-ext"} aria-hidden="true">
                    {extensionOf(child)}
                  </span>
                  <span className="tree-name">{displayName(child)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function EtmfTreeNav(props: ExplorerProps) {
  const { fs } = props;
  const roots = childrenOf(fs.visibleEntries, null);
  return (
    <div className="sop-tree etmf-tree">
      <p className="file-manager-title">eTMF FILES</p>
      {roots.map(entry => (
        <TreeFolder key={entry.id} {...props} entry={entry} depth={0} />
      ))}
      <p className="etmf-tree-hint">
        {fs.canManage
          ? "Drop a document on a folder to move it. Drop files from your desktop to upload."
          : "Read-only demonstration workspace."}
      </p>
    </div>
  );
}

export function EtmfFolderPanel({ fs, canManage, onOpen, onNavigate }: ExplorerProps) {
  const [dropActive, setDropActive] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const fsRef = useRef(fs);
  fsRef.current = fs;
  const openRef = useRef(onOpen);
  openRef.current = onOpen;

  const [moveId, setMoveId] = useState<string | null>(null);
  const [copyId, setCopyId] = useState<string | null>(null);
  const [copyPrompt, setCopyPrompt] = useState<CopyPrompt | null>(null);

  /**
   * Every copy goes through here: dry-run it first, and if the destination
   * already holds any of the documents, ask before copying instead of silently
   * adding a second copy (or silently doing nothing).
   */
  const requestCopy = (mode: "copy" | "paste", sourceId: string, targetId: string) => {
    const target = entryById(fs.entries, targetId);
    if (!target || target.kind !== "folder") {
      void (mode === "paste" ? fs.paste() : fs.copyTo(sourceId, targetId));
      return;
    }
    const preview = fs.previewCopy(sourceId, targetId);
    if (!preview.duplicates.length) {
      void (mode === "paste" ? fs.paste(targetId) : fs.copyTo(sourceId, targetId));
      return;
    }
    setCopyPrompt({ mode, sourceId, targetId, ...preview });
  };
  const requestCopyRef = useRef(requestCopy);
  requestCopyRef.current = requestCopy;

  // --- eTMF search (title + file content) -----------------------------------
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [scanned, setScanned] = useState(0);
  const [totalFiles, setTotalFiles] = useState(0);
  const searchRun = useRef(0);

  const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const queryTokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searchActive = query.trim().length >= 2;

  useEffect(() => {
    if (!searchActive) {
      setHits([]);
      setSearching(false);
      setHasSearched(false);
      setScanned(0);
      setTotalFiles(0);
      return;
    }
    const runId = (searchRun.current += 1);
    setSearching(true);
    setHasSearched(false);
    const timer = setTimeout(() => {
      void searchEtmf({
        query: query.trim(),
        visible: fs.visibleEntries,
        scope: fs.scope,
        onProgress: (done, count) => {
          if (searchRun.current === runId) {
            setScanned(done);
            setTotalFiles(count);
          }
        },
        onPartial: partial => {
          if (searchRun.current === runId) setHits([...partial]);
        },
      }).then(results => {
        if (searchRun.current === runId) {
          setHits(results);
          setSearching(false);
          setHasSearched(true);
        }
      });
    }, 280);
    return () => clearTimeout(timer);
  }, [query, searchActive, fs.visibleEntries, fs.scope]);

  const highlight = (text: string): ReactNode => {
    if (!queryTokens.length) return text;
    const pattern = new RegExp(`(${queryTokens.map(escapeRegExp).join("|")})`, "gi");
    const parts = text.split(pattern);
    return parts.map((part, index) => {
      const isMatch = queryTokens.some(token => token.toLowerCase() === part.toLowerCase());
      return isMatch ? <mark key={index}>{part}</mark> : <Fragment key={index}>{part}</Fragment>;
    });
  };

  const openFromSearch = (hit: SearchHit) => {
    const entry = hit.entry;
    setQuery("");
    setHits([]);
    setSearching(false);
    if (entry.kind === "folder") {
      fs.openFolder(entry.id);
      onNavigate();
      return;
    }
    fs.setSelectedId(entry.id);
    onOpen(entry);
  };
  // -------------------------------------------------------------------------

  const visible = fs.visibleEntries;
  const currentEntry = entryById(visible, fs.currentId);
  const folder =
    (currentEntry && currentEntry.kind === "folder"
      ? currentEntry
      : entryById(visible, "wyx")) ||
    visible.find(item => item.kind === "folder" && item.parentId === null)!;
  const children = childrenOf(visible, folder.id);
  const folders = children.filter(item => item.kind === "folder");
  const files = children.filter(item => item.kind === "file");
  const chain = pathOf(visible, folder.id);
  const menuEntry = fs.menu ? entryById(visible, fs.menu.id) : undefined;
  const deletable = Boolean(menuEntry && menuEntry.parentId && !(menuEntry.kind === "folder" && menuEntry.system));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)
      ) {
        return;
      }
      if (!event.metaKey && !event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === "c" && fsRef.current.selectedId) {
        event.preventDefault();
        fsRef.current.copySelection();
      } else if (key === "x" && fsRef.current.selectedId) {
        event.preventDefault();
        fsRef.current.cutSelection();
      } else if (key === "v") {
        event.preventDefault();
        const clipboard = fsRef.current.clipboard;
        if (clipboard && clipboard.mode === "copy") {
          requestCopyRef.current("paste", clipboard.id, fsRef.current.currentFolder.id);
        } else {
          void fsRef.current.paste();
        }
      }
    };
    const onPaste = (event: ClipboardEvent) => {
      const pasted = Array.from(event.clipboardData?.files || []);
      if (!pasted.length) return;
      event.preventDefault();
      void fsRef.current.uploadFiles(pasted);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, []);

  useEffect(() => {
    if (!fs.menu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(event.target as Node)) return;
      fsRef.current.closeMenu();
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [fs.menu]);

  const openEntry = (entry: EtmfEntry) => {
    if (entry.kind === "folder") {
      fs.openFolder(entry.id);
      onNavigate();
      return;
    }
    fs.setSelectedId(entry.id);
    onOpen(entry);
  };

  return (
    <article className="activity-card integrity-panel etmf-panel">
      <div className="card-head etmf-panel-head">
        <div>
          <nav className="etmf-breadcrumb" aria-label="eTMF path">
            {chain.map((node, index) => (
              <span key={node.id}>
                {index > 0 && <i aria-hidden="true">/</i>}
                <button
                  className={index === chain.length - 1 ? "current" : ""}
                  onClick={() => {
                    fs.openFolder(node.id);
                    onNavigate();
                  }}
                >
                  {node.name}
                </button>
              </span>
            ))}
          </nav>
          <h2>{searchActive ? "Search results" : folder.name}</h2>
          <p>
            {searchActive
              ? searching
                ? "Scanning file titles and contents…"
                : `${hits.length} match${hits.length === 1 ? "" : "es"} · title and file content`
              : folder.note || `${folders.length} folders · ${files.length} documents`}
          </p>
        </div>
        {!searchActive && (
        <div className="folder-actions">
          {canManage && (
            <button
              onClick={() => {
                const name = window.prompt("New folder name", "New folder");
                if (name) fs.createFolder(name);
              }}
            >
              New folder
            </button>
          )}
          {canManage && <button onClick={() => inputRef.current?.click()}>Upload files</button>}
        </div>
        )}
      </div>

      <div className="etmf-searchbar">
        <span className="etmf-search-icon" aria-hidden="true">⌕</span>
        <input
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Search file titles and content…"
          aria-label="Search eTMF file titles and content"
        />
        {query && (
          <button
            type="button"
            className="etmf-search-clear"
            onClick={() => setQuery("")}
            aria-label="Clear search"
          >
            ×
          </button>
        )}
      </div>

      {canManage && fs.clipboard && (() => {
        const clipboard = fs.clipboard;
        if (!clipboard) return null;
        const clipEntry = entryById(fs.entries, clipboard.id);
        if (!clipEntry) return null;
        const docs = clipEntry.kind === "folder" ? fileCountIn(fs.entries, clipEntry.id) : 1;
        return (
          <div className="etmf-clipboard" role="status">
            <span className="etmf-clipboard-icon" aria-hidden="true">
              {clipboard.mode === "cut" ? "✂" : "⧉"}
            </span>
            <span className="etmf-clipboard-text">
              <b>
                {clipboard.mode === "cut" ? "Cut" : "Copied"}: {displayName(clipEntry)}
              </b>
              <small>
                {clipEntry.kind === "folder"
                  ? `${docs} document${docs === 1 ? "" : "s"} included`
                  : "1 document"}
                {" · open a folder and press Paste"}
              </small>
            </span>
            <button
              type="button"
              onClick={() => {
                if (clipboard.mode === "cut") void fs.paste();
                else requestCopy("paste", clipboard.id, folder.id);
              }}
            >
              Paste here
            </button>
          </div>
        );
      })()}

      {searchActive ? (
        <section className="etmf-search-results" aria-label="eTMF search results">
          {searching && (
            <p className="etmf-search-progress">
              Scanning file contents… {scanned}/{totalFiles || "…"}
            </p>
          )}
          {!searching && hasSearched && hits.length === 0 && (
            <div className="file-manager-empty etmf-empty">
              <span className="tree-folder open" aria-hidden="true" />
              <h2>No matches</h2>
              <p>No document title or file content matches “{query.trim()}”. Try a different keyword.</p>
            </div>
          )}
          {hits.length > 0 && (
            <>
              <p className="etmf-search-summary">
                {hits.length} result{hits.length === 1 ? "" : "s"} for “{query.trim()}”
                {searching ? " · still scanning file contents" : ""}
              </p>
              <div className="etmf-result-list">
                {hits.map(hit => (
                  <button key={hit.entry.id} className="etmf-result" onClick={() => openFromSearch(hit)}>
                    <span
                      className={
                        hit.entry.kind === "folder"
                          ? "etmf-tile-icon folder"
                          : hit.entry.mime === PDF_MIME
                            ? "etmf-tile-icon pdf"
                            : "etmf-tile-icon file"
                      }
                      aria-hidden="true"
                    >
                      {hit.entry.kind === "folder" ? "" : extensionOf(hit.entry)}
                    </span>
                    <span className="etmf-result-main">
                      <b>{displayName(hit.entry)}</b>
                      <small className="etmf-result-path">
                        {hit.entry.kind === "folder" ? "Folder · " : "Document · "}
                        {hit.path.join(" / ")}
                      </small>
                      <span className="etmf-result-tags">
                        {hit.titleMatch && <em className="tag title">Title match</em>}
                        {hit.contentMatch && <em className="tag content">Content match</em>}
                        {hit.entry.source === "upload" && <em className="tag uploaded">Uploaded</em>}
                      </span>
                      {hit.contentMatch && hit.snippet && (
                        <p className="etmf-result-snippet">{highlight(hit.snippet)}</p>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      ) : (
        <>
      {fs.notice && <p className="etmf-notice">{fs.notice}</p>}

      <p className="etmf-hint">
        {canManage
          ? "Drag files from your desktop here, or select a document and use Ctrl/Cmd+C then Ctrl/Cmd+V in another folder. Right-click for file actions."
          : "Documents are read-only in demonstration mode. Sign in with the administrator credential to file or reorganise documents."}
      </p>

      <section
        className={`etmf-folder-body ${dropActive ? "drop-active" : ""}`}
        onDragOver={event => {
          if (!carriesPayload(event)) return;
          event.preventDefault();
          setDropActive(true);
        }}
        onDragLeave={event => {
          if (event.currentTarget.contains(event.relatedTarget as Node)) return;
          setDropActive(false);
        }}
        onDrop={event => {
          event.preventDefault();
          setDropActive(false);
          fs.dropOn(event, folder.id);
        }}
      >
        <div className="etmf-tile-grid">
          {folders.map(item => (
            <button
              key={item.id}
              className={`etmf-tile folder ${fs.selectedId === item.id ? "selected" : ""} ${fs.dragOverId === item.id ? "drop-target" : ""}`}
              draggable
              onDragStart={event => startDrag(event, item)}
              onDragOver={event => {
                if (!carriesPayload(event)) return;
                event.preventDefault();
                event.stopPropagation();
                if (fs.dragOverId !== item.id) fs.setDragOverId(item.id);
              }}
              onDragLeave={() => fs.setDragOverId("")}
              onDrop={event => {
                event.preventDefault();
                event.stopPropagation();
                setDropActive(false);
                fs.dropOn(event, item.id);
              }}
              onClick={() => {
                fs.openFolder(item.id);
                onNavigate();
              }}
              onContextMenu={event => {
                event.preventDefault();
                fs.setSelectedId(item.id);
                fs.openMenu(event.clientX, event.clientY, item.id);
              }}
            >
              <span className="etmf-tile-icon folder" aria-hidden="true" />
              <b>{item.name}</b>
              <small>{fileCountIn(fs.entries, item.id)} documents</small>
            </button>
          ))}
          {files.map(item => (
            <button
              key={item.id}
              className={`etmf-tile file ${fs.selectedId === item.id ? "selected" : ""}`}
              draggable
              onDragStart={event => startDrag(event, item)}
              onClick={() => openEntry(item)}
              onContextMenu={event => {
                event.preventDefault();
                fs.setSelectedId(item.id);
                fs.openMenu(event.clientX, event.clientY, item.id);
              }}
            >
              <span className={item.mime === PDF_MIME ? "etmf-tile-icon pdf" : "etmf-tile-icon file"} aria-hidden="true">
                {extensionOf(item)}
              </span>
              <b>{displayName(item)}</b>
              <small>
                {item.source === "library" ? "Controlled library" : `Uploaded ${new Date(item.createdAt).toLocaleDateString()}`}
                {item.size ? ` · ${formatSize(item.size)}` : ""}
                {item.volatile ? " · session only" : ""}
                {item.unavailable && <em className="etmf-unavailable"> · metadata only</em>}
              </small>
            </button>
          ))}
        </div>

        {folders.length === 0 && files.length === 0 && (
          <div className="file-manager-empty etmf-empty">
            <span className="tree-folder open" aria-hidden="true" />
            <h2>{folder.name} is empty</h2>
            <p>{emptyHint(folder.id, canManage)}</p>
            {canManage && (
              <button className="empty-upload" onClick={() => inputRef.current?.click()}>
                Upload to {folder.name}
              </button>
            )}
          </div>
        )}

        {dropActive && <div className="etmf-drop-veil">Drop to file into {folder.name}</div>}
      </section>
        </>
      )}

      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden-file-input"
        onChange={event => {
          const chosen = Array.from(event.target.files || []);
          event.target.value = "";
          void fs.uploadFiles(chosen);
        }}
      />

      {fs.menu && menuEntry && (
        <div
          ref={menuRef}
          className="file-context-menu etmf-menu"
          style={{
            left: Math.min(fs.menu.x, window.innerWidth - 210),
            top: Math.min(fs.menu.y, window.innerHeight - 320),
          }}
        >
          <button
            onClick={() => {
              fs.closeMenu();
              openEntry(menuEntry);
            }}
          >
            Open
          </button>
          {canManage && menuEntry.kind === "folder" && (
            <button
              onClick={() => {
                fs.closeMenu();
                const name = window.prompt("New folder name", "New folder");
                if (name) fs.createFolder(name, menuEntry.id);
              }}
            >
              New folder inside
            </button>
          )}
          {menuEntry.kind === "folder" && fs.clipboard && (
            <button
              onClick={() => {
                fs.closeMenu();
                const clipboard = fs.clipboard!;
                if (clipboard.mode === "cut") void fs.paste(menuEntry.id);
                else requestCopy("paste", clipboard.id, menuEntry.id);
              }}
            >
              Paste into this folder
            </button>
          )}
          {canManage && menuEntry.kind === "file" && (
            <button
              onClick={() => {
                fs.closeMenu();
                void fs.download(menuEntry.id);
              }}
            >
              Download
            </button>
          )}
          {canManage && (<>
          <button
            onClick={() => {
              fs.copySelection(menuEntry.id);
              fs.closeMenu();
            }}
          >
            Copy
          </button>
          <button
            onClick={() => {
              fs.closeMenu();
              setCopyId(menuEntry.id);
            }}
          >
            Copy to…
          </button>
          <button
            onClick={() => {
              fs.closeMenu();
              setMoveId(menuEntry.id);
            }}
          >
            Move to…
          </button>
          <button
            onClick={() => {
              fs.closeMenu();
              const name = window.prompt("Rename", displayName(menuEntry));
              if (name) fs.renameEntry(menuEntry.id, name);
            }}
          >
            Rename
          </button>
          {deletable && (
            <button
              onClick={() => {
                fs.closeMenu();
                if (window.confirm(`Delete "${displayName(menuEntry)}"? Folders are deleted with everything inside them.`)) {
                  fs.removeEntry(menuEntry.id);
                }
              }}
            >
              Delete
            </button>
          )}
          </>)}
          <span>{menuEntry.kind === "folder" ? "Folder" : "Document"}</span>
        </div>
      )}

      {moveId && (() => {
        const moveEntry = entryById(visible, moveId);
        if (!moveEntry) return null;
        const targets = visible.filter(
          target =>
            target.kind === "folder" &&
            target.id !== moveId &&
            !isWithin(visible, target.id, moveId),
        );
        return (
          <div className="item-query-overlay" onClick={() => setMoveId(null)}>
            <div className="item-query-modal move-picker" onClick={event => event.stopPropagation()}>
              <header>
                <b>Move "{displayName(moveEntry)}" to…</b>
                <button onClick={() => setMoveId(null)} aria-label="Close">×</button>
              </header>
              <div className="move-list">
                {targets.length === 0 && <p className="etmf-empty-hint">No other folders are available.</p>}
                {targets.map(target => (
                  <button
                    key={target.id}
                    className="move-target"
                    onClick={() => {
                      if (fs.moveTo(moveId, target.id)) setMoveId(null);
                    }}
                  >
                    {pathOf(visible, target.id).map(node => node.name).join(" / ")}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {copyId && (() => {
        const copyEntry = entryById(visible, copyId);
        if (!copyEntry) return null;
        const targets = visible.filter(
          target =>
            target.kind === "folder" &&
            target.id !== copyId &&
            !isWithin(visible, target.id, copyId),
        );
        const docs = copyEntry.kind === "folder" ? fileCountIn(visible, copyEntry.id) : 1;
        return (
          <div className="item-query-overlay" onClick={() => setCopyId(null)}>
            <div className="item-query-modal move-picker" onClick={event => event.stopPropagation()}>
              <header>
                <b>Copy "{displayName(copyEntry)}" to…</b>
                <button onClick={() => setCopyId(null)} aria-label="Close">×</button>
              </header>
              <p className="etmf-empty-hint">
                {copyEntry.kind === "folder"
                  ? `The folder and its ${docs} document${docs === 1 ? "" : "s"} are copied together. Identical documents already in the destination are skipped, and an existing folder with the same name is merged.`
                  : "A copy of the document is filed in the folder you choose. An identical document already there is not duplicated."}
              </p>
              <div className="move-list">
                {targets.length === 0 && <p className="etmf-empty-hint">No other folders are available.</p>}
                {targets.map(target => (
                  <button
                    key={target.id}
                    className="move-target"
                    onClick={() => {
                      setCopyId(null);
                      requestCopy("copy", copyId, target.id);
                    }}
                  >
                    {pathOf(visible, target.id).map(node => node.name).join(" / ")}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {copyPrompt && (() => {
        const source = entryById(visible, copyPrompt.sourceId);
        const target = entryById(visible, copyPrompt.targetId);
        const nothingToDo = copyPrompt.toCopy === 0 && copyPrompt.folders === 0;
        const targetName = target ? target.name : "this folder";
        const sourceName = source ? displayName(source) : "This item";
        const shown = copyPrompt.duplicates.slice(0, 8);
        const remaining = copyPrompt.duplicates.length - shown.length;
        const plural = copyPrompt.toCopy === 1 ? "" : "s";
        return (
          <div className="item-query-overlay" onClick={() => setCopyPrompt(null)}>
            <div
              className="item-query-modal move-picker etmf-dup-modal"
              role="alertdialog"
              aria-label="Duplicate documents"
              onClick={event => event.stopPropagation()}
            >
              <header>
                <b>{nothingToDo ? "Already in this folder" : "Duplicate documents found"}</b>
                <button onClick={() => setCopyPrompt(null)} aria-label="Close">×</button>
              </header>
              <p className="etmf-dup-lead">
                {nothingToDo ? (
                  <>
                    <b>{sourceName}</b> is already in <b>{targetName}</b> — every one of its{" "}
                    {copyPrompt.totalDocs} document{copyPrompt.totalDocs === 1 ? "" : "s"} is there.
                    Nothing will be copied, so the folder keeps a single copy of each file.
                  </>
                ) : (
                  <>
                    <b>{copyPrompt.duplicates.length}</b> of {copyPrompt.totalDocs} document
                    {copyPrompt.totalDocs === 1 ? "" : "s"} in <b>{sourceName}</b> already exist in{" "}
                    <b>{targetName}</b>. Only the missing {copyPrompt.toCopy} will be copied — the
                    existing copies are left untouched.
                  </>
                )}
              </p>
              <div className="etmf-dup-list">
                {shown.map(duplicate => (
                  <div key={duplicate.id} className="etmf-dup-item">
                    <span className="etmf-dup-name">{displayName(duplicate)}</span>
                    <span className="etmf-dup-tag">Already there</span>
                  </div>
                ))}
                {remaining > 0 && (
                  <p className="etmf-empty-hint">and {remaining} more already in {targetName}…</p>
                )}
              </div>
              <div className="etmf-dup-actions">
                {!nothingToDo && (
                  <button
                    className="etmf-dup-primary"
                    onClick={() => {
                      const pending = copyPrompt;
                      setCopyPrompt(null);
                      void (pending.mode === "paste"
                        ? fs.paste(pending.targetId)
                        : fs.copyTo(pending.sourceId, pending.targetId));
                    }}
                  >
                    Copy the remaining {copyPrompt.toCopy} document{plural}
                  </button>
                )}
                <button onClick={() => setCopyPrompt(null)}>
                  {nothingToDo ? "OK, keep one copy" : "Cancel"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </article>
  );
}
