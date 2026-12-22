import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./db";
import { hashPassword, verifyPassword } from "./password";
import {
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  formatSecretForDisplay,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  verifyTotpCode,
} from "./totp";
import { isSmtpConfigured, sendMail } from "./mailer";
import { isDevAuthEnabled } from "./auth";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/validate";
import type { KycDocumentType, KycStatus } from "@/types/domain";

export const AVATAR_COLORS = ["emerald", "amber", "sky", "violet", "rose", "zinc"] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes
const TWO_FACTOR_CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const TWO_FACTOR_MAX_ATTEMPTS = 5;
const MAX_AVATAR_DATA_URL_LENGTH = 550_000; // ~400KB binary
const MAX_KYC_IMAGE_DATA_URL_LENGTH = 2_800_000; // ~2MB binary

function sha256Hex(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function validateImageDataUrl(value: string, field: string, maxLen: number): string {
  const trimmed = value.trim();
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new AppError("VALIDATION_ERROR", 400, `${field} must be a PNG, JPEG, or WebP image`);
  }
  if (trimmed.length > maxLen) {
    throw new AppError(
      "VALIDATION_ERROR",
      400,
      `${field} is too large — please upload a smaller image`,
    );
  }
  return trimmed;
}

function validateDateOfBirth(dob: string): string {
  const trimmed = dob.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new AppError("VALIDATION_ERROR", 400, "Date of birth must be in YYYY-MM-DD format");
  }
  const [y, m, d] = trimmed.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() !== m - 1 ||
    parsed.getUTCDate() !== d
  ) {
    throw new AppError("VALIDATION_ERROR", 400, "Enter a valid calendar date of birth");
  }
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  const monthDiff = now.getUTCMonth() - (m - 1);
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < d)) {
    age--;
  }
  if (age < 18) {
    throw new AppError("AGE_RESTRICTED", 400, "You must be at least 18 years old to verify identity");
  }
  if (age > 120) {
    throw new AppError("VALIDATION_ERROR", 400, "Enter a valid date of birth");
  }
  return trimmed;
}

/* ── Profile & Sessions ──────────────────────────────────────────────────── */

export async function getAccountProfile(userId: string) {
  const [user, remainingBackupCodes, activeSessionCount, kycSubmissions] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        bio: true,
        country: true,
        avatarColor: true,
        avatarUrl: true,
        twoFactorEnabled: true,
        twoFactorEnabledAt: true,
        kycStatus: true,
        kycVerifiedAt: true,
        createdAt: true,
        wallet: { select: { balanceCents: true, lockedCents: true } },
      },
    }),
    prisma.twoFactorBackupCode.count({ where: { userId, usedAt: null } }),
    prisma.session.count({ where: { userId, expiresAt: { gt: new Date() } } }),
    prisma.kycSubmission.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        userId: true,
        status: true,
        fullLegalName: true,
        dateOfBirth: true,
        country: true,
        documentType: true,
        documentNumberLast4: true,
        documentBackData: true,
        selfieData: true,
        userNote: true,
        adminNote: true,
        reviewedById: true,
        reviewedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
  ]);

  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");

  return {
    ...user,
    remainingBackupCodes,
    activeSessionCount,
    kycSubmissions: kycSubmissions.map((s) => ({
      id: s.id,
      userId: s.userId,
      status: s.status,
      fullLegalName: s.fullLegalName,
      dateOfBirth: s.dateOfBirth,
      country: s.country,
      documentType: s.documentType,
      documentNumberLast4: s.documentNumberLast4,
      hasBackImage: Boolean(s.documentBackData),
      hasSelfieImage: Boolean(s.selfieData),
      userNote: s.userNote,
      adminNote: s.adminNote,
      reviewedById: s.reviewedById,
      reviewedAt: s.reviewedAt,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    })),
  };
}

