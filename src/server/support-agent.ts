import { prisma } from "./db";
import { getConfig } from "./config";
import { listPaymentMethods } from "./wallet-service";
import { GAME_CATALOG, getGameDef } from "@/lib/games";
import { formatUsd } from "@/lib/money";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/validate";

export const SUPPORT_IDENTITY = "support@escrowarena.com";
export const SUPPORT_DISPLAY_NAME = "Escrow Arena Support";

export type SupportChatTurn = {
  role: "user" | "assistant";
  text: string;
};

export type SupportActionLink = {
  label: string;
  href: string;
};

export type SupportReplyResult = {
  reply: string;
  source: "gemini" | "builtin";
  category: string;
  suggestEscalate: boolean;
  actions: SupportActionLink[];
  quickReplies: string[];
};

type LiveSupportContext = {
  rakePct: string;
  wagerMin: string;
  wagerMax: string;
  moveWindowSeconds: number;
  revealWindowSeconds: number;
  tableTtlSeconds: number;
  methods: {
    code: string;
    label: string;
    accountHandle: string;
    instructions: string;
    minUsd: string;
    maxUsd: string;
  }[];
  user: {
    id: string;
    displayName: string;
    email: string;
    availableUsd: string;
    lockedUsd: string;
    pendingDepositCount: number;
    pendingDepositUsd: string;
    pendingWithdrawalCount: number;
    pendingWithdrawalUsd: string;
    recentPayments: {
      type: string;
      status: string;
      method: string;
      amountUsd: string;
      reference: string;
      adminNote: string | null;
      payoutReference: string | null;
      createdAt: string;
    }[];
    activeTables: {
      id: string;
      gameName: string;
      state: string;
      wagerUsd: string;
    }[];
  } | null;
};

/**
 * Loads strictly scoped live context for the support agent:
 *  - Public platform config & enabled payment methods
 *  - Only the authenticated caller's own wallet, recent payments, and active tables
 */
export async function buildSupportContext(userId?: string | null): Promise<LiveSupportContext> {
  const cfg = getConfig();
  const [methods, userRow, payments, tables] = await Promise.all([
    listPaymentMethods(true),
    userId
      ? prisma.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            displayName: true,
            email: true,
            wallet: { select: { balanceCents: true, lockedCents: true } },
          },
        })
      : Promise.resolve(null),
    userId
      ? prisma.paymentRequest.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          take: 6,
        })
      : Promise.resolve([]),
    userId
      ? prisma.table.findMany({
          where: {
            OR: [{ hostId: userId }, { opponentId: userId }],
            state: { in: ["OPEN", "MATCHED", "IN_PROGRESS", "SETTLING"] },
          },
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, gameType: true, state: true, wagerCents: true },
        })
      : Promise.resolve([]),
  ]);

  const pendingDep = payments.filter((p) => p.type === "DEPOSIT" && p.status === "PENDING");
  const pendingWd = payments.filter((p) => p.type === "WITHDRAWAL" && p.status === "PENDING");

  return {
    rakePct: `${(Number(cfg.rakeBps) / 100).toFixed(cfg.rakeBps % 100n === 0n ? 0 : 2)}%`,
    wagerMin: formatUsd(cfg.wagerMinCents),
    wagerMax: formatUsd(cfg.wagerMaxCents),
    moveWindowSeconds: cfg.moveWindowSeconds,
    revealWindowSeconds: cfg.revealWindowSeconds,
    tableTtlSeconds: cfg.tableTtlSeconds,
    methods: methods.map((m) => ({
      code: m.code,
      label: m.label,
      accountHandle: m.accountHandle,
      instructions: m.instructions,
      minUsd: formatUsd(m.minCents),
      maxUsd: formatUsd(m.maxCents),
    })),
    user: userRow
      ? {
          id: userRow.id,
          displayName: userRow.displayName,
          email: userRow.email,
          availableUsd: formatUsd(userRow.wallet?.balanceCents ?? 0n),
          lockedUsd: formatUsd(userRow.wallet?.lockedCents ?? 0n),
          pendingDepositCount: pendingDep.length,
          pendingDepositUsd: formatUsd(pendingDep.reduce((s, r) => s + r.amountCents, 0n)),
          pendingWithdrawalCount: pendingWd.length,
          pendingWithdrawalUsd: formatUsd(pendingWd.reduce((s, r) => s + r.amountCents, 0n)),
          recentPayments: payments.map((p) => ({
            type: p.type,
            status: p.status,
            method: p.method,
            amountUsd: formatUsd(p.amountCents),
            reference: p.reference,
            adminNote: p.adminNote,
            payoutReference: p.payoutReference,
            createdAt: p.createdAt.toISOString(),
          })),
          activeTables: tables.map((t) => ({
            id: t.id,
            gameName: getGameDef(t.gameType).name,
            state: t.state,
            wagerUsd: formatUsd(t.wagerCents),
          })),
        }
      : null,
  };
}

