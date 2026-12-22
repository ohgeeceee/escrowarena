"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { playSfx } from "@/lib/arena/audio";
import { emitFx, FX_COLORS } from "@/lib/arena/fx";
import type { ArenaGameType, ArenaPhase, ArenaRoundResult, ArenaSide } from "@/lib/arena/types";
import {
  evaluateGameRound,
  formatMoveLabel,
  getGameDef,
  getMoveOption,
  MYSTERY_BOX_IDS,
  parseMysteryBoxes,
} from "@/lib/games";
import type { Move } from "@/types/domain";
import { LockIcon, ShieldCheckIcon } from "./icons";

export type PartyDuelStageProps = {
  gameType: ArenaGameType;
  localSide: ArenaSide;
  localLocked: boolean;
  opponentLocked: boolean;
  localMove: string | null;
  roundResult: ArenaRoundResult | null;
  phase: ArenaPhase;
  disabled?: boolean;
  spectator?: boolean;
  lockNotice?: string | null;
  onLock: (move: string) => void;
  onRevealComplete?: () => void;
};

const TONE_RING: Record<string, string> = {
  emerald: "border-emerald-400/40 bg-emerald-500/[0.09] hover:border-emerald-300/75 hover:bg-emerald-500/[0.16] text-emerald-100",
  amber: "border-amber-400/40 bg-amber-400/[0.09] hover:border-amber-300/75 hover:bg-amber-400/[0.16] text-amber-100",
  rose: "border-rose-400/40 bg-rose-500/[0.09] hover:border-rose-300/75 hover:bg-rose-500/[0.16] text-rose-100",
  sky: "border-sky-400/40 bg-sky-500/[0.09] hover:border-sky-300/75 hover:bg-sky-500/[0.16] text-sky-100",
  violet: "border-violet-400/40 bg-violet-500/[0.09] hover:border-violet-300/75 hover:bg-violet-500/[0.16] text-violet-100",
  zinc: "border-white/15 bg-white/[0.04] hover:border-white/35 hover:bg-white/[0.09] text-zinc-100",
};

const WIRE_BG: Record<string, string> = {
  WIRE_RED: "from-rose-500 to-rose-700 border-rose-300/60",
  WIRE_BLUE: "from-sky-400 to-blue-600 border-sky-300/60",
  WIRE_GREEN: "from-emerald-400 to-emerald-600 border-emerald-300/60",
  WIRE_YELLOW: "from-amber-300 to-amber-500 border-amber-200/60",
};

