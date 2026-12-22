import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer } from "socket.io";
import pg from "pg";
import { CHAT_EVENTS_CHANNEL, TABLE_EVENTS_CHANNEL } from "./channels";
import { getPgSslOption, toPgConnectionString } from "./pg-url";

/**
 * Realtime fan-out.
 *
 * One Socket.IO server is attached to the HTTP server. Clients subscribe to a
 * table room (`subscribe` with `{ tableId }`). A dedicated pg connection LISTENs
 * on `wager_table_events`; every committed TableEvent emits a NOTIFY with
 * `${tableId}:${eventId}`. On notification we load the new rows after the last
 * id broadcast for that table and push them to the room as `table:event`.
 *
 * Why LISTEN/NOTIFY instead of an in-process emitter:
 *  - NOTIFY is transactional: clients only see committed state.
 *  - Any process that writes events (web server, separate worker running
 *    timeouts) reaches every connected socket without shared memory.
 *  - Notifications only carry an id, so bursts are coalesced and the database
 *    remains the source of truth. Events are never lost for a connected client
 *    as long as the listener is up; if the listener reconnects we emit
 *    `server:resync` so clients refetch state.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROOM_PREFIX = "table:";
const CHAT_ROOM_PREFIX = "chat:";
const MAX_EVENTS_PER_BATCH = 500;
const MAX_CHAT_PER_BATCH = 200;
const RECONNECT_DELAY_MS = 2_000;
const FLUSH_DELAY_MS = 10;

export type RealtimeTableEvent = {
  id: string;
  tableId: string;
  type: string;
  actorId: string | null;
  payload: unknown;
  createdAt: string;
};

export type RealtimeChatMessage = {
  id: string;
  roomKey: string;
  tableId: string | null;
  body: string;
  createdAt: string;
  user: {
    id: string;
    displayName: string;
    role: "USER" | "ADMIN";
  };
};

export type RealtimeHub = {
  io: SocketIOServer;
  /** Resolves true once the LISTEN connection is established, false on the first failure. */
  ready: Promise<boolean>;
  /** Clears cached event/chat cursors (useful in tests after DB truncation). */
  resetCursors: () => void;
  close: () => Promise<void>;
};

type EventRow = {
  id: string;
  tableId: string;
  type: string;
  actorId: string | null;
  payload: unknown;
  createdAt: Date;
};

type ChatRow = {
  id: string;
  roomKey: string;
  tableId: string | null;
  body: string;
  createdAt: Date;
  userId: string;
  userDisplayName: string;
  userRole: "USER" | "ADMIN";
};

