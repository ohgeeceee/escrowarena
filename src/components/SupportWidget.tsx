"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRightIcon, ShieldCheckIcon, SpinnerIcon } from "@/components/arena/icons";
import type { ApiUser } from "@/lib/client-types";

type SupportAction = { label: string; href: string };

type ChatBubble = {
  id: string;
  role: "user" | "assistant";
  text: string;
  source?: "gemini" | "builtin";
  actions?: SupportAction[];
  suggestEscalate?: boolean;
};

type TicketRecord = {
  id: string;
  subject: string;
  category: string;
  status: "OPEN" | "WAITING_USER" | "RESOLVED";
  createdAt: string;
  updatedAt: string;
  messages: {
    id: string;
    sender: "USER" | "AGENT" | "ADMIN";
    authorName: string;
    body: string;
    createdAt: string;
  }[];
};

const DEFAULT_QUICK_REPLIES = [
  "Check my wallet",
  "How do deposits work?",
  "Withdrawal status",
  "List all 10 games",
  "How is it provably fair?",
  "Talk to an admin",
];

function renderFormattedText(text: string) {
  // Safe lightweight bold/code renderer (no raw HTML injection)
  return text.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <p key={i} className={i > 0 ? "mt-1.5" : undefined}>
        {parts.map((part, j) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <strong key={j} className="font-semibold text-white">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith("`") && part.endsWith("`")) {
            return (
              <code
                key={j}
                className="rounded bg-black/45 px-1 py-0.5 font-mono text-[11px] text-emerald-200"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <span key={j}>{part}</span>;
        })}
      </p>
    );
  });
}

function TicketStatusBadge({ status }: { status: string }) {
  const tone =
    status === "RESOLVED"
      ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
      : status === "WAITING_USER"
        ? "border-sky-400/35 bg-sky-500/15 text-sky-200"
        : "border-amber-400/35 bg-amber-400/15 text-amber-200";
  return (
    <span className={`rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.12em] ${tone}`}>
      {status.replace("_", " ")}
    </span>
  );
}

