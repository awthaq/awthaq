# Phase 13: One declared order per Records listing - Pattern Map

**Mapped:** 2026-12-03
**Files analyzed:** 22 file groups (new/modified)
**Analogs found:** 21 / 22 (the generated-case runner has only a partial analog)

All analog paths below were checked with `git ls-files` (tracked). Line numbers are at HEAD `29778433`; RESEARCH.md line numbers for the 28-listing census are the authority for per-listing sites and are not repeated here.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `packages/ports/src/Keyset.ts` (add `Order`, `OrderKey`, `Text`, `sorted`, `reverse`, `key` overload; rename `effect/Order` import; delete `chronological` last) | utility (declaration types) | transform | itself (`key`, `Declaration`, `window`, `chronological` at `:40-138`) | exact |
| `packages/sql/src/KeysetSql.ts` (add `orderBy`; `make` reuses) | utility | transform | itself (`make`, `:25-62`) | exact |
| `packages/test/src/internal/contract.ts` (`ListVerdict`, `classify`) | service (contract harness) | event-driven (registers cases) | itself (`classify`, `:79-84`) | exact |
| `packages/test/src/RecordsContract.ts` (`VerdictFor` read-ban in `suite`) | service | request-response | itself (`suite` definition, `:90-110`) | exact |
| `packages/test/test/RecordsContract.types.test.ts` (+ read-ban negatives) | test (type) | transform | itself (`@ts-expect-error` builders, `:30-60`) | exact |
| `packages/test/test/RecordsContract.list.test.ts` (new: correct order passes, wrong tie-break fails) | test | request-response | `packages/test/test/RecordsContract.types.test.ts` + `support/Counters.ts` fixtures | role-match |
| `packages/ports/test/Keyset.types.test.ts`, `Keyset.test.ts`, `packages/sql/test/KeysetSql.test.ts` (add `text` to string keys, new negatives, `orderBy` tests) | test | transform | `packages/ports/test/Keyset.types.test.ts:1-60` | exact |
| `packages/organization/src/OrganizationRecords.ts` (`pageOrder` id key gains `text`; `listByIds` derived) | model/store | CRUD + keyset | itself (`:56-76`, `:264`, `:460`) | exact |
| `packages/admin/src/ImpersonationRecords.ts` (`pageOrder` id key gains `text`) | model/store | keyset | itself (`:182-204`) | exact |
| `packages/organization/src/{Invitation,OrgRole,Membership,Team,Connection}Records.ts` (adopt `Order`; Team CTE `Positioned` order; Membership `reverse`) | model/store | CRUD | `OrganizationRecords.ts:56-76` for declaration; `ApiKeyRecords.ts` for the unpaged memory/SQL twin | role-match |
| `packages/saml/src/SamlRecords.ts`, `packages/scim/src/ScimRecords.ts` (adopt; SCIM `startIndex`/`offset` derived) | store | CRUD | `OrganizationRecords.ts` declaration + `ApiKeyRecords.ts` twin | role-match |
| `packages/webhooks/src/WebhookRecords.ts` (`listDeliveries` `Declaration`; `claimDue` drops `localeCompare`) | store | keyset-like cursor | `packages/admin/src/ImpersonationRecords.ts:182-204` (desc `Declaration` + `seek`) | role-match |
| `packages/api-key/src/{ApiKeyRecords,ApiKeyClientRecords}.ts`, device-authorization, jwt `SigningKeyRecords` (adopt; `findCurrent` shares order) | store | CRUD | `ApiKeyRecords.ts:92-104, :240-252` (the hand-written twin being replaced) | exact |
| `packages/*/test/contract/*.ts` (`read` -> `list { order, arrange, cases }`) | test | request-response | `packages/organization/test/contract/InvitationRecords.ts` (suite shape) and `examples/plugin-template/test/contract/NoteRecords.ts:75-97` | role-match |
| `packages/organization/test/RecordOrderPins.test.ts` (+ saml, scim, webhooks) (delete in proving commit) | test | CRUD | itself (`:30-62`) is the source of the generated-case shape | exact |
| `examples/plugin-template/src/Template.ts` + `test/contract/NoteRecords.ts` | plugin template | CRUD | `ApiKeyRecords.ts` unpaged twin + `OrganizationRecords.ts` declaration | role-match |
| `.planning/phases/13-.../13-order-census-check.sh`, `13-pin-map-check.sh` | config (planning script) | batch | `.planning/phases/08-baseline-and-go-no-go-measurements/08-order-census-check.sh`, `.planning/phases/12-tenancy-catalogue/12-pin-neutral.sh` | exact / role-match |
| `13-ORDER-CENSUS.md`, `13-BASELINE.md`, `13-PIN-MAP.md` | docs | n/a | `08-ORDER-CENSUS.md`, `12-BASELINE.md` | exact |
| `.changeset/<phase13>.md` | config | n/a | `.changeset/tenancy-catalogue.md` | exact |
| `spec/behaviors/05-persistence-stratum.md` (BEH-EA-036, rev 1.16), `spec/decisions/041-domain-store-ports.md`, `spec/overview.md:141`, `spec/traceability.md` | docs | n/a | `05-persistence-stratum.md` rev 1.15 entry | exact |
| `docs/plugin-authoring.md`, `packages/test/README.md` | docs | n/a | existing verdict paragraph at `docs/plugin-authoring.md:243-245` | exact |
| `.planning/milestones/v1.0-FOLLOWUP.md` (`kid` status) | docs | n/a | same file `:30` | exact |

