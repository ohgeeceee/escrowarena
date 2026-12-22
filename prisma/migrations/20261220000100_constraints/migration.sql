-- Constraints and indexes that Prisma's schema language cannot express.
-- Idempotent so it is safe to re-apply to an existing database.

-- 1. No wallet can ever go negative, even if application code has a bug.
ALTER TABLE "Wallet" DROP CONSTRAINT IF EXISTS "wallet_non_negative";
ALTER TABLE "Wallet" ADD CONSTRAINT "wallet_non_negative"
  CHECK ("balanceCents" >= 0 AND "lockedCents" >= 0);

-- 2. Wagers are positive whole cents within a sanity bound ($50k).
ALTER TABLE "Table" DROP CONSTRAINT IF EXISTS "table_wager_positive";
ALTER TABLE "Table" ADD CONSTRAINT "table_wager_positive"
  CHECK ("wagerCents" > 0);
ALTER TABLE "Table" DROP CONSTRAINT IF EXISTS "table_wager_bounds";
ALTER TABLE "Table" ADD CONSTRAINT "table_wager_bounds"
  CHECK ("wagerCents" <= 5000000);

-- 3. A player can never be their own opponent.
ALTER TABLE "Table" DROP CONSTRAINT IF EXISTS "table_host_ne_opponent";
ALTER TABLE "Table" ADD CONSTRAINT "table_host_ne_opponent"
  CHECK ("opponentId" IS NULL OR "opponentId" <> "hostId");

-- 4. Escrow amounts are always positive.
ALTER TABLE "Escrow" DROP CONSTRAINT IF EXISTS "escrow_amount_positive";
ALTER TABLE "Escrow" ADD CONSTRAINT "escrow_amount_positive"
  CHECK ("amountCents" > 0);

-- 5. A user may host at most ONE open table at a time.
--    Kills lobby spam and makes "join your own table" impossible to reach by accident.
CREATE UNIQUE INDEX IF NOT EXISTS "one_open_table_per_host"
  ON "Table" ("hostId")
  WHERE state = 'OPEN';

-- 6. Partial index for the lobby feed query (state = OPEN only).
CREATE INDEX IF NOT EXISTS "lobby_feed"
  ON "Table" ("gameType", "wagerCents", "createdAt" DESC)
  WHERE state = 'OPEN';

-- 7. A settled match must record who won and when. (No-op guard for Phase 3.)
ALTER TABLE "Match" DROP CONSTRAINT IF EXISTS "match_winner_when_settled";
ALTER TABLE "Match" ADD CONSTRAINT "match_winner_when_settled"
  CHECK ("settledAt" IS NULL OR "winnerId" IS NOT NULL);
