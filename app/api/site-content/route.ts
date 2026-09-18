import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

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

export async function GET() {
  const content = await readContent();
  return Response.json(content, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as SiteContent;
    const texts: Record<string, string> = {};
    for (const [key, value] of Object.entries(body.texts ?? {})) {
      if (typeof value === "string") texts[key] = value.slice(0, 2000);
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
    return Response.json({ ok: true, savedAt: content.updatedAt }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Unable to save website content" }, { status: 500 });
  }
}
