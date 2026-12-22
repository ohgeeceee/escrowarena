import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "./db";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/validate";
import type { KycStatus, UserRole } from "@/types/domain";

export const SESSION_COOKIE_NAME = "wager_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  avatarColor: string;
  twoFactorEnabled: boolean;
  kycStatus: KycStatus;
  createdAt: Date;
  wallet: {
    id: string;
    balanceCents: bigint;
    lockedCents: bigint;
  } | null;
};

export function isDevAuthEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_DEV_AUTH === "1";
}

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const value = part.slice(idx + 1).trim();
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

export function sessionCookieOptions(maxAge = SESSION_TTL_SECONDS) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await prisma.session.create({
    data: { tokenHash, userId, expiresAt },
  });

  return { token, expiresAt };
}

export async function destroySessionByToken(rawToken: string | null | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await prisma.session.deleteMany({ where: { tokenHash } });
}

export async function findSessionUserByToken(rawToken: string | null | undefined): Promise<AuthUser | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const session = await prisma.session.findUnique({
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
          kycStatus: true,
          createdAt: true,
          wallet: { select: { id: true, balanceCents: true, lockedCents: true } },
        },
      },
    },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.deleteMany({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  return session.user;
}

export function getTokenFromRequest(req: Request): string | null {
  return parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME);
}

/** Reads the authenticated user from a Route Handler Request (cookie only). */
export async function getSessionUser(req: Request): Promise<AuthUser | null> {
  const token = getTokenFromRequest(req);
  return findSessionUserByToken(token);
}

/** Reads the authenticated user from Next.js Server Components via async cookies(). */
export async function getServerSessionUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return findSessionUserByToken(token);
}

/**
 * Resolves the acting user id for gameplay and user endpoints.
 * Prefers the HttpOnly session cookie; falls back to `x-user-id` only outside
 * production (or when ALLOW_DEV_AUTH=1) so tests and local dev remain seamless.
 */
export async function requireUserId(req: Request): Promise<string> {
  const sessionUser = await getSessionUser(req);
  if (sessionUser) return sessionUser.id;

  if (isDevAuthEnabled()) {
    const headerUserId = req.headers.get("x-user-id")?.trim();
    if (headerUserId) {
      if (!isUuid(headerUserId)) {
        throw new AppError("UNAUTHENTICATED", 401, "x-user-id header must be a UUID");
      }
      return headerUserId;
    }
  }

  throw new AppError("UNAUTHENTICATED", 401, "Please sign in to continue");
}

/** Resolves the full authenticated user record (cookie, or dev x-user-id fallback). */
export async function requireUser(req: Request): Promise<AuthUser> {
  const sessionUser = await getSessionUser(req);
  if (sessionUser) return sessionUser;

  if (isDevAuthEnabled()) {
    const headerUserId = req.headers.get("x-user-id")?.trim();
    if (headerUserId) {
      if (!isUuid(headerUserId)) {
        throw new AppError("UNAUTHENTICATED", 401, "x-user-id header must be a UUID");
      }
      const user = await prisma.user.findUnique({
        where: { id: headerUserId },
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true,
          avatarColor: true,
          twoFactorEnabled: true,
          kycStatus: true,
          createdAt: true,
          wallet: { select: { id: true, balanceCents: true, lockedCents: true } },
        },
      });
      if (!user) throw new AppError("UNAUTHENTICATED", 401, "User not found");
      return user;
    }
  }

  throw new AppError("UNAUTHENTICATED", 401, "Please sign in to continue");
}

/** Strict admin guard: verifies role === 'ADMIN' in the database. */
export async function requireAdmin(req: Request): Promise<AuthUser> {
  const user = await requireUser(req);
  if (user.role !== "ADMIN") {
    throw new AppError("FORBIDDEN", 403, "Admin privileges required");
  }
  return user;
}
