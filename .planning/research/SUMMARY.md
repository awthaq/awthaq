# Project Research Summary

**Project:** awthaq, milestone v1.1 Architecture Deepening (batch 4: six candidates from the 2026-12-01 architecture review)
**Domain:** behaviour-preserving restructuring of an Effect v4 TypeScript auth monorepo (memory + SQLite + Postgres adapters)
**Researched:** 2026-12-01
**Confidence:** MEDIUM-HIGH (code facts HIGH; the C3 race and C6 outage defect are from code reading, not reproduced; Postgres collation and lock claims are not re-measured)

Detail lives in `STACK.md`, `FEATURES.md`, `ARCHITECTURE.md`, `PITFALLS.md` in this directory. Candidate labels: C1 one declared order per Records listing, C2 DomainClaims as the only email-domain index, C3 live-organization write gate, C4 event recorder in `@awthaq/test`, C5 tenancy catalogue in `@awthaq/sql`, C6 Credentials one-call resolution.

## Executive Summary

This milestone has no end-user features. It is six deepenings of an existing, well-gated codebase, and the research agrees on the shape: add no dependencies, change no versions, add no package edges, and treat every candidate as "pin the old behaviour, restructure, keep the pins unedited". Everything needed already exists in `effect@4.1.2`, `@awthaq/sql` (`SqlStore.atomically`, `KeysetSql`) and `@awthaq/test` (`TestMailbox`, `Rendezvous`). The work is dominated by risk management, not technology: Postgres-only behaviour (collation, advisory locks, RLS) is invisible to the local run, so each SQL-touching phase needs a CI Postgres confirmation on the Debian `postgres:16` image.

Three of the six candidates carry a premise that research could not confirm and that may shrink or close them. C3 (orphan child rows after organization delete) and C6 (a user-table outage looking like "signed out") are code-reading findings. C1 and C2 each hide a behaviour change inside an apparently mechanical step: C2's table drop silently loses one-connection-per-domain-per-protocol unless `UNIQUE(domain, protocol)` is added first, and C1's "one declaration" implies a code-unit order that Postgres `en_US.utf8` does not give for non-canonical text keys. The recommended approach is a measurement phase first (red tests, collation probe, site censuses with go/no-go rules fixed in advance), then the cheap test-only candidate (C4), then the correctness-bearing organization cluster (C2, then C3), then the contained C5, then the widest C1, with C6 last and explicitly droppable.

The main risks are lock-order deadlocks in C3 (a v1.0 victim surfaces as a user-visible `StoreUnavailable`), a lost rotation or RLS-coverage regression if C6 or C5 are moved carelessly, and edited oracles (the "never edited" pin files). Mitigations are red-first race tests driven by `Rendezvous`/`waitForAdvisoryWaiter`, a pin matrix for C5 reproduced byte for byte, and the rule that a pin is edited only in its own commit with its own reason. Six decisions need the user before requirements can be final (see "Open Decisions").

## Key Findings

### Recommended Stack

No additions. Keep `effect ^4.1.2`, `vitest 5.0.2`, `typescript 7.0.2`, `@effect/sql-pg|sqlite-node 4.1.2`. Do not bump `effect` during the milestone: `sql/*` is `@stability unstable` and the touched modules (`KeysetSql`, `SqlStore`, `Statement`) are exactly that surface. Read `effect@4.1.2` source, never the stale `rc.116` directory.

**Core technologies (all already present):**
- `Keyset.Declaration` + `KeysetSql.make` (`Seek.orderBy`): one declaration to memory `Order` and SQL `ORDER BY`; extend, do not replace (add a memory `Keyset.sorted`, an order-only declaration form without `cursorOf`).
- `SqlStore.atomically(sql, key)`: `pg_advisory_xact_lock(hashtextextended(key,0))`, re-entrant within a session, no-op on SQLite; the gate primitive. Never session-level `pg_advisory_lock`.
- `AuthEvents.subscribe` + `SubscriptionRef` (shape of `TestMailbox`): registers synchronously; keep `startImmediately: true` on the drain fork; deadlines on the real clock (suites run under `TestClock`).
- `Order.String` (UTF-16 code units): the memory twin; never `localeCompare` on stored values.

Unverified in STACK: whether `@effect/sql-libsql` shares the sqlite-node one-permit transaction acquirer; that no code path opens a transaction above READ COMMITTED (the in-lock re-check depends on it); that `(a, b COLLATE "C") > (?, ?)` plans well on Postgres 16.

