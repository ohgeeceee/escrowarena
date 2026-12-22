/**
 * Wire shapes of the JSON API as seen by browser code (bigints arrive as
 * decimal strings, dates as ISO strings).
 */

import type { GameType, KycDocumentType, KycStatus } from "@/types/domain";

export type ApiUser = {
  id: string;
  displayName: string;
  email: string;
  role?: "USER" | "ADMIN";
  bio?: string | null;
  country?: string | null;
  avatarColor?: string;
  avatarUrl?: string | null;
  twoFactorEnabled?: boolean;
  twoFactorEnabledAt?: string | null;
  kycStatus?: KycStatus;
  kycVerifiedAt?: string | null;
  createdAt?: string;
  wallet: { balanceCents: string; lockedCents: string } | null;
};

export type ApiKycSubmission = {
  id: string;
  userId: string;
  status: KycStatus;
  fullLegalName: string;
  dateOfBirth: string;
  country: string;
  documentType: KycDocumentType;
  documentNumberLast4: string;
  documentFrontData?: string;
  documentBackData?: string | null;
  selfieData?: string | null;
  hasBackImage?: boolean;
  hasSelfieImage?: boolean;
  userNote: string | null;
  adminNote: string | null;
  reviewedById: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  user?: { id: string; displayName: string; email: string; kycStatus?: KycStatus };
  reviewedBy?: { id: string; displayName: string; email: string } | null;
};

export type ApiAccountProfile = {
  id: string;
  email: string;
  displayName: string;
  role: "USER" | "ADMIN";
  bio: string | null;
  country: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  twoFactorEnabled: boolean;
  twoFactorEnabledAt: string | null;
  remainingBackupCodes: number;
  kycStatus: KycStatus;
  kycVerifiedAt: string | null;
  activeSessionCount: number;
  createdAt: string;
  wallet: { balanceCents: string; lockedCents: string } | null;
  kycSubmissions: ApiKycSubmission[];
};

export type ApiPaymentMethod = {
  id: string;
  code: string;
  label: string;
  accountHandle: string;
  instructions: string;
  enabled: boolean;
  minCents: string;
  maxCents: string;
  sortOrder: number;
};

export type ApiPaymentRequest = {
  id: string;
  userId: string;
  type: "DEPOSIT" | "WITHDRAWAL";
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  amountCents: string;
  method: string;
  reference: string;
  userNote: string | null;
  adminNote: string | null;
  payoutReference: string | null;
  ledgerTransactionId: string | null;
  refundTransactionId: string | null;
  reviewedById: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  user?: { id: string; displayName: string; email: string };
  reviewedBy?: { id: string; displayName: string; email: string } | null;
};

export type ApiLedgerEntry = {
  id: string;
  transactionId: string;
  account: string;
  amountCents: string;
  balanceAfterCents: string | null;
  createdAt: string;
  transaction: {
    id?: string;
    type: string;
    idempotencyKey: string;
    tableId?: string | null;
    matchId?: string | null;
    metadata?: Record<string, unknown> | null;
  };
};

export type ApiRound = {
  id: string;
  matchId: string;
  roundNumber: number;
  state: "AWAITING_MOVES" | "REVEALED" | "TIMED_OUT" | "VOID";
  deadlineAt: string;
  hostMoveHash: string | null;
  hostNonce: string | null;
  hostMove: string | null;
  hostSubmittedAt: string | null;
  opponentMoveHash: string | null;
  opponentNonce: string | null;
  opponentMove: string | null;
  opponentSubmittedAt: string | null;
  winnerId: string | null;
  revealedAt: string | null;
  /** COINFLIP only: settled coin face, attached to rounds that already resolved. */
  coin?: "HEADS" | "TAILS" | null;
  /** Seed-derived outcome for games like COINFLIP, BULLSEYE, SHELL_GAME, BOMB_WIRE, MYSTERY_BOX. */
  roundOutcome?: string | null;
};

