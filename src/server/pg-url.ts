/**
 * Prisma connection URLs carry query parameters that node-postgres / pg-boss
 * do not understand (`schema`, `pgbouncer`, pooling hints). Everything that
 * opens its own pg connection (Socket.IO listener, pg-boss) goes through this
 * to get a plain libpq URL.
 */
export function toPgConnectionString(raw: string): string {
  try {
    const url = new URL(raw);
    for (const key of [
      "schema",
      "pgbouncer",
      "connection_limit",
      "pool_timeout",
      "statement_cache_size",
      "socket_timeout",
    ]) {
      url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return raw;
  }
}

/**
 * Resolves TLS/SSL options for managed PostgreSQL providers (Railway public
 * proxy, Render, Supabase, Neon, RDS) without breaking local / private-network
 * connections (e.g. `*.railway.internal` or `localhost`).
 */
export function getPgSslOption(raw: string): false | { rejectUnauthorized: boolean } | undefined {
  const envFlag = (process.env.DATABASE_SSL ?? "").trim().toLowerCase();
  if (envFlag === "0" || envFlag === "false" || envFlag === "disable") return false;
  if (envFlag === "verify" || envFlag === "verify-full") return { rejectUnauthorized: true };
  if (envFlag === "1" || envFlag === "true" || envFlag === "require") {
    return { rejectUnauthorized: false };
  }

  try {
    const url = new URL(raw);
    const sslmode = url.searchParams.get("sslmode")?.toLowerCase();
    if (!sslmode || sslmode === "disable") return undefined;
    if (sslmode === "verify-full" || sslmode === "verify-ca") {
      return { rejectUnauthorized: true };
    }
    if (sslmode === "require" || sslmode === "prefer" || sslmode === "no-verify") {
      return { rejectUnauthorized: false };
    }
  } catch {
    /* invalid URL */
  }
  return undefined;
}
