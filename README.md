# Wager Arena — Phase 4: realtime, timeout worker & playable client

A peer-to-peer 1v1 wagering app: a double-entry escrow ledger, a
server-authoritative table lifecycle, commit–reveal rounds for RPS and Coin Flip
(Bo1 / Bo3), rake-aware settlement, timeout forfeits/voids, a public fairness
record for every finished match — and now live play in the browser:

- **Socket.IO room per table.** Every committed `TableEvent` is pushed to
  subscribed browsers as `table:event` (via transactional Postgres
  `LISTEN/NOTIFY`, so rolled-back actions never leak and a separate worker
  process reaches the same sockets).
- **pg-boss timeout worker.** A delayed job is armed at every round deadline
  (and re-armed when the second commit extends it into the reveal phase).
  When it fires, `resolveGameTimeouts()` settles the round; a one-minute cron
  sweep catches anything left over (and expires stale open tables).
- **Playable browser client.** Lobby form to open a table, `/tables/:id` room
  that generates nonces and SHA-256 commit hashes in the browser (Web Crypto),
  keeps the move + nonce in `localStorage` until reveal, shows a live
  countdown, the round table, and a live event feed, and links to the fairness
  record when the match ends.

**Not yet here (Phase 5+):** real authentication/sessions, rate limiting, and
production hardening.

---

## Prerequisites

- Node.js ≥ 20.9 (tested on 26.15.1)
- A PostgreSQL database for normal dev, any one of:
  - Docker: `npm run db:up` (compose file),
  - **No Docker?** `npm run db:dev` boots the embedded PostgreSQL binaries that
    already ship with the dev dependencies, on `localhost:5432` with a
    persistent `.data/pg` directory (Ctrl+C stops it). Must run from a normal,
    non-elevated terminal on Windows.
  - or any Postgres you already run — put its URL in `.env`.
- **No Postgres needed for `npm test`**: the suite boots a throwaway embedded
  PostgreSQL in a temp dir and applies the real migrations to it.

## Quickstart

```bash
npm install
cp .env.example .env          # already present in this checkout

# 1) Database (pick one)
npm run db:up                 # Docker: docker compose up -d db
npm run db:dev                # or: embedded Postgres on :5432 (no Docker)
npm run db:setup              # prisma generate + migrate deploy + seed Alice/Bob/Carol
npm run db:seed               # re-prints the seeded user ids (never resets balances)

# 2) Run the app (custom server = Next + Socket.IO + pg-boss worker)
npm run dev                   # http://localhost:3000
# production: npm run build && npm start

# 3) Tests — self-contained, no Docker, no system Postgres
npm test                      # 54 tests in 10 files

# Hammer the join race harder
RACE_RUNS=25 npm test         # (bash)   |   $env:RACE_RUNS=25; npm test   (PowerShell)
```

> **Windows + elevated shell:** PostgreSQL refuses to start from an elevated
> (Administrator) process — that affects both the embedded test database and
> `npm run db:dev`. From a normal terminal they just work. If your terminal is
> elevated, either open a non-elevated one, or set `TEST_DATABASE_URL` to a
> non-elevated Postgres.

### Playing in the browser

1. Open <http://localhost:3000>. Pick a seeded player ("Playing as") and press
   **Open table**. You land on `/tables/<tableId>`.
2. Open the same URL in a second tab (or another browser) and switch **Acting
   as** to another player, then press **Join**.
3. Both players pick a move and press **Commit**. The browser creates a random
   nonce, computes `sha256(move:nonce:userId)` with Web Crypto, and sends only
   the hash. Wait for the opponent's commit — the phase switches to **Reveal**
   and the countdown jumps to `now + REVEAL_WINDOW_SECONDS`.
4. Press **Reveal**; the round resolves when both have revealed (or the worker
   settles it if someone stalls). Bo3 keeps going until someone has the
   majority. When the match is `COMPLETED`, open the fairness record link.

