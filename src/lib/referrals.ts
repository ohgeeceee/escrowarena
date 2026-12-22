/**
 * Shared Syndicate Refer-a-Friend program configuration, tier math,
 * milestones, and referral code validation (safe for both client & server).
 */

export const REFERRAL_COOKIE_NAME = "wager_ref";
export const REFERRAL_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{3,19}$/;

/** Instant play credit granted to a new user registering via a referral link/code. */
export const WELCOME_BONUS_CENTS = 500n; // $5.00

/** Minimum approved first deposit required for a referred friend to count as qualified. */
export const MIN_QUALIFYING_DEPOSIT_CENTS = 1000n; // $10.00

/** First-deposit match percentage in basis points (2500 bps = 25%). */
export const DEPOSIT_MATCH_BPS = 2500n;

/** Maximum first-deposit match bonus for the referred friend. */
export const DEPOSIT_MATCH_CAP_CENTS = 5000n; // $50.00

export type SyndicateTierKey = "BRONZE" | "SILVER" | "GOLD" | "DIAMOND";

export type SyndicateTier = {
  key: SyndicateTierKey;
  name: string;
  minQualified: number;
  /** Instant cash bounty paid to referrer when each referred friend qualifies ($10-$25). */
  bountyCents: bigint;
  /** Lifetime match commission on friend's wager in basis points (150 = 1.5% .. 600 = 6.0%). */
  commissionBps: bigint;
  /** VIP rake discount on the referrer's own winning matches (0..10000 bps). */
  rakeDiscountBps: bigint;
  accent: string;
  badgeClass: string;
  tagline: string;
};

export const SYNDICATE_TIERS: readonly SyndicateTier[] = [
  {
    key: "BRONZE",
    name: "Bronze Syndicate",
    minQualified: 0,
    bountyCents: 1000n, // $10.00
    commissionBps: 150n, // 1.5%
    rakeDiscountBps: 0n,
    accent: "text-amber-300",
    badgeClass: "border-amber-500/35 bg-amber-500/10 text-amber-200",
    tagline: "Start earning cash bounties + 1.5% lifetime match volume on day one.",
  },
  {
    key: "SILVER",
    name: "Silver Syndicate",
    minQualified: 3,
    bountyCents: 1500n, // $15.00
    commissionBps: 250n, // 2.5%
    rakeDiscountBps: 2500n, // 25% rakeback
    accent: "text-zinc-200",
    badgeClass: "border-zinc-300/40 bg-zinc-200/10 text-zinc-100",
    tagline: "+50% higher bounties, 2.5% lifetime volume share & 25% VIP rakeback.",
  },
  {
    key: "GOLD",
    name: "Gold Syndicate",
    minQualified: 10,
    bountyCents: 2000n, // $20.00
    commissionBps: 400n, // 4.0%
    rakeDiscountBps: 5000n, // 50% rakeback
    accent: "text-yellow-300",
    badgeClass: "border-yellow-400/45 bg-yellow-400/15 text-yellow-200",
    tagline: "$20 per friend, 4.0% perpetual match commissions & 50% VIP rakeback.",
  },
  {
    key: "DIAMOND",
    name: "Diamond Syndicate",
    minQualified: 25,
    bountyCents: 2500n, // $25.00
    commissionBps: 600n, // 6.0%
    rakeDiscountBps: 10000n, // 100% Zero-Rake VIP
    accent: "text-emerald-300",
    badgeClass: "border-emerald-400/50 bg-emerald-500/15 text-emerald-200",
    tagline: "Max $25 cash bounties, 6.0% lifetime commission & 0% Zero-Rake VIP status.",
  },
] as const;

export type ReferralMilestoneKey = "TIER_3" | "TIER_10" | "TIER_25" | "TIER_50";

export type ReferralMilestoneDef = {
  key: ReferralMilestoneKey;
  title: string;
  requiredQualified: number;
  rewardCents: bigint;
  subtitle: string;
};

export const REFERRAL_MILESTONES: readonly ReferralMilestoneDef[] = [
  {
    key: "TIER_3",
    title: "Silver Chest",
    requiredQualified: 3,
    rewardCents: 2500n, // $25.00
    subtitle: "Recruit 3 qualified players",
  },
  {
    key: "TIER_10",
    title: "Gold Vault",
    requiredQualified: 10,
    rewardCents: 10000n, // $100.00
    subtitle: "Recruit 10 qualified players",
  },
  {
    key: "TIER_25",
    title: "Diamond Jackpot",
    requiredQualified: 25,
    rewardCents: 35000n, // $350.00
    subtitle: "Recruit 25 qualified players",
  },
  {
    key: "TIER_50",
    title: "Arena Legend",
    requiredQualified: 50,
    rewardCents: 100000n, // $1,000.00
    subtitle: "Recruit 50 qualified players",
  },
] as const;

const RESERVED_CODES = new Set([
  "ADMIN",
  "SUPPORT",
  "ESCROW",
  "SYSTEM",
  "LOGIN",
  "REGISTER",
  "DASHBOARD",
  "REFERRAL",
  "REFERRALS",
  "ARENA",
  "API",
  "HELP",
]);

export function getSyndicateTier(qualifiedCount: number): SyndicateTier {
  let current = SYNDICATE_TIERS[0];
  for (const tier of SYNDICATE_TIERS) {
    if (qualifiedCount >= tier.minQualified) {
      current = tier;
    }
  }
  return current;
}

export function getNextSyndicateTier(qualifiedCount: number): SyndicateTier | null {
  for (const tier of SYNDICATE_TIERS) {
    if (tier.minQualified > qualifiedCount) {
      return tier;
    }
  }
  return null;
}

export function getMilestoneDef(key: string): ReferralMilestoneDef | null {
  return REFERRAL_MILESTONES.find((m) => m.key === key) ?? null;
}

export function normalizeReferralCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function validateCustomReferralCode(raw: string): { ok: true; code: string } | { ok: false; message: string } {
  const code = normalizeReferralCode(raw);
  if (!REFERRAL_CODE_PATTERN.test(code)) {
    return {
      ok: false,
      message: "Referral code must be 4–20 characters using letters, numbers, '-' or '_'.",
    };
  }
  if (RESERVED_CODES.has(code)) {
    return {
      ok: false,
      message: "That code is reserved. Choose a unique custom code.",
    };
  }
  return { ok: true, code };
}

export function computeDepositMatchCents(depositCents: bigint): bigint {
  if (depositCents < MIN_QUALIFYING_DEPOSIT_CENTS) return 0n;
  const raw = (depositCents * DEPOSIT_MATCH_BPS) / 10_000n;
  return raw > DEPOSIT_MATCH_CAP_CENTS ? DEPOSIT_MATCH_CAP_CENTS : raw;
}

export function formatBpsPercent(bps: bigint | number | string): string {
  const n = typeof bps === "bigint" ? Number(bps) : Number(bps);
  const pct = n / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}
