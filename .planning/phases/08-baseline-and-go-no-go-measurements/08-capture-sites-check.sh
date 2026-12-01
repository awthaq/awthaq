#!/usr/bin/env bash
# BASE-05 completeness cross-check: every non-comment hit of the three counting methods over
# packages/*/test, features and examples must appear as `file:line` in 08-CAPTURE-SITES.md.
#   M1  .stream / .subscribe / PubSub.subscribe
#   M2  events|authEvents .stream / .subscribe
#   M3  startImmediately
# Usage: bash 08-capture-sites-check.sh [path-prefix]   (SITES_DOC=<file> overrides the table)
# With no prefix it also checks the `**Site count:**` line and the oracle exemption.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
DOC="${SITES_DOC:-.planning/phases/08-baseline-and-go-no-go-measurements/08-CAPTURE-SITES.md}"
PREFIX="${1:-}"
[ -f "$DOC" ] || { echo "no such table: $DOC" >&2; exit 2; }

hits() { # $1 = ERE (or fixed string when $2 = -F); prints file:line of non-comment hits
  command grep -rn ${2:-} -E "$1" packages/*/test features examples \
    --include='*.ts' --exclude-dir=node_modules --exclude-dir=lib 2>/dev/null |
    awk -F: -v p="$PREFIX" '
      { loc = $1 ":" $2; rest = substr($0, length(loc) + 2)
        if (rest ~ /^[ \t]*(\/\/|\/\*|\*)/) next
        if (p == "" || index($1, p) == 1) print loc }' | sort -u
}

M1=$(hits '\.(stream|subscribe)\b|PubSub\.subscribe')
M2=$(hits '\b(events|authEvents)\.(stream|subscribe)\b')
M3=$(hits 'startImmediately')

missing=0
check() { # $1 = method name, $2 = newline list of file:line
  local loc file line esc
  while IFS= read -r loc; do
    [ -n "$loc" ] || continue
    file=${loc%:*}; line=${loc##*:}
    esc=$(printf '%s' "$file" | sed 's/[.[\*^$()+?{|]/\\&/g')
    if ! command grep -qE "(^|[^A-Za-z0-9_./-])${esc}:${line}([^0-9]|\$)" "$DOC"; then
      echo "missing $loc ($1)"; missing=$((missing + 1))
    fi
  done <<<"$2"
}
check M1 "$M1"; check M2 "$M2"; check M3 "$M3"

sites=$(command grep -c '^| EVT-' "$DOC" || true)
if [ -z "$PREFIX" ]; then
  declared=$(sed -nE 's/^\*\*Site count:\*\* ([0-9]+).*/\1/p' "$DOC" | head -1)
  if [ "$declared" != "$sites" ]; then
    echo "site count mismatch: declared '${declared}' vs ${sites} '| EVT-' rows"; missing=$((missing + 1))
  fi
  while IFS= read -r row; do
    case "$row" in *"| exempt |"*) ;; *) echo "oracle row not exempt: ${row:0:40}"; missing=$((missing + 1));; esac
  done < <(command grep '^| EVT-.*packages/core/test/AuthEvents\.test\.ts:' "$DOC" || true)
fi

count() { printf '%s\n' "$1" | command grep -c . || true; }
echo "M1=$(count "$M1") M2=$(count "$M2") M3=$(count "$M3") sites=$sites missing=$missing"
[ "$missing" -eq 0 ]
