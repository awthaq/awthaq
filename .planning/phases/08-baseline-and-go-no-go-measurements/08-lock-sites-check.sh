#!/usr/bin/env bash
# BASE-07 cross-check: every SqlStore.atomically( / pg_advisory site in packages/*/src is a file:line in the draft's
# lock inventory, the draft names the gate key and its modes, and the gate key is unused in src today.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
DOC="${DRAFT_DOC:-.planning/phases/08-baseline-and-go-no-go-measurements/08-ADR-EA-041-DRAFT.md}"
sites=0
missing=0
fail=0

while IFS= read -r hit; do
  file=${hit%%:*}
  rest=${hit#*:}
  line=${rest%%:*}
  text=${rest#*:}
  trimmed=${text#"${text%%[![:space:]]*}"}
  case "$trimmed" in //* | /\** | \** ) continue ;; esac
  sites=$((sites + 1))
  esc=$(printf '%s' "$file:$line" | sed 's/[.[\*^$/]/\\&/g')
  if ! grep -qE "(^|[^A-Za-z0-9_./-])${esc}([^0-9]|$)" "$DOC"; then
    echo "missing $file:$line"
    missing=$((missing + 1))
  fi
done < <(grep -rnE "SqlStore\.atomically\(|pg_advisory" packages/*/src --include='*.ts' || true)

for needle in 'organization_live:org:' 'pg_advisory_xact_lock_shared' 'organization_domain_claim:org:'; do
  if ! grep -qF "$needle" "$DOC"; then
    echo "draft lacks $needle"
    fail=1
  fi
done

if grep -rn "organization_live:" packages/*/src; then
  echo "gate key already used in packages/*/src"
  fail=1
fi

echo "sites=$sites missing=$missing"
[ "$missing" -eq 0 ] && [ "$fail" -eq 0 ]
