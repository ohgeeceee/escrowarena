import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getPgSslOption } from "./pg-url";

/**
 * One PrismaClient per process. Prisma 7 talks to Postgres through the
 * node-postgres driver adapter, so the pool comes from `pg`.
 */
const globalForPrisma = globalThis as unknown as { __wagerPrisma?: PrismaClient };

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL ?? "";
  const ssl = getPgSslOption(connectionString);
  // Prisma's pg adapter sends DateTime parameters as UTC wall-clock strings
  // without an offset, so Postgres would interpret them in the session
  // timezone (e.g. America/Denver) and shift every stored instant. Pinning the
  // session to UTC makes writes and `now()` comparisons agree regardless of
  // where Postgres runs. Columns are also timestamptz(3) as a second guard.
  const adapter = new PrismaPg({
    connectionString,
    options: "-c timezone=UTC",
    ...(ssl !== undefined ? { ssl } : {}),
  });
  return new PrismaClient({ adapter });
}

export const prisma: PrismaClient =
  globalForPrisma.__wagerPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__wagerPrisma = prisma;
}