### Expected Features

"Features" here are caller-visible behaviours that must survive, plus the new guarantees each deepening buys.

**Must preserve (table stakes):**
- C1: cursor wire bytes (golden `KeysetCursors.test.ts`), BEH-EA-036, every existing order (four `RecordOrderPins.test.ts` files), offset wire params (`offset`; SCIM `startIndex`/`count`).
- C2: one organization per domain across protocols, one connection per domain per protocol, `ConnectionDomainTaken`/`SamlDomainTaken` caller types, claim-before-connection under `organization_domain_claim:org:<id>`, uniform `SsoNotFound`.
- C3: per-surface refusal answers (missing equals suspended, MTI-009), early check before veto hooks (BEH-EA-287), connection remove and reads stay ungated, no IO or hooks under the lock.
- C4: subscribed before the recorder returns; steps that read without polling keep working; `TestAuth.layer` types untouched; failure text never names payloads (EOTS-010).
- C5: `TenancyDeclarationInvalid` tag, four causes and messages; `coverage()` output and DDL order; `auth.tenancy` shape.
- C6: Path A keeps `step` per scheme (ADR-EA-042), single-flight memo, rotation delivered at verify time, `Session` four-field shape, `getSession` BEH-EA-185 semantics, user read concurrent with principal resolution (RSC-007).

**New guarantees (differentiators):** deterministic order on every list including four currently unordered ones and an "undeclared order fails the contract" rule (C1); one routing index and a thinner `Sso` (C2); orphan-free child writes on Postgres (C3); the subscribe timing fix lives once with awaited `waitFor`/`refute` (C4); one tenancy walk and one `IDENTIFIER` (C5); one user read per request and no web-side decoration of `PrincipalResolver` (C6).

**Defer / anti-features:** converting Membership or SCIM paging to keyset (KEY-F1/F2, a wire change); foreign keys or `SERIALIZABLE`/`FOR UPDATE` for the gate (ADR-EA-004/041); real locking in the memory twin; DNS-verified domains; re-exporting `claim`/`release` at the organization root; a whole-chain Path A handler or reopening ADR-EA-042; adopting the recorder in `core/test/AuthEvents.test.ts` (it is the oracle for the recorder); moving `TenancyDeclarationInvalid` out of core.

### Architecture Approach

Strata are `api <- ports <- sql <- core <- server <- qadi <- plugins <- cli/test/features`; no new package edge is needed anywhere (all 29 `package.json` verified). Pattern: primitive in the records adapter, policy in an exposed domain service (`OrganizationDirectory`, `OrganizationConnectionLifecycle`), structural input across a stratum boundary (C5), declare once and derive the rest with the contract as proof (C1, C5). There is no `@awthaq/sso`; `Sso` is `packages/saml/src/Sso.ts` and must not import `DomainClaims` (`RecordsBoundary.test.ts`), so it reads through a new read side on the lifecycle.

**Major components touched:**
1. `ports/Keyset` + `sql/KeysetSql` + 11 to 16 `*Records` modules + `RecordsContract` (C1).
2. `organization/DomainClaims` + `OrganizationConnectionLifecycle` (read side) + `saml/Sso` + two table drops across two plugin ledgers (C2).
3. `OrganizationDirectory` gate + `OrganizationRecords.lockLive` + child stores + SCIM (C3).
4. `test/TestEvents` riding the `decorate` slot with `GuardLive`, replacing `features/.../EventCapture.ts` (C4).
5. `sql/TenancyCatalogue` called by `core/Auth.make`, error class stays in core (C5).
6. `server/internal` one-call entry consumed by `web/Session.ts` (C6).

### Critical Pitfalls

