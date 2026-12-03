# Requirements: awthaq

**Defined:** 2026-12-01
**Core Value:** Composition is checked by the compiler: a missing plugin, port or duplicate slot is a compile error, not a runtime surprise.

## v1.1 Requirements

Milestone "Architecture Deepening, batch 4": the six candidates of the 2026-12-01 architecture review (C1 declared order, C2 DomainClaims index, C3 live-organization gate, C4 event recorder, C5 tenancy catalogue, C6 Credentials one call). Research: `.planning/research/SUMMARY.md`. Decisions the user took on 2026-12-01 are listed under "Decisions taken".

Every phase keeps the v1.0 discipline: pins and red tests commit before any `src` change, oracles stay unedited (a pin changes only in its own commit with its own reason), each spec change bumps Revision and Change History together, each breaking export ships a changeset with a `Migration:` line, and the gates are `tsc -b`, `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm spec:verify:strict`, `pnpm knip` and coverage against the baseline, plus `pnpm test:pg` and a CI Postgres confirmation (Debian `postgres:16`) for every phase that touches a SQL adapter.

### Baseline and go/no-go measurements

- [x] **BASE-01**: Maintainer has a recorded gate baseline (test counts, coverage floors, knip, circular) on an untouched tree, and a decision on whether `scripts/test-pg.sh` defaults to the Debian `postgres:16` image CI uses
- [x] **BASE-02**: A deterministic Postgres race test (member-create and team-create vs organization-delete, driven by `Rendezvous`) records whether an orphan child row is possible today; its outcome is the go/no-go for LIVE-*, with the shrink rule fixed before it runs
- [x] **BASE-03**: A test records whether `@awthaq/web` `getSession` turns a `Users` `StoreUnavailable` into a signed-out answer today (go/no-go for RES-01)
- [x] **BASE-04**: A census lists every `ORDER BY` and memory sort in `packages/*/src` Records modules with direction, tie-break and memory twin, the four unordered listings, and each queue/CTE/"latest one" read proposed as exempt with a reason; it settles the listing count
- [x] **BASE-05**: A site table classifies every hand-written event capture in tests as adopt or exempt (with reason), settling the 47/58/59 count discrepancy and whether `core/test` may use `@awthaq/test`
- [x] **BASE-06**: A one-off measurement on Debian `postgres:16` records how `ORDER BY` orders domain-shaped and non-canonical `kid` strings against JS code-unit order
- [x] **BASE-07**: A draft ADR-EA-041 revision fixes the lock order for the live-organization gate, the domain-claim lock and the per-store locks

### Event recorder (C4)

- [x] **EVT-01**: Test author can record `AuthEvents` through one recorder in `@awthaq/test` beside `TestMailbox`, subscribed before it returns, with a typed filter, awaited `waitFor` and `refute` reads on real-clock deadlines, and a zero dropped-event check
- [x] **EVT-02**: Every site marked "adopt" in the BASE-05 table uses the recorder; `features/step-definitions/shared/EventCapture.ts` is removed or re-exports it; exempt sites (including `core/test/AuthEvents.test.ts`) stay hand-written
- [x] **EVT-03**: A guard fails when a new hand-written capture appears outside the exempt list, and the recorder's subscribe-timing guarantee is pinned by a test red under a recorded mutation
- [x] **EVT-04**: The AdminWorld scenarios that broke under a plain-fork recorder in v1.0 pass unedited three runs in a row; ADR-EA-054 is revised to name the recorder

### DomainClaims as the only email-domain index (C2)

