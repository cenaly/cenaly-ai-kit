#!/usr/bin/env bash
# Publishes the public mirror of the Cenaly AI kit: ai-kit/ of the Cenaly monorepo → github.com/cenaly/cenaly-ai-kit (MIT).
# Same pattern as the mobile SDK mirror (sdk/scripts/publish-mirror.sh).
#
#   ai-kit/scripts/publish-mirror.sh                   # dry run: versions, checks, what would be published (pushes nothing)
#   ai-kit/scripts/publish-mirror.sh --dry-run         # the same, explicitly
#   ai-kit/scripts/publish-mirror.sh --push            # release: snapshot commit of ai-kit/ from origin/main → main + tag v<version>
#   ai-kit/scripts/publish-mirror.sh --push --subtree  # instead of a snapshot: `git subtree split` with history (like the SDK)
#   AI_KIT_MIRROR=git@github.com:cenaly/cenaly-ai-kit.git AI_KIT_REF=origin/main …
#
# Why a snapshot by default: monorepo commit messages are internal (task ids, board trailers) and do not belong in a
# public repository. A snapshot is one "Release vX.Y.Z" commit on top of the mirror's main whose tree is exactly ai-kit/
# of AI_KIT_REF; the same tree is never published twice.
#
# The version lives in .claude-plugin/plugin.json (and must be the same in marketplace.json): Claude Code installs by it.
# Before publishing these must be green: validate.test.mjs (on the AI_KIT_REF tree, not the working tree) and
# generate-schemas.mjs --check (schemas equal the MCP registry in code). Only AI_KIT_REF content is published, so
# uncommitted work in a shared checkout never leaks.
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
KIT=ai-kit
MIRROR=${AI_KIT_MIRROR:-git@github.com:cenaly/cenaly-ai-kit.git}
REF=${AI_KIT_REF:-origin/main}
PUSH=0
SUBTREE=0
for a in "$@"; do
  case "$a" in
    --push) PUSH=1 ;;
    --dry-run) PUSH=0 ;;
    --subtree) SUBTREE=1 ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) echo "ERROR: unknown argument $a" >&2; exit 2 ;;
  esac
done

cd "$ROOT"
[ "$PUSH" = 1 ] && git fetch -q origin
git rev-parse --verify -q "$REF^{commit}" >/dev/null || { echo "ERROR: no revision $REF" >&2; exit 2; }
git cat-file -e "$REF:$KIT/.claude-plugin/plugin.json" 2>/dev/null || { echo "ERROR: $REF has no $KIT/ (commit it to main first)" >&2; exit 2; }
SHA=$(git rev-parse --short=12 "$REF")

# 1. Plugin and marketplace versions — from AI_KIT_REF.
v_plugin=$(git show "$REF:$KIT/.claude-plugin/plugin.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).version))')
v_market=$(git show "$REF:$KIT/.claude-plugin/marketplace.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s);console.log((m.plugins.find(p=>p.name==="cenaly")||{}).version||"")})')
echo "versions: plugin=$v_plugin marketplace=$v_market (ref $REF = $SHA)"
[ -n "$v_plugin" ] && [ "$v_plugin" = "$v_market" ] || { echo "ERROR: plugin.json and marketplace.json versions differ" >&2; exit 2; }
[[ "$v_plugin" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "ERROR: version $v_plugin is not semver" >&2; exit 2; }
TAG="v$v_plugin"

# 2. Exactly what will be published: the ai-kit/ tree of AI_KIT_REF in a temp directory.
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
git archive "$REF" "$KIT" | tar -x -C "$TMP"
OUT="$TMP/$KIT"
FILES=$(cd "$OUT" && find . -type f | sort)
echo "files: $(printf '%s\n' "$FILES" | wc -l) ($(du -sk "$OUT" | cut -f1) KB)"

# 3. Leak guard: keys and secrets are never published.
# (this script holds the patterns itself, so it is not scanned)
SECRET_RE='BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|aws_secret_access_key|xox[baprs]-[0-9A-Za-z-]{10,}|gh[pousr]_[0-9A-Za-z]{30,}|sk-[A-Za-z0-9]{32,}'
if grep -R -n -I -E --exclude=publish-mirror.sh "$SECRET_RE" "$OUT" >/dev/null; then
  echo "ERROR: something in $KIT/ looks like a secret:" >&2
  grep -R -n -I -E --exclude=publish-mirror.sh "$SECRET_RE" "$OUT" | cut -c1-160 >&2
  exit 2
fi
for bad in '.env' '.npmrc' 'id_rsa' 'credentials.json'; do
  if printf '%s\n' "$FILES" | grep -q -F "/$bad"; then echo "ERROR: file $bad in the mirror" >&2; exit 2; fi
done

# 4. Kit validator on the published tree (self-contained: works the same in the mirror).
(cd "$OUT" && node --test scripts/validate.test.mjs >"$TMP/validate.log" 2>&1) || {
  echo "ERROR: validate.test.mjs is red on $REF:" >&2
  grep -E '^(✖|not ok|  AssertionError| +[+-] )' "$TMP/validate.log" | head -40 >&2
  exit 1
}
echo "validate.test.mjs: $(grep -E '^ℹ pass' "$TMP/validate.log" | sed 's/ℹ //')"

# 5. Schemas have not drifted from the MCP registry. The generator reads monorepo code from the working tree, so we
#    also make sure ai-kit/ of the working tree equals the published one.
#    Compared by content (diff -r), not through the shared git index, which may lag behind in a busy checkout.
if ! diff -rq "$OUT" "$ROOT/$KIT" >/dev/null 2>&1; then
  msg="ai-kit/ of the working tree differs from $REF — the schema check would not cover the published tree"
  if [ "$PUSH" = 1 ]; then echo "ERROR: $msg" >&2; exit 2; fi
  echo "⚠ $msg"
fi
node "$ROOT/$KIT/scripts/generate-schemas.mjs" --check

if [ "$PUSH" = 0 ]; then
  mode=$([ "$SUBTREE" = 1 ] && echo "subtree split of $KIT/" || echo "snapshot of $KIT/")
  echo "dry run: $mode from $REF ($SHA) → $MIRROR main + tag $TAG (add --push)"
  exit 0
fi

# 6. Release.
if [ "$SUBTREE" = 1 ]; then
  COMMIT=$(git subtree split --prefix="$KIT" "$REF")
  echo "split: $COMMIT"
else
  TREE=$(git rev-parse "$REF:$KIT")
  PARENT=""
  if git ls-remote --exit-code --heads "$MIRROR" main >/dev/null 2>&1; then
    git fetch -q --no-tags "$MIRROR" "+refs/heads/main:refs/ai-kit-mirror/main"
    PARENT=$(git rev-parse refs/ai-kit-mirror/main)
    if [ "$(git rev-parse "$PARENT^{tree}")" = "$TREE" ]; then
      echo "the mirror already has this tree ($PARENT) — nothing to publish"
      exit 0
    fi
  fi
  MSG="Release $TAG

Snapshot of the Cenaly AI kit (skills, client configs, schemas generated from the production MCP registry, evals)."
  if [ -n "$PARENT" ]; then COMMIT=$(git commit-tree "$TREE" -p "$PARENT" -m "$MSG"); else COMMIT=$(git commit-tree "$TREE" -m "$MSG"); fi
  echo "snapshot: $COMMIT (tree $TREE${PARENT:+, parent $PARENT})"
fi

remote_tag=$(git ls-remote --tags "$MIRROR" "refs/tags/$TAG" | cut -f1 || true)
if [ -n "$remote_tag" ] && [ "$remote_tag" != "$COMMIT" ]; then
  echo "ERROR: tag $TAG already points to $remote_tag in the mirror — bump the version in .claude-plugin/{plugin,marketplace}.json" >&2
  exit 2
fi
git push "$MIRROR" "$COMMIT:refs/heads/main"
git push "$MIRROR" "$COMMIT:refs/tags/$TAG"
echo "done: $MIRROR main + $TAG — install: /plugin marketplace add cenaly/cenaly-ai-kit; /plugin install cenaly@cenaly-ai-kit"
