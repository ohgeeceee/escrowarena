import type { Metadata } from "next";
import Link from "next/link";
import MuteToggle from "@/components/arena/MuteToggle";
import {
  ArrowLeftIcon,
  BrandMark,
  CheckIcon,
  GameGlyph,
  ShieldCheckIcon,
  ShieldLockIcon,
  TrophyIcon,
} from "@/components/arena/icons";
import { isAppError } from "@/lib/errors";
import { formatMoveLabel, formatOutcomeBadge, getGameDef } from "@/lib/games";
import { formatUsd } from "@/lib/money";
import { getVerification } from "@/server/game-service";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tableId: string }>;
}): Promise<Metadata> {
  const { tableId } = await params;
  const fallbackTitle = "Escrow Arena — Provably Fair Verification";
  const fallbackDesc =
    "Verify commit–reveal moves, server seeds, and double-entry escrow settlement on Escrow Arena.";

  try {
    const record = await getVerification(tableId);
    const { table, match, host, opponent } = record;
    const gameDef = getGameDef(table.gameType);
    const bestOf = table.format === "BO3" ? 3 : 1;

    if (match.endReason === "VOID") {
      const title = `Escrow Arena — Void Match on ${gameDef.name} (Provably Fair)`;
      const description = `${host.displayName} vs ${opponent?.displayName ?? "Opponent"} (Best of ${bestOf}) · Both stakes refunded. Verify seeds and moves.`;
      return {
        title,
        description,
        openGraph: {
          title,
          description,
          type: "website",
          siteName: "Escrow Arena",
          url: `/verify/${table.id}`,
        },
        twitter: {
          card: "summary_large_image",
          title,
          description,
        },
      };
    }

    const winnerName =
      match.winnerId === host.id
        ? host.displayName
        : (opponent?.displayName ?? "Winner");
    const loserName =
      match.winnerId === host.id
        ? (opponent?.displayName ?? "Opponent")
        : host.displayName;
    const payout = formatUsd(match.payoutCents);
    const title = `Escrow Arena — Won ${payout} on ${gameDef.name} (Provably Fair)`;
    const description = `${winnerName} defeated ${loserName} (${match.hostScore}–${match.opponentScore}) in ${gameDef.name} (Best of ${bestOf}). Verify seeds, commit hashes, and escrow payout.`;

    return {
      title,
      description,
      openGraph: {
        title,
        description,
        type: "website",
        siteName: "Escrow Arena",
        url: `/verify/${table.id}`,
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
      },
    };
  } catch {
    return {
      title: fallbackTitle,
      description: fallbackDesc,
      openGraph: {
        title: fallbackTitle,
        description: fallbackDesc,
        type: "website",
        siteName: "Escrow Arena",
      },
      twitter: {
        card: "summary",
        title: fallbackTitle,
        description: fallbackDesc,
      },
    };
  }
}

type Verification = Awaited<ReturnType<typeof getVerification>>;

const card = "glass-panel-soft rounded-2xl p-5";
const mono = "break-all font-mono text-[11px] leading-relaxed text-zinc-300";

function signedUsd(cents: bigint): string {
  return cents > 0n ? `+${formatUsd(cents)}` : formatUsd(cents);
}

function CommitBadge({ valid }: { valid: boolean | null }) {
  if (valid === null) {
    return (
      <span className="inline-flex items-center rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-zinc-500">
        not revealed
      </span>
    );
  }
  return valid ? (
    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-emerald-300">
      <CheckIcon className="h-2.5 w-2.5" />
      hash verified
    </span>
  ) : (
    <span className="inline-flex items-center rounded-md border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-rose-300">
      hash mismatch
    </span>
  );
}

function roundTone(state: string): string {
  if (state === "REVEALED") return "border-white/10 bg-white/[0.04] text-zinc-300";
  if (state === "VOID" || state === "TIMED_OUT")
    return "border-amber-400/30 bg-amber-400/10 text-amber-200";
  return "border-emerald-400/30 bg-emerald-500/10 text-emerald-300";
}

