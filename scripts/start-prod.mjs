/**
 * Production container entrypoint:
 *  1. Runs `prisma migrate deploy` with retry/backoff while PostgreSQL initializes.
 *  2. Runs idempotent `prisma/seed.ts` (ensures payment methods + admin bootstrap
 *     when ADMIN_EMAIL & ADMIN_PASSWORD are provided; never seeds demo users in prod).
 *  3. Launches `tsx server.ts` (Next.js + Socket.IO + pg-boss) and forwards
 *     SIGTERM / SIGINT cleanly for zero-downtime rolling deploys.
 */
import { spawn } from "node:child_process";
import path from "node:path";

const ROOT = process.cwd();
const BIN_EXT = process.platform === "win32" ? ".cmd" : "";
const PRISMA_BIN = path.join(ROOT, "node_modules", ".bin", `prisma${BIN_EXT}`);
const TSX_BIN = path.join(ROOT, "node_modules", ".bin", `tsx${BIN_EXT}`);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runStep(cmd, args, label) {
  return new Promise((resolve, reject) => {
    console.log(`[boot] ${label}...`);
    const child = spawn(cmd, args, {
      cwd: ROOT,
      env: process.env,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} exited with code=${code ?? "null"} signal=${signal ?? "null"}`));
    });
  });
}

async function runWithRetry(fn, label, maxAttempts = 12, delayMs = 2500) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await fn();
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt === maxAttempts) {
        console.error(`[boot] ${label} failed after ${maxAttempts} attempts: ${msg}`);
        throw err;
      }
      console.warn(`[boot] ${label} attempt ${attempt}/${maxAttempts} failed (${msg}); retrying in ${delayMs}ms...`);
      await sleep(delayMs);
    }
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("[boot] FATAL: DATABASE_URL is not set.");
    process.exit(1);
  }

  if (process.env.SKIP_MIGRATIONS !== "1") {
    await runWithRetry(
      () => runStep(PRISMA_BIN, ["migrate", "deploy"], "prisma migrate deploy"),
      "prisma migrate deploy",
    );
  }

  if (process.env.SKIP_SEED !== "1") {
    await runWithRetry(
      () => runStep(TSX_BIN, ["prisma/seed.ts"], "prisma seed"),
      "prisma seed",
      3,
      2000,
    );
  }

  console.log("[boot] starting Escrow Arena production server...");
  const server = spawn(TSX_BIN, ["server.ts"], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV || "production" },
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  const forwardSignal = (signal) => {
    if (!server.killed) {
      server.kill(signal);
    }
  };
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));
  process.on("SIGINT", () => forwardSignal("SIGINT"));

  server.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
    } else {
      process.exit(code ?? 0);
    }
  });
}

main().catch((err) => {
  console.error("[boot] startup failed:", err);
  process.exit(1);
});
