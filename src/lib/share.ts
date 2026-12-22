import { getGameDef } from "@/lib/games";
import { formatUsd } from "@/lib/money";
import type { GameType } from "@/types/domain";

export type TableShareContext = {
  tableId: string;
  gameType: GameType | string;
  format: "BO1" | "BO3";
  wagerCents: string | bigint;
  hostName?: string | null;
  opponentName?: string | null;
  state?: string;
  hostScore?: number | null;
  opponentScore?: number | null;
  isHost?: boolean;
};

export type TableShareCopy = {
  title: string;
  text: string;
  captionWithUrl: string;
  url: string;
};

const FALLBACK_ORIGIN = "https://escrowarena.com";

function toBigIntCents(value: string | bigint): bigint {
  try {
    return typeof value === "bigint" ? value : BigInt(value);
  } catch {
    return 0n;
  }
}

export function buildTableShareUrl(tableId: string, origin?: string | null): string {
  const base = (origin?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || FALLBACK_ORIGIN).replace(/\/+$/, "");
  return `${base}/tables/${encodeURIComponent(tableId)}`;
}

export function buildTableShareCopy(ctx: TableShareContext, origin?: string | null): TableShareCopy {
  const game = getGameDef(ctx.gameType);
  const wagerBig = toBigIntCents(ctx.wagerCents);
  const potBig = wagerBig * 2n;
  const wager = formatUsd(wagerBig);
  const pot = formatUsd(potBig);
  const bestOf = ctx.format === "BO3" ? 3 : 1;
  const hostName = ctx.hostName?.trim() || "A player";
  const opponentName = ctx.opponentName?.trim() || "Challenger";
  const url = buildTableShareUrl(ctx.tableId, origin);

  let title: string;
  let text: string;

  if (ctx.state === "IN_PROGRESS") {
    title = `${hostName} vs ${opponentName} · ${game.name} (${pot} Pot)`;
    text = `${game.emoji} Live ${pot} ${game.name} (Best of ${bestOf}) duel: ${hostName} vs ${opponentName} on Wager Arena! Watch live:`;
  } else if (ctx.state === "COMPLETED") {
    const scorePart =
      typeof ctx.hostScore === "number" && typeof ctx.opponentScore === "number"
        ? ` (${ctx.hostScore}–${ctx.opponentScore})`
        : "";
    title = `${hostName} vs ${opponentName}${scorePart} · ${game.name}`;
    text = `${game.emoji} Match result: ${hostName} vs ${opponentName}${scorePart} in ${game.name} for a ${pot} pot on Wager Arena! Verify the provably fair match:`;
  } else if (ctx.isHost) {
    title = `Join my ${wager} ${game.name} table (${pot} Pot)`;
    text = `${game.emoji} I just staked ${wager} on ${game.name} (Best of ${bestOf}) — ${pot} pot! Think you can beat me? Take the open seat on Wager Arena:`;
  } else {
    title = `Join ${hostName}'s ${wager} ${game.name} table (${pot} Pot)`;
    text = `${game.emoji} ${hostName} staked ${wager} on ${game.name} (Best of ${bestOf}) — ${pot} pot! Step up and take the open seat on Wager Arena:`;
  }

  return {
    title,
    text,
    captionWithUrl: `${text} ${url}`,
    url,
  };
}

/** Official X (formerly Twitter) web composer intent URL. */
export function buildXShareUrl(url: string, text: string): string {
  const params = new URLSearchParams({
    text,
    url,
  });
  return `https://x.com/intent/tweet?${params.toString()}`;
}

/** Official Facebook web share dialog URL (pulls OpenGraph preview from `u` + optional quote). */
export function buildFacebookShareUrl(url: string, quote?: string): string {
  const params = new URLSearchParams({ u: url });
  if (quote?.trim()) {
    params.set("quote", quote.trim());
  }
  return `https://www.facebook.com/sharer/sharer.php?${params.toString()}`;
}

/**
 * Instagram has no public web URL share intent, so we provide a fast
 * clipboard-copy + Instagram Direct launch workflow.
 */
export const INSTAGRAM_DIRECT_URL = "https://www.instagram.com/direct/inbox/";

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
