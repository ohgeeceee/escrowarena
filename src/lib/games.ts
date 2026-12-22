import type { GameType, Move } from "@/types/domain";

/**
 * Shared client + server game catalog and pure rule definitions.
 * Zero Node-only imports so both React stages and the server engine share the
 * exact same move lists, labels, rules, and outcome evaluation.
 */

export type GameMoveOption = {
  id: Move;
  label: string;
  shortLabel: string;
  emoji: string;
  sublabel?: string;
  tone?: "emerald" | "amber" | "rose" | "sky" | "violet" | "zinc";
};

export type GameDefinition = {
  id: GameType;
  name: string;
  shortName: string;
  emoji: string;
  tagline: string;
  rulesSummary: string;
  category: "Classic" | "Mind Game" | "Party Luck";
  usesSeedOutcome: boolean;
  fairnessFormula: string;
  fairnessDetails: string;
  actionNoun: string;
  hostRoleLabel?: string;
  opponentRoleLabel?: string;
  moves: readonly GameMoveOption[];
};

export const GAME_CATALOG: readonly GameDefinition[] = [
  {
    id: "RPS",
    name: "Rock · Paper · Scissors",
    shortName: "RPS",
    emoji: "✊",
    tagline: "Classic 3-way duel",
    rulesSummary: "Rock crushes Scissors, Scissors cuts Paper, Paper covers Rock. Ties replay.",
    category: "Classic",
    usesSeedOutcome: false,
    fairnessFormula: "rock > scissors > paper > rock",
    fairnessDetails: "Equal moves draw and replay without scoring. First to the target score takes the pot.",
    actionNoun: "weapon",
    moves: [
      { id: "ROCK", label: "Rock", shortLabel: "Rock", emoji: "🪨", tone: "zinc" },
      { id: "PAPER", label: "Paper", shortLabel: "Paper", emoji: "📄", tone: "sky" },
      { id: "SCISSORS", label: "Scissors", shortLabel: "Scissors", emoji: "✂️", tone: "rose" },
    ],
  },
  {
    id: "COINFLIP",
    name: "Coin Flip",
    shortName: "Coin Flip",
    emoji: "🪙",
    tagline: "Call the flip",
    rulesSummary: "Pick Heads or Tails. Opposite calls flip the provably fair coin; same call replays.",
    category: "Classic",
    usesSeedOutcome: true,
    fairnessFormula: "first byte sha256(server : hostSeed : oppSeed : round) % 2",
    fairnessDetails: "Even → HEADS, odd → TAILS. Calling the same side voids the round and replays.",
    actionNoun: "call",
    moves: [
      { id: "HEADS", label: "Heads", shortLabel: "Heads", emoji: "👑", tone: "amber" },
      { id: "TAILS", label: "Tails", shortLabel: "Tails", emoji: "🦅", tone: "zinc" },
    ],
  },
  {
    id: "RPSLS",
    name: "RPS · Lizard · Spock",
    shortName: "Lizard Spock",
    emoji: "🦎",
    tagline: "5-way party upgrade",
    rulesSummary: "Each pick beats two others and loses to two. Way fewer draws than classic RPS!",
    category: "Mind Game",
    usesSeedOutcome: false,
    fairnessFormula: "5-way directed duel graph (each beats 2)",
    fairnessDetails:
      "Scissors cuts Paper & Lizard; Paper covers Rock & disproves Spock; Rock crushes Scissors & Lizard; Lizard poisons Spock & eats Paper; Spock smashes Scissors & vaporizes Rock.",
    actionNoun: "sign",
    moves: [
      { id: "ROCK", label: "Rock", shortLabel: "Rock", emoji: "🪨", sublabel: "Beats Scissors, Lizard", tone: "zinc" },
      { id: "PAPER", label: "Paper", shortLabel: "Paper", emoji: "📄", sublabel: "Beats Rock, Spock", tone: "sky" },
      { id: "SCISSORS", label: "Scissors", shortLabel: "Scissors", emoji: "✂️", sublabel: "Beats Paper, Lizard", tone: "rose" },
      { id: "LIZARD", label: "Lizard", shortLabel: "Lizard", emoji: "🦎", sublabel: "Beats Spock, Paper", tone: "emerald" },
      { id: "SPOCK", label: "Spock", shortLabel: "Spock", emoji: "🖖", sublabel: "Beats Scissors, Rock", tone: "violet" },
    ],
  },
  {
    id: "MORRA",
    name: "Fingers (Odds & Evens)",
    shortName: "Odds & Evens",
    emoji: "✌️",
    tagline: "Host = Even · Opp = Odd",
    rulesSummary: "Both secretly throw 1–4 fingers. Add them together: Even sum wins for Host, Odd wins for Opponent!",
    category: "Mind Game",
    usesSeedOutcome: false,
    fairnessFormula: "(hostFingers + oppFingers) % 2",
    fairnessDetails:
      "Each player throws 1–4 fingers (2 even, 2 odd → exact 50/50 equilibrium). Even sum wins for Host, odd sum wins for Opponent. Zero draws!",
    actionNoun: "fingers",
    hostRoleLabel: "EVEN",
    opponentRoleLabel: "ODD",
    moves: [
      { id: "NUM_1", label: "1 Finger", shortLabel: "1", emoji: "☝️", sublabel: "Odd", tone: "amber" },
      { id: "NUM_2", label: "2 Fingers", shortLabel: "2", emoji: "✌️", sublabel: "Even", tone: "emerald" },
      { id: "NUM_3", label: "3 Fingers", shortLabel: "3", emoji: "🤟", sublabel: "Odd", tone: "amber" },
      { id: "NUM_4", label: "4 Fingers", shortLabel: "4", emoji: "🖐️", sublabel: "Even", tone: "emerald" },
    ],
  },
  {
    id: "GOLIATH",
    name: "David vs. Goliath",
    shortName: "Goliath",
    emoji: "⚔️",
    tagline: "High wins — except 1 slays 5!",
    rulesSummary: "Play a secret card 1–5. Higher card wins, EXCEPT tiny 1 (David) assassinates 5 (Goliath)!",
    category: "Mind Game",
    usesSeedOutcome: false,
    fairnessFormula: "higher card wins, except 1 beats 5",
    fairnessDetails:
      "Symmetric 5-card mind game: 5 beats 2–4, 4 beats 1–3, 3 beats 1–2, 2 beats 1, and 1 slays 5! Equal cards draw and replay.",
    actionNoun: "champion",
    moves: [
      { id: "NUM_1", label: "1 · David", shortLabel: "1 David", emoji: "🏹", sublabel: "Slays 5 only!", tone: "emerald" },
      { id: "NUM_2", label: "2 · Scout", shortLabel: "2 Scout", emoji: "🗡️", sublabel: "Beats 1", tone: "sky" },
      { id: "NUM_3", label: "3 · Knight", shortLabel: "3 Knight", emoji: "🛡️", sublabel: "Beats 1–2", tone: "zinc" },
      { id: "NUM_4", label: "4 · Titan", shortLabel: "4 Titan", emoji: "🪓", sublabel: "Beats 1–3", tone: "violet" },
      { id: "NUM_5", label: "5 · Goliath", shortLabel: "5 Goliath", emoji: "👑", sublabel: "Beats 2–4, loses to 1", tone: "amber" },
    ],
  },
  {
    id: "MIND_READ",
    name: "Mind Read (Match vs. Dodge)",
    shortName: "Mind Read",
    emoji: "🧠",
    tagline: "Host matches · Opp dodges",
    rulesSummary: "Pick Left or Right. Host wins if both pick the SAME side; Opponent wins if they pick OPPOSITE sides!",
    category: "Mind Game",
    usesSeedOutcome: false,
    fairnessFormula: "hostMove === oppMove ? HOST : OPPONENT",
    fairnessDetails:
      "Pure 2-way psychology (Matching Pennies / Look That Way). Exact 50/50 Nash equilibrium with zero draws.",
    actionNoun: "direction",
    hostRoleLabel: "MATCH",
    opponentRoleLabel: "DODGE",
    moves: [
      { id: "LEFT", label: "Left", shortLabel: "Left", emoji: "⬅️", sublabel: "Go left", tone: "sky" },
      { id: "RIGHT", label: "Right", shortLabel: "Right", emoji: "➡️", sublabel: "Go right", tone: "amber" },
    ],
  },
  {
    id: "BULLSEYE",
    name: "Bullseye (Closest to Target)",
    shortName: "Bullseye",
    emoji: "🎯",
    tagline: "Closest to secret 1–6 wins",
    rulesSummary: "Guess a number 1–6. A provably fair secret target is revealed — closest guess wins the round!",
    category: "Party Luck",
    usesSeedOutcome: true,
    fairnessFormula: "target = (first byte sha256(seeds:round) % 6) + 1",
    fairnessDetails:
      "Whoever has the smaller |guess − target| distance wins the round. Equal distance draws and replays.",
    actionNoun: "target",
    moves: [
      { id: "NUM_1", label: "1", shortLabel: "1", emoji: "1️⃣", tone: "zinc" },
      { id: "NUM_2", label: "2", shortLabel: "2", emoji: "2️⃣", tone: "zinc" },
      { id: "NUM_3", label: "3", shortLabel: "3", emoji: "3️⃣", tone: "emerald" },
      { id: "NUM_4", label: "4", shortLabel: "4", emoji: "4️⃣", tone: "emerald" },
      { id: "NUM_5", label: "5", shortLabel: "5", emoji: "5️⃣", tone: "zinc" },
      { id: "NUM_6", label: "6", shortLabel: "6", emoji: "6️⃣", tone: "zinc" },
    ],
  },
  {
    id: "SHELL_GAME",
    name: "Cup Shuffle",
    shortName: "Cup Shuffle",
    emoji: "🥤",
    tagline: "Find the golden ball",
    rulesSummary: "A golden ball hides under 1 of 3 cups. If only you spot it, you win! Both right or both wrong reshuffles.",
    category: "Party Luck",
    usesSeedOutcome: true,
    fairnessFormula: "ballCup = (first byte sha256(seeds:round) % 3) + 1",
    fairnessDetails:
      "If exactly one player picks the cup hiding the ball, they win. If both find it or both miss, the round voids and reshuffles.",
    actionNoun: "cup",
    moves: [
      { id: "CUP_1", label: "Cup 1", shortLabel: "Cup 1", emoji: "🥤", sublabel: "Left cup", tone: "amber" },
      { id: "CUP_2", label: "Cup 2", shortLabel: "Cup 2", emoji: "🥤", sublabel: "Center cup", tone: "emerald" },
      { id: "CUP_3", label: "Cup 3", shortLabel: "Cup 3", emoji: "🥤", sublabel: "Right cup", tone: "sky" },
    ],
  },
  {
    id: "BOMB_WIRE",
    name: "Bomb Defusal",
    shortName: "Bomb Wire",
    emoji: "💣",
    tagline: "Don't cut the live wire!",
    rulesSummary: "1 of 4 colored wires triggers the bomb. Cut a safe wire while your friend hits the detonator to win!",
    category: "Party Luck",
    usesSeedOutcome: true,
    fairnessFormula: "liveWire = [RED, BLUE, GREEN, YELLOW][first byte % 4]",
    fairnessDetails:
      "If exactly one player cuts the live bomb wire, the survivor wins! If both stay safe or both detonate, the round voids and replays.",
    actionNoun: "wire",
    moves: [
      { id: "WIRE_RED", label: "Red Wire", shortLabel: "Red", emoji: "🔴", sublabel: "Cut red", tone: "rose" },
      { id: "WIRE_BLUE", label: "Blue Wire", shortLabel: "Blue", emoji: "🔵", sublabel: "Cut blue", tone: "sky" },
      { id: "WIRE_GREEN", label: "Green Wire", shortLabel: "Green", emoji: "🟢", sublabel: "Cut green", tone: "emerald" },
      { id: "WIRE_YELLOW", label: "Yellow Wire", shortLabel: "Yellow", emoji: "🟡", sublabel: "Cut yellow", tone: "amber" },
    ],
  },
  {
    id: "MYSTERY_BOX",
    name: "Mystery Boxes",
    shortName: "Mystery Box",
    emoji: "📦",
    tagline: "Pick a vault · bigger prize wins",
    rulesSummary: "4 vaults hide shuffled prizes ($10, $25, $50, $100). Both pick a vault — bigger hidden prize wins!",
    category: "Party Luck",
    usesSeedOutcome: true,
    fairnessFormula: "deterministic Fisher-Yates shuffle of [$10, $25, $50, $100] from sha256(seeds:round)",
    fairnessDetails:
      "All 4 boxes open simultaneously. The player with the higher hidden prize wins the round; picking the same box draws and reshuffles.",
    actionNoun: "box",
    moves: [
      { id: "BOX_A", label: "Box A", shortLabel: "Box A", emoji: "📦", sublabel: "Vault A", tone: "emerald" },
      { id: "BOX_B", label: "Box B", shortLabel: "Box B", emoji: "📦", sublabel: "Vault B", tone: "amber" },
      { id: "BOX_C", label: "Box C", shortLabel: "Box C", emoji: "📦", sublabel: "Vault C", tone: "sky" },
      { id: "BOX_D", label: "Box D", shortLabel: "Box D", emoji: "📦", sublabel: "Vault D", tone: "violet" },
    ],
  },
] as const;

