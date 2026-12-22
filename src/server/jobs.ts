import { PgBoss, type Job } from "pg-boss";
import type { TimeoutSweepResult } from "./game-service";
import { getPgSslOption, toPgConnectionString } from "./pg-url";

/**
 * Background jobs (pg-boss, stored in the same Postgres).
 *
 *  - `game-timeout`: one delayed job per round deadline (`startAfter`), enqueued
 *    after the round is created and again when the second commit extends the
 *    deadline into the reveal phase. When it fires we call
 *    resolveGameTimeouts(), which is safe to run from many workers at once: the
 *    Table row lock lets exactly one resolve the round.
 *  - `periodic-sweep`: cron every minute as a safety net (lost/early jobs,
 *    expired OPEN tables). Nothing can stay stuck longer than a minute even if
 *    a delayed job goes missing.
 *
 * Scheduling is best-effort and never fails a gameplay request: if the boss is
 * not started (unit tests, scripts, `JOBS_ENABLED=0`) `scheduleGameTimeout` is
 * a no-op, and a failed enqueue is logged while the periodic sweep still
 * catches the round.
 */

export const GAME_TIMEOUT_QUEUE = "game-timeout";
export const PERIODIC_SWEEP_QUEUE = "periodic-sweep";

export type GameTimeoutJob = {
  tableId: string;
  roundId: string;
  deadlineAt: string;
};

export type JobsHandle = {
  boss: PgBoss;
  stop: () => Promise<void>;
};

/**
 * Process-wide state, NOT module-local: Next.js compiles route handlers and
 * `instrumentation.ts`/`server.ts` into separate module graphs, so a plain
 * module variable would give each bundle its own copy and `scheduleGameTimeout`
 * inside an API route would not see the worker started at boot. `globalThis`
 * is shared by every bundle in the Node process (same pattern as `db.ts`).
 */
type JobsState = {
  current: Promise<JobsHandle | null> | null;
  /** The started boss, once ready. Null while starting, after a failure, or when disabled. */
  handle: JobsHandle | null;
};
const jobsGlobal = globalThis as unknown as { __wagerJobs?: JobsState };
const state: JobsState = (jobsGlobal.__wagerJobs ??= { current: null, handle: null });

export function isJobsEnabled(): boolean {
  return process.env.JOBS_ENABLED !== "0" && process.env.NEXT_PHASE !== "phase-production-build";
}

/**
 * Handler for one delayed timeout job. The job is scheduled for a round's
 * `deadlineAt`, but clocks drift, so we always sweep at the *current* time:
 * resolveGameTimeouts() re-checks every deadline under a row lock and resolves
 * only rounds that are actually due. If the job fires early it is a no-op (the
 * worker re-arms it); the per-minute periodic sweep is the final backstop.
 */
export async function handleGameTimeoutJob(
  _data: GameTimeoutJob,
  now: () => Date = () => new Date(),
): Promise<TimeoutSweepResult> {
  const { resolveGameTimeouts } = await import("./game-service");
  return resolveGameTimeouts(now());
}

