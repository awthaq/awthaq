# awthaq

## What This Is

awthaq is a TypeScript authentication runtime built natively on Effect v4: every capability is a service, every contribution is a `Layer`, and plugins compose through the type checker. It is implemented, pre-1.0 and unpublished (see `spec/overview.md`). It serves applications that need sessions, credentials, organizations and federation, with authorization delegated to qadi.

## Core Value

Composition is checked by the compiler: a missing plugin, port or duplicate slot is a compile error, not a runtime surprise.

## Requirements

### Validated

- ✓ Plugin architecture, ports, core modules, SQL adapters, 20+ plugin packages and the CLI are implemented with passing suites (`spec/overview.md`, status banner)
- ✓ Architecture deepening plans 01-30 (batches 1-2, see `.planning/README.md`)
- ✓ Architecture deepening batch 3 (plans 31-40 and phases 1-7) — v1.0, plus the follow-up round in `.planning/milestones/v1.0-FOLLOWUP.md`
- ✓ Architecture deepening batch 4: the six candidates of the 2026-12-01 review (listing order, domain routing, live-organization gate, event capture, tenancy catalogue, one-call credentials) plus the live-gate census close-out (Phase 14.1) — v1.1, 43/43 requirements (`.planning/milestones/v1.1-REQUIREMENTS.md`)

### Active

