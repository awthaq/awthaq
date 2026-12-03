# Phase 13: One declared order per Records listing - Research

**Researched:** 2026-12-03
**Domain:** `@awthaq/ports` `Keyset` (order declaration), `@awthaq/sql` `KeysetSql` (ORDER BY derivation), `@awthaq/test` `RecordsContract` (`list` verdict and generated equal-`createdAt` cases), the 14 `*Records.ts` modules plus the other record stores that carry `RecordsContract` suites, spec/docs/changeset conventions.
**Confidence:** HIGH for the census, the types (a sketch was compiled with the repo's `tsc` 7.0.2, negative cases included), the identifier-escaping probe (run on SQLite and Postgres clients) and the contract machinery (read, with file:line); MEDIUM for the generated-case design (a recommendation, not run); the Postgres leg ran for `KeysetSql.test.ts` only.

Claim tags: `[VERIFIED: ...]` read or run this session (path:line or command); `[ASSUMED]` reasoning or design not run. In-repo discrete values are quoted verbatim beside the claim.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Declaration API**
- An unpaged listing declares a new `Keyset.Order<Row>` (keys only, built with the same `Keyset.key`); `Keyset.Declaration<Row, Cursor>` becomes an `Order` plus `cursorOf`, so paged and unpaged listings share one key builder. Reversibility: costly (public types of `@awthaq/ports` used by every plugin records module and `KeysetSql`).
- A string-valued key states `text: "canonical" | "collation"` on `Keyset.key`, required by the type when the value is a string and not accepted otherwise; canonical keys get exact-order assertions, collation-defined keys get self-consistency assertions. Reversibility: costly.
- `RecordsContract` gains a `list` verdict carrying the listing's order and its cases; an operation whose success type is an array or a `Keyset.Page` cannot take `read`, so a list with no declared order does not compile, and the runner generates the equal-`createdAt` case from the declared order. Reversibility: costly.
- `Keyset.chronological` is removed once no caller uses it, with a `Migration:` line in the changeset (one home per name, as in Phase 12). Reversibility: costly.

**Orders callers see**
- The nine unordered listings (Invitation `listByOrganization`/`listByEmail`/`listByInviter`, OrgRole `listByOrganization`, Membership `listByUser`, Team `listTeamMembers`/`listTeamsByUser`, SAML `findSessions`, Organization `listByIds`) return `(createdAt, id)` ascending, as the BASE-04 census proposed. Reversibility: costly.
- `OrganizationRecords.listByIds` is chronological like the others, not the order of the `ids` argument (one rule; SQL `IN` keeps no argument order). Reversibility: costly.

**Decided autonomously (treated as locked)**
- [Pins] Today's orders pinned and the generated contract cases added before any src move; the `RecordOrderPins` files are deleted only in the commit that proves the generated cases assert the same orders.
- [Census] The BASE-04 census refreshed at the Phase 13 base (Phase 10 removed the two domain listings, 28 listings remain), cross-checked by an adapted copy of the Phase 8 script.
- [Webhooks] Memory compares ids by code unit like every other adapter; `claimDue` stays exempt (queue) but drops `localeCompare`; `listDeliveries` adopts a declaration on id desc and its `before` filter agrees with its sort.
- [Collation] `kid` and `clientId` keys are collation-defined (self-consistency asserted); `COLLATE "C"` stays unused; the v1.0 `kid` follow-up is closed as accepted.
- [Team CTE] Research decides: supported if `sql(column)` escapes qualified columns such as `c.depth` and `t."createdAt"` and mixed direction is not needed, otherwise exempt with a recorded reason.

### Claude's Discretion
- Plan split and wave order (pins and the generated contract harness first; per-plugin adoption waves; spec, docs and the changeset last).
- The exact `list` verdict field names and how the generated case arranges equal-`createdAt` rows per store.
- How Membership `offset` and SCIM `startIndex` derive their `ORDER BY` from the declaration (an order-only seek helper in `KeysetSql`, or `orderBy` on the existing `Seek`).

### Deferred Ideas (OUT OF SCOPE)
- Adopting `COLLATE "C"` for non-canonical text keys (locked out; SQLite rejects it).

The user's standing rule (from the task): the cleanest solution, not the simplest; complexity is accepted.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| ORD-01 | A listing declares its order once (order-only `Keyset` declaration for unpaged lists); memory sort and SQL `ORDER BY` derive from it; each string key states canonical or collation-defined | `Keyset.Order`, `key` overloads with `text` (compiled sketch, section Keyset type design); `KeysetSql.orderBy` (section SQL derivation) |
| ORD-02 | Every BASE-04 census listing adopts or is exempt with a recorded reason; the nine unordered listings get `(createdAt, id)`; `WebhookRecords` drops `localeCompare`, paging agrees with itself | Refreshed census (28 listings, file:line), webhook disagreement table, census check script design |
| ORD-03 | `RecordsContract` fails a list operation with no declared order, runs one generated equal-`createdAt` case per declared listing on memory, SQLite, Postgres; `RecordOrderPins` deleted only in the proving commit | `list` verdict and read-ban type rule (compiled), 39 affected operations, generated-case design, pin-to-case map |
| ORD-04 | Membership `offset` and SCIM `startIndex` stay with `ORDER BY` derived; cursor wire goldens pass unedited; template and `docs/plugin-authoring.md` show the declaration | Offset section, wire-golden dependency analysis, template findings |
| ORD-05 | BEH-EA-036 revised for the `COLLATE "C"` sentence; v1.0 `kid` item closed as accepted; confirmed on Debian `postgres:16` | Spec section (quoted sentence), follow-up text, Postgres run evidence |
</phase_requirements>

## Summary

Phase 13 is mostly a typed refactor with one behaviour change (nine listings gain an order). The census at the Phase 13 base has **28 listings** (30 at Phase 8 minus `ConnectionRecords` and `SamlRecords` domain reads removed by Phase 10) [VERIFIED: 08-ORDER-CENSUS.md `**Listing count:** 30`; `grep -n "ORDER BY domain" packages/*/src` finds none]. Every one of the nine unordered listings has a `createdAt` column and an id-like column in both dialects, so **no migration is needed** (a one-way door avoided). Qualified identifiers work: `sql("c.depth")` compiles to `"c"."depth"` on SQLite and Postgres clients (probe output below), so the three Team closure reads can be **supported** rather than exempt, at the cost of a small `{ team, depth }` row wrapper in memory.

The biggest finding that CONTEXT.md and the census do not state: **the read-ban reaches 39 operations in 20 suite files, not 28 listings.** The `RecordsContract` suites of `DomainClaims`, `PasskeyCredentials`, `RoleAssignments`, `TwoFactorRecoveryCodes`, the plugin template and the Team CTE reads all declare array-returning operations under `read` [VERIFIED: type-checker enumeration of every `RecordsContract.suite` call, 26 stores, 208 operations]. Under the locked rule those must become `list` or `exempt` in this phase. `PasskeyCredentials.listByUser` is a genuine unordered listing outside the census (user-visible; `Passkey.ts:603`), so the planner needs a `checkpoint:decision` for the seven operations outside the 14 modules.

The second finding: the generated "equal-`createdAt`" case cannot assume the first key is the time key (Team CTE orders by depth first; the template names its column `created`). The runner should take an `arrange` effect per listing that returns **groups of ids in declared order**; expected order is derived from the group order and the code-unit order of ids inside a group, which is independent of the memory comparator (non-circular) and reproduces every existing pin literal.

**Primary recommendation:** Land in this order: (1) census, baseline, check script, pin-to-case map (docs only); (2) additive types in ports/sql/test (`Keyset.Order`, `key` overload plus `text`, `reverse`, `sorted`, `KeysetSql.orderBy`, `list` verdict and its generated cases) with the three existing declarations and the three test files that call `Keyset.key` updated in the same plan; (3) per-plugin adoption in parallel plans, each flipping its `read` verdicts to `list` and deleting its comparator helper; (4) one final plan that turns on the read-ban, removes `Keyset.chronological`, deletes the four `RecordOrderPins` files in a single commit that carries the proof, then spec, docs, template and changeset, then one full Postgres run.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Order declaration (`Keyset.Order`, `key`, `text`) | Ports (`@awthaq/ports`) | none | Pure, no I/O; `UserStore` in ports already holds a declaration at `packages/ports/src/UserStore.ts:185` |
| Memory comparator and `window` | Ports | Records modules (memory adapters call it) | Derived from the declaration |
| SQL `ORDER BY` and row-value seek | SQL (`@awthaq/sql` `KeysetSql`) | Records modules (SQL adapters call it) | Identifier escaping lives with the client (`sql(k.column)`) |
| Generated equal-`createdAt` cases, read-ban | Test (`@awthaq/test` `RecordsContract`, `internal/contract.ts`) | each plugin's `test/contract/*.ts` supplies `arrange` | Contract owns verdicts; stores own how rows are created |
| Wire cursors, `limit`, `offset`, `startIndex` | API/Backend (plugin services and handlers) | none | Unchanged by this phase |
| Spec, docs, changeset | Docs | none | BEH-EA-036, ADR-EA-041 decision 9, `docs/plugin-authoring.md`, `.changeset` |

## Standard Stack

No new package is installed. Everything is existing workspace code and the already-pinned toolchain.

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `effect` (`Order`, `DateTime`, `sql/*`) | catalog (the repo's pinned v4 build) | comparators, statement fragments | already the only comparator/SQL layer used by `Keyset` and `KeysetSql` [VERIFIED: `packages/ports/src/Keyset.ts:9-13`, `packages/sql/src/KeysetSql.ts:13-15`] |
| `@awthaq/ports` `Keyset` | workspace | declaration, window, paginate | the phase extends it |
| `@awthaq/sql` `KeysetSql` | workspace | seek and ORDER BY | the phase extends it |
| `@awthaq/test` `RecordsContract` | workspace | verdicts and runner | the phase extends it |
| `vitest` | 5.0.2 | tests | `RUN  v5.0.2` in `/private/tmp/.../13-research/pg-keyset.log` |
| TypeScript | 7.0.2+effect-tsgo.0.67.4 | type tests (`@ts-expect-error` under `tsc -p tsconfig.test.json`) | [VERIFIED: `npx tsc --version`] |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `Keyset.Order` as a new type | A boolean "ordered" flag on `Declaration` | Locked by CONTEXT; the flag could not state per-key text kind or carry order-only keys |
| Hand-written `ORDER BY` per listing | none | exactly what the phase removes |
| `COLLATE "C"` | none | locked out; SQLite rejects it |

**Installation:** none. **Package Legitimacy Audit:** no external package is installed or recommended by this phase, so the audit table is not applicable ("Packages removed due to SLOP: none; flagged SUS: none").

## Architecture Patterns

### System Architecture Diagram

```
 plugin Records module (one per store)
   const order = Keyset.Order<Row>            <- declared ONCE (keys: column, direction, text, value order, row accessor)
        |                         |
        | memory adapter          | SQL adapter
        v                         v
  Keyset.sorted(order, rows)   KeysetSql.orderBy(order)(sql)   --> "ORDER BY col ASC, col2 ASC"
  (paged: Keyset.window         (paged: KeysetSql.make(declaration).after / .orderBy)
   over Declaration)                      |
        |                                 v
        +---------> same row sequence on every backend (canonical keys) / self-consistent (collation keys)

 RecordsContract suite  --verdict list { order, arrange }-->  runner generates, per backend (memory | SQLite | Postgres):
     arrange(fresh adapter) -> groups of ids in declared order + listed ids
       canonical text key:  expected = groups flattened, ids inside a group by code unit, direction applied  => deepStrictEqual
       collation text key:  contiguity + determinism + adjacent ties ordered by THE BACKEND's own `<` (SQL) or JS `<` (memory)
     type rule: success type is an array / {items: array} => verdict may not be `read`
```

### Recommended Project Structure
```
packages/ports/src/Keyset.ts            # + Order, OrderKey, key overloads, text, reverse, sorted; chronological removed last
packages/sql/src/KeysetSql.ts           # + orderBy(order); make(declaration) reuses it
packages/test/src/internal/contract.ts  # + ListVerdict, `list` in Verdict, classify; generated cases built here
packages/test/src/RecordsContract.ts    # VerdictFor<..> mapped type (read-ban) in `suite`
<each plugin>/src/*Records.ts           # const order = ...; adapters derive
<each plugin>/test/contract/*.ts        # read -> list { order, arrange, cases }
.planning/phases/13-.../13-ORDER-CENSUS.md, 13-order-census-check.sh, 13-BASELINE.md, 13-PIN-MAP.md
```

### Pattern 1: order-only declaration, adapters derive
```ts
// ports (design, compiled in the sketch):
const order: Keyset.Order<ApiKeyRecord> = {
  keys: [
    Keyset.key({ column: "createdAt", direction: "desc", order: DateTime.Order, row: (r: ApiKeyRecord) => r.createdAt }),
    Keyset.key({ column: "id", direction: "desc", text: "canonical", order: Order.String, row: (r: ApiKeyRecord) => r.id }),
  ],
};
// memory:  Keyset.sorted(order, rows)
// SQL:     sql`SELECT * FROM apikey_key WHERE "ownerId" = ${ownerId} ORDER BY ${KeysetSql.orderBy(order)(sql)}`
```

### Pattern 2: paged or cursor-bearing list = `Declaration` (an `Order` plus `cursorOf`)
`WebhookRecords.listDeliveries` becomes `Declaration<DeliveryRecord, { id: string }>` with one key `id desc`; the `before` argument is the cursor: memory `Keyset.window(declaration, rows, { after: Option.fromNullishOr(before).pipe(Option.map(id => ({ id }))), take: limit })`, SQL `seek.after(sql, { id: before })` and `seek.orderBy(sql)` (see Webhooks section).

### Anti-Patterns to Avoid
- **A key with `text: "canonical"` over ids that are not uuid-shaped.** Canonical means exact order is asserted on Postgres too; only fixed-format lowercase ids qualify (BASE-06, `KeysetSql.test.ts:19` comment: "Canonical lowercase uuid-shaped ids order identically by code unit and under a glibc collation").
- **Sorting in SQL on a column that can be NULL.** NULL placement differs between SQLite and Postgres; every key in the census is `NOT NULL` [VERIFIED: the CREATE TABLE statements listed in the census section]. State this as a rule in the `Order` doc comment.
- **A mixed-direction seek.** `KeysetSql.make` refuses it (`packages/sql/src/KeysetSql.ts:36-43`); plain `ORDER BY` has no such limit, so `orderBy(order)` may accept mixed direction while `make` still refuses it for `after`.
- **Deriving the expected order in the generated case from the memory comparator.** Circular; derive it from group order and code-unit id order.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Identifier quoting in ORDER BY | string-concatenated column lists | `sql(k.column)` via `KeysetSql` | doubles embedded quotes and splits dots (probe below) |
| Memory twin of an order | per-module `byCreation`/`newestFirst`/`closeOrder`/`oldestFirst` helpers | `Keyset.sorted(order, rows)` | one comparator per listing, derived |
| Memory twin of a cursor page | filter-then-slice by hand (`WebhookRecords.listDeliveries`) | `Keyset.window` | sort and strictly-after in one place |
| The equal-`createdAt` test | one hand-written pin per listing | the runner's generated case from `list` | the point of ORD-03 |
| String order for text columns in SQL | `COLLATE "C"` | declare `text: "collation"` | locked out |

## Keyset type design (question 2)

**Compiled sketch.** Files in `/private/tmp/claude-502/-Users-mohammadalmechkor-Projects-Perso-awthaq/b70c75c0-4eaa-475e-b4e5-0128d7f5c9a2/scratchpad/13-research/sketch/` (`Keyset2.ts`, `tests.ts`, `tsconfig.json`); `tsc -p tsconfig.json` exits 0 with every `@ts-expect-error` live (a deliberate extra error was reported when appended: `error TS2322: Type '[]' is not assignable to type 'readonly [OrderKey<Row>, ...OrderKey<Row>[]]'`) [VERIFIED: ran with `/Users/mohammadalmechkor/Projects/Perso/awthaq/node_modules/.bin/tsc` 7.0.2].

```ts
export type Direction = "asc" | "desc";
export type Text = "canonical" | "collation";
/** `text` is required exactly when the value type is a string, refused otherwise. */
export type TextOf<V> = [V] extends [string] ? { readonly text: Text } : { readonly text?: never };

export interface OrderKey<Row> {
  readonly column: string; readonly direction: Direction;
  readonly text: Text | undefined;            // undefined for a non-string value
  readonly rows: Order.Order<Row>;            // direction applied, as today (Keyset.ts:58)
}
export interface Key<Row, Cursor> extends OrderKey<Row> {
  readonly against: (row: Row, cursor: Cursor) => Ordering.Ordering;   // unchanged (Keyset.ts:60)
}
export interface Order<Row> { readonly keys: readonly [OrderKey<Row>, ...Array<OrderKey<Row>>] }
export interface Declaration<Row, Cursor> extends Order<Row> {
  readonly keys: readonly [Key<Row, Cursor>, ...Array<Key<Row, Cursor>>];
  readonly cursorOf: (row: Row) => Cursor;
}
interface Spec<Row, V> { column: string; direction: Direction; order: Order.Order<V>; row: (row: Row) => V }
export interface KeyBuilder {
  <Row, Cursor, V>(spec: Spec<Row, V> & { readonly cursor: (cursor: Cursor) => V } & TextOf<V>): Key<Row, Cursor>;
  <Row, V>(spec: Spec<Row, V> & { readonly cursor?: undefined } & TextOf<V>): OrderKey<Row>;
}
export const key: KeyBuilder = ...
```

Type tests the sketch proves (all to be ported to `packages/ports/test/Keyset.types.test.ts`):
- an order-only declaration infers without annotations; a `Declaration` is assignable to `Order<Row>`; a numeric key (`Order.Number`, `column: "c.depth"`) takes no `text`; explicit type arguments `Keyset.key<Row, Cursor, string>(...)` still compile (the form `packages/sql/test/KeysetSql.test.ts:35-46` uses).
- negative: `text` missing on a string key; `text: "canonical"` on a `DateTime` key; `text: "binary"`; `keys: []`; an order-only key inside a `Declaration`.
- read-ban negatives are in the contract section.

**Name collision [VERIFIED: ran].** Inside `Keyset.ts` an exported `interface Order<Row>` cannot coexist with `import * as Order from "effect/Order"`: `error TS2395: Individual declarations in merged declaration 'Order' must be all exported or all local.` Rename the import inside `Keyset.ts` only (for example `import * as Ord from "effect/Order"`). Call sites are unaffected: they reach the type as `Keyset.Order<Row>` and keep `import * as Order from "effect/Order"` (`ImpersonationRecords.ts:33`, `OrganizationRecords.ts:19`, `UserStore.ts:25` all import `effect/Order` and use `Keyset.` qualified names).

**Callers that change** [VERIFIED: grep of `Keyset.(key|Declaration|window|paginate|chronological)` over `packages/*/src`, plus test greps]:
| Site | Change |
|------|--------|
| `Keyset.key` in src: `ImpersonationRecords.ts:185,192`, `OrganizationRecords.ts:58,65`, `UserStore.ts:187,194` (6 calls) | the three `id` keys gain `text: "canonical"`; the three timestamp keys unchanged |
| `Keyset.Declaration` in src: `ImpersonationRecords.ts:183`, `OrganizationRecords.ts:56`, `UserStore.ts:185`, parameter of `KeysetSql.make` (`KeysetSql.ts:33`) | unchanged (still `Declaration`) |
| `Keyset.window` (`ImpersonationRecords.ts:452`, `OrganizationRecords.ts:264`, `UserStore.ts:378`), `Keyset.paginate` | unchanged (take a `Declaration`) |
| Tests that call `Keyset.key` | `packages/ports/test/Keyset.test.ts:16-33` (`idKey`), `packages/ports/test/Keyset.types.test.ts:25-44,48-60`, `packages/sql/test/KeysetSql.test.ts:35-46` (`idKey` with `Order.String`): add `text`. These are the only wire-adjacent edits, none is a cursor golden |
| core `UserStore` consumers | `UserStore.pageOrder` is in ports, so core needs no edit |

New exports: `Keyset.Order`, `OrderKey`, `Text`, `sorted(order, rows)`, `reverse(order)` (flips every direction, recomputing `rows`; Membership `desc`). `Keyset.chronological` is deleted in the final plan (13 callers listed in the census; zero remaining is the gate).

## SQL derivation (question 3)

**(a) API.** In `packages/sql/src/KeysetSql.ts` add `orderBy: (order: Keyset.Order<Row>) => (sql: SqlClient.SqlClient) => Statement.Fragment` producing `sql.csv(keys.map(k => sql\`${sql(k.column)} ASC|DESC\`))` (the exact code already at `KeysetSql.ts:58-61`, lifted). `make(declaration)` reuses it for `Seek.orderBy` and keeps its uniform-direction refusal for `after`. Paged lists keep `Seek`; unpaged lists call `orderBy(order)` once at module level, partially applied to `sql` at adapter build time. Membership builds two (`order` and `Keyset.reverse(order)`). [ASSUMED: names; the mechanism is verified.]

**(b) Qualified columns [VERIFIED: probe `scratchpad/13-research/ident.mjs`, run with node against the repo's `SqliteClient` and `PgClient` layers].** Output verbatim (identical for both clients):
```text
"id" => SELECT "id" ASC []
"c.depth" => SELECT "c"."depth" ASC []
"t.createdAt" => SELECT "t"."createdAt" ASC []
"t.\"createdAt\"" => SELECT "t"."""createdAt""" ASC []
"a\"b" => SELECT "a""b" ASC []
csv => ORDER BY "c"."depth" ASC,"createdAt" DESC
```
So `sql("c.depth")` **splits on the dot and quotes each segment**; embedded quotes are doubled (injection-safe) but a pre-quoted `t."createdAt"` becomes a wrong identifier. A declaration column for a qualified reference is written unquoted: `"t.createdAt"`, `"t.id"`, `"c.depth"`.

**(c) Mixed direction.** No listing needs it [VERIFIED: every ORDER BY in the census is uniform: Membership flips both keys (`MembershipRecords.ts:494,496`); ApiKey, ApiKeyClient, SigningKey, SamlSpKeys, Impersonation are all-desc; Team CTE `c.depth ASC, t."createdAt" ASC, t.id ASC` is all-asc (`TeamRecords.ts:853`)]. Keep the `make` refusal; do not add mixed support.

**(d) Team CTE reads: recommend SUPPORTED.** Cost and mechanism:
- `getDescendants`/`getSubtree` order by `(c.depth, t.createdAt, t.id)` asc; `getAncestors` by `c.depth` alone (`TeamRecords.ts:847,853`). The memory twin computes depth by walking (`ancestorsIn` `:352`, `descendantsIn` `:366-385`).
- Declare `Order<Positioned<TeamRecord>>` with `type Positioned<A> = { readonly team: A; readonly depth: number }` and keys `c.depth` (number), `t.createdAt` (timestamp), `t.id` (`text: "canonical"`). Memory: `descendantsIn` returns positioned rows, `Keyset.sorted` then `.map(p => p.team)`; SQL: `ORDER BY ${orderBy(order)(sql)}` (SQL does not need depth in its row: `SELECT t.*` is unchanged, only the ORDER BY is derived).
- `getAncestors` uses a one-key order (`c.depth`); depth is unique per ancestor so the generated tie case is a chain with no tie (the `arrange` returns one group per level).
- Why not exempt: criterion 4 would leave `RecordOrderPins` cases `TeamRecords.getDescendants` and `getSubtree` (`packages/organization/test/RecordOrderPins.test.ts:77-96`) without a generated home, because an `exempt` verdict carries no cases and an array operation cannot take `read`. Exempt is the fallback if the planner rejects the wrapper; then those two pins must move to hand-written `list.cases` instead of being deleted.
- Cost: one wrapper type, one `Order` in `TeamRecords.ts`, three ORDER BY lines derived, one qualifier convention. Risk: the SQL text changes from `t."createdAt"` to `"t"."createdAt"` (equivalent); no test snapshots SQL text [ASSUMED: not grepped for every snapshot; `Schema.lock.test.ts` snapshots schema, not statements].

## Census at the Phase 13 base (question 1)

**Re-run** `bash .planning/phases/08-baseline-and-go-no-go-measurements/08-order-census-check.sh` at HEAD `3375b7d4`, last line verbatim: `A=43 B=33 rows=42 listings=30 missing=19` (Phase 8: `A=45 B=35`) [VERIFIED: ran]. Hit sets saved in `scratchpad/13-research/hitA.txt` (43 lines) and `hitB.txt` (33 lines). The 19 `missing` lines are line shifts only: `ConnectionRecords.ts:285,286,510`, `OrganizationRecords.ts:68,460`, `TeamRecords.ts:367,368,474,475,847,853,913`, `SamlRecords.ts:248,249,259,260,636,675`, `SealedColumn.ts:296`.

**Changes since Phase 8** (named): Phase 10 removed `ORD-Connection-2` (`ORDER BY domain`, `ConnectionRecords.ts:593`) and `ORD-Saml-2` (`SamlRecords.ts:710`), which gives 28 listings [VERIFIED: no `ORDER BY domain` in hit set A]; Phase 10 moved `ConnectionRecords`/`SamlRecords` lines (Connection `:285-286,:510`, Saml `:248-260,:636,:675`); Phase 11 shifted `TeamRecords` by +2 (`:845`->`:847`, `:851`->`:853`, `:911`->`:913`) and `OrganizationRecords` (`:440`->`:460`, `:67`->`:68`); `SealedColumn.ts:297`->`:296`. Webhook lines (`:560`, `:800`, `:1025-:1125`) and the other modules did not move [VERIFIED: hit sets]. `DomainClaims.ts` (Phase 10) sorts in code on both adapters with no `ORDER BY` and is **not** in the Phase 8 scope (`*Records.ts` only).

### The 28 listings (HEAD lines) and proposed status

Key kinds: `canon` = canonical id (minted by `random.uuidV7()` in every first-party writer [VERIFIED: `grep uuidV7` across the Records modules: Invitation `:177,509`, Organization `:185,383`, OrgRole `:119,325`, Team `:304,564,1024,1234`, Membership `:244,561`; Device client default `dc_${uuidV7}` `DeviceAuthorization.ts:809`; API client `svc_${uuidV7}` `ApiKey.ts:1016`; signing key `uuidV7` `KeyRing.ts:127`]), `coll` = collation-defined text, `ts` = timestamp column (TIMESTAMPTZ on Postgres, TEXT ISO on SQLite, `NOT NULL` in every table below).

| # | Operation | SQL (file:line) | Memory twin (file:line) | Order today | Keys (all `NOT NULL`) | Paged | Proposed status |
|---|-----------|-----------------|-------------------------|-------------|-----------------------|-------|-----------------|
| 1 | `OrganizationRecords.listPage` | `OrganizationRecords.ts:460` `ORDER BY ${seek.orderBy(sql)}` | `:264` `Keyset.window(pageOrder, ...)` | `(createdAt, id)` asc | ts, canon id | keyset | already a `Declaration` (`pageOrder` `:56-76`); id key gains `text: "canonical"` |
| 2 | `OrganizationRecords.listByIds` | `:369-373` `WHERE id IN`, no ORDER BY | `:273-276` argument order, duplicate ids duplicated | none | ts, canon id | no | **adopt** `(createdAt, id)` asc; memory must iterate the map filtered by the id set (dedupe) to match SQL `IN` |
| 3 | `MembershipRecords.listByOrganization` | `:494` desc, `:496` asc | `applySort :193-205`, `applyPage :207-215` | `(createdAt, id)` per `sortDirection` | ts, canon id | LIMIT/OFFSET | **adopt** `order` and `Keyset.reverse(order)`; offset stays (ORD-04) |
| 4 | `MembershipRecords.listByUser` | `:499-503` no ORDER BY (statement also feeds the owned count at `:599`) | `:330-333` HashMap order | none | ts, canon id | no | **adopt** asc |
| 5 | `InvitationRecords.listByOrganization` | `:450-455` | `:257-262` | none | ts, canon id | no | **adopt** asc |
| 6 | `InvitationRecords.listByEmail` | `:457-461` | `:264-269` | none | same | no | **adopt** asc |
| 7 | `InvitationRecords.listByInviter` | `:463-468` | `:271-276` | none | same | no | **adopt** asc |
| 8 | `OrgRoleRecords.listByOrganization` | `:286-291` | `:169-174` (`countByOrganization` reads it at `:177`) | none | same | no | **adopt** asc |
| 9 | `TeamRecords.listTeamsByOrganization` | `:913` | `:469-481` (chron `:474-475`) | `(createdAt, id)` asc | ts, canon id | no | adopt |
| 10 | `TeamRecords.listTeamMembers` | `:971-975` | `:710-714` | none | ts, canon id | no | **adopt** asc |
| 11 | `TeamRecords.listTeamsByUser` | `:985-992` (join) | `:717-` | none | ts, canon id | no | **adopt** asc; the join (`organization_team t` with `organization_team_membership tm`) has an `id` column on both tables, so the declaration's columns must be qualified (`t.createdAt`, `t.id`) |
| 12 | `ConnectionRecords.listByOrganization` | `:510` | `:280-294` (chron `:285-286`) | `(createdAt, id)` asc | ts, canon id | no | adopt |
| 13 | `ImpersonationRecords.list` | `:683` seek | `:452` window | `(startedAt, id)` desc | ts, canon id | keyset | already a `Declaration` (`pageOrder :183-202`, `seek :204`); id key gains `text` |
| 14 | `ApiKeyClientRecords.listByOwner` | `:204` | `newestFirst :78-79` | `(createdAt, clientId)` desc | ts, **coll** clientId | no | adopt (collation) |
| 15 | `ApiKeyRecords.listByOwner` | `:248` | `newestFirst :99-100` | `(createdAt, id)` desc | ts, canon id | no | adopt |
| 16 | `DeviceClientRecords.list` | `:142` | `oldestFirst :57-58` | `(createdAt, clientId)` asc | ts, **coll** clientId (supplied or `dc_<uuidv7>`, `DeviceAuthorization.ts:809`) | no | adopt (collation) |
| 17 | `DeviceGrantRecords.listByUser` | `:376` | `:216-217` | `(createdAt, id)` asc | ts, canon id | no | adopt |
| 18 | `SigningKeyRecords.listVerifiable` | `:480` | `newestFirst :171-172` | `(createdAt, kid)` desc | ts, **coll** kid | no | adopt (collation). `findCurrent` (`:470`, `LIMIT 1`) is not an array: it must also use the same `order` (one declaration per listing) and stays out of the `list` verdict |
| 19 | `SamlRecords.listByOrganization` | `:636` | `byCreation :247-253` | `(createdAt, id)` asc | ts, canon id | no | adopt |
| 20 | `SamlRecords.listSpKeys` | `:675` | `newestFirst :258-264` | `(createdAt, id)` desc | ts, canon id | no | adopt |
| 21 | `SamlRecords.findSessions` | `:677-686` no ORDER BY | `:469-480` filter over the append-ordered `sessions` array | none (memory insertion order, SQL heap) | ts, `sessionId` (= core session id, `uuidV7` at `Sessions.ts:688`) canon | no | **adopt** `(createdAt, sessionId)` asc |
| 22 | `ScimRecords.listConnections` | `:552` | `:228-236` via `byCreation :174-183` | `(createdAt, id)` asc | ts, canon id | no | adopt |
| 23 | `ScimRecords.list` | `:610` `LIMIT OFFSET` (`listLinks :600-612`) | `:390-397` | `(createdAt, resourceId)` asc | ts, canon resourceId | LIMIT/OFFSET | adopt; offset stays (ORD-04) |
| 24 | `ScimRecords.linksOfResource` | `:620` (`:613-621`) | `:448-455` | `(createdAt, scimConnectionId)` asc | ts, canon | no | adopt |
| 25 | `WebhookRecords.listEndpoints` | `:1025` | `:588-` | `(createdAt, id)` asc | ts, canon id | no | adopt |
| 26 | `WebhookRecords.listEnabledEndpoints` | `:1032` | `:593-` | same | same | no | adopt |
| 27 | `WebhookRecords.listDeliveries` | `:1117` (query `:1101-1119`) | `:787-803`, `localeCompare` at `:800` | `id` desc, `before` is `id <` | canon id (minted `uuidV7`: `WebhookDelivery.ts:119`, `Webhooks.ts:806`) | hand-rolled cursor | **adopt a `Declaration<DeliveryRecord, { id }>`** (below) |
| 28 | `WebhookRecords.listBySubject` | `:1125` (`bySubject :1121`) | `:826-` | `(createdAt, id)` asc | ts, canon id | no | adopt |

Time and id columns of the nine unordered tables [VERIFIED: CREATE TABLE reads]: `organization_org(id TEXT PRIMARY KEY, "createdAt")`, `organization_membership(id, "createdAt")`, `organization_invitation(id, "createdAt")`, `organization_role(id, "createdAt")`, `organization_team(id, "createdAt")`, `organization_team_membership(id TEXT PRIMARY KEY, ..., "createdAt")` (`OrganizationMigrations.ts:223-234`), `saml_session("sessionId" TEXT PRIMARY KEY, ..., "createdAt" TIMESTAMPTZ NOT NULL | TEXT NOT NULL)` (`Saml.ts:309-325`, with an existing `saml_session_created_at` index). **No table lacks a time or id-like column, so no migration is needed.** (A composite index for the new ORDER BYs is a performance option, not required; migrations are append-only, so it is a one-way door left out unless the planner asks: [ASSUMED] tables are small and the previous statements were unindexed for these orders.)

### Exempt or out-of-scope order sites (kept with reasons)

| Site | Kind | Status |
|------|------|--------|
| `WebhookRecords.claimDue` SQL `:1088` (`ORDER BY d."nextAttemptAt", d.id`), memory `:543-562` (`localeCompare` at `:560`) | queue | **exempt (queue claim)**, verdict stays `atomic`+`race` (array success type but not `read`); memory drops `localeCompare` for a code-unit compare (`Order.String`), so the three-way id disagreement in the Phase 8 census closes. Reasoned: SQL `d.id` is the database collation, memory code unit; the minted `uuidV7` ids agree |
| `ImpersonationRecords` ledger `:548,:569`, `rowsAll :575`, `closeExpired` (`closeOrder :249-256`, statement `:662`) | ledger and internal | exempt (hash chain; set read; closeExpired is `atomic`) |
| `SigningKeyRecords.findCurrent` `:470` | latest-one | uses the listing's `order` (see row 18), no verdict change |
| `SigningKeyRecords` `canonical` JWK key sort `:195` | internal | exempt, not a row order |
| `TeamRecords` set reads `:995`, `:1005`, used at `:1312`, `:1330` | internal id sets | exempt |
| `TeamRecords.getAncestors/getDescendants/getSubtree` (`:847`, `:853`) | CTE | **supported** (recommendation above); fallback exempt |
| Core stores (`UserStoreSql :202`, `SessionStoreSql :204,:210,:302`, `AccountStoreSql :149`, `AuditLogStoreSql :114,:137,:156`), `Migrations.ts:175`, `BetterAuthSource.ts:263,:272`, `SealedColumn.ts:296`, `TestSql.ts :263,:303,:329`, `contractRunner.ts:190` | outside Records | unchanged (Phase 8 reasons stand) |
| `TwoFactorStore.ts:517` (`listUnused`, `ORDER BY id`) | record store outside `*Records.ts` | see "Operations outside the census" |

### Operations outside the census that the read-ban reaches [VERIFIED: type-checker enumeration; per-operation SQL and memory read]

| Operation (suite file) | Today | Recommendation |
|------------------------|-------|----------------|
| `DomainClaims.routes`, `DomainClaims.domainsOf` (`organization/test/contract/DomainClaims.ts`) | both adapters sort **in code** with `toSorted(byProtocol)` and `toSorted()` (`DomainClaims.ts:189,197,304,319`); comment at `:318`: "Never SQL ORDER BY for an answer: Postgres collation is not code-unit order (BASE-06)" | `exempt` with that reason (no `createdAt`; a derived `ORDER BY` would contradict a Phase 10 decision). Open question OQ-2 |
| `PasskeyCredentials.listByUser` (`PasskeyCredentials.ts:175-178` memory `HashMap.values`, `:378-381` SQL no ORDER BY; consumed at `Passkey.ts:603`) | **unordered** user-visible list; record has `createdAt` (`:50`); `id` is an authenticator credential id (not uuid-shaped) | recommend **adopt** `(createdAt, id)` asc with `text: "collation"`; needs the checkpoint decision (not among the nine locked listings) |
| `RoleAssignments.roleNames`, `holders`, `outside` | set reads, no ordering, table has `createdAt` but records return names/ids (`RoleAssignments.ts:30-44,146-179,200-205`) | `exempt` ("set read, consumers use it as a set" - ASSUMED, consumers not read) |
| `TwoFactorRecoveryCodes.listUnused` (`TwoFactorStore.ts:302-309` memory insertion order; `:511-519` SQL `ORDER BY id`) | order unobservable per Phase 8 (`SecondFactor.ts:394` verifies every hash with no early exit, as recorded in 08-ORDER-CENSUS.md) | `exempt` with that reason |
| `ImpersonationRecords.closeExpired`, `TeamRecords.removeUserFromOrganizationTeams`, `WebhookRecords.claimDue` | array success but verdict `atomic`+`race` | unaffected (the ban is on `read`) |
| plugin template `Template.NoteRecords.listByOwner` | memory insertion order, SQL `ORDER BY created ASC` (no tie-break; column is `created`) (`Template.ts:175-180, 224-226`) | adopt `(created, id)` asc, canonical id (`uuidV7`, line not re-read, ASSUMED) |

### Adapting the census check (`13-order-census-check.sh`)

Path: `.planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh`, document `13-ORDER-CENSUS.md` (same table shape plus a `Phase 13 status` column whose value must match `^adopt` or `^exempt: .+`). It keeps the Phase 8 token check (every non-comment `ORDER BY` and memory-sort hit appears as `file:line` in a table row) and adds [ASSUMED: design]:
1. hit set B regex extended with `Keyset\.sorted|Keyset\.reverse|toSorted\(`, and a hit set C scanning `packages/*/src/*.ts` (not only `*Records.ts`) for `toSorted\(|\.sort\(` inside files that define a `RecordsContract` store (catches `DomainClaims.ts`, `PasskeyCredentials.ts`, `TwoFactorStore.ts`);
2. every `listing` row has a status; count of listings equals the stated `**Listing count:** 28`;
3. an `--end` mode for the closing plan: zero `Keyset.chronological` and zero `localeCompare` anywhere under `packages/*/src`, and no hand-written `ORDER BY` line in `packages/*/src/*Records.ts` except lines cited by `exempt` rows (the end-state of "every listing adopts or is exempt");
4. mutation run recorded as Phase 8 did (delete one row, exit 1).

## Offset and startIndex (question 4)

- Membership: SQL `listByOrganizationQuery` (`MembershipRecords.ts:483-497`) takes `descending`, `limit`, `offset` and writes two literal ORDER BY statements; memory `applySort` (`:193-205`, sorts with `Keyset.chronological` flipped for desc) then `applyPage` (`:207-215`, slice offset and limit). Derivation: `const ascending = order; const descending = Keyset.reverse(order)`; SQL `ORDER BY ${KeysetSql.orderBy(r.descending ? descending : ascending)(sql)} LIMIT ${r.limit} OFFSET ${r.offset}`; memory `Keyset.sorted(r.descending ? descending : ascending, rows)` then the unchanged `applyPage`. Pins: `packages/organization/test/contract/MembershipRecords.ts:299-345` ("honours sortDirection desc, and pages after ordering (plan 24 R1)") [VERIFIED: grep]; wire `sortDirection` is `Schema.Literals(["asc", "desc"])` (`OrganizationApi.ts:143`) and flows through `OrganizationHandlers.ts:243`.
- SCIM: SQL `listLinks` (`ScimRecords.ts:600-612`) `ORDER BY "createdAt", "resourceId" LIMIT ${r.limit} OFFSET ${r.offset}`; memory `:390-397` `byCreation` then slice, and `total`. Derivation identical (`orderBy(order)`). Wire: `ScimRecords.ResourcePage` (`{ items, total }`, `ScimRecords.ts:74`) and SCIM `startIndex`/`count` pinned by `packages/scim/test/ScimHttp.test.ts:278-286`, `ScimUsers.test.ts`, `ScimGroupsListing.test.ts:44` (`{ startIndex: 10_001, count: 1 }`), and `features/features/13-enterprise-federation/30-scim.feature:681-685` ("A list is a ListResponse with a 1-based startIndex"). None reads `Keyset` internals.
- The order stays total, so offset windows are stable: `scim_resource` primary key is `("scimConnectionId", kind, "resourceId")` (`Scim.ts:549-560`), so `(createdAt, resourceId)` is total within one connection and kind; `linksOfResource` `(createdAt, scimConnectionId)` is total within one kind and resource.

## WebhookRecords (question 9)

| Site | Memory | SQL | Disagreement |
|------|--------|-----|--------------|
| `claimDue` | `.sort((a, b) => millis(a.nextAttemptAt) - millis(b.nextAttemptAt) \|\| a.id.localeCompare(b.id))` (`WebhookRecords.ts:558-561`), with the comment "shortcut: ids by locale, not code unit like `byCreation`" | `ORDER BY d."nextAttemptAt", d.id LIMIT` (`:1088`), database collation | memory locale, SQL database collation, `byCreation` code unit: three id orders |
| `listDeliveries` | filter `row.id < before` (code unit, `:794`) then `.sort((a, b) => b.id.localeCompare(a.id))` (`:800`) then `slice(0, limit)` | `AND id < ${r.before}` and `ORDER BY id DESC LIMIT` (`:1113-1118`), both in the database collation | memory filters by code unit and sorts by locale (self-inconsistent); SQL filters and sorts by the same collation (self-consistent) |

Change that makes paging agree with itself: `listDeliveries` adopts `const deliveryOrder: Keyset.Declaration<DeliveryRecord, { readonly id: string }>` (one key `id desc`, `text: "canonical"`, `cursorOf: row => ({ id: row.id })`); memory: `Keyset.window(deliveryOrder, filteredRows, { after: Option.map(Option.fromNullishOr(before), id => ({ id })), take: limit })`; SQL: `seek.after(sql, { id: before })` replaces the literal `id < ...`, and `ORDER BY ${seek.orderBy(sql)}`. Sort and strictly-after share one comparator in memory, and one collation in SQL. The operation keeps its array result, `limit` (no clamp is added: `Keyset.paginate`'s clamp would change behaviour), and the `before` argument, so no wire change. Delivery ids are canonical: minted by `random.uuidV7()` (`WebhookDelivery.ts:119`, `Webhooks.ts:806`), though `NewDelivery.id` is caller-supplied, which is what the `localeCompare` shortcut comment warns about. `claimDue` keeps its verdict and drops `localeCompare` (compare with `Order.String` or the `<` pair). `byCreation` (`:314-323`) is deleted when `Keyset.chronological` goes.

## Contract `list` verdict (questions 5 and 6)

**Current machinery** [VERIFIED: `packages/test/src/internal/contract.ts:28-36,42-50,60-84`; `RecordsContract.ts:88-137`; `internal/storeContract/suite.ts:22-35`]: `Verdict<R> = { read } | { write } | { atomic, race } | { exempt: string }`; `Operations<Shape>` keeps functions and `Effect`-valued members; `classify` maps verdicts to `Entry { operation, verdict, case }` named `<operation> [<verdict>]: <case>`; `RecordsContract.suite` types `operations` as `{ [K in keyof Operations<NoInfer<Shape>>]: Verdict<Id | Base | R> }` and `StoreContract` (core stores) uses the same `Verdict` in `storeContract/suite.ts:29`.

**Design (type-checked in the sketch).** Put the new variant in the shared union so `classify` handles it, and apply the ban only in `RecordsContract.suite`, so `StoreContract` suites are untouched:
```ts
// internal/contract.ts (design)
export interface ListVerdict<Row, R> {
  readonly list: {
    readonly order: Keyset.Order<Row>;
    /** Writes rows on a fresh adapter and returns groups of ids in declared order plus what the listing answers. */
    readonly arrange: Effect.Effect<{ readonly groups: ReadonlyArray<ReadonlyArray<string>>; readonly listed: ReadonlyArray<string> }, unknown, R>;
    readonly cases?: ReadonlyArray<Case<R>>;     // the old `read` cases (filters, tenancy confinement, ...)
  };
}
// RecordsContract.ts (design)
type SuccessOf<F> = F extends (...a: never) => Effect.Effect<infer A, infer _E, infer _R> ? A
                  : F extends Effect.Effect<infer A, infer _E, infer _R> ? A : never;
type IsListing<A> = [A] extends [never] ? false
  : [A] extends [ReadonlyArray<unknown>] ? true
  : [A] extends [{ readonly items: ReadonlyArray<unknown> }] ? true : false;
type VerdictFor<F, R> = IsListing<SuccessOf<F>> extends true
  ? Exclude<Verdict<R>, { readonly read: unknown }> | ListVerdict<RowOf<SuccessOf<F>>, R>
  : Verdict<R> | ListVerdict<RowOf<SuccessOf<F>>, R>;
// suite(): operations: { [K in keyof Operations<NoInfer<Shape>>]: VerdictFor<Operations<Shape>[K], Id | Base | R> }
```
The `{ items: ReadonlyArray }` branch makes `Keyset.Page` and SCIM's `ResourcePage` (`{ items, total }`) listings; a bare `Keyset.Page` check alone would let `ScimRecords.list` keep `read`. `Entry["verdict"]` gains `"list"`. [VERIFIED: sketch compiled with negatives: `listByOwner: { read: [fresh] }` error, `page: { read: [fresh] }` error, `all: { read: [fresh] }` (an `Effect`-valued member) error; `findById` (Option-like) keeps `read`.]

**How a compile-time refusal is tested.** Follow `packages/test/test/RecordsContract.types.test.ts`: builders that are never called, `// @ts-expect-error - ...` above the offending operation, `tsc -p tsconfig.test.json` as the assertion, a token `it(...)` to make the file a suite. Fixtures live in `packages/test/test/support/Counters.ts` (`CounterRecords`, `TagRecords`); add a store with an array-valued, a page-valued and an `Effect`-valued member there (never cross a data file into src) [ASSUMED: Counters has no array operation today; not read].

**What the ban touches [VERIFIED: `scratchpad/13-research/ops2.cjs` over all 26 `RecordsContract.suite` calls, 208 operations]:** 39 operations currently `read` with an array or page success type, in these files: ImpersonationRecords `list`; ApiKeyClientRecords, ApiKeyRecords `listByOwner`; DeviceClientRecords `list`; DeviceGrantRecords `listByUser`; SigningKeyRecords `listVerifiable`; ConnectionRecords `listByOrganization`; DomainClaims `routes`, `domainsOf`; InvitationRecords x3; MembershipRecords x2; OrgRoleRecords; OrganizationRecords `listPage`, `listByIds`; TeamRecords `listTeamsByOrganization`, `getAncestors`, `getDescendants`, `getSubtree`, `listTeamMembers`, `listTeamsByUser`; PasskeyCredentials `listByUser`; RoleAssignments `roleNames`, `holders`, `outside`; SamlRecords x3; ScimRecords `listConnections`, `list`, `linksOfResource`; TwoFactorRecoveryCodes `listUnused`; WebhookRecords `listEndpoints`, `listEnabledEndpoints`, `listDeliveries`, `listBySubject`; template `listByOwner`. Array success under `atomic`: `closeExpired`, `removeUserFromOrganizationTeams`, `claimDue` (unaffected). Core stores (`StoreContract`) do not adopt: cost is an equal pass over `UserStore`, `AccountStore`, `SessionStore`, `AuditLog` listings whose orders are already declared in BEH-EA-036; recorded as out of scope [ASSUMED: not enumerated].

### The generated equal-`createdAt` case (question 6)

What the runner needs per listing (supplied in `list.arrange`): an `Effect` that, on a fresh adapter, writes rows so that **group 0 sorts before group 1 under the first declared key, and ids within a group tie on every key but the last**, then calls the listing and returns the listed ids. Arrangement mirrors the pins: under `TestClock` all writes between `TestClock.adjust("1 millis")` calls share one instant; write the early group first, `adjust`, then the tied group in scrambled id order (`C, A, B`) [VERIFIED: the pin shape `packages/organization/test/RecordOrderPins.test.ts:46-58`: `X` at t0, `adjust("1 millis")`, then `C`, `A`, `B`, plus a row of another scope that must not appear]. Ids: supplied canonical ids (`019a8f00-0000-7000-8000-00000000000{1,2,3,9}`) where the store accepts them (connections, saml, scim, webhook endpoints and deliveries, team `input.id`), the store's minted ids sorted by code unit otherwise (as the pin `tree` does, `:63-69`) [VERIFIED].

Expected order (independent of the memory comparator): flatten `groups`, with ids inside a group sorted by JS code-unit compare (`Array.prototype.sort()` default) in the direction of the last key; reverse the group order when the first key is `desc`. This reproduces every pin literal (`[X, A, B, C]` ascending; `[C, B, A, X]` for `listSpKeys` descending).

Assertions per text kind:
| Key kind | memory | SQLite | Postgres |
|----------|--------|--------|----------|
| canonical (ids uuid-shaped) | `deepStrictEqual(listed, expected)` | same | same (BASE-06: canonical ids order identically under `en_US.utf8`) |
| collation (`kid`, `clientId`, passkey credential id) | adjacent tied ids satisfy JS `<` in the tie direction (the memory comparator is code unit by construction) plus determinism (two reads equal) and group contiguity | adjacent tied ids satisfy the backend `<` (SQLite's default BINARY collation equals code-unit order for BMP text; ASSUMED from SQLite documentation, not re-run) plus the same two | adjacent tied ids satisfy the **database's own** `<` evaluated through the ambient `SqlClient` (`en_US.utf8`; never compared to JS order), plus determinism and contiguity |
Use BASE-06's own strings for the tied group: `key-1`, `Key-1`, `key_1`, `KEY1`, `key10`, `key2` ; `08-COLLATION.md` records the Postgres (`en_US.utf8`) order verbatim as `2025-a, -k, _k, key-1, key_1, Key-1, Key_1, KEY1, key10, key2` and the JS code-unit order as `-k, 2025-a, KEY1, Key-1, Key_1, _k, key-1, key10, key2, key_1`; "`SEEK|kid|consistent=t`" is the evidence that the `(k, id) >` row-value seek is self-consistent with `ORDER BY k, id`, which the paged listings' case reuses (page concatenation at limits 1..n equals one full read). The SQL `<` check needs `SqlClient`, so it runs only when the case's context provides it (`Effect.serviceOption`), as the `sql` cases in `RecordsContract.suite` do. [ASSUMED: design; BASE-06 results are VERIFIED in `08-COLLATION.md`.]

`StoreContract`-style type of R: the `arrange` effect requires `Id | Base | R` like every case. No new runner infrastructure: `classify` expands a `list` verdict into entries `<op> [list]: ...` (the generated case plus `cases`), and `RecordsContract.run` already registers entries on memory and SQL (SQLite or Postgres under `AWTHAQ_POSTGRES_URL`) with a fresh adapter per case (`RecordsContract.ts:259-294`).

## RecordOrderPins (question 7)

The four files hold 11 cases per mode (22 registered tests) [VERIFIED: read all four]:
| Pin file: case | Listing | Rows and literal order | Generated home |
|----------------|---------|-------------------------|----------------|
| organization: `ConnectionRecords.listByOrganization` | #12 | X at t0; C, A, B at t0+1ms; other org excluded; `[X, A, B, C]` | `list` on `ConnectionRecords.listByOrganization` |
| organization: `TeamRecords.getDescendants` | CTE | root; c1..c3 at t+1; g1, g2 at t+2; `[...children sorted, ...grandchildren sorted]` | `list` on `getDescendants`, groups by depth |
| organization: `TeamRecords.getSubtree` | CTE | `[root, ...below]` | `list` on `getSubtree`, root group first |
| saml: `SamlRecords.listByOrganization` | #19 | `[X, A, B, C]` | `list` |
| saml: `SamlRecords.listSpKeys` | #20 | X t0; C, A, B t+1; desc: `[C, B, A, X]` | `list` (desc, groups reversed) |
| scim: `ScimRecords.listConnections` | #22 | `[X, A, B, C]` | `list` |
| scim: `ScimRecords.list` | #23 | links at t0 and t+1 by `resourceId`; `[X, A, B, C]`, `total` 4 | `list` (offset window plus the existing `total` case kept in `cases`) |
| scim: `ScimRecords.linksOfResource` | #24 | by `connectionId`; `[X, A, B, C]` | `list` |
| webhooks: `listEndpoints` | #25 | `[X, A, B, C]` with another tenant excluded | `list` |
| webhooks: `listEnabledEndpoints` | #26 | same under the relay grant | `list` |
| webhooks: `listBySubject` | #28 | deliveries by subject | `list` |

Phase 10 edited two of these files (`599f487c test(10-04)`, `f580f018 test(10-05)`: the input helper lost `emailDomains`), so "never edited" is false for the helper only; the literals did not change [VERIFIED: `git log` on the files].

Proof before deletion (one commit): (1) `13-PIN-MAP.md` holds the table above with generated test names; (2) a script `13-pin-map-check.sh` extracts each pin `it.effect("...")` title from the four files and asserts it appears in the map, and asserts every mapped generated test name appears in `pnpm exec vitest run --reporter=json` output for the owning package; (3) a mutation per distinct shape (asc, desc, OFFSET, CTE, collation), by temporarily flipping a tie-break in `src` and recording that the pin and its generated case both fail (Phase 8's mutation-run precedent); (4) the deletion commit only removes the four files and adds the map's final state. The nine unordered listings have no pin to move (today's order is arbitrary), so their generated cases land in the same commit as their adoption: this is the one exception to "pins before moves" and the plan must say so.

## Wire goldens (question 10)

`packages/admin/test/KeysetCursors.test.ts`, `KeysetHttp.test.ts`, `KeysetPins.test.ts` pin cursor bytes and limits through `AdminApi.UserCursorSchema`, `AdminTenantsApi.OrganizationCursorSchema`, `ImpersonationRecords.ImpersonationCursor`, `OrganizationRecords.OrganizationCursor`; none imports `Keyset` or reads `Declaration` internals [VERIFIED: import lists]. They depend on the cursor types, `cursorOf` (`{ createdAt, id }`, `{ startedAt, id }`) and `Keyset.paginate`/`window` behaviour, all unchanged. The type change touches only the `id` key spec (adds `text`), so they pass unedited. The tests that do change are `Keyset.test.ts`, `Keyset.types.test.ts`, `KeysetSql.test.ts`, which call `Keyset.key` directly; they are not wire goldens and their edit is a named `Pin change:` commit (they add `text` to string keys only).

## Plugin template and docs (question 11)

Template: `examples/plugin-template/src/Template.ts` has one listing, `NoteRecords.listByOwner` (`:129-132` interface, memory `:175-180` filter over insertion order, SQL `:224-226` `ORDER BY created ASC`, no tie-break); contract suite `test/contract/NoteRecords.ts` verdict `listByOwner: { read: [...] }` (`:79-97`). Changes: declare `const order: Keyset.Order<NoteRecord> = { keys: [created (DateTime.Order), id (canonical)] }`, memory `Keyset.sorted(order, rows)`, SQL `ORDER BY ${KeysetSql.orderBy(order)(sql)}`, suite verdict `list: { order, arrange, cases }`. The template's column is `created`, not `createdAt`: another reason the runner must not hard-code the time key. Tests that exercise it: `examples/plugin-template/test/Template.test.ts`, `Contract.test.ts` (runs `runPluginContractTests` with the suite), `Schema.lock.test.ts` (no schema change, so `schema.sqlite.json` is untouched) [VERIFIED: files listed]. Docs: `docs/plugin-authoring.md:245` lists the four verdicts (`read`, `write`, `atomic`, `exempt`) and `:243` the atomic rule; add a "A listing declares its order once" paragraph and the `list` verdict beside it, quote the template; `packages/test/README.md:10` also lists the verdicts and is covered by `pnpm check:readmes`; `spec/overview.md:141` lists Keyset members including `chronological` and must change.

## Spec (question 12)

- BEH-EA-036 lives at `spec/behaviors/05-persistence-stratum.md:97`; document control at `:5-13` (Revision `1.15`, Effective Date `2026-12-02`, Change History a single long cell appended per revision, last entry `1.15 (2026-12-02): BEH-EA-035: ...`). The sentence to reconcile (verbatim, in the "Collation and precision" paragraph): "`COLLATE "C"` on the id column is the fallback if CI shows drift." The lock-out: `.planning/REQUIREMENTS.md:82` ("`COLLATE "C"` on any key | User kept the v1.0 lock-out on 2026-12-01") and `:95` ("`COLLATE "C"` stays locked out; non-id text keys are collation-defined"); STATE.md:110. Revision 1.16 should say: no `COLLATE "C"` fallback; canonical ids assert exact order; collation-defined keys assert self-consistency; a listing declares its order once; the membership offset follow-up sentence in the same BEH ("organization membership offset paging is a deferred follow-up", and "(the organization membership listing) still pages by offset and is outside this requirement; converting it is a deferred follow-up") is updated to say offset stays on the wire with a derived ORDER BY.
- ADR-EA-041 `spec/decisions/041-domain-store-ports.md` decision 9 (`:50`) states "(`read`, `write`, `atomic` with at least one `race` case, `exempt` with a reason)": add `list`; bump the revision (document control `1.9` at `:8`) and add a revision note near `:84`. No ADR states the order rule today beyond BEH-EA-036 [VERIFIED: grep of `spec/decisions`].
- `spec/traceability.md:271-276` rows for `Keyset.test.ts`, `Keyset.types.test.ts`, `KeysetSql.test.ts`, the three admin goldens must keep existing paths (`pnpm spec:verify:strict` check "a test path that no longer exists"); add rows for any new test files (for example `packages/test/test/RecordsContract.list.test.ts`); the `05` row at `:31` names `Keyset.ts` and `KeysetSql.ts`. `spec/overview.md:141` text edit. `pnpm spec:verify:strict` at the Phase 13 base: `PASS: 32   FAIL: 0   SKIP: 0` [VERIFIED: ran]; the `<!-- surface:ports -->` check compares module names, not `Keyset` members.
- v1.0 follow-up: `.planning/milestones/v1.0-FOLLOWUP.md:30`: "`kid` for remote signing keys may be a non-canonical string whose Postgres collation order can differ from memory's code-unit order on equal `createdAt` (canonical uuidv7: 0 of 20000 differ). Not fixed: `COLLATE "C"` is locked out and SQLite rejects it." Close it by appending a status (accepted: collation-defined, self-consistency asserted, Phase 13) in that file; it is a planning file, so the executor edits it (not this research).

## Changeset (question 13)

`.changeset/config.json` has a single `"fixed"` group holding every `@awthaq/*` package, so all bump together to the highest level [VERIFIED: `.changeset/config.json`]; the list below drives the changelog text and the `Migration:` lines (existing style: frontmatter, prose, one `Migration:` line per reshaped export, as `.changeset/tenancy-catalogue.md`).
| Package | Change | Level |
|---------|--------|-------|
| `@awthaq/ports` | `Keyset.Order`, `OrderKey`, `Text`, `sorted`, `reverse`; `Keyset.key` requires `text` on string keys; `Keyset.chronological` removed | minor |
| `@awthaq/sql` | `KeysetSql.orderBy` | minor |
| `@awthaq/test` | `list` verdict; array/page operations cannot take `read` | minor |
| organization, saml, scim, webhooks, api-key, device-authorization, jwt, admin | deterministic orders, comparators replaced | minor for organization (nine orders change), saml, scim (behaviour), patch otherwise; collapsed by `fixed` |
| passkey (if adopted), two-factor, roles, core | suites or order only | patch |
`Migration:` lines needed: `Keyset.chronological` removed (use `Keyset.sorted` with an `Order`); `Keyset.key` string keys take `text`; a `RecordsContract` operation with an array or page result takes `list` or `exempt`, not `read`; `InvitationRecords`/`OrgRoleRecords`/`MembershipRecords.listByUser`/`TeamRecords`/`SamlRecords.findSessions`/`OrganizationRecords.listByIds` answer `(createdAt, id)` ascending (callers relying on argument order or insertion order change; `OrganizationDirectory.listForUser` (`OrganizationDirectory.ts:~212`) feeds `listByIds` the memberships' order today); third-party adapters of these stores must match. No data or schema migration.

## Common Pitfalls

### Pitfall 1: the read-ban reaches stores outside the census
**What goes wrong:** the type rule fails `tsc` in seven suite files nobody planned to touch (DomainClaims, Passkey, Roles, TwoFactor, template, plus the Team CTE reads). **Why:** the census scope was `*Records.ts`. **Avoid:** decide the seven operations first (OQ-2) and convert every suite before enabling the ban in the final plan. **Warning sign:** `tsc -p tsconfig.test.json` errors in `packages/*/test/contract/*.ts` after the type lands.

### Pitfall 2: SQLite vs Postgres collation in the generated collation case
**What goes wrong:** asserting a JS-sorted literal for `kid` passes memory and SQLite and fails Postgres (14 of 45 pairs differ: `08-COLLATION.md`). **Avoid:** canonical ids only for exact literals; collation keys use the backend's own `<`. **Warning sign:** a test that passes `pnpm test` and fails `pnpm test:pg` on the Debian image.

### Pitfall 3: `listByIds` duplicates and ordering
Memory returns one row per element of `ids` (duplicates duplicated); SQL `IN` returns each row once. Make memory iterate the map filtered by `new Set(ids)` before sorting. `OrganizationDirectory.listForUser` passes the memberships' organization ids and can contain duplicates only if a user has two memberships in one organization (primary key forbids it at SQL; ASSUMED for memory).

### Pitfall 4: qualified columns copy the quoted form
`t."createdAt"` as a column string yields `"t"."""createdAt"""` (probe). Write `t.createdAt`.

### Pitfall 5: moving a comparator changes behaviour on non-canonical ids
`Keyset.chronological` compared ids by code unit in memory; SQL used the database collation. Derived memory sorts keep code unit; the generated collation case does not require agreement across backends, only self-consistency. Do not "fix" the difference with `COLLATE "C"` (locked out).

### Pitfall 6: the pins' `X` early-row trick
Pins write `X` first and the tied group after `TestClock.adjust("1 millis")`; a case that writes everything at one instant cannot distinguish "time first" from "id only". Keep two groups in every generated case.

### Pitfall 7: `knip` and `circular`
Removing `Keyset.chronological` last avoids a window where it is unused (knip flags unused exports; the repo's baseline already exits 1 on untracked tool directories, compare with `grep -E '^(packages|features|spec|examples|scripts)/'`). `KeysetSql` imports ports only; `@awthaq/test` already imports `@awthaq/sql` (`RecordsContract.ts:26`) so no new cycle [VERIFIED: import list]; confirm with `pnpm circular`.

### Pitfall 8: spec drift
`pnpm spec:verify:strict` fails when a traceability path disappears or an inventory block disagrees; re-run it after the spec edits. Phase 11's census check matched lock sites by line number and needed re-pointing after edits: the Phase 13 census check must tolerate line shifts by running last, after all src edits.

## Runtime State Inventory

Not a rename or migration phase. None - verified: no table, key, index, service config, OS registration, secret or build artifact carries a listing order; the phase adds no migration and no stored name.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| node | all | yes | v26.13.0 (`node --version`) | engines `>=22.12.0` |
| pnpm | scripts | yes | 11.20.0 (per `12-BASELINE.md`, not re-run) | none |
| TypeScript | gates | yes | 7.0.2+effect-tsgo.0.67.4 | none |
| Docker | Postgres runs | yes | server 27.3.1 | none; Postgres confirmation stays "CI confirmation open" |
| `postgres:16` image | `pnpm test:pg` | yes (local image present; the script pulls otherwise) | Debian 16.x per BASE-06 | - |
| Postgres run | ORD-05 | ran `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/sql/test/KeysetSql.test.ts`: `Test Files  1 passed (1)  Tests  9 passed (9)` | - | none |
After the run, `docker ps -a | grep -c awthaq-test-pg` printed `0` (no leftover); the `dawa-*` containers were not touched [VERIFIED].

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.0.2 with `@effect/vitest`; BDD through `features/` (`@effect-cucumber/vitest`) |
| Config file | root `vitest.config.ts` (projects `packages/*`, `examples/*`), per-package `vitest.config.ts`, `tsconfig.test.json` for type tests |
| Quick run command | `npx tsc -b tsconfig.json && env -u AWTHAQ_POSTGRES_URL pnpm exec vitest run packages/ports/test/Keyset.test.ts packages/ports/test/Keyset.types.test.ts packages/sql/test/KeysetSql.test.ts packages/test/test/RecordsContract.test.ts` |
| Full suite command | `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json && pnpm test && pnpm test:bdd && pnpm circular && pnpm check:error-tags && pnpm check:contract-tests && pnpm check:readmes && pnpm spec:verify:strict && bash .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh` and a closing `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` (no file) |
| Postgres per file | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <file under packages/>` |
| knip | `pnpm knip 2>&1 \| grep -E '^(packages\|features\|spec\|examples\|scripts)/'` must print nothing (the repo baseline exits 1 only on untracked tool directories, `12-BASELINE.md`) |

Baseline to capture in `13-BASELINE.md` (Phase 12 figures at HEAD `841a195a`: tsc 0; unit `437 passed | 10 skipped` files, `6858 passed | 2 expected fail | 52 skipped` tests; BDD `1581 passed | 44 skipped`; Postgres `6930 passed | 2 expected fail | 1 skipped`; error-tags `165 / 137`; contract-tests `21 plugin classes`; spec `PASS: 32`). Re-measure at the Phase 13 base before any change.

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| ORD-01 | `Keyset.key` text rule, `Order`/`Declaration` assignability, `sorted`/`reverse` agree with SQL | type + unit | `pnpm exec vitest run packages/ports/test/Keyset.types.test.ts packages/ports/test/Keyset.test.ts` | exists, edited (Wave 1) |
| ORD-01 | `KeysetSql.orderBy` equals window order, qualified columns, mixed direction in `orderBy` | unit (SQLite, Postgres) | `pnpm exec vitest run packages/sql/test/KeysetSql.test.ts` (and `test:pg`) | exists, extended |
| ORD-02 | every listing adopts or exempt; no `localeCompare` | script | `bash .planning/phases/13-.../13-order-census-check.sh` (and `--end`) | Wave 0 |
| ORD-02 | webhook `listDeliveries` memory/SQL agree incl. non-canonical ids; `claimDue` order | contract + unit | `pnpm exec vitest run packages/webhooks/test/WebhookRecords.test.ts` | exists |
| ORD-03 | read-ban refuses `read` on array/page/`items` ops; `list` verdict registers generated cases | type test | `npx tsc -p tsconfig.test.json` (file `packages/test/test/RecordsContract.types.test.ts` extended) | exists, extended |
| ORD-03 | generated equal-`createdAt` case per listing on memory, SQLite, Postgres | contract | each package `pnpm exec vitest run <pkg>/test/<Store>.test.ts`; Postgres per file | Wave 2 per plugin |
| ORD-03 | pins deleted only with proof | script | `13-pin-map-check.sh` plus mutation log | Wave 3 |
| ORD-04 | membership `sortDirection`/offset, SCIM `startIndex` unchanged | contract + wire | `packages/organization/test/contract/MembershipRecords.ts`, `packages/scim/test/ScimHttp.test.ts`, `ScimGroupsListing.test.ts`, BDD `30-scim.feature` | exist |
| ORD-04 | cursor goldens unedited | wire | `pnpm exec vitest run packages/admin/test/KeysetCursors.test.ts KeysetHttp.test.ts KeysetPins.test.ts` | exist |
| ORD-04 | template shows the declaration | contract | `pnpm exec vitest run examples/plugin-template` | exists |
| ORD-05 | spec revision, traceability | script | `pnpm spec:verify:strict`; `pnpm check:readmes` | exist |
| ORD-05 | Debian `postgres:16` confirmation | full | full `pnpm test:pg` (record "CI confirmation open") | exists |

### Sampling Rate
- **Per task commit:** `npx tsc -b tsconfig.json` and the task's files.
- **Per wave merge:** `npx tsc -p tsconfig.test.json`, `pnpm test`, `pnpm test:bdd`, `pnpm circular`, the census check, the touched packages on Postgres.
- **Phase gate:** the full command, a full `pnpm test:pg` (so the BDD Postgres leg runs), `pnpm spec:verify:strict`.

### Wave 0 Gaps
- [ ] `13-BASELINE.md`, `13-ORDER-CENSUS.md`, `13-order-census-check.sh` (+ mutation run), `13-PIN-MAP.md`
- [ ] `packages/test/test/support/Counters.ts`: an array-valued, a page-valued and an `Effect`-valued member for the read-ban negatives [ASSUMED needed]
- [ ] `packages/test/test/RecordsContract.list.test.ts` (generated-case behaviour: a store with a correct order passes, a store with a wrong tie-break fails; a mutation fixture)
- [ ] BASE-06 kid strings as the collation fixtures for the signing-key `arrange`

## Security Domain

`security_enforcement` is not set in `.planning/config.json` (no match for the key), so it is treated as enabled.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | - |
| V3 Session Management | marginal (`SamlRecords.findSessions` order only) | no behaviour beyond order |
| V4 Access Control | yes (tenant scoping must survive the rewrite) | `TenantScoped` predicates stay in every statement; the `tenancy` cases of each suite keep running |
| V5 Input Validation | yes (SQL identifiers from declarations) | columns only from `Keyset.key` literals through `sql(k.column)`; direction from a closed union |
| V6 Cryptography | no | - |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| SQL identifier injection through a declared column | Tampering | declarations are static module values; `sql(k.column)` doubles quotes and splits dots (probe); never accept a column from a caller; add a `KeysetSql` test with a hostile column string asserting the quoted output |
| Order change exposes or skips rows (a `LIMIT/OFFSET` window over a changed order shows other rows per page) | Information disclosure | order is total (`(createdAt, id)`); Membership and SCIM windows tested on both directions; the tenant/organization filter stays in the same statement as the new ORDER BY |
| Tests weakened to pass (loosening a pin, `read` kept on a listing by a cast) | Repudiation/Tampering | the read-ban is a type rule (no cast without a visible `as`); pins deleted only with the map check and mutation proof; the census `--end` mode refuses leftover hand-written ORDER BY |
| Memory vs SQL disagreement on non-canonical ids hides a stale ordering | Tampering | collation keys assert self-consistency on each backend; canonical keys exact |
| A listing consumer that relied on arbitrary order now sees a new deterministic order (callers and wire responses) | Information disclosure (low) | listed in the changeset `Migration:` lines; BDD and unit suites are the regression net |
| `findSessions` order drives which SAML session a logout targets | Spoofing (low) | consumers iterate all matches [ASSUMED: `SamlSlo.ts` not read]; the order adds determinism, no new selection |

## Plan shape (question 14)

| Wave | Plan | Content | Gates |
|------|------|---------|-------|
| 0 | 13-01 | `13-BASELINE.md`, `13-ORDER-CENSUS.md`, `13-order-census-check.sh` + mutation run, `13-PIN-MAP.md` draft, `13-pin-map-check.sh`; docs/scripts only | baseline gates recorded |
| 1 | 13-02 | ports: `Keyset.Order`, `key` overloads + `text`, `sorted`, `reverse`; update the 3 declarations and the 3 test files that call `Keyset.key` (a `Pin change:` commit per test file); sql: `KeysetSql.orderBy` + tests (qualified column, hostile column, mixed in `orderBy`); test: `list` verdict + generated cases + type tests, read-ban **not yet** enabled | `tsc -b`, `tsc -p tsconfig.test.json`, unit, `test:pg` on `packages/sql/test/KeysetSql.test.ts`, circular, knip filter |
| 2 (parallel, disjoint packages) | 13-03 organization (Organization, Membership, Invitation, OrgRole, Team incl. CTE, Connection) | adopt, flip suites to `list`, delete helpers | per-package unit + `test:pg` per contract file |
| 2 | 13-04 saml + scim | adopt (offset/startIndex kept), SAML `findSessions` | same |
| 2 | 13-05 webhooks | `listDeliveries` Declaration, `claimDue` comparator, endpoints/deliveries | same |
| 2 | 13-06 api-key, device-authorization, jwt, admin | adopt; `findCurrent` shares the `order`; admin goldens unedited | same + the three admin goldens |
| 2 | 13-07 passkey, roles, two-factor, DomainClaims verdicts + template | per OQ-2 decision | same |
| 3 | 13-08 | enable the read-ban, delete `Keyset.chronological`, delete the four `RecordOrderPins` files in one commit with `13-pin-map-check.sh` proof and mutation log; census `--end` | all gates |
| 4 | 13-09 | spec (BEH-EA-036 1.16, ADR-EA-041 1.10, traceability, overview), docs, template text, README, changeset, v1.0 follow-up note, one full Postgres run on Debian `postgres:16` ("CI confirmation open") | `spec:verify:strict`, `check:readmes`, full suite, full `test:pg` |

**One-way doors (need a `checkpoint:decision`):** (1) public API of ports/test (names `Order`, `text`, `list`, `sorted`, `reverse`, `arrange` shape) is locked by CONTEXT in kind but not in names: confirm names once; (2) the behaviour change of the nine listings is locked; (3) Team CTE supported vs exempt (OQ-1); (4) the seven out-of-census operations (OQ-2), `PasskeyCredentials.listByUser` especially; (5) no migration is planned, so no schema door.

## State of the Art

| Old | Current | Changed | Impact |
|-----|---------|---------|--------|
| per-module `byCreation` / `newestFirst` / `Keyset.chronological` memory twins and hand-written `ORDER BY` | one `Keyset.Order` per listing, both sides derived | this phase | one place to change an order; the contract refuses an undeclared list |
| hand pins per listing (`RecordOrderPins`) | generated equal-`createdAt` case per `list` verdict | this phase | new listing gets the case for free |
| `COLLATE "C"` fallback sentence in BEH-EA-036 | locked out; canonical exact, collation self-consistent | 2026-12-01 decision, spec in this phase | spec and code agree |

**Deprecated:** `Keyset.chronological` (removed), `ImpersonationRecords`' `closeOrder` hand comparator may adopt an order (optional).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | API names (`orderBy`, `sorted`, `reverse`, `arrange`, `groups`) are the cleanest | Keyset/SQL/contract | rename cost only; flagged for the names checkpoint |
| A2 | No test snapshots statement text affected by `"t"."createdAt"` quoting | SQL (d) | a golden SQL test fails; fix in the same plan |
| A3 | `RoleAssignments` set reads are consumed as sets (exempt is right) | Operations outside census | an observable order is left undeclared |
| A4 | `RecordsContract` `Counters` fixture has no array operation | Contract | Wave 0 adds one either way |
| A5 | Core store suites should not adopt `list` in this phase | Contract | follow-up phase for core stores |
| A6 | `SamlSlo` iterates all `findSessions` results (the order cannot select a victim) | Security | a logout targets a different session; read `SamlSlo.ts` before adopting |
| A7 | Tables are small; no composite index needed for the new ORDER BYs | census | slower list on large tenants; an index is an append-only migration |
| A8 | The SQL `<` adjacent check works for text params on both dialects (`$1 < $2` type inference on Postgres) | generated case | use a cast (`CAST(? AS TEXT)`) |
| A9 | `OrganizationDirectory.listForUser` consumers do not depend on argument order | census row 2 | a wire response order changes (locked by CONTEXT either way) |

## Open Questions (RESOLVED)

All four were answered after research and recorded in 13-CONTEXT.md; each line below keeps the question and states the resolution.

1. **OQ-1 Team CTE: supported or exempt?** RESOLVED: supported (13-CONTEXT.md, Orders callers see, "decided after research, OQ-1"). Recommendation supported (wrapper plus qualified columns), cost stated above; fallback exempt keeps the two CTE pins as hand-written `list.cases`. Needs a `checkpoint:decision`.
2. **OQ-2 the seven operations outside the 14 modules.** RESOLVED: `PasskeyCredentials.listByUser` adopts `(createdAt, id)` with id `text: "collation"`; the other six declare no order with recorded reasons (13-CONTEXT.md, "decided after research, OQ-2"). `DomainClaims.routes/domainsOf` (exempt: in-code sort, Phase 10), `PasskeyCredentials.listByUser` (recommend adopt, collation text), `RoleAssignments` x3 and `TwoFactorRecoveryCodes.listUnused` (recommend exempt with reasons). Not in CONTEXT's locked nine; needs confirmation because adoption changes a user-visible passkey list order.
3. **OQ-3 `findCurrent` and `claimDue`.** RESOLVED: `findCurrent` derives from the `listVerifiable` order; `claimDue` stays exempt without `localeCompare` (13-CONTEXT.md, Decided autonomously, [Order]). `findCurrent` should derive from the listing's `order` (recommended, one order per listing); `claimDue` stays exempt. Confirm.
4. **OQ-4 index.** RESOLVED: no index, no migration (13-CONTEXT.md, Decided autonomously, [Index]). Whether any new ORDER BY deserves an index (a one-way migration); recommend no.

## Sources

### Primary (HIGH confidence, read or run this session)
- `packages/ports/src/Keyset.ts`, `packages/sql/src/KeysetSql.ts`, `packages/test/src/internal/contract.ts`, `RecordsContract.ts`, `internal/storeContract/suite.ts`, `packages/test/test/RecordsContract.types.test.ts`
- The 14 `*Records.ts` modules, `DomainClaims.ts`, `PasskeyCredentials.ts`, `RoleAssignments.ts`, `TwoFactorStore.ts`, `examples/plugin-template/**`
- `.planning/phases/08-*/08-ORDER-CENSUS.md`, `08-order-census-check.sh`, `08-COLLATION.md`, `08-collation-probe.sql`, `12-BASELINE.md`, `12-pin-neutral.sh`
- `spec/behaviors/05-persistence-stratum.md`, `spec/decisions/041-domain-store-ports.md`, `spec/traceability.md`, `.changeset/config.json`, `docs/plugin-authoring.md`
- Probes and logs under `/private/tmp/claude-502/-Users-mohammadalmechkor-Projects-Perso-awthaq/b70c75c0-4eaa-475e-b4e5-0128d7f5c9a2/scratchpad/13-research/`: `hitA.txt`, `hitB.txt`, `ops.json`/`ops2.cjs`, `ident.mjs`, `sketch/`, `pg-keyset.log`

### Secondary / Tertiary
- None. No external documentation was needed: the phase is internal; no web or Context7 lookup was made (no external library behaviour is assumed beyond what the probes ran).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH (nothing new)
- Architecture / types: HIGH (compiled sketch with negatives)
- SQL escaping: HIGH (run on both clients)
- Census and read-ban scope: HIGH (grep plus type-checker enumeration)
- Generated-case design: MEDIUM (reasoned, not run)
- Pitfalls: HIGH for 1-4 (observed), MEDIUM for 5-8

**Research date:** 2026-12-03
**Valid until:** until Phase 11/12 edits to the same files merge (line numbers shift); the design holds for 30 days.
