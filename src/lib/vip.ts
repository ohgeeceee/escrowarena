/**
 * VIP Rank Ladder & Instant Rakeback configuration.
 * Shared safely between server and client (no DB imports).
 */

export type VipTierKey = "BRONZE" | "SILVER" | "GOLD" | "EMERALD" | "OBSIDIAN";

export type VipTier = {
  key: VipTierKey;
  name: string;
  minWageredCents: bigint;
  /** Rakeback rate in basis points of settled wager volume (100 bps = 1.00%). */
  rakebackBps: number;
  badgeClass: string;
  accentClass: string;
  barClass: string;
};

export const MIN_VIP_CLAIM_CENTS = 50n; // $0.50

export const VIP_TIERS: readonly VipTier[] = [
  {
    key: "BRONZE",
    name: "Bronze",
    minWageredCents: 0n,
    rakebackBps: 25,
    badgeClass: "border-amber-600/40 bg-amber-600/15 text-amber-200",
    accentClass: "text-amber-300",
    barClass: "from-amber-500 to-amber-300",
  },
  {
    key: "SILVER",
    name: "Silver",
    minWageredCents: 25_000n, // $250
    rakebackBps: 50,
    badgeClass: "border-zinc-300/40 bg-zinc-300/10 text-zinc-100",
    accentClass: "text-zinc-200",
    barClass: "from-zinc-400 to-zinc-100",
  },
  {
    key: "GOLD",
    name: "Gold",
    minWageredCents: 100_000n, // $1,000
    rakebackBps: 75,
    badgeClass: "border-yellow-400/45 bg-yellow-400/15 text-yellow-200",
    accentClass: "text-yellow-300",
    barClass: "from-amber-400 to-yellow-200",
  },
  {
    key: "EMERALD",
    name: "Emerald",
    minWageredCents: 500_000n, // $5,000
    rakebackBps: 100,
    badgeClass: "border-emerald-400/45 bg-emerald-500/15 text-emerald-200",
    accentClass: "text-emerald-300",
    barClass: "from-emerald-500 to-emerald-300",
  },
  {
    key: "OBSIDIAN",
    name: "Obsidian",
    minWageredCents: 2_500_000n, // $25,000
    rakebackBps: 150,
    badgeClass: "border-emerald-300/50 bg-zinc-950/90 text-emerald-200 shadow-[0_0_20px_-4px_rgba(16,185,129,0.45)]",
    accentClass: "text-emerald-200",
    barClass: "from-emerald-400 via-teal-300 to-amber-300",
  },
];

export type VipTierProgress = {
  tier: VipTier;
  nextTier: VipTier | null;
  progressPct: number;
  rakebackBps: number;
};

export function getVipTierForWagered(totalWageredCents: bigint): VipTierProgress {
  const wagered = totalWageredCents < 0n ? 0n : totalWageredCents;

  let currentIndex = 0;
  for (let i = VIP_TIERS.length - 1; i >= 0; i--) {
    if (wagered >= VIP_TIERS[i].minWageredCents) {
      currentIndex = i;
      break;
    }
  }

  const tier = VIP_TIERS[currentIndex];
  const nextTier = currentIndex + 1 < VIP_TIERS.length ? VIP_TIERS[currentIndex + 1] : null;

  let progressPct = 100;
  if (nextTier) {
    const span = nextTier.minWageredCents - tier.minWageredCents;
    const elapsed = wagered - tier.minWageredCents;
    if (span > 0n) {
      const tenths = Number((elapsed * 1000n) / span);
      progressPct = Math.min(100, Math.max(0, tenths / 10));
    }
  }

  return {
    tier,
    nextTier,
    progressPct,
    rakebackBps: tier.rakebackBps,
  };
}

export function formatRakebackBps(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}