export const GAME_BY_ID: Record<GameType, GameDefinition> = Object.fromEntries(
  GAME_CATALOG.map((g) => [g.id, g]),
) as Record<GameType, GameDefinition>;

export function isGameType(value: string): value is GameType {
  return Object.prototype.hasOwnProperty.call(GAME_BY_ID, value);
}

export function getGameDef(gameType: GameType | string): GameDefinition {
  return GAME_BY_ID[gameType as GameType] ?? GAME_BY_ID.RPS;
}

export function allowedMovesForGame(gameType: GameType): readonly Move[] {
  return getGameDef(gameType).moves.map((m) => m.id);
}

export function getMoveOption(gameType: GameType | string, move: string | null | undefined): GameMoveOption | null {
  if (!move) return null;
  return getGameDef(gameType).moves.find((m) => m.id === move) ?? null;
}

export function formatMoveLabel(gameType: GameType | string, move: string | null | undefined): string {
  if (!move) return "—";
  return getMoveOption(gameType, move)?.label ?? move;
}

/* ── Pure deterministic outcome derivation from a 64-char hex SHA-256 digest ── */

export const MYSTERY_BOX_IDS = ["BOX_A", "BOX_B", "BOX_C", "BOX_D"] as const;
export const MYSTERY_BOX_PRIZES = [10, 25, 50, 100] as const;
const WIRE_IDS = ["WIRE_RED", "WIRE_BLUE", "WIRE_GREEN", "WIRE_YELLOW"] as const;
const CUP_IDS = ["CUP_1", "CUP_2", "CUP_3"] as const;

