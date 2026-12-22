## Summary
- 

## Risk
- [ ] Low (copy/UI/docs)
- [ ] Medium (API/UI state, non-money)
- [ ] High (money/ledger/escrow/game/settlement/timeout/auth/payment/schema)

## Money-path / integrity checklist (required for High risk)
- [ ] Server remains authoritative (no client-trusted money/outcome)
- [ ] Ledger/invariants preserved (double-entry, no negative balances, locked==held)
- [ ] Idempotency + race-safety considered (retries/concurrent actions/timeouts)
- [ ] Tests added/updated (`tests/`), including race/timeout cases as relevant
- [ ] Game/Ledger Integrity review completed

## Verification
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `RACE_RUNS=25 npm test` (if race-sensitive)
- [ ] Manual smoke (describe):

## Deploy / rollback notes
- Migration? 
- Backup needed? 
- Rollback plan:
