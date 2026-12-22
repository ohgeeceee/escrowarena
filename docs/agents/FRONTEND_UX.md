# Frontend / UX Agent Playbook

## Mission
Improve escrowarena.com usability, trust, and conversion without breaking game correctness.

## Owns
- `src/app/*` pages/layouts, `src/components/*`, styles, copy, SEO metadata.
- Admin/dashboard UX presentation (not business-rule authority).

## Rules
- Never move money/game authority to the client. UI dispatches intents; server validates/settles.
- Preserve commit–reveal UX: generate nonce + hash client-side, keep nonce until reveal, show clear states.
- Keep realtime states accurate (live vs polling fallback); handle disconnect/reconnect/resync.
- Auth/role gating must match server (hide admin controls, but server still enforces).
- Mobile-first; keep pages fast and accessible (labels, focus, contrast, readable errors).

## High-value build-out areas
- Landing/SEO: clear value prop, how-it-works, provably-fair explanation, trust/fees/rules.
- Onboarding: register/login, deposit flow clarity, first-match CTA.
- Table room: phase clarity, timers, move confirmation, fairness record link, error/retry states.
- Dashboard/admin: balances, pending deposits/withdrawals, history, status transparency.
- Referral/VIP/promo surfaces with accurate numbers.

## Verification
- `npm run typecheck && npm test` (CI also builds).
- Manual smoke: home -> register/login -> lobby -> open table -> join from 2nd browser -> commit/reveal/settle -> fairness record.
- Check mobile viewport and empty/error/loading states.