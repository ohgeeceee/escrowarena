-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "GameType" AS ENUM ('RPS', 'COINFLIP');

-- CreateEnum
CREATE TYPE "MatchFormat" AS ENUM ('BO1', 'BO3');

-- CreateEnum
CREATE TYPE "TableState" AS ENUM ('OPEN', 'MATCHED', 'IN_PROGRESS', 'SETTLING', 'COMPLETED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "EscrowState" AS ENUM ('HELD', 'RELEASED', 'REFUNDED', 'FORFEITED');

-- CreateEnum
CREATE TYPE "RoundState" AS ENUM ('AWAITING_MOVES', 'REVEALED', 'TIMED_OUT', 'VOID');

-- CreateEnum
CREATE TYPE "Move" AS ENUM ('ROCK', 'PAPER', 'SCISSORS', 'HEADS', 'TAILS');

-- CreateEnum
CREATE TYPE "AccountKind" AS ENUM ('USER_AVAILABLE', 'USER_LOCKED', 'PLATFORM_RAKE', 'PLATFORM_TREASURY');

-- CreateEnum
CREATE TYPE "TxType" AS ENUM ('DEPOSIT', 'WITHDRAWAL', 'ESCROW_HOLD', 'REFUND', 'PAYOUT', 'RAKE', 'FORFEIT', 'ADJUSTMENT');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "passwordHash" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Wallet" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "balanceCents" BIGINT NOT NULL DEFAULT 10000,
    "lockedCents" BIGINT NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerTransaction" (
    "id" UUID NOT NULL,
    "type" "TxType" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "tableId" UUID,
    "matchId" UUID,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "account" "AccountKind" NOT NULL,
    "walletId" UUID,
    "userId" UUID,
    "amountCents" BIGINT NOT NULL,
    "balanceAfterCents" BIGINT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Table" (
    "id" UUID NOT NULL,
    "hostId" UUID NOT NULL,
    "opponentId" UUID,
    "gameType" "GameType" NOT NULL,
    "format" "MatchFormat" NOT NULL,
    "wagerCents" BIGINT NOT NULL,
    "state" "TableState" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 0,
    "serverSeed" TEXT NOT NULL,
    "serverSeedHash" TEXT NOT NULL,
    "clientSeedHost" TEXT,
    "clientSeedOpponent" TEXT,
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Table_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Escrow" (
    "id" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "state" "EscrowState" NOT NULL DEFAULT 'HELD',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Escrow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Match" (
    "id" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "bestOf" INTEGER NOT NULL,
    "hostScore" INTEGER NOT NULL DEFAULT 0,
    "opponentScore" INTEGER NOT NULL DEFAULT 0,
    "potCents" BIGINT NOT NULL,
    "rakeCents" BIGINT NOT NULL DEFAULT 0,
    "winnerId" UUID,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMPTZ(3),

    CONSTRAINT "Match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Round" (
    "id" UUID NOT NULL,
    "matchId" UUID NOT NULL,
    "roundNumber" INTEGER NOT NULL,
    "state" "RoundState" NOT NULL DEFAULT 'AWAITING_MOVES',
    "deadlineAt" TIMESTAMPTZ(3) NOT NULL,
    "hostMoveHash" TEXT,
    "hostNonce" TEXT,
    "hostMove" "Move",
    "hostSubmittedAt" TIMESTAMPTZ(3),
    "opponentMoveHash" TEXT,
    "opponentNonce" TEXT,
    "opponentMove" "Move",
    "opponentSubmittedAt" TIMESTAMPTZ(3),
    "winnerId" UUID,
    "revealedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Round_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TableEvent" (
    "id" BIGSERIAL NOT NULL,
    "tableId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "actorId" UUID,
    "payload" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TableEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Wallet_userId_key" ON "Wallet"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTransaction_idempotencyKey_key" ON "LedgerTransaction"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LedgerTransaction_tableId_idx" ON "LedgerTransaction"("tableId");

-- CreateIndex
CREATE INDEX "LedgerTransaction_createdAt_idx" ON "LedgerTransaction"("createdAt");

-- CreateIndex
CREATE INDEX "LedgerEntry_walletId_createdAt_idx" ON "LedgerEntry"("walletId", "createdAt");

-- CreateIndex
CREATE INDEX "LedgerEntry_transactionId_idx" ON "LedgerEntry"("transactionId");

-- CreateIndex
CREATE INDEX "LedgerEntry_account_userId_idx" ON "LedgerEntry"("account", "userId");

-- CreateIndex
CREATE INDEX "Table_state_gameType_wagerCents_format_idx" ON "Table"("state", "gameType", "wagerCents", "format");

-- CreateIndex
CREATE INDEX "Table_hostId_state_idx" ON "Table"("hostId", "state");

-- CreateIndex
CREATE INDEX "Table_state_expiresAt_idx" ON "Table"("state", "expiresAt");

-- CreateIndex
CREATE INDEX "Escrow_userId_state_idx" ON "Escrow"("userId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "Escrow_tableId_userId_key" ON "Escrow"("tableId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Match_tableId_key" ON "Match"("tableId");

-- CreateIndex
CREATE INDEX "Match_settledAt_idx" ON "Match"("settledAt");

-- CreateIndex
CREATE INDEX "Round_state_deadlineAt_idx" ON "Round"("state", "deadlineAt");

-- CreateIndex
CREATE UNIQUE INDEX "Round_matchId_roundNumber_key" ON "Round"("matchId", "roundNumber");

-- CreateIndex
CREATE INDEX "TableEvent_tableId_id_idx" ON "TableEvent"("tableId", "id");

-- AddForeignKey
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Table" ADD CONSTRAINT "Table_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Table" ADD CONSTRAINT "Table_opponentId_fkey" FOREIGN KEY ("opponentId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Escrow" ADD CONSTRAINT "Escrow_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "Table"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "Table"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Round" ADD CONSTRAINT "Round_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableEvent" ADD CONSTRAINT "TableEvent_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "Table"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

