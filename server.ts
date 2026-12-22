import "dotenv/config";
import { createServer } from "node:http";
import type { Duplex } from "node:stream";
import type { IncomingMessage } from "node:http";
import next from "next";
import { attachRealtime } from "./src/server/realtime";
import { startJobsWithTimeout, stopJobs } from "./src/server/jobs";

/**
 * Custom Next.js server: the Next request handler + Socket.IO on one HTTP
 * server + the pg-boss worker in the same process.
 *
 *   npm run dev    -> tsx server.ts --dev
 *   npm start      -> tsx server.ts        (after `npm run build`)
 *
 * Env: PORT (default 3000), HOST (default 0.0.0.0), JOBS_ENABLED=0 to skip
 * pg-boss, SOCKET_IO_PATH to move the Socket.IO endpoint (default /socket.io).
 */

const dev = process.argv.includes("--dev") || process.env.NODE_ENV === "development";

const port = Number(process.env.PORT ?? "3000");
const host = process.env.HOST ?? "0.0.0.0";
const socketPath = process.env.SOCKET_IO_PATH ?? process.env.NEXT_PUBLIC_SOCKET_IO_PATH ?? "/socket.io";

const app = next({ dev, hostname: host, port });
const handle = app.getRequestHandler();

await app.prepare();

const server = createServer((req, res) => {
  handle(req, res).catch((err: unknown) => {
    console.error("[server] request failed", err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("content-type", "text/plain; charset=utf-8");
    }
    res.end("Internal server error");
  });
});

// Next dev-mode HMR needs WebSocket upgrades too; Socket.IO registers its own
// upgrade listener for its path, so only forward everything else.
if (dev) {
  const getUpgradeHandler = (
    app as unknown as {
      getUpgradeHandler?: () => (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
    }
  ).getUpgradeHandler;
  const upgrade = typeof getUpgradeHandler === "function" ? getUpgradeHandler.call(app) : null;
  if (upgrade) {
    server.on("upgrade", (req, socket, head) => {
      if ((req.url ?? "").startsWith(socketPath)) return;
      upgrade(req, socket, head);
    });
  }
}

const hub = attachRealtime(server, { path: socketPath });
const hubReady = await hub.ready;
console.log(
  hubReady
    ? `[realtime] Socket.IO ready on ${socketPath}`
    : "[realtime] Socket.IO up, but LISTEN connection failed; live events will retry",
);

try {
  const jobs = await startJobsWithTimeout();
  if (jobs) console.log("[jobs] timeout worker active");
} catch (err) {
  console.error("[jobs] pg-boss failed to start; periodic sweeps disabled until restart", err);
}

await new Promise<void>((resolve, reject) => {
  server.once("error", reject);
  server.listen(port, host, () => resolve());
});
const displayHost = host === "0.0.0.0" || host === "::" ? "localhost" : host;
console.log(
  `[server] Wager Arena (${dev ? "development" : "production"}) ready on http://${displayHost}:${port}`,
);

let shuttingDown = false;
const shutdown = (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down`);
  const force = setTimeout(() => process.exit(0), 4_000);
  force.unref();
  void (async () => {
    await stopJobs().catch(() => undefined);
    // hub.close() also closes the HTTP server.
    await hub.close().catch(() => undefined);
    process.exit(0);
  })();
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
