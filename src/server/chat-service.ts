import { prisma } from "./db";
import { CHAT_EVENTS_CHANNEL } from "./channels";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/validate";
import type { UserRole } from "@/types/domain";

export const CHAT_MAX_LENGTH = 400;
export const CHAT_DEFAULT_LIMIT = 50;
export const CHAT_MAX_LIMIT = 100;

const RATE_WINDOW_MS = 10_000;
const RATE_MAX_MESSAGES_PER_WINDOW = 5;
const RATE_MIN_INTERVAL_MS = 800;
const DUPLICATE_WINDOW_MS = 5_000;

export type PublicChatMessage = {
  id: string;
  roomKey: string;
  tableId: string | null;
  body: string;
  createdAt: string;
  user: {
    id: string;
    displayName: string;
    role: UserRole;
  };
};

export type ParsedChatRoom = {
  roomKey: string;
  tableId: string | null;
};

/**
 * Validates a chat room identifier.
 * Supported rooms:
 *  - "global" (arena-wide lobby chat)
 *  - "table:<uuid>" (per-table live match & waiting-room chat)
 */
export function parseChatRoomKey(raw?: string | null): ParsedChatRoom {
  const value = (raw ?? "global").trim();
  if (!value || value === "global") {
    return { roomKey: "global", tableId: null };
  }
  if (value.startsWith("table:")) {
    const tableId = value.slice("table:".length);
    if (isUuid(tableId)) {
      const normalized = tableId.toLowerCase();
      return { roomKey: `table:${normalized}`, tableId: normalized };
    }
  }
  throw new AppError("INVALID_CHAT_ROOM", 400, "Invalid chat room identifier");
}

/** Strips control chars, collapses line-breaks/excess whitespace, and checks bounds. */
export function sanitizeChatBody(raw: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length === 0) {
    throw new AppError("EMPTY_MESSAGE", 400, "Message cannot be empty");
  }
  if (cleaned.length > CHAT_MAX_LENGTH) {
    throw new AppError(
      "MESSAGE_TOO_LONG",
      400,
      `Message must be ${CHAT_MAX_LENGTH} characters or fewer`,
    );
  }
  return cleaned;
}

function parsePositiveBigInt(raw: string | null | undefined, label: string): bigint | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  if (!/^\d+$/.test(raw)) {
    throw new AppError("VALIDATION_ERROR", 400, `${label} must be a positive integer`);
  }
  const value = BigInt(raw);
  if (value <= 0n) {
    throw new AppError("VALIDATION_ERROR", 400, `${label} must be a positive integer`);
  }
  return value;
}

function toPublicMessage(row: {
  id: bigint;
  roomKey: string;
  tableId: string | null;
  body: string;
  createdAt: Date;
  user: { id: string; displayName: string; role: UserRole };
}): PublicChatMessage {
  return {
    id: row.id.toString(),
    roomKey: row.roomKey,
    tableId: row.tableId,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    user: {
      id: row.user.id,
      displayName: row.user.displayName,
      role: row.user.role,
    },
  };
}

export async function listChatMessages(params: {
  room?: string | null;
  limit?: number;
  afterId?: string | null;
  beforeId?: string | null;
}): Promise<{ roomKey: string; messages: PublicChatMessage[]; hasMore: boolean }> {
  const { roomKey, tableId } = parseChatRoomKey(params.room);
  const rawLimit = params.limit ?? CHAT_DEFAULT_LIMIT;
  const limit = Math.max(1, Math.min(CHAT_MAX_LIMIT, Math.trunc(rawLimit) || CHAT_DEFAULT_LIMIT));

  const afterId = parsePositiveBigInt(params.afterId, "afterId");
  const beforeId = parsePositiveBigInt(params.beforeId, "beforeId");

  if (tableId) {
    const table = await prisma.table.findUnique({ where: { id: tableId }, select: { id: true } });
    if (!table) {
      throw new AppError("TABLE_NOT_FOUND", 404, "Table not found");
    }
  }

  if (afterId !== undefined) {
    const rows = await prisma.chatMessage.findMany({
      where: {
        roomKey,
        deletedAt: null,
        id: { gt: afterId },
      },
      include: {
        user: { select: { id: true, displayName: true, role: true } },
      },
      orderBy: { id: "asc" },
      take: limit,
    });
    return {
      roomKey,
      messages: rows.map(toPublicMessage),
      hasMore: false,
    };
  }

  const rows = await prisma.chatMessage.findMany({
    where: {
      roomKey,
      deletedAt: null,
      ...(beforeId !== undefined ? { id: { lt: beforeId } } : {}),
    },
    include: {
      user: { select: { id: true, displayName: true, role: true } },
    },
    orderBy: { id: "desc" },
    take: limit + 1,
  });

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  slice.reverse();

  return {
    roomKey,
    messages: slice.map(toPublicMessage),
    hasMore,
  };
}

