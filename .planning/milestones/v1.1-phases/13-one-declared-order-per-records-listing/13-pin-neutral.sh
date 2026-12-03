#!/usr/bin/env bash
# Planning tool (never run by a test suite): proves a `Pin change:` commit only added `text` statements.
# Usage: 13-pin-neutral.sh <commit>
# Each file the commit changes is read at <commit>~1 and at <commit>; every `text: "canonical"` and
# `text: "collation"` token, then every space, tab, newline and comma, is removed (so a formatter re-wrap or
# trailing comma does not count) and the two are compared. Prints `neutral <file>` or `CHANGED <file>`;
# exits 1 on any CHANGED, or when the commit touches a file outside packages/*/test/.
set -euo pipefail

commit="$1"

norm() {
  tr -d '[:space:],' | sed -E 's/text:"(canonical|collation)"//g'
}

status=0
files=$(git diff --name-only "${commit}~1" "${commit}")
[ -n "$files" ] || { echo "no file changed by ${commit}" >&2; exit 1; }
while IFS= read -r file; do
  case "$file" in
    packages/*/test/*) ;;
    *)
      echo "CHANGED ${file} (outside packages/*/test/)"
      status=1
      continue
      ;;
  esac
  if cmp -s <(git show "${commit}~1:${file}" | norm) <(git show "${commit}:${file}" | norm); then
    echo "neutral ${file}"
  else
    echo "CHANGED ${file}"
    status=1
  fi
done <<<"$files"
exit "$status"