1. **C2 drops a uniqueness rule (Pitfalls 6, 7).** Per-protocol `UNIQUE(domain)` goes with the tables; the claim PK `(domain, connectionId)` does not replace it, so one organization could hold two connections per protocol per domain and `Sso` routes nondeterministically. Add `UNIQUE(domain, protocol)` in a migration with a pre-check, written red first on all three adapters; each package drops its own table after an idempotent re-backfill and a verifying query that fails the migration instead of dropping a route.
2. **C3 lock order and wrong row lock (Pitfalls 11, 12, 14).** Opposite-order acquisition between a child write and organization delete deadlocks and surfaces as `StoreUnavailable`. Write the lock order in an ADR-EA-041 revision, put the gate inside the primitive's `atomically` block, and prove it with a Postgres race per child kind against both delete and suspend. `FOR KEY SHARE` passes the delete test and fails the suspend test. Census which operations are gated today so cascade-delete, erasure and connection `remove` stay exempt.
3. **C1 collation on non-canonical text keys, and the contract enforcement break (Pitfalls 1, 2, 4).** Memory is code-unit, SQLite is bytes, Postgres `en_US.utf8` is linguistic; exact order is only safe for canonical lowercase uuidV7 ids. Mark each declared key as "canonical, exact order asserted" or "collation-defined, self-consistency only" as a field on the key. The new required verdict breaks every store suite, the plugin template and the authoring doc; land it last with a census proving each listing is declared or exempt-with-reason.
4. **C4 lag or miss, and false adoption (Pitfalls 15, 17, 18).** Registration time is not consumption time; rebuilding on `subscribe` plus a plain fork already failed five AdminWorld scenarios. Subscribe at build, expose `waitFor`, use real-clock deadlines sized against the project case budget, assert `droppedCount` is zero, and classify every site (adopt or exempt-with-reason) before adopting; a guard fails on a new hand-written capture.
5. **C5 two resolvers with different visibility rules, and silent RLS loss (Pitfall 19).** `Auth.checkTenancy` is plugin-scoped; `TenantScope.coverage` is name-based. A merged resolver can silently drop a table from RLS, which shows nowhere on SQLite. Pin a generated declaration matrix and a real-composition covered-list literal first; reproduce byte for byte.
6. **C6 rotation lost on failure and the `Effect.option` swallow (Pitfalls 20 to 23).** Returning the rotation as a success value loses it when a later step fails; keep `scope.deliver` as the channel. Web's `findById(...).pipe(Effect.option)` turns a `StoreUnavailable` into "signed out". The 12 type pins are checked by `tsc`, not vitest: run `tsc -b` in every plan.

Cross-cutting: local Postgres is `postgres:16-alpine` (no `en_US.utf8`) while CI is Debian `postgres:16`, so collation drift is invisible locally; run `tsc -b` before every cross-package vitest run (consumers resolve built `lib/`); every candidate needs spec Revision and Change History bumped together, a changeset, and a `Migration:` line for breaking exports.

## Implications for Roadmap

### Reconciling the four build orders

| Source | Order | What it optimises |
|---|---|---|
| FEATURES | 4, 2, 3, 1, 5 (6 droppable) | Dependency and file overlap; 2 before 3 so the lifecycle is rewritten once; 5 after 2 |
| PITFALLS | baseline, 2 before 3, 2 before 5, 1 last-ish, 4 and 6 independent | Red-test-first; the C3 red test should not target a claim sequence C2 then changes |
| ARCHITECTURE | 4, (5 and 6 parallel), 3, 2, 1 | Settle the lock hierarchy first, then build 2 on it; argues 2 before 1 explicitly |
| STACK | 1 first | A collation flag on `Keyset.key` is C1 infrastructure that domain-keyed listings could use |

Resolutions:

- **C2 before C3.** Two of three order-giving researchers (FEATURES, PITFALLS) say C2 first and the one dissenter (ARCHITECTURE) wants C3 first only to "settle the lock hierarchy". That need is met without reordering: decide the lock order in the baseline phase (an ADR-EA-041 revision draft plus the C3 red race test, which targets member-create vs organization-delete and does not touch claims), keep the claim key `organization_domain_claim:org:<id>` byte-identical in C2, and let C3 replace the lifecycle's `requireActive` with the gate on an already-rewritten lifecycle. C2 also deletes the caller-supplied `previous` argument, which simplifies what C3 gates. Doing C3 first forces a second pass over `OrganizationConnectionLifecycle`.
- **C2 before C5.** FEATURES and PITFALLS say so; ARCHITECTURE says the reverse so that the table removal is validated by the catalogue. The stronger argument is the real-composition covered-list literal and `Schema.lock` fixtures, which would be written twice if C5 went first. The catalogue's synthetic pin matrix can be authored earlier (in baseline) because it does not depend on the two tables, so C5's only wait is the move itself.
- **C1 last of the five (before the droppable C6).** All four agree 2 before 1 for the domain listings. C2 deletes `sortedDomains`, `ORDER BY domain` and `findByDomain`; C2's new claims read sorts domains in JS (or is declared collation-defined) so it is born compliant without needing C1. STACK's "C1 first for the collation flag" is rejected: the flag is only needed if the user lifts the `COLLATE "C"` lock-out (Open Decision 4), and then it can land inside C1 without ordering consequences for C2. The split "1a before 2, 1b after" is not recommended (doubles the contract surface change).
- **C4 first among code phases.** Unanimous: additive, test-only, low risk, and C2/C3 tests assert "no event on rollback or refusal" against it.
- **C6 last and droppable, but split.** The review calls it speculative and ADR-EA-042 closes a whole-chain handler. The red test for the `Effect.option` swallow is a measurement in the baseline phase; if it goes red, fix that defect on its own regardless of whether the one-call refactor proceeds.