(None: the next milestone's requirements are defined by `/gsd-new-milestone`. Carried-over candidates are listed under Next Milestone Goals.)

### Out of Scope

- New end-user features: the deepening milestones only deepen existing modules
- Publishing to npm: the project stays unpublished

## Context

- Brownfield monorepo, `packages/*` plus `features/` (BDD) and `spec/` (ADR-EA-NNN, BEH-EA-NNN, traceability).
- `.planning/NN-name/PLAN.md` holds the earlier numbered deepening plans (01-30); `.planning/IMPLEMENTING.md` is their agent process. GSD artifacts now sit beside them.
- Decisions live in `spec/decisions/`; the domain glossary is `spec/overview.md`. Architecture vocabulary: module, interface, implementation, depth, seam, adapter, leverage, locality.
- The v1.1 review report is `/var/folders/vn/44p0pxgs4z98v7cl11l4_r4c0000gp/T/architecture-review-20261201-203215.html` (a temp file; its six candidates are restated in Current Milestone and REQUIREMENTS.md). Candidates 3 and 6 were reproduced in Phase 8 (BASE-02 and BASE-03 both red) and fixed in Phases 11 and 14.
- After v1.1 (2026-12-03): `pnpm test` 7051 passed, full `pnpm test:pg` 7140 passed, BDD 1588 passed; Postgres legs run locally on Debian `postgres:16`, with CI confirmation open (`origin` is configured, but nothing from v1.1 has been pushed). Phase work lives on `gsd/phase-NN` branches that the user fast-forwards into `main`.

## Constraints

- **Quality bar**: the cleanest solution, not the simplest; complexity is accepted (user instruction, 2026-11-14)
- **ADRs**: do not silently contradict an ADR; surface and revise explicitly (ADR-EA-041, 042, 044, 054 are adjacent)
- **Verification**: each change passes `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm spec:verify:strict`, and `pnpm test:pg` when a SQL adapter changes
- **Git**: never stage `.reports/`, `.claude/` or `.scratch/`

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Bootstrap GSD beside the existing numbered plans | User chose this on 2026-11-14 over continuing the plan-NN format | ✓ Good (v1.0, v1.1 run through it) |
| Scope all 8 review candidates | User: "resolve all the Arch issues" | ✓ v1.0 |
| Run executors sequentially in the milestone worktree (`workflow.use_worktrees=false`) | The worktree is the only checkout with `node_modules` and a built `lib/`; per-plan sub-worktrees would need a fresh install and merge-back | ✓ Phase 1 |
| Pin output before moving it: baseline and test matrix commit green before any `src` change | A behaviour-preserving refactor needs an oracle that predates it | ✓ Phase 1 |
| `config list` inlined into `Cli.ts`, `ConfigList` removed from the `@awthaq/cli` export (minor changeset with `Migration:` line) | A single-use module behind a public export was a pass-through; the ECS-005 canary guards redaction | ✓ Phase 1 |
| `Output.report` takes an optional `{ json }` override; plugin views resolve `--format`/`--json` once in `PluginViews.ts` | Dot beats `--json` on graph/default only; the override keeps that precedence exact | ✓ Phase 1 |
| `Migration.apply` result and `openapi` stdout go through `Output.report`; the apply status preview stays hand-guarded | The preview prints before the drift and pending checks, while `report` couples text and document at one point | ✓ Phase 1 |
| `TestAuth.ts` is a named-re-export facade over `internal/{composition,session,appHarness,contractRunner}.ts`; the export surface is pinned by `TestAuthSurface.test.ts` | The surface diff and a permanent runtime-key pin make the split provably non-breaking; `internal/` modules never import the facade (`pnpm circular` counts type-only imports) | ✓ Phase 2 |
| The two core census tests keep scanning source text; only their four `file:` literals changed | They import nothing from `TestAuth`, so they are not consumers; ROADMAP criterion 1 was reworded to say so | ✓ Phase 2 |
| One `Keyset` module in `@awthaq/ports` (`paginate`, `window`, clamp 1..200 default 50) and a `KeysetSql` builder in `@awthaq/sql`; adapters supply only `fetch`, so `+1` is applied once by construction | Three listings had three page contracts and five `limit + 1` sites; the declared order now derives the memory comparator, the SQL seek and the ORDER BY | ✓ Phase 3 |
| Cursor wire bytes unchanged; `UserStore` page field `next` renamed `nextCursor` (one `Migration:` changeset) | The wire is the public contract and is pinned by a golden test; the port-field rename is the one intended breaking change, pre-1.0 | ✓ Phase 3 |
| Mixed-case ids are asserted for self-consistency, canonical uuidV7 ids for exact code-unit order; no `COLLATE "C"` | Verified on Debian `postgres:16` (`en_US.utf8`), the image CI uses; local `test:pg` uses alpine and hides drift | ✓ Phase 3 |
| One exposed `OrganizationConnectionLifecycle` service in `organization` owns claim-then-write, release and the suspended-organization gate for SAML and OIDC, parameterized by a protocol descriptor (`{ protocol, refuse, taken, isGone }` plus caller `prepare`/`write`); events stay with the callers | Two protocols had drifted copies of the claim sequence and different gates; the module keeps `organization` free of SAML types and makes the policy (`findActive` on create, update and refresh, none on remove) one decision | ✓ Phase 4 |
| `DomainClaims` serialises per organization with an advisory lock (`organization_domain_claim:org:<id>`), claims first, owner rows inserted sorted and read in input order; the OIDC secret is sealed before the lock | A reproduced Postgres update-vs-remove deadlock and an opposite-order two-organization deadlock; no external IO may run under the lock | ✓ Phase 4 |
| `DomainClaims` leaves the organization root export (stays on `@awthaq/organization/records`); SCIM is untouched and its `createConnection` orphan is recorded as F-04-01 | The claim table is a records boundary, not a plugin surface; SCIM has no domains or update | ✓ Phase 4 |
| One `CoreTables` catalogue in `@awthaq/sql` (name, owner, tenancy `partitioned|directory|none`, `replicated`, sealed view over `CoreSealedColumns`, optional reason; no column types or DDL) is the single list; `TenantScope` lists, `Auth.ts` Derived-parent check (stamped view), `LaggingReplica.coreTables` and the BDD stamped-table assertion project from it; `auth_relay_cursor` and `rate_limit_buckets` are classified `none`, not replicated, with reasons | Two real hand copies and two unclassified core tables remained, so the roadmap's minimal-fix branch did not apply; a drift guard (SQLite and Postgres) fails when a core migration creates an unclassified table, and the sealed AADs are pinned by inline literals | ✓ Phase 5 |
| Record-store scaffolding: `StoreFailure.labelled(store)` (16 modules) and `Keyset.chronological` (11 sites) shipped; `tenant-visibility`, `wire-row` and `sqlstore-make` not pursued; Track A closed in ADR-EA-041 Rev 1.7 and ADR-EA-046 released; `*Shape`, labels, `Ref` counts and lock keys unchanged | A per-helper go/no-go rule fixed before measurement (at least 5 files, deletion test, behaviour-preserving) kept only the helpers that earn their place; declaration hashes and order pins prove no contract change; memory-twin id order is now code-unit (canonical uuidv7 ids identical), accepted by the user; F1/F2 tie-break gaps recorded open | ✓ Phase 6 |
| World scaffold is a small `captureEvents` helper (Admin, Password, Domain) composing with `TestAuth.layer`, not a wrapper; all 31 Worlds classified (3 scaffolded, 5 hand-wired exempt, 23 no repeated tail) and guarded; `server/Credentials.ts` split into five `internal/` modules behind a 30-name facade | Census showed `lazyApp` and `TestClock` were already single `TestAuth` calls and a wrapper would restate 8 type parameters and risk erasing the missing-service compile error; the facade split is verbatim (probe diff empty, runtime-name pin, behavioural suites unedited); WORLD-01 wording reworded after research and accepted by the user; helper kept for locality (net about +1 line) | ✓ Phase 7 |
| Measure before changing `src`: baseline, go/no-go rules committed before the race and outcome tests, censuses with cross-check scripts, a collation probe and a lock-order draft; `scripts/test-pg.sh` defaults to Debian `postgres:16` with `--shm-size=1g` | Two milestone premises were code-reading claims; fixing the rule before measuring prevents fitting it to the result | ✓ Phase 8 (BASE-02 red: Phase 11 keeps LIVE-01/03; BASE-03 red: RES-01 in Phase 14; 30 listings, 9 unordered; 59 capture sites, 42 adopt; PG `en_US.utf8` differs from JS order, `COLLATE "C"` matches; gate lock `organization_live:org:<id>` first) |
| One scoped recorder `TestEvents.record(keep?)` in `@awthaq/test` (subscribe at call time, `forkScoped({ startImmediately: true })` drain, `waitFor`/`refute`, dropped-count and throwing-`keep` failures without payload), sharing `internal/recording.ts` with `TestMailbox`; `EventCapture.ts` deleted; a token-scan guard pins the 12 remaining hand-written captures at exact counts with reasons | The subscribe-timing guarantee had to live once; the mutants M1/M2 prove the race tests discriminate; the guard was hardened through review (comments and strings ignored, `on`/`onBatch` only where `AuthEvents` is named, build output skipped) | ✓ Phase 9 (EVT-01..04; unit 6781/2/29, BDD 1581/44; `RedactionGuard.ts` stays hand-written: it pushes to the inspector and the recorder has no push hook) |
| `organization_domain_claim` is the only email-domain index: `UNIQUE(domain, protocol)` with a pre-check that names duplicates and deletes nothing; `OrganizationConnectionLifecycle` gains `routes`/`domainsOf` and loses the caller-supplied `previous`; `Sso` and both stores route email through it, the domain being the text after the last `@`; OIDC and SAML records stop storing domains and both per-protocol tables are dropped after an idempotent re-backfill and a two-way exact-tuple verification that fails (naming offenders, deleting nothing) rather than lose or invent a route | One table had to answer "which connection owns this domain"; stored protocol names stay (`oauth`/`saml`) and `Sso` maps at its boundary; reads compose domains in the stores via `domainsOf` (SAML records may not read claim tables) with a JS code-unit sort (BASE-06); SAML email trust reads `domainsOf` and fails closed; review closed WR-01..03 (dangling OIDC claim routes nowhere, domains read before the write, real-upgrade orphan test) and made the drop messages say what they do | ✓ Phase 10 (DOM-01..05; branch `gsd/phase-10`; unit 6811/2/29, BDD 1581/44, local Postgres 6858; two recorded DOM-04 exceptions: the race test's `domainRows` key, multi-`@` emails route by the last `@`; deferred: `SamlRecords.refresh` duplicate of `update` (public API), batched `domainsOf` for `list`; CI confirmation open) |
| Every organization child insert runs under one live-organization gate: `OrganizationLiveGate.child` takes the shared advisory lock `organization_live:org:<id>` (built only in `OrganizationRecords`), re-reads the organization and refuses a gone or suspended one with the internal `OrganizationGone`, mapped at each surface to its existing early-check answer; deletion takes the gate exclusively. No veto hook or IO runs under the gate (team-create roster veto moved before the unit; SCIM group rename folded into `applyRoster(name)`, the user's option A); SCIM connection create calls the gate directly | A child row written while its organization was being deleted survived as an orphan (BASE-02 red on Postgres); one shared lock that deletion takes exclusively closes the window without serialising writers to each other | ✓ Phase 11 (13 gated sites, census `sites=33 gated=13 missing=0`; race cases green on Postgres, three full runs 6928 passed; a nested gate keeps its lock only when it succeeds; F1 ungated SAML/active-context tables, F2/F5 deadlock and F3 closure-race candidates recorded as follow-ups; CI confirmation open) |
| One tenancy catalogue, `@awthaq/sql` `TenancyCatalogue` (`declared`, `violations`, `coverage`), owns what plugin tenancy declarations mean: `Auth.make` maps its first violation to the core-owned `Auth/TenancyDeclarationInvalid` and sets `auth.tenancy` from `declared(order)`; `TenantScope` keeps only `enableRls`, `disableRls` and `withTenant` (seven pass-through names dropped with `Migration:` lines); one internal `isPlain` identifier predicate, each caller keeping its failure shape; core keeps its `partitioned`/`directory`/`none` vocabulary (TEN-04, ADR-EA-018 1.8) | Validation and coverage were written twice and could drift; RLS coverage had to stay byte for byte, so a 40-case matrix, the real 17-plugin composition (33 entries, 8/10/23/25 covered) and Postgres policy read-backs were pinned before the move and re-pointed only in one `Pin change:` commit | ✓ Phase 12 (TEN-01..04; both Derived-parent rules kept, unification deferred; real composition confirmed on Postgres; unit 6918, BDD 1587, full Postgres 6992; follow-ups: `enableRls` not atomic on a bad identifier, a core-named plugin table replaces core's policy; review IN-01/IN-02 deferred; CI confirmation open) |
| Every Records listing declares its order once as a `Keyset.Order` (keys with a direction, string keys carrying `text: canonical | collation`); the memory sort (`Keyset.sorted`) and the SQL `ORDER BY` (`KeysetSql.orderBy`, identifiers escaped, no `COLLATE`) both derive from it; the records contract refuses `read` on any row-returning operation and generates a `list` case per declaration (tie groups, a `pages` walk for paged listings) or takes an `unordered` verdict with a reason; `Keyset.chronological` and `RecordOrderPins` deleted | Nine listings had no order at all and the rest wrote it twice (comparator and SQL) with `localeCompare` drift; one declaration makes the adapters agree by construction, and the generated case replaces the hand-written pins (deleted only after `--run` matched all 11 and five mutations failed) | ✓ Phase 13 (ORD-01..05; 28 listings, census `offenders=0`; canonical keys asserted exactly, collation keys self-consistent per BEH-EA-036 1.16, v1.0 `kid` follow-up closed as accepted; unit 7001, BDD 1587, full Postgres 7074; accepted limit: within-tie id order unprovable for minted ids on ascending listings; review IN-01..03 deferred; CI confirmation open) |
| `@awthaq/web` `getSession` reads the user through `readUser`, which maps only `UserNotFound` to "no user" (a `Users` `StoreUnavailable` rejects); a rotated session secret is delivered by one rule, `settle` in `Resolution.ts`, once per (scope, session id) on the carrier the session resolved through, after tier admission and the impersonation `actingAs` rule, or before a principal-stage `StoreUnavailable` surfaces; `credentials.resolve(presented, tier, scope, { user: true })` returns `ResolvedWithUser` from one lazy single-flight user read (`PrincipalFacts`) that `PrincipalResolver.resolve(session, facts?)` shares; `Resolved` carries `rotation`; web makes one call and no longer decorates `PrincipalResolver`; `Credentials.make` keeps `R = Sessions | PrincipalResolver` (ADR-EA-042 1.3 decision 10) | `getSession` reported a `Users` outage as signed out (BASE-03 red), and rotations were delivered at verify time for sessions that never resolved the request (planted, tier-refused, impersonation without `actingAs`), with a second copy of the rule in web; one settle rule and one shared read close both and halve web's user reads | ✓ Phase 14 (RES-01..04; RES-01 landed alone first; Path A keeps one `step` per scheme under a structural guard; three declared `Pin change:` commits; review WR-01 closed by test W1, IN-01 (`collecting`'s unused `rotations`) deferred; accepted: an interrupt between verify and settle loses that rotation (grace window), the HTTP path's `WithUserFactsLive` still reads the user itself; unit 7028, BDD 1587, full Postgres 7100; CI confirmation open) |
| Close the Phase 11 live-gate census in code: the SAML SP signing key (generated inside the lifecycle `write`, opt-in `PreparedUpdate.gated`), the `saml_session` record (a `Gone` refusal skips the record, sign-in still succeeds) and the active-organization pointer (`Gone` answers `MembershipNotFound`) are written under `OrganizationLiveGate.child`; organization deletion runs its team deletes under `forest(organizationId)`; erasure removes organization memberships before team memberships; `removeTeam` deletes memberships, closure, team row, then sweeps memberships once more (the user's option-a at the 14.1-06 checkpoint); roster apply, rename and `addMember` converge or answer `TeamNotFound` | Each finding had been recorded as reasoned, not reproduced; go/no-go rules R1-R20 were committed before any race, every case was red on Postgres before its fix commit and green after (mutation-rechecked at verification); the literal D-14 order reopened P9 (`memberRows: 1`), so the sweep was measured in | ✓ Phase 14.1 (CEN-01..09; census `sites=35 gated=16 missing=0`; ADR-EA-041 1.11, BEH 35-organization 1.14, Phase 8 draft superseded; three full-parallel Postgres runs 7140 passed; residuals: `SamlAdmin.rotateSigningKey` ungated, option-a sweep deadlock window, invitation accept vs team removal; RSA keygen held under the gate unmeasured (review WR-02); review WR-01 `waitForRowLockWaiter` precision open; CI confirmation open) |

## Current State

v1.1 Architecture Deepening, batch 4 shipped 2026-12-03 (Phases 8-14.1, 61 plans). Each of the six review candidates now lives in one module behind a small interface, and the live-gate census is closed in code. Audit: `tech_debt`, with no blockers (`.planning/milestones/v1.1-MILESTONE-AUDIT.md`).

## Next Milestone Goals

To be defined with `/gsd-new-milestone`. Candidates carried from the v1.1 audit's tech debt:
- The live-gate residuals: `SamlAdmin.rotateSigningKey` writes an ungated key, the option-a sweep window, and invitation accept racing team removal. Also RSA keygen held under the gate (review WR-02: move it to `prepare`, or amend the "no IO under the gate" wording).
- `Rendezvous.waitForRowLockWaiter` precision (review WR-01).
- Deferred review items from Phases 10-14 (`SamlRecords.refresh` duplicate, batched `domainsOf`, the unused `Credentials.collecting` rotations, and the tenancy Derived-parent unification).
- CI confirmation of the Postgres legs, once v1.1 is pushed to `origin`.

<details>
<summary>v1.1 milestone goal (archived)</summary>

**Goal:** Resolve the six deepening candidates from the 2026-12-01 architecture review, so each piece of knowledge (listing order, domain routing, the live-organization guarantee, event capture, tenancy resolution, request credential resolution) lives in one module behind a small interface.

**Target features:**
- One declared order per Records listing: `Keyset` declaration drives the memory comparator and the SQL `ORDER BY`/seek, unpaged lists included; an undeclared order fails the records contract
- `DomainClaims` as the only email-domain index (drop the OIDC and SAML domain tables; `Sso` routes through it)
- A live-organization write gate shared by the connection lifecycle, SCIM and every organization child write (red Postgres race test first)
- An event recorder in `@awthaq/test` beside `TestMailbox`, adopted by the 42 "adopt" sites of the 59 hand-written capture sites (BASE-05)
- A tenancy catalogue in `@awthaq/sql` that validates declarations and derives coverage; `Auth.make` only calls it
- Credentials resolves a whole request in one call (principal, session, optional user facts, rotation to deliver); `@awthaq/web` stops decorating `PrincipalResolver`

</details>

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-03 after v1.1 milestone*