export async function postChatMessage(params: {
  userId: string;
  userRole: UserRole;
  room?: string | null;
  body: string;
}): Promise<PublicChatMessage> {
  const { roomKey, tableId } = parseChatRoomKey(params.room);
  const body = sanitizeChatBody(params.body);

  return prisma.$transaction(async (tx) => {
    if (tableId) {
      const table = await tx.table.findUnique({ where: { id: tableId }, select: { id: true } });
      if (!table) {
        throw new AppError("TABLE_NOT_FOUND", 404, "Table not found");
      }
    }

    // Production anti-spam & burst rate limiting (admins bypass cooldown).
    if (params.userRole !== "ADMIN") {
      const now = Date.now();
      const windowStart = new Date(now - RATE_WINDOW_MS);
      const recent = await tx.chatMessage.findMany({
        where: {
          userId: params.userId,
          createdAt: { gte: windowStart },
        },
        select: { id: true, roomKey: true, body: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: RATE_MAX_MESSAGES_PER_WINDOW + 1,
      });

      if (recent.length >= RATE_MAX_MESSAGES_PER_WINDOW) {
        throw new AppError(
          "RATE_LIMITED",
          429,
          "You're sending messages too fast — please wait a few seconds.",
        );
      }

      const latest = recent[0];
      if (latest) {
        const elapsedMs = now - latest.createdAt.getTime();
        if (elapsedMs < RATE_MIN_INTERVAL_MS) {
          throw new AppError(
            "RATE_LIMITED",
            429,
            "Please wait a moment before sending another message.",
          );
        }
        if (
          elapsedMs < DUPLICATE_WINDOW_MS &&
          latest.roomKey === roomKey &&
          latest.body === body
        ) {
          throw new AppError(
            "DUPLICATE_MESSAGE",
            429,
            "You just sent that message — avoid repeating it.",
          );
        }
      }
    }

    const created = await tx.chatMessage.create({
      data: {
        roomKey,
        tableId,
        userId: params.userId,
        body,
      },
      include: {
        user: { select: { id: true, displayName: true, role: true } },
      },
    });

    await tx.$executeRaw`SELECT pg_notify(${CHAT_EVENTS_CHANNEL}, ${`msg:${roomKey}:${created.id.toString()}`})`;

    return toPublicMessage(created);
  });
}

export async function deleteChatMessage(params: {
  messageId: string;
  actorId: string;
  actorRole: UserRole;
}): Promise<{ id: string; roomKey: string }> {
  const id = parsePositiveBigInt(params.messageId, "messageId");
  if (id === undefined) {
    throw new AppError("VALIDATION_ERROR", 400, "Invalid message id");
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.chatMessage.findUnique({
      where: { id },
      select: { id: true, userId: true, roomKey: true, deletedAt: true },
    });

    if (!existing || existing.deletedAt !== null) {
      throw new AppError("MESSAGE_NOT_FOUND", 404, "Message not found");
    }

    if (params.actorRole !== "ADMIN" && existing.userId !== params.actorId) {
      throw new AppError("FORBIDDEN", 403, "You can only delete your own messages");
    }

    await tx.chatMessage.update({
      where: { id: existing.id },
      data: {
        deletedAt: new Date(),
        deletedBy: params.actorId,
      },
    });

    await tx.$executeRaw`SELECT pg_notify(${CHAT_EVENTS_CHANNEL}, ${`del:${existing.roomKey}:${existing.id.toString()}`})`;

    return { id: existing.id.toString(), roomKey: existing.roomKey };
  });
}
