#!/usr/bin/env bash
# Planning tool (never run by a test suite): proves a suite conversion kept every contract case name it had at the
# phase base. Every suite conversion in 13-02..13-09 runs it.
# Usage: 13-cases-kept.sh <suite file>...      (paths relative to the repo root)
# For each file, the set of case names at the phase base (`git show 29778433:<file>`) must be a subset of the names
# in the working tree. A name is the string after `name:`; newlines are joined first (`tr '\n' ' '`) so a formatter
# wrap between `name:` and its string does not hide a name. Prints `kept <file>` or `LOST <file>: <names>`; exits 1 on
# any loss. CASES_FILE_ROOT overrides the directory the working-tree side is read from (a mutation run points it at a
# scratch copy outside the repo; the repo file is never edited).
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
BASE=29778433
ROOT="${CASES_FILE_ROOT:-.}"

names() { tr '\n' ' ' | grep -oE 'name:[[:space:]]*"([^"\\]|\\.)*"' | sed -E 's/^name:[[:space:]]*//' | sort -u || true; }

[ "$#" -gt 0 ] || { echo "usage: 13-cases-kept.sh <suite file>..." >&2; exit 2; }

status=0
for file in "$@"; do
  git cat-file -e "${BASE}:${file}" 2>/dev/null || { echo "no ${file} at ${BASE}" >&2; exit 2; }
  [ -f "${ROOT}/${file}" ] || { echo "LOST ${file}: the file is gone"; status=1; continue; }
  lost="$(comm -23 <(git show "${BASE}:${file}" | names) <(names <"${ROOT}/${file}"))"
  if [ -z "$lost" ]; then
    echo "kept ${file}"
  else
    echo "LOST ${file}: $(printf '%s' "$lost" | tr '\n' ';')"
    status=1
  fi
done
exit "$status"
