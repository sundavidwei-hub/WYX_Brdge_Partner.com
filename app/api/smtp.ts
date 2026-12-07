import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import tls from "node:tls";
import crypto from "node:crypto";

/**
 * Minimal implicit-TLS SMTP sender shared by the public contact form and the
 * platform access workflow. Credentials stay on the server; the browser never
 * receives the authorization code. The existing deployment uses smtp.163.com:465.
 */

export type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  to: string;
  /** Optional local capture for verification environments; never used in production. */
  captureDir?: string;
};

export type OutgoingMail = {
  to: string;
  subject: string;
  body: string;
  replyTo?: string;
  source?: string;
};

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function responseCode(line: string | undefined): number | null {
  const match = line?.match(/^(\d{3})/);
  return match ? Number(match[1]) : null;
}

export function encodeHeader(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function base64Body(value: string): string {
  const encoded = Buffer.from(value.replace(/\r\n/g, "\n"), "utf8").toString("base64");
  return encoded.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function dotStuff(value: string): string {
  return value.replace(/^\./gm, "..");
}

type Waiter = {
  resolve: (lines: string[]) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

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

    // A multiline reply ends on the first line whose code is followed by a space.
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
    if (code !== 250) throw new Error(`SMTP ${code ?? "???"}: ${lines.join(" | ")}`);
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

export async function loadSmtpConfig(): Promise<SmtpConfig | null> {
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
  const to = typeof raw.to === "string" && raw.to.trim() ? raw.to.trim() : "17317263334@163.com";
  const fromName =
    typeof raw.from === "string" && raw.from.trim() ? raw.from.trim() : "WYX website inquiry";
  const port = typeof raw.port === "number" ? raw.port : 465;

  const captureDir = typeof raw.captureDir === "string" && raw.captureDir.trim() ? raw.captureDir.trim() : undefined;
  if (captureDir) {
    return {
      host,
      port,
      user: user || "noreply@wyxbionexus.com",
      pass,
      from: `${encodeHeader(fromName)} <${user || "noreply@wyxbionexus.com"}>`,
      to,
      captureDir,
    };
  }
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

export async function sendTextEmail(mail: OutgoingMail): Promise<void> {
  const config = await loadSmtpConfig();
  if (!config) throw new Error("Server-side email delivery is not configured");
  if (!EMAIL_RE.test(mail.to)) throw new Error("Invalid recipient address");

  const replyTo = mail.replyTo && EMAIL_RE.test(mail.replyTo) ? mail.replyTo : config.user;
  const message = [
    `From: ${config.from}`,
    `To: <${mail.to}>`,
    `Reply-To: <${replyTo}>`,
    `Subject: ${encodeHeader(mail.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@wyx-platform>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    `X-WYX-Source: ${String(mail.source || "wyx-platform").replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "wyx-platform"}`,
    "",
    base64Body(mail.body),
  ].join("\r\n");

  if (config.captureDir) {
    await mkdir(config.captureDir, { recursive: true });
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.eml`;
    await writeFile(path.join(config.captureDir, filename), message, "utf8");
    return;
  }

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
    await session.command(`RCPT TO:<${mail.to}>`, [250, 251]);
    await session.command("DATA", [354]);

    await session.sendData(message);
    session.quit();
  } finally {
    socket.destroy();
  }
}
