# Roadmap: awthaq

## Milestones

- ✅ **v1.0 Architecture Deepening, batch 3** - Phases 1-7 (shipped 2026-11-15)
- 🚧 **v1.1 Architecture Deepening, batch 4** - Phases 8-14 (in progress)

## Overview

This milestone resolves the six deepening candidates from the 2026-12-01 architecture review (C1 declared order, C2 `DomainClaims` index, C3 live-organization gate, C4 event recorder, C5 tenancy catalogue, C6 Credentials one call). No end-user feature ships: each phase moves one piece of knowledge into one module behind a small interface and proves the move with pins that stay unedited. Research found that two premises written from code reading may not hold (the C3 orphan race and the C6 outage swallow), and that C1 and C2 each hide a behaviour change inside a mechanical step (collation order, the dropped per-protocol uniqueness). So the journey starts with a measurement phase that fixes every go/no-go rule before it runs, then the cheap test-only recorder (C4), then the correctness-bearing organization cluster (C2, then C3 on the settled lifecycle), then the contained tenancy catalogue (C5), then the widest change (C1, the declared order), and last the droppable Credentials one-call resolution (C6). Placement follows the strata rule (`api < ports < sql < core < server < qadi < plugins < cli/test/features`); no new package edge, dependency or `effect` bump.

## Execution Notes

