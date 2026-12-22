import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BACKUP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const ISSUER_NAME = "Escrow Arena";

/** RFC 4648 Base32 encoder (no padding, standard for otpauth:// URIs). */
export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

/** RFC 4648 Base32 decoder (ignores whitespace and '=' padding). */
export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=-]+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error("Invalid Base32 character in TOTP secret");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Generates a 160-bit (20-byte) RFC 4226/6238 compliant Base32 TOTP secret. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** Formats a Base32 secret into 4-char groups for easy manual entry. */
export function formatSecretForDisplay(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

/** Builds a standard otpauth:// URI for Google Authenticator / Authy / 1Password / Apple Passwords. */
export function buildOtpAuthUri(input: { email: string; secret: string; issuer?: string }): string {
  const issuer = input.issuer ?? ISSUER_NAME;
  const label = encodeURIComponent(`${issuer}:${input.email}`);
  const params = new URLSearchParams({
    secret: input.secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** Computes a 6-digit RFC 6238 TOTP code for a given Base32 secret and timestamp. */
export function generateTotpCode(secret: string, timestampMs = Date.now(), stepOffset = 0): string {
  const key = base32Decode(secret);
  const counter = BigInt(Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS) + stepOffset);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter, 0);

  const hmac = createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(codeInt % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

/**
 * Timing-safe verification of a 6-digit TOTP code across [-window, +window] 30s steps.
 * Default window=1 tolerates +/- 30 seconds of client clock skew.
 */
export function verifyTotpCode(secret: string, rawCode: string, timestampMs = Date.now(), window = 1): boolean {
  const normalized = rawCode.replace(/[\s-]+/g, "");
  if (!/^\d{6}$/.test(normalized)) return false;
  const actualBuf = Buffer.from(normalized, "utf8");

  let matched = false;
  for (let offset = -window; offset <= window; offset++) {
    const expected = generateTotpCode(secret, timestampMs, offset);
    const expectedBuf = Buffer.from(expected, "utf8");
    if (actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf)) {
      matched = true;
    }
  }
  return matched;
}

/** Generates N human-readable single-use backup recovery codes (XXXX-XXXX). */
export function generateBackupCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(8);
    let raw = "";
    for (let j = 0; j < 8; j++) {
      raw += BACKUP_ALPHABET[bytes[j] % BACKUP_ALPHABET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

/** Normalizes and hashes a backup code scoped to userId so codes are never stored in plaintext. */
export function hashBackupCode(userId: string, rawCode: string): string {
  const normalized = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return createHash("sha256").update(`backup:${userId}:${normalized}`).digest("hex");
}

/* ── AES-256-GCM encryption for resting TOTP secrets in Postgres ────────── */

function deriveEncryptionKey(): Buffer {
  const seed =
    process.env.AUTH_ENCRYPTION_KEY?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    "escrow-arena-dev-encryption-key";
  return createHash("sha256").update(`totp-enc-v1:${seed}`).digest();
}

export function encryptTotpSecret(plaintextSecret: string): string {
  const key = deriveEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextSecret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptTotpSecret(stored: string): string {
  const parts = stored.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Unsupported encrypted TOTP secret format");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = deriveEncryptionKey();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}
