import { loadSmtpConfig, sendTextEmail } from "../smtp";

export const dynamic = "force-dynamic";

const RECIPIENT = "17317263334@163.com";
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

type Inquiry = {
  name: string;
  email: string;
  interest: string;
  message: string;
};

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function parseInquiry(body: Record<string, unknown>): Inquiry | null {
  if (typeof body.website === "string" && body.website.trim()) return null;

  const singleLine = (value: unknown, max: number) =>
    typeof value === "string" ? value.replace(/[\r\n]+/g, " ").trim().slice(0, max) : "";
  const name = singleLine(body.name, 120);
  const email = singleLine(body.email, 200).toLowerCase();
  const interest = singleLine(body.interest, 160) || "General inquiry";
  const message =
    typeof body.message === "string" ? body.message.replace(/\r/g, "").trim().slice(0, 8_000) : "";

  if (!name || !EMAIL_RE.test(email) || !message) return null;
  return { name, email, interest, message };
}

function sourceFromRequest(request: Request): string {
  const raw = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const host = raw.split(",")[0].trim().toLowerCase();
  return /^[a-z0-9.-]{1,253}$/.test(host) ? host : "www.wyxbionexus.com";
}

function inquiryBody(inquiry: Inquiry, source: string): string {
  return [
    `New inquiry submitted from ${source}`,
    "",
    `Name: ${inquiry.name}`,
    `Work email: ${inquiry.email}`,
    `Interest: ${inquiry.interest}`,
    "",
    "Message:",
    inquiry.message,
    "",
  ].join("\r\n");
}

function mailtoFallback(inquiry: Inquiry, source: string): string {
  const subject = encodeURIComponent(`WYX website inquiry — ${inquiry.interest}`);
  const body = encodeURIComponent(inquiryBody(inquiry, source).replace(/\r\n/g, "\n"));
  return `mailto:${RECIPIENT}?subject=${subject}&body=${body}`;
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  const inquiry = parseInquiry(body);
  const source = sourceFromRequest(request);
  if (!inquiry) {
    return json(
      { error: "Please complete every required field with a valid work email." },
      400,
    );
  }

  const config = await loadSmtpConfig();
  if (!config) {
    return json(
      {
        error: `Server-side email delivery is not configured. Please send the prefilled message to ${RECIPIENT}.`,
        mailto: mailtoFallback(inquiry, source),
      },
      503,
    );
  }

  try {
    await sendTextEmail({
      to: config.to,
      subject: `WYX website inquiry — ${inquiry.interest}`,
      body: inquiryBody(inquiry, source),
      replyTo: inquiry.email,
      source: "public-contact-form",
    });
    return json({ ok: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown SMTP error";
    console.error("WYX contact inquiry delivery failed:", detail);
    return json(
      {
        error: `The inquiry could not be emailed. Please try again or email ${RECIPIENT} directly.`,
      },
      502,
    );
  }
}
