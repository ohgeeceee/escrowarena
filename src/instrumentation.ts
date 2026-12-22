/**
 * Next.js instrumentation hook. Runs once per server process when the Next
 * server boots. On plain `next start` / `next dev` (without the custom
 * `server.ts`, hence no Socket.IO) we still want the pg-boss timeout worker so
 * rounds resolve even without the custom server.
 *
 * Guarded to:
 *  - the Node.js runtime only (not edge),
 *  - not during `next build` (NEXT_PHASE=phase-production-build),
 *  - not when JOBS_ENABLED=0.
 * The custom server also starts jobs; startJobs() is idempotent per process,
 * so whichever runs first wins and the second call returns the same handle.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.JOBS_ENABLED === "0") return;
  try {
    const { startJobsWithTimeout } = await import("./server/jobs");
    const handle = await startJobsWithTimeout();
    if (handle) console.log("[instrumentation] pg-boss timeout worker started");
  } catch (err) {
    // Never crash the web server because background jobs could not start:
    // gameplay requests still work, and the custom server logs/retries.
    console.error("[instrumentation] pg-boss failed to start", err);
  }
}
