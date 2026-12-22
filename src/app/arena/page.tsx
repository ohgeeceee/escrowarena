import type { Metadata } from "next";
import DemoArena from "@/components/arena/DemoArena";
import type { ArenaFormat, ArenaGameType } from "@/lib/arena/types";
import { isGameType } from "@/lib/games";

export const metadata: Metadata = {
  title: "Demo Arena — Play vs. Bot",
  description:
    "Local Play vs. Bot demo of the Wager Arena: animated RPS duel, 3D coin flip, provably fair drawer, zero backend required.",
};

export const dynamic = "force-dynamic";

function first(raw: string | string[] | undefined): string {
  return (Array.isArray(raw) ? raw[0] : raw)?.trim().toUpperCase() ?? "";
}

/**
 * /arena — local demo arena.
 * `searchParams` is a Promise in Next.js 16; await it before reading `?game=` / `?format=`.
 */
export default async function ArenaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = await searchParams;
  const rawGame = first(resolved.game);
  const game: ArenaGameType = isGameType(rawGame) ? rawGame : "RPS";
  const format: ArenaFormat = first(resolved.format) === "BO3" ? "BO3" : "BO1";

  return <DemoArena initialGame={game} initialFormat={format} />;
}
