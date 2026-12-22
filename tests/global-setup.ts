import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const ROOT = process.cwd();

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/**
 * Boots a throwaway real PostgreSQL for the test run.
 * - If TEST_DATABASE_URL is set, uses that empty database instead.
 * - Otherwise starts an embedded Postgres (binaries ship in the npm package)
 *   in a temp dir on a free port, so `npm test` needs no Docker and no system
 *   Postgres, and cannot collide with a stale instance.
 * Then applies prisma/migrations with `prisma migrate deploy`.
 *
 * NOTE (Windows): PostgreSQL refuses to start from an elevated process. Run
 * `npm test` from a normal terminal, or point TEST_DATABASE_URL at a Postgres
 * started as a regular user.
 */
export default async function setup() {
  let stop: (() => Promise<void>) | undefined;
  let url = process.env.TEST_DATABASE_URL;

  if (!url) {
    const port = process.env.TEST_PG_PORT ? Number(process.env.TEST_PG_PORT) : await freePort();
    const dir = mkdtempSync(path.join(tmpdir(), "wager-arena-pg-"));
    const pg = new EmbeddedPostgres({
      databaseDir: dir,
      user: "postgres",
      password: "postgres",
      port,
      persistent: false,
      // UTF-8 regardless of the Windows system locale.
      initdbFlags: ["--encoding=UTF8", "--locale=C"],
      onLog: () => {},
    });

    await pg.initialise();
    await pg.start();
    await pg.createDatabase("wager_arena_test");

    url = `postgresql://postgres:postgres@127.0.0.1:${port}/wager_arena_test?schema=public`;
    stop = async () => {
      await pg.stop().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    };
  }

  process.env.DATABASE_URL = url;
  console.log(`[tests] database ready: ${url.replace(/:\/\/[^@]+@/, "://***@")}`);

  const prismaCli = path.join(ROOT, "node_modules", "prisma", "build", "index.js");
  const env = { ...process.env, DATABASE_URL: url };
  if (existsSync(prismaCli)) {
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: ROOT, env, stdio: "inherit" });
  } else {
    execFileSync(
      path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "prisma.cmd" : "prisma"),
      ["migrate", "deploy"],
      { cwd: ROOT, env, stdio: "inherit", shell: process.platform === "win32" },
    );
  }

  return async () => {
    await stop?.();
  };
}