Identity is dev-only: the browser stores the chosen user id in `localStorage`
and sends it as `x-user-id`; `/api/dev/users` (disabled in production unless
`ALLOW_DEV_AUTH=1`) feeds the picker. The badge in the room header shows
**live** (Socket.IO) or **polling** (plain `next start`/`next dev` without the
custom server, where the page falls back to refetching every 2 s).

## What the tests actually prove

| Suite | Guarantee |
|---|---|
| `tests/join-race.test.ts` | 20 players join one table simultaneously → **exactly 1** wins, 19 get `409 TABLE_UNAVAILABLE`, only the winner is debited, one match + one round created. Repeated `RACE_RUNS` times. |
| `tests/double-spend.test.ts` | One wallet with exactly one wager joins 8 tables at once → at most one succeeds, balance never goes negative, the 7 failed tables roll back to `OPEN` and remain joinable. Also: exact-balance succeeds; one cent short is rejected with the table left intact. |
| `tests/ledger.test.ts` | Postings must balance; overdraw is refused atomically; idempotency key makes posting replay-safe; 10 concurrent debits of 300 against a 1000 balance → exactly 3 succeed. |
| `tests/lifecycle.test.ts` | Create locks funds; host can't join own table or hold two open tables; cancel refunds once (double-cancel is a replay, no double refund); joined tables can't be cancelled; retried join doesn't double-charge; expired tables are refunded by the sweep and become unjoinable. |
| `tests/invariants.test.ts` | After a mixed workload, every invariant holds and total money is conserved. |
| `tests/fairness.test.ts` | Pure primitives: the commit hash is `sha256(move:nonce:userId)` and binds all three inputs; server seed hash commits to the seed; the coin flip is deterministic, uses every seed/round input, and emits both sides; the RPS beats relation + draw rule; COINFLIP opposite-call resolution + same-call void; round-count helpers. |
| `tests/gameplay.test.ts` | Full RPS Bo1 payout and fairness record; Bo3 draws replay without scoring; COINFLIP decided by the derived coin and same-side rounds voided/replayed; every invalid or out-of-turn request leaves state untouched; identical retries replay (commit + reveal, even after the match ended), conflicting ones are rejected; hard deadlines; Bo1 three-draw round cap voids and refunds; all four timeout cases (with deadline boundary); rake at 500 bps, including odd-pot flooring; money is conserved (`wallets + rake = deposits`). |
| `tests/gameplay-race.test.ts` | Simultaneous reveals resolve a round once and create exactly one next round; 6 concurrent duplicate reveals settle exactly once with one payout; concurrent duplicate commits land once per player and open the reveal phase once; 4 concurrent sweepers forfeit a no-show once; a late reveal racing the sweeper is always refused and cannot double-settle. |
| `tests/realtime.test.ts` | A real HTTP server + Socket.IO hub + pg `LISTEN` connection + real gameplay: subscribers to a table room receive every committed event in id order (including two events written in one transaction), unsubscribed sockets receive nothing, rejected/rolled-back actions and conflicting retries emit nothing, and `subscribe` rejects non-UUIDs. |
| `tests/jobs.test.ts` | The timeout job handler is a no-op before the deadline and voids/refunds a due round; a real pg-boss worker started against the test DB automatically voids a no-commit round and forfeits a no-show round after short deadlines, with payouts and refunds matching the ledger rules. |

Invariants checked after operations (`src/server/invariants.ts`, 9 checks):
ledger transactions sum to zero, wallets never negative, global ledger sum is
zero, `lockedCents` equals the sum of `HELD` escrows, open/live tables hold
exactly the expected stakes, a live match's pot equals its `HELD` escrow,
closed tables leave no `HELD` escrow behind, completed matches have no open
round, and a live match has exactly one round awaiting moves.

## Realtime (Socket.IO)

The custom server (`server.ts`, run with `tsx`) wraps Next's request handler in
one `node:http` server and attaches a Socket.IO server on the same port
(default path `/socket.io`, override with `SOCKET_IO_PATH` /
`NEXT_PUBLIC_SOCKET_IO_PATH`).

