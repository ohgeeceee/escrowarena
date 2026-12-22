import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { assertInvariants } from "@/server/invariants";
import { createTable, joinTable } from "@/server/table-service";
import { resolveGameTimeouts } from "@/server/game-service";
import {
  approvePaymentRequest,
  createDepositRequest,
  ensureDefaultPaymentMethods,
  getAdminOverviewData,
  getUserDashboardData,
} from "@/server/wallet-service";
import {
  applyReferralOnRegistrationInTx,
  claimReferralMilestone,
  ensureUserReferralCode,
  getReferralHubData,
  getReferralLeaderboard,
  lookupReferralCode,
  updateCustomReferralCode,
} from "@/server/referral-service";
import {
  DEPOSIT_MATCH_CAP_CENTS,
  WELCOME_BONUS_CENTS,
} from "@/lib/referrals";
import { makeUser, resetDb, walletOf } from "./helpers/db";
import { expireRound, playRound, roundOf } from "./helpers/game";

const originalRakeBps = process.env.PLATFORM_RAKE_BPS;

beforeEach(async () => {
  await resetDb();
  await ensureDefaultPaymentMethods();
  if (originalRakeBps === undefined) delete process.env.PLATFORM_RAKE_BPS;
  else process.env.PLATFORM_RAKE_BPS = originalRakeBps;
});

afterEach(() => {
  if (originalRakeBps === undefined) delete process.env.PLATFORM_RAKE_BPS;
  else process.env.PLATFORM_RAKE_BPS = originalRakeBps;
});

async function registerReferredUser(name: string, referrerCode: string, startingBalance = 0n) {
  const user = await makeUser(name, startingBalance);
  const result = await prisma.$transaction((tx) =>
    applyReferralOnRegistrationInTx(tx, {
      newUserId: user.id,
      rawCode: referrerCode,
      strictCode: true,
    }),
  );
  return { user, result };
}

async function qualifyViaDeposit(userId: string, adminId: string, amountCents: bigint) {
  const dep = await createDepositRequest({
    userId,
    amountCents,
    method: "ZELLE",
    reference: `ZELLE-${userId.slice(0, 8)}-${amountCents.toString()}`,
  });
  return approvePaymentRequest({ requestId: dep.id, adminId, adminNote: "Verified" });
}

