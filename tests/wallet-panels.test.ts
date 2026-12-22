import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { assertInvariants } from "@/server/invariants";
import { hashPassword, verifyPassword } from "@/server/password";
import { createSession, destroySessionByToken, findSessionUserByToken } from "@/server/auth";
import {
  adminAdjustWallet,
  approvePaymentRequest,
  cancelWithdrawalRequest,
  createDepositRequest,
  createWithdrawalRequest,
  ensureDefaultPaymentMethods,
  getAdminOverviewData,
  getUserDashboardData,
  rejectPaymentRequest,
} from "@/server/wallet-service";
import { makeUser, resetDb, walletOf } from "./helpers/db";

beforeEach(async () => {
  await resetDb();
  await ensureDefaultPaymentMethods();
});

describe("auth & wallet payment workflows", () => {
  it("hashes passwords with scrypt and manages HttpOnly session tokens", async () => {
    const hash = await hashPassword("Sup3rS3cret!");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("Sup3rS3cret!", hash)).toBe(true);
    expect(await verifyPassword("wrong-pass", hash)).toBe(false);

    const user = await makeUser("session-user", 500n);
    const { token } = await createSession(user.id);
    const found = await findSessionUserByToken(token);
    expect(found?.id).toBe(user.id);

    await destroySessionByToken(token);
    expect(await findSessionUserByToken(token)).toBeNull();
  });

  it("handles deposit submission, concurrent admin approval (no double credit), and rejection", async () => {
    const alice = await makeUser("alice", 0n);
    const admin = await makeUser("admin", 0n);

    const dep = await createDepositRequest({
      userId: alice.id,
      amountCents: 2_500n,
      method: "ZELLE",
      reference: "ZELLE-CONF-12345",
      userNote: "Sent from alice@example.com",
    });

    // Pending deposit must NOT credit the wallet yet
    expect(dep.status).toBe("PENDING");
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 0n, lockedCents: 0n });

    // 5 concurrent approvals must credit ONCE
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        approvePaymentRequest({ requestId: dep.id, adminId: admin.id, adminNote: "Verified" }),
      ),
    );
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(results.filter((r) => r.replayed)).toHaveLength(4);
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 2_500n, lockedCents: 0n });

    // Cannot reject an already-approved deposit
    await expect(
      rejectPaymentRequest({ requestId: dep.id, adminId: admin.id, adminNote: "Too late" }),
    ).rejects.toMatchObject({ code: "INVALID_STATE" });

    // Submitting and rejecting a second deposit moves zero money
    const dep2 = await createDepositRequest({
      userId: alice.id,
      amountCents: 5_000n,
      method: "CASHAPP",
      reference: "$fake-tx",
    });
    const rejected = await rejectPaymentRequest({
      requestId: dep2.id,
      adminId: admin.id,
      adminNote: "Payment not found",
    });
    expect(rejected.request.status).toBe("REJECTED");
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 2_500n, lockedCents: 0n });

    await assertInvariants();
  });

  it("reserves funds on withdrawal, prevents overdraw, refunds on reject/cancel, and marks paid safely", async () => {
    const bob = await makeUser("bob", 10_000n);
    const admin = await makeUser("admin", 0n);

    // Overdraw rejected atomically
    await expect(
      createWithdrawalRequest({
        userId: bob.id,
        amountCents: 10_001n,
        method: "ZELLE",
        reference: "bob@example.com",
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect(await walletOf(bob.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });

    // 1) Withdrawal requested -> funds immediately reserved; user cancels -> full refund (idempotent)
    const wd1 = await createWithdrawalRequest({
      userId: bob.id,
      amountCents: 4_000n,
      method: "ZELLE",
      reference: "bob@example.com",
    });
    expect(await walletOf(bob.id)).toEqual({ balanceCents: 6_000n, lockedCents: 0n });
    await assertInvariants();

    const cancels = await Promise.all(
      Array.from({ length: 4 }, () => cancelWithdrawalRequest({ requestId: wd1.id, userId: bob.id })),
    );
    expect(cancels.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await walletOf(bob.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });

    // 2) Withdrawal requested -> admin rejects -> full refund
    const wd2 = await createWithdrawalRequest({
      userId: bob.id,
      amountCents: 3_000n,
      method: "CASHAPP",
      reference: "$bob",
    });
    expect(await walletOf(bob.id)).toEqual({ balanceCents: 7_000n, lockedCents: 0n });
    const rej = await rejectPaymentRequest({
      requestId: wd2.id,
      adminId: admin.id,
      adminNote: "Invalid cashtag",
    });
    expect(rej.request.status).toBe("REJECTED");
    expect(await walletOf(bob.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });

    // 3) Withdrawal requested -> admin approves/marks paid -> balance stays debited once
    const wd3 = await createWithdrawalRequest({
      userId: bob.id,
      amountCents: 2_500n,
      method: "VENMO",
      reference: "@bob",
    });
    const paid = await approvePaymentRequest({
      requestId: wd3.id,
      adminId: admin.id,
      payoutReference: "VENMO-PAYOUT-999",
      adminNote: "Sent!",
    });
    expect(paid.request.status).toBe("APPROVED");
    expect(paid.request.payoutReference).toBe("VENMO-PAYOUT-999");
    expect(await walletOf(bob.id)).toEqual({ balanceCents: 7_500n, lockedCents: 0n });

    await assertInvariants();
  });

  it("supports admin manual balance adjustments and dashboard/admin overview queries", async () => {
    const carol = await makeUser("carol", 1_000n);
    const admin = await makeUser("admin", 0n);

    await adminAdjustWallet({
      targetUserId: carol.id,
      adminId: admin.id,
      amountCents: 500n,
      reason: "Welcome promo credit",
    });
    expect(await walletOf(carol.id)).toEqual({ balanceCents: 1_500n, lockedCents: 0n });

    await adminAdjustWallet({
      targetUserId: carol.id,
      adminId: admin.id,
      amountCents: -200n,
      reason: "Fee correction",
    });
    expect(await walletOf(carol.id)).toEqual({ balanceCents: 1_300n, lockedCents: 0n });

    await expect(
      adminAdjustWallet({
        targetUserId: carol.id,
        adminId: admin.id,
        amountCents: -2_000n,
        reason: "Too large debit",
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });

    const dash = await getUserDashboardData(carol.id);
    expect(dash.user.wallet?.balanceCents).toBe(1_300n);
    expect(dash.paymentMethods.length).toBeGreaterThanOrEqual(5);

    const overview = await getAdminOverviewData();
    expect(overview.summary.invariantsOk).toBe(true);
    expect(overview.summary.userCount).toBe(2);

    await assertInvariants();
  });
});
