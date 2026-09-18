import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { websiteContentRegistry } from "../../platform/website-content";
import { effectiveLines, normalizeLines, readOriginals } from "./site-source";

export const dynamic = "force-dynamic";

type SiteContent = {
  texts?: Record<string, string>;
  fonts?: { heading?: string; body?: string };
  updatedAt?: string;
  updatedBy?: string;
};

const contentPath = () =>
  process.env.WYX_SITE_CONTENT_PATH || path.join(process.cwd(), "site-content.json");

async function readContent(): Promise<SiteContent> {
  try {
    return JSON.parse(await readFile(contentPath(), "utf8")) as SiteContent;
  } catch {
    return {};
  }
}

/**
 * Returns the saved overrides together with the wording that is actually on the
 * public page — original lines and the effective (original-with-overrides)
 * lines — so the editor always shows the current copy instead of a blank form.
 */
async function state() {
  const [content, originals] = await Promise.all([readContent(), readOriginals()]);
  const slots: Record<string, { tag:string; group:string; label:string; original:string[]; current:string[]; customized:boolean }> = {};
  for (const entry of websiteContentRegistry) {
    const original = originals[entry.key]?.lines ?? entry.original;
    const saved = content.texts?.[entry.key];
    const current = effectiveLines(original, saved);
    slots[entry.key] = {
      tag: entry.tag,
      group: entry.group,
      label: entry.label,
      original,
      current,
      customized: current.join("\n") !== original.join("\n"),
    };
  }
  return {
    texts: content.texts ?? {},
    fonts: { heading: content.fonts?.heading ?? "", body: content.fonts?.body ?? "" },
    updatedAt: content.updatedAt ?? null,
    updatedBy: content.updatedBy ?? null,
    slots,
  };
}

export async function GET() {
  return Response.json(await state(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as SiteContent;
    const originals = await readOriginals();

    // Keep an entry only when the administrator actually changed the words;
    // untouched wording stays in the page source, so nothing is rewritten.
    const texts: Record<string, string> = {};
    for (const [key, value] of Object.entries(body.texts ?? {})) {
      const lines = normalizeLines(value);
      if (!lines) continue;
      const original = originals[key]?.lines;
      if (!original) continue;
      const edited = original.some((line, index) => lines[index] !== undefined && lines[index] !== line);
      if (edited) texts[key] = original.map((line, index) => lines[index] ?? line).join("\n");
    }

    const fonts = {
      heading: typeof body.fonts?.heading === "string" ? body.fonts.heading.slice(0, 200) : "",
      body: typeof body.fonts?.body === "string" ? body.fonts.body.slice(0, 200) : "",
    };
    const content: SiteContent = {
      texts,
      fonts,
      updatedAt: new Date().toISOString(),
      updatedBy: typeof body.updatedBy === "string" ? body.updatedBy.slice(0, 100) : "admin",
    };
    await mkdir(path.dirname(contentPath()), { recursive: true });
    await writeFile(contentPath(), JSON.stringify(content, null, 2), "utf8");
    return Response.json(
      { ok: true, savedAt: content.updatedAt, customized: Object.keys(texts).length, ...(await state()) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ error: "Unable to save website content" }, { status: 500 });
  }
}