export async function updateAccountProfile(
  userId: string,
  input: {
    displayName?: string;
    email?: string;
    currentPassword?: string;
    bio?: string | null;
    country?: string | null;
    avatarColor?: string;
    avatarUrl?: string | null;
  },
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, passwordHash: true },
  });
  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");

  const data: Record<string, unknown> = {};

  if (input.displayName !== undefined) {
    const name = input.displayName.trim();
    if (name.length < 2 || name.length > 32) {
      throw new AppError("VALIDATION_ERROR", 400, "Display name must be 2–32 characters");
    }
    data.displayName = name;
  }

  if (input.bio !== undefined) {
    const bio = input.bio === null ? null : input.bio.trim() || null;
    if (bio && bio.length > 240) {
      throw new AppError("VALIDATION_ERROR", 400, "Bio must be at most 240 characters");
    }
    data.bio = bio;
  }

  if (input.country !== undefined) {
    const country = input.country === null ? null : input.country.trim() || null;
    if (country && country.length > 80) {
      throw new AppError("VALIDATION_ERROR", 400, "Country must be at most 80 characters");
    }
    data.country = country;
  }

  if (input.avatarColor !== undefined) {
    if (!(AVATAR_COLORS as readonly string[]).includes(input.avatarColor)) {
      throw new AppError("VALIDATION_ERROR", 400, "Invalid avatar color theme");
    }
    data.avatarColor = input.avatarColor;
  }

  if (input.avatarUrl !== undefined) {
    if (input.avatarUrl === null || input.avatarUrl.trim() === "") {
      data.avatarUrl = null;
    } else {
      data.avatarUrl = validateImageDataUrl(input.avatarUrl, "Avatar image", MAX_AVATAR_DATA_URL_LENGTH);
    }
  }

  if (input.email !== undefined) {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (normalizedEmail !== user.email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 120) {
        throw new AppError("VALIDATION_ERROR", 400, "Enter a valid email address");
      }
      if (user.passwordHash) {
        const ok = await verifyPassword(input.currentPassword ?? "", user.passwordHash);
        if (!ok) {
          throw new AppError(
            "INVALID_CREDENTIALS",
            401,
            "Enter your current password to change your email address",
          );
        }
      }
      const existing = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      if (existing && existing.id !== userId) {
        throw new AppError("EMAIL_TAKEN", 409, "That email address is already in use");
      }
      data.email = normalizedEmail;
    }
  }

  if (Object.keys(data).length > 0) {
    await prisma.user.update({ where: { id: userId }, data });
  }

  return getAccountProfile(userId);
}

export async function changeAccountPassword(input: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  keepSessionToken?: string | null;
}) {
  if (input.newPassword.length < 8 || input.newPassword.length > 128) {
    throw new AppError("VALIDATION_ERROR", 400, "New password must be 8–128 characters");
  }

  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, passwordHash: true },
  });
  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");

  if (user.passwordHash) {
    const valid = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!valid) {
      throw new AppError("INVALID_CREDENTIALS", 401, "Current password is incorrect");
    }
  }

  const nextHash = await hashPassword(input.newPassword);
  const keepTokenHash = input.keepSessionToken ? sha256Hex(input.keepSessionToken) : null;

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: nextHash },
    });
    // Revoke all other sessions for safety
    await tx.session.deleteMany({
      where: keepTokenHash
        ? { userId: user.id, tokenHash: { not: keepTokenHash } }
        : { userId: user.id },
    });
  });

  return { ok: true };
}

export async function revokeOtherSessions(userId: string, currentSessionToken?: string | null) {
  const currentHash = currentSessionToken ? sha256Hex(currentSessionToken) : null;
  const result = await prisma.session.deleteMany({
    where: currentHash ? { userId, tokenHash: { not: currentHash } } : { userId },
  });
  return { revokedCount: result.count };
}

/* ── Forgot / Reset Password ─────────────────────────────────────────────── */

