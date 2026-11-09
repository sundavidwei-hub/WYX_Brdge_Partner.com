import { extractPdfText } from "./pdf-extract";
import { displayName, pathOf, readEntryBlob, type EtmfEntry, type EtmfScope } from "./etmf-tree";

export type SearchHit = {
  entry: EtmfEntry;
  /** The query matched the file or folder name / title. */
  titleMatch: boolean;
  /** The query matched inside the file's extracted text content. */
  contentMatch: boolean;
  /** A short window of the file content around the first match (raw text). */
  snippet: string;
  /** Folder path to the entry, root → entry, used as breadcrumb. */
  path: string[];
};

const SNIPPET_RADIUS = 90;

const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, " ");

const textCache = new Map<string, string>();

const cacheKey = (entry: EtmfEntry) => entry.href || entry.storageKey || entry.id;

async function extractFileText(entry: EtmfEntry, scope: EtmfScope): Promise<string> {
  const key = cacheKey(entry);
  const cached = textCache.get(key);
  if (cached !== undefined) return cached;
  let text = "";
  try {
    const blob = await readEntryBlob(entry, scope);
    if (blob) {
      const isPdf =
        entry.mime === "application/pdf" || entry.name.toLowerCase().endsWith(".pdf");
      if (isPdf) {
        text = await extractPdfText(blob);
      } else {
        text = await blob.text();
      }
    }
  } catch {
    text = "";
  }
  textCache.set(key, text);
  return text;
}

const makeSnippet = (text: string, tokens: string[]): string => {
  const lower = text.toLowerCase();
  let index = -1;
  for (const token of tokens) {
    const found = lower.indexOf(token);
    if (found >= 0 && (index < 0 || found < index)) index = found;
  }
  if (index < 0) return text.slice(0, SNIPPET_RADIUS * 2).trim();
  const start = Math.max(0, index - SNIPPET_RADIUS);
  const end = Math.min(text.length, index + SNIPPET_RADIUS * 2);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
};

const pathNames = (visible: EtmfEntry[], id: string) => pathOf(visible, id).map(node => node.name);

const runPool = async <T>(
  items: T[],
  worker: (item: T) => Promise<void>,
  size = 3,
): Promise<void> => {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (cursor < items.length) {
      const next = cursor;
      cursor += 1;
      await worker(items[next]);
    }
  });
  await Promise.all(runners);
};

export type SearchOptions = {
  query: string;
  visible: EtmfEntry[];
  scope: EtmfScope;
  onProgress?: (scanned: number, total: number) => void;
  /** Called with the current hit list as content scanning progresses. */
  onPartial?: (hits: SearchHit[]) => void;
};

/**
 * Search the eTMF by title and by file content. All whitespace-separated tokens
 * must appear (AND) in either the name/title or the extracted content. Title
 * matches are computed synchronously; content is scanned file-by-file with a
 * small concurrency limit and a progress callback so the UI can show scanned/total.
 */
export async function searchEtmf(options: SearchOptions): Promise<SearchHit[]> {
  const { query, visible, scope, onProgress, onPartial } = options;
  const tokens = normalize(query)
    .split(/\s+/)
    .map(token => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) return [];

  const titleHits = visible.filter(entry => {
    const haystack = normalize(`${entry.name} ${displayName(entry)} ${entry.note || ""}`);
    return tokens.every(token => haystack.includes(token));
  });

  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const entry of titleHits) {
    seen.add(entry.id);
    hits.push({
      entry,
      titleMatch: true,
      contentMatch: false,
      snippet: "",
      path: pathNames(visible, entry.id),
    });
  }

  onPartial?.([...hits]);

  const files = visible.filter(entry => entry.kind === "file");
  let scanned = 0;
  onProgress?.(0, files.length);
  await runPool(files, async file => {
    const text = await extractFileText(file, scope);
    scanned += 1;
    onProgress?.(scanned, files.length);
    if (!text) return;
    const lower = text.toLowerCase();
    if (!tokens.every(token => lower.includes(token))) return;
    const snippet = makeSnippet(text, tokens);
    const existing = hits.find(hit => hit.entry.id === file.id);
    if (existing) {
      existing.contentMatch = true;
      existing.snippet = snippet;
    } else {
      hits.push({
        entry: file,
        titleMatch: false,
        contentMatch: true,
        snippet,
        path: pathNames(visible, file.id),
      });
    }
    onPartial?.([...hits]);
  });

  hits.sort((left, right) => {
    if (left.titleMatch !== right.titleMatch) return left.titleMatch ? -1 : 1;
    return left.path.join("/").localeCompare(right.path.join("/"));
  });
  return hits;
}
