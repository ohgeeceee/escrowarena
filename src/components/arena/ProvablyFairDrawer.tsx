"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { playSfx } from "@/lib/arena/audio";
import type { ArenaGameType } from "@/lib/arena/types";
import { getGameDef } from "@/lib/games";
import { ArrowRightIcon, CheckIcon, ChevronDownIcon, CopyIcon, ShieldCheckIcon } from "./icons";

export type ProvablyFairDrawerProps = {
  serverSeedHash: string;
  /** Revealed only once the live match is final. */
  serverSeed?: string | null;
  clientSeedHost?: string | null;
  clientSeedOpponent?: string | null;
  gameType: ArenaGameType;
  /** Live round/phase summary, e.g. "Round 2 · commit phase". */
  statusLabel: string;
  statusTone?: "emerald" | "amber" | "crimson" | "zinc";
  isDemo?: boolean;
  verifyHref?: string | null;
};

const TONE_DOT: Record<NonNullable<ProvablyFairDrawerProps["statusTone"]>, string> = {
  emerald: "bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)]",
  amber: "bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.9)]",
  crimson: "bg-rose-400 shadow-[0_0_8px_rgba(239,68,68,0.9)]",
  zinc: "bg-zinc-500",
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  return (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      title={copied ? "Copied" : `Copy ${label}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          playSfx("click");
          setCopied(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 1400);
        } catch {
          /* clipboard unavailable — ignore */
        }
      }}
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400 transition hover:border-white/25 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
    >
      {copied ? <CheckIcon className="h-3.5 w-3.5 text-emerald-300" /> : <CopyIcon className="h-3.5 w-3.5" />}
    </button>
  );
}

function HashRow({
  label,
  value,
  copyLabel,
  tone = "text-zinc-200",
}: {
  label: string;
  value: string | null | undefined;
  copyLabel: string;
  tone?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="hud-label mb-1.5">{label}</p>
      <div className="glass-inset flex items-center gap-2 rounded-xl px-3 py-2">
        <code className={`min-w-0 flex-1 break-all font-mono text-[11px] leading-relaxed ${value ? tone : "text-zinc-600"}`}>
          {value ?? "— not published yet —"}
        </code>
        {value ? <CopyButton value={value} label={copyLabel} /> : null}
      </div>
    </div>
  );
}

export default function ProvablyFairDrawer({
  serverSeedHash,
  serverSeed,
  clientSeedHost,
  clientSeedOpponent,
  gameType,
  statusLabel,
  statusTone = "emerald",
  isDemo = false,
  verifyHref,
}: ProvablyFairDrawerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="glass-panel-soft overflow-hidden rounded-2xl">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          playSfx("click");
          setOpen((v) => !v);
        }}
        className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.025] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 sm:px-5"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-500/10 text-emerald-300">
          <ShieldCheckIcon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="font-display text-sm font-semibold tracking-[0.02em] text-zinc-100">
              Provably Fair
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-black/30 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-300">
              <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[statusTone]}`} />
              {statusLabel}
            </span>
          </span>
          <span className="mt-1 hidden items-center gap-2 sm:flex">
            <span className="hud-label shrink-0">Server seed hash</span>
            <code className="truncate font-mono text-[10px] text-zinc-500">{serverSeedHash}</code>
          </span>
        </span>
        <span className="hidden shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500 md:inline-flex">
          {open ? "Close" : "Inspect"}
          <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }} className="inline-flex">
            <ChevronDownIcon className="h-4 w-4" />
          </motion.span>
        </span>
        <span className="shrink-0 text-zinc-500 md:hidden">
          <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }} className="inline-flex">
            <ChevronDownIcon className="h-4 w-4" />
          </motion.span>
        </span>
      </button>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="fair-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.26, ease: [0.25, 0.8, 0.25, 1] }}
            className="overflow-hidden"
          >
            <div className="border-t border-white/[0.06] px-4 py-4 sm:px-5 sm:py-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <HashRow
                  label="Server seed hash (published before play)"
                  value={serverSeedHash}
                  copyLabel="server seed hash"
                  tone="text-amber-100/90"
                />
                <HashRow
                  label={serverSeed ? "Server seed (revealed — match final)" : "Server seed (secret until the match settles)"}
                  value={serverSeed ?? null}
                  copyLabel="server seed"
                />
                <HashRow
                  label="Host client seed"
                  value={clientSeedHost ?? "generated when the match starts"}
                  copyLabel="host client seed"
                />
                <HashRow
                  label="Opponent client seed"
                  value={clientSeedOpponent ?? "generated when the match starts"}
                  copyLabel="opponent client seed"
                />
              </div>

              <div className="mt-4 grid gap-2.5 text-[11px] leading-relaxed text-zinc-400 sm:grid-cols-2">
                <div className="rounded-xl border border-white/[0.06] bg-black/25 px-3.5 py-3">
                  <p className="hud-label mb-1.5">Move commitment</p>
                  <code className="font-mono text-[11px] text-emerald-200/90">sha256(move : nonce : userId)</code>
                  <p className="mt-1.5">
                    Your browser generates a random 128-bit nonce. Only the hash reaches the server before
                    both sides have committed, so nobody can react to the other move.
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-black/25 px-3.5 py-3">
                  <p className="hud-label mb-1.5">Round resolution · {getGameDef(gameType).shortName}</p>
                  <code className="font-mono text-[11px] text-amber-200/90">
                    {getGameDef(gameType).fairnessFormula}
                  </code>
                  <p className="mt-1.5">{getGameDef(gameType).fairnessDetails}</p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  {isDemo
                    ? "Demo mode · simulated seeds & rolls for local play only"
                    : "Server-authoritative · every value above is checked against the ledger"}
                </p>
                {verifyHref ? (
                  <Link
                    href={verifyHref}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-200 transition hover:border-emerald-300/60 hover:bg-emerald-500/20"
                  >
                    Full fairness record
                    <ArrowRightIcon className="h-3.5 w-3.5" />
                  </Link>
                ) : null}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
