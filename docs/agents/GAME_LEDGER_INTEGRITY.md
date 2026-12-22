# Game/Ledger Integrity Agent Playbook

## Mission
Protect money correctness, fairness, and race-safety. This is the highest-trust role.

## Owns / reviews
- `src/server/game-service.ts`, `table-service.ts`, `ledger.ts`, `jobs.ts`, `fairness.ts`, `invariants.ts`
- `prisma/schema.prisma` + migrations affecting money/game state
- wallet/payment flows that credit/debit real balances

## Non-negotiables
- **Ledger is double-entry and balanced.** Never create one-sided postings. Use idempotency keys.
- **Wallets never go negative; locked funds match held escrows.** Keep `checkInvariants()` meaningful.
- **Server decides outcomes.** Client sends intents only; validate with Zod; enforce auth/turn/state.
- **Commit–reveal stays binding:** `sha256(move:nonce:userId)` (or existing scheme) must remain verifiable.
- **Idempotent & race-safe:** concurrent joins/reveals/timeouts/cancels must settle exactly once.
- **No silent money creation/destruction.** Rake/refunds/payouts must conserve total money.

## Required verification for money-path changes
```bash
npm run typecheck
npm test
RACE_RUNS=25 npm test   # especially for join/reveal/timeout races
```
Also run targeted suites while iterating:
- `tests/ledger.test.ts`, `tests/invariants.test.ts`, `tests/double-spend.test.ts`
- `tests/join-race.test.ts`, `tests/gameplay.test.ts`, `tests/gameplay-race.test.ts`, `tests/jobs.test.ts`

## Change patterns
- Add a failing test for the bug/race before fixing.
- Prefer DB transactions + row locking/unique constraints over in-memory guards.
- Keep state transitions explicit and reject invalid/out-of-turn actions with no side effects.
- When adding game types/modes, update: domain types, game catalog/validation, fairness eval, settlement, UI, tests, and fairness record.

## Review checklist
- [ ] Can this double-spend, double-settle, or double-refund under concurrency?
- [ ] Are retries/idempotency keys safe?
- [ ] Do timeouts race safely with late user actions?
- [ ] Are all amounts in integer cents (bigint) and validated?
- [ ] Do invariants still hold after the new flow? 
- [ ] Migration/backfill safe for existing rows?