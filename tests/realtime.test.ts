import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import { attachRealtime, type RealtimeHub } from "@/server/realtime";
import { submitCommit } from "@/server/game-service";
import type { ApiTableEvent } from "@/lib/client-types";
import { resetDb } from "./helpers/db";
import { commitmentFor, startMatch } from "./helpers/game";

/**
 * Realtime integration test: a real HTTP server, the real Socket.IO hub, a real
 * pg LISTEN connection, and real gameplay transactions. Proves that:
 *  - events only reach sockets subscribed to that table,
 *  - every committed TableEvent is delivered, in id order,
 *  - two events written in one transaction are both delivered (the debounce
 *    must read from the OLDEST pending id, not the newest),
 *  - rolled-back actions emit nothing.
 */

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

async function subscribe(socket: Socket, tableId: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("subscribe ack timeout")), 5_000);
    socket.emit("subscribe", { tableId }, (ack: { ok?: boolean; error?: string }) => {
      clearTimeout(timer);
      if (ack?.ok) resolve();
      else reject(new Error(ack?.error ?? "subscribe failed"));
    });
  });
}

function collect(socket: Socket): ApiTableEvent[] {
  const events: ApiTableEvent[] = [];
  socket.on("table:event", (event: ApiTableEvent) => events.push(event));
  return events;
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

describe("Socket.IO table rooms", () => {
  it("delivers every committed event, in id order, only to subscribers", async () => {
    const { tableId, host, joiner } = await startMatch({ gameType: "RPS", format: "BO1" });
    const player = await connectClient();
    const spectator = await connectClient();
    const events = collect(player);
    const spectatorEvents = collect(spectator);
    await subscribe(player, tableId);

    const hello = await waitFor(() => player.connected);
    expect(hello).toBe(true);

    const c = commitmentFor({ tableId, host, joiner, hostMove: "ROCK", joinerMove: "PAPER" });

    await submitCommit({
      tableId,
      userId: host.id,
      roundNumber: 1,
      moveHash: c.hostHash,
    });
    const first = await waitFor(() => events.find((e) => e.type === "MOVE_COMMITTED"));
    expect(first).toMatchObject({
      tableId,
      actorId: host.id,
      type: "MOVE_COMMITTED",
      payload: { roundNumber: 1, side: "HOST", moveHash: c.hostHash },
    });
    expect(typeof first.id).toBe("string");
    expect(new Date(first.createdAt).toString()).not.toBe("Invalid Date");

    // The second commit writes MOVE_COMMITTED + REVEAL_PHASE_STARTED in ONE
    // transaction: both notifications arrive inside the debounce window.
    await submitCommit({
      tableId,
      userId: joiner.id,
      roundNumber: 1,
      moveHash: c.joinerHash,
    });
    const revealPhase = await waitFor(() => events.find((e) => e.type === "REVEAL_PHASE_STARTED"));
    expect(revealPhase.payload).toMatchObject({ roundNumber: 1 });
    const commits = events.filter((e) => e.type === "MOVE_COMMITTED");
    expect(commits.map((e) => (e.payload as { side: string }).side)).toEqual(["HOST", "OPPONENT"]);

    // ids are strictly increasing and unique (no duplicate / skipped batch).
    const ids = events.map((e) => BigInt(e.id));
    expect(new Set(ids.map(String)).size).toBe(ids.length);
    for (let i = 1; i < ids.length; i += 1) expect(ids[i] > ids[i - 1]).toBe(true);

    // The unsubscribed socket hears nothing.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(spectatorEvents).toHaveLength(0);
  });

  it("emits nothing for rejected or replayed-only actions", async () => {
    const { tableId, host, joiner } = await startMatch({ gameType: "RPS", format: "BO1" });
    const player = await connectClient();
    const events = collect(player);
    await subscribe(player, tableId);
    // PLAYER_JOINED (written just before we subscribed) may still be in flight;
    // let any pre-existing notification drain, then use that as the baseline.
    await new Promise((resolve) => setTimeout(resolve, 400));
    const baseline = events.length;

    await expect(
      submitCommit({ tableId, userId: host.id, roundNumber: 1, moveHash: "not-a-hash" }),
    ).rejects.toMatchObject({ code: "INVALID_MOVE_HASH" });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(events).toHaveLength(baseline);

    const c = commitmentFor({ tableId, host, joiner, hostMove: "ROCK", joinerMove: "PAPER" });
    await submitCommit({ tableId, userId: host.id, roundNumber: 1, moveHash: c.hostHash });
    await waitFor(() => events.find((e) => e.type === "MOVE_COMMITTED"));
    const delivered = events.length;

    // A conflicting hash is rejected inside the transaction: no new event.
    await expect(
      submitCommit({ tableId, userId: host.id, roundNumber: 1, moveHash: c.joinerHash }),
    ).rejects.toMatchObject({ code: "ALREADY_COMMITTED" });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(events).toHaveLength(delivered);
  });

  it("rejects subscribe without a valid table id", async () => {
    const player = await connectClient();
    const ack = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
      player.emit("subscribe", { tableId: "not-a-uuid" }, resolve);
    });
    expect(ack).toMatchObject({ ok: false, error: "INVALID_TABLE_ID" });
  });
});