export async function requestPasswordReset(input: { email: string; origin: string }) {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, email: true, displayName: true },
  });

  const smtpConfigured = isSmtpConfigured();

  // Always return a neutral success message when SMTP is enabled or in production
  if (!user) {
    return {
      ok: true,
      deliveryMode: smtpConfigured ? ("smtp" as const) : ("dev-preview" as const),
      message:
        "If an account exists for that email, a password reset link has been sent. Please check your inbox and spam folder.",
      devResetUrl: null as string | null,
    };
  }

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

  await prisma.$transaction(async (tx) => {
    // Invalidate previous unused reset tokens for this user
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });
  });

  const cleanOrigin = input.origin.replace(/\/+$/, "");
  const resetUrl = `${cleanOrigin}/reset-password?token=${encodeURIComponent(rawToken)}`;

  const mailResult = await sendMail({
    to: user.email,
    subject: "Reset your Escrow Arena password",
    text:
      `Hi ${user.displayName},\n\n` +
      `We received a request to reset the password for your Escrow Arena account.\n` +
      `Open this link within 30 minutes to choose a new password:\n\n${resetUrl}\n\n` +
      `If you didn't request this, you can safely ignore this email — your password has not changed.`,
    html:
      `<div style="font-family:system-ui,-apple-system,sans-serif;background:#0a0a0b;color:#f4f4f5;padding:32px;border-radius:16px;">` +
      `<h2 style="margin:0 0 12px;color:#10b981;">Escrow Arena Password Reset</h2>` +
      `<p style="margin:0 0 16px;color:#d4d4d8;">Hi ${user.displayName}, click the button below within 30 minutes to reset your password.</p>` +
      `<p style="margin:24px 0;"><a href="${resetUrl}" style="display:inline-block;padding:12px 20px;background:#10b981;color:#052e16;font-weight:700;text-decoration:none;border-radius:10px;">Reset Password</a></p>` +
      `<p style="margin:0;font-size:12px;color:#71717a;">If you didn't request this reset, ignore this email.</p>` +
      `</div>`,
  });

  const allowDevPreview = !mailResult.delivered && isDevAuthEnabled();

  return {
    ok: true,
    deliveryMode: mailResult.delivered ? ("smtp" as const) : ("dev-preview" as const),
    message: mailResult.delivered
      ? "If an account exists for that email, a password reset link has been sent. Please check your inbox."
      : allowDevPreview
        ? "SMTP is not configured in this local environment — use the direct reset link preview below (expires in 30 minutes)."
        : "If an account exists for that email, a password reset link has been dispatched.",
    devResetUrl: allowDevPreview ? resetUrl : null,
  };
}

export async function inspectPasswordResetToken(rawToken: string) {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 16) {
    return { valid: false as const, reason: "Invalid reset link." };
  }
  const tokenHash = sha256Hex(trimmed);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: {
      user: { select: { email: true, displayName: true, twoFactorEnabled: true } },
    },
  });
  if (!record) return { valid: false as const, reason: "This reset link is invalid or does not exist." };
  if (record.usedAt) return { valid: false as const, reason: "This reset link has already been used." };
  if (record.expiresAt.getTime() <= Date.now()) {
    return { valid: false as const, reason: "This reset link has expired. Please request a new one." };
  }
  return {
    valid: true as const,
    email: record.user.email,
    displayName: record.user.displayName,
    twoFactorEnabled: record.user.twoFactorEnabled,
    expiresAt: record.expiresAt,
  };
}

export async function resetPasswordWithToken(input: { token: string; newPassword: string }) {
  const trimmed = input.token.trim();
  if (!trimmed || trimmed.length < 16) {
    throw new AppError("INVALID_TOKEN", 400, "Invalid or malformed password reset token");
  }
  if (input.newPassword.length < 8 || input.newPassword.length > 128) {
    throw new AppError("VALIDATION_ERROR", 400, "New password must be 8–128 characters");
  }

  const tokenHash = sha256Hex(trimmed);
  const newHash = await hashPassword(input.newPassword);
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    const record = await tx.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, usedAt: true, expiresAt: true },
    });
    if (!record || record.usedAt || record.expiresAt.getTime() <= now.getTime()) {
      throw new AppError("INVALID_TOKEN", 400, "This password reset link is invalid or has expired");
    }

    // Atomic single-use claim
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) {
      throw new AppError("INVALID_TOKEN", 400, "This password reset link has already been used");
    }

    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash: newHash },
    });

    // Invalidate all existing sessions and any remaining unused reset tokens
    await tx.session.deleteMany({ where: { userId: record.userId } });
    await tx.passwordResetToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: now },
    });

    return { userId: record.userId };
  });

  return { ok: true, userId: result.userId };
}

/* ── Two-Factor Authentication (TOTP + Backup Codes) ─────────────────────── */

export async function beginTwoFactorSetup(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, twoFactorEnabled: true },
  });
  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");
  if (user.twoFactorEnabled) {
    throw new AppError("INVALID_STATE", 409, "Two-factor authentication is already enabled");
  }

  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret);
  await prisma.user.update({
    where: { id: user.id },
    data: { twoFactorPendingSecret: encrypted },
  });

  return {
    secret,
    formattedSecret: formatSecretForDisplay(secret),
    otpauthUri: buildOtpAuthUri({ email: user.email, secret }),
  };
}