export default function SupportWidget() {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"chat" | "tickets" | "escalate">("chat");
  const [user, setUser] = useState<ApiUser | null>(null);

  const [messages, setMessages] = useState<ChatBubble[]>([
    {
      id: "welcome",
      role: "assistant",
      text:
        "Hi! I'm the **support@escrowarena.com** assistant.\n\n" +
        "Ask me about deposits, withdrawals, your live wallet balance, any of our 10 games, or provably fair verification — or open a human ticket anytime.",
    },
  ]);
  const [quickReplies, setQuickReplies] = useState<string[]>(DEFAULT_QUICK_REPLIES);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  // Tickets state
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyBusyId, setReplyBusyId] = useState<string | null>(null);

  // Escalation form state
  const [subject, setSubject] = useState("");
  const [ticketBody, setTicketBody] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestName, setGuestName] = useState("");
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketNotice, setTicketNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: ApiUser | null } | null) => {
        setUser(data?.user ?? null);
      })
      .catch(() => undefined);
  }, [pathname]);

  const loadTickets = useCallback(async () => {
    if (!user) return;
    setLoadingTickets(true);
    try {
      const res = await fetch("/api/support/tickets", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { tickets?: TicketRecord[] };
        setTickets(data.tickets ?? []);
      }
    } finally {
      setLoadingTickets(false);
    }
  }, [user]);

  useEffect(() => {
    if (open && view === "tickets" && user) {
      void loadTickets();
    }
  }, [open, view, user, loadTickets]);

  useEffect(() => {
    if (open && view === "chat") {
      requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      });
    }
  }, [messages, open, view]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function sendMessage(rawText: string) {
    const text = rawText.trim();
    if (!text || busy) return;

    const userBubble: ChatBubble = { id: `u-${Date.now()}`, role: "user", text };
    const history = messages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, userBubble]);
    setInput("");
    setBusy(true);

    try {
      const res = await fetch("/api/support/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: text, history }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: "assistant",
            text: data?.error?.message ?? "Sorry, I hit a snag reaching support. Please try opening a human ticket.",
            suggestEscalate: true,
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: data.reply,
          source: data.source,
          actions: data.actions ?? [],
          suggestEscalate: Boolean(data.suggestEscalate),
        },
      ]);
      if (Array.isArray(data.quickReplies) && data.quickReplies.length > 0) {
        setQuickReplies(data.quickReplies);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: "Network error — please try again or open a human ticket below.",
          suggestEscalate: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function submitTicket(e: React.FormEvent) {
    e.preventDefault();
    setTicketNotice(null);
    setTicketBusy(true);
    try {
      const res = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subject: subject.trim(),
          message: ticketBody.trim(),
          ...(!user ? { guestEmail: guestEmail.trim(), guestName: guestName.trim() || undefined } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setTicketNotice({ tone: "err", text: data?.error?.message ?? `Could not submit ticket (${res.status})` });
        return;
      }
      setSubject("");
      setTicketBody("");
      setTicketNotice({
        tone: "ok",
        text: "Ticket sent to support@escrowarena.com! An admin will reply directly in your ticket thread.",
      });
      if (user) {
        await loadTickets();
        setView("tickets");
      }
    } catch {
      setTicketNotice({ tone: "err", text: "Network error while submitting support ticket." });
    } finally {
      setTicketBusy(false);
    }
  }

  async function sendTicketReply(ticketId: string) {
    const body = replyDrafts[ticketId]?.trim();
    if (!body) return;
    setReplyBusyId(ticketId);
    try {
      const res = await fetch(`/api/support/tickets/${ticketId}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (res.ok) {
        setReplyDrafts((prev) => ({ ...prev, [ticketId]: "" }));
        await loadTickets();
      }
    } finally {
      setReplyBusyId(null);
    }
  }

  return (
    <>
      <AnimatePresence>
        {!open ? (
          <motion.button
            key="support-launcher"
            type="button"
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ duration: 0.18 }}
            onClick={() => setOpen(true)}
            aria-label="Open support@escrowarena.com assistant"
            className="glass-panel fixed bottom-4 left-4 z-40 inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-2xl border border-amber-400/35 px-4 text-zinc-100 shadow-[0_18px_45px_-16px_rgba(245,158,11,0.45)] transition hover:border-amber-300/65 hover:bg-[#19191f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60 sm:bottom-5 sm:left-5"
          >
            <span className="relative flex h-7 w-7 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-400/15 text-amber-200">
              <ShieldCheckIcon className="h-4 w-4" />
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-[#141417]" />
            </span>
            <span className="text-left leading-tight">
              <span className="block font-display text-xs font-bold tracking-[0.04em] text-zinc-100">
                Support
              </span>
              <span className="hidden font-mono text-[9px] text-amber-200/80 sm:block">
                support@escrowarena.com
              </span>
            </span>
          </motion.button>
        ) : (
          <motion.aside
            key="support-panel"
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            aria-label="Escrow Arena Support"
            className="glass-panel fixed bottom-3 left-3 z-50 flex h-[540px] max-h-[82vh] w-[calc(100vw-24px)] max-w-[390px] flex-col overflow-hidden rounded-[24px] border border-amber-400/35 shadow-[0_28px_80px_-20px_rgba(0,0,0,0.92)] sm:bottom-5 sm:left-5"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-black/35 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-400/15 text-amber-200">
                  <ShieldCheckIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-bold text-white">
                    Escrow Arena Support
                  </p>
                  <p className="flex items-center gap-1.5 truncate font-mono text-[10px] text-amber-200/85">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    support@escrowarena.com
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close support"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] font-mono text-xs text-zinc-400 hover:bg-white/[0.1] hover:text-white"
              >
                ✕
              </button>
            </div>

            {/* Mode tabs */}
            <div className="flex items-center gap-1 border-b border-white/[0.06] bg-black/20 px-3 py-2">
              <button
                type="button"
                onClick={() => setView("chat")}
                className={`flex-1 cursor-pointer rounded-lg py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                  view === "chat"
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                }`}
              >
                Live Assistant
              </button>
              <button
                type="button"
                onClick={() => {
                  setTicketNotice(null);
                  setView("escalate");
                }}
                className={`flex-1 cursor-pointer rounded-lg py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                  view === "escalate"
                    ? "bg-amber-400/20 text-amber-200"
                    : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                }`}
              >
                Human Ticket
              </button>
              {user ? (
                <button
                  type="button"
                  onClick={() => setView("tickets")}
                  className={`flex-1 cursor-pointer rounded-lg py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                    view === "tickets"
                      ? "bg-white/15 text-white"
                      : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                  }`}
                >
                  My Tickets
                </button>
              ) : null}
            </div>

            {/* VIEW 1: LIVE ASSISTANT CHAT */}
            {view === "chat" ? (
              <>
                <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          m.role === "user"
                            ? "rounded-br-sm border border-emerald-400/35 bg-emerald-500/15 text-emerald-50"
                            : "rounded-bl-sm border border-white/[0.08] bg-white/[0.04] text-zinc-200"
                        }`}
                      >
                        {renderFormattedText(m.text)}
                        {m.actions && m.actions.length > 0 ? (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {m.actions.map((act) => (
                              <Link
                                key={act.href + act.label}
                                href={act.href}
                                onClick={() => setOpen(false)}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                              >
                                {act.label}
                                <ArrowRightIcon className="h-3 w-3" />
                              </Link>
                            ))}
                          </div>
                        ) : null}
                        {m.suggestEscalate ? (
                          <button
                            type="button"
                            onClick={() => setView("escalate")}
                            className="mt-2.5 inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-400/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-amber-200 hover:bg-amber-400/25"
                          >
                            Open Human Ticket →
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  {busy ? (
                    <div className="inline-flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-xs text-zinc-400">
                      <SpinnerIcon className="h-3.5 w-3.5 animate-spin text-amber-300" />
                      Checking…
                    </div>
                  ) : null}
                </div>

                {/* Quick chips */}
                <div className="flex gap-1.5 overflow-x-auto border-t border-white/[0.05] px-3 py-2">
                  {quickReplies.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      disabled={busy}
                      onClick={() => void sendMessage(chip)}
                      className="shrink-0 cursor-pointer rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] text-zinc-300 transition hover:border-amber-400/40 hover:bg-amber-400/10 hover:text-amber-100 disabled:opacity-50"
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                {/* Composer */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessage(input);
                  }}
                  className="flex items-center gap-2 border-t border-white/[0.07] bg-black/30 p-3"
                >
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Ask support@escrowarena.com…"
                    maxLength={1500}
                    className="arena-input h-10 flex-1 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy || !input.trim()}
                    className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-amber-300/60 bg-gradient-to-b from-amber-300 to-amber-500 px-3.5 font-display text-xs font-bold text-amber-950 transition hover:from-amber-200 hover:to-amber-400 disabled:opacity-45"
                  >
                    Send
                  </button>
                </form>
              </>
            ) : null}

            {/* VIEW 2: OPEN HUMAN TICKET */}
            {view === "escalate" ? (
              <form onSubmit={submitTicket} className="flex-1 space-y-3 overflow-y-auto p-4">
                <p className="text-xs leading-relaxed text-zinc-400">
                  Need manual review on a deposit, withdrawal, or match? Send a direct ticket to{" "}
                  <span className="font-mono text-amber-200">support@escrowarena.com</span> and an
                  admin will reply directly in your thread.
                </p>

                {!user ? (
                  <div className="grid gap-2.5">
                    <label className="block">
                      <span className="hud-label mb-1 block">Your Email</span>
                      <input
                        type="email"
                        required
                        placeholder="you@example.com"
                        value={guestEmail}
                        onChange={(e) => setGuestEmail(e.target.value)}
                        className="arena-input h-9 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="hud-label mb-1 block">Your Name (optional)</span>
                      <input
                        type="text"
                        placeholder="Display name"
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        className="arena-input h-9 text-xs"
                      />
                    </label>
                  </div>
                ) : null}

                <label className="block">
                  <span className="hud-label mb-1 block">Subject</span>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={140}
                    placeholder="e.g. Zelle deposit verification / Match question"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="arena-input h-9 text-xs"
                  />
                </label>

                <label className="block">
                  <span className="hud-label mb-1 block">Details</span>
                  <textarea
                    required
                    rows={4}
                    minLength={5}
                    maxLength={2500}
                    placeholder="Include any payment reference, TX ID, or Table ID so an admin can help faster."
                    value={ticketBody}
                    onChange={(e) => setTicketBody(e.target.value)}
                    className="arena-input py-2 text-xs"
                  />
                </label>

                {ticketNotice ? (
                  <p
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      ticketNotice.tone === "ok"
                        ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
                        : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                    }`}
                  >
                    {ticketNotice.text}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={ticketBusy}
                  className="btn-shine inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 font-display text-xs font-bold text-emerald-950 disabled:opacity-50"
                >
                  {ticketBusy ? <SpinnerIcon className="h-3.5 w-3.5 animate-spin" /> : null}
                  {ticketBusy ? "Sending ticket…" : "Send to support@escrowarena.com"}
                </button>
              </form>
            ) : null}

            {/* VIEW 3: MY TICKETS */}
            {view === "tickets" ? (
              <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
                {loadingTickets ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
                    <SpinnerIcon className="h-4 w-4 animate-spin" />
                    Loading your tickets…
                  </div>
                ) : tickets.length === 0 ? (
                  <div className="py-10 text-center">
                    <p className="text-xs text-zinc-400">You haven&apos;t opened any human support tickets yet.</p>
                    <button
                      type="button"
                      onClick={() => setView("escalate")}
                      className="mt-3 cursor-pointer rounded-xl border border-amber-400/35 bg-amber-400/10 px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-200"
                    >
                      Open a Ticket
                    </button>
                  </div>
                ) : (
                  tickets.map((t) => (
                    <div key={t.id} className="rounded-2xl border border-white/[0.08] bg-black/30 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-display text-xs font-bold text-white">{t.subject}</p>
                        <TicketStatusBadge status={t.status} />
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {t.messages.map((msg) => (
                          <div
                            key={msg.id}
                            className={`rounded-xl px-2.5 py-2 text-[11px] leading-relaxed ${
                              msg.sender === "ADMIN"
                                ? "border border-amber-400/30 bg-amber-400/10 text-amber-100"
                                : msg.sender === "USER"
                                  ? "border border-emerald-400/20 bg-emerald-500/10 text-emerald-100"
                                  : "border border-white/[0.06] bg-white/[0.03] text-zinc-400"
                            }`}
                          >
                            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] opacity-75">
                              {msg.authorName}
                            </p>
                            <p className="mt-0.5 whitespace-pre-wrap">{msg.body}</p>
                          </div>
                        ))}
                      </div>
                      {t.status !== "RESOLVED" ? (
                        <div className="mt-2 flex gap-1.5">
                          <input
                            type="text"
                            placeholder="Write a follow-up…"
                            value={replyDrafts[t.id] ?? ""}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                            }
                            className="arena-input h-8 flex-1 text-[11px]"
                          />
                          <button
                            type="button"
                            disabled={replyBusyId === t.id || !(replyDrafts[t.id] ?? "").trim()}
                            onClick={() => void sendTicketReply(t.id)}
                            className="cursor-pointer rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 font-mono text-[10px] font-semibold text-emerald-200 disabled:opacity-45"
                          >
                            Reply
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            ) : null}
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}
