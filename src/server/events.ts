import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "./ledger";
import { TABLE_EVENTS_CHANNEL } from "./channels";

/**
 * Appends a TableEvent and notifies the realtime hub in the same transaction.
 * Because pg_notify is transactional, the socket broadcast happens only after
 * the surrounding gameplay/lifecycle transaction commits; a rolled-back
 * action never reaches a browser.
 */
export async function recordTableEvent(
  tx: Tx,
  args: { data: Prisma.TableEventUncheckedCreateInput },
): Promise<Prisma.TableEventGetPayload<object>> {
  const event = await tx.tableEvent.create(args);
  await tx.$executeRaw`SELECT pg_notify(${TABLE_EVENTS_CHANNEL}, ${`${String(args.data.tableId)}:${event.id.toString()}`})`;
  return event;
}