## Pattern Assignments

### `packages/ports/src/Keyset.ts` (utility, transform)

**Analog:** itself, `Keyset.ts:40-125`. Current shape to extend:

```typescript
export interface Key<Row, Cursor> {
  readonly column: string;
  readonly direction: Direction;
  readonly rows: Order.Order<Row>;
  readonly against: (row: Row, cursor: Cursor) => Ordering.Ordering;
}
export const key = <Row, Cursor, V>(spec: {
  readonly column: string; readonly direction: Direction;
  readonly order: Order.Order<V>; readonly row: (row: Row) => V; readonly cursor: (cursor: Cursor) => V;
}): Key<Row, Cursor> => {
  const order = spec.direction === "desc" ? Order.flip(spec.order) : spec.order;
  return { column: spec.column, direction: spec.direction,
    rows: Order.mapInput(order, spec.row), against: (row, cursor) => order(spec.row(row), spec.cursor(cursor)) };
};
export interface Declaration<Row, Cursor> {
  readonly keys: readonly [Key<Row, Cursor>, ...Array<Key<Row, Cursor>>];
  readonly cursorOf: (row: Row) => Cursor;
}
```

**Core pattern to copy for new `sorted`:** `window` at `:81-88` (`Order.combineAll(declaration.keys.map((k) => k.rows))` then `Array.from(rows).sort(byKeys)`). `sorted(order, rows)` is this without the `after` filter and slice.

**Target types:** copy the compiled sketch in RESEARCH.md "Keyset type design" (`TextOf<V>`, `KeyBuilder` overloads, `Declaration extends Order`). Rename the `effect/Order` import inside this file only (`import * as Ord from "effect/Order"`) because of TS2395.

**`chronological` (`:127-138`)** is the thing being deleted: `Order.combine(Order.mapInput(DateTime.Order, createdAt), Order.mapInput(Order.String, id))`, `Order.flip` for desc. `reverse(order)` must recompute `rows` per key flipped, not mutate.

---

### `packages/sql/src/KeysetSql.ts` (utility, transform)

**Analog:** itself, `:25-62`. Lift the existing `orderBy` body into a top-level function; `make` then reuses it.

```typescript
orderBy: (sql) =>
  sql.csv(keys.map((k) => (descending ? sql`${sql(k.column)} DESC` : sql`${sql(k.column)} ASC`))),
```

New `orderBy(order)` takes per-key `k.direction` (mixed direction allowed; `make` keeps its refusal at `:36-43`, `Defects.InvalidConfiguration`). Qualified columns are written unquoted (`"t.createdAt"`, `"c.depth"`); `sql(col)` splits on the dot and quotes each part.

---

### `packages/organization/src/OrganizationRecords.ts` and `packages/admin/src/ImpersonationRecords.ts` (paged `Declaration`)

**Analog (declaration):** `OrganizationRecords.ts:56-76` (shown above in full by the file) and `ImpersonationRecords.ts:183-204`:

```typescript
const pageOrder: Keyset.Declaration<ImpersonationRecord, ImpersonationCursor> = {
  keys: [
    Keyset.key({ column: "startedAt", direction: "desc", order: DateTime.Order,
      row: (record) => record.startedAt, cursor: (cursor) => cursor.startedAt }),
    Keyset.key({ column: "id", direction: "desc", order: Order.String,
      row: (record) => record.id, cursor: (cursor) => cursor.id }),
  ],
  cursorOf: (record) => ({ startedAt: record.startedAt, id: record.id }),
};
const seek = KeysetSql.make(pageOrder);
```