export async function startJobs(
  opts: {
    connectionString?: string;
    pollingIntervalSeconds?: number;
    logger?: (line: string) => void;
  } = {},
): Promise<JobsHandle | null> {
  if (!opts.connectionString && !isJobsEnabled()) return null;
  if (state.current) return state.current;

  const raw = opts.connectionString ?? process.env.DATABASE_URL;
  if (!raw) return null;
  const log = opts.logger ?? ((line: string) => console.log(line));
  const pollingIntervalSeconds = opts.pollingIntervalSeconds ?? 1;

  state.current = (async (): Promise<JobsHandle> => {
    const { resolveGameTimeouts } = await import("./game-service");
    const { expireOpenTables } = await import("./table-service");

    const ssl = getPgSslOption(raw);
    const boss = new PgBoss({
      connectionString: toPgConnectionString(raw),
      ...(ssl !== undefined ? { ssl } : {}),
      schema: "pgboss",
      application_name: "wager-arena-jobs",
      max: 4,
      schedule: true,
    });
    boss.on("error", (err: unknown) => console.error("[jobs] pg-boss error", err));
    await boss.start();

    await boss.createQueue(GAME_TIMEOUT_QUEUE, { retryLimit: 3, retryDelay: 2, expireInSeconds: 60 });
    await boss.createQueue(PERIODIC_SWEEP_QUEUE, { retryLimit: 2, expireInSeconds: 60 });

    await boss.work<GameTimeoutJob>(
      GAME_TIMEOUT_QUEUE,
      { batchSize: 10, pollingIntervalSeconds },
      async (jobs: Job<GameTimeoutJob>[]) => {
        for (const job of jobs) {
          const result = await handleGameTimeoutJob(job.data);
          if (result.resolved > 0) {
            log(
              `[jobs] timeout sweep: resolved=${result.resolved} forfeits=${result.forfeits} voids=${result.voids}`,
            );
          } else {
            // Fired before the deadline (clock skew): try again at the deadline.
            const remainingMs = Date.parse(job.data.deadlineAt) - Date.now();
            if (remainingMs > 0) {
              await scheduleGameTimeout({
                tableId: job.data.tableId,
                roundId: job.data.roundId,
                deadlineAt: new Date(job.data.deadlineAt),
              });
            }
          }
        }
      },
    );

    await boss.work(PERIODIC_SWEEP_QUEUE, { pollingIntervalSeconds }, async () => {
      const timeouts = await resolveGameTimeouts(new Date());
      const expired = await expireOpenTables(new Date());
      if (timeouts.resolved > 0 || expired > 0) {
        log(
          `[jobs] periodic sweep: resolved=${timeouts.resolved} forfeits=${timeouts.forfeits} voids=${timeouts.voids} expiredTables=${expired}`,
        );
      }
    });

    // Safety net: every minute, regardless of any individually scheduled job.
    await boss.schedule(PERIODIC_SWEEP_QUEUE, "* * * * *", { sweep: true }, { retryLimit: 2 });

    // Catch-up: settle anything that fell due while no worker was running
    // (server restart, previously stopped worker) right away instead of
    // waiting for the next cron minute.
    await boss.send(PERIODIC_SWEEP_QUEUE, { sweep: true, startup: true }, { retryLimit: 1 });

    log(`[jobs] pg-boss started (queues: ${GAME_TIMEOUT_QUEUE}, ${PERIODIC_SWEEP_QUEUE})`);
    const started: JobsHandle = {
      boss,
      stop: async () => {
        await boss.stop({ graceful: true, timeout: 5_000 });
      },
    };
    state.handle = started;
    return started;
  })();

  try {
    return await state.current;
  } catch (err) {
    state.current = null;
    state.handle = null;
    throw err;
  }
}

/**
 * Start the worker without ever blocking server readiness on a slow or
 * unreachable database. On timeout the start continues in the background; if
 * it later succeeds the worker is simply active (requests already treat it as
 * best-effort).
 */
export async function startJobsWithTimeout(timeoutMs = 15_000): Promise<JobsHandle | null> {
  const pending = startJobs();
  // If the race below times out, this still handles a later rejection.
  void pending.catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
    timer.unref();
  });
  try {
    return await Promise.race([pending, timeout]);
  } catch (err) {
    console.error("[jobs] pg-boss failed to start", err);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function stopJobs(): Promise<void> {
  const pending = state.current;
  state.current = null;
  state.handle = null;
  if (!pending) return;
  try {
    const handle = await pending;
    await handle?.stop();
  } catch (err) {
    console.error("[jobs] failed to stop pg-boss", err);
  }
}

/**
 * Enqueue a delayed timeout sweep for a round deadline. No-op unless pg-boss
 * is already running in this process (never blocks a request on startup);
 * never throws into gameplay callers.
 */
export async function scheduleGameTimeout(input: {
  tableId: string;
  roundId: string;
  deadlineAt: Date;
}): Promise<void> {
  const handle = state.handle;
  if (!handle) return;
  try {
    const data: GameTimeoutJob = {
      tableId: input.tableId,
      roundId: input.roundId,
      deadlineAt: input.deadlineAt.toISOString(),
    };
    await handle.boss.send(GAME_TIMEOUT_QUEUE, data, {
      startAfter: input.deadlineAt,
      retryLimit: 3,
      retryDelay: 2,
      expireInSeconds: 60,
    });
  } catch (err) {
    console.error("[jobs] failed to schedule game timeout", err);
  }
}

/** Test helper: true while this process has a started boss. */
export function jobsAreRunning(): boolean {
  return state.handle !== null;
}
