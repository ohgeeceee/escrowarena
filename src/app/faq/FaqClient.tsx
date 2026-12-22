"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRightIcon,
  ChevronDownIcon,
  ShieldCheckIcon,
  ShieldLockIcon,
  SparklesIcon,
} from "@/components/arena/icons";
import { FAQ_CATEGORIES, FAQ_ITEMS, type FaqCategoryId } from "@/lib/faq-data";

const QUICK_START_STEPS = [
  {
    step: "01",
    title: "Create & Secure Account",
    desc: "Sign up in seconds, then turn on 2FA with backup codes so your wallet stays safe.",
    href: "/account?tab=security",
    cta: "Security Setup",
  },
  {
    step: "02",
    title: "Practice or Fund Wallet",
    desc: "Try all 10 games free vs. Bot, or load your wallet via Zelle, Cash App, Venmo, or USDC.",
    href: "/dashboard",
    cta: "Open Wallet",
  },
  {
    step: "03",
    title: "Play 1v1 Escrow Duels",
    desc: "Open or join a table. Both wagers lock atomically in double-entry escrow until settlement.",
    href: "/",
    cta: "Browse Lobby",
  },
  {
    step: "04",
    title: "Verify & Cash Out",
    desc: "Audit any match's SHA-256 fairness proof, optionally verify your ID, and withdraw anytime.",
    href: "/account?tab=verify",
    cta: "Verify Identity",
  },
] as const;

export default function FaqClient() {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<FaqCategoryId | "all">("all");
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({
    "what-is-escrow-arena": true,
    "two-factor-auth": true,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return FAQ_ITEMS.filter((item) => {
      if (activeCategory !== "all" && item.category !== activeCategory) return false;
      if (!q) return true;
      const haystack = `${item.question} ${item.answer} ${(item.bullets ?? []).join(" ")}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [activeCategory, search]);

  function toggle(id: string) {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="glass-panel relative overflow-hidden rounded-[28px] p-6 sm:p-8">
        <div className="max-w-3xl">
          <p className="hud-label inline-flex items-center gap-1.5 text-emerald-300/90">
            <SparklesIcon className="h-3.5 w-3.5" />
            New Player Guide &amp; FAQ
          </p>
          <h1 className="text-gradient-hero mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Everything you need to play safely on Escrow Arena
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
            New to peer-to-peer escrow duels? Start with our 4-step walkthrough below, or search answers about deposits, withdrawals, provably fair proofs, 2FA protection, and identity verification.
          </p>
        </div>

        {/* Quick Start 4-Step Strip */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK_START_STEPS.map((s) => (
            <Link
              key={s.step}
              href={s.href}
              className="glass-panel-soft group flex flex-col justify-between rounded-2xl p-4 transition hover:border-emerald-400/35 hover:bg-white/[0.04]"
            >
              <div>
                <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-emerald-300">
                  STEP {s.step}
                </span>
                <h2 className="mt-1.5 font-display text-sm font-bold text-white">{s.title}</h2>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">{s.desc}</p>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-300 transition group-hover:translate-x-0.5">
                {s.cta}
                <ArrowRightIcon className="h-3 w-3" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Search & Category Filters */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search FAQ (e.g. 2FA, deposit, withdraw, provably fair, KYC, timeout)…"
            className="arena-input max-w-md text-sm"
          />
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span className="font-mono text-[11px]">
              Showing <strong className="text-zinc-200">{filtered.length}</strong> of {FAQ_ITEMS.length} topics
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveCategory("all")}
            className={`cursor-pointer rounded-xl border px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.13em] transition ${
              activeCategory === "all"
                ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-100"
                : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
            }`}
          >
            All Topics ({FAQ_ITEMS.length})
          </button>
          {FAQ_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`cursor-pointer rounded-xl border px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.13em] transition ${
                activeCategory === cat.id
                  ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-100"
                  : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </section>

      {/* Accordion List */}
      <section className="space-y-3">
        {filtered.length === 0 ? (
          <div className="glass-panel rounded-3xl px-6 py-12 text-center">
            <p className="font-display text-base font-bold text-white">No matching FAQ entries</p>
            <p className="mt-1 text-xs text-zinc-400">
              Try a different keyword or open the live Support chat in the bottom-left corner to ask directly.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setActiveCategory("all");
              }}
              className="mt-4 cursor-pointer rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 font-mono text-[10px] uppercase tracking-[0.13em] text-zinc-200 hover:bg-white/[0.1]"
            >
              Reset filters
            </button>
          </div>
        ) : (
          filtered.map((item) => {
            const isOpen = Boolean(openIds[item.id]) || search.trim().length > 0;
            const cat = FAQ_CATEGORIES.find((c) => c.id === item.category);
            return (
              <div
                key={item.id}
                className="glass-panel overflow-hidden rounded-2xl transition hover:border-white/15"
              >
                <button
                  type="button"
                  onClick={() => toggle(item.id)}
                  aria-expanded={isOpen}
                  className="flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left"
                >
                  <div>
                    <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-emerald-300/80">
                      {cat?.label}
                    </span>
                    <h3 className="mt-1 font-display text-base font-bold text-white">
                      {item.question}
                    </h3>
                  </div>
                  <ChevronDownIcon
                    className={`h-5 w-5 shrink-0 text-zinc-400 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-emerald-300" : ""
                    }`}
                  />
                </button>

                {isOpen ? (
                  <div className="border-t border-white/[0.06] bg-black/20 px-5 py-4 text-sm leading-relaxed text-zinc-300">
                    <p>{item.answer}</p>
                    {item.bullets && item.bullets.length > 0 ? (
                      <ul className="mt-3 space-y-1.5 text-xs text-zinc-300">
                        {item.bullets.map((b) => (
                          <li key={b} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {item.action ? (
                      <div className="mt-4">
                        <Link
                          href={item.action.href}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-200 transition hover:bg-emerald-500/20"
                        >
                          {item.action.label}
                          <ArrowRightIcon className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </section>

      {/* Bottom Trust & Support CTA */}
      <section className="glass-panel-soft flex flex-wrap items-center justify-between gap-4 rounded-[24px] border-emerald-400/20 p-6">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
            <ShieldCheckIcon className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-base font-bold text-white">Still have a question?</h2>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-zinc-400">
              Use the floating Support chat in the bottom-left corner for instant answers on your wallet, deposits, or game rules—or open a human ticket directly with{" "}
              <span className="font-mono text-zinc-200">support@escrowarena.com</span>.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/account?tab=security"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-zinc-100 hover:bg-white/[0.1]"
          >
            <ShieldLockIcon className="h-3.5 w-3.5 text-emerald-300" />
            Account &amp; 2FA
          </Link>
          <Link
            href="/arena"
            className="btn-shine inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-4 font-display text-xs font-bold text-emerald-950"
          >
            Try Bot Demo
            <ArrowRightIcon className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
