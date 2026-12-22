# QA / Regression Agent Playbook

## Mission
Prove changes work and didn't break money/game flows.

## Automated gates
```bash
npm run typecheck
npm test
```
Before release / for high-risk changes:
```bash
RACE_RUNS=25 npm test
npm run build
```

## Targeted suites by risk
- **Ledger/wallet/payments:** `tests/ledger.test.ts tests/double-spend.test.ts tests/invariants.test.ts`
- **Table join/cancel/expiry:** `tests/lifecycle.test.ts tests/join-race.test.ts`
- **Gameplay/fairness/settlement:** `tests/fairness.test.ts tests/gameplay.test.ts tests/gameplay-race.test.ts`
- **Timeouts/worker:** `tests/jobs.test.ts`
- **Realtime:** `tests/realtime.test.ts`

## Manual smoke (prod or staging)
1. `GET /api/health` returns ok/db up.
2. Register/login/logout; session persists.
3. Deposit request create; admin approve/reject path (as admin).
4. Open table (player A) -> join (player B, different session/browser).
5. Commit both moves -> reveal both -> round resolves; Bo3 advances correctly.
6. Timeout path: let a round expire and confirm worker/sweep settles/refunds as expected.
7. Fairness record loads for completed match.
8. Withdrawal request/cancel flow; admin payout/refund path.
9. Chat/support ticket basic send/receive.

## Bug report must include
- exact route/action, user ids/roles, table/match ids
- timestamps and `journalctl -u wager-arena` excerpt
- whether money moved (and ledger/invariant impact)
- reproduction steps + expected vs actual.