export type ApiMatch = {
  id: string;
  tableId: string;
  bestOf: number;
  hostScore: number;
  opponentScore: number;
  potCents: string;
  rakeCents: string;
  winnerId: string | null;
  startedAt: string;
  settledAt: string | null;
  voidedAt: string | null;
  endReason: string | null;
  rounds: ApiRound[];
};

export type ApiTable = {
  id: string;
  hostId: string;
  opponentId: string | null;
  gameType: GameType;
  format: "BO1" | "BO3";
  wagerCents: string;
  state: "OPEN" | "MATCHED" | "IN_PROGRESS" | "SETTLING" | "COMPLETED" | "CANCELLED" | "EXPIRED";
  serverSeedHash: string;
  serverSeed?: string;
  clientSeedHost: string | null;
  clientSeedOpponent: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ApiPlayer = { id: string; displayName: string };

export type ApiTableState = {
  table: ApiTable;
  players: { host: ApiPlayer | null; opponent: ApiPlayer | null };
  match: ApiMatch | null;
};

export type ApiTableEvent = {
  id: string;
  tableId: string;
  type: string;
  actorId: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
};

export type ApiChatMessage = {
  id: string;
  roomKey: string;
  tableId: string | null;
  body: string;
  createdAt: string;
  user: {
    id: string;
    displayName: string;
    role: "USER" | "ADMIN";
  };
};

export type ApiSyndicateTier = {
  key: "BRONZE" | "SILVER" | "GOLD" | "DIAMOND";
  name: string;
  minQualified: number;
  bountyCents: string;
  commissionBps: string;
  rakeDiscountBps: string;
  accent: string;
  badgeClass: string;
  tagline: string;
};

export type ApiReferralMilestone = {
  key: "TIER_3" | "TIER_10" | "TIER_25" | "TIER_50";
  title: string;
  subtitle: string;
  requiredQualified: number;
  rewardCents: string;
  unlocked: boolean;
  claimed: boolean;
  claimedAt: string | null;
};

export type ApiReferralFriend = {
  id: string;
  displayName: string;
  joinedAt: string;
  qualifiedAt: string | null;
  earnedForYouCents: string;
  rewardEvents: number;
};

export type ApiReferralReward = {
  id: string;
  kind:
    | "WELCOME_BONUS"
    | "DEPOSIT_MATCH"
    | "QUALIFICATION_BOUNTY"
    | "MATCH_COMMISSION"
    | "MILESTONE_BONUS";
  amountCents: string;
  description: string;
  sourceUser: { id: string; displayName: string } | null;
  createdAt: string;
};

export type ApiReferralLeaderboardEntry = {
  rank: number;
  userId: string;
  displayName: string;
  tierKey: "BRONZE" | "SILVER" | "GOLD" | "DIAMOND";
  tierName: string;
  qualifiedCount: number;
  totalReferrals: number;
  totalEarnedCents: string;
};

export type ApiReferralHubPayload = {
  user: {
    id: string;
    displayName: string;
    referralCode: string;
    referredBy: { id: string; displayName: string; referralCode: string | null } | null;
    referralQualifiedAt: string | null;
    wallet: { balanceCents: string; lockedCents: string } | null;
  };
  tier: {
    current: ApiSyndicateTier;
    next: ApiSyndicateTier | null;
    allTiers: ApiSyndicateTier[];
    qualifiedToNext: number;
  };
  stats: {
    totalReferrals: number;
    qualifiedCount: number;
    pendingCount: number;
    totalReferrerEarnedCents: string;
    bountyEarnedCents: string;
    commissionEarnedCents: string;
    milestoneEarnedCents: string;
    welcomeBonusEarnedCents: string;
    claimableMilestoneCents: string;
  };
  perks: {
    welcomeBonusCents: string;
    depositMatchBps: string;
    depositMatchCapCents: string;
    minQualifyingDepositCents: string;
  };
  milestones: ApiReferralMilestone[];
  referrals: ApiReferralFriend[];
  rewards: ApiReferralReward[];
  leaderboard: ApiReferralLeaderboardEntry[];
};