- [x] **DOM-01**: The claim table enforces `UNIQUE(domain, protocol)` through a migration with a pre-check, proven by a same-organization duplicate test red first on memory, SQLite and Postgres
- [x] **DOM-02**: `OrganizationConnectionLifecycle` exposes a read side (route a domain to its connections and protocols; list a connection's domains) and `Sso` routes through it without importing `DomainClaims`
- [x] **DOM-03**: OIDC and SAML connection records stop storing domains; `organization_oauth_connection_domain` and `saml_connection_domain` are dropped by later migrations in their own plugin ledgers, each after an idempotent re-backfill and a verification query that fails the migration instead of losing a route
- [x] **DOM-04**: Caller-visible answers are unchanged: `ConnectionDomainTaken`/`SamlDomainTaken`, refusal names the first foreign domain in input order, `emailDomains` read back ascending, uniform `SsoNotFound`, `preferred` wins; the v1.0 Postgres lifecycle race tests pass unedited
- [x] **DOM-05**: Tenancy declarations, `schema.sqlite.json` snapshots and composition tests reflect the dropped tables; BEH-EA-317/318 and ADR-EA-023/040 are revised

### Live-organization write gate (C3)

- [x] **LIVE-01**: Organization child writes (member, team, invitation, role, SCIM connection, connection create) run under one gate: a shared advisory lock on a per-organization key plus an in-lock liveness re-check; organization deletion takes the key exclusively; SQLite keeps the re-check without the lock
- [x] **LIVE-02**: SCIM gets the gate directly, with no fake domain-claim protocol descriptor
- [x] **LIVE-03**: The BASE-02 race tests pass on Postgres for every gated child kind, with exact outcome counts and zero `StoreUnavailable` across three consecutive full-parallel Postgres runs
- [x] **LIVE-04**: A census records each operation as gated or exempt (cascade deletes, erasure, connection remove, reads); refusal answers per surface and the early check before veto hooks (BEH-EA-287) are unchanged; ADR-EA-041 is revised with the lock order and a per-backend guarantee table
- [x] **LIVE-05**: If BASE-02 does not go red, LIVE-01/03 shrink to the SCIM tidy-up (LIVE-02) and the finding is recorded

### Tenancy catalogue (C5)

- [x] **TEN-01**: A generated tenancy declaration matrix and a literal of the real composition's RLS-covered table list are pinned before any move
- [x] **TEN-02**: One tenancy catalogue in `@awthaq/sql` validates declarations (Derived parents, Global parents, cycles, stamped core tables) and derives coverage; `Auth.make` only maps its violations to `TenancyDeclarationInvalid`, which stays in core
- [x] **TEN-03**: One `IDENTIFIER` rule replaces the three copies; the `TenantScope` pass-through exports are dropped with a `Migration:` changeset; the TEN-01 pins reproduce byte for byte, including on CI Postgres
- [x] **TEN-04**: The rationale of ADR-EA-018 decision 10 and BEH-EA-328 for core's separate tenancy vocabulary is checked and either kept with a note or revised

### One declared order per Records listing (C1)

- [x] **ORD-01**: A Records listing declares its order once (an order-only `Keyset` declaration for unpaged lists); both the memory sort and the SQL `ORDER BY` derive from it, and each string key states whether it is canonical (exact order asserted) or collation-defined (self-consistency asserted)
- [x] **ORD-02**: Every listing in the BASE-04 census adopts a declaration or is exempt with a recorded reason; the four unordered Invitation/OrgRole listings get a deterministic order; `WebhookRecords` stops using `localeCompare` and its paging agrees with itself
- [x] **ORD-03**: `RecordsContract` fails a list operation with no declared order and runs one generated equal-`createdAt` case per declared listing on memory, SQLite and Postgres; the `RecordOrderPins` files are deleted only in the commit that proves the generated cases assert the same orders
- [x] **ORD-04**: Membership `offset` and SCIM `startIndex` stay on the wire with their `ORDER BY` derived from the declaration; cursor wire goldens pass unedited; the plugin template and `docs/plugin-authoring.md` show the declaration
- [x] **ORD-05**: BEH-EA-036 is revised to reconcile the `COLLATE "C"` sentence with the lock-out, and the v1.0 open `kid` collation item is closed as accepted (self-consistent)

### Credentials one-call resolution (C6, last phase, droppable)

- [x] **RES-01**: If BASE-03 is red, `@awthaq/web` `getSession` propagates a `Users` `StoreUnavailable` while a missing user still answers signed out; this lands on its own even if RES-02..04 are dropped
- [x] **RES-02**: Rotation delivery uses one rule in shared code: only the rotation of the resolved session is delivered, on both the HTTP path and web, pinned by a test per path, with rotations still delivered at verify time when a later step fails
- [x] **RES-03**: Credentials resolves a request in one call returning principal, session, optional user facts and the rotation to deliver, with one user read concurrent with principal resolution; `@awthaq/web` stops decorating `PrincipalResolver`
- [x] **RES-04**: Path A keeps one `step` per declared scheme, the `CredentialsSurface` type pins pass under `tsc -b`, and ADR-EA-042 is revised (additive, not reopened)

## Future Requirements

- **KEY-F1/F2**: Keyset paging on the membership `offset` and SCIM `startIndex` wires (a wire change)
- Gating `saml_sp_key`, `saml_session`, `ActiveContextRecords` and SCIM `scim_resource` writes (recorded as findings by LIVE-04, not in scope)
- A one-off audit of orphan rows left before the gate existed
- Hiding suspended organizations from `Sso` discovery

## Out of Scope

| Feature | Reason |
|---------|--------|
| New end-user features | The milestone only deepens existing modules |
| New dependencies or an `effect` bump | `effect/sql/*` is unstable and is the surface being touched |
| Foreign keys, `SERIALIZABLE` or `FOR UPDATE` for the gate | ADR-EA-004 and ADR-EA-041 |
| Real locking in memory adapters | ADR-EA-041 decision 9: the memory twin stays sequential |
| `COLLATE "C"` on any key | User kept the v1.0 lock-out on 2026-12-01 |
| Strict suspension linearisation | User chose the orphan fix only; suspension takes no gate lock |
| Re-exporting `DomainClaims` `claim`/`release` at the organization root | v1.0 boundary test; the lifecycle is the only claim path |
| A whole-chain Path A handler | ADR-EA-042 alternative (a) stays rejected |
| Publishing to npm | The project stays unpublished |

## Decisions taken (2026-12-01)

| Decision | Choice |
|----------|--------|
| Claim table uniqueness | Keep one connection per domain per protocol: `UNIQUE(domain, protocol)` |
| Gate lock | Shared advisory lock for child writers, exclusive for deletion; SQLite keeps the re-check only; final lock order fixed in BASE-07 |
| Suspension | Orphan fix only; the in-lock re-check refuses a suspended organization, a write already past it may complete (documented) |
| Collation | `COLLATE "C"` stays locked out; non-id text keys are collation-defined |
| Web outage semantics | Propagate `StoreUnavailable`; a missing user stays signed out |
| Rotation delivery | Web's stricter rule (resolved session only) everywhere |
| C6 | Last phase, droppable; RES-01 lands regardless |
| `Sso` discovery of suspended organizations | Unchanged (whether sign-in for a suspended organization is refused later in the flow is not verified; DOM-04 pins today's answer) |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| BASE-01 | Phase 8 | Complete |
| BASE-02 | Phase 8 | Complete |
| BASE-03 | Phase 8 | Complete |
| BASE-04 | Phase 8 | Complete |
| BASE-05 | Phase 8 | Complete |
| BASE-06 | Phase 8 | Complete |
| BASE-07 | Phase 8 | Complete |
| EVT-01 | Phase 9 | Complete |
| EVT-02 | Phase 9 | Complete |
| EVT-03 | Phase 9 | Complete |
| EVT-04 | Phase 9 | Complete |
| DOM-01 | Phase 10 | Complete |
| DOM-02 | Phase 10 | Complete |
| DOM-03 | Phase 10 | Complete |
| DOM-04 | Phase 10 | Complete |
| DOM-05 | Phase 10 | Complete |
| LIVE-01 | Phase 11 | Complete |
| LIVE-02 | Phase 11 | Complete |
| LIVE-03 | Phase 11 | Complete |
| LIVE-04 | Phase 11 | Complete |
| LIVE-05 | Phase 11 | Complete |
| TEN-01 | Phase 12 | Complete |
| TEN-02 | Phase 12 | Complete |
| TEN-03 | Phase 12 | Complete |
| TEN-04 | Phase 12 | Complete |
| ORD-01 | Phase 13 | Complete |
| ORD-02 | Phase 13 | Complete |
| ORD-03 | Phase 13 | Complete |
| ORD-04 | Phase 13 | Complete |
| ORD-05 | Phase 13 | Complete |
| RES-01 | Phase 14 | Complete |
| RES-02 | Phase 14 | Complete |
| RES-03 | Phase 14 | Complete |
| RES-04 | Phase 14 | Complete |

**Coverage:**
- v1.1 requirements: 34 total
- Mapped to phases: 34
- Unmapped: 0

---
*Requirements defined: 2026-12-01*
*Last updated: 2026-12-01 after roadmap creation (phases 8-14)*