- **Sequential, one PR per SQL phase.** `workflow.use_worktrees=false` and the phases share files (Phases 10, 11 and 13 all touch the organization stores and the four records files), so they run one after the other in the milestone checkout.
- **CI Postgres confirmation for every SQL-touching phase** (10 `DomainClaims`, 11 gate, 12 catalogue, 13 order): the phase runs `pnpm test:pg` and is confirmed on the Debian `postgres:16` image CI uses (local `test:pg` defaults to alpine and hides collation drift until BASE-01 decides otherwise). Record the CI run id; where hosted CI cannot run, record "CI confirmation open" as v1.0 did.
- **Gates at every phase close:** `tsc -b` (before any cross-package vitest run), `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm spec:verify:strict`, `pnpm check:error-tags`, `pnpm check:transactions`, `pnpm coverage` and `pnpm knip` against the Phase 8 baseline. Pins and red tests commit before any `src` change; a pin changes only in its own commit with its own reason; each spec change bumps Revision and Change History together; each breaking export ships a changeset with a `Migration:` line.
- **Contingent scope.** LIVE shrinks to the SCIM tidy-up if the BASE-02 race does not go red (LIVE-05). RES-01 lands even if RES-02..04 are dropped. If scope must shrink further, cut RES-02..04 first.
- **Decisions already taken (2026-12-01)** are listed in `.planning/REQUIREMENTS.md` under "Decisions taken" (claim table `UNIQUE(domain, protocol)`, shared advisory gate lock, orphan fix only, `COLLATE "C"` stays locked out, web propagates `StoreUnavailable`, web's stricter rotation rule everywhere, C6 last and droppable).

## Phases

<details>
<summary>✅ v1.0 Architecture Deepening, batch 3 (Phases 1-7) - SHIPPED 2026-11-15</summary>

- [x] Phase 1: CLI views and ConfigList removal (4/4 plans)
- [x] Phase 2: Split TestAuth (5/5 plans)
- [x] Phase 3: Keyset-page module
- [x] Phase 4: Connection-lifecycle module
- [x] Phase 5: Core-table list cleanup (6/6 plans)
- [x] Phase 6: Record-store scaffolding, gated (12/12 plans)
- [x] Phase 7: World scaffold and Credentials split (7/7 plans)

Full phase detail: `.planning/milestones/v1.0-ROADMAP.md`. Requirements: `.planning/milestones/v1.0-REQUIREMENTS.md`. Audit: `.planning/milestones/v1.0-MILESTONE-AUDIT.md`. Phase artifacts: `.planning/milestones/v1.0-phases/`.

</details>

### 🚧 v1.1 Architecture Deepening, batch 4 (In Progress)

**Milestone Goal:** Each piece of knowledge (listing order, domain routing, the live-organization guarantee, event capture, tenancy resolution, request credential resolution) lives in one module behind a small interface, with every caller-visible answer unchanged except the fixes recorded as requirements.

**Phase Numbering:**
- Integer phases (8, 9, 10): Planned milestone work, continuing from v1.0 (Phases 1-7)
- Decimal phases (9.1, 9.2): Urgent insertions (marked with INSERTED)

- [x] **Phase 8: Baseline and go/no-go measurements** - Recorded gate baseline, the C3 race and C6 outage measured, collation probed, listing and capture-site censuses taken, lock order drafted; no `src` change (completed 2026-12-01)
- [x] **Phase 9: Event recorder** - One `AuthEvents` recorder in `@awthaq/test` beside `TestMailbox`, adopted by every site the census marks "adopt", with a guard against new hand-written captures (completed 2026-12-02)
- [x] **Phase 10: DomainClaims as the only email-domain index** - `UNIQUE(domain, protocol)` first, then `Sso` routes through a lifecycle read side and the OIDC and SAML domain tables are dropped (completed 2026-12-02)
- [x] **Phase 11: Live-organization write gate** - Organization child writes and SCIM run under one shared advisory gate that deletion takes exclusively (shrinks to the SCIM tidy-up if the Phase 8 race stays green) (completed 2026-12-02)
- [x] **Phase 12: Tenancy catalogue** - One catalogue in `@awthaq/sql` validates declarations and derives coverage; `Auth.make` only maps its violations (completed 2026-12-02)
- [x] **Phase 13: One declared order per Records listing** - Each listing declares its order once and both the memory sort and the SQL `ORDER BY` derive from it, with the contract refusing an undeclared order (completed 2026-12-03)
- [x] **Phase 14: Credentials one-call resolution (droppable)** - `getSession` stops hiding a `Users` outage (RES-01, always lands), then one rotation rule and one call that resolves a whole request (RES-02..04, droppable) (completed 2026-12-03)
- [x] **Phase 14.1: Address tech debt: live-gate census F1-F7** (completed 2026-12-03)

## Phase Details

### Phase 8: Baseline and go/no-go measurements
**Goal**: The maintainer knows, from recorded measurements instead of code reading, which of the milestone's premises hold, how many listings and capture sites are in scope, how Postgres orders non-canonical keys and in what order the locks are taken, before any `src` change.
**Depends on**: Nothing (first phase of v1.1)
**Requirements**: BASE-01, BASE-02, BASE-03, BASE-04, BASE-05, BASE-06, BASE-07
**Success Criteria** (what must be TRUE):
  1. A gate baseline (test file and test counts, coverage floors, knip, circular) is committed from an untouched tree, together with the recorded decision on whether `scripts/test-pg.sh` defaults to the Debian `postgres:16` image CI uses.
  2. The deterministic Postgres race test (member-create and team-create vs organization-delete, driven by `Rendezvous`) and the web `getSession` `StoreUnavailable` test are committed and run on Debian `postgres:16`; each outcome (red or green) is recorded next to the go/no-go and shrink rule that was written before it ran.
  3. The `ORDER BY` and memory-sort census (direction, tie-break, memory twin, the four unordered listings, queue/CTE/"latest one" reads proposed as exempt with a reason) and the event-capture site table (adopt or exempt with a reason, the 47/58/59 count discrepancy settled, whether `core/test` may use `@awthaq/test` decided) are committed, so later phases say "every site in the table" and not a number.
  4. A one-off measurement on Debian `postgres:16` records how `ORDER BY` orders domain-shaped and non-canonical `kid` strings against JS code-unit order, and a draft ADR-EA-041 revision fixes the lock order for the live-organization gate, the domain-claim lock and the per-store locks.
  5. No production `src` file changes: the phase diff is tests, measurement scripts and planning or spec drafts, and every existing gate still matches the recorded baseline.
**Plans**: 7/7 plans complete

Plans:
**Wave 1**
- [x] 08-01-PLAN.md — BASE-01 gate baseline (SQLite and Postgres legs, knip filtered form, comparison rule, path allowlist, test-pg.sh decision) on container awthaq-p8-pg (wave 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 08-02-PLAN.md — BASE-02 go/no-go rules committed first, then the member and team hook-gap races measured on Postgres and held as recorded-red Postgres-only tests (wave 2)
- [x] 08-04-PLAN.md — BASE-04 ORDER BY and memory-sort census with listing count and a cross-check script (wave 2)
- [x] 08-05-PLAN.md — BASE-05 event-capture site table, 47/58/59 settled, core/test probe against the baseline (wave 2)
- [x] 08-06-PLAN.md — BASE-06 collation probe on Debian postgres:16 and BASE-07 ADR-EA-041 lock-order draft with a checked lock inventory (wave 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 08-03-PLAN.md — BASE-03 web outage case measured in Session.test.ts, held as an expected fail, outcome appended (wave 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 08-07-PLAN.md — test-pg.sh switched to Debian postgres:16 in its own commit, phase close against the baseline, container removed (wave 4)
**Research**: skip (the phase is the measurement). Plan-phase decides how a red Postgres race test is held (recorded red, Postgres-only suite) without failing the default gates until Phase 11 turns it green.

### Phase 9: Event recorder
**Goal**: Test authors capture `AuthEvents` through one recorder in `@awthaq/test`, so the subscribe-timing guarantee lives once and every hand-written capture that can adopt it does.
**Depends on**: Phase 8 (the BASE-05 site table is the adoption list)
**Requirements**: EVT-01, EVT-02, EVT-03, EVT-04
**Success Criteria** (what must be TRUE):
  1. A test author records `AuthEvents` with one recorder exported beside `TestMailbox`: it is subscribed before it returns, takes a typed filter, offers awaited `waitFor` and `refute` reads on real-clock deadlines, and fails a zero-dropped-events check.
  2. Every site marked "adopt" in the BASE-05 table uses the recorder; `features/step-definitions/shared/EventCapture.ts` is removed or only re-exports it; exempt sites (including `core/test/AuthEvents.test.ts`, the recorder's own oracle) stay hand-written.
  3. A guard fails when a new hand-written capture appears outside the exempt list, and a test pins the subscribe-timing guarantee and goes red under a recorded mutation of the recorder.
  4. The AdminWorld scenarios that broke under a plain-fork recorder in v1.0 pass unedited three runs in a row, and ADR-EA-054 is revised (Revision and Change History together) to name the recorder.
**Plans**: 6/6 plans complete

Plans:
**Wave 1**
- [x] 09-01-PLAN.md — EVT-01/EVT-03 `TestEvents.record` in `@awthaq/test` (shared reads with `TestMailbox`), oracle tests, race tests A and B recorded red under mutants M1 and M2, changeset (wave 1)

**Wave 2** *(blocked on Wave 1 completion; run sequentially in one checkout)*
- [x] 09-02-PLAN.md — EVT-02/EVT-04 four Worlds and the roles and webhooks steps on the recorder, `EventCapture.ts` removed, type pin and world-table guard retargeted, AdminWorld passes unedited (wave 2)
- [x] 09-03-PLAN.md — EVT-02 core adopt rows (AuditLog, AccountErasure, MailDispatch, RateLimitBudget, Verification, Sessions) through the relative import, yield loops gone (wave 2)
- [x] 09-04-PLAN.md — EVT-02 admin adopt rows, the two absence checks as `refute` after the kept clock turn (wave 2)
- [x] 09-05-PLAN.md — EVT-02 password, passkey, saml, two-factor and webhooks adopt rows (wave 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 09-06-PLAN.md — EVT-03/EVT-04 capture guard with exact exempt counts and recorded mutations, ADR-EA-054 rev 1.1 and BEH-EA-354, AdminWorld x3 and every gate against the Phase 8 close (wave 3)
**Research**: skip (`TestMailbox` is the template; the Phase 8 site table is the only input). Test-only phase: no production behaviour change, no Postgres confirmation required.

### Phase 10: DomainClaims as the only email-domain index
**Goal**: One table answers "which connection owns this email domain": `Sso` routes through a read side on the connection lifecycle, the OIDC and SAML connection records stop storing domains, and no caller-visible answer changes.
**Depends on**: Phase 8 (BASE-06 collation measurement, BASE-07 lock-order draft), Phase 9 (the recorder backs the no-event-on-refusal assertions)
**Requirements**: DOM-01, DOM-02, DOM-03, DOM-04, DOM-05
**Success Criteria** (what must be TRUE):
  1. A second connection for the same domain and protocol inside one organization is refused on memory, SQLite and Postgres, with the duplicate test committed red before the `UNIQUE(domain, protocol)` migration (with its pre-check) turns it green.
  2. `Sso` discovery and sign-in routing resolve a domain to its connections and protocols through the `OrganizationConnectionLifecycle` read side (route a domain; list a connection's domains) and `Sso` no longer imports `DomainClaims`, a boundary test keeping it so.
  3. OIDC and SAML connection records no longer store domains: `organization_oauth_connection_domain` and `saml_connection_domain` are dropped by later migrations in their own plugin ledgers, each after an idempotent re-backfill and a verification query that fails the migration rather than lose a route.
  4. Caller-visible answers are unchanged: `ConnectionDomainTaken` and `SamlDomainTaken`, refusal naming the first foreign domain in input order, `emailDomains` read back ascending, uniform `SsoNotFound`, `preferred` winning; the v1.0 opposite-order and update-vs-remove Postgres race tests pass unedited.
  5. Tenancy declarations, `schema.sqlite.json` snapshots and composition tests reflect the dropped tables, BEH-EA-317/318 and ADR-EA-023/040 are revised, and the phase is confirmed on the Debian `postgres:16` CI image.
**Plans:** 8/8 plans complete

Plans:
**Wave 1**
- [x] 10-01-PLAN.md — One connection per domain and protocol: red duplicate cases, `claim` check and backstop, `UNIQUE(domain, protocol)` migration with pre-check (wave 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 10-02-PLAN.md — Lifecycle read side `routes`/`domainsOf`, `previous` input removed, domain races moved to the lifecycle suite (wave 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 10-03-PLAN.md — Sso discovery pins (multi-`@`), `emailDomainOf`, Sso and both store discovers through `routes`, boundary assertion (wave 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 10-04-PLAN.md — OIDC connection records without domains; views composed through `domainsOf` (wave 4)
- [x] 10-05-PLAN.md — SAML connection records without domains; `SamlConnectionView`, email trust through `domainsOf` (wave 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 10-06-PLAN.md — Organization ledger drops `organization_oauth_connection_domain` after re-backfill and two-way verification; `domainRows` key removed in its own commit (wave 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 10-07-PLAN.md — Saml ledger drops `saml_connection_domain` the same way; DomainClaims header states the one index (wave 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 10-08-PLAN.md — BEH-EA-317/318, ADR-EA-023/040, models and traceability revised; phase-close gates and full local Postgres run (wave 7)
**Research**: needed. Parity-assertion migrations on both dialects, whether expand/contract is warranted (default: one release, pre-1.0 and unpublished), view composition for `emailDomains`, the `Sso` protocol vocabulary (`"oauth"` in claims vs `"oidc"` in `SsoProtocol`); discovery of suspended organizations stays unchanged and DOM-04 pins today's answer.

### Phase 11: Live-organization write gate
**Goal**: A child row cannot be written into an organization that is gone or suspended, on Postgres, through one gate shared by the connection lifecycle, SCIM and every organization child write.
**Depends on**: Phase 8 (BASE-02 race outcome, BASE-07 lock order), Phase 10 (the gate lands on an already-rewritten lifecycle, so it is rewritten once)
**Requirements**: LIVE-01, LIVE-02, LIVE-03, LIVE-04, LIVE-05
**Success Criteria** (what must be TRUE):
  1. Member, team, invitation, role, SCIM connection and connection create writes take a shared advisory lock on a per-organization key and re-check liveness inside it; organization deletion takes the key exclusively; SQLite keeps the re-check without the lock; no IO or veto hook runs under the lock.
  2. SCIM takes the gate directly, with no fake domain-claim protocol descriptor.
  3. The Phase 8 race tests pass on Postgres for every gated child kind with exact outcome counts and zero `StoreUnavailable` across three consecutive full-parallel Postgres runs.
  4. A census records every operation as gated or exempt (cascade deletes, erasure, connection remove, reads); refusal answers per surface and the early check before veto hooks (BEH-EA-287) are unchanged; ADR-EA-041 is revised with the lock order and a per-backend guarantee table (memory stays sequential only).
  5. If the Phase 8 race did not go red, the phase shrinks to the SCIM tidy-up (LIVE-02) and the finding is recorded (LIVE-05); LIVE-01 and LIVE-03 then close as "not needed" with the measurement as evidence.
**Plans**: 8/8 plans complete

Plans:
**Wave 1**
- [x] 11-01-PLAN.md — LIVE-03/LIVE-04 advisory-lock helpers in `@awthaq/test` `Rendezvous` (proven on Postgres, both race files moved), held hook-gap, interleaving, SCIM provisioning and roster-timing cases before any `src` change

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 11-02-PLAN.md — LIVE-01 `SqlStore.atomicallyShared`, the `OrganizationRecords` lock pair, `OrganizationLiveGate` (`child`, `deletion`), exposed as the tenth system module, deletion through `deletion`

**Wave 3** *(blocked on Wave 2 completion; run sequentially in one checkout)*
- [x] 11-03-PLAN.md — LIVE-01/LIVE-03 member add, invitation create and accept, role create through the gate; their held cases flipped
- [x] 11-04-PLAN.md — LIVE-01/LIVE-02 connection lifecycle create and domain-claiming update through the gate; SCIM connection create on the gate directly; pins re-pointed

**Wave 4** *(blocked on 11-03)*
- [x] 11-05-PLAN.md — LIVE-01/LIVE-03/LIVE-04 roster veto before team create's unit, team create, team-member add and roster apply through the gate; structural no-veto-under-gate test

**Wave 5** *(blocked on 11-05; has a human decision checkpoint)*
- [x] 11-06-PLAN.md — LIVE-04 SCIM group PATCH/PUT order so no veto hook runs under the gate, option chosen at a decision checkpoint

**Wave 6**
- [x] 11-07-PLAN.md — LIVE-04/LIVE-05 census with cross-check script, ADR-EA-041 Revision 1.8, behavior, traceability and docs revisions

**Wave 7**
- [x] 11-08-PLAN.md — LIVE-03/LIVE-05 close gates, three full-parallel Postgres runs, LIVE-05 recorded (shrink not taken), CI confirmation open

**Research**: needed. Lock hierarchy proof (shared vs exclusive, order against the claim lock and per-store locks), the deterministic race harness (`Rendezvous`, `waitForAdvisoryWaiter`), whether SCIM `scim_resource` rows are children needing the gate, lock acquisition for invitations (inviter-scoped) and roles. Suspension takes no gate lock (orphan fix only): the in-lock re-check refuses a suspended organization and a write already past it may complete, documented.

### Phase 12: Tenancy catalogue
**Goal**: One tenancy catalogue in `@awthaq/sql` owns declaration validation and coverage derivation, and `Auth.make` only calls it, with row-level-security coverage byte-for-byte unchanged.
**Depends on**: Phase 10 (the dropped tables change the real-composition covered list, which is then written once); runs after Phase 11 in the sequential order
**Requirements**: TEN-01, TEN-02, TEN-03, TEN-04
**Success Criteria** (what must be TRUE):
  1. A generated tenancy declaration matrix and a literal of the real composition's RLS-covered table list are committed before any move and reproduce byte for byte afterwards, including on CI Postgres.
  2. A single catalogue validates declarations (Derived parents, Global parents, cycles, stamped core tables) and derives coverage; `Auth.make` only maps its violations to `TenancyDeclarationInvalid`, which stays in core with the same tag, four causes and messages.
  3. One `IDENTIFIER` rule replaces the three copies, and the `TenantScope` pass-through exports are dropped with a changeset carrying a `Migration:` line.
  4. The rationale of ADR-EA-018 decision 10 and BEH-EA-328 for core's separate tenancy vocabulary is checked and either kept with a note or revised.
**Plans**: 4/4 plans complete

Plans:
**Wave 1**
- [x] 12-01-PLAN.md — TEN-01/TEN-03 pins before any `src` change: gate baseline, the 40-case declaration matrix with throw-order probes, the real 17-plugin composition literals (Postgres leg 1 spike), stub-table Postgres leg 2 with `enableRls`'s identifier refusal

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 12-02-PLAN.md — TEN-02/TEN-03 `TenancyCatalogue` (`declared`, `violations`, `coverage`) and the one `isPlain` predicate; `Auth.make` only maps the first violation; pins unedited

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 12-03-PLAN.md — TEN-03 conformance and contract runner on `TenancyCatalogue.declared`, one `Pin change:` re-point commit, `TenantScope` drops its seven pass-through names, changeset with a `Migration:` line per name

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 12-04-PLAN.md — TEN-04 notes in ADR-EA-018 1.8 and BEH-28 1.18, overview, traceability and README; phase-close gates with one full `pnpm test:pg`, CI confirmation open

**Research**: skip (the `CoreTables` precedent exists; the pin matrix is the work). `TenancyCatalogue.ts` must not import `TenantScope.ts`.

### Phase 13: One declared order per Records listing
**Goal**: Every Records listing declares its order once, and both the memory comparator and the SQL `ORDER BY` derive from that declaration, with the records contract refusing a listing that declares none.
**Depends on**: Phase 8 (BASE-04 census, BASE-06 collation measurement), Phase 10 (the domain listings are gone), Phase 11 (shares the four records files)
**Requirements**: ORD-01, ORD-02, ORD-03, ORD-04, ORD-05
**Success Criteria** (what must be TRUE):
  1. A listing declares its order once (an order-only `Keyset` declaration for unpaged lists) and its memory sort and SQL `ORDER BY` derive from it; each string key states whether it is canonical (exact order asserted) or collation-defined (self-consistency asserted), with `COLLATE "C"` still unused.
  2. Every listing in the BASE-04 census adopts a declaration or is exempt with a recorded reason; the four unordered Invitation and OrgRole listings return a deterministic order; `WebhookRecords` no longer uses `localeCompare` and its paging agrees with itself.
  3. `RecordsContract` fails a list operation with no declared order and runs one generated equal-`createdAt` case per declared listing on memory, SQLite and Postgres; the `RecordOrderPins` files are deleted only in the commit that proves the generated cases assert the same orders.
  4. Membership `offset` and SCIM `startIndex` stay on the wire with their `ORDER BY` derived from the declaration, cursor wire goldens pass unedited, and the plugin template and `docs/plugin-authoring.md` show the declaration.
  5. BEH-EA-036 is revised to reconcile the `COLLATE "C"` sentence with the lock-out, the v1.0 open `kid` collation item is closed as accepted (self-consistent), and the phase is confirmed on the Debian `postgres:16` CI image.
**Plans**: 12/12 plans complete

Plans:
**Wave 1**
- [x] 13-01-PLAN.md — baseline, order census and pin map with their check scripts (wave 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 13-02-PLAN.md — tracer: `Keyset.Order`/`key` with `text`, `sorted`, `KeysetSql.orderBy`, the `list` verdict, ApiKeyRecords adopts (wave 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 13-03-PLAN.md — `Keyset.reverse`, collation branch, `pages` walk, `unordered` form with a required reason, Listings fixture (wave 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 13-04-PLAN.md — Organization, Membership (offset), Invitation, OrgRole adopt (wave 4)
- [x] 13-05-PLAN.md — Team flat and CTE listings, Connection adopt (wave 4)
- [x] 13-06-PLAN.md — SAML and SCIM (offset) adopt (wave 4)
- [x] 13-07-PLAN.md — webhooks adopt, `localeCompare` removed, delivery paging agrees (wave 4)
- [x] 13-08-PLAN.md — api-key and device clients, device grants, impersonation, signing keys (`kid` collation) adopt (wave 4)
- [x] 13-09-PLAN.md — passkey and plugin template adopt; DomainClaims, RoleAssignments, TwoFactor unordered with reasons (wave 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 13-10-PLAN.md — read-ban, `Keyset.chronological` removed, census end state, pins deleted in the proving commit (wave 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 13-11-PLAN.md — BEH-EA-036, ADR-EA-041, docs, changeset, `kid` follow-up closed (wave 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 13-12-PLAN.md — phase close: every gate against the baseline, one full Postgres run, validation map (wave 7)
**Research**: needed. Collation policy for non-id text keys (domain, `kid`, `clientId`), the type-level `list` verdict, whether `sql(k.column)` escapes qualified columns such as `c.depth` and `t."createdAt"` for the Team CTE (mixed-direction and qualified-column listings are supported or exempt with a reason).

### Phase 14: Credentials one-call resolution (droppable)
**Goal**: A `Users` outage is no longer reported as signed out by `@awthaq/web`, and, if the phase proceeds, Credentials resolves a whole request in one call with one rotation rule.
**Depends on**: Phase 8 (BASE-03 outcome); otherwise independent, so it runs last and can be dropped
**Requirements**: RES-01, RES-02, RES-03, RES-04
**Success Criteria** (what must be TRUE):
  1. If BASE-03 was red, `@awthaq/web` `getSession` propagates a `Users` `StoreUnavailable` while a missing user still answers signed out; this lands on its own, with a changeset and spec note, even if RES-02..04 are dropped. If BASE-03 was green, the finding is recorded and RES-01 closes with it.
  2. (Droppable) Only the rotation of the resolved session is delivered, by one rule in shared code, on both the HTTP path and web, pinned by a test per path, with rotations still delivered at verify time when a later step fails.
  3. (Droppable) Credentials resolves a request in one call returning principal, session, optional user facts and the rotation to deliver, with one user read concurrent with principal resolution, and `@awthaq/web` no longer decorates `PrincipalResolver`.
  4. (Droppable) Path A keeps one `step` per declared scheme, the `CredentialsSurface` type pins pass under `tsc -b` (and the test tsconfig) in every plan, and ADR-EA-042 is revised additively, not reopened.
**Plans**: 8/8 plans complete

Plans:
**Wave 1**
- [x] 14-01-PLAN.md — baseline, then RES-01 alone (fix + flipped BASE-03, `@awthaq/web` patch changeset, BEH-EA-185 1.4), kept-cases and pin-neutral checks (pin and declaration sides) (wave 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 14-02-PLAN.md — RES-02 pins first: held P1/P2/P4 (HTTP), E1/E2/E3/E5 (engine), W2 (web), passing P5 and E4, each shown red unwrapped (wave 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 14-03-PLAN.md — tracer: settle-then-deliver in `Resolution.ts` with the eight pins flipped; web id filter removed; PIL-005 1.13 and every delivery-timing comment (wave 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 14-04-PLAN.md — RES-03 types and pins first: `Pin change:` commits for `Resolved.rotation` and `facts?`; held web one-read pin (wave 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 14-05-PLAN.md — tracer: `resolve(..., { user: true })` with lazy `PrincipalFacts`; web one call, one user read; facade exports 14 type names (wave 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 14-06-PLAN.md — `Variant.users`, one-read matrix U1-U11 (outage with rotation included), `Credentials.types.test.ts` (wave 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 14-07-PLAN.md — Path A structural guard, ADR-EA-042 1.3 (decision 10), BEH-EA-069 and BEH-EA-185, traceability, `@awthaq/server` minor changeset, READMEs (wave 7)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 14-08-PLAN.md — every gate against the baseline, one full `pnpm test:pg`, requirement map, CI confirmation open (wave 8)
**Research**: design pass first for `PrincipalResolver.resolve(session, facts?)` and which call sites besides web use `PrincipalResolverWithUserFactsLive`. Cut order if scope must shrink: RES-02..04 first, RES-01 stays.

## Progress

**Execution Order:**
Phases execute in numeric order: 8 → 9 → 10 → 11 → 12 → 13 → 14

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 8. Baseline and go/no-go measurements | v1.1 | 7/7 | Complete    | 2026-12-01 |
| 9. Event recorder | v1.1 | 6/6 | Complete    | 2026-12-02 |
| 10. DomainClaims as the only email-domain index | v1.1 | 8/8 | Complete    | 2026-12-02 |
| 11. Live-organization write gate | v1.1 | 8/8 | Complete    | 2026-12-02 |
| 12. Tenancy catalogue | v1.1 | 4/4 | Complete    | 2026-12-02 |
| 13. One declared order per Records listing | v1.1 | 12/12 | Complete    | 2026-12-03 |
| 14. Credentials one-call resolution (droppable) | v1.1 | 8/8 | Complete    | 2026-12-03 |
| 14.1. Address tech debt: live-gate census F1-F7 (INSERTED) | v1.1 | 8/8 | Complete    | 2026-12-03 |

### Phase 14.1: Address tech debt: live-gate census F1-F7 (INSERTED)

**Goal:** Every finding still open in the Phase 11 live-gate census is closed in code or in the record: the SAML signing key, the SAML session record and the active-organization pointer are written under the live gate; organization deletion, account erasure and team removal no longer deadlock with or leave residue for one another, each proven red and then green on Postgres; roster apply answers a typed error or converges instead of dying on a reachable race; and the census, ADR-EA-041 and the Phase 8 draft say what the code does.
**Requirements**: CEN-01, CEN-02, CEN-03, CEN-04, CEN-05, CEN-06, CEN-07, CEN-08, CEN-09
**Depends on:** Phase 14
**Success Criteria** (what must be TRUE):
  1. A SAML signing key, a SAML session record and an active-organization pointer cannot be written for an organization whose deletion has committed: each write takes the live gate shared (the key inside the connection create and update unit, a signing update that names no domain included through the lifecycle's optional `gated` field), proven by Postgres races in both interleavings with exact row counts and zero `StoreUnavailable` plus a SQLite twin; a refused session record leaves the sign-in successful.
  2. Team removal and team move against organization deletion (F2, F3), account erasure against deletion (F5) and team removal against member removal (F8) each went red on Postgres through the real API under a go/no-go rule committed first, and the fix commit turned each green.
  3. Roster apply skips a membership a concurrent call already removed or added, answers `TeamNotFound` when the team is gone (as `rename` and `addMember` do), never leaves a team membership for a removed team, and returns only what it wrote, matching its events.
  4. `11-CENSUS.md` section 9 records each finding's outcome (F1 to F8, F1d "no standalone path", residuals), every cite matches the tree and `11-census-check.sh` exits 0 with the new gated rows; ADR-EA-041 Revision 1.11 records the lock-order change; the Phase 8 draft and its script are marked superseded; BEH-EA-287 and BEH-EA-289 carry the shipped answers.
  5. The phase closes with three consecutive full-parallel `pnpm test:pg` runs green and every gate compared with the Phase 14 close plus the named movement.
**Plans:** 8/8 plans complete

Plans:
**Wave 1**
- [x] 14.1-01-PLAN.md — baseline and go/no-go rules first, then the tracer: `Rendezvous.waitForRowLockWaiter`, F2 and F3 held red on Postgres, deletion under the team-forest key turns both green (CEN-04)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 14.1-02-PLAN.md — F5 red then the erasure order fix; F1c red in both interleavings and a SQLite twin, then `setOrganization` under the gate (CEN-05, CEN-03)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 14.1-03-PLAN.md — F6 and P9: held roster and add races and unit cases, then roster apply converges, `rename`/`addMember` answer `TeamNotFound`, result lists match events (CEN-06)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 14.1-04-PLAN.md — D-11 `gated` on the lifecycle update, F1a key generation inside the gated unit, `SamlLiveSql` and the SAML key races (CEN-01)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 14.1-05-PLAN.md — F1b: the SAML session record under the gate, skipped on refusal, ACS-over-Postgres races and twin (CEN-02)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 14.1-06-PLAN.md — F8 red on three paths, the P9 guard race, the measured conflict with D-14's order decided at a checkpoint, then the `removeTeam` reorder (CEN-07)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 14.1-07-PLAN.md — census section 9 and every cite re-pointed, `11-census-check.sh` to G16, ADR-EA-041 1.11, BEH-EA-287/289, F7 supersede marks (CEN-08)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 14.1-08-PLAN.md — phase close: every gate against the baseline, three full-parallel `pnpm test:pg` runs, requirement and validation maps (CEN-09)