function detectCategory(text: string): string {
  const q = text.toLowerCase();
  if (/(deposit|load|fund|add money|zelle|cash\s?app|venmo|crypto|usdc|usdt|bank|wire|payment)/.test(q)) {
    return "DEPOSIT";
  }
  if (/(withdraw|cash\s?out|payout|refund)/.test(q)) return "WITHDRAWAL";
  if (/(fair|rigged|cheat|seed|hash|nonce|provably|sha256|proof)/.test(q)) return "FAIRNESS";
  if (/(account|login|sign\s?in|sign\s?up|register|password|forgot|reset|email|profile|2fa|two.?factor|authenticator|kyc|identity|verify my|faq)/.test(q)) return "ACCOUNT";
  if (/(game|rule|how to play|rps|coin|lizard|spock|morra|finger|odd|even|goliath|david|mind|bullseye|cup|shell|bomb|wire|mystery|box|timeout|forfeit|stuck|cancel)/.test(q)) {
    return "GAMEPLAY";
  }
  return "GENERAL";
}

function findMentionedGame(q: string) {
  const checks: [RegExp, (typeof GAME_CATALOG)[number]["id"]][] = [
    [/lizard|spock|rpsls/, "RPSLS"],
    [/morra|finger|odds?\s*(&|and)?\s*evens?/, "MORRA"],
    [/goliath|david/, "GOLIATH"],
    [/mind\s*read|dodge|match\s*vs/, "MIND_READ"],
    [/bullseye|closest|target/, "BULLSEYE"],
    [/cup|shell|shuffle|ball/, "SHELL_GAME"],
    [/bomb|wire|defus/, "BOMB_WIRE"],
    [/mystery|box|vault/, "MYSTERY_BOX"],
    [/coin\s*flip|heads|tails/, "COINFLIP"],
    [/rock|paper|scissors|\brps\b/, "RPS"],
  ];
  for (const [re, id] of checks) {
    if (re.test(q)) return getGameDef(id);
  }
  return null;
}

/**
 * Built-in smart support engine — works immediately with zero external API keys
 * using live database context + full Escrow Arena knowledge.
 */
