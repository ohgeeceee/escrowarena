# Escrow Arena — Agent & Development System

This folder defines the practical build system for `escrowarena.com` on this VPS.

## Goals
- Ship changes fast **without** risking escrow/ledger/fairness correctness.
- Keep production simple: Caddy + one Node service (`server.ts`: Next + Socket.IO + pg-boss) + local Postgres 16.
- Make every change auditable, test-gated, and deployable/rollbackable.

## Roles (use as focused OpenCode subagents / work sessions)

| Role | Owns | Hard rules |
|---|---|---|
| **Orchestrator / Tech Lead** | plan, slice, merge gate | No merge/deploy without typecheck+tests+health check. Money-path changes require Integrity review. |
| **Product-Feature Agent** | `src/app`, `src/components`, non-critical `src/server` | Follow existing patterns (server-authoritative, Zod validation, no client-trusted money/state). |
| **Game/Ledger Integrity Agent** | `src/server/game-service.ts`, `ledger.ts`, `table-service.ts`, `jobs.ts`, `fairness.ts`, Prisma money schema | Preserve invariants/idempotency/race-safety. Add/extend vitest for every behavior change. Never weaken checks. |
| **Frontend/UX Agent** | pages, layout, SEO, mobile, conversion | Do not break commit–reveal flow, realtime updates, or auth/role gates. |
| **Ops/Release Agent** | `ops/`, systemd, Caddy, backups, deploys | Scripted changes only; backup before migrate; verify `/api/health` after restart. No ad-hoc prod edits. |
| **QA/Regression Agent** | tests, smoke checks | Run `npm run typecheck && npm test`; for money-path/race changes also run `RACE_RUNS=25 npm test` (or targeted suites). Manual 2-browser table smoke for gameplay changes. |
| **Support/Ops Triage Agent** | `src/server/support-agent.ts`, bot, alerts | Read-scoped; secrets redacted; never expose PII/secrets in logs/messages. |

## Golden invariants (never break)
- Server-authoritative game state; clients never decide outcomes or balances.
- Double-entry ledger balances to zero; wallets never negative; locked funds == held escrows (see `src/server/invariants.ts`).
- Commit–reveal binds move+nonce+user; reveal/settlement idempotent; timeouts/refunds/payouts are race-safe.
- DB changes go through Prisma migrations; back up before risky migrations.
- Secrets stay in env files (never committed); `/api/*` authz/role checks enforced server-side.

## Standard workflow
1. **Pick a task** and define acceptance criteria + risk (money-path? schema? realtime?).
2. **Branch/worktree**: `git checkout -b feat/<slug>` (or worktree for parallel agents).
3. **Implement** with the matching role. Keep diffs small and consistent with existing code.
4. **Gate locally/CI**:
   - `npm run typecheck`
   - `npm test`
   - `npm run build` (CI)
   - money-path: targeted race tests + manual 2-browser play.
5. **PR to `main`** (CI must pass). Money-path/schema changes get Integrity review.
6. **Deploy** via `sudo /opt/wager-arena/ops/deploy.sh` (backup → test/build → migrate → restart → health check).
7. **Verify**: `/api/health`, key user flow, `journalctl -u wager-arena -n 100`.

## Environments
- **Prod:** `/opt/wager-arena` on this VPS, domain `https://escrowarena.com`, service `wager-arena`.
- **Local dev:** `npm run db:dev` (embedded PG) or Docker Postgres, then `npm run dev`.
- **Staging (optional):** separate checkout + systemd service + port + DB on same VPS (or Docker compose).

## Key commands
```bash
npm run typecheck
npm test
RACE_RUNS=25 npm test               # stress join/race paths
npm run build
/usr/local/sbin/wager-arena-backup  # DB backup (also runs nightly via cron)
/opt/wager-arena/ops/smoke-check.sh # read-only prod smoke check
sudo /opt/wager-arena/ops/deploy.sh # safe deploy
```

## Definition of done
- [ ] Acceptance criteria met
- [ ] Typecheck + tests pass (and race/manual smoke when relevant)
- [ ] No secrets/PII leaked; authz preserved
- [ ] Migration included (if schema changed) + backup noted
- [ ] Rollback path understood (previous release / DB backup)