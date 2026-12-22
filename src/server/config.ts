export type AppConfig = {
  wagerMinCents: bigint;
  wagerMaxCents: bigint;
  tableTtlSeconds: number;
  moveWindowSeconds: number;
  revealWindowSeconds: number;
  rakeBps: bigint;
  startingBalanceCents: bigint;
};

/** Read at call time (not module load) so tests and ops can tweak env safely. */
export function getConfig(): AppConfig {
  return {
    wagerMinCents: BigInt(process.env.WAGER_MIN_CENTS ?? "100"),
    wagerMaxCents: BigInt(process.env.WAGER_MAX_CENTS ?? "5000000"),
    tableTtlSeconds: Number(process.env.TABLE_TTL_SECONDS ?? "300"),
    moveWindowSeconds: Number(process.env.MOVE_WINDOW_SECONDS ?? "30"),
    revealWindowSeconds: Number(process.env.REVEAL_WINDOW_SECONDS ?? "30"),
    rakeBps: BigInt(process.env.PLATFORM_RAKE_BPS ?? "0"),
    startingBalanceCents: BigInt(process.env.STARTING_BALANCE_CENTS ?? "10000"),
  };
}