```
browser ── REST ──► Next routes ──► Prisma tx { state change + TableEvent + pg_notify }
                                                             │ (on COMMIT)
browser ◄─ table:event ◄─ Socket.IO hub ◄─ pg LISTEN 'wager_table_events'
```

- `recordTableEvent(tx, { data })` (`src/server/events.ts`) inserts the
  `TableEvent` and calls `pg_notify('wager_table_events', '<tableId>:<eventId>')`
  **inside the same transaction**. `pg_notify` is transactional: the hub only
  hears about committed events, and rolled-back requests are silent.
- The hub (`src/server/realtime.ts`) keeps one dedicated `pg.Client` in `LISTEN`
  mode, coalesces notifications over a 10 ms debounce (starting from the
  **oldest** pending id so bursts are never skipped), loads rows with
  `id > cursor AND tableId = $1 ORDER BY id`, and emits them to room
  `table:<tableId>` as `table:event` with the shape
  `{ id: string, tableId, type, actorId, payload, createdAt: ISO }`.
- Client → server events: `subscribe` `{ tableId }` (ack `{ ok, tableId }` or
  `{ ok: false, error: "INVALID_TABLE_ID" }`; a socket is in at most one table
  room), `unsubscribe` `{ tableId }`. Optional `auth: { userId }` is accepted
  for future per-user rooms and echoed in `server:hello`.
- If the `LISTEN` connection drops, the hub retries every 2 s and emits
  `server:resync` after reconnecting; clients refetch the authoritative
  `GET /api/tables/:id` snapshot on every `connect`/`server:resync`/event. All
  socket traffic is public data (the same view as `GET /api/tables/:id` — the
  server seed stays hidden until `COMPLETED`).
- Event types: `TABLE_OPENED`, `PLAYER_JOINED`, `TABLE_CANCELLED`,
  `TABLE_EXPIRED`, `MOVE_COMMITTED`, `REVEAL_PHASE_STARTED`, `MOVE_REVEALED`,
  `ROUND_RESOLVED`, `ROUND_STARTED`, `ROUND_TIMED_OUT`, `MATCH_SETTLED`,
  `MATCH_VOIDED`.

## Timeout worker (pg-boss)

`src/server/jobs.ts` starts pg-boss (schema `pgboss` in the same Postgres) from
`src/instrumentation.ts` (so plain `next start`/`next dev` also get it) and/or
from `server.ts`; `startJobs()` is idempotent per process and
`startJobsWithTimeout()` never blocks server readiness if the DB is slow.

- Queue `game-timeout`: one delayed job per round deadline (`startAfter:
  deadlineAt`), sent after the join creates round 1, after the second commit
  moves the deadline into the reveal phase, and after a resolving reveal starts
  the next round. The worker calls `resolveGameTimeouts(now)`; if a job fires
  early (clock skew) it re-arms itself for the deadline.
- Queue `periodic-sweep`: cron `* * * * *` safety net — `resolveGameTimeouts()`
  plus `expireOpenTables()` — so nothing stays stuck for more than a minute even
  if an individual job is lost. One sweep job is also enqueued at worker start,
  so anything that fell due while the server was down is settled immediately
  instead of waiting for the next cron minute.
- Scheduling is best-effort and never fails an API request: before the worker is
  ready (or with `JOBS_ENABLED=0`) `scheduleGameTimeout()` is a no-op, and
  enqueue errors are logged.
- Concurrency is already safe: the sweeper locks the `Table` row and re-checks
  every precondition, so any number of workers/reschedules can run at once.

## Provably fair protocol

All hashes are SHA-256, lowercase hex. `userId` is the acting player's user id.

| What | Formula |
|---|---|
| Move commitment | `sha256("${move}:${nonce}:${userId}")` |
| Server seed commitment | `sha256(serverSeed)` — published at table creation; `serverSeed` itself stays secret until the table is `COMPLETED` |
| Coin flip (COINFLIP only) | first byte of `sha256("${serverSeed}:${clientSeedHost}:${clientSeedOpponent}:${roundNumber}")`; even → `HEADS`, odd → `TAILS` |

- **Commit** sends only `moveHash` (64 hex chars). The server never sees `move`
  or `nonce` until the reveal.
- **Reveal** sends `move` + `nonce`; the server recomputes the hash and rejects
  a mismatch with `INVALID_REVEAL`.
- Commitments are only accepted while the round is open and before
  `deadlineAt`. When the **second** commitment lands, the round enters its
  reveal phase and `deadlineAt` is pushed out to `now + REVEAL_WINDOW_SECONDS`;
  a `REVEAL_PHASE_STARTED` event is recorded. Reveals are refused until both
  hashes are present (`REVEAL_NOT_OPEN`).
- Client seeds: optional `clientSeed` on create/join (1–128 non-whitespace
  chars, else `INVALID_CLIENT_SEED` 400); random 16-byte hex if omitted.
- A player's `nonce` is 8–128 non-whitespace characters, random per move. The
  browser client uses 16 random bytes (32 hex chars).

### Rules

- **RPS** — `ROCK | PAPER | SCISSORS`. Standard beats relation. Equal moves are
  a draw (`Round.state = REVEALED`, `winnerId = null`, no score).
- **COINFLIP** — `HEADS | TAILS`. Same side for both = void round
  (`Round.state = VOID`, no score, replayed); opposite sides → the player whose
  call equals the coin wins the round.
- **Match length** — first to `floor(bestOf / 2) + 1` round wins (Bo1 → 1,
  Bo3 → 2). Draw/void rounds simply start the next round.
- **Round cap** — no endless replay: Bo1 is capped at 3 rounds, Bo3 at 7. If
  nobody has a majority after the cap, the match is **voided** and both stakes
  are refunded.

### Timeouts (sweep: `resolveGameTimeouts(now)`, round `deadlineAt <= now`)

| Commits | Reveals | Outcome | Reason |
|---|---|---|---|
| none | — | void, both refunded | `NO_COMMITS` |
| exactly one | — | non-committer forfeits | `NO_COMMIT` |
| both | exactly one | non-revealer forfeits | `NO_REVEAL` |
| both | none | void, both refunded | `NO_REVEALS` |

The timed-out round becomes `Round.state = TIMED_OUT` with `revealedAt = now`
and `winnerId` set for forfeits (the winner of the forfeit; the round itself
awards no score). A forfeit settles the match with `endReason = FORFEIT`,
`winnerId` = the player who showed up.

### Settlement

- **Settled** (`endReason = SCORE` or `FORFEIT`): `pot = sum(HELD escrows)`
  (= 2 × wager), `rake = floor(pot × PLATFORM_RAKE_BPS / 10000)`,
  `payout = pot − rake`. One `PAYOUT` transaction with
  `idempotencyKey = "settle:<matchId>"`: both `USER_LOCKED` stakes out, winner
  `USER_AVAILABLE +payout`, `PLATFORM_RAKE +rake` (zero postings omitted).
  Winner escrow → `RELEASED`, loser escrow → `FORFEITED`. Table goes
  `IN_PROGRESS → SETTLING → COMPLETED`; `Match.settledAt`, `winnerId`,
  `rakeCents`, `endReason` are set.
- **Void** (`endReason = VOID`: round cap, timeout with no commits, timeout
  with no reveals): one `REFUND` transaction with
  `idempotencyKey = "void:<matchId>"` returning each player's own stake
  (`USER_LOCKED −w`, `USER_AVAILABLE +w`). Both escrows → `REFUNDED`. Match
  gets `voidedAt`, `winnerId = null`, `settledAt = null`, `rakeCents = 0`; the
  house takes nothing.

## API (dev auth)

Acting user comes from the `x-user-id` header (disabled in production unless
`ALLOW_DEV_AUTH=1`). Seeded ids are printed by `npm run db:seed`.

