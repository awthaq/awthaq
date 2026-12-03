#!/usr/bin/env bash
# Planning tool (never run by a test suite): proves a `Pin change:` commit only added to the CredentialsSurface pins
# and only touched the declarations its message names. Used by 14-04 and 14-05 on their Pin change commits.
# Usage:
#   14-pin-neutral.sh <commit>                       checks <commit>~1 -> <commit>
#   14-pin-neutral.sh --files <old> <new>            the pin-side comparison of two files
#   14-pin-neutral.sh --src <old> <new> <name>...    the declaration-side hunk check of two files and declared names
# A commit may change only packages/server/test/CredentialsSurface.test.ts (the pin) and the pinned-src files
# packages/server/src/Credentials.ts, packages/server/src/internal/Resolution.ts and
# packages/server/src/internal/PrincipalResolver.ts; any other file prints `CHANGED <file> (outside the pin and its
# declarations)`. The commit message states the declarations in a line `Pin-declares: <word> <word> ...`.
#   Pin side: each side has every space, tab, newline and comma removed and every `12` and `14` (the two surface
#   counts the type-name pin rewrites) replaced by N, is split to one character per line and diffed; a character of the
#   old pin missing from the new means `CHANGED <file>`, otherwise `neutral <file>` (the old pin is a subsequence of
#   the new one: additions only).
#   Declaration side: a pinned-src file is read hunk by hunk (`git diff -U0`); a hunk passes when one of its changed
#   lines contains a declared word; `declared <file>: <n> hunks` or `UNDECLARED <file>: <@@ header>` and the hunk's
#   first changed line. A commit that changes a pinned-src file with no `Pin-declares:` line prints `NO-DECLARES <commit>`.
#   The `git diff --stat` of the pinned-src files is printed first, for the reviewer.
# Exits 1 on any CHANGED, UNDECLARED or NO-DECLARES, or when the commit changes no file or not the pin file.
# shortcut: a hunk passes when one changed line names a declared word, so an unrelated edit inside the same hunk passes too; the printed stat is for the reviewer; upgrade to a per-declaration AST diff if that matters.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
export LC_ALL=C

PIN=packages/server/test/CredentialsSurface.test.ts

norm() { tr -d '[:space:],' | sed -E 's/12|14/N/g'; }
chars() { norm | { fold -w1; echo; }; }

# pin_side <label> <old file> <new file>: prints neutral/CHANGED, returns 1 on CHANGED.
pin_side() {
  local label="$1" old="$2" new="$3" removed
  removed="$(diff <(chars <"$old") <(chars <"$new") | grep -c '^<' || true)"
  if [ "$removed" = "0" ]; then
    echo "neutral ${label}"
  else
    echo "CHANGED ${label}"
    return 1
  fi
}

# src_side <label> <diff file> <name>...: reads a -U0 diff, prints declared/UNDECLARED, returns 1 on UNDECLARED.
src_side() {
  local label="$1" diffFile="$2"
  shift 2
  awk -v label="$label" -v names="$*" '
    function flush() {
      if (inh) {
        total++
        if (!ok) { bad++; print "UNDECLARED " label ": " hdr; print "  " first }
      }
    }
    BEGIN { n = split(names, N, " ") }
    /^@@/ { flush(); inh = 1; ok = 0; hdr = $0; first = ""; next }
    inh && /^[+-]/ {
      if (first == "") first = $0
      for (i = 1; i <= n; i++) if (index($0, N[i]) > 0) ok = 1
      next
    }
    END {
      flush()
      if (bad == 0) print "declared " label ": " total " hunks"
      exit (bad > 0)
    }
  ' "$diffFile"
}

case "${1:-}" in
  --files)
    [ "$#" -eq 3 ] || { echo "usage: 14-pin-neutral.sh --files <old> <new>" >&2; exit 2; }
    pin_side "$3" "$2" "$3"
    exit $?
    ;;
  --src)
    [ "$#" -ge 4 ] || { echo "usage: 14-pin-neutral.sh --src <old> <new> <name>..." >&2; exit 2; }
    old="$2"
    new="$3"
    shift 3
    tmp="$(mktemp "${TMPDIR:-/tmp}/14-pin-neutral.XXXXXX")"
    trap 'rm -f "$tmp"' EXIT
    diff -U0 "$old" "$new" >"$tmp" || true
    src_side "$new" "$tmp" "$@"
    exit $?
    ;;
  "")
    echo "usage: 14-pin-neutral.sh <commit> | --files <old> <new> | --src <old> <new> <name>..." >&2
    exit 2
    ;;
esac

commit="$1"
status=0
files="$(git diff --name-only "${commit}~1" "${commit}")"
[ -n "$files" ] || { echo "no file changed by ${commit}" >&2; exit 1; }

tmp="$(mktemp -d "${TMPDIR:-/tmp}/14-pin-neutral.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
pinned=""
while IFS= read -r file; do
  case "$file" in
    "$PIN")
      git show "${commit}~1:${file}" >"$tmp/old" 2>/dev/null || : >"$tmp/old"
      git show "${commit}:${file}" >"$tmp/new" 2>/dev/null || : >"$tmp/new"
      pin_side "$file" "$tmp/old" "$tmp/new" || status=1
      ;;
    packages/server/src/Credentials.ts | packages/server/src/internal/Resolution.ts | packages/server/src/internal/PrincipalResolver.ts)
      pinned="${pinned} ${file}"
      ;;
    *)
      echo "CHANGED ${file} (outside the pin and its declarations)"
      status=1
      ;;
  esac
done <<<"$files"

printf '%s\n' "$files" | grep -qxF "$PIN" || { echo "${commit} does not change ${PIN}" >&2; status=1; }

if [ -n "$pinned" ]; then
  # shellcheck disable=SC2086
  git diff --stat "${commit}~1" "${commit}" -- $pinned
  names="$(git log -1 --format=%B "$commit" | sed -n 's/^Pin-declares:[[:space:]]*//p' | tr '\n' ' ')"
  if [ -z "$(printf '%s' "$names" | tr -d '[:space:]')" ]; then
    echo "NO-DECLARES ${commit}"
    status=1
  else
    for file in $pinned; do
      git diff -U0 "${commit}~1" "${commit}" -- "$file" >"$tmp/diff"
      # shellcheck disable=SC2086
      src_side "$file" "$tmp/diff" $names || status=1
    done
  fi
fi
exit "$status"
