# Orchestrator / Tech Lead Playbook

## Mission
Coordinate small, safe, parallel workstreams that move `escrowarena.com` forward.

## How to run work
- **Default:** 1 orchestrator + 1-3 focused subagents max (this VPS also hosts prod).
- Use **separate git branches/worktrees** per task. Never have two agents editing the same money-path file blindly.
- Sequence money-path work; parallelize independent UI/docs/ops tasks.

## Task intake checklist
1. What user-visible outcome is required?
2. Risk class: `low (copy/UI) | medium (API/UI state) | high (money/game/auth/schema)`.
3. Files/systems touched.
4. Required gates (tests/race/manual smoke/migration/backup).
5. Rollback plan.

## Routing
- Touches ledger/escrow/game/settlement/timeouts/fairness => **Game/Ledger Integrity Agent** (required reviewer).
- Touches auth/sessions/roles/payments/admin actions => **Integrity + QA** review.
- Touches pages/components only => **Frontend/UX Agent** + typecheck/tests.
- Touches deploy/systemd/caddy/db ops => **Ops/Release Agent** with smoke check.

## Merge/deploy gate (must be green)
- `npm run typecheck`
- `npm test`
- `npm run build` (for release)
- Relevant manual smoke (see QA playbook)
- Schema change: migration committed + DB backup taken before deploy

## Release checklist
1. Confirm `main` is clean and CI-green.
2. `sudo /opt/wager-arena/ops/deploy.sh` (runs backup, tests/build, migrate, restart, health).
3. Verify: `curl -fsS https://escrowarena.com/api/health`, login, lobby load, open/join table smoke (if gameplay touched).
4. Watch logs: `journalctl -u wager-arena -n 200 --no-pager`.
5. If broken: restart previous known-good release / restore DB backup per incident severity.

## Communication format (per task)
- **Plan:** scope + risk + files.
- **Change:** what changed.
- **Verification:** commands run + results.
- **Risks/follow-ups:** anything not covered.