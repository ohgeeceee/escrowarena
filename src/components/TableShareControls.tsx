"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  FacebookIcon,
  InstagramIcon,
  ShareIcon,
  XSocialIcon,
} from "@/components/arena/icons";
import { playSfx } from "@/lib/arena/audio";
import { getGameDef } from "@/lib/games";
import { formatUsd } from "@/lib/money";
import {
  INSTAGRAM_DIRECT_URL,
  buildFacebookShareUrl,
  buildTableShareCopy,
  buildXShareUrl,
  copyTextToClipboard,
  type TableShareContext,
} from "@/lib/share";

function useOrigin() {
  const [origin, setOrigin] = useState<string>("");
  const [canNativeShare, setCanNativeShare] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
    setCanNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  return { origin, canNativeShare };
}

/**
 * Prominent share card for the Waiting Room (and anywhere an inline share deck fits).
 * Supports one-click X, Facebook, Instagram (copy + IG Direct / Story Link Sticker),
 * Copy Link, and native Web Share on mobile devices.
 */
export function TableShareCard({
  context,
  heading,
  compact = false,
}: {
  context: TableShareContext;
  heading?: string;
  compact?: boolean;
}) {
  const { origin, canNativeShare } = useOrigin();
  const [copiedMode, setCopiedMode] = useState<"url" | "ig-caption" | "ig-url" | null>(null);
  const [igHelperOpen, setIgHelperOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  const share = useMemo(() => buildTableShareCopy(context, origin), [context, origin]);
  const xHref = useMemo(() => buildXShareUrl(share.url, share.text), [share]);
  const fbHref = useMemo(() => buildFacebookShareUrl(share.url, share.text), [share]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const flashCopied = useCallback((mode: "url" | "ig-caption" | "ig-url") => {
    setCopiedMode(mode);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedMode(null), 2400);
  }, []);

  async function handleCopyUrl() {
    const ok = await copyTextToClipboard(share.url);
    if (ok) {
      playSfx("click");
      flashCopied("url");
    }
  }

  async function handleInstagramShare() {
    playSfx("click");
    const ok = await copyTextToClipboard(share.captionWithUrl);
    setIgHelperOpen(true);
    if (ok) {
      flashCopied("ig-caption");
    }
  }

  async function handleCopyIgUrlOnly() {
    const ok = await copyTextToClipboard(share.url);
    if (ok) {
      playSfx("click");
      flashCopied("ig-url");
    }
  }

  async function handleNativeShare() {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function") return;
    playSfx("click");
    try {
      await navigator.share({
        title: share.title,
        text: share.text,
        url: share.url,
      });
    } catch {
      /* user cancelled share sheet */
    }
  }

  const label =
    heading ??
    (context.state === "IN_PROGRESS"
      ? "Share Live Match"
      : context.state === "COMPLETED"
        ? "Share Match Result"
        : "Quick Share · Invite a Challenger");

  return (
    <div
      className={`glass-inset w-full rounded-2xl text-left ${
        compact ? "p-3.5" : "max-w-xl p-4 sm:p-5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="hud-label inline-flex items-center gap-1.5 text-emerald-300/90">
          <ShareIcon className="h-3.5 w-3.5" />
          {label}
        </span>
        <span className="font-mono text-[10px] text-zinc-500">
          Facebook · Instagram · X
        </span>
      </div>

      {/* Invite URL + 1-click copy */}
      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/45 px-3 py-2">
        <code className="truncate font-mono text-xs text-emerald-200/95">{share.url}</code>
        <button
          type="button"
          onClick={() => void handleCopyUrl()}
          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-100 transition hover:border-emerald-300/65 hover:bg-emerald-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
        >
          {copiedMode === "url" ? (
            <CheckIcon className="h-3.5 w-3.5 text-emerald-300" />
          ) : (
            <CopyIcon className="h-3.5 w-3.5" />
          )}
          {copiedMode === "url" ? "Copied!" : "Copy Link"}
        </button>
      </div>

      {/* Social quick-share buttons */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <a
          href={fbHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => playSfx("click")}
          aria-label="Share table link on Facebook"
          className="inline-flex h-10 flex-1 min-w-[120px] items-center justify-center gap-2 rounded-xl border border-[#1877F2]/45 bg-[#1877F2]/15 px-3.5 font-display text-xs font-bold text-sky-100 transition hover:border-[#1877F2]/80 hover:bg-[#1877F2]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
        >
          <FacebookIcon className="h-4 w-4 text-[#4ea1ff]" />
          Facebook
        </a>

        <button
          type="button"
          onClick={() => void handleInstagramShare()}
          aria-label="Share table link on Instagram"
          aria-expanded={igHelperOpen}
          className="inline-flex h-10 flex-1 min-w-[120px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-pink-400/40 bg-gradient-to-r from-fuchsia-500/15 via-pink-500/15 to-amber-500/15 px-3.5 font-display text-xs font-bold text-pink-100 transition hover:border-pink-300/75 hover:from-fuchsia-500/25 hover:via-pink-500/25 hover:to-amber-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-400/60"
        >
          {copiedMode === "ig-caption" ? (
            <CheckIcon className="h-4 w-4 text-emerald-300" />
          ) : (
            <InstagramIcon className="h-4 w-4 text-pink-300" />
          )}
          {copiedMode === "ig-caption" ? "Copied for IG!" : "Instagram"}
        </button>

        <a
          href={xHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => playSfx("click")}
          aria-label="Share table link on X"
          className="inline-flex h-10 flex-1 min-w-[110px] items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/[0.06] px-3.5 font-display text-xs font-bold text-zinc-100 transition hover:border-white/40 hover:bg-white/[0.13] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <XSocialIcon className="h-3.5 w-3.5 text-white" />
          Post on X
        </a>

        {canNativeShare ? (
          <button
            type="button"
            onClick={() => void handleNativeShare()}
            aria-label="Share via device share sheet"
            className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-400/10 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-200 transition hover:border-amber-300/60 hover:bg-amber-400/20"
          >
            <ShareIcon className="h-3.5 w-3.5" />
            More
          </button>
        ) : null}
      </div>

      {/* Instagram helper strip (Instagram has no public web URL share intent) */}
      {igHelperOpen ? (
        <div
          role="status"
          className="mt-3 rounded-xl border border-pink-400/30 bg-pink-500/[0.08] px-3.5 py-2.5 text-xs text-pink-100"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="leading-relaxed">
              <strong className="text-white">Invite &amp; link copied!</strong> Paste it straight into an{" "}
              <span className="text-pink-200">Instagram DM</span> or add the URL as a{" "}
              <span className="text-amber-200">Story Link Sticker</span>.
            </p>
            <button
              type="button"
              onClick={() => setIgHelperOpen(false)}
              aria-label="Close Instagram share helper"
              className="cursor-pointer rounded-md p-1 text-pink-200/70 transition hover:bg-white/10 hover:text-white"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <a
              href={INSTAGRAM_DIRECT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-pink-300/45 bg-pink-500/20 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-white transition hover:bg-pink-500/35"
            >
              <InstagramIcon className="h-3.5 w-3.5" />
              Open Instagram DMs ↗
            </a>
            <button
              type="button"
              onClick={() => void handleCopyIgUrlOnly()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-black/35 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 transition hover:border-white/30 hover:bg-black/55"
            >
              {copiedMode === "ig-url" ? (
                <CheckIcon className="h-3 w-3 text-emerald-300" />
              ) : (
                <CopyIcon className="h-3 w-3" />
              )}
              {copiedMode === "ig-url" ? "URL Copied!" : "Copy URL Only (Story Sticker)"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Compact Share button + portal popover menu for Lobby rows, User Dashboard rows,
 * and the Live Match top bar. Rendered via portal so it is never clipped by table overflow.
 */
export function TableShareMenu({
  context,
  label = "Share",
  size = "sm",
}: {
  context: TableShareContext;
  label?: string;
  size?: "sm" | "md";
}) {
  const { origin, canNativeShare } = useOrigin();
  const [open, setOpen] = useState(false);
  const [copiedMode, setCopiedMode] = useState<"url" | "ig-caption" | "ig-url" | null>(null);
  const [igCopiedNotice, setIgCopiedNotice] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const share = useMemo(() => buildTableShareCopy(context, origin), [context, origin]);
  const xHref = useMemo(() => buildXShareUrl(share.url, share.text), [share]);
  const fbHref = useMemo(() => buildFacebookShareUrl(share.url, share.text), [share]);
  const game = useMemo(() => getGameDef(context.gameType), [context.gameType]);
  const potUsd = useMemo(() => {
    try {
      const w = typeof context.wagerCents === "bigint" ? context.wagerCents : BigInt(context.wagerCents);
      return formatUsd(w * 2n);
    } catch {
      return "$0.00";
    }
  }, [context.wagerCents]);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 276;
    const estimatedHeight = 290;
    const margin = 10;

    let left = rect.right - menuWidth;
    if (left < margin) left = margin;
    if (left + menuWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - menuWidth - margin);
    }

    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < estimatedHeight && rect.top > estimatedHeight
        ? Math.max(margin, rect.top - estimatedHeight - 8)
        : rect.bottom + 8;

    setCoords({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onViewportChange = () => updatePosition();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const flashCopied = useCallback((mode: "url" | "ig-caption" | "ig-url") => {
    setCopiedMode(mode);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedMode(null), 2200);
  }, []);

  async function handleCopyUrl() {
    const ok = await copyTextToClipboard(share.url);
    if (ok) {
      playSfx("click");
      flashCopied("url");
    }
  }

  async function handleInstagram() {
    playSfx("click");
    const ok = await copyTextToClipboard(share.captionWithUrl);
    setIgCopiedNotice(true);
    if (ok) flashCopied("ig-caption");
  }

  async function handleNativeShare() {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function") return;
    playSfx("click");
    try {
      await navigator.share({
        title: share.title,
        text: share.text,
        url: share.url,
      });
      setOpen(false);
    } catch {
      /* cancelled */
    }
  }

  const triggerClass =
    size === "md"
      ? "inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-200 transition hover:border-emerald-400/45 hover:bg-emerald-500/10 hover:text-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
      : "inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 transition hover:border-emerald-400/45 hover:bg-emerald-500/10 hover:text-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          playSfx("click");
          setIgCopiedNotice(false);
          setOpen((v) => !v);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Share table link via Facebook, Instagram, or X"
        className={triggerClass}
      >
        <ShareIcon className="h-3.5 w-3.5 text-emerald-300" />
        <span>{label}</span>
      </button>

      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="dialog"
              aria-label="Share table link"
              style={{ top: coords.top, left: coords.left, width: 276 }}
              className="fixed z-[90] overflow-hidden rounded-2xl border border-white/14 bg-[#141418]/95 p-3 shadow-[0_24px_64px_-16px_rgba(0,0,0,0.92)] backdrop-blur-xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-2">
                <div className="min-w-0">
                  <p className="hud-label text-emerald-300/90">Quick Share</p>
                  <p className="mt-0.5 truncate font-display text-xs font-semibold text-zinc-100">
                    {game.emoji} {game.shortName} · {potUsd} pot
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close share menu"
                  className="cursor-pointer rounded-lg p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-2.5 grid gap-1.5">
                <a
                  href={fbHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    playSfx("click");
                    setOpen(false);
                  }}
                  className="flex h-9 items-center gap-2.5 rounded-xl border border-[#1877F2]/35 bg-[#1877F2]/12 px-3 font-display text-xs font-semibold text-sky-100 transition hover:border-[#1877F2]/70 hover:bg-[#1877F2]/22"
                >
                  <FacebookIcon className="h-4 w-4 text-[#4ea1ff]" />
                  <span>Share on Facebook</span>
                </a>

                <button
                  type="button"
                  onClick={() => void handleInstagram()}
                  className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl border border-pink-400/35 bg-gradient-to-r from-fuchsia-500/14 via-pink-500/14 to-amber-500/14 px-3 text-left font-display text-xs font-semibold text-pink-100 transition hover:border-pink-300/70 hover:from-fuchsia-500/24 hover:via-pink-500/24 hover:to-amber-500/24"
                >
                  {copiedMode === "ig-caption" ? (
                    <CheckIcon className="h-4 w-4 text-emerald-300" />
                  ) : (
                    <InstagramIcon className="h-4 w-4 text-pink-300" />
                  )}
                  <span>
                    {copiedMode === "ig-caption" ? "Copied for Instagram!" : "Share on Instagram"}
                  </span>
                </button>

                {igCopiedNotice ? (
                  <div className="rounded-xl border border-pink-400/25 bg-pink-500/[0.08] px-2.5 py-2 text-[11px] text-pink-100">
                    <p className="leading-snug text-pink-100/90">
                      Copied! Paste into an IG DM or Story link sticker.
                    </p>
                    <a
                      href={INSTAGRAM_DIRECT_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setOpen(false)}
                      className="mt-1.5 inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-white underline decoration-pink-300/60 underline-offset-2 hover:text-pink-200"
                    >
                      Open Instagram DMs ↗
                    </a>
                  </div>
                ) : null}

                <a
                  href={xHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    playSfx("click");
                    setOpen(false);
                  }}
                  className="flex h-9 items-center gap-2.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 font-display text-xs font-semibold text-zinc-100 transition hover:border-white/35 hover:bg-white/[0.12]"
                >
                  <XSocialIcon className="h-3.5 w-3.5 text-white" />
                  <span>Share on X</span>
                </a>

                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 text-left font-display text-xs font-semibold text-emerald-100 transition hover:border-emerald-300/60 hover:bg-emerald-500/20"
                >
                  {copiedMode === "url" ? (
                    <CheckIcon className="h-3.5 w-3.5 text-emerald-300" />
                  ) : (
                    <CopyIcon className="h-3.5 w-3.5 text-emerald-300" />
                  )}
                  <span>{copiedMode === "url" ? "Invite Link Copied!" : "Copy Table Link"}</span>
                </button>

                {canNativeShare ? (
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 text-left font-display text-xs font-semibold text-amber-100 transition hover:border-amber-300/60 hover:bg-amber-400/20"
                  >
                    <ShareIcon className="h-3.5 w-3.5 text-amber-300" />
                    <span>More Apps…</span>
                  </button>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
