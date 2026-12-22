import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import { prisma } from "@/server/db";
import {
  deleteChatMessage,
  listChatMessages,
  parseChatRoomKey,
  postChatMessage,
  sanitizeChatBody,
} from "@/server/chat-service";
import { attachRealtime, type RealtimeChatMessage, type RealtimeHub } from "@/server/realtime";
import { createTable } from "@/server/table-service";
import { makeUser, resetDb } from "./helpers/db";

let server: Server;
let hub: RealtimeHub;
let baseUrl: string;
const sockets: Socket[] = [];

function waitFor<T>(read: () => T | null | undefined | false, timeoutMs = 5_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  return new Promise<T>((resolve, reject) => {
    const tick = () => {
      const value = read();
      if (value) return resolve(value);
      if (Date.now() > deadline) return reject(new Error("timed out waiting for condition"));
      setTimeout(tick, 25);
    };
    tick();
  });
}

async function connectClient(): Promise<Socket> {
  const socket = connect(baseUrl, {
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("socket connect timeout")), 5_000);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  return socket;
}

async function subscribeChat(
  socket: Socket,
  roomKey: string,
): Promise<{ ok: boolean; roomKey?: string; onlineCount?: number; error?: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("chat:subscribe ack timeout")), 5_000);
    socket.emit(
      "chat:subscribe",
      { roomKey },
      (ack: { ok: boolean; roomKey?: string; onlineCount?: number; error?: string }) => {
        clearTimeout(timer);
        resolve(ack);
      },
    );
  });
}

