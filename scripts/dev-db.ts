import { existsSync, mkdirSync } from "node:fs";
import { createConnection } from "node:net";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

/**
 * Local development database without Docker.
 *
 *   npm run db:dev        (foreground; Ctrl+C stops it)
 *
 * Boots the same embedded PostgreSQL binary the test suite uses, but on the
 * usual port with a persistent data directory, so `npm run db:setup` and
 * `npm run dev` work exactly as with a Docker database. Data survives restarts
 * in `.data/pg` (delete that folder to start from an empty cluster).
 *
 * Windows: PostgreSQL refuses to start from an elevated process. Run this from
 * a normal terminal (same rule as `npm test`).
 */

const dataDir = path.resolve(process.env.PGDATA_DIR ?? ".data/pg");
const port = Number(process.env.DEV_PG_PORT ?? "5432");
const user = process.env.DEV_PG_USER ?? "wager";
const password = process.env.DEV_PG_PASSWORD ?? "wager";
const database = process.env.DEV_PG_DATABASE ?? "wager_arena";

function portIsOpen(host: string, p: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port: p });
    const done = (open: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(800, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err === undefined || err === null) return "unknown error (see output above)";
  return String(err);
}

const url = `postgresql://${user}:${password}@127.0.0.1:${port}/${database}?schema=public`;
const safeUrl = url.replace(/:\/\/[^@]+@/, "://***@");

async function main(): Promise<void> {
  if (await portIsOpen("127.0.0.1", port)) {
    console.log(`[db:dev] something is already listening on port ${port} — reusing it.`);
    console.log(`[db:dev] if that is your database: ${safeUrl}`);
    return;
  }

  const firstRun = !existsSync(path.join(dataDir, "PG_VERSION"));
  if (firstRun) mkdirSync(dataDir, { recursive: true });

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user,
    password,
    port,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
  });

  try {
    if (firstRun) {
      console.log(`[db:dev] initialising a new cluster in ${dataDir}`);
      await pg.initialise();
    }
    await pg.start();
  } catch (err) {
    console.error(`[db:dev] could not start PostgreSQL on port ${port}: ${describe(err)}`);
    console.error("[db:dev] on Windows this fails when run from an elevated terminal; use a normal one.");
    process.exit(1);
  }

  let created = false;
  try {
    await pg.createDatabase(database);
    created = true;
  } catch {
    /* database already exists (first run only creates it) */
  }
  console.log(
    created
      ? `[db:dev] created database ${database}`
      : `[db:dev] database ${database} already exists`,
  );

  console.log(`[db:dev] PostgreSQL ready: ${safeUrl}`);
  console.log("[db:dev] now run: npm run db:setup   (then npm run dev)");

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[db:dev] ${signal} received, stopping PostgreSQL…`);
    await pg.stop().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void stop("SIGINT"));
  process.on("SIGTERM", () => void stop("SIGTERM"));
}

main().catch(async (err) => {
  console.error(`[db:dev] failed: ${describe(err)}`);
  process.exit(1);
});
