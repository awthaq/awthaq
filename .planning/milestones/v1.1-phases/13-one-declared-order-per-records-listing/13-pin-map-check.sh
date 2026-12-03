#!/usr/bin/env bash
# Planning tool (never run by a test suite): proves the RecordOrderPins files are safe to delete (ORD-03).
#
#   bash 13-pin-map-check.sh          static mode
#   bash 13-pin-map-check.sh --run    run mode (needs the generated cases; run it BEFORE the pin files are deleted)
#
# PIN_MAP_DOC overrides the map (the mutation run uses a copy outside the repo).
#
# Static mode: the set of `it.effect("...")` titles in packages/{organization,saml,scim,webhooks}/test/
# RecordOrderPins.test.ts equals the set of pin titles in the map's table (both directions; a title split over lines
# by the formatter is joined first) and the table has 11 rows. Prints `ok <title>`, `MISSING <title>` (a pin the map
# lacks) or `SURPLUS <title>` (a map row with no pin), and exits 1 on any.
# Run mode: runs vitest with the JSON reporter over each of the four packages' test/Contract.test.ts and
# test/RecordOrderPins.test.ts (AWTHAQ_POSTGRES_URL unset: SQLite), then for each map row, in both modes `memory`
# and `sql`, requires the pin test (ancestor `<plugin> record order pins (<mode>)`) and the generated test (ancestor
# `RecordsContract: <store key> (<mode>)`, the row's `Generated title`) to have status `passed`. Prints `ok <#>` or
# `MISSING <#> <what>`; exits 1 on any. It never deletes or edits anything.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
DOC="${PIN_MAP_DOC:-.planning/phases/13-one-declared-order-per-records-listing/13-PIN-MAP.md}"
PLUGINS="organization saml scim webhooks"
[ -f "$DOC" ] || { echo "no pin map at $DOC" >&2; exit 2; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# the map rows as: number <TAB> plugin <TAB> pin title <TAB> store key <TAB> generated title (backticks stripped)
awk -F'|' '/^\| [0-9]+ \| (organization|saml|scim|webhooks) / {
  for (i = 2; i <= 7; i++) { gsub(/^ +| +$/, "", $i); gsub(/`/, "", $i) }
  print $2 "\t" $3 "\t" $4 "\t" $5 "\t" $7
}' "$DOC" >"$TMP/rows.tsv"
ROWS=$(wc -l <"$TMP/rows.tsv" | tr -d ' ')

if [ "${1:-}" = "--run" ]; then
  [ "$ROWS" -eq 11 ] || { echo "MISSING the map has ${ROWS} rows, not 11"; exit 1; }
  for p in $PLUGINS; do
    env -u AWTHAQ_POSTGRES_URL pnpm exec vitest run --reporter=json --outputFile="$TMP/$p.json" \
      "packages/$p/test/Contract.test.ts" "packages/$p/test/RecordOrderPins.test.ts" >"$TMP/$p.log" 2>&1 || true
    [ -f "$TMP/$p.json" ] || { echo "MISSING no vitest JSON for $p (see below)"; tail -20 "$TMP/$p.log"; exit 1; }
  done
  node -e '
    const fs = require("fs");
    const [tsv, dir, plugins] = process.argv.slice(1);
    const all = {};
    for (const p of plugins.split(" ")) {
      all[p] = JSON.parse(fs.readFileSync(dir + "/" + p + ".json", "utf8")).testResults.flatMap((r) => r.assertionResults);
    }
    let bad = 0;
    for (const line of fs.readFileSync(tsv, "utf8").split("\n").filter(Boolean)) {
      const [n, plugin, pin, key, generated] = line.split("\t");
      const tests = all[plugin] || [];
      const missing = [];
      for (const mode of ["memory", "sql"]) {
        const passed = (title, ancestor) =>
          tests.some((t) => t.status === "passed" && t.title === title && t.ancestorTitles.includes(ancestor));
        if (!passed(pin, plugin + " record order pins (" + mode + ")")) missing.push("pin test (" + mode + ")");
        if (!passed(generated, "RecordsContract: " + key + " (" + mode + ")")) missing.push("generated test (" + mode + ")");
      }
      if (missing.length > 0) { console.log("MISSING " + n + " " + missing.join(", ")); bad = 1; }
      else console.log("ok " + n);
    }
    process.exit(bad);
  ' "$TMP/rows.tsv" "$TMP" "$PLUGINS"
  exit $?
fi

# pin titles, from the files: join lines, take each `it.effect("...")` first argument
: >"$TMP/pins"
for p in $PLUGINS; do
  tr '\n' ' ' <"packages/$p/test/RecordOrderPins.test.ts" |
    grep -oE 'it\.effect\([[:space:]]*"([^"\\]|\\.)*"' |
    sed -E 's/^it\.effect\([[:space:]]*"//; s/"$//' >>"$TMP/pins" || true
done
sort -u "$TMP/pins" >"$TMP/pins.s"
cut -f3 "$TMP/rows.tsv" | sort -u >"$TMP/map.s"

status=0
while IFS= read -r title; do
  if grep -qxF -- "$title" "$TMP/map.s"; then echo "ok ${title}"; else echo "MISSING ${title}"; status=1; fi
done <"$TMP/pins.s"
while IFS= read -r title; do
  grep -qxF -- "$title" "$TMP/pins.s" || { echo "SURPLUS ${title}"; status=1; }
done <"$TMP/map.s"
[ "$ROWS" -eq 11 ] || { echo "MISSING the map has ${ROWS} rows, not 11"; status=1; }
exit "$status"
