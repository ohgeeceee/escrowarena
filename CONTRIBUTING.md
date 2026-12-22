# Contributing / Build Workflow (Escrow Arena)

## Before you start
- Read `DEVELOPMENT.md` and `docs/agents/README.md`.
- Use `docs/agents/TASK_TEMPLATE.md` to define scope, risk, and gates.

## Branching
- `main` = production-ready.
- Create feature branches: `feat/<slug>`, `fix/<slug>`, `chore/<slug>`.
- For parallel agent work, use a worktree: `sudo /opt/wager-arena/ops/new-worktree.sh feat/<slug>`.

## Required gates (before PR/merge)
```bash
npm run typecheck
npm test
npm run build
```
For race/money-path changes also run:
```bash
RACE_RUNS=25 npm test
```

## High-risk changes (require Integrity review)
Any change touching ledger/escrow/balances, settlement/fairness, timeouts/jobs, deposits/withdrawals/admin approvals, auth/permissions, or money schema/migrations.
See `docs/agents/GAME_LEDGER_INTEGRITY.md` and use the PR checklist.

## PRs
- Use the PR template.
- Include verification evidence (commands run) and rollback notes for schema/ops changes.
- CI must pass (`.github/workflows/ci.yml`).

## Deploy
Production deploy is scripted:
```bash
sudo /opt/wager-arena/ops/preflight.sh
sudo /opt/wager-arena/ops/deploy.sh
```
Never commit `.env` or secrets. Never make clients authoritative for money/game outcomes.
