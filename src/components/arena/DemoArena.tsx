"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import ArenaContainer from "@/components/arena/ArenaContainer";
import ArenaDebugPanel, { type DebugTrigger } from "@/components/arena/ArenaDebugPanel";
import { GameGlyph, RefreshIcon } from "@/components/arena/icons";
import { playSfx } from "@/lib/arena/audio";
import { emitFx, FX_COLORS } from "@/lib/arena/fx";
import {
  maxRoundsFor,
  roundsToWin,
  type ArenaFormat,
  type ArenaGameType,
  type ArenaMatchState,
  type ArenaPhase,
  type ArenaRoundResult,
  type ArenaSide,
} from "@/lib/arena/types";
import {
  GAME_CATALOG,
  allowedMovesForGame,
  deriveRoundOutcomeFromDigest,
  evaluateGameRound,
  getGameDef,
} from "@/lib/games";
import type { Move } from "@/types/domain";
import { formatUsd } from "@/lib/money";

/**
 * Local "Play vs. Bot" demo.
 *
 * This module is the demo *server*: it owns the round clock, the bot's sealed
 * reply, a 5% demo rake and the Bo1/Bo3 state machine. Everything it renders
 * goes through the same `ArenaContainer` the live Socket.IO table uses, so the
 * prop contract (`onCommitMove`, `roundResult`, `matchState`, `potAmount`,
 * `timeRemaining`) is exercised end to end before the real backend is wired in.
 */

const COMMIT_WINDOW_MS = 30_000;
const RAKE_BPS = 500n; // 5% — mirrors PLATFORM_RAKE_BPS in .env
const DEMO_WAGERS = [100n, 500n, 2500n, 10000n] as const;
const INITIAL_HASH = "d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809";

type DemoMatch = {
  id: number;
  gameType: ArenaGameType;
  format: ArenaFormat;
  wagerCents: bigint;
  phase: ArenaPhase;
  roundNumber: number;
  hostScore: number;
  opponentScore: number;
  localLocked: boolean;
  opponentLocked: boolean;
  localMove: string | null;
  botMove: string | null;
  roundResult: ArenaRoundResult | null;
  matchWinner: ArenaSide | null;
  endReason: string | null;
  payoutCents: bigint | null;
  rakeCents: bigint | null;
  deadlineAt: number | null;
  windowMs: number;
  serverSeedHash: string;
  serverSeed: string | null;
  clientSeedHost: string;
  clientSeedOpponent: string;
};