export async function confirmTwoFactorSetup(userId: string, code: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, twoFactorEnabled: true, twoFactorPendingSecret: true },
  });
  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");
  if (user.twoFactorEnabled) {
    throw new AppError("INVALID_STATE", 409, "Two-factor authentication is already enabled");
  }
  if (!user.twoFactorPendingSecret) {
    throw new AppError("INVALID_STATE", 400, "Start 2FA setup first before verifying a code");
  }

  const pendingSecret = decryptTotpSecret(user.twoFactorPendingSecret);
  if (!verifyTotpCode(pendingSecret, code)) {
    throw new AppError("INVALID_2FA_CODE", 400, "Invalid 6-digit authenticator code. Please try again.");
  }

  const backupCodes = generateBackupCodes(8);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        twoFactorEnabled: true,
        twoFactorSecret: user.twoFactorPendingSecret,
        twoFactorPendingSecret: null,
        twoFactorEnabledAt: now,
      },
    });
    await tx.twoFactorBackupCode.deleteMany({ where: { userId: user.id } });
    await tx.twoFactorBackupCode.createMany({
      data: backupCodes.map((raw) => ({
        userId: user.id,
        codeHash: hashBackupCode(user.id, raw),
      })),
    });
  });

  return {
    enabled: true,
    enabledAt: now,
    backupCodes,
  };
}

async function verifyTotpOrConsumeBackupInTx(
  userId: string,
  encryptedSecret: string,
  rawCode: string,
): Promise<"totp" | "backup" | null> {
  const secret = decryptTotpSecret(encryptedSecret);
  if (verifyTotpCode(secret, rawCode)) {
    return "totp";
  }

  const codeHash = hashBackupCode(userId, rawCode);
  const now = new Date();
  const matched = await prisma.twoFactorBackupCode.findFirst({
    where: { userId, codeHash, usedAt: null },
    select: { id: true },
  });
  if (!matched) return null;

  const claimed = await prisma.twoFactorBackupCode.updateMany({
    where: { id: matched.id, usedAt: null },
    data: { usedAt: now },
  });
  return claimed.count === 1 ? "backup" : null;
}

export async function disableTwoFactor(input: { userId: string; password: string; code: string }) {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, passwordHash: true, twoFactorEnabled: true, twoFactorSecret: true },
  });
  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");
  if (!user.twoFactorEnabled || !user.twoFactorSecret) {
    throw new AppError("INVALID_STATE", 409, "Two-factor authentication is not enabled");
  }

  if (user.passwordHash) {
    const passOk = await verifyPassword(input.password, user.passwordHash);
    if (!passOk) {
      throw new AppError("INVALID_CREDENTIALS", 401, "Current password is incorrect");
    }
  }

  const verifiedMethod = await verifyTotpOrConsumeBackupInTx(user.id, user.twoFactorSecret, input.code);
  if (!verifiedMethod) {
    throw new AppError("INVALID_2FA_CODE", 400, "Invalid authenticator or backup recovery code");
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorPendingSecret: null,
        twoFactorEnabledAt: null,
      },
    });
    await tx.twoFactorBackupCode.deleteMany({ where: { userId: user.id } });
    await tx.twoFactorChallenge.deleteMany({ where: { userId: user.id } });
  });

  return { enabled: false };
}

export async function regenerateBackupCodes(input: { userId: string; password: string; code: string }) {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, passwordHash: true, twoFactorEnabled: true, twoFactorSecret: true },
  });
  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");
  if (!user.twoFactorEnabled || !user.twoFactorSecret) {
    throw new AppError("INVALID_STATE", 409, "Enable 2FA before regenerating backup codes");
  }

  if (user.passwordHash) {
    const passOk = await verifyPassword(input.password, user.passwordHash);
    if (!passOk) {
      throw new AppError("INVALID_CREDENTIALS", 401, "Current password is incorrect");
    }
  }

  const secret = decryptTotpSecret(user.twoFactorSecret);
  if (!verifyTotpCode(secret, input.code)) {
    throw new AppError("INVALID_2FA_CODE", 400, "Enter a valid 6-digit code from your authenticator app");
  }

  const backupCodes = generateBackupCodes(8);
  await prisma.$transaction(async (tx) => {
    await tx.twoFactorBackupCode.deleteMany({ where: { userId: user.id } });
    await tx.twoFactorBackupCode.createMany({
      data: backupCodes.map((raw) => ({
        userId: user.id,
        codeHash: hashBackupCode(user.id, raw),
      })),
    });
  });

  return { backupCodes };
}

