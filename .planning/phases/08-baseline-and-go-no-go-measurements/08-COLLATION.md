# Phase 8 collation measurement (BASE-06)

Measured 2026-12-01 on the phase container `awthaq-p8-pg` (image `postgres:16`, Debian), database `awthaq`.

- `VERSION|PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on aarch64-unknown-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit`
- `COLLATE|awthaq|en_US.utf8` (database default collation: `en_US.utf8`)

Command, from the repo root:

```bash
bash .planning/phases/08-baseline-and-go-no-go-measurements/08-collation-probe.sh
```

The script feeds `08-collation-probe.sql` to `psql` in the container (TEMP tables only), then sorts the same strings in node with `(a, b) => (a < b ? -1 : a > b ? 1 : 0)` (UTF-16 code-unit order, what `Order.String` does). Run locally on the CI image (Debian `postgres:16`); CI confirmation open (no git remote).

## Output, verbatim

```text
Output format is unaligned.
VERSION|PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on aarch64-unknown-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit
COLLATE|awthaq|en_US.utf8
CREATE TABLE
INSERT 0 19
PG|domain|1|a-b.example
PG|domain|2|a.b.example
PG|domain|3|ab.example
PG|domain|4|acme2.example
PG|domain|5|acme-corp.example
PG|domain|6|acme.example
PG|domain|7|Acme.example
PG|domain|8|acme.example.com
PG|domain|9|xn--bcher-kva.example
PG|kid|1|2025-a
PG|kid|2|-k
PG|kid|3|_k
PG|kid|4|key-1
PG|kid|5|key_1
PG|kid|6|Key-1
PG|kid|7|Key_1
PG|kid|8|KEY1
PG|kid|9|key10
PG|kid|10|key2
PGC|domain|1|Acme.example
PGC|domain|2|a-b.example
PGC|domain|3|a.b.example
PGC|domain|4|ab.example
PGC|domain|5|acme-corp.example
PGC|domain|6|acme.example
PGC|domain|7|acme.example.com
PGC|domain|8|acme2.example
PGC|domain|9|xn--bcher-kva.example
PGC|kid|1|-k
PGC|kid|2|2025-a
PGC|kid|3|KEY1
PGC|kid|4|Key-1
PGC|kid|5|Key_1
PGC|kid|6|_k
PGC|kid|7|key-1
PGC|kid|8|key10
PGC|kid|9|key2
PGC|kid|10|key_1
CREATE TABLE
INSERT 0 19
INSERT 0 2
SELECT 21
SEEK|domain|consistent=t
SEEK|kid|consistent=t
JS|domain|1|Acme.example
JS|domain|2|a-b.example
JS|domain|3|a.b.example
JS|domain|4|ab.example
JS|domain|5|acme-corp.example
JS|domain|6|acme.example
JS|domain|7|acme.example.com
JS|domain|8|acme2.example
JS|domain|9|xn--bcher-kva.example
DIFF|domain|pg-vs-js=differs
DIFF|domain|pgc-vs-js=same
JS|kid|1|-k
JS|kid|2|2025-a
JS|kid|3|KEY1
JS|kid|4|Key-1
JS|kid|5|Key_1
JS|kid|6|_k
JS|kid|7|key-1
JS|kid|8|key10
JS|kid|9|key2
JS|kid|10|key_1
DIFF|kid|pg-vs-js=differs
DIFF|kid|pgc-vs-js=same
```

## Domain-shaped strings

| Position | PG (datcollate) | PG COLLATE "C" | JS code unit |
|---|---|---|---|
| 1 | `a-b.example` | `Acme.example` | `Acme.example` |
| 2 | `a.b.example` | `a-b.example` | `a-b.example` |
| 3 | `ab.example` | `a.b.example` | `a.b.example` |
| 4 | `acme2.example` | `ab.example` | `ab.example` |
| 5 | `acme-corp.example` | `acme-corp.example` | `acme-corp.example` |
| 6 | `acme.example` | `acme.example` | `acme.example` |
| 7 | `Acme.example` | `acme.example.com` | `acme.example.com` |
| 8 | `acme.example.com` | `acme2.example` | `acme2.example` |
| 9 | `xn--bcher-kva.example` | `xn--bcher-kva.example` | `xn--bcher-kva.example` |

Pairs whose relative order differs between PG (`en_US.utf8`) and JS code-unit order (9 of 36; the first element sorts first in JS):

- `Acme.example` < `a-b.example`
- `Acme.example` < `a.b.example`
- `Acme.example` < `ab.example`
- `Acme.example` < `acme-corp.example`
- `Acme.example` < `acme.example`
- `Acme.example` < `acme2.example`
- `acme-corp.example` < `acme2.example`
- `acme.example` < `acme2.example`
- `acme.example.com` < `acme2.example`