```bash
# Dev user directory for the browser identity picker (dev only)
curl localhost:3000/api/dev/users

# Lobby (filters: gameType, format, minWagerCents, maxWagerCents)
curl "localhost:3000/api/lobby?gameType=RPS&format=BO1"

# Create a table — locks the host's wager immediately. clientSeed is optional.
curl -X POST localhost:3000/api/tables \
  -H "content-type: application/json" -H "x-user-id: <ALICE_ID>" \
  -d '{"gameType":"RPS","format":"BO1","wagerCents":"500","clientSeed":"alice-seed"}'

# Join — exactly one concurrent joiner can win. Body (optional): { "clientSeed": "..." }
curl -X POST localhost:3000/api/tables/<TABLE_ID>/join \
  -H "content-type: application/json" -H "x-user-id: <BOB_ID>" -d '{}'

# Cancel (host, only while OPEN) — refunds immediately
curl -X POST localhost:3000/api/tables/<TABLE_ID>/cancel -H "x-user-id: <ALICE_ID>"

# Live game state (serverSeed redacted until COMPLETED)
curl localhost:3000/api/tables/<TABLE_ID>

# Offline proof: the move hash for ROCK with your nonce
node -e "const c=require('crypto');console.log(c.createHash('sha256').update('ROCK:my-nonce-12345678:<ALICE_ID>').digest('hex'))"

# Commit phase — only the hash leaves your machine (201 new, 200 replay)
curl -X POST localhost:3000/api/tables/<TABLE_ID>/commit \
  -H "content-type: application/json" -H "x-user-id: <ALICE_ID>" \
  -d '{"roundNumber":1,"moveHash":"<64-hex>"}'

# Reveal phase — move + nonce must match your commitment (200)
curl -X POST localhost:3000/api/tables/<TABLE_ID>/reveal \
  -H "content-type: application/json" -H "x-user-id: <ALICE_ID>" \
  -d '{"roundNumber":1,"move":"ROCK","nonce":"my-nonce-12345678"}'

# Fairness record (409 MATCH_NOT_FINAL until the match is settled or voided)
curl localhost:3000/api/tables/<TABLE_ID>/verify
# …or open http://localhost:3000/verify/<TABLE_ID>

# Wallet + latest ledger entries
curl localhost:3000/api/wallet/<ALICE_ID>

# Health
curl localhost:3000/api/health
```

Errors come back as `{ "error": { "code": "TABLE_UNAVAILABLE", "message": "..." } }`.
Gameplay error codes: `NOT_A_PLAYER` 403, `MATCH_NOT_ACTIVE` / `ROUND_CLOSED` /
`ROUND_EXPIRED` / `REVEAL_NOT_OPEN` / `COMMIT_REQUIRED` / `ALREADY_COMMITTED` /
`ALREADY_REVEALED` 409, `ROUND_NOT_FOUND` 404, `INVALID_MOVE_HASH`,
`INVALID_MOVE`, `INVALID_NONCE`, `INVALID_REVEAL`, `VALIDATION_ERROR` 400.

## The fairness record

`GET /api/tables/:id/verify` and the server-rendered `/verify/:tableId` page
only return data once the table is `COMPLETED`. The record contains:

- the revealed `serverSeed` next to the published `serverSeedHash`, with
  `serverSeedValid = (sha256(serverSeed) === serverSeedHash)`;
- both client seeds;
- every round: commit timestamps, commit hashes, revealed move + nonce per
  player, a recomputed `commitValid` boolean (`sha256(move:nonce:userId) ===
  commitHash`), the coin for COINFLIP, state and winner;
- the match result (winner, end reason, scores, pot, rake, payout);
- every ledger transaction on the table with entries and metadata.

Before `COMPLETED`, every public API response (create, join, cancel, lobby,
game state, socket events) redacts `serverSeed` — only the hash is ever
published.

## How the money works

Everything is integer **cents** (`BigInt`). No floats anywhere.

**Chart of accounts** (double-entry, append-only `LedgerEntry`):

| Account | Meaning |
|---|---|
| `USER_AVAILABLE` | spendable balance → `Wallet.balanceCents` |
| `USER_LOCKED` | funds in escrow → `Wallet.lockedCents` |
| `PLATFORM_RAKE` / `PLATFORM_TREASURY` | house accounts, no wallet row |