export async function createTwoFactorLoginChallenge(userId: string) {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + TWO_FACTOR_CHALLENGE_TTL_MS);

  await prisma.twoFactorChallenge.create({
    data: { userId, tokenHash, expiresAt },
  });

  return { challengeToken: rawToken, expiresAt };
}

export async function verifyTwoFactorLoginChallenge(input: { challengeToken: string; code: string }) {
  const tokenHash = sha256Hex(input.challengeToken.trim());
  const now = new Date();

  const challenge = await prisma.twoFactorChallenge.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true,
          avatarColor: true,
          twoFactorEnabled: true,
          twoFactorSecret: true,
          kycStatus: true,
          createdAt: true,
          wallet: { select: { balanceCents: true, lockedCents: true } },
        },
      },
    },
  });

  if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() <= now.getTime()) {
    throw new AppError(
      "CHALLENGE_EXPIRED",
      401,
      "Your 2FA verification session expired. Please sign in again.",
    );
  }
  if (challenge.attempts >= TWO_FACTOR_MAX_ATTEMPTS) {
    throw new AppError(
      "TOO_MANY_ATTEMPTS",
      429,
      "Too many invalid 2FA attempts. Please sign in again.",
    );
  }
  if (!challenge.user.twoFactorEnabled || !challenge.user.twoFactorSecret) {
    throw new AppError("INVALID_STATE", 400, "2FA is not enabled on this account");
  }

  const method = await verifyTotpOrConsumeBackupInTx(
    challenge.user.id,
    challenge.user.twoFactorSecret,
    input.code,
  );
  if (!method) {
    await prisma.twoFactorChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    throw new AppError("INVALID_2FA_CODE", 401, "Invalid 2FA or backup recovery code");
  }

  const claimed = await prisma.twoFactorChallenge.updateMany({
    where: { id: challenge.id, consumedAt: null },
    data: { consumedAt: now },
  });
  if (claimed.count !== 1) {
    throw new AppError("CHALLENGE_EXPIRED", 401, "This verification challenge has already been used");
  }

  return {
    method,
    user: {
      id: challenge.user.id,
      email: challenge.user.email,
      displayName: challenge.user.displayName,
      role: challenge.user.role,
      avatarColor: challenge.user.avatarColor,
      twoFactorEnabled: challenge.user.twoFactorEnabled,
      kycStatus: challenge.user.kycStatus,
      createdAt: challenge.user.createdAt,
      wallet: challenge.user.wallet,
    },
  };
}

/* ── Identity Verification (KYC) ─────────────────────────────────────────── */

export async function submitKycVerification(input: {
  userId: string;
  fullLegalName: string;
  dateOfBirth: string;
  country: string;
  documentType: KycDocumentType;
  documentNumber: string;
  documentFrontData: string;
  documentBackData?: string | null;
  selfieData?: string | null;
  userNote?: string | null;
}) {
  if (!isUuid(input.userId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid userId");

  const fullLegalName = input.fullLegalName.trim();
  if (fullLegalName.length < 2 || fullLegalName.length > 120) {
    throw new AppError("VALIDATION_ERROR", 400, "Full legal name must be 2–120 characters");
  }
  const dateOfBirth = validateDateOfBirth(input.dateOfBirth);
  const country = input.country.trim();
  if (country.length < 2 || country.length > 80) {
    throw new AppError("VALIDATION_ERROR", 400, "Country must be 2–80 characters");
  }
  const cleanDocNumber = input.documentNumber.trim().replace(/\s+/g, "");
  if (cleanDocNumber.length < 4 || cleanDocNumber.length > 40) {
    throw new AppError("VALIDATION_ERROR", 400, "Document number must be at least 4 characters");
  }
  const documentNumberLast4 = cleanDocNumber.slice(-4).toUpperCase();

  const documentFrontData = validateImageDataUrl(
    input.documentFrontData,
    "Front of ID document",
    MAX_KYC_IMAGE_DATA_URL_LENGTH,
  );
  const documentBackData = input.documentBackData?.trim()
    ? validateImageDataUrl(input.documentBackData, "Back of ID document", MAX_KYC_IMAGE_DATA_URL_LENGTH)
    : null;
  const selfieData = input.selfieData?.trim()
    ? validateImageDataUrl(input.selfieData, "Selfie photo", MAX_KYC_IMAGE_DATA_URL_LENGTH)
    : null;
  const userNote = input.userNote?.trim() ? input.userNote.trim().slice(0, 300) : null;

  return prisma.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: input.userId },
        select: { id: true, kycStatus: true },
      });
      if (!user) throw new AppError("NOT_FOUND", 404, "User not found");
      if (user.kycStatus === "VERIFIED") {
        throw new AppError("INVALID_STATE", 409, "Your identity is already verified");
      }
      if (user.kycStatus === "PENDING") {
        throw new AppError(
          "INVALID_STATE",
          409,
          "You already have an identity verification under review",
        );
      }

      const submission = await tx.kycSubmission.create({
        data: {
          userId: user.id,
          status: "PENDING",
          fullLegalName,
          dateOfBirth,
          country,
          documentType: input.documentType,
          documentNumberLast4,
          documentFrontData,
          documentBackData,
          selfieData,
          userNote,
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { kycStatus: "PENDING" },
      });

      return submission;
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}