function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(buffer);
  } else {
    for (let i = 0; i < bytes; i += 1) buffer[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(buffer, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bestOfFor(format: ArenaFormat): number {
  return format === "BO3" ? 3 : 1;
}

function potFor(wagerCents: bigint): bigint {
  return wagerCents * 2n;
}

function rakeFor(wagerCents: bigint): bigint {
  return (potFor(wagerCents) * RAKE_BPS) / 10_000n;
}

/** Starter state is deterministic so server-rendered markup matches hydration. */
function starterMatch(gameType: ArenaGameType, format: ArenaFormat, wagerCents: bigint): DemoMatch {
  return {
    id: 0,
    gameType,
    format,
    wagerCents,
    phase: "committing",
    roundNumber: 1,
    hostScore: 0,
    opponentScore: 0,
    localLocked: false,
    opponentLocked: false,
    localMove: null,
    botMove: null,
    roundResult: null,
    matchWinner: null,
    endReason: null,
    payoutCents: null,
    rakeCents: null,
    deadlineAt: null,
    windowMs: COMMIT_WINDOW_MS,
    serverSeedHash: INITIAL_HASH,
    serverSeed: null,
    clientSeedHost: "demo-host-seed",
    clientSeedOpponent: "demo-bot-seed",
  };
}

/** Picks a fun bot reply for any of the 10 games. */
function chooseBotMove(gameType: ArenaGameType, localMove: string): string {
  const moves = allowedMovesForGame(gameType);
  if (gameType === "COINFLIP") {
    const opposite = localMove === "HEADS" ? "TAILS" : "HEADS";
    return Math.random() < 0.15 ? localMove : opposite;
  }
  if (gameType === "MYSTERY_BOX") {
    const others = moves.filter((m) => m !== localMove);
    return Math.random() < 0.12 ? localMove : others[Math.floor(Math.random() * others.length)];
  }
  return moves[Math.floor(Math.random() * moves.length)];
}

/* ────────────────────────────────────────────────────────────────────────── */

function DeckGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="hud-label hidden sm:inline">{label}</span>
      <div className="flex items-center gap-1 rounded-xl border border-white/[0.07] bg-black/30 p-0.5">{children}</div>
    </div>
  );
}

function DemoDeck({
  match,
  onRestart,
}: {
  match: DemoMatch;
  onRestart: (gameType: ArenaGameType, format: ArenaFormat, wagerCents: bigint) => void;
}) {
  return (
    <div className="glass-panel-soft mb-3 flex flex-col gap-2.5 rounded-2xl px-3 py-2.5 sm:px-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="hud-label mr-1 hidden sm:inline">Game</span>
        {GAME_CATALOG.map((g) => (
          <button
            key={g.id}
            type="button"
            className="demo-seg"
            data-active={match.gameType === g.id}
            onClick={() => {
              if (match.gameType === g.id) return;
              playSfx("click");
              onRestart(g.id, match.format, match.wagerCents);
            }}
          >
            <GameGlyph game={g.id} className="h-3.5 w-3.5" />
            {g.shortName}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/[0.06] pt-2">
        <DeckGroup label="Format">
          {(["BO1", "BO3"] as const).map((format) => (
            <button
              key={format}
              type="button"
              className="demo-seg"
              data-active={match.format === format}
              onClick={() => {
                if (match.format === format) return;
                playSfx("click");
                onRestart(match.gameType, format, match.wagerCents);
              }}
            >
              {format === "BO1" ? "Bo1" : "Bo3"}
            </button>
          ))}
        </DeckGroup>

        <DeckGroup label="Wager">
          {DEMO_WAGERS.map((cents) => (
            <button
              key={cents.toString()}
              type="button"
              className="demo-seg mono-tabular"
              data-tone="amber"
              data-active={match.wagerCents === cents}
              onClick={() => {
                if (match.wagerCents === cents) return;
                playSfx("click");
                onRestart(match.gameType, match.format, cents);
              }}
            >
              {formatUsd(cents)}
            </button>
          ))}
          <span className="mx-0.5 h-4 w-px bg-white/10" aria-hidden="true" />
          {[
            {
              label: "½",
              title: "Halve wager",
              next: () => (match.wagerCents / 2n < 100n ? 100n : match.wagerCents / 2n),
            },
            {
              label: "2×",
              title: "Double wager",
              next: () => (match.wagerCents * 2n > 50000n ? 50000n : match.wagerCents * 2n),
            },
            {
              label: "MAX",
              title: "Max demo wager ($500)",
              next: () => 50000n,
            },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              title={chip.title}
              className="demo-seg mono-tabular text-amber-200/80 hover:text-amber-100"
              data-active={false}
              onClick={() => {
                const next = chip.next();
                if (next === match.wagerCents) return;
                playSfx("click");
                onRestart(match.gameType, match.format, next);
              }}
            >
              {chip.label}
            </button>
          ))}
        </DeckGroup>

        <button
          type="button"
          onClick={() => {
            playSfx("click");
            onRestart(match.gameType, match.format, match.wagerCents);
          }}
          className="ml-auto inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[10px] border border-white/10 bg-white/[0.03] px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300 transition hover:border-white/25 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
          title="Restart the demo match with fresh simulated seeds"
        >
          <RefreshIcon className="h-3.5 w-3.5" />
          Restart
        </button>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */

export default function DemoArena({
  initialGame = "RPS",
  initialFormat = "BO1",
}: {
  initialGame?: ArenaGameType;
  initialFormat?: ArenaFormat;
}) {
  const router = useRouter();
  const [match, setMatch] = useState<DemoMatch>(() => starterMatch(initialGame, initialFormat, 500n));
  const [nowMs, setNowMs] = useState(0);

  const matchRef = useRef(match);
  matchRef.current = match;
  const matchIdRef = useRef(0);
  const timersRef = useRef<Set<number>>(new Set());

  const clearTimers = () => {
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current.clear();
  };
  const later = (fn: () => void, ms: number) => {
    const timer = window.setTimeout(() => {
      timersRef.current.delete(timer);
      fn();
    }, ms);
    timersRef.current.add(timer);
  };
  const commit = (next: DemoMatch) => {
    matchRef.current = next;
    setMatch(next);
  };

  /* ── match lifecycle ─────────────────────────────────────────────────── */

  const createMatch = (gameType: ArenaGameType, format: ArenaFormat, wagerCents: bigint): DemoMatch => {
    matchIdRef.current += 1;
    return {
      id: matchIdRef.current,
      gameType,
      format,
      wagerCents,
      phase: "committing",
      roundNumber: 1,
      hostScore: 0,
      opponentScore: 0,
      localLocked: false,
      opponentLocked: false,
      localMove: null,
      botMove: null,
      roundResult: null,
      matchWinner: null,
      endReason: null,
      payoutCents: null,
      rakeCents: null,
      deadlineAt: Date.now() + COMMIT_WINDOW_MS,
      windowMs: COMMIT_WINDOW_MS,
      serverSeedHash: randomHex(32),
      serverSeed: null,
      clientSeedHost: randomHex(8),
      clientSeedOpponent: randomHex(8),
    };
  };

  const restart = (gameType: ArenaGameType, format: ArenaFormat, wagerCents: bigint) => {
    clearTimers();
    commit(createMatch(gameType, format, wagerCents));
  };
  const restartRef = useRef(restart);
  restartRef.current = restart;

  // Mount: swap the deterministic SSR starter state for live seeds + a real clock.
  useEffect(() => {
    matchIdRef.current += 1;
    const starter = matchRef.current;
    commit({
      ...starter,
      id: matchIdRef.current,
      serverSeedHash: randomHex(32),
      clientSeedHost: randomHex(8),
      clientSeedOpponent: randomHex(8),
      deadlineAt: Date.now() + starter.windowMs,
    });
    setNowMs(Date.now());
    const interval = window.setInterval(() => setNowMs(Date.now()), 120);
    return () => {
      window.clearInterval(interval);
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── round resolution ────────────────────────────────────────────────── */

  const resolveRound = (matchId: number, localMove: string, botMove: string) => {
    const current = matchRef.current;
    if (current.id !== matchId || current.phase !== "committing") return;

    const def = getGameDef(current.gameType);
    const roundOutcome = def.usesSeedOutcome
      ? deriveRoundOutcomeFromDigest(current.gameType, randomHex(32))
      : null;
    const coin: "HEADS" | "TAILS" | null =
      current.gameType === "COINFLIP" ? (roundOutcome as "HEADS" | "TAILS") : null;

    const evaluated = evaluateGameRound({
      gameType: current.gameType,
      hostMove: localMove as Move,
      opponentMove: botMove as Move,
      roundOutcome,
    });

    const winner: ArenaRoundResult["winner"] =
      evaluated.winner === "HOST"
        ? "host"
        : evaluated.winner === "OPPONENT"
          ? "opponent"
          : evaluated.void
            ? "void"
            : "draw";
    const reason =
      winner === "void" ? "VOID" : winner === "draw" ? "DRAW" : "SCORE";

    const winnerSide: ArenaSide | null =
      winner === "host" || winner === "opponent" ? winner : null;
    const hostScore = current.hostScore + (winner === "host" ? 1 : 0);
    const opponentScore = current.opponentScore + (winner === "opponent" ? 1 : 0);
    const target = roundsToWin(bestOfFor(current.format));
    const targetReached = hostScore >= target || opponentScore >= target;
    const capReached = !targetReached && current.roundNumber >= maxRoundsFor(current.format);
    const matchOver = targetReached || capReached;

    commit({
      ...current,
      phase: "resolving",
      hostScore,
      opponentScore,
      roundResult: {
        roundNumber: current.roundNumber,
        hostMove: localMove,
        opponentMove: botMove,
        coin,
        roundOutcome,
        winner,
        winnerSide,
        reason,
        matchOver,
      },
      deadlineAt: null,
    });
  };

  /* ── player input ────────────────────────────────────────────────────── */

  const handleCommitMove = (move: string) => {
    const current = matchRef.current;
    if (current.phase !== "committing" || current.localLocked || current.id === 0) return;

    playSfx("lock");
    emitFx({
      type: "ring",
      x: 20,
      y: 42,
      color: FX_COLORS.emeraldBright,
      maxRadius: 96,
      duration: 0.55,
      lineWidth: 2.2,
    });

    const matchId = current.id;
    commit({ ...current, localLocked: true, localMove: move });

    // The bot "thinks" for a beat, then seals its own reply.
    later(() => {
      const now = matchRef.current;
      if (now.id !== matchId || now.phase !== "committing" || now.opponentLocked) return;
      const botMove = chooseBotMove(now.gameType, move);
      playSfx("lockBot");
      emitFx({
        type: "ring",
        x: 80,
        y: 42,
        color: FX_COLORS.amberBright,
        maxRadius: 96,
        duration: 0.55,
        lineWidth: 2.2,
      });
      commit({ ...now, opponentLocked: true, botMove });
      // Short beat so "both sealed" registers before the showdown begins.
      later(() => resolveRound(matchId, move, botMove), now.gameType === "RPS" ? 420 : 320);
    }, 450 + Math.random() * 650);
  };

  const handleTimeout = () => {
    const current = matchRef.current;
    if (current.phase !== "committing" || current.localLocked || current.id === 0) return;
    clearTimers();
    emitFx({
      type: "ring",
      x: 50,
      y: 46,
      color: FX_COLORS.amber,
      maxRadius: 200,
      duration: 0.8,
      lineWidth: 2.5,
      flatten: 0.6,
    });
    commit({
      ...current,
      phase: "resolving",
      deadlineAt: null,
      roundResult: {
        roundNumber: current.roundNumber,
        hostMove: null,
        opponentMove: null,
        coin: null,
        winner: "opponent",
        winnerSide: "opponent",
        reason: "NO_COMMIT",
        matchOver: true,
      },
    });
  };
  const handleTimeoutRef = useRef(handleTimeout);
  handleTimeoutRef.current = handleTimeout;

  // Client-side deadline sweep (the live app delegates this to the pg-boss worker).
  useEffect(() => {
    if (nowMs === 0) return;
    const current = matchRef.current;
    if (current.phase !== "committing" || current.localLocked || !current.deadlineAt) return;
    if (nowMs >= current.deadlineAt) handleTimeoutRef.current();
  }, [nowMs]);

  /* ── stage finished its reveal animation → advance the match ─────────── */

  const handleRevealComplete = () => {
    const current = matchRef.current;
    const result = current.roundResult;
    if (!result || current.phase !== "resolving") return;

    const target = roundsToWin(bestOfFor(current.format));
    const pot = potFor(current.wagerCents);
    const rake = rakeFor(current.wagerCents);

    if (result.matchOver) {
      const scored = current.hostScore >= target || current.opponentScore >= target;
      if (scored && result.winnerSide) {
        commit({
          ...current,
          phase: "match-complete",
          matchWinner: result.winnerSide,
          endReason: "SCORE",
          rakeCents: rake,
          payoutCents: pot - rake,
          serverSeed: randomHex(32),
        });
      } else if (result.reason === "NO_COMMIT" || result.reason === "FORFEIT") {
        commit({
          ...current,
          phase: "match-complete",
          matchWinner: result.winnerSide,
          endReason: "FORFEIT",
          rakeCents: rake,
          payoutCents: pot - rake,
          serverSeed: randomHex(32),
        });
      } else {
        commit({
          ...current,
          phase: "match-complete",
          matchWinner: null,
          endReason: "MAX_ROUNDS",
          rakeCents: 0n,
          payoutCents: 0n,
          serverSeed: randomHex(32),
        });
      }
      return;
    }

    // Draw / void / non-deciding round: deal the next round.
    commit({
      ...current,
      phase: "committing",
      roundNumber: current.roundNumber + 1,
      localLocked: false,
      opponentLocked: false,
      localMove: null,
      botMove: null,
      roundResult: null,
      deadlineAt: Date.now() + COMMIT_WINDOW_MS,
      windowMs: COMMIT_WINDOW_MS,
    });
  };

  /* ── view model ──────────────────────────────────────────────────────── */

  const bestOf = bestOfFor(match.format);
  const potCents = potFor(match.wagerCents);
  const activeTimer =
    match.phase === "committing" && match.deadlineAt !== null && nowMs > 0
      ? Math.max(0, match.deadlineAt - nowMs)
      : null;

  const arenaMatch: ArenaMatchState = {
    gameType: match.gameType,
    format: match.format,
    bestOf,
    roundNumber: match.roundNumber,
    hostScore: match.hostScore,
    opponentScore: match.opponentScore,
    phase: match.phase,
    winner: match.matchWinner,
    endReason: match.endReason,
    potCents: potCents.toString(),
    wagerCents: match.wagerCents.toString(),
    payoutCents: match.payoutCents !== null ? match.payoutCents.toString() : null,
    rakeCents: match.rakeCents !== null ? match.rakeCents.toString() : null,
    maxRounds: maxRoundsFor(match.format),
  };

  const fairnessStatus =
    match.phase === "match-complete"
      ? match.endReason === "VOID" || match.endReason === "MAX_ROUNDS" || match.matchWinner === null
        ? "Match void · stakes refunded (demo)"
        : `Settled · winner paid ${formatUsd(match.payoutCents ?? 0n)} (demo)`
      : match.phase === "resolving"
        ? `Round ${match.roundNumber} · resolving showdown`
        : match.opponentLocked
          ? `Round ${match.roundNumber} · both sealed`
          : match.localLocked
            ? `Round ${match.roundNumber} · your move sealed`
            : `Round ${match.roundNumber} · awaiting your move`;

  const fairnessTone =
    match.phase === "match-complete"
      ? match.matchWinner === null
        ? "amber"
        : "emerald"
      : match.localLocked || match.opponentLocked
        ? "amber"
        : "emerald";

  const handleDebugTrigger = (action: DebugTrigger) => {
    const current = matchRef.current;
    if (action === "reset") {
      restart(current.gameType, current.format, current.wagerCents);
      return;
    }

    clearTimers();
    const isCoin = current.gameType === "COINFLIP";
    const isRps = current.gameType === "RPS";
    const winMove = isCoin ? "HEADS" : isRps ? "ROCK" : getGameDef(current.gameType).moves[0]?.id ?? "ROCK";
    const loseMove = isCoin ? "TAILS" : isRps ? "SCISSORS" : getGameDef(current.gameType).moves[1]?.id ?? "PAPER";

    if (action === "big_win") {
      const pot = potFor(50000n);
      const rake = rakeFor(50000n);
      commit({
        ...current,
        wagerCents: 50000n,
        phase: "match-complete",
        hostScore: roundsToWin(bestOfFor(current.format)),
        matchWinner: "host",
        endReason: "SCORE",
        rakeCents: rake,
        payoutCents: pot - rake,
        roundResult: {
          roundNumber: current.roundNumber,
          hostMove: winMove,
          opponentMove: loseMove,
          coin: isCoin ? "HEADS" : null,
          winner: "host",
          winnerSide: "host",
          reason: "SCORE",
          matchOver: true,
        },
      });
      return;
    }

    const winner = action === "win" ? "host" : action === "loss" ? "opponent" : "draw";
    commit({
      ...current,
      phase: "resolving",
      localLocked: true,
      opponentLocked: true,
      localMove: winMove,
      botMove: action === "draw" ? winMove : loseMove,
      hostScore: action === "win" ? current.hostScore + 1 : current.hostScore,
      opponentScore: action === "loss" ? current.opponentScore + 1 : current.opponentScore,
      roundResult: {
        roundNumber: current.roundNumber,
        hostMove: winMove,
        opponentMove: action === "draw" ? winMove : loseMove,
        coin: isCoin ? (action === "win" ? "HEADS" : "TAILS") : null,
        winner,
        winnerSide: winner === "draw" ? null : winner,
        reason: winner === "draw" ? "SAME_CALL" : "SCORE",
        matchOver: false,
      },
    });
  };

  return (
    <ArenaContainer
      match={arenaMatch}
      host={{ id: "you", name: "You", tag: "HOST", isYou: true }}
      opponent={{ id: "bot", name: "Arena Bot", tag: "BOT", isBot: true }}
      localSide="host"
      localLocked={match.localLocked}
      opponentLocked={match.opponentLocked}
      localMove={match.localMove}
      roundResult={match.roundResult}
      timeRemaining={activeTimer}
      timeTotal={match.windowMs}
      timerLabel={match.localLocked ? "Awaiting opponent" : "Commit window"}
      onCommitMove={handleCommitMove}
      onRevealComplete={handleRevealComplete}
      demo
      onDemoChange={(next) => {
        if (!next) router.push("/");
      }}
      preArena={
        <>
          <DemoDeck match={match} onRestart={restart} />
          <ArenaDebugPanel onTrigger={handleDebugTrigger} />
        </>
      }
      title="Play vs. Bot — local demo"
      subtitle={`${getGameDef(match.gameType).name} · Bo${bestOf} · demo escrow`}
      fairness={{
        serverSeedHash: match.serverSeedHash,
        serverSeed: match.serverSeed,
        clientSeedHost: match.clientSeedHost,
        clientSeedOpponent: match.clientSeedOpponent,
        gameType: match.gameType,
        statusLabel: fairnessStatus,
        statusTone: fairnessTone,
        isDemo: true,
        verifyHref: null,
      }}
      rematchAction={{
        label: "Rematch",
        onClick: () => restart(match.gameType, match.format, match.wagerCents),
      }}
      exitAction={{ label: "Open live lobby", onClick: () => router.push("/") }}
    >
      {/* how the demo maps onto the real backend */}
      <section className="mt-4 grid gap-3 sm:grid-cols-3">
        {[
          {
            title: "Same stage, real backend",
            body: "This arena renders through the exact ArenaContainer used by /tables/[id]. In live play onCommitMove() posts a sha256(move:nonce:userId) hash; here the bot answers locally.",
            tag: "01 · contract",
          },
          {
            title: "Escrow → settlement",
            body: `Both stakes (${formatUsd(match.wagerCents)} each) form the ${formatUsd(potCents)} pot. A win pays the pot minus a 5% demo rake (${formatUsd(rakeFor(match.wagerCents))}); a void refunds both stakes.`,
            tag: "02 · money",
          },
          {
            title: "Provably fair by construction",
            body: getGameDef(match.gameType).fairnessDetails,
            tag: "03 · fairness",
          },
        ].map((item) => (
          <div key={item.tag} className="glass-panel-soft rounded-2xl px-4 py-3.5">
            <p className="hud-label text-emerald-300/80">{item.tag}</p>
            <h3 className="mt-1.5 font-display text-sm font-semibold text-zinc-100">{item.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{item.body}</p>
          </div>
        ))}
      </section>
    </ArenaContainer>
  );
}
