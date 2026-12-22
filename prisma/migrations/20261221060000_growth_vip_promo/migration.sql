-- CreateTable
CREATE TABLE "VipRakebackClaim" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "tier" TEXT NOT NULL,
    "wageredBasisCents" BIGINT NOT NULL,
    "claimedCents" BIGINT NOT NULL,
    "ledgerTransactionId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VipRakebackClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromoCode" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "maxClaims" INTEGER NOT NULL DEFAULT 25,
    "claimsCount" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromoCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromoClaim" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "promoCodeId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "ledgerTransactionId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromoClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VipRakebackClaim_userId_createdAt_idx" ON "VipRakebackClaim"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PromoCode_code_key" ON "PromoCode"("code");

-- CreateIndex
CREATE INDEX "PromoCode_active_expiresAt_idx" ON "PromoCode"("active", "expiresAt");

-- CreateIndex
CREATE INDEX "PromoClaim_userId_createdAt_idx" ON "PromoClaim"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PromoClaim_promoCodeId_userId_key" ON "PromoClaim"("promoCodeId", "userId");

-- AddForeignKey
ALTER TABLE "VipRakebackClaim" ADD CONSTRAINT "VipRakebackClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoClaim" ADD CONSTRAINT "PromoClaim_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoClaim" ADD CONSTRAINT "PromoClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
