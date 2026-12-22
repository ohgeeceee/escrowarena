/**
 * Domain string unions. These mirror the Prisma enums one-for-one so the
 * service layer does not depend on generated code just to name a value.
 */

export type GameType =
  | "RPS"
  | "COINFLIP"
  | "RPSLS"
  | "MORRA"
  | "GOLIATH"
  | "MIND_READ"
  | "BULLSEYE"
  | "SHELL_GAME"
  | "BOMB_WIRE"
  | "MYSTERY_BOX";
export type MatchFormat = "BO1" | "BO3";

export type TableState =
  | "OPEN"
  | "MATCHED"
  | "IN_PROGRESS"
  | "SETTLING"
  | "COMPLETED"
  | "CANCELLED"
  | "EXPIRED";

export type EscrowState = "HELD" | "RELEASED" | "REFUNDED" | "FORFEITED";

export type RoundState = "AWAITING_MOVES" | "REVEALED" | "TIMED_OUT" | "VOID";

export type Move =
  | "ROCK"
  | "PAPER"
  | "SCISSORS"
  | "HEADS"
  | "TAILS"
  | "LIZARD"
  | "SPOCK"
  | "NUM_1"
  | "NUM_2"
  | "NUM_3"
  | "NUM_4"
  | "NUM_5"
  | "NUM_6"
  | "LEFT"
  | "RIGHT"
  | "CUP_1"
  | "CUP_2"
  | "CUP_3"
  | "WIRE_RED"
  | "WIRE_BLUE"
  | "WIRE_GREEN"
  | "WIRE_YELLOW"
  | "BOX_A"
  | "BOX_B"
  | "BOX_C"
  | "BOX_D";

/**
 * Chart of accounts.
 * USER_AVAILABLE = spendable wallet balance.
 * USER_LOCKED    = funds held in escrow for a table; Wallet.lockedCents mirrors it.
 * PLATFORM_*     = house accounts, no wallet row.
 */
export type Account =
  | "USER_AVAILABLE"
  | "USER_LOCKED"
  | "PLATFORM_RAKE"
  | "PLATFORM_TREASURY";

export type TxType =
  | "DEPOSIT"
  | "WITHDRAWAL"
  | "ESCROW_HOLD"
  | "REFUND"
  | "PAYOUT"
  | "RAKE"
  | "FORFEIT"
  | "ADJUSTMENT"
  | "REFERRAL_BONUS";

export type ReferralRewardKind =
  | "WELCOME_BONUS"
  | "DEPOSIT_MATCH"
  | "QUALIFICATION_BOUNTY"
  | "MATCH_COMMISSION"
  | "MILESTONE_BONUS";

export type UserRole = "USER" | "ADMIN";
export type PaymentRequestType = "DEPOSIT" | "WITHDRAWAL";
export type PaymentRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type KycStatus = "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";
export type KycDocumentType = "PASSPORT" | "DRIVERS_LICENSE" | "NATIONAL_ID";

export const GAME_TYPES: readonly GameType[] = [
  "RPS",
  "COINFLIP",
  "RPSLS",
  "MORRA",
  "GOLIATH",
  "MIND_READ",
  "BULLSEYE",
  "SHELL_GAME",
  "BOMB_WIRE",
  "MYSTERY_BOX",
];
export const MATCH_FORMATS: readonly MatchFormat[] = ["BO1", "BO3"];
export const MOVES: readonly Move[] = [
  "ROCK",
  "PAPER",
  "SCISSORS",
  "HEADS",
  "TAILS",
  "LIZARD",
  "SPOCK",
  "NUM_1",
  "NUM_2",
  "NUM_3",
  "NUM_4",
  "NUM_5",
  "NUM_6",
  "LEFT",
  "RIGHT",
  "CUP_1",
  "CUP_2",
  "CUP_3",
  "WIRE_RED",
  "WIRE_BLUE",
  "WIRE_GREEN",
  "WIRE_YELLOW",
  "BOX_A",
  "BOX_B",
  "BOX_C",
  "BOX_D",
];