export async function listUserKycSubmissions(userId: string) {
  const [user, submissions] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { kycStatus: true, kycVerifiedAt: true },
    }),
    prisma.kycSubmission.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        userId: true,
        status: true,
        fullLegalName: true,
        dateOfBirth: true,
        country: true,
        documentType: true,
        documentNumberLast4: true,
        documentBackData: true,
        selfieData: true,
        userNote: true,
        adminNote: true,
        reviewedById: true,
        reviewedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
  ]);
  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");
  return {
    kycStatus: user.kycStatus,
    kycVerifiedAt: user.kycVerifiedAt,
    submissions: submissions.map((s) => ({
      ...s,
      hasBackImage: Boolean(s.documentBackData),
      hasSelfieImage: Boolean(s.selfieData),
      documentBackData: undefined,
      selfieData: undefined,
    })),
  };
}

export async function listAdminKycSubmissions() {
  return prisma.kycSubmission.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 100,
    include: {
      user: { select: { id: true, displayName: true, email: true, kycStatus: true } },
      reviewedBy: { select: { id: true, displayName: true, email: true } },
    },
  });
}

export async function reviewKycSubmission(input: {
  submissionId: string;
  adminId: string;
  decision: "APPROVE" | "REJECT";
  adminNote?: string | null;
}) {
  if (!isUuid(input.submissionId)) {
    throw new AppError("VALIDATION_ERROR", 400, "Invalid KYC submission id");
  }
  const adminNote = input.adminNote?.trim() ? input.adminNote.trim().slice(0, 300) : null;
  if (input.decision === "REJECT" && !adminNote) {
    throw new AppError(
      "VALIDATION_ERROR",
      400,
      "Please include a short rejection reason so the user knows what to fix",
    );
  }

  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; userId: string; status: KycStatus }[]>`
        SELECT id, "userId", status
          FROM "KycSubmission"
         WHERE id = ${input.submissionId}::uuid
         FOR UPDATE
      `;
      const row = rows[0];
      if (!row) throw new AppError("NOT_FOUND", 404, "KYC submission not found");

      const targetStatus: KycStatus = input.decision === "APPROVE" ? "VERIFIED" : "REJECTED";
      if (row.status === targetStatus) {
        const existing = await tx.kycSubmission.findUniqueOrThrow({ where: { id: row.id } });
        return { submission: existing, replayed: true };
      }
      if (row.status !== "PENDING") {
        throw new AppError(
          "INVALID_STATE",
          409,
          `Cannot review a submission that is already ${row.status.toLowerCase()}`,
        );
      }

      const now = new Date();
      const updated = await tx.kycSubmission.update({
        where: { id: row.id },
        data: {
          status: targetStatus,
          adminNote,
          reviewedById: input.adminId,
          reviewedAt: now,
        },
      });

      await tx.user.update({
        where: { id: row.userId },
        data: {
          kycStatus: targetStatus,
          kycVerifiedAt: targetStatus === "VERIFIED" ? now : null,
        },
      });

      return { submission: updated, replayed: false };
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}