Every `LedgerTransaction` has entries summing to zero:

```
hold   (create / join):       USER_AVAILABLE −w     USER_LOCKED +w
refund (cancel / expire):     USER_LOCKED −w        USER_AVAILABLE +w
payout (settlement):          USER_LOCKED −pot      USER_AVAILABLE +payout   PLATFORM_RAKE +rake
void   (match void):          USER_LOCKED −w        USER_AVAILABLE +w        (for each player)
```

`Escrow` rows are the per-table, per-player detail record; `Wallet.lockedCents`
must always equal the user's `HELD` escrows (invariant #4).

**Why races can't happen:**

1. **Join linearization** — `UPDATE "Table" SET state='MATCHED', "opponentId"=$me
   WHERE id=$table AND state='OPEN' ... RETURNING id`. One statement. Concurrent
   joiners block on the row lock; after the winner commits, losers re-check
   `state='OPEN'` and match zero rows → `TABLE_UNAVAILABLE`.
2. **Atomic debit** — `wallet.updateMany({ where: { userId, balanceCents: { gte:
   amount } }, data: { balanceCents: { decrement: amount } } })`. The `WHERE`
   clause is the balance check; `count === 0` → `INSUFFICIENT_FUNDS`. Never a
   read-then-write.
3. **One transaction** — claim + debit + ledger + escrow + match all commit or
   roll back together. If the joiner can't pay, the table returns to `OPEN`.
4. **Lock order** — every path locks `Table` then `Match` / `Round` / `Escrow`
   then `Wallet` (wallets in sorted order inside `postTransaction`), so no
   deadlocks.
5. **Gameplay serialization** — every commit, reveal, and timeout sweep runs in
   one `READ COMMITTED` transaction that starts with `SELECT id FROM "Table"
   WHERE id=$1 FOR UPDATE`. All actions for a table therefore serialize; the
   second commit/reveal sees the first, and a sweeper sees whatever reveals
   committed before it took the lock.
6. **Deadline is checked under the lock** — a reveal that acquires the lock
   after `deadlineAt` gets `ROUND_EXPIRED`; a sweeper that acquires it after a
   reveal already resolved the round finds it no longer `AWAITING_MOVES` and
   does nothing.
7. **Double settlement is impossible** — `settle`/`void` first transition the
   table `IN_PROGRESS → SETTLING` with a conditional `updateMany` (`count ===
   1`), and the ledger uses a unique `idempotencyKey` (`settle:<matchId>` /
   `void:<matchId>`). Only one transaction can ever pay out a match.
8. **Database backstops** — `CHECK (balanceCents >= 0)`, non-negative
   `lockedCents`, partial unique index for one `OPEN` table per host, one
   `AWAITING_MOVES` round per match, `CHECK (hostId <> opponentId)`,
   `settled iff winner`, `void exclusive with settled`, `endReason` consistency,
   round number positive, round winner only when `REVEALED`/`TIMED_OUT`.
9. **Events commit with the state** — `TableEvent` rows and their `pg_notify`
   are written in the same transaction as the change they describe, so a
   rolled-back action can never be broadcast.

Timestamps are `timestamptz(3)`, and `src/server/db.ts` pins every pg session
to UTC (`options: "-c timezone=UTC"`). Both matter: Prisma's pg adapter sends
`DateTime` parameters as UTC wall-clock strings without an offset, so without
the pinned session timezone, values get re-interpreted in the server's local
zone and shift by the UTC offset. There is a comment at the spot in `db.ts`.

## Project layout

