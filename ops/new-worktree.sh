#!/usr/bin/env bash
set -euo pipefail
# Create a git worktree for agent/feature work.
# Usage: ops/new-worktree.sh feat/my-change [base]
APP_DIR="${APP_DIR:-/opt/wager-arena}"
WT_ROOT="${WT_ROOT:-/srv/worktrees/escrowarena}"
NAME="${1:-}"
BASE="${2:-main}"
if [ -z "$NAME" ]; then echo "usage: $0 <branch-name> [base]" >&2; exit 2; fi
mkdir -p "$WT_ROOT"
cd "$APP_DIR"
git fetch --all --prune || true
if git show-ref --verify --quiet "refs/heads/$NAME"; then
  git worktree add "$WT_ROOT/$NAME" "$NAME"
else
  git worktree add -b "$NAME" "$WT_ROOT/$NAME" "$BASE"
fi
chown -R wager:wager "$WT_ROOT/$NAME" || true
echo "worktree ready: $WT_ROOT/$NAME"