/**
 * Derives the canonical roundOutcome string from a SHA-256 hex digest.
 * Works identically on server (node:crypto) and browser (Web Crypto / demo).
 */
export function deriveRoundOutcomeFromDigest(gameType: GameType, digestHex: string): string | null {
  const byte0 = Number.parseInt(digestHex.slice(0, 2), 16);
  switch (gameType) {
    case "COINFLIP":
      return byte0 % 2 === 0 ? "HEADS" : "TAILS";
    case "BULLSEYE":
      return String((byte0 % 6) + 1);
    case "SHELL_GAME":
      return CUP_IDS[byte0 % 3];
    case "BOMB_WIRE":
      return WIRE_IDS[byte0 % 4];
    case "MYSTERY_BOX": {
      const prizes = [...MYSTERY_BOX_PRIZES];
      // Deterministic Fisher-Yates using consecutive digest bytes
      for (let i = prizes.length - 1; i > 0; i -= 1) {
        const b = Number.parseInt(digestHex.slice((prizes.length - 1 - i) * 2, (prizes.length - i) * 2), 16);
        const j = b % (i + 1);
        const tmp = prizes[i];
        prizes[i] = prizes[j];
        prizes[j] = tmp;
      }
      return MYSTERY_BOX_IDS.map((box, idx) => `${box}:${prizes[idx]}`).join(",");
    }
    default:
      return null;
  }
}

