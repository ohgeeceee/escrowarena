import type { Round } from "@/generated/prisma/client";
import { computeRoundOutcome } from "@/server/fairness";
import { getTableGame } from "@/server/game-service";
import { errorJson, json } from "@/server/http";
import { publicMatch, publicRound, publicTable } from "@/server/views";

export const dynamic = "force-dynamic";

/**
 * GET /api/tables/:id — live match state.
 * Only revealed moves are present; an unrevealed move exists solely as its
 * commit hash. The server seed is redacted until the table is COMPLETED.
 *
 * For resolved rounds of seed-derived games (COINFLIP, BULLSEYE, SHELL_GAME,
 * BOMB_WIRE, MYSTERY_BOX), the settled roundOutcome (and `coin` for COINFLIP)
 * is attached only after `revealedAt` so the stage can replay the reveal.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const row = await getTableGame(id);
    const { match, host, opponent, ...table } = row;

    const outcomeFor = (round: Round): string | null => {
      if (round.revealedAt === null) return null;
      if (round.hostMove === null || round.opponentMove === null) return null;
      return computeRoundOutcome({
        gameType: table.gameType,
        serverSeed: table.serverSeed,
        clientSeedHost: table.clientSeedHost ?? "",
        clientSeedOpponent: table.clientSeedOpponent ?? "",
        roundNumber: round.roundNumber,
      });
    };

    return json({
      table: publicTable(table),
      players: { host, opponent },
      match: match
        ? {
            ...publicMatch(match),
            rounds: match.rounds.map((round) => {
              const roundOutcome = outcomeFor(round);
              return {
                ...publicRound(round),
                roundOutcome,
                coin:
                  table.gameType === "COINFLIP"
                    ? (roundOutcome as "HEADS" | "TAILS" | null)
                    : null,
              };
            }),
          }
        : null,
    });
  } catch (error) {
    return errorJson(error);
  }
}
