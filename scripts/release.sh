#!/usr/bin/env bash
# Release every @melony/* package to npm from this machine.
#
#   pnpm release
#
# 1. Checks you are on an up-to-date, clean main.
# 2. Applies the pending changesets (all packages share one version), then builds, lints and tests.
# 3. Commits "Release vX.Y.Z", publishes to npm (npm asks you to confirm in the browser), tags and pushes.
#
# Write changesets first with `pnpm changeset`. With none pending, it publishes whatever version is
# in package.json that npm doesn't have yet (useful to retry a failed publish).
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

step "Checking the repository"
[[ "$(git branch --show-current)" == "main" ]] || fail "Switch to main first."
[[ -z "$(git status --porcelain)" ]] || fail "Commit or discard your changes first."
git pull --ff-only
npm whoami >/dev/null 2>&1 || fail "Sign in to npm first: npm login"

if compgen -G ".changeset/*.md" >/dev/null && ls .changeset/*.md | grep -qv README.md; then
  step "Applying changesets"
  pnpm exec changeset version
fi

pnpm install
version="$(node -p 'require("./packages/core/package.json").version')"

step "Building, linting and testing $version"
pnpm build
pnpm lint
pnpm test

if [[ -n "$(git status --porcelain)" ]]; then
  git add -A
  git commit -m "Release v$version"
fi

step "Publishing $version to npm"
# Skips packages whose version is already on npm.
pnpm -r publish --access public

step "Tagging and pushing"
# Annotated, because --follow-tags pushes only annotated tags.
git rev-parse -q --verify "refs/tags/v$version" >/dev/null || git tag -a "v$version" -m "Release v$version"
git push --follow-tags

step "Released $version"
