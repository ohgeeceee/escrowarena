-- Phase 3: match outcome bookkeeping + gameplay safety constraints.
-- Idempotent so it is safe to re-apply.

-- 1. A match ends either settled (winner + settledAt) or voided (voidedAt, no
--    winner, both stakes refunded). Never both, never a winner without
--    settlement. `endReason` records how it ended.
ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMPTZ(3);
ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "endReason" TEXT;

ALTER TABLE "Match" DROP CONSTRAINT IF EXISTS "match_winner_when_settled";
ALTER TABLE "Match" DROP CONSTRAINT IF EXISTS "match_settled_iff_winner";
ALTER TABLE "Match" DROP CONSTRAINT IF EXISTS "match_void_exclusive";
ALTER TABLE "Match" DROP CONSTRAINT IF EXISTS "match_end_reason_consistent";
ALTER TABLE "Match" DROP CONSTRAINT IF EXISTS "match_end_reason_kind";

ALTER TABLE "Match" ADD CONSTRAINT "match_settled_iff_winner"
  CHECK (("settledAt" IS NULL) = ("winnerId" IS NULL));
ALTER TABLE "Match" ADD CONSTRAINT "match_void_exclusive"
  CHECK ("voidedAt" IS NULL OR ("settledAt" IS NULL AND "winnerId" IS NULL));
ALTER TABLE "Match" ADD CONSTRAINT "match_end_reason_consistent"
  CHECK (("endReason" IS NULL) = ("settledAt" IS NULL AND "voidedAt" IS NULL));
ALTER TABLE "Match" ADD CONSTRAINT "match_end_reason_kind"
  CHECK (
    "endReason" IS NULL
    OR (
      "endReason" IN ('SCORE', 'FORFEIT', 'VOID')
      AND ("endReason" = 'VOID') = ("voidedAt" IS NOT NULL)
    )
  );

-- 2. At most one round can be awaiting moves per match. This is the database
--    backstop against a race creating two "next" rounds.
CREATE UNIQUE INDEX IF NOT EXISTS "one_active_round_per_match"
  ON "Round" ("matchId")
  WHERE state = 'AWAITING_MOVES';

-- 3. Round numbers are positive and a round can only have a winner once it is
--    closed (revealed or timed out).
ALTER TABLE "Round" DROP CONSTRAINT IF EXISTS "round_number_positive";
ALTER TABLE "Round" ADD CONSTRAINT "round_number_positive"
  CHECK ("roundNumber" >= 1);
ALTER TABLE "Round" DROP CONSTRAINT IF EXISTS "round_winner_only_when_closed";
ALTER TABLE "Round" ADD CONSTRAINT "round_winner_only_when_closed"
  CHECK ("winnerId" IS NULL OR state IN ('REVEALED', 'TIMED_OUT'));
