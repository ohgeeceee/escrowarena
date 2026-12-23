#!/usr/bin/env bash
set -euo pipefail

# Configure GitHub remote + push + (optionally) apply branch protection.
#
# Usage:
#   GITHUB_REPO="owner/escrowarena" GH_TOKEN="..." sudo -E /opt/wager-arena/ops/setup-github-remote.sh
#
# Requirements:
# - GH_TOKEN (or GITHUB_TOKEN) with repo admin rights
# - GITHUB_REPO in owner/name form
# - git remote "origin" currently points to local bare repo; this adds "github" remote (does not remove origin).
#
# Branch protection applied to main:
# - require PR before merge (1 approval not required by default; adjust below)
# - require status check "build-test" (from .github/workflows/ci.yml)
# - enforce admins disabled (set true if desired)

APP_DIR="${APP_DIR:-/opt/wager-arena}"
REPO="${GITHUB_REPO:-}"
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
BRANCH="${BRANCH:-main}"
REQUIRED_CHECK="${REQUIRED_CHECK:-build-test}"
API="https://api.github.com"

if [ -z "$REPO" ] || [ -z "$TOKEN" ]; then
  cat <<'EOF'
[github-setup] Missing GITHUB_REPO and/or GH_TOKEN/GITHUB_TOKEN.

To complete GitHub setup:
1. Create a private GitHub repo (e.g. yourname/escrowarena).
2. Run:
     export GITHUB_REPO="yourname/escrowarena"
     export GH_TOKEN="github_pat_..."   # repo admin scope
     sudo -E /opt/wager-arena/ops/setup-github-remote.sh

What this script will do when credentials are provided:
- add/update git remote "github" -> https://github.com/$GITHUB_REPO.git
- push main to GitHub
- apply branch protection on main requiring CI check "build-test" before merge

Manual alternative (no token on server):
  cd /opt/wager-arena
  git remote add github git@github.com:YOUR/REPO.git
  git push -u github main
Then in GitHub: Settings > Branches > Add rule for `main`:
  - Require a pull request before merging
  - Require status checks to pass before merging -> select "build-test"
EOF
  exit 2
fi

cd "$APP_DIR"

# Add remote (idempotent). Use tokenized URL only for push; store clean URL.
clean_url="https://github.com/${REPO}.git"
if git remote get-url github >/dev/null 2>&1; then
  git remote set-url github "$clean_url"
else
  git remote add github "$clean_url"
fi

echo "[github-setup] pushing $BRANCH to github ($REPO)..."
# push using ephemeral askpass to avoid leaking token in process args
ASKPASS="$(mktemp)"
cat > "$ASKPASS" <<'AP'
#!/usr/bin/env bash
case "$1" in
  *Username*) echo "x-access-token" ;;
  *Password*) echo "${GH_TOKEN}" ;;
  *) echo "${GH_TOKEN}" ;;
esac
AP
chmod 700 "$ASKPASS"
GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0 git push -u github "$BRANCH"
rm -f "$ASKPASS"

echo "[github-setup] applying branch protection on $REPO:$BRANCH (required check: $REQUIRED_CHECK)..."
payload=$(cat <<JSON
{
  "required_status_checks": {
    "strict": true,
    "contexts": ["$REQUIRED_CHECK"]
  },
  "enforce_admins": false,
  "required_pull_request_reviews": {
    "required_approving_review_count": 0,
    "dismiss_stale_reviews": true,
    "require_code_owner_reviews": false
  },
  "restrictions": null,
  "required_linear_history": false,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "block_creations": false,
  "required_conversation_resolution": true,
  "lock_branch": false,
  "allow_fork_syncing": true
}
JSON
)
resp=$(curl -sS -w "\n%{http_code}" -X PUT \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  "${API}/repos/${REPO}/branches/${BRANCH}/protection" \
  -d "$payload")
code=$(echo "$resp" | tail -n1)
body=$(echo "$resp" | sed '$d')
if [ "$code" -ge 200 ] && [ "$code" -lt 300 ]; then
  echo "[github-setup] branch protection applied."
else
  echo "[github-setup] branch protection API failed (HTTP $code)." >&2
  echo "$body" | sed -E 's/"token":"[^"]+"/"token":"REDACTED"/g' >&2
  echo "[github-setup] Repo was pushed; configure branch protection manually in GitHub settings." >&2
  exit 1
fi

echo "[github-setup] done. Remotes:"
git remote -v
