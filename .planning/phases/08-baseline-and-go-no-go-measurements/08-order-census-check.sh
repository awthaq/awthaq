#!/usr/bin/env bash
# BASE-04 completeness cross-check: every non-comment `ORDER BY` line and every memory-sort line in
# the Records modules must appear as `<file>:<line>` in the census document.
#
#   bash 08-order-census-check.sh [path-prefix]
#
# CENSUS_DOC overrides the document (the mutation run uses a copy with one row deleted).
# A path prefix (e.g. packages/organization/src/) narrows the hit sets and skips the whole-census checks.
# The `file` in the census may be the basename or the full path; a hit matches as a whole token
# (the line number is not followed by another digit) inside a table row (a line starting with `|`),
# so prose that merely mentions a line, including the recorded output of this script, does not count.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
DOC="${CENSUS_DOC:-.planning/phases/08-baseline-and-go-no-go-measurements/08-ORDER-CENSUS.md}"
PREFIX="${1:-}"
[ -f "$DOC" ] || { echo "no census document at $DOC" >&2; exit 2; }

NOT_COMMENT='^[^:]+:[0-9]+:[[:space:]]*(//|/\*|\*)'

# bash 3.2 (macOS) has no mapfile: read hits through a temp file per set.
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

grep -rn "ORDER BY" packages/*/src --include='*.ts' | grep -vE "$NOT_COMMENT" >"$TMP/a" || true
grep -rnE "chronological|\.sort\(|toSorted\(|localeCompare|Order\.(mapInput|combine|String|Number)" \
  packages/*/src --include='*Records.ts' | grep -vE "$NOT_COMMENT" >"$TMP/b" || true

if [ -n "$PREFIX" ]; then
  for set in a b; do
    awk -v p="$PREFIX" 'index($0, p) == 1' "$TMP/$set" >"$TMP/$set.f" || true
    mv "$TMP/$set.f" "$TMP/$set"
  done
fi

grep '^|' "$DOC" >"$TMP/rows" || true

A=$(wc -l <"$TMP/a" | tr -d ' ')
B=$(wc -l <"$TMP/b" | tr -d ' ')
MISSING=0

has_token() { # $1 = basename, $2 = line number
  local base="${1//./\\.}"
  grep -qE "(^|[^A-Za-z0-9_.-])${base}:${2}([^0-9]|\$)" "$TMP/rows"
}

while IFS= read -r hit; do
  path="${hit%%:*}"
  rest="${hit#*:}"
  line="${rest%%:*}"
  base="${path##*/}"
  if ! has_token "$base" "$line"; then
    echo "missing ${base}:${line}"
    MISSING=$((MISSING + 1))
  fi
done < <(cat "$TMP/a" "$TMP/b" | sort -u)

ROWS=$(grep -cE '^\| ORD-' "$DOC" || true)
LISTINGS=$(awk -F'|' '/^\| ORD-/ { k = $3; gsub(/^ +| +$/, "", k); if (k == "listing") n++ } END { print n + 0 }' "$DOC")

if [ -z "$PREFIX" ]; then
  for f in packages/*/src/*Records.ts; do
    if ! grep -qF "$(basename "$f")" "$DOC"; then
      echo "missing module $(basename "$f")"
      MISSING=$((MISSING + 1))
    fi
  done
  for name in InvitationRecords.listByOrganization InvitationRecords.listByEmail \
    InvitationRecords.listByInviter OrgRoleRecords.listByOrganization; do
    if ! grep -qF "$name" "$DOC"; then
      echo "missing unordered listing $name"
      MISSING=$((MISSING + 1))
    fi
  done
  STATED=$(sed -nE 's/^\*\*Listing count:\*\* *([0-9]+).*/\1/p' "$DOC" | head -n 1)
  if [ -z "$STATED" ] || [ "$STATED" != "$LISTINGS" ]; then
    echo "listing count mismatch: stated=${STATED:-none} rows=${LISTINGS}"
    MISSING=$((MISSING + 1))
  fi
fi

echo "A=${A} B=${B} rows=${ROWS} listings=${LISTINGS} missing=${MISSING}"
[ "$MISSING" -eq 0 ]