`COLLATE "C"` equals JS code-unit order (`DIFF|domain|pgc-vs-js=same`).

## Non-canonical `kid` strings

| Position | PG (datcollate) | PG COLLATE "C" | JS code unit |
|---|---|---|---|
| 1 | `2025-a` | `-k` | `-k` |
| 2 | `-k` | `2025-a` | `2025-a` |
| 3 | `_k` | `KEY1` | `KEY1` |
| 4 | `key-1` | `Key-1` | `Key-1` |
| 5 | `key_1` | `Key_1` | `Key_1` |
| 6 | `Key-1` | `_k` | `_k` |
| 7 | `Key_1` | `key-1` | `key-1` |
| 8 | `KEY1` | `key10` | `key10` |
| 9 | `key10` | `key2` | `key2` |
| 10 | `key2` | `key_1` | `key_1` |

Pairs whose relative order differs between PG (`en_US.utf8`) and JS code-unit order (14 of 45; the first element sorts first in JS):

- `-k` < `2025-a`
- `KEY1` < `Key-1`
- `KEY1` < `Key_1`
- `KEY1` < `_k`
- `KEY1` < `key-1`
- `KEY1` < `key_1`
- `Key-1` < `_k`
- `Key-1` < `key-1`
- `Key-1` < `key_1`
- `Key_1` < `_k`
- `Key_1` < `key-1`
- `Key_1` < `key_1`
- `key10` < `key_1`
- `key2` < `key_1`

`COLLATE "C"` equals JS code-unit order (`DIFF|kid|pgc-vs-js=same`).

The `kid` shape matters for `SigningKeyRecords.findCurrent`, which breaks a same-millisecond `createdAt` tie on `kid DESC` in SQL (`packages/jwt/src/SigningKeyRecords.ts:470`, `:480`; collation-defined on Postgres) while the memory twin orders by `Keyset.chronological` over `kid` (`packages/jwt/src/SigningKeyRecords.ts:171`, code-unit). Recorded, not fixed here.

## Keyset seek

`SEEK|domain|consistent=t` and `SEEK|kid|consistent=t`: the row-value comparison `(k, id) > (?, ?)` that `KeysetSql` pages with returns exactly the rows after the seek row in `ORDER BY k, id`, ties on the key included (`key-1` and `acme.example` each have two rows). A page boundary is self-consistent under the database collation even though that collation is not JS order.

## Why a TEMP text column stands for the real columns

`organization_domain_claim.domain` (`OrganizationMigrations.ts:476`) and `jwt_signing_key.kid` are created by plain `CREATE TABLE` without a `COLLATE` clause. `grep -rn "COLLATE" packages/*/src --include='*.ts'` finds only the byte-compare sites `AuditLogStoreSql.ts:132` (`id COLLATE "C"`) and `RelayCursorStoreSql.ts:47` (`lastEventId COLLATE "C"`), plus the doc comment at `AuditLogStore.ts:74`. Both columns therefore take the database default (`en_US.utf8`), which a TEMP `text` column also takes.

## Consequences

- **DOM-04 (Phase 10).** `emailDomains` are answered ascending by both adapters. The memory twin sorts with the default JS `.sort()` (code-unit order) at `ConnectionRecords.ts:186` and `SamlRecords.ts:263`; the SQL path reads `ORDER BY domain` at `ConnectionRecords.ts:593` and `SamlRecords.ts:710` (database collation). On the CI image these differ for domain-shaped input (the pairs above); SQLite's BINARY collation agrees with JS. Canonical domains are lowercase, so the lowercase pairs matter most: `acme-corp.example`, `acme.example` and `acme.example.com` all sort before `acme2.example` in JS and after it on `en_US.utf8`, which ignores punctuation at the first level. DOM-04 must either assert self-consistency per backend or make the order explicit.
- **ORD-01/05 (Phase 13).** Collation-defined keys assert self-consistency (the SEEK result), not JS order. `COLLATE "C"` stays locked out per the 2026-12-01 decision; the two existing `COLLATE "C"` uses are byte-defined event/relay ids and stay exempt.
- No vitest pin is added (locked): Phase 13 adds the self-consistency assertions.

## Assumption A5

CI's `postgres:16` tag floats. This result is for the recorded minor version (16.16, Debian 16.16-1.pgdg13+1, `en_US.utf8`). A newer image with a different glibc could move the order; the SEEK result and the `COLLATE "C"` equals JS equality are the parts that do not depend on it.