export function parseMysteryBoxes(outcome: string | null | undefined): Record<string, number> {
  const result: Record<string, number> = {};
  if (!outcome) return result;
  for (const part of outcome.split(",")) {
    const [box, val] = part.split(":");
    if (box && val) result[box] = Number(val);
  }
  return result;
}

/* ── Pure round resolution (shared by server fairness + client demo) ─────── */

const RPSLS_BEATS: Record<string, Record<string, string>> = {
  ROCK: { SCISSORS: "crushes", LIZARD: "crushes" },
  PAPER: { ROCK: "covers", SPOCK: "disproves" },
  SCISSORS: { PAPER: "cuts", LIZARD: "decapitates" },
  LIZARD: { SPOCK: "poisons", PAPER: "eats" },
  SPOCK: { SCISSORS: "smashes", ROCK: "vaporizes" },
};

function numValueOf(move: string): number {
  const match = /^NUM_(\d+)$/.exec(move);
  return match ? Number(match[1]) : 0;
}

export type ResolvedOutcome = {
  winner: "HOST" | "OPPONENT" | null;
  /** True when the round produced no contest (void & replay without scoring). */
  void: boolean;
  /** Human-readable clash callout for the UI, e.g. "David slays Goliath!" */
  summary: string;
};

export function evaluateGameRound(input: {
  gameType: GameType;
  hostMove: Move;
  opponentMove: Move;
  roundOutcome?: string | null;
}): ResolvedOutcome {
  const { gameType, hostMove, opponentMove, roundOutcome } = input;

  switch (gameType) {
    case "RPS":
    case "RPSLS": {
      if (hostMove === opponentMove) {
        return { winner: null, void: false, summary: "Same pick — draw!" };
      }
      const hostVerb = RPSLS_BEATS[hostMove]?.[opponentMove];
      if (hostVerb) {
        return {
          winner: "HOST",
          void: false,
          summary: `${formatMoveLabel(gameType, hostMove)} ${hostVerb} ${formatMoveLabel(gameType, opponentMove)}!`,
        };
      }
      const oppVerb = RPSLS_BEATS[opponentMove]?.[hostMove] ?? "beats";
      return {
        winner: "OPPONENT",
        void: false,
        summary: `${formatMoveLabel(gameType, opponentMove)} ${oppVerb} ${formatMoveLabel(gameType, hostMove)}!`,
      };
    }

    case "COINFLIP": {
      if (hostMove === opponentMove) {
        return { winner: null, void: true, summary: "Both called the same side — replay!" };
      }
      if (!roundOutcome) throw new Error("COINFLIP rounds require a coin result");
      const hostWins = hostMove === roundOutcome;
      return {
        winner: hostWins ? "HOST" : "OPPONENT",
        void: false,
        summary: `Coin landed ${roundOutcome}!`,
      };
    }

    case "MORRA": {
      const h = numValueOf(hostMove);
      const o = numValueOf(opponentMove);
      const total = h + o;
      const isEven = total % 2 === 0;
      return {
        winner: isEven ? "HOST" : "OPPONENT",
        void: false,
        summary: `${h} + ${o} = ${total} (${isEven ? "EVEN — Host" : "ODD — Opponent"})!`,
      };
    }

    case "GOLIATH": {
      const h = numValueOf(hostMove);
      const o = numValueOf(opponentMove);
      if (h === o) return { winner: null, void: false, summary: `Both played ${h} — clash draw!` };
      if (h === 1 && o === 5) return { winner: "HOST", void: false, summary: "GIANT SLAYER! David (1) slays Goliath (5)!" };
      if (o === 1 && h === 5) return { winner: "OPPONENT", void: false, summary: "GIANT SLAYER! David (1) slays Goliath (5)!" };
      return {
        winner: h > o ? "HOST" : "OPPONENT",
        void: false,
        summary: `${Math.max(h, o)} overpowers ${Math.min(h, o)}!`,
      };
    }

    case "MIND_READ": {
      const matched = hostMove === opponentMove;
      return {
        winner: matched ? "HOST" : "OPPONENT",
        void: false,
        summary: matched
          ? `MIND READ! Both picked ${formatMoveLabel(gameType, hostMove)}!`
          : `DODGED! ${formatMoveLabel(gameType, hostMove)} vs ${formatMoveLabel(gameType, opponentMove)}!`,
      };
    }

    case "BULLSEYE": {
      if (!roundOutcome) throw new Error("BULLSEYE rounds require a target number");
      const target = Number(roundOutcome);
      const h = numValueOf(hostMove);
      const o = numValueOf(opponentMove);
      const dh = Math.abs(h - target);
      const do_ = Math.abs(o - target);
      if (dh === do_) {
        return {
          winner: null,
          void: false,
          summary: `Target was ${target} — equal distance (±${dh}), draw!`,
        };
      }
      const hostWins = dh < do_;
      const winDist = Math.min(dh, do_);
      return {
        winner: hostWins ? "HOST" : "OPPONENT",
        void: false,
        summary:
          winDist === 0
            ? `BULLSEYE! Direct hit on ${target}!`
            : `Target was ${target} — winner off by just ${winDist}!`,
      };
    }

    case "SHELL_GAME": {
      if (!roundOutcome) throw new Error("SHELL_GAME rounds require a ball cup");
      const hostFound = hostMove === roundOutcome;
      const oppFound = opponentMove === roundOutcome;
      const cupName = formatMoveLabel(gameType, roundOutcome);
      if (hostFound && !oppFound) {
        return { winner: "HOST", void: false, summary: `Golden ball was under ${cupName}!` };
      }
      if (oppFound && !hostFound) {
        return { winner: "OPPONENT", void: false, summary: `Golden ball was under ${cupName}!` };
      }
      return {
        winner: null,
        void: true,
        summary: hostFound
          ? `Both found ${cupName} — reshuffle!`
          : `Ball was under ${cupName} — both missed, reshuffle!`,
      };
    }

    case "BOMB_WIRE": {
      if (!roundOutcome) throw new Error("BOMB_WIRE rounds require a live wire");
      const hostBoom = hostMove === roundOutcome;
      const oppBoom = opponentMove === roundOutcome;
      const wireName = formatMoveLabel(gameType, roundOutcome);
      if (hostBoom && !oppBoom) {
        return { winner: "OPPONENT", void: false, summary: `BOOM! ${wireName} was live!` };
      }
      if (oppBoom && !hostBoom) {
        return { winner: "HOST", void: false, summary: `BOOM! ${wireName} was live!` };
      }
      return {
        winner: null,
        void: true,
        summary: hostBoom
          ? `Double detonation on ${wireName} — replay!`
          : `Close call! ${wireName} was the bomb — both survived, replay!`,
      };
    }

    case "MYSTERY_BOX": {
      if (!roundOutcome) throw new Error("MYSTERY_BOX rounds require shuffled box values");
      const boxes = parseMysteryBoxes(roundOutcome);
      if (hostMove === opponentMove) {
        return {
          winner: null,
          void: true,
          summary: `Both picked ${formatMoveLabel(gameType, hostMove)} ($${boxes[hostMove] ?? 0}) — reshuffle!`,
        };
      }
      const hv = boxes[hostMove] ?? 0;
      const ov = boxes[opponentMove] ?? 0;
      return {
        winner: hv > ov ? "HOST" : "OPPONENT",
        void: false,
        summary: `$${Math.max(hv, ov)} vault beats $${Math.min(hv, ov)}!`,
      };
    }
  }
}

export function formatOutcomeBadge(gameType: GameType | string, outcome: string | null | undefined): string | null {
  if (!outcome) return null;
  switch (gameType) {
    case "COINFLIP":
      return outcome;
    case "BULLSEYE":
      return `Target #${outcome}`;
    case "SHELL_GAME":
      return `Ball: ${formatMoveLabel(gameType, outcome)}`;
    case "BOMB_WIRE":
      return `Bomb: ${formatMoveLabel(gameType, outcome)}`;
    case "MYSTERY_BOX": {
      const boxes = parseMysteryBoxes(outcome);
      return MYSTERY_BOX_IDS.map((b) => `${b.slice(-1)}=$${boxes[b] ?? 0}`).join(" · ");
    }
    default:
      return outcome;
  }
}