export function buildBuiltinSupportReply(message: string, ctx: LiveSupportContext): SupportReplyResult {
  const q = message.toLowerCase().trim();
  const category = detectCategory(q);

  // 1. Explicit human / escalation / dispute request
  if (/(human|real person|talk to (an? )?(admin|agent|staff)|dispute|missing money|not credited|wrong balance|bug|support@escrowarena)/.test(q)) {
    return {
      reply:
        `I can escalate this straight to a human admin at ${SUPPORT_IDENTITY}. ` +
        `Click **"Open Human Ticket"** below with a short description (and any payment reference or Table ID), and an admin will review it directly inside the Admin Console and reply right back to your ticket.`,
      source: "builtin",
      category,
      suggestEscalate: true,
      actions: ctx.user ? [{ label: "Open Wallet & Panel", href: "/dashboard" }] : [{ label: "Sign In", href: "/login" }],
      quickReplies: ["Check my wallet", "Deposit status", "Withdrawal status"],
    };
  }

  // 2. Wallet / balance status check
  if (/(my )?(balance|wallet|how much|funds|locked)/.test(q) && !/(how|load|deposit|add|withdraw)/.test(q)) {
    if (!ctx.user) {
      return {
        reply:
          "Sign in to your account and I can instantly check your live available balance, locked escrow, and pending payment requests.",
        source: "builtin",
        category: "ACCOUNT",
        suggestEscalate: false,
        actions: [
          { label: "Sign In", href: "/login" },
          { label: "Create Account", href: "/register" },
        ],
        quickReplies: ["How do deposits work?", "What games can I play?", "How is it provably fair?"],
      };
    }
    const activeNote =
      ctx.user.activeTables.length > 0
        ? `\n\nActive tables (${ctx.user.activeTables.length}): ` +
          ctx.user.activeTables.map((t) => `${t.gameName} (${t.wagerUsd}, ${t.state})`).join(" · ")
        : "";
    return {
      reply:
        `Here's your live wallet snapshot for **${ctx.user.displayName}**:\n` +
        `• Available: **${ctx.user.availableUsd}**\n` +
        `• Locked in escrow: **${ctx.user.lockedUsd}**\n` +
        `• Pending deposits: **${ctx.user.pendingDepositUsd}** (${ctx.user.pendingDepositCount})\n` +
        `• Pending withdrawals: **${ctx.user.pendingWithdrawalUsd}** (${ctx.user.pendingWithdrawalCount})` +
        activeNote,
      source: "builtin",
      category: "GENERAL",
      suggestEscalate: false,
      actions: [
        { label: "Open Wallet & Panel", href: "/dashboard" },
        ...(ctx.user.activeTables[0] ? [{ label: "Jump to Active Table", href: `/tables/${ctx.user.activeTables[0].id}` }] : []),
      ],
      quickReplies: ["Deposit status", "Withdrawal status", "Talk to an admin"],
    };
  }

  // 3. Deposits / funding wallet
  if (category === "DEPOSIT") {
    const methodsText =
      ctx.methods.length > 0
        ? ctx.methods.map((m) => `• **${m.label}**: \`${m.accountHandle}\` (${m.minUsd}–${m.maxUsd})`).join("\n")
        : "• Deposits are currently paused by the administrator.";

    let userDepositsLine = "";
    if (ctx.user) {
      const deps = ctx.user.recentPayments.filter((p) => p.type === "DEPOSIT").slice(0, 3);
      if (deps.length > 0) {
        userDepositsLine =
          `\n\nYour recent deposits:\n` +
          deps
            .map(
              (d) =>
                `• ${d.amountUsd} via ${d.method} — **${d.status}** (ref: \`${d.reference}\`)${d.adminNote ? ` · Admin: ${d.adminNote}` : ""}`,
            )
            .join("\n");
      }
    }

    return {
      reply:
        `To load your wallet on Escrow Arena:\n` +
        `1. Open your **Wallet & Panel** (\`/dashboard\`) and pick a payment method.\n` +
        `2. Send funds to the handle shown below, then submit the exact dollar amount + your payment reference / TX ID.\n` +
        `3. Once an admin verifies your payment, your available balance credits automatically via our double-entry ledger.\n\n` +
        `Enabled deposit methods:\n${methodsText}` +
        userDepositsLine,
      source: "builtin",
      category: "DEPOSIT",
      suggestEscalate: Boolean(ctx.user && ctx.user.pendingDepositCount > 0),
      actions: [{ label: "Load Wallet", href: "/dashboard" }],
      quickReplies: ["Check my wallet", "How do withdrawals work?", "Talk to an admin"],
    };
  }

  // 4. Withdrawals / cashouts
  if (category === "WITHDRAWAL") {
    let wdLine = "";
    if (ctx.user) {
      const wds = ctx.user.recentPayments.filter((p) => p.type === "WITHDRAWAL").slice(0, 3);
      if (wds.length > 0) {
        wdLine =
          `\n\nYour recent withdrawals:\n` +
          wds
            .map(
              (w) =>
                `• ${w.amountUsd} via ${w.method} — **${w.status}**${w.payoutReference ? ` (TX: \`${w.payoutReference}\`)` : ""}${w.adminNote ? ` · Admin: ${w.adminNote}` : ""}`,
            )
            .join("\n");
      }
    }

    return {
      reply:
        `To withdraw winnings:\n` +
        `1. Open **Wallet & Panel** (\`/dashboard\`) → **Request Withdrawal**.\n` +
        `2. Choose your payout method, enter the amount and your payout destination (Zelle email/phone, $Cashtag, @Venmo, or USDC address).\n` +
        `3. Funds are reserved immediately so they can't be wagered while queued. While a withdrawal is **PENDING**, you can click **Cancel & Refund** anytime for an instant 100% refund.` +
        wdLine,
      source: "builtin",
      category: "WITHDRAWAL",
      suggestEscalate: Boolean(ctx.user && ctx.user.pendingWithdrawalCount > 0),
      actions: [{ label: "Request / Manage Withdrawal", href: "/dashboard" }],
      quickReplies: ["Check my wallet", "What are the fees?", "Talk to an admin"],
    };
  }

  // 5. Referrals
  if (/(refer|referral|invite|bonus|commission)/.test(q)) {
    return {
      reply:
        `You can share your personal referral link from your **Wallet & Panel** (\`/dashboard\`) or the Referrals section. ` +
        `When friends sign up with your code and play qualifying matches, referral bonuses and commissions credit automatically through the double-entry ledger!`,
      source: "builtin",
      category: "GENERAL",
      suggestEscalate: false,
      actions: [{ label: "Open Wallet & Panel", href: "/dashboard" }],
      quickReplies: ["Check my wallet", "What games can I play?"],
    };
  }

  // 6. Specific game rules
  const mentionedGame = findMentionedGame(q);
  if (mentionedGame) {
    return {
      reply:
        `${mentionedGame.emoji} **${mentionedGame.name}** (${mentionedGame.category})\n` +
        `${mentionedGame.rulesSummary}\n\n` +
        `• **Fairness**: ${mentionedGame.fairnessDetails}\n` +
        `• Every game is 100% symmetric (exact 50/50 equilibrium) and supports Best of 1 or Best of 3.`,
      source: "builtin",
      category: "GAMEPLAY",
      suggestEscalate: false,
      actions: [
        { label: `Try ${mentionedGame.shortName} vs Bot`, href: `/arena?game=${mentionedGame.id}` },
        { label: `Play ${mentionedGame.shortName} Live`, href: `/?game=${mentionedGame.id}#create-table` },
      ],
      quickReplies: ["List all 10 games", "How is it provably fair?", "What are the fees?"],
    };
  }

  // 7. All games list
  if (/(list|all|what|which).*(game|play)|10 games/.test(q)) {
    const list = GAME_CATALOG.map((g) => `• ${g.emoji} **${g.name}** — ${g.tagline}`).join("\n");
    return {
      reply:
        `Escrow Arena has **${GAME_CATALOG.length} provably fair 1v1 party & mind games** (all 50/50 symmetric, playable live or vs. Bot):\n\n${list}`,
      source: "builtin",
      category: "GAMEPLAY",
      suggestEscalate: false,
      actions: [
        { label: "Browse All Games", href: "/#games" },
        { label: "Play vs. Bot Demo", href: "/arena" },
      ],
      quickReplies: ["How does David vs Goliath work?", "How does Bomb Defusal work?", "How do deposits work?"],
    };
  }

  // 8. Timeouts / stuck / cancel
  if (/(timeout|stuck|forfeit|cancel|expired|disconnect)/.test(q)) {
    return {
      reply:
        `Here's how table timers & cancellations work:\n` +
        `• **Open table**: Cancel anytime before an opponent joins for an instant 100% refund. Unjoined tables auto-expire and refund after ${Math.round(ctx.tableTtlSeconds / 60)} minutes.\n` +
        `• **Live match**: Each round has a **${ctx.moveWindowSeconds}s commit window** and a **${ctx.revealWindowSeconds}s reveal window**.\n` +
        `• If one player stalls, our automated timeout worker forfeits the match to the player who acted. If *neither* acts, both stakes are voided and refunded in full.`,
      source: "builtin",
      category: "GAMEPLAY",
      suggestEscalate: true,
      actions: [{ label: "Check My Tables", href: "/dashboard" }],
      quickReplies: ["Check my wallet", "Talk to an admin"],
    };
  }

  // 9. Provably fair / verification
  if (category === "FAIRNESS") {
    return {
      reply:
        `Every duel on Escrow Arena is cryptographically verifiable:\n` +
        `1. **Commit–Reveal**: Your browser generates a 128-bit random nonce and sends only \`sha256(move:nonce:userId)\`. Nobody can see or react to your move.\n` +
        `2. **Seed Commitment**: \`sha256(serverSeed)\` is published *before* play starts; the raw \`serverSeed\` is revealed only after settlement.\n` +
        `3. **Public Proof**: After any finished match, open **Fairness Record** (\`/verify/<tableId>\`) to recompute every hash, coin/box/target outcome, and ledger posting yourself.`,
      source: "builtin",
      category: "FAIRNESS",
      suggestEscalate: false,
      actions: [{ label: "Try Demo Arena", href: "/arena" }],
      quickReplies: ["List all 10 games", "What are the fees?"],
    };
  }

  // 10. Fees / rake / limits
  if (/(fee|rake|commission|cut|limit|min|max|wager)/.test(q)) {
    return {
      reply:
        `Platform limits & fees:\n` +
        `• **Platform rake**: **${ctx.rakePct}** of the settled pot (0% rake on cancelled, expired, or voided matches — 100% refunded!).\n` +
        `• **Wager range**: **${ctx.wagerMin}** to **${ctx.wagerMax}** per player.`,
      source: "builtin",
      category: "GENERAL",
      suggestEscalate: false,
      actions: [{ label: "Open a Table", href: "/#create-table" }],
      quickReplies: ["How do deposits work?", "How do withdrawals work?"],
    };
  }

  // 11. Account / login / password / 2FA / KYC / FAQ
  if (category === "ACCOUNT") {
    return {
      reply: ctx.user
        ? `You're signed in as **${ctx.user.displayName}** (\`${ctx.user.email}\`).\n` +
          `• Edit your profile, change your password, enable **2FA (Authenticator + backup codes)**, or **Verify Identity (KYC)** inside **Account & Security** (\`/account\`).\n` +
          `• Need a quick walkthrough of how everything works? Check our **New Player FAQ** (\`/faq\`).`
        : `You can create an account at \`/register\`, sign in at \`/login\`, or reset a forgotten password at \`/forgot-password\`. ` +
          `Once signed in, open **Account & Security** (\`/account\`) to edit your profile, enable **2FA**, or verify your identity. ` +
          `You can also browse our **FAQ** (\`/faq\`) anytime!`,
      source: "builtin",
      category: "ACCOUNT",
      suggestEscalate: false,
      actions: ctx.user
        ? [
            { label: "Account & Security", href: "/account" },
            { label: "New User FAQ", href: "/faq" },
          ]
        : [
            { label: "Forgot Password", href: "/forgot-password" },
            { label: "New User FAQ", href: "/faq" },
            { label: "Sign In", href: "/login" },
          ],
      quickReplies: ["How do deposits work?", "List all 10 games", "Talk to an admin"],
    };
  }

  // Default helpful greeting / fallback
  return {
    reply:
      `Hi${ctx.user ? ` ${ctx.user.displayName}` : ""}! I'm the **${SUPPORT_IDENTITY}** assistant.\n\n` +
      `I can help with:\n` +
      `• Checking your live wallet balance, deposits & withdrawals\n` +
      `• Rules for all 10 provably fair 1v1 games\n` +
      `• Escrow holds, timers, fees (${ctx.rakePct}), and fairness proofs\n` +
      `• Escalating any issue directly to a human admin\n\n` +
      `Ask me anything or tap a quick topic below!`,
    source: "builtin",
    category: "GENERAL",
    suggestEscalate: false,
    actions: ctx.user
      ? [{ label: "Open Wallet & Panel", href: "/dashboard" }]
      : [{ label: "Create Account", href: "/register" }],
    quickReplies: [
      ctx.user ? "Check my wallet" : "How do deposits work?",
      "List all 10 games",
      "How is it provably fair?",
      "Talk to an admin",
    ],
  };
}

/**
 * Optional Gemini AI upgrade when GEMINI_API_KEY is configured in the environment.
 * Falls back transparently to the built-in smart engine if no key is set or on error.
 */
async function tryGeminiReply(
  message: string,
  history: SupportChatTurn[],
  ctx: LiveSupportContext,
): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const model = process.env.GEMINI_SUPPORT_MODEL?.trim() || "gemini-2.5-flash";
  const gamesSummary = GAME_CATALOG.map((g) => `- ${g.name} (${g.id}): ${g.rulesSummary}`).join("\n");
  const methodsSummary = ctx.methods
    .map((m) => `- ${m.label}: handle="${m.accountHandle}", limits=${m.minUsd}–${m.maxUsd}, instructions="${m.instructions}"`)
    .join("\n");
  const userBlock = ctx.user
    ? `Signed-in user: ${ctx.user.displayName} (${ctx.user.email})
Available: ${ctx.user.availableUsd}, Locked: ${ctx.user.lockedUsd}
Pending deposits: ${ctx.user.pendingDepositCount} (${ctx.user.pendingDepositUsd})
Pending withdrawals: ${ctx.user.pendingWithdrawalCount} (${ctx.user.pendingWithdrawalUsd})
Recent payments: ${JSON.stringify(ctx.user.recentPayments)}
Active tables: ${JSON.stringify(ctx.user.activeTables)}`
    : "Visitor is not signed in.";

  const systemInstruction = `You are the official customer support agent for Escrow Arena (support@escrowarena.com).
Be friendly, concise (2-6 short lines), accurate, and helpful. Never fabricate balances, payment approvals, or policies.
You are READ-ONLY: you cannot approve deposits, send money, or edit accounts — for manual intervention or disputes, instruct the user to click "Open Human Ticket" in this widget so an Admin can handle it.

Platform facts:
- Platform rake: ${ctx.rakePct} on settled pots (0% on cancelled/expired/voided matches).
- Wagers: ${ctx.wagerMin} to ${ctx.wagerMax}. Timers: ${ctx.moveWindowSeconds}s commit, ${ctx.revealWindowSeconds}s reveal.
- Provably fair: commit-reveal sha256(move:nonce:userId), server seed revealed after match at /verify/<tableId>.
- Games (10 total, all 50/50 symmetric):
${gamesSummary}
- Active deposit methods:
${methodsSummary}

${userBlock}`;

  const contents = [
    ...history.slice(-8).map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.text.slice(0, 1200) }],
    })),
    { role: "user", parts: [{ text: message.slice(0, 1500) }] },
  ];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: { temperature: 0.4, maxOutputTokens: 450 },
        }),
        signal: controller.signal,
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = json.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateSupportReply(input: {
  message: string;
  history?: SupportChatTurn[];
  userId?: string | null;
}): Promise<SupportReplyResult> {
  const trimmed = input.message.trim();
  if (!trimmed || trimmed.length > 1500) {
    throw new AppError("VALIDATION_ERROR", 400, "Message must be 1–1500 characters");
  }

  const ctx = await buildSupportContext(input.userId);
  const builtin = buildBuiltinSupportReply(trimmed, ctx);

  const geminiText = await tryGeminiReply(trimmed, input.history ?? [], ctx);
  if (geminiText) {
    return {
      ...builtin,
      reply: geminiText,
      source: "gemini",
    };
  }
  return builtin;
}

