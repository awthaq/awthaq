#!/usr/bin/env bash
# Planning tool (never run by a test suite): proves a pin commit changed reference names only.
# Usage: 12-pin-neutral.sh <commit> <file>...
# Each file at <commit>~1 and at <commit> is normalized (import lines dropped, the
# TenantScope./TenancyCatalogue./CoreTables. reference of the seven moved names replaced by one
# token, all whitespace removed, a trailing comma before a closing bracket removed because a
# formatter adds one when a longer name wraps a call) and compared. Prints `unchanged <file>` or `CHANGED <file>`;
# exits 1 if any file changed. A formatter-wrapped multi-line import shows CHANGED: check by eye.
set -euo pipefail

commit="$1"
shift

norm() {
  grep -v '^import ' |
    sed -E 's/(TenantScope|TenancyCatalogue|CoreTables)\.(coverage|partitionedTables|directoryTables|DeclaredTable|RlsOptions|CoverageOptions)/@@REF@@/g' |
    tr -d '[:space:]' |
    sed -E 's/,([])}])/\1/g'
}

status=0
for file in "$@"; do
  if cmp -s <(git show "${commit}~1:${file}" | norm) <(git show "${commit}:${file}" | norm); then
    echo "unchanged ${file}"
  else
    echo "CHANGED ${file}"
    status=1
  fi
done
exit "$status"