describe("Syndicate Refer-a-Friend program", () => {
  it("generates codes, supports custom vanity codes, blocks collisions, and serves public lookup", async () => {
    const alice = await makeUser("Alice", 0n);
    const bob = await makeUser("Bob", 0n);

    const autoCode = await ensureUserReferralCode(alice.id);
    expect(autoCode.startsWith("ALICE-")).toBe(true);

    const vanity = await updateCustomReferralCode(alice.id, "acevip");
    expect(vanity).toBe("ACEVIP");

    // Duplicate vanity code rejected
    await expect(updateCustomReferralCode(bob.id, "ACEVIP")).rejects.toMatchObject({
      code: "REFERRAL_CODE_TAKEN",
    });

    // Reserved words rejected
    await expect(updateCustomReferralCode(bob.id, "ADMIN")).rejects.toMatchObject({
      code: "INVALID_REFERRAL_CODE",
    });

    const preview = await lookupReferralCode("acevip");
    expect(preview).not.toBeNull();
    expect(preview?.code).toBe("ACEVIP");
    expect(preview?.referrer.displayName).toBe("Alice");
    expect(preview?.referrer.tierKey).toBe("BRONZE");
    expect(preview?.perks.welcomeBonusCents).toBe(WELCOME_BONUS_CENTS);

    expect(await lookupReferralCode("DOESNOTEXIST")).toBeNull();
    await assertInvariants();
  });

  it("grants $5.00 instant welcome bonus on signup and blocks self-referral or invalid codes", async () => {
    const referrer = await makeUser("Alice", 0n);
    const code = await updateCustomReferralCode(referrer.id, "ALICE99");

    // Self-referral blocked
    await expect(
      prisma.$transaction((tx) =>
        applyReferralOnRegistrationInTx(tx, {
          newUserId: referrer.id,
          rawCode: code,
          strictCode: true,
        }),
      ),
    ).rejects.toMatchObject({ code: "SELF_REFERRAL" });

    // Unknown strict code rejected
    const stranger = await makeUser("Stranger", 0n);
    await expect(
      prisma.$transaction((tx) =>
        applyReferralOnRegistrationInTx(tx, {
          newUserId: stranger.id,
          rawCode: "NO-SUCH-CODE",
          strictCode: true,
        }),
      ),
    ).rejects.toMatchObject({ code: "INVALID_REFERRAL_CODE" });

    // Valid referral grants $5.00 welcome bonus atomically
    const { user: invitee, result } = await registerReferredUser("NewFriend", code, 0n);
    expect(result.applied).toBe(true);
    expect(result.referrerId).toBe(referrer.id);
    expect(result.welcomeBonusCents).toBe(500n);
    expect(await walletOf(invitee.id)).toEqual({ balanceCents: 500n, lockedCents: 0n });

    // Referrer has not received a bounty yet (friend hasn't deposited >= $10)
    expect(await walletOf(referrer.id)).toEqual({ balanceCents: 0n, lockedCents: 0n });

    await assertInvariants();
  });

  it("triggers 25% first-deposit boost (capped at $50) + tier-scaled cash bounties once per friend, race-safe", async () => {
    const alice = await makeUser("Alice", 0n);
    const admin = await makeUser("Admin", 0n);
    const code = await updateCustomReferralCode(alice.id, "ALICE-PRO");

    // Friend 1 deposits $5.00 (< $10 minimum) -> does NOT qualify yet
    const { user: f1 } = await registerReferredUser("Friend1", code, 0n);
    const smallRes = await qualifyViaDeposit(f1.id, admin.id, 500n);
    expect(smallRes.referral?.qualified).toBe(false);
    expect(await walletOf(f1.id)).toEqual({ balanceCents: 1_000n, lockedCents: 0n }); // $5 welcome + $5 deposit
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 0n, lockedCents: 0n });

    // Friend 1 makes a $40.00 deposit -> qualifies! 5 concurrent approvals must pay ONCE!
    const dep = await createDepositRequest({
      userId: f1.id,
      amountCents: 4_000n,
      method: "ZELLE",
      reference: "ZELLE-F1-40",
    });
    const approvals = await Promise.all(
      Array.from({ length: 5 }, () =>
        approvePaymentRequest({ requestId: dep.id, adminId: admin.id, adminNote: "OK" }),
      ),
    );
    expect(approvals.filter((a) => !a.replayed)).toHaveLength(1);
    const fresh = approvals.find((a) => !a.replayed)!;
    expect(fresh.referral?.qualified).toBe(true);
    expect(fresh.referral?.depositMatchCents).toBe(1_000n); // 25% of $40 = $10
    expect(fresh.referral?.referrerBountyCents).toBe(1_000n); // Bronze = $10

    // Friend 1 wallet: $5 welcome + $5 first small dep + $40 dep + $10 match = $60.00
    expect(await walletOf(f1.id)).toEqual({ balanceCents: 6_000n, lockedCents: 0n });
    // Alice wallet: $10.00 Bronze bounty
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 1_000n, lockedCents: 0n });

    // Second large deposit by Friend 1 must NOT re-trigger match or bounty
    const secondDep = await qualifyViaDeposit(f1.id, admin.id, 10_000n);
    expect(secondDep.referral?.qualified).toBe(false);
    expect(await walletOf(f1.id)).toEqual({ balanceCents: 16_000n, lockedCents: 0n });
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 1_000n, lockedCents: 0n });

    // Friend 2 deposits $300.00 -> 25% would be $75, capped at $50.00!
    const { user: f2 } = await registerReferredUser("Friend2", code, 0n);
    const f2Qual = await qualifyViaDeposit(f2.id, admin.id, 30_000n);
    expect(f2Qual.referral?.depositMatchCents).toBe(DEPOSIT_MATCH_CAP_CENTS); // $50.00 cap
    expect(f2Qual.referral?.referrerBountyCents).toBe(1_000n); // 2nd qualified -> still Bronze ($10)
    expect(await walletOf(f2.id)).toEqual({ balanceCents: 35_500n, lockedCents: 0n }); // $5 + $300 + $50

    // Friend 3 deposits $20.00 -> 3rd qualified friend bumps Alice to SILVER ($15 bounty)!
    const { user: f3 } = await registerReferredUser("Friend3", code, 0n);
    const f3Qual = await qualifyViaDeposit(f3.id, admin.id, 2_000n);
    expect(f3Qual.referral?.depositMatchCents).toBe(500n); // 25% of $20 = $5
    expect(f3Qual.referral?.referrerBountyCents).toBe(1_500n); // Silver = $15!

    // Alice total bounties: $10 + $10 + $15 = $35.00
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 3_500n, lockedCents: 0n });

    await assertInvariants();
  });

  it("pays lifetime match commissions on settled duels, blocks referrer-vs-invitee collusion, and ignores voids", async () => {
    const referrer = await makeUser("Alice", 10_000n);
    const stranger = await makeUser("Stranger", 20_000n);
    const code = await updateCustomReferralCode(referrer.id, "ALICE-COMM");

    const { user: friend } = await registerReferredUser("Bob", code, 10_000n);
    // Friend starts with 10_000 + 500 welcome = 10_500

    // 1) Friend plays $100.00 (10_000c) BO1 RPS match against Stranger -> Bronze commission = 1.5% = $1.50 (150c)
    const table1 = await createTable({
      hostId: friend.id,
      gameType: "RPS",
      format: "BO1",
      wagerCents: 10_000n,
    });
    await joinTable({ tableId: table1.id, userId: stranger.id });
    await playRound({
      tableId: table1.id,
      host: friend,
      joiner: stranger,
      hostMove: "ROCK",
      joinerMove: "SCISSORS",
    });

    // Referrer gets +150c (1.5% of 10_000c) automatically!
    expect(await walletOf(referrer.id)).toEqual({ balanceCents: 10_150n, lockedCents: 0n });

    // 2) Anti-collusion: Friend plays $100.00 match directly against Referrer -> $0 commission!
    const table2 = await createTable({
      hostId: friend.id,
      gameType: "RPS",
      format: "BO1",
      wagerCents: 10_000n,
    });
    await joinTable({ tableId: table2.id, userId: referrer.id });
    await playRound({
      tableId: table2.id,
      host: friend,
      joiner: referrer,
      hostMove: "ROCK",
      joinerMove: "SCISSORS",
    });
    // Referrer lost $100.00 wager -> 10_150 - 10_000 = 150c (NO commission added!)
    expect(await walletOf(referrer.id)).toEqual({ balanceCents: 150n, lockedCents: 0n });

    // 3) Voided match (both timeout with no commits) -> $0 commission!
    const table3 = await createTable({
      hostId: friend.id,
      gameType: "RPS",
      format: "BO1",
      wagerCents: 5_000n,
    });
    await joinTable({ tableId: table3.id, userId: stranger.id });
    const round = await roundOf(table3.id, 1);
    await expireRound(round.id, 5);
    const sweep = await resolveGameTimeouts();
    expect(sweep.voids).toBe(1);

    // Referrer balance unchanged at 150c
    expect(await walletOf(referrer.id)).toEqual({ balanceCents: 150n, lockedCents: 0n });

    await assertInvariants();
  });

  it("applies Silver/Gold/Diamond VIP rakeback discount on referrer's own winning matches", async () => {
    process.env.PLATFORM_RAKE_BPS = "400"; // 4% house rake

    const alice = await makeUser("Alice", 10_000n);
    const opponent = await makeUser("Opponent", 10_000n);
    const admin = await makeUser("Admin", 0n);
    const code = await updateCustomReferralCode(alice.id, "ALICE-VIP-RAKE");

    // Qualify 3 friends so Alice reaches SILVER tier (25% rakeback -> 4% rake becomes 3% rake)
    for (let i = 1; i <= 3; i += 1) {
      const { user } = await registerReferredUser(`Squad${i}`, code, 0n);
      await qualifyViaDeposit(user.id, admin.id, 1_000n);
    }
    // Alice wallet = 10_000 + 1_000 + 1_000 + 1_500 = 13_500c
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 13_500n, lockedCents: 0n });

    // Alice wins a $50.00 wager ($100.00 pot): normal 4% rake = $4.00, Silver 25% discount -> $3.00 rake!
    const table = await createTable({
      hostId: alice.id,
      gameType: "RPS",
      format: "BO1",
      wagerCents: 5_000n,
    });
    await joinTable({ tableId: table.id, userId: opponent.id });
    await playRound({
      tableId: table.id,
      host: alice,
      joiner: opponent,
      hostMove: "PAPER",
      joinerMove: "ROCK",
    });

    const match = await prisma.match.findUniqueOrThrow({ where: { tableId: table.id } });
    expect(match.rakeCents).toBe(300n); // $3.00 instead of $4.00!
    // Alice: 13_500 - 5_000 wager + 9_700 payout = 18_200c
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 18_200n, lockedCents: 0n });

    await assertInvariants();
  });

  it("enforces milestone lock, pays milestone jackpot once under concurrent claims, and populates hub + leaderboard + admin", async () => {
    const alice = await makeUser("Alice", 0n);
    const admin = await makeUser("Admin", 0n);
    const code = await updateCustomReferralCode(alice.id, "ALICE-KING");

    // Cannot claim Silver Chest (3 qualified) with 0 qualified friends
    await expect(
      claimReferralMilestone({ userId: alice.id, milestoneKey: "TIER_3" }),
    ).rejects.toMatchObject({ code: "MILESTONE_LOCKED" });

    // Qualify 3 friends -> Alice reaches Silver tier & unlocks Silver Chest ($25.00)
    for (let i = 1; i <= 3; i += 1) {
      const { user } = await registerReferredUser(`Recruit${i}`, code, 0n);
      await qualifyViaDeposit(user.id, admin.id, 1_500n);
    }

    // Also invite a 4th friend who hasn't deposited yet
    await registerReferredUser("PendingFriend", code, 0n);

    // Concurrent claim race for TIER_3 ($25.00) must credit ONCE
    const claims = await Promise.all(
      Array.from({ length: 5 }, () =>
        claimReferralMilestone({ userId: alice.id, milestoneKey: "TIER_3" }),
      ),
    );
    expect(claims.filter((c) => !c.replayed)).toHaveLength(1);
    expect(claims.filter((c) => c.replayed)).toHaveLength(4);

    // Alice wallet: $10 + $10 + $15 bounties + $25 milestone = $60.00 (6_000c)
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 6_000n, lockedCents: 0n });

    // Verify Referral Hub payload
    const hub = await getReferralHubData(alice.id);
    expect(hub.tier.current.key).toBe("SILVER");
    expect(hub.tier.next?.key).toBe("GOLD");
    expect(hub.stats.totalReferrals).toBe(4);
    expect(hub.stats.qualifiedCount).toBe(3);
    expect(hub.stats.pendingCount).toBe(1);
    expect(hub.stats.bountyEarnedCents).toBe(3_500n);
    expect(hub.stats.milestoneEarnedCents).toBe(2_500n);
    expect(hub.stats.totalReferrerEarnedCents).toBe(6_000n);
    expect(hub.milestones.find((m) => m.key === "TIER_3")?.claimed).toBe(true);
    expect(hub.milestones.find((m) => m.key === "TIER_10")?.unlocked).toBe(false);

    // Verify Leaderboard
    const leaderboard = await getReferralLeaderboard(10);
    expect(leaderboard[0]?.userId).toBe(alice.id);
    expect(leaderboard[0]?.totalEarnedCents).toBe(6_000n);

    // Verify Dashboard & Admin Overview integration
    const dash = await getUserDashboardData(alice.id);
    expect(dash.referral.code).toBe("ALICE-KING");
    expect(dash.referral.tierKey).toBe("SILVER");
    expect(dash.referral.totalEarnedCents).toBe(6_000n);

    const overview = await getAdminOverviewData();
    expect(overview.summary.invariantsOk).toBe(true);
    expect(overview.summary.totalReferredUsers).toBe(4);
    expect(overview.summary.qualifiedReferrals).toBe(3);
    expect(overview.summary.totalReferralBonusesPaidCents).toBeGreaterThan(6_000n);

    await assertInvariants();
  });
});