### Phase 1: Baseline and go/no-go measurements (no production change)
**Rationale:** v1.0 taught that two premises written from code reading were wrong. Fix the go/no-go rule before measuring.
**Delivers:** record baseline (knip, coverage floors); decide the Debian-`postgres:16` default for `scripts/test-pg.sh`; red Postgres race for member-create and team-create vs organization-delete (C3 go/no-go, via `Rendezvous`/`waitForAdvisoryWaiter`); red `StoreUnavailable` test for web `getSession` (C6); one-line Debian measurement of `ORDER BY` on domain-shaped strings (Pitfall 2); C1 census (every `ORDER BY` in `packages/*/src` against its memory twin, direction and tie-break, plus the four unordered lists and the CTE/queue exemptions); C4 site table (adopt or exempt, with reason); C5 pin matrix literals; lock-order ADR draft; capture-site count reconciled (see Gaps).
**Avoids:** Pitfalls 2, 14, 17, 19, 22, 24, 28; a phase built on an unreproduced premise.

### Phase 2: Event recorder (C4)
**Rationale:** lowest risk, makes later phases' negative assertions cheap, no production behaviour change.
**Delivers:** `TestEvents` in `@awthaq/test` beside `TestMailbox`, riding the `decorate` slot; migration of the four Worlds and plugin tests in the site table; `features/.../EventCapture.ts` removed or re-exported; `world-table.steps.test.ts` guard updated; ADR-EA-054 revision.
**Uses:** `AuthEvents.subscribe`, `SubscriptionRef`, real-clock deadlines. **Avoids:** Pitfalls 15 to 18.
**Rule:** two recorder race tests red-before/green-after (recorded mutation); AdminWorld's five scenarios pass unedited three runs in a row; `core/test/AuthEvents.test.ts` stays hand-written.

### Phase 3: DomainClaims as the only email-domain index (C2)
**Rationale:** largest blast radius; settles the lifecycle and claim state that C3 and C5 build on. Highest correctness value.
**Delivers:** `UNIQUE(domain, protocol)` migration with pre-check; read side on `OrganizationConnectionLifecycle` (`routes(domain)`, `domainsOf(connectionId)`) with a cross-tenant witness; `Sso` routes through it; records stop storing domains; two drops (organization ledger first, then saml) each preceded by idempotent re-backfill and a failing verification query; tenancy declarations, `schema.sqlite.json`, `AuthComposition.test.ts` and ~40 tests updated; BEH-EA-317/318 and ADR-EA-023/040 revised.
**Avoids:** Pitfalls 6 to 9. **Rule:** same-organization duplicate refused on memory, SQLite and Postgres (red first); the v1.0 opposite-order and update-vs-remove Postgres races stay unedited; refusal still names the first foreign domain in input order; owner inserts stay sorted in JS; discovery takes no claim lock.

### Phase 4: Live-organization write gate (C3)
**Rationale:** the only candidate that fixes a probable data-integrity bug; goes after C2 so it gates a settled lifecycle.
**Delivers:** the gate (shape per Open Decisions 2 and 3) around the primitive write of member, team, invitation, role, SCIM link and connection create; deletion takes the gate first or last per the decided lock order; SCIM stops faking a domain claim to get the lock; per-backend guarantee table in the ADR (memory is sequential only); a "gated today / gated after / error today / error after" census with exemptions (cascade deletes, erasure, connection remove, reads).
**Avoids:** Pitfalls 10 to 14, 30. **Rule:** if Phase 1's red race does not go red, shrink to a SCIM-only tidy-up or close. Acceptance is exact outcome counts and zero `StoreUnavailable` across three consecutive full-parallel Postgres runs.