Change: add `text: "canonical"` to the `id` key only (wire goldens stay unedited).

**Memory twin (paged):** `OrganizationRecords.ts:261-264`
```typescript
Keyset.paginate(pageOrder, request, (fetch) =>
  Effect.map(Ref.get(state), (s) => Keyset.window(pageOrder, HashMap.values(s), fetch)));
```
**SQL twin (paged):** `OrganizationRecords.ts:447-455`
```typescript
sql`SELECT * FROM organization_org
      WHERE ${sql.and(r.cursor === null ? [] : [seek.after(sql, r.cursor)])}
      ORDER BY ${seek.orderBy(sql)} LIMIT ${r.take}`
```

**`listByIds` (unpaged, adopt):** today memory is `ids.flatMap((id) => Option.toArray(HashMap.get(s, id)))` (`:273-276`, argument order, duplicates duplicated); new memory = filter map values by `new Set(ids)` then `Keyset.sorted(order, ...)`; SQL (`:369-373`) gains `ORDER BY ${KeysetSql.orderBy(order)(sql)}`.

---

### Unpaged listings, per plugin (api-key, device, jwt, saml, scim, webhooks, organization)

**Analog (the pattern being replaced, pick one per plugin):** `packages/api-key/src/ApiKeyRecords.ts`

Memory twin (`:92-104`):
```typescript
const newestFirst = (records: ReadonlyArray<ApiKeyRecord>): ReadonlyArray<ApiKeyRecord> =>
  [...records].sort(Keyset.chronological({
    createdAt: (record: ApiKeyRecord) => record.createdAt, id: (record) => record.id, direction: "desc" }));
```
SQL (`:245-249`):
```typescript
const listByOwnerQuery = SqlSchema.findAll({
  Request: Schema.String, Result: Row,
  execute: (ownerId) => sql`SELECT * FROM apikey_key WHERE "ownerId" = ${ownerId} ORDER BY "createdAt" DESC, id DESC`,
});
```
**Target:** one module-level `const order: Keyset.Order<ApiKeyRecord> = { keys: [Keyset.key({ column: "createdAt", direction: "desc", order: DateTime.Order, row: (r) => r.createdAt }), Keyset.key({ column: "id", direction: "desc", text: "canonical", order: Order.String, row: (r) => r.id })] }` (Pattern 1 in RESEARCH.md); memory `Keyset.sorted(order, rows)`; SQL `ORDER BY ${KeysetSql.orderBy(order)(sql)}`. Delete the `newestFirst`/`byCreation`/`oldestFirst`/`closeOrder` helper. Use `text: "collation"` for `clientId` (ApiKeyClient, DeviceClient) and `kid` (SigningKey), and for `PasskeyCredentials` id.

**Membership** (`MembershipRecords.ts` `:193-215`, `:483-497`): `const descending = Keyset.reverse(order)`; SQL `ORDER BY ${KeysetSql.orderBy(r.descending ? descending : order)(sql)} LIMIT ${r.limit} OFFSET ${r.offset}`; memory `Keyset.sorted(...)` then unchanged `applyPage`. **SCIM `listLinks`** (`ScimRecords.ts:600-612`) same derivation with offset kept.

**Team CTE** (`TeamRecords.ts:847,853`): `Order<Positioned<TeamRecord>>` with `type Positioned<A> = { team: A; depth: number }`, keys `c.depth` (`Order.Number`, no `text`), `t.createdAt`, `t.id` (`text: "canonical"`); `getAncestors` is a one-key order.

**listTeamsByUser join** (`:985-992`): qualified columns `t.createdAt`, `t.id` (both tables have `id`).

---

### `packages/webhooks/src/WebhookRecords.ts` (`listDeliveries`, `claimDue`)

**Analog:** `ImpersonationRecords.ts:182-204` (a `Declaration` with a `seek`), plus the target spelled out in RESEARCH.md "WebhookRecords": `Declaration<DeliveryRecord, { readonly id: string }>`, one key `id desc` `text: "canonical"`, `cursorOf: row => ({ id: row.id })`; memory `Keyset.window(deliveryOrder, filtered, { after: Option.map(Option.fromNullishOr(before), id => ({ id })), take: limit })`; SQL `seek.after(sql, { id: before })` and `ORDER BY ${seek.orderBy(sql)}`. No `Keyset.paginate` (its clamp would change behaviour). `claimDue` memory `:558-561` replaces `a.id.localeCompare(b.id)` with a code-unit compare (`Order.String`) and stays an `atomic`+`race` verdict.

