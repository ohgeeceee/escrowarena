import { prisma } from "@/server/db";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

const WIN_SELECT = {
  id: true,
  tableId: true,
  bestOf: true,
  hostScore: true,
  opponentScore: true,
  potCents: true,
  rakeCents: true,
  winnerId: true,
  settledAt: true,
  endReason: true,
  winner: {
    select: {
      id: true,
      displayName: true,
    },
  },
  table: {
    select: {
      id: true,
      gameType: true,
      format: true,
      wagerCents: true,
    },
  },
} as const;

type WinRow = {
  id: string;
  tableId: string;
  bestOf: number;
  hostScore: number;
  opponentScore: number;
  potCents: bigint;
  rakeCents: bigint;
  winnerId: string | null;
  settledAt: Date | null;
  endReason: string | null;
  winner: { id: string; displayName: string } | null;
  table: {
    id: string;
    gameType: string;
    format: string;
    wagerCents: bigint;
  };
};

function serializeWin(row: WinRow) {
  return {
    id: row.id,
    tableId: row.tableId,
    bestOf: row.bestOf,
    hostScore: row.hostScore,
    opponentScore: row.opponentScore,
    potCents: row.potCents,
    rakeCents: row.rakeCents,
    payoutCents: row.potCents - row.rakeCents,
    winnerId: row.winnerId,
    settledAt: row.settledAt,
    endReason: row.endReason,
    winner: row.winner,
    table: row.table,
  };
}

/** GET /api/activity/wins — returns recent settled wins and top high-roller payouts. */
export async function GET() {
  try {
    const where = {
      settledAt: { not: null },
      winnerId: { not: null },
    } as const;

    const [recentRows, highRollerRows] = await Promise.all([
      prisma.match.findMany({
        where,
        orderBy: { settledAt: "desc" },
        take: 20,
        select: WIN_SELECT,
      }),
      prisma.match.findMany({
        where,
        orderBy: [{ potCents: "desc" }, { settledAt: "desc" }],
        take: 20,
        select: WIN_SELECT,
      }),
    ]);

    return json({
      recent: recentRows.map(serializeWin),
      highRollers: highRollerRows.map(serializeWin),
    });
  } catch (error) {
    return errorJson(error);
  }
}