export default function PartyDuelStage({
  gameType,
  localSide,
  localLocked,
  opponentLocked,
  localMove,
  roundResult,
  disabled = false,
  spectator = false,
  lockNotice,
  onLock,
  onRevealComplete,
}: PartyDuelStageProps) {
  const def = getGameDef(gameType);
  const [revealStep, setRevealStep] = useState<"idle" | "suspense" | "shown">("idle");
  const onCompleteRef = useRef(onRevealComplete);
  onCompleteRef.current = onRevealComplete;

  const resultKey = roundResult
    ? `${roundResult.roundNumber}:${roundResult.hostMove ?? "-"}:${roundResult.opponentMove ?? "-"}:${roundResult.roundOutcome ?? "-"}:${roundResult.winner}`
    : null;

  useEffect(() => {
    if (!resultKey || !roundResult) {
      setRevealStep("idle");
      return;
    }

    setRevealStep("suspense");
    playSfx("clash");

    const t1 = window.setTimeout(() => {
      setRevealStep("shown");
      const localWon = !spectator && roundResult.winnerSide === localSide;
      const localLost =
        !spectator && roundResult.winnerSide !== null && roundResult.winnerSide !== localSide;

      if (localWon) {
        playSfx("victory");
        emitFx(
          { type: "ring", x: 50, y: 48, color: FX_COLORS.emeraldBright, maxRadius: 210, duration: 0.75, lineWidth: 2.2 },
          { type: "burst", x: 50, y: 48, count: 24, colors: [FX_COLORS.emeraldBright, FX_COLORS.amberBright], shape: "spark" },
        );
      } else if (localLost) {
        playSfx("defeat");
        emitFx({ type: "ring", x: 50, y: 48, color: FX_COLORS.crimson, maxRadius: 180, duration: 0.65, lineWidth: 2 });
      } else {
        playSfx("clash");
        emitFx({ type: "ring", x: 50, y: 48, color: FX_COLORS.amberBright, maxRadius: 160, duration: 0.6, lineWidth: 1.8 });
      }
    }, 450);

    const t2 = window.setTimeout(() => {
      onCompleteRef.current?.();
    }, 2250);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [resultKey, roundResult, localSide, spectator]);

  const roleHint =
    def.hostRoleLabel && def.opponentRoleLabel && !spectator
      ? localSide === "host"
        ? `Your role: ${def.hostRoleLabel}`
        : `Your role: ${def.opponentRoleLabel}`
      : null;

  const evalInfo =
    roundResult && roundResult.hostMove && roundResult.opponentMove
      ? evaluateGameRound({
          gameType,
          hostMove: roundResult.hostMove as Move,
          opponentMove: roundResult.opponentMove as Move,
          roundOutcome: roundResult.roundOutcome ?? roundResult.coin ?? null,
        })
      : null;

  const canPick = !disabled && !spectator && !localLocked && !roundResult;

  // Grid columns tuned cleanly for 2, 3, 4, 5, or 6 options
  const gridCols =
    def.moves.length === 2
      ? "grid-cols-2 max-w-md"
      : def.moves.length === 3
        ? "grid-cols-3 max-w-xl"
        : def.moves.length === 4
          ? "grid-cols-2 sm:grid-cols-4 max-w-2xl"
          : def.moves.length === 5
            ? "grid-cols-2 sm:grid-cols-5 max-w-3xl"
            : "grid-cols-3 sm:grid-cols-6 max-w-2xl";

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-between px-3 py-4 sm:px-6 sm:py-5">
      {/* Top rule + lock status bar */}
      <div className="flex w-full max-w-3xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300">
            <span>{def.emoji}</span>
            {def.shortName}
          </span>
          {roleHint ? (
            <span className="rounded-lg border border-amber-400/35 bg-amber-400/10 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-amber-200">
              {roleHint}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em]">
          <span
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 ${
              localLocked
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                : "border-white/10 bg-black/30 text-zinc-500"
            }`}
          >
            <LockIcon className="h-3 w-3" />
            {localLocked ? "You sealed" : "Your pick"}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 ${
              opponentLocked
                ? "border-amber-400/40 bg-amber-400/15 text-amber-200"
                : "border-white/10 bg-black/30 text-zinc-500"
            }`}
          >
            <LockIcon className="h-3 w-3" />
            {opponentLocked ? "Opp sealed" : "Opp thinking"}
          </span>
        </div>
      </div>

      {/* Main center stage */}
      <div className="my-auto flex w-full flex-col items-center justify-center py-2">
        <AnimatePresence mode="wait">
          {roundResult ? (
            <motion.div
              key={`showdown-${resultKey}`}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.25 }}
              className="flex w-full max-w-2xl flex-col items-center gap-4 text-center"
            >
              {revealStep === "suspense" ? (
                <div className="relative flex flex-col items-center gap-3 py-8">
                  <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-amber-400/40 bg-amber-400/10 shadow-[0_0_40px_-8px_rgba(245,158,11,0.55)]">
                    <span className="rps-windup text-4xl">{def.emoji}</span>
                  </div>
                  <p className="font-display text-xl font-bold uppercase tracking-[0.16em] text-amber-200">
                    Revealing moves…
                  </p>
                </div>
              ) : (
                <>
                  {/* Outcome banner */}
                  <div
                    className={`rounded-2xl border px-4 py-2 ${
                      roundResult.winner === "draw" || roundResult.winner === "void"
                        ? "border-amber-400/40 bg-amber-400/10 text-amber-200"
                        : roundResult.winnerSide === localSide && !spectator
                          ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                          : "border-rose-400/45 bg-rose-500/15 text-rose-200"
                    }`}
                  >
                    <p className="font-display text-base font-bold sm:text-lg">
                      {evalInfo?.summary ??
                        (roundResult.reason === "NO_COMMIT" || roundResult.reason === "NO_REVEAL"
                          ? "Round settled by timeout forfeit"
                          : "Round resolved")}
                    </p>
                  </div>

                  {/* Game-specific visual board on reveal */}
                  {gameType === "MYSTERY_BOX" && roundResult.roundOutcome ? (
                    <div className="grid w-full max-w-xl grid-cols-4 gap-2.5">
                      {MYSTERY_BOX_IDS.map((boxId) => {
                        const boxes = parseMysteryBoxes(roundResult.roundOutcome);
                        const prize = boxes[boxId] ?? 0;
                        const isHost = roundResult.hostMove === boxId;
                        const isOpp = roundResult.opponentMove === boxId;
                        return (
                          <div
                            key={boxId}
                            className={`rounded-2xl border px-2 py-3 text-center transition ${
                              isHost || isOpp
                                ? "border-amber-400/60 bg-amber-400/15 shadow-[0_0_24px_-10px_rgba(245,158,11,0.7)]"
                                : "border-white/10 bg-black/35 opacity-75"
                            }`}
                          >
                            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-400">
                              {boxId.replace("_", " ")}
                            </p>
                            <p className="mono-tabular mt-1 font-display text-2xl font-bold text-emerald-300">
                              ${prize}
                            </p>
                            <div className="mt-1.5 flex flex-wrap justify-center gap-1">
                              {isHost ? (
                                <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
                                  HOST
                                </span>
                              ) : null}
                              {isOpp ? (
                                <span className="rounded bg-amber-400/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                                  OPP
                                </span>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : gameType === "SHELL_GAME" && roundResult.roundOutcome ? (
                    <div className="grid w-full max-w-lg grid-cols-3 gap-3">
                      {(["CUP_1", "CUP_2", "CUP_3"] as const).map((cup) => {
                        const hasBall = roundResult.roundOutcome === cup;
                        const isHost = roundResult.hostMove === cup;
                        const isOpp = roundResult.opponentMove === cup;
                        return (
                          <div
                            key={cup}
                            className={`rounded-2xl border px-3 py-4 text-center ${
                              hasBall
                                ? "border-amber-400/70 bg-amber-400/15 shadow-[0_0_26px_-8px_rgba(245,158,11,0.85)]"
                                : "border-white/10 bg-black/35 opacity-75"
                            }`}
                          >
                            <p className="text-3xl">{hasBall ? "🟡" : "💨"}</p>
                            <p className="mt-1 font-mono text-[11px] font-semibold text-zinc-200">
                              {formatMoveLabel(gameType, cup)}
                            </p>
                            <div className="mt-1.5 flex justify-center gap-1">
                              {isHost ? (
                                <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
                                  HOST
                                </span>
                              ) : null}
                              {isOpp ? (
                                <span className="rounded bg-sky-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-sky-200">
                                  OPP
                                </span>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : gameType === "BOMB_WIRE" && roundResult.roundOutcome ? (
                    <div className="grid w-full max-w-xl grid-cols-4 gap-2.5">
                      {(["WIRE_RED", "WIRE_BLUE", "WIRE_GREEN", "WIRE_YELLOW"] as const).map((wire) => {
                        const isBomb = roundResult.roundOutcome === wire;
                        const isHost = roundResult.hostMove === wire;
                        const isOpp = roundResult.opponentMove === wire;
                        return (
                          <div
                            key={wire}
                            className={`rounded-2xl border px-2 py-3 text-center ${
                              isBomb
                                ? "border-rose-500/70 bg-rose-500/20 shadow-[0_0_26px_-8px_rgba(244,63,94,0.8)]"
                                : "border-emerald-400/25 bg-black/35"
                            }`}
                          >
                            <p className="text-2xl">{isBomb ? "💥" : "✂️"}</p>
                            <p className="mt-1 font-mono text-[10px] font-semibold uppercase text-zinc-200">
                              {wire.replace("WIRE_", "")}
                            </p>
                            <p className="font-mono text-[9px] text-zinc-400">{isBomb ? "LIVE BOMB" : "SAFE"}</p>
                            <div className="mt-1 flex justify-center gap-1">
                              {isHost ? (
                                <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
                                  HOST
                                </span>
                              ) : null}
                              {isOpp ? (
                                <span className="rounded bg-amber-400/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                                  OPP
                                </span>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    /* Side-by-side clash cards (RPSLS, MORRA, GOLIATH, MIND_READ, BULLSEYE) */
                    <div className="flex w-full max-w-xl items-center justify-center gap-3 sm:gap-5">
                      {(
                        [
                          { side: "host" as const, label: "HOST", move: roundResult.hostMove },
                          { side: "opponent" as const, label: "OPPONENT", move: roundResult.opponentMove },
                        ] as const
                      ).map((entry, idx) => {
                        const opt = getMoveOption(gameType, entry.move);
                        const won = roundResult.winnerSide === entry.side;
                        return (
                          <div key={entry.side} className="contents">
                            {idx === 1 ? (
                              <div className="flex flex-col items-center">
                                {gameType === "BULLSEYE" && roundResult.roundOutcome ? (
                                  <div className="rounded-2xl border border-amber-400/50 bg-amber-400/15 px-3.5 py-2 text-center">
                                    <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-amber-300">
                                      Target
                                    </p>
                                    <p className="mono-tabular font-display text-3xl font-bold text-amber-100">
                                      {roundResult.roundOutcome}
                                    </p>
                                  </div>
                                ) : (
                                  <span className="font-display text-xl font-black italic text-zinc-600">VS</span>
                                )}
                              </div>
                            ) : null}
                            <div
                              className={`flex-1 rounded-2xl border px-4 py-4 text-center ${
                                won
                                  ? "border-emerald-400/60 bg-emerald-500/15 shadow-[0_0_28px_-10px_rgba(16,185,129,0.75)]"
                                  : "border-white/10 bg-black/35"
                              }`}
                            >
                              <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                                {entry.label}
                                {entry.side === "host" && def.hostRoleLabel ? ` · ${def.hostRoleLabel}` : ""}
                                {entry.side === "opponent" && def.opponentRoleLabel ? ` · ${def.opponentRoleLabel}` : ""}
                              </p>
                              <p className="mt-2 text-4xl">{opt?.emoji ?? "—"}</p>
                              <p className="mt-1.5 font-display text-base font-bold text-white">
                                {opt?.label ?? "No move"}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </motion.div>
          ) : (
            <motion.div
              key={`picker-${gameType}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="flex w-full flex-col items-center gap-4 text-center"
            >
              <div>
                <h3 className="font-display text-xl font-bold text-white sm:text-2xl">{def.name}</h3>
                <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-zinc-400 sm:text-sm">
                  {def.rulesSummary}
                </p>
              </div>

              <div className={`grid w-full gap-2.5 [perspective:900px] ${gridCols}`}>
                {def.moves.map((option, idx) => {
                  const selected = localMove === option.id;
                  const toneClass = TONE_RING[option.tone ?? "zinc"];
                  const isWire = gameType === "BOMB_WIRE";
                  return (
                    <motion.button
                      key={option.id}
                      type="button"
                      disabled={!canPick}
                      style={{ transformStyle: "preserve-3d" }}
                      whileHover={canPick ? { y: -5, rotateX: 4, scale: 1.02 } : undefined}
                      whileTap={canPick ? { scale: 0.96, y: 0 } : undefined}
                      onPointerEnter={() => {
                        if (canPick) playSfx("hover");
                      }}
                      onClick={() => {
                        if (!canPick) return;
                        playSfx("click");
                        onLock(option.id);
                      }}
                      className={`group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border px-3 py-3.5 text-center shadow-[0_14px_32px_-18px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 disabled:cursor-not-allowed ${
                        selected
                          ? "border-emerald-300/80 bg-emerald-500/20 text-white shadow-[0_0_28px_-10px_rgba(16,185,129,0.85)]"
                          : canPick
                            ? toneClass
                            : "border-white/[0.07] bg-black/25 text-zinc-500 opacity-55"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/45 to-transparent opacity-40 transition-opacity group-hover:opacity-100"
                      />
                      <span className="mono-tabular absolute left-2.5 top-2 font-mono text-[9px] font-semibold text-zinc-500">
                        0{idx + 1}
                      </span>
                      {isWire ? (
                        <span
                          className={`mb-2 h-2.5 w-full rounded-full border bg-gradient-to-r ${
                            WIRE_BG[option.id] ?? "from-zinc-400 to-zinc-600"
                          }`}
                        />
                      ) : null}
                      <span className="text-2xl sm:text-3xl">{option.emoji}</span>
                      <span className="mt-1.5 font-display text-sm font-bold leading-tight">
                        {option.label}
                      </span>
                      {option.sublabel ? (
                        <span className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.1em] opacity-70">
                          {option.sublabel}
                        </span>
                      ) : null}
                      {selected ? (
                        <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-400/20 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-emerald-200">
                          <ShieldCheckIcon className="h-3 w-3" />
                          Sealed
                        </span>
                      ) : null}
                    </motion.button>
                  );
                })}
              </div>

              {lockNotice ? (
                <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-1.5 font-mono text-[11px] text-amber-200">
                  {lockNotice}
                </p>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Footer note */}
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
        Commit–reveal sealed · {def.usesSeedOutcome ? "SHA-256 provably fair outcome" : "100% pure player skill & psychology"}
      </p>
    </div>
  );
}
