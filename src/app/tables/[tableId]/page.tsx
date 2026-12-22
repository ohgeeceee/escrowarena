import type { Metadata } from "next";
import { getGameDef } from "@/lib/games";
import { formatUsd } from "@/lib/money";
import { isUuid } from "@/lib/validate";
import { prisma } from "@/server/db";
import TableRoom from "./TableRoom";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ tableId: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tableId } = await params;
  const fallback: Metadata = {
    title: "Live 1v1 Table — Wager Arena",
    description: "Join a provably fair 1v1 escrow match on Wager Arena.",
    openGraph: {
      title: "Live 1v1 Table — Wager Arena",
      description: "Join a provably fair 1v1 escrow match on Wager Arena.",
      type: "website",
    },
    twitter: {
      card: "summary",
      title: "Live 1v1 Table — Wager Arena",
      description: "Join a provably fair 1v1 escrow match on Wager Arena.",
    },
  };

  if (!isUuid(tableId)) return fallback;

  try {
    const table = await prisma.table.findUnique({
      where: { id: tableId },
      select: {
        id: true,
        gameType: true,
        format: true,
        wagerCents: true,
        state: true,
        host: { select: { displayName: true } },
        opponent: { select: { displayName: true } },
        match: { select: { hostScore: true, opponentScore: true } },
      },
    });
    if (!table) return fallback;

    const game = getGameDef(table.gameType);
    const wager = formatUsd(table.wagerCents);
    const pot = formatUsd(table.wagerCents * 2n);
    const bestOf = table.format === "BO3" ? 3 : 1;
    const hostName = table.host.displayName;
    const oppName = table.opponent?.displayName ?? "Challenger";

    let title: string;
    let description: string;

    if (table.state === "OPEN") {
      title = `Join ${hostName}'s ${wager} ${game.name} Table (${pot} Pot) — Wager Arena`;
      description = `${hostName} staked ${wager} on ${game.name} (Best of ${bestOf}) for a ${pot} escrow pot. Step up and take the open seat — provably fair commit–reveal.`;
    } else if (table.state === "IN_PROGRESS") {
      title = `${hostName} vs ${oppName} · ${pot} ${game.name} Match — Wager Arena`;
      description = `Watch ${hostName} vs ${oppName} play ${game.name} (Best of ${bestOf}) live for a ${pot} escrow pot on Wager Arena.`;
    } else if (table.state === "COMPLETED") {
      const score = table.match ? ` (${table.match.hostScore}–${table.match.opponentScore})` : "";
      title = `${hostName} vs ${oppName}${score} · ${game.name} Result — Wager Arena`;
      description = `Settled ${game.name} match (${pot} pot) with a recomputable provably fair commit–reveal record on Wager Arena.`;
    } else {
      title = `${game.name} Table — Wager Arena`;
      description = `${game.name} (${wager} stake) on Wager Arena.`;
    }

    return {
      title,
      description,
      openGraph: {
        title,
        description,
        type: "website",
        siteName: "Wager Arena",
      },
      twitter: {
        card: "summary",
        title,
        description,
      },
    };
  } catch {
    return fallback;
  }
}

export default async function TablePage({ params }: Props) {
  const { tableId } = await params;
  return <TableRoom tableId={tableId} />;
}