beforeAll(async () => {
  server = createServer((_req, res) => {
    res.statusCode = 200;
    res.end("ok");
  });
  hub = attachRealtime(server, {
    connectionString: process.env.DATABASE_URL,
    onLog: () => {},
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
  expect(await hub.ready).toBe(true);
});

beforeEach(async () => {
  await resetDb();
  hub.resetCursors();
});

afterEach(() => {
  while (sockets.length > 0) {
    const socket = sockets.pop();
    socket?.removeAllListeners();
    socket?.disconnect();
  }
});

afterAll(async () => {
  await hub.close();
  if (server.listening) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("Live chat service & moderation", () => {
  it("validates rooms and sanitizes message bodies", () => {
    expect(parseChatRoomKey(undefined)).toEqual({ roomKey: "global", tableId: null });
    expect(parseChatRoomKey("global")).toEqual({ roomKey: "global", tableId: null });
    const id = randomUUID().toUpperCase();
    expect(parseChatRoomKey(`table:${id}`)).toEqual({
      roomKey: `table:${id.toLowerCase()}`,
      tableId: id.toLowerCase(),
    });
    expect(() => parseChatRoomKey("table:not-a-uuid")).toThrow(/Invalid chat room/i);
    expect(() => parseChatRoomKey("private:123")).toThrow(/Invalid chat room/i);

    expect(sanitizeChatBody("  hello\n\tworld\u0007  ")).toBe("hello world");
    expect(() => sanitizeChatBody("   \n\t  ")).toThrow(/empty/i);
    expect(() => sanitizeChatBody("a".repeat(401))).toThrow(/400/);
  });

  it("persists messages, paginates with beforeId/afterId, and enforces table existence", async () => {
    const admin = await makeUser("AdminMod");
    await prisma.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });
    const alice = await makeUser("Alice");

    const table = await createTable({
      hostId: alice.id,
      gameType: "RPS",
      format: "BO1",
      wagerCents: 500n,
    });

    const m1 = await postChatMessage({
      userId: admin.id,
      userRole: "ADMIN",
      room: "global",
      body: "First message",
    });
    const m2 = await postChatMessage({
      userId: admin.id,
      userRole: "ADMIN",
      room: "global",
      body: "Second message",
    });
    const m3 = await postChatMessage({
      userId: admin.id,
      userRole: "ADMIN",
      room: "global",
      body: "Third message",
    });
    const tMsg = await postChatMessage({
      userId: alice.id,
      userRole: "USER",
      room: `table:${table.id}`,
      body: "Ready to duel!",
    });

    expect(tMsg.tableId).toBe(table.id);
    expect(tMsg.roomKey).toBe(`table:${table.id}`);

    const page1 = await listChatMessages({ room: "global", limit: 2 });
    expect(page1.hasMore).toBe(true);
    expect(page1.messages.map((m) => m.id)).toEqual([m2.id, m3.id]);

    const older = await listChatMessages({ room: "global", limit: 2, beforeId: m2.id });
    expect(older.hasMore).toBe(false);
    expect(older.messages.map((m) => m.id)).toEqual([m1.id]);

    const newer = await listChatMessages({ room: "global", afterId: m1.id });
    expect(newer.messages.map((m) => m.id)).toEqual([m2.id, m3.id]);

    const tableHistory = await listChatMessages({ room: `table:${table.id}` });
    expect(tableHistory.messages.map((m) => m.body)).toEqual(["Ready to duel!"]);

    await expect(
      listChatMessages({ room: `table:${randomUUID()}` }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND", status: 404 });
  });

  it("enforces rate limiting for regular users and allows author/admin deletion", async () => {
    const alice = await makeUser("Alice");
    const bob = await makeUser("Bob");
    const admin = await makeUser("Mod");
    await prisma.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });

    const first = await postChatMessage({
      userId: alice.id,
      userRole: "USER",
      room: "global",
      body: "Hey arena!",
    });

    // Immediate back-to-back send hits the 800ms cooldown.
    await expect(
      postChatMessage({
        userId: alice.id,
        userRole: "USER",
        room: "global",
        body: "Spamming fast!",
      }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429 });

    // Bob cannot delete Alice's message.
    await expect(
      deleteChatMessage({ messageId: first.id, actorId: bob.id, actorRole: "USER" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Admin CAN delete Alice's message.
    const removed = await deleteChatMessage({
      messageId: first.id,
      actorId: admin.id,
      actorRole: "ADMIN",
    });
    expect(removed).toEqual({ id: first.id, roomKey: "global" });

    // Deleted messages no longer appear in history.
    const afterDelete = await listChatMessages({ room: "global" });
    expect(afterDelete.messages).toHaveLength(0);

    // Author can delete their own message.
    const bobMsg = await postChatMessage({
      userId: bob.id,
      userRole: "USER",
      room: "global",
      body: "Oops typo",
    });
    await deleteChatMessage({ messageId: bobMsg.id, actorId: bob.id, actorRole: "USER" });
    const emptyAgain = await listChatMessages({ room: "global" });
    expect(emptyAgain.messages).toHaveLength(0);
  });
});

describe("Socket.IO live chat rooms & presence", () => {
  it("broadcasts messages, deletes, and presence isolated by room", async () => {
    const alice = await makeUser("Alice");
    const bob = await makeUser("Bob");
    const table = await createTable({
      hostId: alice.id,
      gameType: "COINFLIP",
      format: "BO1",
      wagerCents: 500n,
    });
    const tableRoom = `table:${table.id}`;

    const s1 = await connectClient();
    const s2 = await connectClient();
    const s1Messages: RealtimeChatMessage[] = [];
    const s2Messages: RealtimeChatMessage[] = [];
    const s1Deletes: { id: string; roomKey: string }[] = [];
    const s1Presence: { roomKey: string; onlineCount: number }[] = [];

    s1.on("chat:message", (msg: RealtimeChatMessage) => s1Messages.push(msg));
    s2.on("chat:message", (msg: RealtimeChatMessage) => s2Messages.push(msg));
    s1.on("chat:deleted", (ev: { id: string; roomKey: string }) => s1Deletes.push(ev));
    s1.on("chat:presence", (ev: { roomKey: string; onlineCount: number }) => s1Presence.push(ev));

    // Reject invalid room keys
    const badAck = await subscribeChat(s1, "bad-room");
    expect(badAck).toMatchObject({ ok: false, error: "INVALID_ROOM_KEY" });

    const ack1 = await subscribeChat(s1, "global");
    expect(ack1).toEqual({ ok: true, roomKey: "global", onlineCount: 1 });

    const ack2 = await subscribeChat(s2, "global");
    expect(ack2).toEqual({ ok: true, roomKey: "global", onlineCount: 2 });

    await waitFor(() =>
      s1Presence.find((p) => p.roomKey === "global" && p.onlineCount === 2),
    );

    // Only s1 joins the table chat room.
    const tableAck = await subscribeChat(s1, tableRoom);
    expect(tableAck).toEqual({ ok: true, roomKey: tableRoom, onlineCount: 1 });

    // Global message reaches both s1 and s2.
    const globalMsg = await postChatMessage({
      userId: alice.id,
      userRole: "USER",
      room: "global",
      body: "Anyone up for $5 Coin Flip?",
    });

    await waitFor(() => s1Messages.find((m) => m.id === globalMsg.id));
    await waitFor(() => s2Messages.find((m) => m.id === globalMsg.id));

    // Table message reaches ONLY s1, not s2.
    const tableMsg = await postChatMessage({
      userId: bob.id,
      userRole: "USER",
      room: tableRoom,
      body: "GL HF!",
    });

    const deliveredTable = await waitFor(() => s1Messages.find((m) => m.id === tableMsg.id));
    expect(deliveredTable.user.displayName).toBe("Bob");
    expect(deliveredTable.body).toBe("GL HF!");

    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(s2Messages.some((m) => m.id === tableMsg.id)).toBe(false);

    // Deleting the global message broadcasts chat:deleted.
    await deleteChatMessage({
      messageId: globalMsg.id,
      actorId: alice.id,
      actorRole: "USER",
    });
    const delEvent = await waitFor(() => s1Deletes.find((d) => d.id === globalMsg.id));
    expect(delEvent).toEqual({ id: globalMsg.id, roomKey: "global" });

    // Disconnecting s2 updates global presence back to 1.
    s2.disconnect();
    await waitFor(() => {
      const globalEvents = s1Presence.filter((p) => p.roomKey === "global");
      return globalEvents.length > 0 && globalEvents[globalEvents.length - 1].onlineCount === 1;
    });
  });
});