export default async function VerifyPage({ params }: { params: Promise<{ tableId: string }> }) {
  const { tableId } = await params;

  let record: Verification | null = null;
  let error: { code: string; message: string } | null = null;
  try {
    record = await getVerification(tableId);
  } catch (e) {
    error = isAppError(e)
      ? { code: e.code, message: e.message }
      : { code: "INTERNAL", message: e instanceof Error ? e.message : String(e) };
  }

  if (!record) {
    const friendly =
      error?.code === "MATCH_NOT_FINAL"
        ? "This match has not finished yet. The server seed stays secret until the match settles or is voided."
        : error?.code === "TABLE_NOT_FOUND"
          ? "No table exists with that id."
          : (error?.message ?? "Unable to load this fairness record.");
    return (
      <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
        <div className="mb-8 flex items-center justify-between gap-2.5">
          <Link
            href="/"
            className="group flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
          >
            <BrandMark className="h-8 w-8 transition-transform duration-300 group-hover:rotate-45" />
            <span className="font-display text-sm font-bold uppercase tracking-[0.16em] text-zinc-100">
              Wager<span className="text-emerald-400">Arena</span>
            </span>
          </Link>
          <MuteToggle />
        </div>

        <section className="glass-panel rounded-[24px] px-6 py-7">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-amber-400/35 bg-amber-400/10 text-amber-300">
            <ShieldLockIcon className="h-5 w-5" />
          </span>
          <p className="hud-label mt-4 text-amber-300/90">
            Fairness record unavailable{error ? ` · ${error.code}` : ""}
          </p>
          <h1 className="mt-2 font-display text-xl font-bold text-white">Not ready to verify yet</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-300">{friendly}</p>
          <p className="mt-3 break-all rounded-xl border border-white/[0.06] bg-black/30 px-3 py-2 font-mono text-[11px] text-zinc-500">
            {tableId}
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <Link
              href={`/tables/${tableId}`}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-4 font-display text-sm font-bold text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
            >
              <ArrowLeftIcon className="h-4 w-4" />
              Back to table
            </Link>
            <Link
              href="/"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-200 transition hover:border-emerald-300/60 hover:bg-emerald-500/20"
            >
              Lobby
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const { table, match, rounds, transactions, host, opponent } = record;
  const gameDef = getGameDef(table.gameType);
  const nameOf = (id: string | null | undefined): string => {
    if (!id) return "—";
    if (id === host.id) return host.displayName;
    if (id === opponent?.id) return opponent.displayName;
    return id.slice(0, 8);
  };
  const refundedCents = transactions
    .filter((tx) => tx.idempotencyKey === `void:${match.id}`)
    .flatMap((tx) => tx.entries)
    .filter((entry) => entry.account === "USER_AVAILABLE")
    .reduce((sum, entry) => sum + entry.amountCents, 0n);

  const voided = match.endReason === "VOID";
  const outcome = voided
    ? `Void — both stakes refunded (${formatUsd(refundedCents)})`
    : match.endReason === "FORFEIT"
      ? `${nameOf(match.winnerId)} won by forfeit`
      : `${nameOf(match.winnerId)} won`;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
      {/* top bar */}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-2.5">
        <Link
          href="/"
          className="group flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
        >
          <BrandMark className="h-8 w-8 transition-transform duration-300 group-hover:rotate-45 sm:h-9 sm:w-9" />
          <span className="font-display text-sm font-bold uppercase tracking-[0.16em] text-zinc-100">
            Wager<span className="text-emerald-400">Arena</span>
          </span>
        </Link>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <MuteToggle />
          <Link
            href={`/tables/${table.id}`}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300 transition hover:border-white/25 hover:text-white"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            Table
          </Link>
        </div>
      </div>

      {/* header */}
      <header className="mb-6">
        <p className="hud-label inline-flex items-center gap-2 text-emerald-300/85">
          <ShieldCheckIcon className="h-3.5 w-3.5" />
          Fairness record
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
          {host.displayName}
          {opponent ? (
            <>
              <span className="mx-2 text-zinc-600">vs</span>
              {opponent.displayName}
            </>
          ) : null}
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300">
            <GameGlyph game={table.gameType} className="h-3.5 w-3.5 text-emerald-300" />
            {gameDef.name}
          </span>
          <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300">
            Best of {table.format === "BO3" ? 3 : 1}
          </span>
          <span className="mono-tabular rounded-lg border border-amber-400/25 bg-amber-400/[0.07] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-200/90">
            {formatUsd(table.wagerCents)} each
          </span>
        </div>

        {/* outcome banner */}
        <div
          className={`mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-4 py-4 sm:px-5 ${
            voided
              ? "border-amber-400/35 bg-[linear-gradient(180deg,rgba(245,158,11,0.12),rgba(245,158,11,0.03))]"
              : "border-emerald-400/35 bg-[linear-gradient(180deg,rgba(16,185,129,0.12),rgba(16,185,129,0.03))]"
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${
                voided
                  ? "border-amber-400/40 bg-amber-400/10 text-amber-300"
                  : "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {voided ? <ShieldCheckIcon className="h-5 w-5" /> : <TrophyIcon className="h-5 w-5" />}
            </span>
            <div className="min-w-0">
              <p className="hud-label">
                {voided
                  ? "Refunded"
                  : match.endReason === "FORFEIT"
                    ? "Forfeit"
                    : "Final result"}
              </p>
              <p
                className={`mt-1 font-display text-lg font-bold sm:text-xl ${
                  voided ? "text-amber-100" : "text-emerald-100"
                }`}
              >
                {outcome}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 font-mono text-xs text-zinc-400">
            <span className="max-w-[120px] truncate text-zinc-300">{host.displayName}</span>
            <span className="mono-tabular rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-lg font-bold text-white">
              {match.hostScore} – {match.opponentScore}
            </span>
            <span className="max-w-[120px] truncate text-zinc-300">
              {opponent?.displayName ?? "—"}
            </span>
          </div>
        </div>

        <p className="mt-3 break-all font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
          table {table.id} · match {match.id}
        </p>
      </header>

      {/* money summary */}
      <section className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className={`${card} border-amber-400/20`}>
          <p className="hud-label text-amber-300/80">Escrow pot</p>
          <p className="mono-tabular mt-2 text-2xl font-bold text-amber-100">
            {formatUsd(match.potCents)}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
            {formatUsd(table.wagerCents)} × 2 stakes
          </p>
        </div>
        <div className={`${card} border-emerald-400/20`}>
          <p className="hud-label text-emerald-300/80">Winner payout</p>
          <p className="mono-tabular mt-2 text-2xl font-bold text-emerald-300">
            {formatUsd(match.payoutCents)}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
            credited to {nameOf(match.winnerId)}
          </p>
        </div>
        <div className={`${card} border-white/[0.07]`}>
          <p className="hud-label">Platform rake</p>
          <p className="mono-tabular mt-2 text-2xl font-bold text-zinc-200">
            {formatUsd(match.rakeCents)}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
            pot − rake = payout
          </p>
        </div>
      </section>

      {/* seeds */}
      <section className={`${card} mb-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-zinc-100">Seeds &amp; commitments</h2>
          <CommitBadge valid={table.serverSeedValid} />
        </div>
        <dl className="mt-4 space-y-4 text-sm">
          <div>
            <dt className="hud-label mb-1.5">Server seed (revealed after the match ended)</dt>
            <dd className={`glass-inset rounded-xl px-3 py-2.5 ${mono} text-emerald-100/90`}>
              {table.serverSeed}
            </dd>
          </div>
          <div>
            <dt className="hud-label mb-1.5">
              Published commitment · <span className="text-zinc-400">sha256(serverSeed)</span>
            </dt>
            <dd className={`glass-inset rounded-xl px-3 py-2.5 ${mono} text-amber-100/85`}>
              {table.serverSeedHash}
            </dd>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="hud-label mb-1.5">Host client seed ({host.displayName})</dt>
              <dd className={`glass-inset rounded-xl px-3 py-2.5 ${mono}`}>
                {table.clientSeedHost ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="hud-label mb-1.5">
                Opponent client seed ({opponent?.displayName ?? "—"})
              </dt>
              <dd className={`glass-inset rounded-xl px-3 py-2.5 ${mono}`}>
                {table.clientSeedOpponent ?? "—"}
              </dd>
            </div>
          </div>
        </dl>
        <p className="mt-4 text-xs leading-relaxed text-zinc-400">
          Commit hash: <code className="font-mono text-emerald-200/90">sha256(move:nonce:userId)</code>.{" "}
          {gameDef.usesSeedOutcome ? (
            <>
              Round seed digest:{" "}
              <code className="font-mono text-amber-200/90">
                sha256(serverSeed:clientSeedHost:clientSeedOpponent:roundNumber)
              </code>{" "}
              — {gameDef.fairnessDetails}
            </>
          ) : (
            <>{gameDef.fairnessDetails}</>
          )}
        </p>
      </section>

      {/* rounds */}
      <section className={`${card} mb-4`}>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-zinc-100">Rounds</h2>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
            {rounds.length} played
          </span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                <th className="py-2.5 pr-3 font-medium">#</th>
                <th className="py-2.5 pr-3 font-medium">Status</th>
                <th className="py-2.5 pr-3 font-medium">Host · {host.displayName}</th>
                <th className="py-2.5 pr-3 font-medium">
                  Opponent · {opponent?.displayName ?? "—"}
                </th>
                {gameDef.usesSeedOutcome ? (
                  <th className="py-2.5 pr-3 font-medium">Outcome</th>
                ) : null}
                <th className="py-2.5 font-medium">Round winner</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.045]">
              {rounds.map((round) => (
                <tr key={round.id} className="align-top">
                  <td className="mono-tabular py-3 pr-3 font-mono text-xs text-zinc-300">
                    {String(round.roundNumber).padStart(2, "0")}
                  </td>
                  <td className="py-3 pr-3">
                    <span
                      className={`inline-flex rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.1em] ${roundTone(round.state)}`}
                    >
                      {round.state.toLowerCase().replace("_", " ")}
                    </span>
                  </td>
                  {[round.host, round.opponent].map((player, index) => (
                    <td key={index} className="py-3 pr-3">
                      {player.move ? (
                        <div className="space-y-1">
                          <p className="font-display text-[13px] font-bold tracking-[0.06em] text-zinc-100">
                            {formatMoveLabel(table.gameType, player.move)}
                          </p>
                          <p className="break-all font-mono text-[10px] leading-relaxed text-zinc-500">
                            nonce {player.nonce}
                          </p>
                        </div>
                      ) : (
                        <p className="font-mono text-[10px] text-zinc-500">
                          {player.commitHash ? "committed, never revealed" : "did not commit"}
                        </p>
                      )}
                      <div className="mt-1.5">
                        <CommitBadge valid={player.commitValid} />
                      </div>
                      {player.commitHash ? (
                        <p
                          className="mt-1 max-w-[180px] truncate font-mono text-[10px] text-zinc-600"
                          title={player.commitHash}
                        >
                          {player.commitHash}
                        </p>
                      ) : null}
                    </td>
                  ))}
                  {gameDef.usesSeedOutcome ? (
                    <td className="py-3 pr-3">
                      {round.roundOutcome ?? round.coin ? (
                        <span className="rounded-md border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.08em] text-amber-200">
                          {formatOutcomeBadge(table.gameType, round.roundOutcome ?? round.coin)}
                        </span>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                  ) : null}
                  <td className="py-3 text-sm">
                    {round.winnerId ? (
                      <span className="font-medium text-emerald-300">
                        {nameOf(round.winnerId)}
                      </span>
                    ) : round.state === "VOID" ? (
                      <span className="text-amber-300">void (replay)</span>
                    ) : (
                      <span className="text-zinc-500">draw</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* money trail */}
      <section className={`${card} mb-6`}>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-zinc-100">Money trail</h2>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
            {transactions.length} ledger transactions
          </span>
        </div>
        <div className="mt-4 space-y-3">
          {transactions.map((tx) => (
            <div key={tx.id} className="glass-inset rounded-xl p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-mono text-xs font-semibold tracking-[0.08em] text-zinc-100">
                  {tx.type}
                </p>
                <p className="break-all font-mono text-[10px] text-zinc-500">{tx.idempotencyKey}</p>
              </div>
              <ul className="mt-3 space-y-1.5">
                {tx.entries.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 text-sm"
                  >
                    <span className="font-mono text-[11px] text-zinc-300">
                      {entry.account}
                      {entry.userId ? (
                        <span className="text-zinc-500"> · {nameOf(entry.userId)}</span>
                      ) : null}
                    </span>
                    <span
                      className={`mono-tabular font-mono text-xs ${
                        entry.amountCents >= 0n ? "text-emerald-300" : "text-rose-300"
                      }`}
                    >
                      {signedUsd(entry.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
              {tx.metadata ? (
                <p className="mt-3 break-all rounded-lg border border-white/[0.05] bg-black/30 px-2.5 py-1.5 font-mono text-[10px] text-zinc-500">
                  {JSON.stringify(tx.metadata)}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      <p className="px-1 font-mono text-[10px] uppercase leading-relaxed tracking-[0.14em] text-zinc-600">
        Everything on this page can be recomputed from the seeds, moves, and nonces above. API:{" "}
        <code className="text-zinc-400">GET /api/tables/{table.id}/verify</code>
      </p>
    </main>
  );
}