### Phase 5: Tenancy catalogue (C5)
**Rationale:** contained; waits for C2 so the real-composition literal and fixtures are written once.
**Delivers:** `sql/TenancyCatalogue` (structural input, plain-data violations, `coverage`), `Auth.make` only maps violations to `TenancyDeclarationInvalid`, one `IDENTIFIER`, merged test suites, `TenantScope` pass-through exports dropped with a `Migration:` changeset. `TenancyCatalogue.ts` must not import `TenantScope.ts`.
**Avoids:** Pitfalls 19, 31. **Rule:** the matrix and the real-composition covered list reproduce byte for byte; Postgres confirmation in CI.

### Phase 6: One declared order per Records listing (C1)
**Rationale:** widest (11 to 16 modules, `RecordsContract`, plugin template and authoring doc) and riskiest on collation; last on a settled shape, with C2 having removed the domain listings.
**Delivers:** order-only declaration form and `Keyset.sorted`; `KeysetSql.orderBy` usable without a seek (mixed direction and qualified-column listings either supported or exempt with reason); adoption per module; the four unordered lists get `(createdAt, id)` ascending; `localeCompare` removed from `WebhookRecords`; the `list` verdict (compile-time) enforced last; pin files deleted only in the commit that proves the generated cases assert the same literals; template and docs updated in the same phase.
**Avoids:** Pitfalls 1, 3 to 5, 33, 34. **Rule:** offset paging stays; cursor goldens unedited; every adopted listing runs the shared sub-millisecond case; non-canonical `kid`/domain cases pass on Debian Postgres in CI.

### Phase 7: Credentials one-call resolution (C6) (droppable)
**Rationale:** independent, speculative per the review, no coupling; only proceed if the others land with room to spare.
**Delivers:** `resolve` additive result (principal, session, optional user facts, rotation), one user read, web stops decorating `PrincipalResolver`; ADR-EA-042 revision; `PrincipalResolver.resolve(session, facts?)` design pass first.
**Avoids:** Pitfalls 20 to 23. **Rule:** rotation followed by a failing resolver is still delivered; `tsc -b` plus the test tsconfig in every plan; user facts opt-in so Path A's `R` does not widen.

### Phase Ordering Rationale

- Dependencies: C2 shares `OrganizationConnectionLifecycle`, `DomainClaims` and the lock with C3; C2 removes tables that C5's coverage lists and C1's domain listings reference; C1 and C3 touch the same four records files (run sequentially, `workflow.use_worktrees=false`); C4 and C6 are decoupled.
- Each SQL-touching phase (C2, C3, C5, C1) should be its own PR so CI Postgres confirms it before the next builds on it; record the CI run id like the v1.0 follow-up.
- Cross-phase gates every time: `tsc -b`, `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm spec:verify:strict`, `pnpm check:error-tags`, `pnpm check:transactions`, `pnpm coverage`, `pnpm knip` against baseline, plus `pnpm test:pg` for C1, C2, C3, C5.

### Research Flags

Needs `/gsd-plan-phase --research-phase` or an in-phase measurement plan:
- **Phase 4 (C3):** lock hierarchy proof, shared vs exclusive, deterministic race harness, suspension semantics, whether SCIM `scim_resource` rows are children needing the gate, lock acquisition for invitations (inviter-scoped) and roles.
- **Phase 3 (C2):** parity-assertion migrations on both dialects, expand/contract if any deployment exists, whether discovery hides suspended organizations, view composition for `emailDomains`, `Sso` protocol vocabulary (`"oauth"` in claims vs `"oidc"` in `SsoProtocol`).
- **Phase 6 (C1):** collation policy for non-id text keys, type-level `list` verdict, whether `sql(k.column)` escapes qualified `c.depth`/`t."createdAt"` for the Team CTE.
- **Phase 7 (C6):** short design pass on `PrincipalResolver.resolve(session, facts?)`, plus the two user decisions below.

Standard patterns (skip research):
- **Phase 2 (C4):** `TestMailbox` is the template; only the site table is needed.
- **Phase 5 (C5):** `CoreTables` precedent exists; the pin matrix is the work.

## Open Decisions (the user must make these before requirements are final)

