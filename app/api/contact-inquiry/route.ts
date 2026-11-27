import { readFile } from "node:fs/promises";
import path from "node:path";
import tls from "node:tls";
import crypto from "node:crypto";

export const dynamic = "force-dynamic";

const RECIPIENT = "17317263334@163.com";
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  to: string;
};

type Inquiry = {
  name: string;
  email: string;
  interest: string;
  message: string;
};

type Waiter = {
  resolve: (lines: string[]) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function responseCode(line: string | undefined): number | null {
  const match = line?.match(/^(\d{3})/);
  return match ? Number(match[1]) : null;
}

function encodeHeader(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function base64Body(value: string): string {
  const encoded = Buffer.from(value.replace(/\r\n/g, "\n"), "utf8").toString("base64");
  return encoded.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function dotStuff(value: string): string {
  return value.replace(/^\./gm, "..");
}

/**
 * Minimal implicit-TLS SMTP client. The site uses smtp.163.com:465, so no
 * third-party mail dependency is needed and the authorization code never
 * leaves the server.
 */
class SmtpSession {
  private buffer = "";
  private waiter: Waiter | null = null;
  private failure: Error | null = null;

  constructor(private readonly socket: tls.TLSSocket) {
    socket.setEncoding("utf8");
    socket.on("data", chunk => {
      this.buffer += String(chunk);
      this.flush();
    });
    socket.on("error", error => this.fail(error));
    socket.on("close", () => this.fail(new Error("SMTP connection closed before completion")));
  }

  private fail(error: Error) {
    if (!this.failure) this.failure = error;
    if (!this.waiter) return;
    const waiter = this.waiter;
    this.waiter = null;
    clearTimeout(waiter.timer);
    waiter.reject(this.failure);
  }

  private flush() {
    const waiter = this.waiter;
    if (!waiter) return;
    const pieces = this.buffer.split("\n");
    const complete = pieces.splice(0, pieces.length - 1).map(line => line.replace(/\r$/, ""));
    this.buffer = pieces.join("\n");
    if (!complete.length) return;

    // A multiline reply ends on the first line whose code is followed by a
    // space, e.g. "250-mail..." then "250 OK".
    const finalAt = complete.findIndex(line => /^\d{3} /.test(line));
    if (finalAt < 0) {
      this.buffer = `${complete.join("\r\n")}\r\n${this.buffer}`;
      return;
    }
    clearTimeout(waiter.timer);
    this.waiter = null;
    waiter.resolve(complete);
  }

  read(): Promise<string[]> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<string[]>((resolve, reject) => {
      this.waiter = {
        resolve,
        reject,
        timer: setTimeout(() => this.fail(new Error("SMTP response timed out")), 15_000),
      };
      this.flush();
    });
  }

  async command(command: string, accepted: number[]): Promise<string[]> {
    this.socket.write(`${command}\r\n`);
    const lines = await this.read();
    const code = responseCode(lines[lines.length - 1]);
    if (code === null || !accepted.includes(code)) {
      throw new Error(`SMTP ${code ?? "???"}: ${lines.join(" | ")}`);
    }
    return lines;
  }

  async sendData(message: string): Promise<void> {
    this.socket.write(`${dotStuff(message)}\r\n.\r\n`);
    const lines = await this.read();
    const code = responseCode(lines[lines.length - 1]);
    if (code !== 250) {
      throw new Error(`SMTP ${code ?? "???"}: ${lines.join(" | ")}`);
    }
  }

  quit() {
    try {
      this.socket.write("QUIT\r\n");
    } catch {
      // The message has already been accepted; a failed QUIT is harmless.
    }
    this.socket.end();
  }
}

async function loadConfig(): Promise<SmtpConfig | null> {
  const configPath =
    process.env.WYX_CONTACT_SMTP_CONFIG || path.join(process.cwd(), "contact-smtp.json");

  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(await readFile(configPath, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }

  const host = typeof raw.host === "string" && raw.host.trim() ? raw.host.trim() : "smtp.163.com";
  const user = typeof raw.user === "string" ? raw.user.trim() : "";
  const pass = typeof raw.pass === "string" ? raw.pass : "";
  const to = typeof raw.to === "string" && raw.to.trim() ? raw.to.trim() : RECIPIENT;
  const fromName =
    typeof raw.from === "string" && raw.from.trim() ? raw.from.trim() : "WYX website inquiry";
  const port = typeof raw.port === "number" ? raw.port : 465;

  // Only implicit TLS is accepted so the authorization code is never sent in
  // clear text. 163.com uses port 465; other ports are allowed for local tests.
  if (!Number.isInteger(port) || port < 1 || port > 65_535 || !EMAIL_RE.test(user) || !EMAIL_RE.test(to) || !pass) {
    return null;
  }

  return {
    host,
    port,
    user,
    pass,
    from: `${encodeHeader(fromName)} <${user}>`,
    to,
  };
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

async function sendInquiry(config: SmtpConfig, inquiry: Inquiry, source: string): Promise<void> {
  const socket = tls.connect({
    host: config.host,
    port: config.port,
    servername: config.host,
    minVersion: "TLSv1.2",
  });
  const session = new SmtpSession(socket);

  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("secureConnect", () => resolve());
      socket.once("error", reject);
    });

    const greeting = await session.read();
    if (responseCode(greeting[greeting.length - 1]) !== 220) {
      throw new Error(`SMTP greeting rejected: ${greeting.join(" | ")}`);
    }

    const ehlo = await session.command("EHLO wyx-website.local", [250]);
    const capabilities = ehlo.join("\n").toUpperCase();
    if (capabilities.includes("AUTH LOGIN")) {
      await session.command("AUTH LOGIN", [334]);
      await session.command(Buffer.from(config.user, "utf8").toString("base64"), [334]);
      await session.command(Buffer.from(config.pass, "utf8").toString("base64"), [235]);
    } else if (/AUTH[^\n]*PLAIN/.test(capabilities)) {
      const token = Buffer.from(`\u0000${config.user}\u0000${config.pass}`, "utf8").toString("base64");
      await session.command(`AUTH PLAIN ${token}`, [235]);
    } else {
      throw new Error("SMTP server does not advertise AUTH LOGIN or AUTH PLAIN");
    }

    await session.command(`MAIL FROM:<${config.user}>`, [250]);
    await session.command(`RCPT TO:<${config.to}>`, [250, 251]);
    await session.command("DATA", [354]);

    const body = inquiryBody(inquiry, source);

    const message = [
      `From: ${config.from}`,
      `To: <${config.to}>`,
      `Reply-To: <${inquiry.email}>`,
      `Subject: ${encodeHeader(`WYX website inquiry — ${inquiry.interest}`)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@wyx-website>`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "X-WYX-Source: public-contact-form",
      "",
      base64Body(body),
    ].join("\r\n");

    await session.sendData(message);
    session.quit();
  } finally {
    socket.destroy();
  }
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

  const config = await loadConfig();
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
    await sendInquiry(config, inquiry, source);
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
