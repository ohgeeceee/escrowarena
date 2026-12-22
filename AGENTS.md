<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Escrow Arena agent/dev system (project-specific)

- Read `DEVELOPMENT.md` and `docs/agents/README.md` before making changes.
- Use role playbooks in `docs/agents/` (Orchestrator, Game/Ledger Integrity, Frontend/UX, Ops/Release, QA/Regression).
- **Money-path rule:** any change to ledger/escrow/game settlement/timeouts/fairness/auth/payments requires tests + Game/Ledger Integrity review.
- Required gates: `npm run typecheck` and `npm test` (add `RACE_RUNS=25 npm test` for race-sensitive changes).
- Production deploy is scripted: `sudo /opt/wager-arena/ops/deploy.sh` (backup -> tests/build -> migrate -> restart -> health check).
- Never commit secrets (`.env`), never weaken invariants/idempotency/race-safety, never make the client authoritative for money/game outcomes.