| # | Decision | Research positions | Recommendation |
|---|---|---|---|
| 1 | Keep `UNIQUE(domain, protocol)` on the claim table (C2)? | All four-file readings say dropping the per-protocol tables without it loses one-connection-per-domain-per-protocol and makes `Sso`/`discover` nondeterministic | Keep it. It revises BEH-EA-317's "defence in depth" sentence and moves the `ConnectionDomainTaken`/`SamlDomainTaken` records-contract cases to the lifecycle or `DomainClaims` suite. |
| 2 | Gate lock: shared vs exclusive, and mechanism (C3) | ARCH: shared advisory key `organization_org:live:<id>` for writers, exclusive for delete, taken first. STACK: exclusive `atomically` key first, rejects `FOR SHARE` (SQLite lacks it). PITFALLS: organization row `FOR SHARE` with the liveness predicate in one statement, taken last; also an opposite lock-order rule. FEATURES: org lock outermost. | The two sides disagree on outermost-first vs row-last; both are internally consistent if deletion is ordered to match. Decide in Phase 1 from the red race and the ADR draft. Default: shared mode for writers (avoid serialising SCIM sync with admin writes), exclusive for delete, advisory key on both dialects (SQLite skips the lock, keeps the re-check). |
| 3 | Does suspension take the gate? (C3) | FEATURES: more than the orphan fix, requirements decision. ARCH: no lock on suspend; an in-flight write may finish. PITFALLS: suspend-vs-write needs its own test and rules out `KEY SHARE`. | Orphan fix only: the in-lock re-check refuses a suspended organization, `suspend` takes no extra lock, document that a write already past the re-check may complete. Promote to a lock only if the user wants strict linearisation (BEH-EA-237 revision). |
| 4 | `COLLATE "C"` for non-id text keys (domain, `kid`, `clientId`)? (C1) | STACK: opt-in `collation: "binary"` on `Keyset.key`, pg-only branch (precedent in `AuditLogStoreSql`, `RelayCursorStoreSql`), never on id tie-breaks. PITFALLS and FEATURES: user locked it out in v1.0; defeats default-collation index use. Note `spec/behaviors/05-persistence-stratum.md:116` still names it as the fallback. | Keep the lock-out: mark such keys "collation-defined, self-consistency asserted", sort domains in JS where order is observable. Reconcile the BEH-EA-036 sentence in the revision either way. STACK's opt-in is the fallback if the Phase 1 probe shows an observable regression. |
| 5 | Web Users-outage semantics (C6) | BEH-EA-185 and the function's own header say a `StoreUnavailable` propagates as a rejection; the code turns it into `undefined` via `Effect.option` (not reproduced) | Propagate; fix as its own change if the Phase 1 test is red, with a changeset and spec note. Keep "user gone" (`UserNotFound`) as `undefined`. |
| 6 | Planted-rotation delivery rule (C6) | Web drops a rotation whose session is not the resolved one; the HTTP path delivers every verified rotation, including one later rejected by the `actingAs` filter | Adopt web's stricter rule in the shared code. This is an observable HTTP change; needs a test per path and an ADR-EA-042 revision. |

Smaller decisions to fold into requirements: should `Sso` discovery hide suspended organizations (today it does not); expand/contract migrations if any deployment exists (default: one release, pre-1.0 and unpublished); whether to adopt the recorder in `core/test` through the existing relative-path precedent or leave those sites; keep or drop C6 entirely.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Read from installed `effect@4.1.2` and the repo. MEDIUM for Postgres collation and lock semantics (reasoned plus the v1.0 Debian measurement, not re-run). `sql-libsql` and the READ COMMITTED assumption are unverified. |
| Features | HIGH / MEDIUM | HIGH on code and spec facts, every file cited was read. MEDIUM on C3 and C6 findings (code reading, not reproduced). |
| Architecture | HIGH / MEDIUM | HIGH on dependency direction and inventories (all 29 `package.json` read). MEDIUM on design recommendations that carry a named alternative (gate placement, read side on lifecycle). |
| Pitfalls | MEDIUM-HIGH | Grounded in named files and v1.0 history; Docker not running, so nothing Postgres was executed; two items (domain `ORDER BY` collation, the C6 outage) marked unverified. |

**Overall confidence:** MEDIUM-HIGH. The structure and ordering are well supported; the phase sizes for C3 and C6 are contingent on the Phase 1 measurements.

### Gaps to Address

