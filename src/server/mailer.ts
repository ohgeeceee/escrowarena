import net from "node:net";
import tls from "node:tls";
import { randomBytes } from "node:crypto";

export type SendMailInput = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type SendMailResult =
  | { delivered: true; mode: "smtp" }
  | { delivered: false; mode: "dev-preview" | "unconfigured"; reason?: string };

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim());
}

type SmtpSocket = net.Socket | tls.TLSSocket;

function createLineReader(socket: SmtpSocket) {
  let buffer = "";
  const waiters: ((line: string) => void)[] = [];
  const queue: string[] = [];
  let closedErr: Error | null = null;

  const onData = (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    let idx: number;
    while ((idx = buffer.indexOf("\r\n")) !== -1) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const waiter = waiters.shift();
      if (waiter) waiter(line);
      else queue.push(line);
    }
  };

  const onError = (err: Error) => {
    closedErr = err;
    while (waiters.length > 0) {
      waiters.shift()?.("");
    }
  };

  socket.on("data", onData);
  socket.on("error", onError);

  async function readResponse(): Promise<{ code: number; lines: string[] }> {
    const lines: string[] = [];
    while (true) {
      const line =
        queue.length > 0
          ? queue.shift()!
          : await new Promise<string>((resolve, reject) => {
              if (closedErr) return reject(closedErr);
              waiters.push(resolve);
            });
      if (closedErr) throw closedErr;
      lines.push(line);
      if (line.length >= 4 && line[3] === " ") {
        return { code: Number(line.slice(0, 3)), lines };
      }
    }
  }

  function detach() {
    socket.off("data", onData);
    socket.off("error", onError);
  }

  return { readResponse, detach };
}

function sendLine(socket: SmtpSocket, line: string): void {
  socket.write(`${line}\r\n`, "utf8");
}

function extractAddress(addr: string): string {
  const match = addr.match(/<([^>]+)>/);
  return (match ? match[1] : addr).trim();
}

function dotStuff(body: string): string {
  return body.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
}

async function sendViaSmtp(input: SendMailInput): Promise<void> {
  const host = process.env.SMTP_HOST!.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === "1" || process.env.SMTP_SECURE === "true" || port === 465;
  const user = process.env.SMTP_USER?.trim() || "";
  const pass = process.env.SMTP_PASS?.trim() || "";
  const from = process.env.SMTP_FROM?.trim() || "Escrow Arena <no-reply@escrowarena.com>";

  let socket: SmtpSocket = await new Promise((resolve, reject) => {
    const sock = secure
      ? tls.connect({ host, port, servername: host }, () => resolve(sock))
      : net.connect({ host, port }, () => resolve(sock));
    sock.setTimeout(12_000, () => sock.destroy(new Error("SMTP connection timed out")));
    sock.once("error", reject);
  });

  let reader = createLineReader(socket);

  const expectCode = async (allowed: number[], cmd?: string) => {
    if (cmd !== undefined) sendLine(socket, cmd);
    const res = await reader.readResponse();
    if (!allowed.includes(res.code)) {
      throw new Error(`SMTP error (${res.code}): ${res.lines.join(" | ")}`);
    }
    return res;
  };

  try {
    await expectCode([220]);
    let ehlo = await expectCode([250], "EHLO escrowarena.local");

    const supportsStartTls = ehlo.lines.some((l) => /STARTTLS/i.test(l));
    if (!secure && supportsStartTls) {
      await expectCode([220], "STARTTLS");
      reader.detach();
      socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const tlsSock = tls.connect({ socket, servername: host }, () => resolve(tlsSock));
        tlsSock.once("error", reject);
      });
      reader = createLineReader(socket);
      ehlo = await expectCode([250], "EHLO escrowarena.local");
    }

    if (user && pass) {
      const supportsPlain = ehlo.lines.some((l) => /AUTH.*\bPLAIN\b/i.test(l));
      if (supportsPlain) {
        const token = Buffer.from(`\u0000${user}\u0000${pass}`, "utf8").toString("base64");
        await expectCode([235], `AUTH PLAIN ${token}`);
      } else {
        await expectCode([334], "AUTH LOGIN");
        await expectCode([334], Buffer.from(user, "utf8").toString("base64"));
        await expectCode([235], Buffer.from(pass, "utf8").toString("base64"));
      }
    }

    await expectCode([250], `MAIL FROM:<${extractAddress(from)}>`);
    await expectCode([250, 251], `RCPT TO:<${extractAddress(input.to)}>`);
    await expectCode([354], "DATA");

    const boundary = `escrow-${randomBytes(8).toString("hex")}`;
    const message = [
      `From: ${from}`,
      `To: ${input.to}`,
      `Subject: ${input.subject.replace(/[\r\n]+/g, " ")}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${randomBytes(12).toString("hex")}@escrowarena.com>`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="utf-8"',
      "",
      input.text,
      "",
      `--${boundary}`,
      'Content-Type: text/html; charset="utf-8"',
      "",
      input.html,
      "",
      `--${boundary}--`,
    ].join("\r\n");

    socket.write(`${dotStuff(message)}\r\n.\r\n`, "utf8");
    const dataRes = await reader.readResponse();
    if (dataRes.code !== 250) {
      throw new Error(`SMTP DATA rejected (${dataRes.code}): ${dataRes.lines.join(" | ")}`);
    }

    await expectCode([221], "QUIT").catch(() => undefined);
  } finally {
    reader.detach();
    socket.end();
  }
}

export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  if (!isSmtpConfigured()) {
    console.info(
      `[mailer:dev-preview] SMTP_HOST not set. Email to ${input.to} | Subject: ${input.subject}\n${input.text}`,
    );
    return { delivered: false, mode: "dev-preview" };
  }

  try {
    await sendViaSmtp(input);
    return { delivered: true, mode: "smtp" };
  } catch (err) {
    console.error("[mailer] SMTP send failed:", err);
    return {
      delivered: false,
      mode: "unconfigured",
      reason: err instanceof Error ? err.message : "SMTP delivery failed",
    };
  }
}
