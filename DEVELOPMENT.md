# Escrow Arena Development System

This project is the production codebase for **https://escrowarena.com** (1v1 escrow wagering arena).

## Stack (keep simple)
- **Web/API:** Next.js 16 (App Router) + TypeScript, custom `server.ts`
- **Realtime:** Socket.IO (same HTTP server) + Postgres `LISTEN/NOTIFY`
- **Worker:** pg-boss (timeouts/settlement sweeps) in the same service
- **DB:** PostgreSQL 16 + Prisma
- **Proxy:** Caddy (TLS, reverse proxy, security headers)
- **Host:** single Ubuntu VPS (systemd services)

## Local development
```bash
npm install
cp .env.example .env
npm run db:dev        # embedded Postgres (no Docker) OR: npm run db:up
npm run db:setup      # prisma generate + migrate deploy + seed demo users (non-prod)
npm run dev           # http://localhost:3000 (Next + Socket.IO + jobs)
```
Useful commands:
```bash
npm run typecheck
npm test
RACE_RUNS=25 npm test
npm run build
```

## Repo / branch workflow
- `main` = production-ready. `dev` / `feat/*` / `fix/*` for work.
- Never commit secrets (`.env` is ignored). Keep `.env.example` updated for non-secret config.
- Prefer small PRs. Money-path/schema changes require Game/Ledger Integrity review (see `docs/agents/`).

## CI (GitHub Actions)
`.github/workflows/ci.yml` runs on push/PR: `npm ci` → `typecheck` → `test` (self-contained embedded PG) → `build`.
Merges should be blocked on red CI.

## Production deploy (this VPS)
Production runs from `/opt/wager-arena` as `wager-arena.service`.

```bash
/opt/wager-arena/ops/smoke-check.sh        # read-only health
sudo /opt/wager-arena/ops/deploy.sh         # backup + tests/build + migrate + restart + health
```
`deploy.sh` is the safe path: pulls `main` (unless `--no-pull`), installs, typechecks/tests/builds, backs up DB, runs `prisma migrate deploy`, restarts service, and checks `/api/health`.

## Operations
- Backups: `/usr/local/sbin/wager-arena-backup` (nightly cron 03:15 UTC, `/var/backups/wager-arena/*.dump`, 14-day retention).
- Logs: `journalctl -u wager-arena -n 200 --no-pager`
- Health: `https://escrowarena.com/api/health`
- Services: `wager-arena`, `wager-arena-bot`, `caddy`, `postgresql@16-main`

## Agent system
See `docs/agents/README.md` for the recommended role split:
Orchestrator, Product-Feature, Game/Ledger Integrity, Frontend/UX, Ops/Release, QA/Regression, Support/Ops Triage.
Rule of thumb: **one orchestrator + a few focused subagents; money-path changes always gated by tests + integrity review.**