- **Capture-site count (58 vs 47 vs 59):** the review counts 58 sites in 23 files. FEATURES counts about 59 `startImmediately` occurrences in 22 files. ARCHITECTURE counts 47 `.stream`/`.subscribe` occurrences in tests (about 29 in 10 `core/test` files). PITFALLS counts 63 files touching `.stream`/`.subscribe`/`PubSub`. The methods differ, so these are not contradictions. One hypothesis, unverified: 59 `startImmediately` sites minus 11 in `core/test/AuthEvents.test.ts` and 1 in `ports/test/PasswordHasherConcurrency.test.ts` (not events) is 47, matching ARCHITECTURE's number. Treat that as a coincidence until the Phase 1 site table classifies each site as adopt or exempt; the requirement should say "every site in the table", not a number. Also unresolved: ARCHITECTURE says `core/test` cannot depend on `@awthaq/test` (dev cycle) while FEATURES cites an existing relative-path import (`../../test/src/TestSql.ts`) as precedent; check `tsc -b` and `workspace:check` behaviour before deciding.
- **C1 module and site counts differ:** FEATURES says 13 `chronological` calls in 11 modules and about 28 list operations (review says about 20); ARCHITECTURE says 16 `*Records.ts` modules and about two dozen list operations. The Phase 1 census settles it.
- **C3 premise:** unreproduced. The Phase 1 red test is the go/no-go; if green, shrink the phase.
- **C6 premise:** the outage swallow is from reading; confirm by running.
- **Domain `ORDER BY` collation on Debian Postgres:** one measurement, feeds C2 and C1.
- **ADR-EA-018 decision 10 and BEH-EA-328 rationale for core's separate catalogue vocabulary:** read before C5 merges the two resolvers (the review asks this explicitly).
- **Which call sites besides web use `PrincipalResolverWithUserFactsLive`:** grep in the C6 design pass.
- **Ungated children outside the stated scope:** `saml_sp_key`, `saml_session`, `ActiveContextRecords`, SCIM `scim_resource`. Record as findings; do not widen C3 silently.
- **Existing orphans** from before the gate are not repaired by C3; a one-off audit query is a separate decision.
- **Known open from v1.0:** worker-keyed schema collisions when two vitest processes share a database; load-induced timing flakes. New race and recorder tests are new flake candidates; assert counts, never timing.

## Sources

### Primary (HIGH confidence)
- Repository at `ac865559`: `packages/ports/src/Keyset.ts`, `sql/{KeysetSql,SqlStore,TenantScope,CoreTables}.ts`, `core/{Auth,AuthEvents}.ts`, `organization/{DomainClaims,OrganizationConnectionLifecycle,OrganizationDirectory,OrganizationMigrations,ConnectionRecords}.ts`, `saml/{Sso,SamlRecords,Saml}.ts`, `scim/*`, `webhooks/WebhookRecords.ts`, `server/{Credentials,Authentication}.ts` and `internal/*`, `web/Session.ts`, `test/{TestMailbox,RecordsContract,Rendezvous}.ts`, `features/step-definitions/shared/EventCapture.ts`, all 29 `package.json`.
- `node_modules/.pnpm/effect@4.1.2` source (`Order`, `PubSub`, `Channel`, `Stream`, `Effect`, `sql/Statement`); Context7 `/effect-ts/effect-smol` migration notes.
- `.planning/PROJECT.md`, `.planning/REQUIREMENTS.md`, `.planning/milestones/v1.0-FOLLOWUP.md`, `v1.0-ROADMAP.md`, `.planning/RETROSPECTIVE.md`.
- Spec: BEH-EA-036, 237, 245, 317, 318, 328, 354, 359; ADR-EA-001, 004, 010, 018, 023, 034, 037, 040, 041, 042, 044, 054.

### Secondary (MEDIUM confidence)
- PostgreSQL advisory-lock, READ COMMITTED snapshot, row-lock conflict table and locale-collation behaviour, from documented rules not re-fetched this session; the v1.0 Phase 3 measurement on Debian `postgres:16` is the in-repo evidence.
- Architecture review report of 2026-12-01 (candidates as restated by the researchers).

### Tertiary (LOW confidence, needs validation)
- Domain `ORDER BY` collation drift on glibc (hypothesis, Pitfall 2); C3 orphan race and C6 outage swallow (code reading only); `(a, b COLLATE "C") > (?, ?)` planning on Postgres 16.

---
*Research completed: 2026-12-01*
*Ready for roadmap: yes*
