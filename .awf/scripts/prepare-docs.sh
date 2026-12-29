#!/usr/bin/env bash
set -euo pipefail

repo='{{.inputs.repository}}'
pr='{{.inputs.pull_request}}'
product=${repo#awf-project/}
branch="docs/$product-pr-$pr"

status=$(git status --porcelain -uall)
if [[ -n "$status" ]]; then
  echo "Start with a clean documentation checkout." >&2
  exit 1
fi

git switch main >&2
git fetch origin main >&2
git merge --ff-only origin/main >&2
if [[ $(git rev-parse HEAD) != "$(git rev-parse origin/main)" ]]; then
  echo "Local main contains unpublished commits." >&2
  exit 1
fi
test -d "content/$product"

# Keep large patches out of the agent's command-line arguments.
gh pr view "$pr" --repo "$repo" --json title,body,files,url > .awf/upstream.json
gh pr diff "$pr" --repo "$repo" > .awf/upstream.diff
git switch -c "$branch" >&2
printf '%s' "$product"
