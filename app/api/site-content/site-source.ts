import { readFile } from "node:fs/promises";
import path from "node:path";
import { websiteContentRegistry, type WebsiteContentEntry } from "../../platform/website-content";

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&mdash;": "—",
  "&ndash;": "–",
  "&hellip;": "…",
};

function decode(value: string): string {
  return value.replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp|mdash|ndash|hellip);/g, match => ENTITIES[match] ?? match);
}

function stripTags(value: string): string {
  return decode(value.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

/** Splits an anchored element's inner HTML into its visible lines (<br> separates them). */
function toLines(innerHtml: string): string[] {
  return innerHtml.split(/<br\s*\/?>/i).map(stripTags);
}

export const siteHtmlPath = () =>
  process.env.WYX_SITE_HTML_PATH || path.join(process.cwd(), "public", "wyx-company.html");

/**
 * Reads the wording that ships in the public page, one entry per visible line,
 * using the data-wyx anchors. This is the authoritative "current words" copy —
 * the registry values are only a fallback when the file cannot be read.
 */
export async function readSiteLines(): Promise<Record<string, string[]> | null> {
  try {
    const html = await readFile(siteHtmlPath(), "utf8");
    const page = html.replace(/<script[\s\S]*?<\/script>/gi, "");
    const found: Record<string, string[]> = {};
    for (const entry of websiteContentRegistry) {
      const pattern = new RegExp(
        `<([a-z0-9]+)([^>]*\\sdata-wyx="${entry.key}"[^>]*)>([\\s\\S]*?)</\\1>`,
        "i",
      );
      const match = page.match(pattern);
      if (match) found[entry.key] = toLines(match[3]);
    }
    return Object.keys(found).length ? found : null;
  } catch {
    return null;
  }
}

/** Original lines per key: live page source when available, registry otherwise. */
export async function readOriginals(): Promise<Record<string, { entry: WebsiteContentEntry; lines: string[] }>> {
  const fromPage = await readSiteLines();
  const out: Record<string, { entry: WebsiteContentEntry; lines: string[] }> = {};
  for (const entry of websiteContentRegistry) {
    const lines = fromPage?.[entry.key];
    out[entry.key] = { entry, lines: lines && lines.length ? lines : entry.original };
  }
  return out;
}

/** Applies a saved override onto the original lines — mirror of the page-side script. */
export function effectiveLines(original: string[], saved?: string): string[] {
  if (typeof saved !== "string" || !saved.length) return original.slice();
  const overrides = saved.split("\n");
  return original.map((line, index) => (overrides[index] !== undefined ? overrides[index] : line));
}

export function normalizeLines(value: unknown): string[] | null {
  if (Array.isArray(value)) return value.filter(item => typeof item === "string").map(item => item.slice(0, 2000));
  if (typeof value === "string") return value.split("\n").map(item => item.slice(0, 2000));
  return null;
}
