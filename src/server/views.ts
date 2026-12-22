import type { Match, Round, Table } from "@/generated/prisma/client";

/**
 * Public wire shapes. Anything sent to a browser or API client goes through
 * these helpers, so the server seed can only leave the server through the
 * verification endpoint once a table is terminal and played (COMPLETED).
 */

export function publicTable<T extends { state: string; serverSeed: string }>(
  table: T,
): Omit<T, "serverSeed"> & { serverSeed?: string } {
  if (table.state === "COMPLETED") return { ...table };
  const { serverSeed: _secret, ...rest } = table;
  return rest;
}

/**
 * Rounds only ever contain moves/nonces that a player explicitly revealed, so
 * the row is safe to publish once the server seed stays hidden.
 */
export function publicRound(round: Round): Round {
  return { ...round };
}

export function publicMatch(match: Match): Match {
  return { ...match };
}

export type GameStateLike = {
  table: Table;
  match: Match;
  rounds: Round[];
  activeRound: Round | null;
  replayed: boolean;
};

export function publicGameState(state: GameStateLike) {
  return {
    table: publicTable(state.table),
    match: publicMatch(state.match),
    rounds: state.rounds.map(publicRound),
    activeRound: state.activeRound ? publicRound(state.activeRound) : null,
    replayed: state.replayed,
  };
}
