import { beforeEach, describe, expect, it } from "vitest";
import {
  createSupportTicket,
  generateSupportReply,
  listAdminSupportTickets,
  listUserSupportTickets,
  replyToSupportTicketAsAdmin,
  replyToSupportTicketAsUser,
  updateSupportTicketStatus,
} from "@/server/support-agent";
import {
  createDepositRequest,
  ensureDefaultPaymentMethods,
  getAdminOverviewData,
} from "@/server/wallet-service";
import { makeUser, resetDb } from "./helpers/db";

beforeEach(async () => {
  await resetDb();
  await ensureDefaultPaymentMethods();
});

describe("support@escrowarena.com hybrid support agent", () => {
  it("answers live wallet, deposit, game rules, and provably fair queries accurately", async () => {
    const alice = await makeUser("Alice", 4_250n);
    await createDepositRequest({
      userId: alice.id,
      amountCents: 2_500n,
      method: "ZELLE",
      reference: "ZELLE-REF-9988",
    });

    const walletRes = await generateSupportReply({
      message: "Check my wallet balance",
      userId: alice.id,
    });
    expect(walletRes.reply).toContain("$42.50");
    expect(walletRes.reply).toContain("$25.00");
    expect(walletRes.source).toBe("builtin");

    const depRes = await generateSupportReply({
      message: "How do deposits work and what is my Zelle status?",
      userId: alice.id,
    });
    expect(depRes.reply).toContain("ZELLE-REF-9988");
    expect(depRes.reply).toContain("payments@escrowarena.com");

    const gameRes = await generateSupportReply({
      message: "How do I play David vs Goliath?",
      userId: null,
    });
    expect(gameRes.reply).toContain("David vs. Goliath");
    expect(gameRes.actions.some((a) => a.href.includes("GOLIATH"))).toBe(true);

    const fairRes = await generateSupportReply({
      message: "How is it provably fair?",
      userId: null,
    });
    expect(fairRes.reply).toContain("sha256");

    // Signed-out user asking about balance must never see Alice's funds
    const guestWallet = await generateSupportReply({
      message: "Check my wallet balance",
      userId: null,
    });
    expect(guestWallet.reply).not.toContain("$42.50");
    expect(guestWallet.reply).not.toContain("ZELLE-REF-9988");
  });

  it("handles human ticket escalation, admin replies, ownership guards, and resolution", async () => {
    const alice = await makeUser("Alice", 1_000n);
    const bob = await makeUser("Bob", 1_000n);
    const admin = await makeUser("Admin", 0n);

    const ticket = await createSupportTicket({
      userId: alice.id,
      subject: "Zelle deposit pending",
      message: "I sent $50 via Zelle with ref ABC123.",
    });
    expect(ticket.status).toBe("OPEN");
    expect(ticket.messages).toHaveLength(2); // user message + support@escrowarena.com acknowledgement

    // Bob cannot reply to Alice's ticket
    await expect(
      replyToSupportTicketAsUser({
        ticketId: ticket.id,
        userId: bob.id,
        authorName: "Bob",
        body: "Trying to hijack",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Admin sees ticket in overview and replies
    const overview = await getAdminOverviewData();
    expect(overview.summary.openSupportCount).toBe(1);
    expect(overview.supportTickets.some((t) => t.id === ticket.id)).toBe(true);

    await replyToSupportTicketAsAdmin({
      ticketId: ticket.id,
      adminId: admin.id,
      adminName: "Arena Admin",
      body: "Verified and credited your $50 deposit!",
      nextStatus: "WAITING_USER",
    });

    // Alice sees admin's reply and responds
    const aliceTickets = await listUserSupportTickets(alice.id);
    expect(aliceTickets[0]?.status).toBe("WAITING_USER");
    expect(aliceTickets[0]?.messages).toHaveLength(3);

    await replyToSupportTicketAsUser({
      ticketId: ticket.id,
      userId: alice.id,
      authorName: "Alice",
      body: "Got it, thank you!",
    });

    await updateSupportTicketStatus({ ticketId: ticket.id, status: "RESOLVED" });
    const adminTickets = await listAdminSupportTickets();
    expect(adminTickets[0]?.status).toBe("RESOLVED");

    // Guest ticket requires a valid email
    await expect(
      createSupportTicket({
        userId: null,
        guestEmail: "not-an-email",
        subject: "Locked out",
        message: "Cannot log into my account",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    const guestTicket = await createSupportTicket({
      userId: null,
      guestEmail: "guest@example.com",
      guestName: "Visitor",
      subject: "Password reset help",
      message: "Please help reset my account password.",
    });
    expect(guestTicket.guestEmail).toBe("guest@example.com");
  });
});
