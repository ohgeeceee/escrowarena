---
name: Money-path change
about: Required template for ledger/escrow/game/auth/payment changes
labels: high-risk
---

## Change summary

## Affected areas
- [ ] ledger/wallet balances
- [ ] escrow/hold/release
- [ ] game settlement/fairness
- [ ] timeouts/jobs
- [ ] deposits/withdrawals/admin approvals
- [ ] auth/permissions
- [ ] schema/migration

## Invariant/race analysis
- Double-spend risk:
- Double-settle/refund risk:
- Retry/idempotency:
- Timeout vs late action race:
- Invariant impact:

## Test plan
- [ ] unit/integration tests added
- [ ] `npm test`
- [ ] `RACE_RUNS=25 npm test`
- [ ] manual 2-browser smoke

## Deploy plan
- Backup before deploy:
- Migration:
- Rollback:
