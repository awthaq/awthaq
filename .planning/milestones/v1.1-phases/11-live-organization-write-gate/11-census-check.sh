#!/usr/bin/env bash
# LIVE-04 cross-check of 11-CENSUS.md against the tree. Read-only; run from anywhere inside the repo.
#   (a) every non-comment SqlStore.atomically( / SqlStore.atomicallyShared( / pg_advisory / liveGate.child( /
#       liveGate.deletion( site in packages/*/src is a `file:line` in the census;
#   (b) each gated id G1..G16 is exactly one table row;
#   (c) no exempt row (X<n>) repeats its id or its operation name;
#   (d) the gate key `organization_live:` appears in no packages/*/src line outside OrganizationRecords.ts
#       (comment lines skipped), so the key text is built in one place;
#   (e) the census names the shared lock function, the key and the lock-order string.
# Prints `sites=<n> gated=<n> missing=<n>` and exits non-zero on any failure. No timestamps: two runs print the same.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
DOC="${CENSUS_DOC:-.planning/phases/11-live-organization-write-gate/11-CENSUS.md}"
sites=0
gated=0
missing=0
fail=0

is_comment() {
  local trimmed=${1#"${1%%[![:space:]]*}"}
  case "$trimmed" in //* | /\** | \** ) return 0 ;; esac
  return 1
}

# (a)
while IFS= read -r hit; do
  file=${hit%%:*}
  rest=${hit#*:}
  line=${rest%%:*}
  text=${rest#*:}
  if is_comment "$text"; then continue; fi
  sites=$((sites + 1))
  esc=$(printf '%s' "$file:$line" | sed 's/[.[\*^$/]/\\&/g')
  if ! grep -qE "(^|[^A-Za-z0-9_./-])${esc}([^0-9]|$)" "$DOC"; then
    echo "missing $file:$line"
    missing=$((missing + 1))
  fi
done < <(grep -rnE "SqlStore\.atomically(Shared)?\(|pg_advisory|liveGate\.(child|deletion)\(" packages/*/src --include='*.ts' | LC_ALL=C sort || true)

# (b)
for n in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16; do
  count=$(grep -cE "^\| *G${n} *\|" "$DOC" || true)
  if [ "$count" -eq 1 ]; then
    gated=$((gated + 1))
  else
    echo "gated id G${n} is ${count} rows, expected 1"
    missing=$((missing + 1))
  fi
done

# (c)
exempt_rows=$(grep -E "^\| *X[0-9]+ *\|" "$DOC" || true)
if [ -z "$exempt_rows" ]; then
  echo "no exempt rows (X<n>) in the census"
  fail=1
else
  dup_ids=$(printf '%s\n' "$exempt_rows" | awk -F'|' '{gsub(/^ +| +$/, "", $2); print $2}' | LC_ALL=C sort | uniq -d)
  dup_names=$(printf '%s\n' "$exempt_rows" | awk -F'|' '{gsub(/^ +| +$/, "", $3); print $3}' | LC_ALL=C sort | uniq -d)
  if [ -n "$dup_ids" ]; then
    echo "duplicate exempt id: $dup_ids"
    fail=1
  fi
  if [ -n "$dup_names" ]; then
    echo "duplicate exempt operation: $dup_names"
    fail=1
  fi
fi

# (d)
while IFS= read -r hit; do
  file=${hit%%:*}
  rest=${hit#*:}
  line=${rest%%:*}
  text=${rest#*:}
  if is_comment "$text"; then continue; fi
  if [ "$file" != "packages/organization/src/OrganizationRecords.ts" ]; then
    echo "gate key built outside OrganizationRecords.ts: $file:$line"
    fail=1
  fi
done < <(grep -rn "organization_live:" packages/*/src --include='*.ts' | LC_ALL=C sort || true)

# (e)
for needle in 'pg_advisory_xact_lock_shared' 'organization_live:org:' 'G < C < K_inv < K_mem/K_own < K_role < K_team'; do
  if ! grep -qF "$needle" "$DOC"; then
    echo "census lacks $needle"
    fail=1
  fi
done

echo "sites=$sites gated=$gated missing=$missing"
[ "$missing" -eq 0 ] && [ "$fail" -eq 0 ]
