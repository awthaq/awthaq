# Phase 13: One declared order per Records listing - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

Every Records listing declares its order once, and both the memory comparator and the SQL `ORDER BY` derive from that declaration; `RecordsContract` refuses a list operation with no declared order and generates one equal-`createdAt` case per declared listing on memory, SQLite and Postgres. Covers ORD-01..ORD-05: the order-only declaration for unpaged lists, the canonical/collation-defined statement on every text key, the BASE-04 census adoption (unordered listings get a deterministic order, `WebhookRecords` drops `localeCompare`), the generated contract cases replacing the `RecordOrderPins` files, Membership `offset` and SCIM `startIndex` kept with derived `ORDER BY`, the plugin template and `docs/plugin-authoring.md`, and BEH-EA-036 plus the v1.0 `kid` follow-up. `COLLATE "C"` stays unused. No new listing, no wire field and no cursor format change.

</domain>

<decisions>
## Implementation Decisions

### Declaration API
- An unpaged listing declares a new `Keyset.Order<Row>` (keys only, built with the same `Keyset.key`); `Keyset.Declaration<Row, Cursor>` becomes an `Order` plus `cursorOf`, so paged and unpaged listings share one key builder — **Reversibility:** costly — public types of `@awthaq/ports` used by every plugin records module and `KeysetSql`
- A string-valued key states `text: "canonical" | "collation"` on `Keyset.key`, required by the type when the value is a string and not accepted otherwise; canonical keys get exact-order assertions, collation-defined keys get self-consistency assertions — **Reversibility:** costly — public `Keyset.key` signature, every declaration site and the generated contract cases depend on it
- `RecordsContract` gains a `list` verdict carrying the listing's order and its cases; an operation whose success type is an array or a `Keyset.Page` cannot take `read`, so a list with no declared order does not compile, and the runner generates the equal-`createdAt` case from the declared order — **Reversibility:** costly — public `@awthaq/test` contract API every plugin suite and the plugin template use
- `Keyset.chronological` is removed once no caller uses it, with a `Migration:` line in the changeset (one home per name, as in Phase 12) — **Reversibility:** costly — public export removal

### Orders callers see
- The nine unordered listings (Invitation `listByOrganization`/`listByEmail`/`listByInviter`, OrgRole `listByOrganization`, Membership `listByUser`, Team `listTeamMembers`/`listTeamsByUser`, SAML `findSessions`, Organization `listByIds`) return `(createdAt, id)` ascending, as the BASE-04 census proposed — **Reversibility:** costly — callers and wire responses may come to rely on the order
- `OrganizationRecords.listByIds` is chronological like the others, not the order of the `ids` argument (one rule; SQL `IN` keeps no argument order) — **Reversibility:** costly — same reason
- The Team depth-ordered reads (`getAncestors`, `getDescendants`, `getSubtree`) are supported, not exempt: they declare an `Order` over `{ team, depth }` rows with qualified, unquoted columns (`c.depth`, `t.createdAt`, `t.id`); the generated case replaces the two Team pins (decided after research, OQ-1) — **Reversibility:** costly — the declared order and its generated case replace the pins they prove
- `PasskeyCredentials.listByUser` adopts `(createdAt, id)` ascending with its id key `text: "collation"` (authenticator credential ids are not canonical); `DomainClaims.routes`/`domainsOf` (in-code sort, Phase 10), `RoleAssignments` (three set reads) and `TwoFactorRecoveryCodes.listUnused` (order unobservable) are exempt with recorded reasons (decided after research, OQ-2) — **Reversibility:** costly — a user-visible passkey list order change

### Public names (decided after research)
- `Keyset.Order`, `Keyset.OrderKey`, `Keyset.Text`, `Keyset.sorted(order, rows)`, `Keyset.reverse(order)`, `KeysetSql.orderBy(order)`, and a `RecordsContract` `list` verdict whose `arrange` returns groups of ids in declared order — **Reversibility:** costly — public exports of `@awthaq/ports`, `@awthaq/sql` and `@awthaq/test`

