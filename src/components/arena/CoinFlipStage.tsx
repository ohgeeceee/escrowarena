"use client";

import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import styles from "./CoinFlipStage.module.css";
import CoinFace from "./CoinFace";
import { playSfx } from "@/lib/arena/audio";
import { emitFx, FX_COLORS } from "@/lib/arena/fx";
import {
  COIN_CALLS,
  type ArenaPhase,
  type ArenaRoundResult,
  type ArenaSide,
  type CoinCall,
} from "@/lib/arena/types";
import { ShieldLockIcon } from "./icons";

const COIN_R = 100;
const COIN_T = 18;
const SEGMENTS = 40;
const SEG_WIDTH = (2 * Math.PI * COIN_R) / SEGMENTS + 0.6;

const RIM_SEGMENTS = Array.from({ length: SEGMENTS }, (_, i) => {
  const theta = (i / SEGMENTS) * 360;
  const rad = (theta * Math.PI) / 180;
  const brightness = (0.74 + 0.26 * Math.abs(Math.cos(rad))).toFixed(3);
  return {
    key: i,
    style: {
      width: `${SEG_WIDTH}px`,
      height: `${COIN_T}px`,
      transform: `translate(-50%, -50%) rotateY(${theta}deg) translateZ(${COIN_R}px)`,
      filter: `brightness(${brightness})`,
    } as React.CSSProperties,
  };
});

export type CoinFlipStageProps = {
  localSide: ArenaSide;
  localLocked: boolean;
  opponentLocked: boolean;
  localMove: string | null;
  roundResult: ArenaRoundResult | null;
  phase: ArenaPhase;
  onLock: (move: CoinCall) => void;
  onRevealComplete?: () => void;
  disabled?: boolean;
};

