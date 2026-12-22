-- Phase 8: Syndicate Refer-a-Friend Program
-- Adds referral tracking on User, REFERRAL_BONUS ledger transaction type,
-- ReferralReward audit history, and ReferralMilestoneClaim jackpot claims.

ALTER TYPE "TxType" ADD VALUE IF NOT EXISTS 'REFERRAL_BONUS';

CREATE TYPE "ReferralRewardKind" AS ENUM (
    'WELCOME_BONUS',
    'DEPOSIT_MATCH',
    'QUALIFICATION_BOUNTY',
    'MATCH_COMMISSION',
    'MILESTONE_BONUS'
);

ALTER TABLE "User"
    ADD COLUMN "referralCode" TEXT,
    ADD COLUMN "referredById" UUID,
    ADD COLUMN "referralQualifiedAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "User_referralCode_key" ON "User"("referralCode");
CREATE INDEX "User_referredById_referralQualifiedAt_idx" ON "User"("referredById", "referralQualifiedAt");

ALTER TABLE "User"
    ADD CONSTRAINT "User_referredById_fkey"
    FOREIGN KEY ("referredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Prevent self-referral at the database level
ALTER TABLE "User"
    ADD CONSTRAINT "user_no_self_referral"
    CHECK ("referredById" IS NULL OR "referredById" <> "id");

CREATE TABLE "ReferralReward" (
    "id" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "sourceUserId" UUID,
    "kind" "ReferralRewardKind" NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "matchId" UUID,
    "paymentRequestId" UUID,
    "milestoneKey" TEXT,
    "ledgerTransactionId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferralReward_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReferralReward_ledgerTransactionId_key" ON "ReferralReward"("ledgerTransactionId");
CREATE INDEX "ReferralReward_recipientId_createdAt_idx" ON "ReferralReward"("recipientId", "createdAt");
CREATE INDEX "ReferralReward_sourceUserId_kind_idx" ON "ReferralReward"("sourceUserId", "kind");
CREATE INDEX "ReferralReward_kind_createdAt_idx" ON "ReferralReward"("kind", "createdAt");

ALTER TABLE "ReferralReward"
    ADD CONSTRAINT "ReferralReward_recipientId_fkey"
    FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReferralReward"
    ADD CONSTRAINT "ReferralReward_sourceUserId_fkey"
    FOREIGN KEY ("sourceUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ReferralReward"
    ADD CONSTRAINT "referral_reward_positive_amount"
    CHECK ("amountCents" > 0);

CREATE TABLE "ReferralMilestoneClaim" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "milestoneKey" TEXT NOT NULL,
    "qualifiedCountAtClaim" INTEGER NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "ledgerTransactionId" UUID NOT NULL,
    "claimedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferralMilestoneClaim_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReferralMilestoneClaim_ledgerTransactionId_key" ON "ReferralMilestoneClaim"("ledgerTransactionId");
CREATE UNIQUE INDEX "ReferralMilestoneClaim_userId_milestoneKey_key" ON "ReferralMilestoneClaim"("userId", "milestoneKey");
CREATE INDEX "ReferralMilestoneClaim_userId_claimedAt_idx" ON "ReferralMilestoneClaim"("userId", "claimedAt");

ALTER TABLE "ReferralMilestoneClaim"
    ADD CONSTRAINT "ReferralMilestoneClaim_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReferralMilestoneClaim"
    ADD CONSTRAINT "referral_milestone_positive_amount"
    CHECK ("amountCents" > 0);