/* ── Support Ticket CRUD (Escalation & Admin Replies) ────────────────────── */

export async function createSupportTicket(input: {
  userId?: string | null;
  guestEmail?: string | null;
  guestName?: string | null;
  subject: string;
  category?: string;
  message: string;
  escalated?: boolean;
}) {
  const subject = input.subject.trim();
  const body = input.message.trim();
  if (subject.length < 3 || subject.length > 140) {
    throw new AppError("VALIDATION_ERROR", 400, "Subject must be 3–140 characters");
  }
  if (body.length < 5 || body.length > 2500) {
    throw new AppError("VALIDATION_ERROR", 400, "Message must be 5–2500 characters");
  }

  let authorName = input.guestName?.trim() || "Guest";
  const guestEmail = input.guestEmail?.trim().toLowerCase() || null;

  if (input.userId) {
    const user = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { displayName: true },
    });
    if (user) authorName = user.displayName;
  } else if (!guestEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail)) {
    throw new AppError("VALIDATION_ERROR", 400, "Please enter a valid email address so support@escrowarena.com can reply");
  }

  const category = (input.category?.trim() || detectCategory(`${subject} ${body}`)).toUpperCase().slice(0, 32);

  return prisma.supportTicket.create({
    data: {
      userId: input.userId ?? null,
      guestEmail: input.userId ? null : guestEmail,
      guestName: input.userId ? null : authorName,
      subject,
      category,
      status: "OPEN",
      escalated: input.escalated ?? true,
      messages: {
        create: [
          {
            sender: "USER",
            authorId: input.userId ?? null,
            authorName,
            body,
          },
          {
            sender: "AGENT",
            authorId: null,
            authorName: SUPPORT_IDENTITY,
            body: `Ticket received by ${SUPPORT_IDENTITY}. An Escrow Arena admin has been notified and will reply right here in your ticket thread.`,
          },
        ],
      },
    },
    include: {
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
}

export async function listUserSupportTickets(userId: string) {
  return prisma.supportTicket.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: 30,
    include: {
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
}

export async function replyToSupportTicketAsUser(input: {
  ticketId: string;
  userId: string;
  authorName: string;
  body: string;
}) {
  if (!isUuid(input.ticketId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid ticket id");
  const body = input.body.trim();
  if (body.length < 1 || body.length > 2500) {
    throw new AppError("VALIDATION_ERROR", 400, "Reply must be 1–2500 characters");
  }

  const ticket = await prisma.supportTicket.findUnique({ where: { id: input.ticketId } });
  if (!ticket) throw new AppError("NOT_FOUND", 404, "Support ticket not found");
  if (ticket.userId !== input.userId) {
    throw new AppError("FORBIDDEN", 403, "You can only reply to your own tickets");
  }

  const [message] = await prisma.$transaction([
    prisma.supportMessage.create({
      data: {
        ticketId: ticket.id,
        sender: "USER",
        authorId: input.userId,
        authorName: input.authorName,
        body,
      },
    }),
    prisma.supportTicket.update({
      where: { id: ticket.id },
      data: { status: "OPEN", escalated: true, updatedAt: new Date() },
    }),
  ]);

  return message;
}

export async function replyToSupportTicketAsAdmin(input: {
  ticketId: string;
  adminId: string;
  adminName: string;
  body: string;
  nextStatus?: "OPEN" | "WAITING_USER" | "RESOLVED";
}) {
  if (!isUuid(input.ticketId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid ticket id");
  const body = input.body.trim();
  if (body.length < 1 || body.length > 2500) {
    throw new AppError("VALIDATION_ERROR", 400, "Reply must be 1–2500 characters");
  }

  const ticket = await prisma.supportTicket.findUnique({ where: { id: input.ticketId } });
  if (!ticket) throw new AppError("NOT_FOUND", 404, "Support ticket not found");

  const status = input.nextStatus ?? "WAITING_USER";
  const [message] = await prisma.$transaction([
    prisma.supportMessage.create({
      data: {
        ticketId: ticket.id,
        sender: "ADMIN",
        authorId: input.adminId,
        authorName: `${input.adminName} (${SUPPORT_IDENTITY})`,
        body,
      },
    }),
    prisma.supportTicket.update({
      where: { id: ticket.id },
      data: { status, updatedAt: new Date() },
    }),
  ]);

  return message;
}

export async function updateSupportTicketStatus(input: {
  ticketId: string;
  status: "OPEN" | "WAITING_USER" | "RESOLVED";
}) {
  if (!isUuid(input.ticketId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid ticket id");
  return prisma.supportTicket.update({
    where: { id: input.ticketId },
    data: { status: input.status },
  });
}

export async function listAdminSupportTickets() {
  return prisma.supportTicket.findMany({
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    take: 100,
    include: {
      user: { select: { id: true, displayName: true, email: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
}
