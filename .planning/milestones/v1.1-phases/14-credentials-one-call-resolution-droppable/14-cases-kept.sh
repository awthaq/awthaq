#!/usr/bin/env bash
# Planning tool (never run by a test suite): proves no case Phase 14 must keep was edited. Every plan from 14-02 on
# runs it; it is the "gate each plan on the unedited tests" check (orchestrator resolution 3).
# Usage: 14-cases-kept.sh            (no arguments; run from anywhere in the repo)
# Prints one line per check and exits 1 on any CHANGED or LOST:
#   a. `untouched <path>` / `CHANGED <path>`: paths that must equal the phase base 48b284ba (the BDD features, qadi,
#      next, the bearer re-entry, AuthHost and MiddlewareFor tests).
#   b. `additions-only <file>` / `CHANGED <file> (<n> deleted lines)`: CredentialTable.ts only gains lines.
#   c. `kept <file>: <n> cases` / `CHANGED <file>: <key>` / `LOST <file>: <key>`: every test case at the phase base
#      in Session.test.ts, Credentials.test.ts and Authentication.test.ts is present with a byte-identical block,
#      except the one allowed change below (the RES-01 case, flipped from it.fails to it by 14-01).
# CASES_FILE_ROOT overrides the directory the working-tree side of check c is read from (a mutation run points it at a
# scratch copy outside the repo; the repo file is never edited).
# shortcut: lines of a describe before its first case are not compared; upgrade to an AST read if such a preamble helper changes.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
BASE=48b284ba
ROOT="${CASES_FILE_ROOT:-.}"
ALLOWED='rejects with StoreUnavailable when every Users read fails while the session still resolves (default PrincipalResolverLive)'
RS="$(printf '\002')"
status=0

# stdin: a test file. stdout: one line per case, `<key><RS><block lines joined by \001>`.
cases() {
  awk -v RS_CHAR="$RS" '
    function firstString(s,   i, c, q, j) {
      for (i = 1; i <= length(s); i++) {
        c = substr(s, i, 1)
        if (c == "\"" || c == "`") {
          q = c
          for (j = i + 1; j <= length(s); j++) {
            if (substr(s, j, 1) == "\\") { j++; continue }
            if (substr(s, j, 1) == q) return substr(s, i, j - i + 1)
          }
          return ""
        }
      }
      return ""
    }
    function flush() {
      if (key != "") {
        seen[key]++
        k = key
        if (seen[key] > 1) k = key "#" seen[key]
        print k RS_CHAR block
      }
      key = ""; block = ""
    }
    BEGIN { key = ""; pending = 0 }
    {
      line = $0
      if (pending) {
        # the opener ended at the parenthesis: its title is the first string on this line
        key = firstString(line)
        pending = 0
        if (key == "") key = "<untitled@" NR ">"
      }
      if (line ~ /^[[:space:]]*it(\.effect)?(\.fails)?\(/) {
        flush()
        inCase = 1
        key = firstString(line)
        if (key == "") {
          if (line ~ /\($/) { pending = 1; key = "<pending>" } else key = "<untitled@" NR ">"
        }
        block = line
        next
      }
      if (line ~ /^[[:space:]]*describe\(/ || line ~ /^[A-Za-z\/]/) { flush(); inCase = 0; next }
      if (!inCase) next
      if (line ~ /^[[:space:]]*$/) next
      if (line ~ /^[)};]+$/) next
      block = block "\001" line
    }
    END { flush() }
  '
}

# Check a: untouched paths.
for path in features packages/qadi packages/next packages/jwt/test/BearerReentry.test.ts \
  packages/server/test/AuthHost.test.ts packages/server/test/MiddlewareFor.test.ts; do
  if git diff --quiet "$BASE" -- "$path"; then
    echo "untouched $path"
  else
    echo "CHANGED $path"
    status=1
  fi
done

# Check b: additions only.
table=packages/server/test/support/CredentialTable.ts
deleted="$(git diff --numstat "$BASE" -- "$table" | awk '{ print $2 }')"
if [ -z "$deleted" ] || [ "$deleted" = "0" ]; then
  echo "additions-only $table"
else
  echo "CHANGED $table ($deleted deleted lines)"
  status=1
fi

# Check c: kept cases.
tmp="$(mktemp -d "${TMPDIR:-/tmp}/14-cases-kept.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
for file in packages/web/test/Session.test.ts packages/server/test/Credentials.test.ts packages/server/test/Authentication.test.ts; do
  git cat-file -e "${BASE}:${file}" 2>/dev/null || { echo "no ${file} at ${BASE}" >&2; exit 2; }
  if [ ! -f "${ROOT}/${file}" ]; then
    echo "LOST ${file}: the file is gone"
    status=1
    continue
  fi
  git show "${BASE}:${file}" | cases >"$tmp/base"
  cases <"${ROOT}/${file}" >"$tmp/work"
  verdicts="$(awk -F "$RS" -v allowed="\"${ALLOWED}\"" -v alt="\`${ALLOWED}\`" '
    NR == FNR { work[$1] = $2; next }
    {
      total++
      if (!($1 in work)) { print "LOST\t" $1; next }
      if ($1 == allowed || $1 == alt) next
      if (work[$1] != $2) print "CHANGED\t" $1
    }
    END { print "COUNT\t" total }
  ' "$tmp/work" "$tmp/base")"
  count="$(printf '%s\n' "$verdicts" | awk -F '\t' '$1 == "COUNT" { print $2 }')"
  bad="$(printf '%s\n' "$verdicts" | awk -F '\t' -v f="$file" '$1 != "COUNT" { print $1 " " f ": " $2 }')"
  if [ -z "$bad" ]; then
    echo "kept ${file}: ${count} cases"
  else
    printf '%s\n' "$bad"
    status=1
  fi
done
exit "$status"