---

### `RecordsContract.suite` `list` verdict (`packages/test/src/internal/contract.ts`, `RecordsContract.ts`)

**Analog:** current `Verdict`/`classify` (`contract.ts:79-84`) and `suite` operations type (`RecordsContract.ts:90-95`):

```typescript
} else if ("read" in verdict) add(operation, "read", verdict.read);
else add(operation, "write", verdict.write);
...
readonly operations: { readonly [K in keyof Operations<NoInfer<Shape>>]: Verdict<Id | Base | R> };
```
Target: copy the `ListVerdict`, `SuccessOf`, `IsListing`, `VerdictFor` design from RESEARCH.md "Contract `list` verdict" (compiled sketch). `classify` gets a `"list" in verdict` branch expanding to the generated case plus `cases`; `Entry["verdict"]` gains `"list"`. Apply the read-ban only in `RecordsContract.suite` so `StoreContract` (`internal/storeContract/suite.ts:29`) is untouched.

**Per-suite adoption analog** (what an existing `read` becomes): `examples/plugin-template/test/contract/NoteRecords.ts:75-97`:
```typescript
listByOwner: {
  read: [{ name: "the owner's notes in the ambient tenant, oldest first",
    run: Effect.gen(function* () {
      const records = yield* Template.NoteRecords;
      const first = yield* records.create({ owner: "o", text: "first" });
      yield* TestClock.adjust("1 millis");
      const second = yield* records.create({ owner: "o", text: "second" });
      ...
```
becomes `listByOwner: { list: { order, arrange, cases: [<the old read cases>] } }`.

**Generated-case arrange shape (source of truth):** `packages/organization/test/RecordOrderPins.test.ts:46-58`:
```typescript
yield* records.create(connection(X, "org-pin"));
yield* TestClock.adjust("1 millis");
yield* records.create(connection(C, "org-pin"));   // tied group, scrambled ids C, A, B
yield* records.create(connection(A, "org-pin"));
yield* records.create(connection(B, "org-pin"));
yield* records.create(connection("019a8f00-0000-7000-8000-000000000007", "org-other")); // other scope excluded
assert.deepStrictEqual(listed.map((row) => row.id), [X, A, B, C]);
```
`arrange` returns `{ groups: [[X],[C,A,B]], listed }`; expected is derived from group order plus code-unit id order, not from the memory comparator.

**Suite file header/imports analog:** `packages/organization/test/contract/InvitationRecords.ts:1-60` (`RecordsContract` from `@awthaq/test`, `assert` from `@effect/vitest`, support `grant`).

---

### Type tests

**Analog:** `packages/test/test/RecordsContract.types.test.ts:30-60` (never-called builders, `// @ts-expect-error - <reason>` above the offender, `tsc -p tsconfig.test.json` is the assertion, token `it(...)`):
```typescript
export const unclassified = () =>
  RecordsContract.suite(CounterRecords, {
    // @ts-expect-error - `get` has no verdict
    operations: { increment: { atomic: [fresh], race: [fresh] } },
  });
```
Add: array-, page-, `Effect`-valued operation with `read` is an error; `list` compiles. Fixtures go in `packages/test/test/support/Counters.ts`.

**Analog for Keyset type tests:** `packages/ports/test/Keyset.types.test.ts:25-60` (`Keyset.key<UserRow, UserCursor, string>({...})` mismatch is an error). Add negatives: missing `text` on a string key, `text` on a `DateTime` key, `text: "binary"`, `keys: []`, an order-only key in a `Declaration`.

---

### `13-order-census-check.sh`, `13-pin-map-check.sh`

**Analog:** `.planning/phases/08-baseline-and-go-no-go-measurements/08-order-census-check.sh`. Keep the structure (set -euo pipefail, `cd "$(git rev-parse --show-toplevel)"`, `CENSUS_DOC` override, bash 3.2 temp-file sets, table-row token match):