```
server.ts                            custom Next server: HTTP + Socket.IO + pg-boss
scripts/dev-db.ts                    embedded Postgres for local dev (no Docker)
prisma/
  schema.prisma                      models + enums (source of truth)
  migrations/…                       init, constraints, gameplay DDL
  seed.ts                            alice / bob / carol with $100 paper wallets
src/
  instrumentation.ts                 starts the pg-boss worker on plain next start/dev
  app/
    page.tsx                         lobby: wallets, open tables, create form
    CreateTableForm.tsx              client form: identity picker + POST /api/tables
    tables/[tableId]/page.tsx        playable room (await params → TableRoom)
    tables/[tableId]/TableRoom.tsx   client: Socket.IO + polling, Web Crypto commit, countdown
    verify/[tableId]/page.tsx        public fairness record page
    api/tables/…                     create / join / cancel / get / commit / reveal / verify
    api/dev/users/route.ts           dev identity directory (ALLOW_DEV_AUTH in prod)
    api/lobby, api/wallet/[userId], api/health
  server/
    db.ts                            PrismaClient (Prisma 7 + @prisma/adapter-pg, UTC)
    ledger.ts                        postTransaction(): the only code that touches wallets
    fairness.ts                      pure hashing, coin flip, outcome, round-cap helpers
    table-service.ts                 createTable / joinTable / cancelTable / expireOpenTables / getLobby
    game-service.ts                  submitCommit / revealMove / resolveGameTimeouts / getTableGame / getVerification
    events.ts                        recordTableEvent(): TableEvent insert + pg_notify in one tx
    channels.ts, pg-url.ts           shared constants + Prisma URL → plain pg URL
    realtime.ts                      Socket.IO rooms + pg LISTEN/NOTIFY hub
    jobs.ts                          pg-boss queues, workers, scheduleGameTimeout()
    views.ts                         public views: redacts serverSeed until COMPLETED
    invariants.ts                    checkLedgerInvariants / checkEscrowInvariants / assertInvariants
    config.ts, auth.ts, http.ts
  lib/                               errors, money formatting, validation, client types, identity
  types/domain.ts                    Account, TxType, RoundState, Move, GameType…
tests/
  global-setup.ts                    boots embedded Postgres + `prisma migrate deploy`
  helpers/db.ts, helpers/game.ts, setup-db.ts
  ledger / join-race / double-spend / lifecycle / invariants / fairness / gameplay / gameplay-race / realtime / jobs .test.ts
```

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | custom server in dev mode (`tsx server.ts --dev`): Next + Socket.IO + worker |
| `npm run build` | production Next build |
| `npm start` | custom server in production mode (`tsx server.ts`) |
| `npm run start:next` | plain `next start` (no Socket.IO; page falls back to polling, worker still starts) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | full suite (54 tests, 10 files) against a throwaway embedded Postgres |
| `npm run test:race` | just the join-race suite |
| `npm run db:up` | `docker compose up -d db` |
| `npm run db:dev` | embedded Postgres on `:5432` with persistent `.data/pg` (no Docker) |
| `npm run db:setup` | generate client, apply migrations, seed demo users |
| `npm run db:seed` | (re)seed demo users; never resets existing balances |

## Environment

See `.env.example`. Notable knobs: `DATABASE_URL`, `TEST_DATABASE_URL`
(optional, skip embedded Postgres), `PLATFORM_RAKE_BPS` (0–9999, default 0;
`.env` ships 500 = 5%), `WAGER_MIN_CENTS`, `WAGER_MAX_CENTS`,
`TABLE_TTL_SECONDS`, `MOVE_WINDOW_SECONDS` (commit deadline),
`REVEAL_WINDOW_SECONDS` (deadline extension once both commits are in),
`STARTING_BALANCE_CENTS`, `ALLOW_DEV_AUTH`, `JOBS_ENABLED` (`0` disables the
pg-boss worker), `PORT`, `HOST`, `SOCKET_IO_PATH` /
`NEXT_PUBLIC_SOCKET_IO_PATH`, `RACE_RUNS` (test only).

## Next: Phase 5

1. **Real auth** — sessions/cookies (or OAuth) replacing `x-user-id`, a
   per-user identity endpoint, and socket authentication from the session.
2. **Rate limiting & abuse guards** — per-user/IP limits on create/join/commit/
   reveal and socket subscriptions.
3. **Production hardening** — Redis adapter for multi-instance Socket.IO (or
   sticky sessions), structured logging/metrics, graceful shutdown draining,
   request size limits and security headers.
