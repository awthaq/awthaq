#!/usr/bin/env bash
# BASE-06 runner: psql probe in the phase container, then the JS code-unit order of the same strings.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
C="${PG_CONTAINER:-awthaq-p8-pg}"
SQL=.planning/phases/08-baseline-and-go-no-go-measurements/08-collation-probe.sql

OUT=$(docker exec -i "$C" psql -U postgres -d awthaq -v ON_ERROR_STOP=1 -f - < "$SQL")
printf '%s\n' "$OUT"

# JS side: UTF-16 code-unit order, what Order.String does. Never localeCompare or Intl.Collator.
printf '%s\n' "$OUT" | node -e '
const lines = require("fs").readFileSync(0, "utf8").split("\n");
const sets = {};
for (const l of lines) {
  const p = l.split("|");
  if (p[0] === "PG" || p[0] === "PGC") ((sets[p[1]] ??= {})[p[0]] ??= []).push(p.slice(3).join("|"));
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
for (const kind of Object.keys(sets).sort()) {
  const js = [...sets[kind].PG].sort(cmp);
  js.forEach((s, i) => console.log(`JS|${kind}|${i + 1}|${s}`));
  const same = (a, b) => (JSON.stringify(a) === JSON.stringify(b) ? "same" : "differs");
  console.log(`DIFF|${kind}|pg-vs-js=${same(sets[kind].PG, js)}`);
  console.log(`DIFF|${kind}|pgc-vs-js=${same(sets[kind].PGC, js)}`);
}
'