```bash
NOT_COMMENT='^[^:]+:[0-9]+:[[:space:]]*(//|/\*|\*)'
grep -rn "ORDER BY" packages/*/src --include='*.ts' | grep -vE "$NOT_COMMENT" >"$TMP/a" || true
grep -rnE "chronological|\.sort\(|toSorted\(|localeCompare|Order\.(mapInput|combine|String|Number)" \
  packages/*/src --include='*Records.ts' | grep -vE "$NOT_COMMENT" >"$TMP/b" || true
has_token() { local base="${1//./\\.}"; grep -qE "(^|[^A-Za-z0-9_.-])${base}:${2}([^0-9]|\$)" "$TMP/rows"; }
```
Extend per RESEARCH.md "Adapting the census check" (hit set C, `--end` mode, status regex `^adopt|^exempt: .+`, count must equal the stated 28).

**Pin-proof script analog:** `.planning/phases/12-tenancy-catalogue/12-pin-neutral.sh` (usage header, `git show "${commit}~1:${file}"` vs `"${commit}:${file}"`, `norm()` pipeline, exits 1 on CHANGED). `13-pin-map-check.sh` is a different check (pin titles all in the map; generated test names in vitest JSON) but copy its header, `status=0` loop and exit convention.

---

### `.changeset/<phase13>.md`

**Analog:** `.changeset/tenancy-catalogue.md`: frontmatter, one prose paragraph, then one `Migration:` line per reshaped export (each states the replacement and "same values/shape"), closing sentence "No data or schema migration."
```markdown
---
"@awthaq/sql": minor
"@awthaq/test": patch
---

Migration: `TenantScope.coverage` is removed; call `TenancyCatalogue.coverage` (same function, same result).
```
Phase 13 lines: `Keyset.chronological` removed (use `Keyset.sorted` with an `Order`); string `Keyset.key` takes `text`; array/page `RecordsContract` operation takes `list` or `exempt`; the nine listings' new `(createdAt, id)` order. All packages bump together (`fixed` group).

---

### Spec: BEH-EA-036 revision 1.16

**Analog:** `spec/behaviors/05-persistence-stratum.md:5-13` (Revision `1.15`, Effective Date, Change History is one cell, entries separated by ` <br> `, newest last, form `1.15 (2026-12-02): BEH-EA-035: ...`). Append `<br> 1.16 (2026-12-03): BEH-EA-036: ...` and bump the Revision and Effective Date. Edit the "Collation and precision" sentence `COLLATE "C"` on the id column is the fallback if CI shows drift. and the two membership-offset deferred-follow-up sentences. ADR-EA-041 (`spec/decisions/041-domain-store-ports.md:50`, decision 9, revision `1.9` at `:8`) lists the verdicts; add `list`.

---

## Shared Patterns

### Identifier safety
**Source:** `packages/sql/src/KeysetSql.ts:58-61`. All ORDER BY columns come only from `Keyset.key` literals through `sql(k.column)`; never from caller input. **Apply to:** every SQL adapter and `KeysetSql.orderBy`.

### Tenant scoping stays in the statement
**Source:** `examples/plugin-template/src/Template.ts:224-226`: `... AND ${TenantScoped.predicate(sql, "tenantId", seen)} ORDER BY created ASC`. Replace only the ORDER BY fragment; keep the predicate. **Apply to:** all organization/saml/scim/webhook listings.

### Pin discipline
**Source:** CONTEXT "Established Patterns": pins first, a pin changes only in a `Pin change:` commit; the four `RecordOrderPins` files are deleted only in the commit that carries the map-check and mutation proof.

### Error handling
No new error paths: listings keep `StoreFailure.orStoreUnavailable(...)` (`Template.ts:269-277`). Only `KeysetSql.make` throws (`Defects.InvalidConfiguration`) on mixed direction.

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| generated equal-`createdAt` case (collation branch with backend `<` check via `Effect.serviceOption(SqlClient)`) | test harness | event-driven | No existing case compares against the database's own order; use `RecordsContract.suite`'s `sql` cases for the `SqlClient` access pattern and RESEARCH.md "The generated equal-createdAt case" for the design (BASE-06 strings in `08-COLLATION.md`). |

## Metadata

**Analog search scope:** `packages/{ports,sql,test,organization,admin,api-key,webhooks}/src` and `test`, `examples/plugin-template`, `.planning/phases/08*`, `12*`, `.changeset`, `spec/behaviors`.
**Files read:** 13 (targeted ranges). RESEARCH.md was read to line 599 (complete).
**Pattern extraction date:** 2026-12-03