### Decided autonomously
- [Pins] Q: "In what order do pins, generated cases and src changes land?" → Selected: "Today's orders pinned and the generated contract cases added before any src move; the RecordOrderPins files are deleted only in the commit that proves the generated cases assert the same orders" — test and process only
- [Census] Q: "Which census is authoritative?" → Selected: "The BASE-04 census refreshed at the Phase 13 base (Phase 10 removed the two domain listings, 28 listings remain), cross-checked by an adapted copy of the Phase 8 script" — planning artifact
- [Webhooks] Q: "How is localeCompare removed?" → Selected: "Memory compares ids by code unit like every other adapter; claimDue stays exempt (queue) but drops localeCompare; listDeliveries adopts a declaration on id desc and its before filter agrees with its sort" — internal comparator
- [Collation] Q: "How are kid and clientId keys treated?" → Selected: "Collation-defined (self-consistency asserted); COLLATE 'C' stays unused; the v1.0 kid follow-up is closed as accepted" — fixed by the roadmap
- [Order] Q: "Does SigningKeyRecords.findCurrent derive from the listing's order?" → Selected: "Yes, from the listVerifiable order (one order per listing); WebhookRecords.claimDue stays exempt as a queue claim" — internal call site
- [Index] Q: "Do the new ORDER BYs get indexes?" → Selected: "No index, no migration in this phase" — nothing is added, so nothing to undo

### Claude's Discretion
- Plan split and wave order (pins and the generated contract harness first; per-plugin adoption waves; spec, docs and the changeset last).
- The exact `list` verdict field names and how the generated case arranges equal-`createdAt` rows per store.
- How Membership `offset` and SCIM `startIndex` derive their `ORDER BY` from the declaration (an order-only seek helper in `KeysetSql`, or `orderBy` on the existing `Seek`).

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `packages/ports/src/Keyset.ts`: `Key`, `key`, `Declaration`, `window`, `paginate`, `chronological` (13 callers), the limit rule.
- `packages/sql/src/KeysetSql.ts`: `make(declaration)` returns `Seek` (`after`, `orderBy`); refuses mixed direction; columns go through `sql(k.column)` identifier escaping.
- `packages/test/src/RecordsContract.ts` and `internal/contract.ts`: `suite` with per-operation `Verdict` (`read`, `write`, `atomic`+`race`, `exempt`), keyed by `Operations<Shape>` so a new operation without a verdict does not compile.
- `.planning/phases/08-baseline-and-go-no-go-measurements/08-ORDER-CENSUS.md` and `08-order-census-check.sh`: the BASE-04 listing census and its cross-check; `08-COLLATION.md`: Postgres `en_US.utf8` differs from JS code-unit order, `COLLATE "C"` matches.
- `RecordOrderPins.test.ts` in organization, saml, scim, webhooks: literal equal-`createdAt` orders on memory and SQL, never edited since their add commit.

### Established Patterns
- Paged listings (`OrganizationRecords.listPage`, `ImpersonationRecords.list`, core `UserStore.listPage`) already declare a `Keyset.Declaration` and use `KeysetSql.make(...).orderBy`.
- Unpaged listings hand-write `ORDER BY "createdAt", id` and a memory `Keyset.chronological` twin.
- Pins before moves; a pin changes only in its own `Pin change:` commit (Phases 11 and 12).

### Integration Points
- 14 `*Records.ts` modules across organization, saml, scim, webhooks, api-key, device-authorization, jwt, admin.
- `examples/plugin-template/` and `docs/plugin-authoring.md` (show the declaration).
- `spec/behaviors/05-persistence-stratum.md` BEH-EA-036; `.planning/milestones/v1.0-FOLLOWUP.md` `kid` item.

</code_context>

<specifics>
## Specific Ideas

- Cursor wire goldens (`packages/admin/test/KeysetCursors.test.ts`, `KeysetHttp.test.ts`, `KeysetPins.test.ts`) must pass unedited.
- Confirmation on the Debian `postgres:16` image; CI confirmation stays open (no git remote).

</specifics>

<deferred>
## Deferred Ideas

- Adopting `COLLATE "C"` for non-canonical text keys (locked out; SQLite rejects it).

</deferred>