function CallButton({
  call,
  disabled,
  onSelect,
}: {
  call: CoinCall;
  disabled?: boolean;
  onSelect: (call: CoinCall) => void;
}) {
  const heads = call === "HEADS";
  return (
    <motion.button
      type="button"
      disabled={disabled}
      onClick={() => {
        if (disabled) return;
        playSfx("lock");
        onSelect(call);
      }}
      onPointerEnter={() => {
        if (!disabled) playSfx("hover");
      }}
      whileHover={disabled ? undefined : { y: -3, scale: 1.018 }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      transition={{ type: "spring", stiffness: 430, damping: 26 }}
      className={`group relative flex h-[58px] items-center justify-center gap-2.5 overflow-hidden rounded-xl border px-3 font-display text-base font-bold tracking-[0.16em] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 disabled:cursor-not-allowed disabled:opacity-40 ${
        heads
          ? "border-amber-400/30 bg-amber-400/[0.07] text-amber-100 hover:border-amber-300/70 hover:bg-amber-400/[0.13]"
          : "border-white/15 bg-white/[0.04] text-zinc-100 hover:border-emerald-400/60 hover:bg-emerald-400/[0.08]"
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="6.1" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1" />
        {heads ? (
          <path d="M8.4 14.8 7.6 9.5l3 2.2L12 7.9l1.4 3.8 3-2.2-.8 5.3H8.4Z" fill="currentColor" />
        ) : (
          <path d="M12 7.4 16.6 12 12 16.6 7.4 12 12 7.4Zm0 2.6L10 12l2 2 2-2-2-2Z" fill="currentColor" />
        )}
      </svg>
      {call}
      <span className="pointer-events-none absolute inset-x-6 bottom-0 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
    </motion.button>
  );
}

export default function CoinFlipStage({
  localSide,
  localLocked,
  opponentLocked,
  localMove,
  roundResult,
  phase,
  onLock,
  onRevealComplete,
  disabled = false,
}: CoinFlipStageProps) {
  const reducedMotion = useReducedMotion();
  const reduce = !!reducedMotion;

  const spin = useAnimationControls();
  const wobble = useAnimationControls();
  const bounce = useAnimationControls();
  const shadow = useAnimationControls();
  const shake = useAnimationControls();

  const [flipping, setFlipping] = useState(false);
  const [landed, setLanded] = useState(false);
  const [wash, setWash] = useState<"win" | "lose" | "draw" | null>(null);

  const resultRef = useRef<ArenaRoundResult | null>(roundResult);
  resultRef.current = roundResult;
  const revealRef = useRef(onRevealComplete);
  revealRef.current = onRevealComplete;
  const rotationRef = useRef({ x: 0, y: 0 });
  const fxKeyRef = useRef<string | null>(null);
  const completedKeyRef = useRef<string | null>(null);

  const resultKey = roundResult
    ? `${roundResult.roundNumber}:${roundResult.coin ?? "none"}:${roundResult.winner}:${roundResult.reason ?? ""}`
    : null;

  useEffect(() => {
    if (!resultKey) return;
    const result = resultRef.current;
    if (!result) return;
    const key = resultKey;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (fn: () => void, ms: number) => {
      const t = setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
    };
    const firstRun = fxKeyRef.current !== key;

    if (firstRun) {
      fxKeyRef.current = key;
    }

    if (!result.coin) {
      // Timeout / forfeit: no coin to flip. Show the outcome and move on.
      if (firstRun) {
        setFlipping(false);
        setLanded(true);
        const won = result.winnerSide === localSide;
        const neutral = result.winner === "void" || result.winner === "draw";
        playSfx(neutral ? "clash" : won ? "impact" : "defeat");
        emitFx({
          type: "ring",
          x: 50,
          y: 56,
          color: neutral ? FX_COLORS.electric : won ? FX_COLORS.emerald : FX_COLORS.crimson,
          maxRadius: 170,
          duration: 0.7,
          lineWidth: 2.4,
          flatten: 0.45,
        });
        setWash(neutral ? "draw" : won ? "win" : "lose");
        later(() => setWash(null), 900);
      }
      later(() => {
        if (completedKeyRef.current === key) return;
        completedKeyRef.current = key;
        revealRef.current?.();
      }, reduce ? 500 : 1000);
      return () => {
        for (const t of timers) clearTimeout(t);
      };
    }

    const coin: "HEADS" | "TAILS" = result.coin;
    const duration = reduce ? 0.95 : 2.35;

    if (firstRun) {
      setFlipping(true);
      setLanded(false);
      setWash(null);
      playSfx("whoosh");

      const start = rotationRef.current;
      let endY = start.y + 360 * (reduce ? 2 : 8);
      const targetMod = coin === "HEADS" ? 0 : 180;
      const mod = ((endY % 360) + 360) % 360;
      endY += ((targetMod - mod) % 360 + 360) % 360;
      const endX = start.x + 360 * (reduce ? 1 : 3);
      rotationRef.current = { x: endX, y: endY };

      void spin.start({
        rotateX: endX,
        rotateY: endY,
        transition: { duration, ease: [0.12, 0.82, 0.22, 1] },
      });
      void wobble.start({
        rotateZ: [0, -9, 7, -5, 3, -1.5, 0],
        transition: {
          duration,
          times: [0, 0.55, 0.68, 0.78, 0.87, 0.94, 1],
          ease: "easeInOut",
        },
      });
      void bounce.start({
        y: [0, -112, -92, 0, -38, 0, -16, 0, -6, 0],
        scaleX: [1, 1.07, 1.06, 0.97, 1.02, 0.98, 1.01, 0.995, 1, 1],
        scaleY: [1, 1.07, 1.06, 0.93, 1.03, 0.96, 1.015, 0.99, 1.005, 1],
        transition: {
          duration,
          times: [0, 0.2, 0.31, 0.55, 0.65, 0.76, 0.84, 0.91, 0.96, 1],
          ease: ["easeOut", "easeIn", "easeIn", "easeOut", "easeIn", "easeOut", "easeIn", "easeOut", "easeIn"],
        },
      });
      void shadow.start({
        scaleX: [1, 0.55, 0.6, 1, 0.78, 1, 0.9, 1, 0.97, 1],
        opacity: [0.55, 0.1, 0.14, 0.55, 0.26, 0.55, 0.4, 0.55, 0.5, 0.55],
        transition: {
          duration,
          times: [0, 0.2, 0.31, 0.55, 0.65, 0.76, 0.84, 0.91, 0.96, 1],
          ease: "easeInOut",
        },
      });
    }

    later(
      () => {
        if (completedKeyRef.current === key) return;
        completedKeyRef.current = key;
        setFlipping(false);
        setLanded(true);

        const current = resultRef.current;
        if (!current || current.coin !== coin) return;
        const won = current.winnerSide === localSide;
        const neutral = current.winner === "void" || current.winner === "draw";

        playSfx("coinRing");
        later(() => playSfx("impact"), 24);

        const light = won ? FX_COLORS.emeraldBright : neutral ? FX_COLORS.electric : "#fca5a5";
        emitFx(
          {
            type: "ring",
            x: 50,
            y: 64,
            color: light,
            maxRadius: 190,
            duration: 0.65,
            lineWidth: 3,
            flatten: 0.4,
          },
          {
            type: "ring",
            x: 50,
            y: 64,
            color: FX_COLORS.amberBright,
            maxRadius: 265,
            duration: 0.9,
            lineWidth: 1.5,
            flatten: 0.42,
          },
          {
            type: "burst",
            x: 50,
            y: 58,
            count: 48,
            colors: won
              ? [FX_COLORS.emerald, FX_COLORS.emeraldBright, FX_COLORS.white]
              : neutral
                ? [FX_COLORS.electric, FX_COLORS.amberBright, FX_COLORS.white]
                : [FX_COLORS.crimson, "#fca5a5", FX_COLORS.steel],
            speed: 380,
            gravity: 760,
            life: 0.95,
          },
        );

        if (!reduce) {
          void shake.start({
            x: [0, -7, 6, -4, 3, -1.5, 0],
            y: [0, 4, -4, 2.5, -1.5, 1, 0],
            transition: { duration: 0.42, ease: "easeOut" },
          });
        }

        setWash(won ? "win" : neutral ? "draw" : "lose");
        later(() => setWash(null), 1000);
        later(() => revealRef.current?.(), 420);
      },
      Math.round(duration * 1000),
    );

    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [resultKey, localSide, reduce, spin, wobble, bounce, shadow, shake]);

  const showResult = landed && roundResult !== null && (roundResult.coin !== undefined && roundResult.coin !== null || !resultKey?.includes("coin") || true);
  const neutralResult =
    roundResult !== null && (roundResult.winner === "void" || roundResult.winner === "draw");
  const wonResult = roundResult !== null && roundResult.winnerSide === localSide;

  const resultTitle =
    roundResult === null
      ? ""
      : roundResult.coin
        ? roundResult.coin
        : roundResult.winner === "void" || roundResult.winner === "draw"
          ? "NO FLIP"
          : "TIME EXPIRED";

  const outcomeText =
    roundResult === null
      ? ""
      : roundResult.coin
        ? neutralResult
          ? "SAME CALL — ROUND VOID"
          : wonResult
            ? "CALL CONFIRMED — YOU WIN"
            : "MISSED CALL — OPPONENT WINS"
        : roundResult.winner === "void" || roundResult.winner === "draw"
          ? "ROUND VOID — REPLAY"
          : wonResult
            ? "FORFEIT — YOU TAKE THE ROUND"
            : "FORFEIT — ROUND LOST";

  const outcomeTone = neutralResult
    ? "text-amber-200 border-amber-400/35 bg-amber-400/[0.08]"
    : wonResult
      ? "text-emerald-200 border-emerald-400/40 bg-emerald-400/[0.08]"
      : "text-rose-200 border-rose-400/40 bg-rose-500/[0.08]";

  const hint = !localLocked
    ? "Call it before the timer — matching calls void the round."
    : roundResult
      ? roundResult.coin
        ? "Call locked. Coin settled."
        : "No valid call was locked in time."
      : flipping
        ? "Coin is in the air…"
        : phase === "awaiting-reveal"
          ? "Call sealed. Awaiting both reveals…"
          : `Call sealed. Waiting for opponent${opponentLocked ? "" : " to lock in"}…`;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden px-4 pb-4 pt-2 sm:px-8">
      {/* ambient metal glow */}
      <div className="pointer-events-none absolute left-1/2 top-[32%] h-[320px] w-[320px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(245,158,11,0.11),transparent_64%)] blur-2xl" />
      <div className="pointer-events-none absolute left-[18%] top-[38%] h-40 w-40 rounded-full bg-emerald-500/[0.05] blur-3xl" />
      <div className="pointer-events-none absolute right-[18%] top-[38%] h-40 w-40 rounded-full bg-amber-500/[0.05] blur-3xl" />

      {/* the 3D coin */}
      <motion.div className={styles.scene} animate={shake}>
        <div className={styles.stageWrap}>
          <motion.div className={styles.shadow} animate={shadow} />
          <div className={styles.idle} data-flipping={flipping}>
            <motion.div className={styles.floatWrap} animate={bounce}>
              <AnimatePresence>
                {flipping && !landed ? (
                  <motion.div
                    key="trails"
                    className={styles.trails}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.25 }}
                  >
                    <span className={styles.trail} />
                    <span className={styles.trail} />
                    <span className={styles.trail} />
                  </motion.div>
                ) : null}
              </AnimatePresence>
              <motion.div className={styles.wobble} animate={wobble}>
                <motion.div className={styles.spin} animate={spin}>
                  <div className={styles.coin}>
                    <div className={`${styles.face} ${styles.front}`}>
                      <CoinFace face="HEADS" />
                    </div>
                    <div className={styles.rim} aria-hidden="true">
                      {RIM_SEGMENTS.map((seg) => (
                        <span key={seg.key} className={styles.rimSeg} style={seg.style} />
                      ))}
                    </div>
                    <div className={`${styles.face} ${styles.back}`}>
                      <CoinFace face="TAILS" />
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            </motion.div>
          </div>
        </div>
      </motion.div>

      {/* landing light wash */}
      <AnimatePresence>
        {wash ? (
          <motion.div
            key="wash"
            className="pointer-events-none absolute inset-0 z-20"
            style={{
              background:
                wash === "win"
                  ? "radial-gradient(circle at 50% 42%, rgba(16,185,129,0.42), transparent 64%)"
                  : wash === "draw"
                    ? "radial-gradient(circle at 50% 42%, rgba(253,224,71,0.36), transparent 64%)"
                    : "radial-gradient(circle at 50% 42%, rgba(239,68,68,0.38), transparent 64%)",
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0.6, 0] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1, times: [0, 0.16, 0.45, 1], ease: "easeOut" }}
          />
        ) : null}
      </AnimatePresence>

      {/* floating result chip */}
      <AnimatePresence>
        {showResult && roundResult ? (
          <motion.div
            key={`coin-result-${roundResult.roundNumber}`}
            initial={{ opacity: 0, y: -14, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 300, damping: 20 }}
            className={`absolute left-1/2 top-3 z-30 flex -translate-x-1/2 flex-col items-center gap-1 rounded-2xl border px-5 py-2.5 text-center backdrop-blur-md ${outcomeTone}`}
          >
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.22em] opacity-75">
              {roundResult.coin ? "Coin landed" : "No coin flipped"}
            </span>
            <span className="font-display text-3xl font-bold leading-none tracking-[0.08em] text-white">
              {resultTitle}
            </span>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em]">
              {outcomeText}
            </span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* call controls / locked rail */}
      <div className="relative z-20 w-full max-w-lg shrink-0 self-center">
        <AnimatePresence mode="wait" initial={false}>
          {!localLocked && !roundResult ? (
            <motion.div
              key="calls"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="grid grid-cols-2 gap-2.5 sm:gap-3"
            >
              {COIN_CALLS.map((call) => (
                <CallButton key={call} call={call} disabled={disabled} onSelect={onLock} />
              ))}
            </motion.div>
          ) : (
            <motion.div
              key="locked"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="flex items-center justify-center gap-2 sm:gap-3"
            >
              <div className="glass-inset flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-3 py-2.5 sm:flex-none sm:justify-start sm:gap-3">
                <span className="hud-label whitespace-nowrap">Your call</span>
                <span className="font-display text-sm font-bold tracking-[0.14em] text-emerald-200">
                  {localMove ?? "—"}
                </span>
                {localLocked ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/25 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-[0.12em] text-emerald-300">
                    <ShieldLockIcon className="h-3 w-3" />
                    LOCKED
                  </span>
                ) : null}
              </div>
              <div className="glass-inset flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-3 py-2.5 opacity-90 sm:flex-none sm:justify-start sm:gap-3">
                <span className="hud-label whitespace-nowrap">Opponent</span>
                {opponentLocked ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-[0.12em] text-zinc-200">
                    <ShieldLockIcon className="h-3 w-3" />
                    SEALED
                  </span>
                ) : (
                  <span className="flex items-center gap-1 font-mono text-[9px] font-semibold tracking-[0.14em] text-zinc-500">
                    SCANNING
                    <span className="inline-flex gap-0.5">
                      <span className="h-1 w-1 animate-pulse rounded-full bg-amber-400" />
                      <span className="h-1 w-1 animate-pulse rounded-full bg-amber-400 [animation-delay:150ms]" />
                      <span className="h-1 w-1 animate-pulse rounded-full bg-amber-400 [animation-delay:300ms]" />
                    </span>
                  </span>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <p className="mt-2.5 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-500">
          {hint}
        </p>
      </div>
    </div>
  );
}