function normalizeChatRoomKey(raw: unknown): string | null {
  const candidate =
    typeof raw === "string"
      ? raw
      : (raw as { roomKey?: unknown; room?: unknown } | null | undefined)?.roomKey ??
        (raw as { room?: unknown } | null | undefined)?.room;
  if (typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (trimmed === "global") return "global";
  if (trimmed.startsWith("table:")) {
    const id = trimmed.slice("table:".length);
    if (UUID_RE.test(id)) return `table:${id.toLowerCase()}`;
  }
  return null;
}

export function attachRealtime(
  httpServer: HttpServer,
  opts: {
    connectionString?: string;
    path?: string;
    onLog?: (line: string) => void;
  } = {},
): RealtimeHub {
  const log = opts.onLog ?? ((line: string) => console.log(line));
  const corsOrigin = process.env.APP_ORIGIN?.trim() || true;
  const io = new SocketIOServer(httpServer, {
    path: opts.path ?? "/socket.io",
    serveClient: false,
    cors: { origin: corsOrigin, credentials: true },
  });

  const emitChatPresence = (roomKey: string) => {
    const roomName = CHAT_ROOM_PREFIX + roomKey;
    const onlineCount = io.sockets.adapter.rooms.get(roomName)?.size ?? 0;
    io.to(roomName).emit("chat:presence", { roomKey, onlineCount });
    return onlineCount;
  };

  io.on("connection", (socket) => {
    const rawUserId = (socket.handshake.auth as { userId?: unknown } | undefined)?.userId;
    const userId = typeof rawUserId === "string" && UUID_RE.test(rawUserId) ? rawUserId : null;
    socket.data.userId = userId;
    socket.emit("server:hello", { userId, connectedAt: new Date().toISOString() });

    const tableIdOf = (payload: unknown): string | null => {
      const candidate =
        typeof payload === "string"
          ? payload
          : (payload as { tableId?: unknown } | null | undefined)?.tableId;
      return typeof candidate === "string" && UUID_RE.test(candidate) ? candidate : null;
    };

    socket.on("subscribe", async (payload: unknown, ack?: unknown) => {
      const reply = typeof ack === "function" ? (ack as (r: unknown) => void) : undefined;
      const tableId = tableIdOf(payload);
      if (!tableId) {
        reply?.({ ok: false, error: "INVALID_TABLE_ID" });
        return;
      }
      const room = ROOM_PREFIX + tableId;
      for (const joined of socket.rooms) {
        if (joined.startsWith(ROOM_PREFIX) && joined !== room) await socket.leave(joined);
      }
      await socket.join(room);
      reply?.({ ok: true, tableId });
    });

    socket.on("unsubscribe", async (payload: unknown, ack?: unknown) => {
      const reply = typeof ack === "function" ? (ack as (r: unknown) => void) : undefined;
      const tableId = tableIdOf(payload);
      if (tableId) await socket.leave(ROOM_PREFIX + tableId);
      reply?.({ ok: true });
    });

    socket.on("chat:subscribe", async (payload: unknown, ack?: unknown) => {
      const reply = typeof ack === "function" ? (ack as (r: unknown) => void) : undefined;
      const roomKey = normalizeChatRoomKey(payload);
      if (!roomKey) {
        reply?.({ ok: false, error: "INVALID_ROOM_KEY" });
        return;
      }
      const roomName = CHAT_ROOM_PREFIX + roomKey;
      // Keep at most one active table chat room per socket alongside global chat.
      if (roomKey.startsWith("table:")) {
        for (const joined of socket.rooms) {
          if (joined.startsWith(`${CHAT_ROOM_PREFIX}table:`) && joined !== roomName) {
            await socket.leave(joined);
            emitChatPresence(joined.slice(CHAT_ROOM_PREFIX.length));
          }
        }
      }
      await socket.join(roomName);
      const onlineCount = emitChatPresence(roomKey);
      reply?.({ ok: true, roomKey, onlineCount });
    });

    socket.on("chat:unsubscribe", async (payload: unknown, ack?: unknown) => {
      const reply = typeof ack === "function" ? (ack as (r: unknown) => void) : undefined;
      const roomKey = normalizeChatRoomKey(payload);
      if (roomKey) {
        await socket.leave(CHAT_ROOM_PREFIX + roomKey);
        emitChatPresence(roomKey);
      }
      reply?.({ ok: true });
    });

    let departingChatRooms: string[] = [];
    socket.on("disconnecting", () => {
      departingChatRooms = [];
      for (const joined of socket.rooms) {
        if (joined.startsWith(CHAT_ROOM_PREFIX)) {
          departingChatRooms.push(joined.slice(CHAT_ROOM_PREFIX.length));
        }
      }
    });

    socket.on("disconnect", () => {
      for (const roomKey of departingChatRooms) {
        emitChatPresence(roomKey);
      }
      departingChatRooms = [];
    });
  });

  const rawUrl = opts.connectionString ?? process.env.DATABASE_URL ?? "";
  const connectionString = toPgConnectionString(rawUrl);

  // tableId -> id of the newest event already pushed to the room.
  const cursors = new Map<string, bigint>();
  // tableId -> OLDEST notified event id waiting to be fetched. Keeping the
  // oldest (not the newest) matters when several events commit inside one
  // debounce window: we must start reading right before the first of them.
  const pending = new Map<string, bigint>();

  // roomKey -> id of the newest chat message already pushed to the room.
  const chatCursors = new Map<string, bigint>();
  // roomKey -> OLDEST notified chat message id waiting to be fetched.
  const pendingChat = new Map<string, bigint>();

  let client: pg.Client | null = null;
  let closed = false;
  let flushTimer: NodeJS.Timeout | null = null;
  let reconnectTimer: NodeJS.Timeout | null = null;
  let flushChain: Promise<void> = Promise.resolve();

  const flushNow = async (): Promise<void> => {
    if (closed || (pending.size === 0 && pendingChat.size === 0)) return;
    const active = client;
    if (!active) return;
    // Snapshot and clear first: notifications arriving while we query queue a new flush.
    const batch = [...pending.entries()];
    pending.clear();
    const chatBatch = [...pendingChat.entries()];
    pendingChat.clear();

    for (const [tableId, earliestNotifiedId] of batch) {
      try {
        const previous = cursors.get(tableId);
        // Everything up to `previous` was already sent (or the earlier
        // notification was already coalesced): skip only if the earliest
        // pending id is not ahead of the cursor.
        if (previous !== undefined && previous >= earliestNotifiedId) continue;
        const after = previous ?? earliestNotifiedId - 1n;
        const result = await active.query<EventRow>(
          `SELECT id, "tableId", type, "actorId", payload, "createdAt"
             FROM "TableEvent"
            WHERE "tableId" = $1::uuid AND id > $2::bigint
            ORDER BY id ASC
            LIMIT ${MAX_EVENTS_PER_BATCH}`,
          [tableId, after.toString()],
        );
        let last = after;
        for (const row of result.rows) {
          const id = BigInt(row.id);
          if (id <= last) continue;
          last = id;
          const event: RealtimeTableEvent = {
            id: id.toString(),
            tableId: row.tableId,
            type: row.type,
            actorId: row.actorId,
            payload: row.payload,
            createdAt: new Date(row.createdAt).toISOString(),
          };
          io.to(ROOM_PREFIX + tableId).emit("table:event", event);
        }
        if (last > after) cursors.set(tableId, last);
      } catch (err) {
        log(
          `[realtime] failed to broadcast events for ${tableId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    for (const [roomKey, earliestNotifiedId] of chatBatch) {
      try {
        const previous = chatCursors.get(roomKey);
        if (previous !== undefined && previous >= earliestNotifiedId) continue;
        const after = previous ?? earliestNotifiedId - 1n;
        const result = await active.query<ChatRow>(
          `SELECT m.id,
                  m."roomKey",
                  m."tableId",
                  m.body,
                  m."createdAt",
                  u.id AS "userId",
                  u."displayName" AS "userDisplayName",
                  u.role AS "userRole"
             FROM "ChatMessage" m
             JOIN "User" u ON u.id = m."userId"
            WHERE m."roomKey" = $1
              AND m.id > $2::bigint
              AND m."deletedAt" IS NULL
            ORDER BY m.id ASC
            LIMIT ${MAX_CHAT_PER_BATCH}`,
          [roomKey, after.toString()],
        );
        let last = after;
        for (const row of result.rows) {
          const id = BigInt(row.id);
          if (id <= last) continue;
          last = id;
          const message: RealtimeChatMessage = {
            id: id.toString(),
            roomKey: row.roomKey,
            tableId: row.tableId,
            body: row.body,
            createdAt: new Date(row.createdAt).toISOString(),
            user: {
              id: row.userId,
              displayName: row.userDisplayName,
              role: row.userRole,
            },
          };
          io.to(CHAT_ROOM_PREFIX + roomKey).emit("chat:message", message);
        }
        if (last > after) chatCursors.set(roomKey, last);
      } catch (err) {
        log(
          `[realtime] failed to broadcast chat messages for ${roomKey}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
  };

  const scheduleFlush = () => {
    if (closed) return;
    flushChain = flushChain.then(flushNow).catch((err) => {
      log(`[realtime] flush failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  };

  const armFlush = () => {
    if (!flushTimer) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        scheduleFlush();
      }, FLUSH_DELAY_MS);
    }
  };

  const enqueue = (payload: string) => {
    const sep = payload.indexOf(":");
    if (sep <= 0) return;
    const tableId = payload.slice(0, sep);
    const rawId = payload.slice(sep + 1);
    if (!UUID_RE.test(tableId) || !/^\d+$/.test(rawId)) return;
    const id = BigInt(rawId);
    const existing = pending.get(tableId);
    if (existing === undefined || id < existing) pending.set(tableId, id);
    armFlush();
  };

  const enqueueChat = (payload: string) => {
    const firstColon = payload.indexOf(":");
    const lastColon = payload.lastIndexOf(":");
    if (firstColon <= 0 || lastColon <= firstColon) return;
    const kind = payload.slice(0, firstColon);
    const roomKey = normalizeChatRoomKey(payload.slice(firstColon + 1, lastColon));
    const rawId = payload.slice(lastColon + 1);
    if (!roomKey || !/^\d+$/.test(rawId)) return;

    if (kind === "del") {
      io.to(CHAT_ROOM_PREFIX + roomKey).emit("chat:deleted", { id: rawId, roomKey });
      return;
    }
    if (kind !== "msg") return;

    const id = BigInt(rawId);
    const existing = pendingChat.get(roomKey);
    if (existing === undefined || id < existing) pendingChat.set(roomKey, id);
    armFlush();
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void connectListener(true);
    }, RECONNECT_DELAY_MS);
  };

  let connectedOnce = false;

  const ssl = getPgSslOption(rawUrl);

  const connectListener = async (isReconnect: boolean): Promise<boolean> => {
    if (closed) return false;
    const c = new pg.Client({
      connectionString,
      ...(ssl !== undefined ? { ssl } : {}),
    });
    client = c;
    let failed = false;

    const fail = (why: string) => {
      if (closed || client !== c || failed) return;
      failed = true;
      client = null;
      log(`[realtime] listener lost (${why}); retrying in ${RECONNECT_DELAY_MS}ms`);
      c.end().catch(() => undefined);
      scheduleReconnect();
    };

    c.on("error", (err) => fail(err.message));
    c.on("end", () => fail("connection ended"));
    c.on("notification", (msg) => {
      if (msg.channel === TABLE_EVENTS_CHANNEL && msg.payload) enqueue(msg.payload);
      else if (msg.channel === CHAT_EVENTS_CHANNEL && msg.payload) enqueueChat(msg.payload);
    });

    try {
      await c.connect();
      await c.query(`LISTEN ${TABLE_EVENTS_CHANNEL}`);
      await c.query(`LISTEN ${CHAT_EVENTS_CHANNEL}`);
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
      return false;
    }

    if (closed || client !== c) {
      c.end().catch(() => undefined);
      return false;
    }
    if (isReconnect && connectedOnce) {
      // Events may have been missed while the listener was down.
      io.emit("server:resync");
      log("[realtime] listener reconnected; asked clients to resync");
    }
    connectedOnce = true;
    return true;
  };

  const ready = connectListener(false);

  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (flushTimer) clearTimeout(flushTimer);
    reconnectTimer = null;
    flushTimer = null;
    const c = client;
    client = null;
    if (c) {
      try {
        await c.end();
      } catch {
        /* already closed */
      }
    }
    // io.close() also closes the attached HTTP server.
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
  };

  const resetCursors = () => {
    cursors.clear();
    pending.clear();
    chatCursors.clear();
    pendingChat.clear();
  };

  return { io, ready, resetCursors, close };
}
