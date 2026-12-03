# Phase 8: Baseline and go/no-go measurements - Research

**Researched:** 2026-12-01
**Domain:** measurement-only phase on a TypeScript/Effect v4 monorepo: gate baselines, deterministic Postgres race tests, repo censuses, a collation probe and an ADR draft. No production `src` change.
**Confidence:** HIGH for in-repo facts and for the two race/outage outcomes (both reproduced by throwaway spikes this session); MEDIUM for Postgres lock-queue behaviour under a waiting exclusive request (documented rule, not measured here).

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Go/no-go rule for the organization-delete race (BASE-02)**
- Red means an orphan exists after both fibers settle (a member or team row whose organization row is gone, or a create that reported success for a deleted organization), or the race ends in a deadlock or `StoreUnavailable` (LIVE-03 requires zero of either); either kind red starts LIVE-01/03 for every child kind LIVE-01 lists, both green shrinks Phase 11 to LIVE-02 and LIVE-05 records the finding. **Reversibility:** one-way. The rule is fixed before the test runs and decides whether Phase 11's main scope proceeds; changing it after the measurement would fit the rule to the result.

**Lock order for the live-organization gate (BASE-07)**
- The gate is taken first (shared advisory lock for child writes, exclusive for organization delete), then the domain-claim lock (`organization_domain_claim:org:<id>`), then the per-store locks (`organization_team:org:<id>`, `organization_membership:org:<id>` and the rest), all inside one transaction, with no IO or veto hook under any of them; deletion and every writer meet at the gate before any finer lock, so deletion never needs a child store's key. **Reversibility:** costly. Phase 11 builds the gate and its Postgres race proofs on this order and ADR-EA-041 records it; changing it later means re-proving every race and another ADR revision.

**Decided autonomously**
- [Red tests] "How is a red measurement test held until its fix lands?" -> As an expected failure (`it.effect.fails`) in its Postgres-only or unit file, with a comment naming the requirement that turns it green (LIVE-03 or RES-01), following `packages/test/test/PluginMigrations.test.ts`; a green outcome keeps the test as a plain passing regression pin. One test modifier, flipped in its own commit by the fixing phase.
- [Red tests] "When are the go/no-go rules written?" -> In their own commit before the measurement tests run; outcomes are appended in a later commit.
- [Red tests] "Which child kinds does BASE-02 race?" -> Member-create and team-create against organization-delete, as BASE-02 states; Phase 11 extends the race to every gated kind under LIVE-03.
- [Red tests] "What does the BASE-03 test model?" -> A whole-store `Users` outage (every `Users` read fails with `StoreUnavailable`, sessions still resolve) and the caller-visible answer: a rejection is green, `undefined` is red; a companion case pins that a missing user still answers `undefined`. Test-only.
- [Baseline] "Should `scripts/test-pg.sh` default to the Debian `postgres:16` image CI uses?" -> Yes, switched in its own commit after the baseline is captured on the untouched tree (CI parity; `en_US.utf8` collation becomes visible locally). One word in one script.
- [Baseline] "What does the baseline record?" -> The v1.0 `06-BASELINE.md` table (every gate with command, exit code, summary line, wall time; knip raw output), plus test file and test counts and coverage floors, plus `pnpm test:pg` on Debian `postgres:16`.
- [Censuses] "Where do the BASE-04 census and BASE-05 site table live?" -> Markdown tables in the phase directory, one row per site with a stable id and `file:line`, so Phases 9 and 13 can turn them into exempt lists in code.
- [Censuses] "What counts as one event-capture site?" -> One subscription to `AuthEvents` in test code that collects events for a later assertion; each of the 47/58/59 counting methods is rerun and reconciled against this definition, and non-event `startImmediately` uses (for example `ports/test/PasswordHasherConcurrency.test.ts`) are excluded with a note.
- [Censuses] "May `core/test` use the recorder from `@awthaq/test`?" -> Yes through the existing relative-path precedent (`../../test/src/TestEncryption.ts`, `TestSql.ts`) if a probe keeps `tsc -b`, `pnpm circular`, `pnpm knip` and `pnpm workspace:check` at baseline and one core test passes through it; otherwise the core/test sites are exempt with the probe failure as the reason. `core/test/AuthEvents.test.ts` stays exempt either way (it is the recorder's oracle).
- [Collation] "What form does the BASE-06 measurement take?" -> A one-off SQL file in the phase directory run against the Debian container, its output recorded verbatim beside the JS `Order.String` (code-unit) order of the same strings; no permanent vitest pin (Phase 13 adds self-consistency assertions).
- [Lock order] "Where does the ADR-EA-041 draft live?" -> In the phase directory; Phase 11 applies it to `spec/decisions/041-domain-store-ports.md` once, with one Revision and Change History bump.
- [Lock order] "What is the gate's lock key?" -> A per-organization key in the existing `<scope>:org:<id>` convention that differs from every existing key; the exact string is chosen in the draft.

### Claude's Discretion
All other choices are at Claude's discretion under the standing rule: the cleanest end state, complexity accepted. Constraints already fixed:
- No production `src` change (success criterion 5). The diff is tests, measurement scripts, `scripts/test-pg.sh`, planning documents and spec drafts.
- The baseline is captured first, on a tree where `packages`, `spec`, `features`, `examples`, `docs`, `.changeset`, `knip.json` and `scripts` are untouched since the phase base; the go/no-go rules commit before any measurement test runs.
- Race tests are driven by `Rendezvous` and `waitForAdvisoryWaiter` from `@awthaq/test` and assert outcome classes and final row counts, never timing or which fiber finished first.
- Postgres runs locally on the CI image: Debian `postgres:16` (reuse the v1.0 container `awthaq-p3-pg` on port 55433 if it still exists, otherwise create one with `--shm-size=1g`), with `AWTHAQ_POSTGRES_URL` passed explicitly. The Docker daemon was not running at discuss time and must be started before execution.
- No git remote: Postgres results are recorded as "run locally on the CI image (Debian postgres:16), CI confirmation open", as in v1.0.
- The knip baseline is already dirty (untracked `.claude/` files and three unlisted deps in `packages/sql/test/fixtures/readme-quickstart.ts`): record it, do not fix it by adding `@awthaq/core` to sql (cycle).
- Never stage `.reports/`, `.claude/` or `.scratch/`.

### Deferred Ideas (OUT OF SCOPE)
- The C5 tenancy pin matrix (research suggested it could be authored in the baseline phase) stays in Phase 12 as TEN-01 maps it.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| BASE-01 | Recorded gate baseline on an untouched tree + `test-pg.sh` default decision | "BASE-01" section: gate list, current knip shape, container/shm facts, precondition check, comparison rule |
| BASE-02 | Deterministic Postgres race test (member-create, team-create vs org-delete) with go/no-go fixed first | "BASE-02" section: traced code paths, hook-gap interleaving, spike result (red on memory, SQLite, Postgres 16.16), test skeleton, red-hold mechanics |
| BASE-03 | Test recording whether web `getSession` turns a `Users` `StoreUnavailable` into signed-out | "BASE-03" section: runtime composition, spike result (red under default resolver), companion cases |
| BASE-04 | `ORDER BY` / memory-sort census | "BASE-04" section: search commands, sizing, columns, exempt criteria |
| BASE-05 | Event-capture site table, 47/58/59 settled, `core/test` decision | "BASE-05" section: counting commands with today's numbers, probe result (passes all four gates) |
| BASE-06 | One-off Debian `postgres:16` collation measurement | "BASE-06" section: SQL shape, indicative result already seen, pitfalls |
| BASE-07 | Draft ADR-EA-041 revision fixing the lock order | "BASE-07" section: every lock site, how delete runs, shared-lock function verified, order violations found in current code |
</phase_requirements>

## Project Constraints (from AGENTS.md)

No `CLAUDE.md` exists in the repo root or `.claude/`. `AGENTS.md` (checked in) says: issues/specs are local markdown under `.scratch/` (no git remote); triage labels unchanged; plugin conventions in `docs/plugin-authoring.md` and `examples/plugin-template/`; domain docs are `spec/` (ADR-EA-NNN under `spec/decisions/`, BEH-EA under `spec/behaviors/`), not a new `CONTEXT.md` or `docs/adr/`. Project skills dir `.agents/skills/` exists (untracked); none changes the approach of a measurement phase. Standing rules from CONTEXT/REQUIREMENTS apply as locked: pins and red tests commit before any `src` change, a spec Revision and its Change History bump together, never stage `.reports/`, `.claude/`, `.scratch/`.

## Summary

This phase writes no production code, so "implementation" means five kinds of artifact: a baseline document, two tests (one Postgres-only race test in `packages/organization/test`, one web test in `packages/web/test`), three census/measurement documents with one SQL file, and an ADR draft. The highest-risk question, BASE-02, is answered: **a deterministic red is achievable without any `src` change, and it needs no Postgres-specific machinery.** The liveness check (`requireActive`) runs at the top of `OrganizationMembers.add` and `OrganizationTeams.create`; the veto hooks `BeforeAddMember` and `BeforeCreateTeam` run after it and before the insert; the stores' inserts never look at the organization row; and organization delete takes no advisory lock at all. A hook that waits on two `Rendezvous` meetings holds the create between its check and its insert while the delete commits. A throwaway spike (file deleted afterwards) showed `ok` plus an orphan row on memory, SQLite and Postgres 16.16 for both member-create and team-create. The go/no-go outcome is therefore expected to be **red** (so Phase 11's main scope proceeds); the phase must still commit the rule first and run the committed test, but the maintainer should know the outcome is no surprise. [VERIFIED: spike run this session, details below]

BASE-03 is also answered by a spike: with the default `PrincipalResolverLive` (the default of `AuthHost`, `AuthHttp`, `TestAuth`), `getSession` resolves `undefined` when every `Users.findById` fails with `StoreUnavailable`: **red**, RES-01 goes. Under the opt-in `PrincipalResolverWithUserFactsLive` the base resolver itself reads `Users`, so the same outage already rejects: the test must pin which resolver it composes. BASE-05's `core/test` probe passed all four gates (`tsc -b`, `tsc -p tsconfig.test.json`, `pnpm circular`, `pnpm knip`, `pnpm workspace:check`) and one core test passed through a probe module; service identity is a string key, so `lib/` vs `src/` copies of `AuthEvents` do not split. BASE-06 already shows real drift on Debian `postgres:16` (`en_US.utf8`): domain-shaped and `kid`-shaped strings order differently from JS code-unit order (equal to `COLLATE "C"` order); the phase records it properly.

Three facts in CONTEXT/the brief are stale or wrong and the plans must not repeat them: (1) `waitForAdvisoryWaiter` is **not** exported from `@awthaq/test`; it is a file-local helper in two `.sql.test.ts` files, and BASE-02's hook-gap design does not need it; (2) the knip baseline no longer has the three `readme-quickstart.ts` unlisted-dependency rows (`knip.json` already carries `ignoreIssues` for that file, committed in `2f16075c`); today knip prints only `Unused files (165)` under untracked `.reports/` (101), `.claude/` (39) and `.codex/` (25), exit 1; (3) `examples/prototype-devtools/` is an untracked directory under `examples/`, invisible to the `git diff --quiet` precondition, so the precondition needs a `git status --short` companion.

**Primary recommendation:** Wave order is (1) preflight and baseline capture on the untouched tree, (2) the go/no-go rules commit, (3) the two tests (run unwrapped once, recorded verbatim, then held with `.fails`), (4) the four document tasks in parallel (censuses, collation, ADR draft), (5) the `scripts/test-pg.sh` switch in its own commit, (6) the closing comparison against the baseline plus the exact additions. Use plain `Deferred`/`Rendezvous` sequencing for BASE-02; do not build a pg_locks/trigger harness for the go/no-go test.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Organization liveness check before a child write | API / Backend (`OrganizationDirectory.requireActive`, called by `OrganizationMembers`/`OrganizationTeams`) | Database / Storage (stores do not re-check) | The check is a module-level read; the stores' inserts are unconditional, which is the C3 gap |
| Atomic child insert and per-scope invariants | Database / Storage (`SqlStore.atomically` advisory locks in `*Records`) | API / Backend (early check orders errors) | ADR-EA-041 decision 9: the primitive decides |
| Organization delete cascade | API / Backend (`OrganizationDirectory.delete`, one `SqlTransaction`) | Database / Storage | Takes no gate or per-store advisory lock today |
| `getSession` outage semantics | API / Backend (`@awthaq/web` `resolveCookies`) | Database / Storage (`Users` port) | Swallow happens in module code, not in the store |
| Collation order of non-id text keys | Database / Storage (database default collation) | API / Backend (memory twins sort by code unit) | Drift lives between the two tiers; BASE-06 measures it |
| Event capture in tests | Test harness (`@awthaq/test`, `features/`) | API / Backend (`AuthEvents` service) | Phase 9 recorder owner; Phase 8 only classifies sites |
| Baseline and censuses | Planning documents | Test harness | Documents consumed by Phases 9, 10, 11, 13, 14 |

## Standard Stack

No package is added, removed or upgraded in this phase (a global v1.1 rule: no new dependency, no `effect` bump). Everything below already exists in the repo.

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| vitest | 5.0.2 | test runner for both new tests | `RUN v5.0.2` printed by every run this session [VERIFIED: vitest output] |
| @effect/vitest | 4.0.0-rc.116 (`it.effect`, `it.effect.fails`, `it.live`) | Effect-aware tests, expected-fail modifier | resolved path `node_modules/.pnpm/@effect+vitest@4.0.0-rc.116_…`; its `Tester` type has `fails: Vitest.Test<R>` [VERIFIED: node_modules/.pnpm/@effect+vitest@…/dist/index.d.ts:51] |
| effect | 4.1.2 (also a 4.0.0-rc.116 copy in the pnpm store) | `Deferred`, `Fiber`, `Layer`, `ManagedRuntime` | repo-wide |
| `@awthaq/test` | workspace | `TestAuth.layer`, `Rendezvous`, `TestSql` | existing harness, exports listed at `packages/test/src/index.ts` |
| PostgreSQL | Debian `postgres:16`, 16.16 (`16.16-1.pgdg13+1`, aarch64), `datcollate = en_US.utf8` | race test and collation probe target | the CI service image (`.github/workflows/check.yml:37` `image: postgres:16`) [VERIFIED: container started this session] |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `psql` inside the container | 16.16 | run the BASE-06 `.sql` file verbatim | `docker exec -i <container> psql -U postgres -d awthaq -v ON_ERROR_STOP=1 -f - < file.sql` |
| node | v26.13.0 locally (CI pins 22.22.0) | measurement script for JS code-unit order | `node -e` or a `.mjs` in the phase dir |
| pnpm | 11.20.0 | gates | `package.json` `packageManager` |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Hook-gap interleaving with `Rendezvous` | A `BEFORE INSERT` latch trigger on `organization_membership` (precedent: `OrganizationConnectionLifecycle.sql.test.ts` `withLatchTrigger` + `holdLatch`) | Hook-free (proves the window exists even with no veto hook composed) but Postgres-only, creates DDL in the suite schema and needs the pg_locks waiter. Keep it as an optional second case, not the go/no-go test |
| `it.effect.fails` wrapper | A "characterization" test that asserts today's wrong answer | The locked decision is `.fails`; a characterization would need to be deleted by Phase 11 and does not name the fix |

**Installation:** none.

**Version verification:** the container was pulled and started this session: `PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on aarch64-unknown-linux-gnu`, `datcollate en_US.utf8` for `postgres`, `awthaq`, `template1`. The CI tag `postgres:16` floats, so record the minor version in the baseline. [VERIFIED: `docker exec … psql` this session]

## Package Legitimacy Audit

No external package is installed by this phase. Nothing to audit. `gsd-tools query package-legitimacy check` was not run because there is no package name to check.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| (none) | - | - | - | - | - | - |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### System Architecture Diagram (BASE-02 interleaving)

```
 test fiber (main)                     fiber A: members.add / teams.create        Postgres (or SQLite/memory)
 -----------------                     ----------------------------------        ---------------------------
 create org (Directory.create) -------------------------------------------------> org row + owner membership
 fork A ----------------------------->  requireActive(org)  ---- SELECT org ----> live (passes)
                                        limits / count / statementsByRole reads
                                        BeforeAddMember | BeforeCreateTeam tap
 first.arrive  <==== meeting 1 =======>   first.arrive   (A is now past its check, before its insert)
 Directory.delete(org) ------------------------------------------------------>   BEGIN
                                          (A waits on meeting 2)                  DELETE members, invitations, teams,
                                                                                  roles, active contexts, claims, org row
                                                                                COMMIT   (no advisory lock taken by delete)
 second.arrive <==== meeting 2 ======>    second.arrive  (A resumes)
 join A                                   MembershipRecords.create / TeamRecords.createTeam
                                            pg_advisory_xact_lock(own key) ----> granted (delete never held it)
                                            INSERT ... ------------------------> row for a deleted organization (ORPHAN)
 assert: A outcome, COUNT(child rows WHERE organizationId = org), org row gone
```

Decision points: whether `A` fails with `OrganizationNotFound` (green) or returns `ok` with a child row (red); a deadlock or `StoreUnavailable` also counts red under the locked rule.

### Recommended Project Structure (phase diff only)

```
.planning/phases/08-baseline-and-go-no-go-measurements/
├── 08-BASELINE.md              # BASE-01 (gate table, knip raw, pg run, decision on test-pg.sh)
├── 08-GO-NO-GO.md              # rules first (own commit), outcomes appended later (BASE-02, BASE-03)
├── 08-ORDER-CENSUS.md          # BASE-04
├── 08-CAPTURE-SITES.md         # BASE-05 (+ core/test probe record, 47/58/59 reconciliation)
├── 08-collation-probe.sql      # BASE-06 input
├── 08-COLLATION.md             # BASE-06 verbatim output + JS code-unit order + differences
└── 08-ADR-EA-041-DRAFT.md      # BASE-07
packages/organization/test/OrganizationLiveGate.sql.test.ts   # BASE-02 (new, Postgres-only)
packages/web/test/SessionOutage.test.ts                        # BASE-03 (new; or appended to Session.test.ts)
scripts/test-pg.sh                                             # BASE-01 one-token switch, own commit, last
```

### Pattern 1: Hook-gap race gated by two Rendezvous meetings (BASE-02)

**What:** Install a tap on the veto point that sits between the module's liveness check and the store's insert. The tap arrives at meeting 1 (tells the test fiber "I am past my check") and then at meeting 2 (waits until the test says "the delete has committed"). The test fiber arrives at meeting 1, runs the delete to completion, then arrives at meeting 2.
**When to use:** any phase that needs a check-then-act interleaving at a place the module exposes a hook. No timing, no `pg_sleep`, no `pg_locks` polling.
**Example (verified shape; spike file deleted, copy kept outside the repo):**

```typescript
// Source: throwaway spike run this session on memory, SQLite and Postgres 16.16
// (Rendezvous.make: packages/test/src/Rendezvous.ts:14-24; taps: OrganizationMembers.test.ts:193)
const first = Effect.runSync(Rendezvous.make(2));   // "A is past its check"
const second = Effect.runSync(Rendezvous.make(2));  // "the delete has committed"
const hold = <A>(input: A) => first.arrive.pipe(Effect.andThen(second.arrive), Effect.as(input));
const taps = OrganizationHooks.BeforeAddMember.tap(hold);   // team case: BeforeCreateTeam.tap(hold)
const layer = TestAuth.layer(built, {
  records: "sql",                         // SQLite locally, a per-suite Postgres schema under AWTHAQ_POSTGRES_URL
  suite: "organization_LiveGateRace",     // pick a unique suite name
  services: Organization.config({}),      // team case: config with teams: { enabled: true, ... } (see OrganizationTeams.test.ts:23)
  taps,
});
// body
const org = yield* directory.create(actor, { owner: Users.UserId("o1"), name: "A", slug: "a" });
const adding = yield* Effect.forkChild(Effect.exit(members.add(actor, { organizationId: org.id, userId: Users.UserId("u1"), role: ["member"], bound: unbounded })));
yield* first.arrive;                                           // A is parked in the hook
yield* directory.delete(actor, { organizationId: org.id });    // commits
yield* second.arrive;                                          // release A
const exit = yield* Fiber.join(adding);
// assert on: outcome(exit), COUNT(*) FROM organization_membership WHERE "organizationId" = org.id, COUNT(*) FROM organization_org WHERE id = org.id
```

Measured by the spike on all three backends: member `ok`, org row gone, member row present; team `ok`, 1 team row for the deleted organization. The orphan needs no Postgres feature: the gap is in module code, so the same test also runs red on SQLite and memory. The locked decision keeps it in a Postgres-only file (BASE-02 says "Postgres race test"); a SQLite twin is a free extra if the plan wants it, and Phase 11 needs one anyway because LIVE-01 says SQLite keeps the re-check.

### Pattern 2: Expected-failure hold (`it.effect.fails`)

**What:** write the test with the assertions of the **fixed** behaviour (`create` -> `OrganizationNotFound`, zero child rows, `storeUnavailable` 0), wrap with `it.effect.fails` and a comment `// LIVE-03 turns this green; flip to it.effect in the same commit as the gate`. The Postgres-only file uses `describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)` exactly like `OrganizationConnectionLifecycle.sql.test.ts:177`, so `pnpm test` is unaffected and `pnpm test:pg` and CI run it. `@effect/vitest` `Tester.fails` exists and `JwsDifferential.test.ts:70` already uses `it.effect.fails`. [VERIFIED: grep and d.ts]
**Masking risk (important):** `.fails` also passes when the test dies for an unrelated reason (a typo, a timeout, a missing table). Mitigation the plan must include: run the test **unwrapped once** against Debian `postgres:16`, save the verbatim failure (it should be a `deepStrictEqual` diff showing `create: "ok"` and `memberRows: 1` against the expected `OrganizationNotFound` and `0`), record it in `08-GO-NO-GO.md`, then wrap. Assert one composite `assert.deepStrictEqual({ create, memberRows, orgRows, storeUnavailable }, {...})` so a wrong-reason failure shows a different diff.

### Pattern 3: Web runtime with a failing `Users`, healthy `Sessions` (BASE-03)

**What:** reuse `packages/web/test/Session.test.ts`'s shape (a `ManagedRuntime` over memory `Sessions`, real `PrincipalResolverLive`, `NodeCrypto`, `AuthEvents`, `AuditLog`, `Hooks`, `TestClock.layer()`), but replace `Users.layer` with `Layer.mock(Users.Users, { findById: () => Effect.fail(new Errors.StoreUnavailable({ operation: "Users.findById" })) })`. `getSession` only calls `users.findById`. Issue the session with `sessions.issue({ userId: Users.UserId("ghost") }).pipe(TestAuth.withoutRequest)`: `Sessions` does not read `Users` (`packages/core/src/Sessions.ts` imports only the `UserId` type), so no user row is needed. [VERIFIED: spike]

Measured outcomes (spike, `getSession(headers, runtime)` with a valid cookie for the issued session):

| Composition | Result |
|-------------|--------|
| `PrincipalResolverLive` + `Users.findById` fails `StoreUnavailable` | `undefined` (**red**, silent signed-out) |
| `PrincipalResolverLive` + real memory `Users`, user never created | `undefined` (the companion pin: a missing user stays signed out) |
| `PrincipalResolverWithUserFactsLive` + failing `Users` | rejected with `StoreUnavailable` (green by accident: the **base** resolver reads `Users`, not the decorated read) |

`base.resolve` (`PrincipalResolverLive`) is `Effect.succeed(userPrincipalOf(session))` and reads nothing (`packages/server/src/internal/PrincipalResolver.ts:50-52`); only `PrincipalResolverWithUserFactsLive` reads `Users` (`:62-80`). Defaults: `AuthHost.ts:273` and `AuthHttp.ts:163` fall back to `PrincipalResolverLive`. So the production default is the red case. The red test goes in `packages/web/test`, runs in the default `pnpm test` (no Postgres) and is held with plain Vitest `it.fails` (this test is a Promise-style runtime test, not `it.effect`), comment naming RES-01.

### Anti-Patterns to Avoid
- **Timing-based gates** (`Effect.sleep`, `pg_sleep`) for the go/no-go test: the milestone rule is "assert counts, never timing".
- **Using `it.effect` with `Effect.timeout` to bound a hang:** `it.effect` runs under `TestClock`, so a timeout never fires. Rely on the Vitest per-test timeout (it interrupts the fiber) via the `{ timeout }` option, or use `it.live`.
- **Counting `pg_locks` waiters across the shared database** (the F-06-01 intermittent: a helper counted other tests' advisory waiters). The hook-gap design does not touch `pg_locks`. If a second, hook-free case is added, filter by the exact key hash as the current helper does.
- **Editing `src` to make a probe convenient.** The BASE-05 probe adds two throwaway files and removes them; `git status --short packages` must be empty afterwards.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Forcing an interleaving | New latch/semaphore helpers | `Rendezvous.make(n)` / `Rendezvous.held(n)` (`packages/test/src/Rendezvous.ts`) | Already exists, in use in five organization test files |
| A per-suite Postgres schema and migrated plugin tables | Manual `CREATE SCHEMA` / migrations | `TestAuth.layer(built, { records: "sql", suite, services, taps })` | Selects SQLite by default, a schema per suite under `AWTHAQ_POSTGRES_URL` (`packages/test/src/internal/composition.ts:212`) |
| Counting rows | ORM calls that hide dialect | `sql.unsafe("SELECT COUNT(*) AS n …")` as in `OrganizationConnectionLifecycle.sql.test.ts:76-85` | Exact table, no decoding side effects |
| Expected failure | A try/catch that inverts the result | `it.effect.fails` / `it.fails` | Same pattern as `JwsDifferential.test.ts`, `PluginMigrations.test.ts` |
| Ordering strings "like Postgres" in JS | `localeCompare` or `Intl.Collator` | Measure Postgres itself; compare with `a < b ? -1 : a > b ? 1 : 0` (what `Order.String` does) | `localeCompare` is not glibc `en_US.utf8` and is exactly the `WebhookRecords` bug ORD-02 removes |
| Gate baseline format | A new template | `.planning/milestones/v1.0-phases/06-record-store-scaffolding/06-BASELINE.md` | Locked by CONTEXT |

**Key insight:** the phase is deliberately cheap because every harness it needs exists. The risk is not tooling, it is recording discipline (rule before run, outcome after, verbatim output, untouched-tree preconditions).

## Runtime State Inventory

Not a rename/refactor/migration phase. Omitted per the template. (The Docker container and the pulled `postgres:16` image are environment state, listed under Environment Availability.)

## Findings by requirement

### BASE-01: gate baseline and the `test-pg.sh` decision

**Gate list** (`package.json` `check` script, verbatim): `pnpm workspace:check && pnpm typecheck && pnpm package:smoke && pnpm lint && pnpm knip && pnpm format:check && pnpm circular && pnpm check:readmes && pnpm check:error-tags && pnpm check:contract-tests && pnpm check:transactions && pnpm coverage && pnpm test:bdd && pnpm spec:verify:strict`. The v1.0 table also recorded `pnpm test` (unit, separate from coverage) and ran `tsc -b tsconfig.json` first and `tsc -p tsconfig.test.json`. Reuse that exact row set and add: test file count, test count (passed / expected fail / skipped), coverage numbers against floors 89 / 83 / 84 / 90 (`vitest.config.ts` thresholds), and `pnpm test:pg` run on Debian `postgres:16` with the failing list. [VERIFIED: package.json, vitest.config.ts, 06-BASELINE.md]

**Precondition check** (v1.0 form): `git diff --quiet <phase-base> -- packages spec features examples docs .changeset knip.json scripts` must exit 0 before the first gate and after the last. The phase base is the current HEAD `28324954` (only `.planning/` changed in the recent commits). **Add** `git status --short -- packages spec features examples docs .changeset knip.json scripts` and record its output: today it prints exactly `?? examples/prototype-devtools/` (an untracked `index.html`, untracked before this phase). It is not a diff against the base, so it does not break the precondition, but it must be recorded as pre-existing and the plan must confirm it does not enter `lint`, `format:check`, `package:smoke` or `workspace:check` counts (`workspace:check` printed `29 packages and 3 examples match every roster` with it present). [VERIFIED: git status, workspace:check output this session]

**Current tree facts worth recording** (measured this session; the executor re-measures):
- `npx tsc -b tsconfig.json`: 0 `error TS`, one `warning TS377000` in `features/step-definitions/shared/EventCapture.types.ts(30,6)` ("@effect-diagnostics directive has no effect"). v1.0 had no such warning; record it.
- `npx tsc -p tsconfig.test.json`: 0 `error TS`, two `warning TS377149` in `features/step-definitions/TestingHarnessSteps.ts` (lines 851, 853), as in v1.0.
- `pnpm circular`: exit 0, no findings. `pnpm workspace:check`: `29 packages and 3 examples match every roster`.
- `pnpm knip`: **exit 1**, output `Unused files (165)`: 101 under `.reports/`, 39 under `.claude/`, 25 under `.codex/`, all untracked; **no** `Unlisted dependencies` section. `knip.json` already has `ignoreIssues` for `packages/sql/test/fixtures/readme-quickstart.ts` (`git log -1 knip.json` = `2f16075c`; `git diff --stat knip.json` empty). CONTEXT's "three unlisted deps" line is stale. Record the raw output; the filtered form is `pnpm knip 2>&1 | grep -v '^\.claude/' | grep -v '^\.reports/' | grep -v '^\.codex/'` and should print only the banner, the heading and the ELIFECYCLE line. The phase-close rule "knip gains nothing" then means: still 165 rows, all under `.reports/.claude/.codex`, no row under `packages/`. [VERIFIED: ran `pnpm knip` twice this session]
- Known intermittents from v1.0 (apply the "re-run at most twice and record every run" rule): `packages/passkey/test/Contract.test.ts` `consume [atomic]: false for any other value`, `packages/organization/test/TenantMiddleware.test.ts` suspended-organization case; F-06-01 (the `OrganizationConnectionLifecycle.sql.test.ts` waiter count) was fixed in v1.0 plan 06-04. [CITED: 06-BASELINE.md "Known intermittents"]

**`scripts/test-pg.sh` today** (read this session): starts `postgres:16-alpine` on `AWTHAQ_TEST_PG_PORT` default **55432**, password `pw`, db `awthaq`, `docker run -d --name awthaq-test-pg-$$ … -p "$port:5432" postgres:16-alpine`, waits with `pg_isready` up to 30 s, runs `pnpm exec vitest run --testTimeout=60000` then `pnpm test:bdd` (or only the given paths). The decided switch is the image token. **Also decide `--shm-size=1g`:** the v1.0 baseline recreated its Debian container with `--shm-size=1g` after a full-suite run on the default 64 MB `/dev/shm` produced timeouts (06-BASELINE.md "First attempt on the old container"); the script as written would not pass it. The decision doc should record "image to `postgres:16`; add `--shm-size=1g`" or an explicit reason not to. Keep it a separate commit after the baseline so the baseline `test:pg` is run with the container started by hand, as v1.0 did. `pnpm check:contract-tests` fails when the script names a test file; the change names none. `pg_isready` exists in the Debian image (used successfully this session). [VERIFIED: script read; ASSUMED: `--shm-size` need on this machine, see A6]

**Postgres container for the baseline:** `docker ps -a` now shows no `awthaq-p3-pg` (the v1.0 container is gone), so create one: `docker run -d --name awthaq-p8-pg --shm-size=1g -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=awthaq -p 55433:5432 postgres:16`, wait with `docker exec awthaq-p8-pg pg_isready -U postgres`, URL `postgres://postgres:pw@localhost:55433/awthaq` passed explicitly as `AWTHAQ_POSTGRES_URL`. The image `postgres:16` is already pulled locally (this session). Never run the Postgres suites against a database that matters: they `DROP SCHEMA`.

### BASE-02: the organization-delete race

**Traced code paths** [VERIFIED: files read this session, line numbers current at HEAD `28324954`]:

| Step | Member create | Team create |
|------|---------------|-------------|
| Entry | `OrganizationMembers.add` (`OrganizationMembers.ts:154`) | `OrganizationTeams.create` (`OrganizationTeams.ts:363`) |
| Liveness check | `requireActive(organizationId)` first statement, `:156` -> `directory.requireActive` (`OrganizationDirectory.ts:188`, a plain `orgs.findById` filtered on `suspendedAt`) | `gate(organizationId)` first statement, `:366` -> `requireActive` then `requireEnabled` (`:292-296`) |
| Reads between check and insert | `configNow`, `limitsOf`, `members.countByOrganization`, then the veto tap, `authority.statementsByRole`, `members.findByUserAndOrg` | `requireTeam`, `limits`, `countTeamsByOrganization`, `requireOrganizationMember` per initial member, then the veto tap |
| **Hook point between check and insert** | `OrganizationHooks.BeforeAddMember` (`:171`) | `OrganizationHooks.BeforeCreateTeam` (`:381`) |
| Insert | `members.create(..., { within: membershipLimit })` -> `MembershipRecords.create` (`MembershipRecords.ts:~560-640`): `SqlStore.atomically(sql, "organization_membership:org:<id>")` (count, then insert); **no** organization-row read | `teams.createTeam(..., { within })` inside `sqlTransaction.withTransaction` -> `TeamRecords.createTeam` (`TeamRecords.ts:1020-1058`): `forest(org)` = `SqlStore.atomically(sql, "organization_team:org:<id>")`, then count, optional parent read, `insertTeam` + closure rows; **no** organization-row read |

**Organization delete** (`OrganizationDirectory.ts:338-380`): `requireActive`, `disableOrganizationDeletion` check, the `BeforeDeleteOrganization` veto, `deletion.contributions`, then ONE `sqlTransaction.withTransaction` running, in this order: `members.removeAllForOrganization` (`MembershipRecords.ts:721`, a plain `DELETE`), `invitations.removeAllForOrganization`, `teams.removeAllTeamsForOrganization` (`TeamRecords.ts:1212`, plain deletes of memberships, closure rows, teams; its own `transactional`, no advisory lock), `orgRoles.removeAllForOrganization`, `activeContext.clearOrganization`, every registered contribution in `order` then id (the `organization.domainClaims` contribution has `order: -1` but it **still runs after the five table deletes**, because the loop is after them: `OrganizationConnectionLifecycle.ts:330-336`), then `orgs.delete`. Events and `afterDelete` run after commit. **Delete takes no gate lock and no per-store lock for members or teams.** It takes the domain-claim lock only inside `releaseAllForOrganization` (`DomainClaims.ts:208`).

**Consequence:** nothing makes the delete wait for a create that has passed its check, and nothing makes the create re-read the organization. A create parked at the veto hook while the delete commits will insert into a deleted organization. No foreign key exists to refuse it (ADR-EA-004/041 forbid FKs here). **Deterministic red is achievable with no `src` change.** [VERIFIED: spike this session]

**Spike result** (throwaway file `packages/organization/test/zzSpikeOrphan.test.ts`, deleted after use; a copy sits in the session scratchpad only): per backend, member case `ok` / organization row gone / member row present, team case `ok` / 1 team row. Memory: red. SQLite (`records: "sql"` with no URL): red. Postgres 16.16 under `AWTHAQ_POSTGRES_URL` (confirmed real: `pg_stat_database.xact_commit` rose 111 -> 163 during the run): red. `git status --short packages` was empty afterwards. **Research-integrity note:** the outcome is therefore already known to the researcher; the phase still commits the rule first and runs the committed test, but the plan should say plainly in `08-GO-NO-GO.md` that a pre-phase spike predicted red.

**What "red" assertions to write** (one composite object per case, as in the connection-lifecycle precedent):

```text
actual today:   { create: "ok",               childRows: 1, orgRows: 0, storeUnavailable: 0 }
expected fixed: { create: "OrganizationNotFound", childRows: 0, orgRows: 0, storeUnavailable: 0 }
```

The rule (locked) calls the case red if `create === "ok"` for the deleted organization, or `childRows > 0`, or any outcome is `StoreUnavailable`/deadlock. The delete must be `ok` in every case; assert it. Pre-register the rule text for both kinds (member, team) and what each outcome pair means: red on either starts LIVE-01/03 for every child kind LIVE-01 lists; green on both shrinks Phase 11 to LIVE-02 and LIVE-05 records it. The "organization delete takes no lock" and "create never re-reads the org" facts belong in the evidence section, not in the rule.

**Where the test lives and shape:** `packages/organization/test/OrganizationLiveGate.sql.test.ts`, `describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)`, two `it.effect.fails` cases (member, team), each building its own `TestAuth.layer(built, { records: "sql", suite: "organization_LiveGate_<case>", services, taps })`. Use a distinct `suite` per case so two cases never share a schema (v1.0 known open item: worker-keyed schema collisions when two vitest processes share a database). The org is made through `OrganizationDirectory.create(actor, { owner, name, slug })` like the precedent. Count rows with `SqlClient` `sql.unsafe` (`organization_membership`, `organization_team`, `organization_org` — table name of the organization row is `organization_org`, see `OrganizationConnectionLifecycle.sql.test.ts:301`).

Guard against a hang: if fiber A fails before reaching the hook (a typo, `OrganizationNotFound` at the first check), the test fiber waits forever on `first.arrive`. The Vitest `{ timeout: 30_000 }` interrupts it; the unwrapped run (above) is what distinguishes that from a real red.

**Optional hook-free case (A1, unverified):** a `BEFORE INSERT` latch trigger on `organization_membership` using the precedent's `holdLatch`/`withLatchTrigger` with the delete committing while the insert is blocked would show the window exists with no veto hook composed. A hook is a legitimate production surface (`BeforeAddMember` taps may call out), so the hook-gap test is a fair go/no-go; the hook-free case only silences "artifact of the hook". Not required.

**Phase 11 hand-off facts the plan should record in the outcome doc:**
- The same hook-gap test stays valid after the gate: A parks before taking the shared gate; delete commits; A then takes the gate, re-checks and answers `OrganizationNotFound`. LIVE-03 additionally needs the opposite interleaving (delete holding the gate exclusively while A waits on it), which is where a lock-waiter helper becomes necessary; `waitForAdvisoryWaiter` is file-local in `OrganizationConnectionLifecycle.sql.test.ts` and `ScimConnectionGate.sql.test.ts` and is **not** exported by `@awthaq/test` (CONTEXT says it is). Phase 11 should move it into `@awthaq/test` or copy it; Phase 8 does not need it.
- Other child kinds also race (reasoned, unmeasured, A4): team-member add vs delete (the add inserts a `organization_team_membership` row then `UPDATE organization_team … memberCount` (row lock on the team row, `TeamRecords.ts:1235-1258`) while delete removes memberships first, then teams: opposite lock order, a deadlock/`StoreUnavailable` candidate that LIVE-03's "zero StoreUnavailable" would catch).

### BASE-03: `getSession` outage

Code: `packages/web/src/Session.ts:101-125` (`resolveCookies`). `users.findById(session.userId).pipe(Effect.option)` converts **both** `UserNotFound` and `StoreUnavailable` to `None`; `if (Option.isNone(user)) return undefined` (`:127-129` region). The header comment (`:92-99`) and the `getSession` doc (`:~205`) say a store outage "propagates as a rejection", which is false for `Users`. `Users.findById` fails with `UserNotFound | StoreUnavailable` (`packages/core/src/Users.ts:242`). The rest of the chain does reject on outage (`Sessions` verify errors are not caught; `Effect.catchTag("Unauthenticated", …)` only).

Existing web tests (`packages/web/test/Session.test.ts`) build `ManagedRuntime.make(layer)` over `Users.layer` + `Sessions.layer` on `Persistence.memory`, `Credentials.PrincipalResolverLive`, `TestClock.layer()`, `NodeCrypto.layer`, `AuthEvents.layer`, `AuditLog.layer`, `Hooks.HooksLive`, call `getSession(headersWithCookie(...), runtime)` directly, and dispose per case (`withRuntime`, ETVS-006). Add the new cases to the same file or a sibling file reusing that scaffolding (the helpers are file-local, so a sibling file would copy them; appending avoids that).

Test cases (names are the planner's): (1) outage: failing `Users` via `Layer.mock`, valid cookie, assert **rejects** with a `StoreUnavailable` (`assert.isRejected`-style via try/catch of the Promise), held with `it.fails` naming RES-01; (2) companion: real memory `Users`, session for a never-created user, assert `undefined` (plain `it`, stays green after RES-01); (3) optional pin: `PrincipalResolverWithUserFactsLive` + failing `Users` rejects today (documents that the red depends on the composed resolver). The go/no-go rule text must say which resolver the rule is about: the default one. [VERIFIED: spike table above]

### BASE-04: `ORDER BY` and memory-sort census

**Scope:** the 16 `*Records.ts` modules (`ImpersonationRecords`, `ApiKeyClientRecords`, `ApiKeyRecords`, `DeviceClientRecords`, `DeviceGrantRecords`, `SigningKeyRecords`, `ActiveContextRecords`, `ConnectionRecords`, `InvitationRecords`, `MembershipRecords`, `OrganizationRecords`, `OrgRoleRecords`, `TeamRecords`, `SamlRecords`, `ScimRecords`, `WebhookRecords`), plus the stores that already take a declared order or an `ORDER BY` outside Records modules, listed so the census states in/out explicitly: core stores (`AccountStoreSql`, `AuditLogStoreSql`, `SessionStoreSql`, `UserStoreSql`, `KeysetSql`, `SealedColumn`, `TwoFactorStore`, `RevocationStore`, `ChallengeStore`, `CookieStore`).

**Commands and today's sizing** (run from repo root; counts measured this session):
- SQL: `grep -rn "ORDER BY" packages/*/src --include='*.ts'`: 52 raw lines in 25 files; excluding `packages/test`, `core/src/Migrations.ts` and `migrate-better-auth`: about 44 statement lines in 17 files (comments mention `ORDER BY` in `KeysetSql.ts`, `Jwt.ts`, `ImpersonationRecords.ts`, `OrganizationRecords.ts`, `UserStoreSql.ts`). Classify each by reading, not by count.
- Memory twin sorts: `grep -rnE "chronological|\.sort\(|toSorted\(|localeCompare|Order\.(mapInput|combine|String|Number)" packages/*/src` restricted to `*Records.ts`, `*Store*.ts`, `Keyset.ts`. `Keyset.chronological` has **13 call sites in 11 Records modules** (ApiKeyClient 1, ApiKey 1, SigningKey 1, DeviceClient 1, DeviceGrant 1, Membership 1, Connection 1, Team 2, Saml 2, Scim 1, Webhook 1) [VERIFIED: grep counts], matching FEATURES' "13 in 11".
- The four unordered listings (no `ORDER BY` in SQL, no sort in memory, [VERIFIED: `InvitationRecords.ts:450-470,583-600`, `OrgRoleRecords.ts:286-290,369-372`]): `InvitationRecords.listByOrganization`, `listByEmail`, `listByInviter`; `OrgRoleRecords.listByOrganization`.
- Memory-only divergence to flag: `WebhookRecords.ts:560` (`millis(a.nextAttemptAt) - millis(b.nextAttemptAt) || a.id.localeCompare(b.id)`) and `:800` (`b.id.localeCompare(a.id)`); `SigningKeyRecords.ts:195` sorts entries by code unit; `ConnectionRecords.ts:186` and `SamlRecords.ts:263` `[...domains].sort()` (default JS sort = code-unit order) against SQL `ORDER BY domain` (`ConnectionRecords.ts:593`, `SamlRecords.ts:710`, database collation): the domain-order drift BASE-06 measures. Existing `COLLATE "C"` uses (so ORD-05's sentence reconciliation has facts): `AuditLogStoreSql.ts:132` (`id COLLATE "C"`), `RelayCursorStoreSql.ts:47` (`lastEventId COLLATE "C"`), documented at `AuditLogStore.ts:74`. They are event/relay ids compared as bytes by design; mark them "byte-defined, exempt".
- Declared-order pages already on `Keyset.Declaration`: `OrganizationRecords.pageOrder` (`:55-67`, `order: Order.String` on `id`), `UserStore.ts:197`, `ImpersonationRecords.ts:195`, with `seek.orderBy` in SQL (`OrganizationRecords.ts:440`, `UserStoreSql.ts:202`, `ImpersonationRecords.ts:683`).

**Columns** (CONTEXT fixed): listing, `file:line` (SQL and memory twin both), direction, tie-break, memory twin (function + comparator), paged or unpaged (`LIMIT/OFFSET`, keyset, none), proposed status (`adopt` with the declaration kind, or `exempt: <reason>`), plus (recommended) a key-type column (canonical id / timestamp / collation-defined text) because ORD-01 splits assertions by it, and a stable row id (`ORD-<module>-<n>`).

**Exempt criteria to write at the top of the table** (the plan states them; examples found): queue claims (`WebhookRecords.ts:1088` `ORDER BY d."nextAttemptAt", d.id`), "latest one" reads (`SigningKeyRecords.ts:470` `… ORDER BY "createdAt" DESC, kid DESC LIMIT 1`), hash-chain ledgers (`ImpersonationRecords.ts:548,569` `ORDER BY seq`), CTE/closure-depth reads (`TeamRecords.ts:845,851` `ORDER BY c.depth ASC …`), statement-internal ordering for `FOR UPDATE` (`AuditLogStoreSql.ts:156`), cursor-by-id replay (`AuditLogStoreSql.ts:137`, `COLLATE "C"`), and counts. Each exempt row carries its reason.

The listing count the census must settle: the milestone documents say ~20, ~28 and "about two dozen"; the plan counts one row per list operation (read or SQL statement that returns many rows), states the count, and says "every listing in the census" downstream.

### BASE-05: event-capture sites and the `core/test` decision

**Counting commands and today's numbers** (measured this session; the 47/58/59 figures were measured at an earlier commit and by other methods):
- M1, any receiver, raw: `grep -rnE "\.(stream|subscribe)\b|PubSub\.subscribe" packages/*/test features examples --include='*.ts'` minus comment lines: 64 lines in 27 files (includes non-site noise: `ReactSteps.ts:329` `registry.subscribe`, the guard test's regex literal, `EventsWorld.ts:157` a definition named `subscribe`).
- M2, `AuthEvents` receiver only: `grep -rnE "\b(events|authEvents)\.(stream|subscribe)\b" packages/*/test features examples --include='*.ts'` minus comments: **60 lines in 25 files**; `packages/core/test` alone 29 lines in 9 files (matches ARCHITECTURE's "about 29 in 10 core/test files"). Per-file today: core `AuthEvents.test.ts` 9, `Sessions.test.ts` 7, `Verification.test.ts` 4, `AuthEventsUnitOfWork.test.ts` 2, `AuthEvents.types.test.ts` 2, `RateLimitBudget.test.ts` 2, `MailDispatch.test.ts` 1, `AuditLog.test.ts` 1, `AccountErasure.test.ts` 1; `admin/Admin.test.ts` 3, `AdminGate.test.ts` 4, `AdminAccounts.test.ts` 1, `AdminUsers.test.ts` 1; `password/Password.test.ts` 6, `PasswordChangeEmail.test.ts` 2, `PasswordMail.test.ts` 1; `two-factor/TwoFactor.test.ts` 2; one each in `passkey/PasskeyCeremony`, `saml/Saml`, `webhooks/WebhooksAdmin`, `examples/plugin-template/test/Template.test.ts`; `features/step-definitions`: `EventsSteps.ts` 5, `EventsWorld.ts` 2, `WebhooksSteps.ts` 1, `shared/EventCapture.ts` 1.
- M3, `startImmediately`: `grep -rn "startImmediately" packages/*/test features examples --include='*.ts'`: **64 lines in 23 files** today (the brief says 59 in 22; the tree grew or the scope differed). 10+ of the 64 are comment lines. Non-event uses to exclude with a note: `ports/test/PasswordHasherConcurrency.test.ts:50`, `password/test/PasswordCredential.test.ts:258,323,531,547` (forks `Effect.exit(effect)`, to verify), `webhooks/test/WebhookDelivery.test.ts:331` (`WebhookDelivery.drainDue`), and likely `core/test/MailDispatch.test.ts:185`, `RateLimitBudget.test.ts` — classify by reading.
- Hypothesis for the 47 (A3, an arithmetic coincidence until the table settles it): M2 (60) minus `AuthEvents.test.ts` (9), `AuthEventsUnitOfWork.test.ts` (2) and `AuthEvents.types.test.ts` (2) = 47. The earlier hypothesis in SUMMARY.md ("59 minus 11 minus 1 = 47") does not match today's counts. The plan must reconcile by the rule of CONTEXT: define a site, classify every M1/M2/M3 line against it, and print the three reconciliations. 
- Already-adopted Worlds: four Worlds (`AdminWorld`, `PasswordWorld`, `DomainWorld`, `OrganizationWorld`) capture through the `captureEvents` scaffold in `features/step-definitions/shared/EventCapture.ts` (47 lines, `stream` + `Stream.filter` + `forkScoped({ startImmediately: true })`); the guard `features/features/_guard/world-table.steps.test.ts` already fails a "scaffolded" World that subscribes inline. This is the precedent for EVT-03's guard and means those Worlds are `adopt` by re-export, not rewrites. Record the mechanism column as `subscribe`, `stream`, `scaffold:captureEvents`, or `PubSub` (the only `PubSub` hits in tests are comments and `EventsSteps.ts` bounded-bus assertions about the bus itself, not capture sites).

**Columns** (CONTEXT fixed): site id (`EVT-<area>-<n>`), `file:line`, mechanism, adopt or exempt with a reason, plus recommended: what it asserts (collect-then-assert, refute, count, ordering) because EVT-01's `waitFor`/`refute` must cover the adopt rows.

**Exempt candidates to evaluate:** `core/test/AuthEvents.test.ts` (the recorder's oracle, locked exempt), `AuthEventsUnitOfWork.test.ts` and `AuthEvents.types.test.ts` (test the bus itself), `EventsSteps.ts`/`EventsWorld.ts` BEH-EA-097 scenarios that assert on `stream` vs `subscribe` semantics and drops (they are about the bus, per the file header), the guard test, and stall/overflow tests that must keep an un-drained subscription (`AuthEvents.test.ts:69`).

**`core/test` probe, result: it passes** (done this session with two throwaway files, both deleted; `git status --short packages` empty afterwards; stale `packages/test/lib/zzProbe.*` build output removed by hand because `lib/` is git-ignored):
- Probe module `packages/test/src/zzProbe.ts`: `import { AuthEvents } from "@awthaq/core"`, `yield* AuthEvents.AuthEvents`, `events.subscribe`. Probe test `packages/core/test/zzProbe.test.ts` imported it by `../../test/src/zzProbe.ts`, provided `AuthEvents.layer` from `../src/AuthEvents.ts` (the **source** copy) and read events through the probe (the **lib** copy). Result: the probe saw `auth.user.created` published through the source copy; the keys printed `awthaq/core/AuthEvents` for both. So a `Context.Service` keyed by the string `"awthaq/core/AuthEvents"` (`packages/core/src/AuthEvents.ts:112-113`) resolves across the two module copies. No dual-identity failure. [VERIFIED: vitest output this session]
- `npx tsc -b tsconfig.json`: 0 errors (after removing an unused import the probe itself had); `npx tsc -p tsconfig.test.json`: 0 errors; `pnpm circular`: exit 0; `pnpm workspace:check`: pass; `pnpm knip`: unchanged (165 unused files under `.reports/.claude/.codex`, nothing under `packages/`). `TestEncryption`/`TestSql`/`TestMailbox` import only `@awthaq/ports` and `@awthaq/sql`, never `@awthaq/core`, so the existing relative-path precedent did not already exercise this; `packages/test/src/Rendezvous.ts` does import `@awthaq/core`, and `@awthaq/test` already depends on it, so no `package.json` change is needed. [VERIFIED]
- Caveats for Phase 9, to record in the table: (a) at runtime the recorder reads `@awthaq/core` from built `lib/` (package `exports.import` = `./lib/index.js`; `bun` condition is the only `src` route), so `tsc -b` must run before any core test that uses it, and a recorder that needs an event definition not yet built into `lib/` fails; (b) anything keyed by class identity rather than a string (`instanceof` on a `Data.TaggedError` or Schema class, comparing an `EventDefinition` object by `===`) can differ between the `src` and `lib` copies, so the recorder's typed filter should compare `_tag`/definition name strings; (c) record that the probe used `subscribe`, not `stream`.
- Decision to record: **yes, `core/test` may use the recorder** (probe green on all four gates and one core test), except `AuthEvents.test.ts` (exempt, locked). The planner may re-run the identical probe if Phase 9's recorder shape differs; the recorded evidence is what Phase 9 consumes.

### BASE-06: collation measurement

**Form (locked):** one SQL file, output verbatim, beside JS code-unit order, no permanent vitest pin. Run: `docker exec -i <container> psql -U postgres -d awthaq -v ON_ERROR_STOP=1 -f - < 08-collation-probe.sql` on Debian `postgres:16`.

Method notes learned this session:
- `SHOW lc_collate` **errors on PostgreSQL 16** (`unrecognized configuration parameter "lc_collate"`); read the collation from `SELECT datname, datcollate FROM pg_database` (value `en_US.utf8` for `awthaq`). Also record `SELECT version()`.
- Use a temp table with `TEXT` columns: both target columns (`organization_domain_claim.domain`, `jwt_signing_key.kid`, created by plain `CREATE TABLE`, no `COLLATE` clause anywhere in `packages/*/src` migrations except the two byte-compare event/relay id uses above) take the database default collation, so a temp `text` column orders identically. For extra fidelity, add a second pass `ORDER BY s COLLATE "C"` and a third on the real migrated table after a `TestAuth`-free migration run is optional.
- Strings (CONTEXT `<specifics>`): domain-shaped (mixed case, hyphens, digits, dots, a punycode label) and non-canonical `kid` values (mixed case, `-` and `_`, digits). Also include the `(a, b) > (?, ?)` row-value seek over one tie, since `KeysetSql` pages with it (`packages/sql/src/KeysetSql.ts`), to show the page boundary stays self-consistent under the same collation.
- JS side: sort with `(a, b) => (a < b ? -1 : a > b ? 1 : 0)` (this is `Order.String`, UTF-16 code-unit order, per v1.0 03-RESEARCH.md "Collation") and diff against Postgres per string set.

**Indicative result already observed** (a sizing probe, 19 strings; the phase re-runs and records properly):

```text
datcollate=en_US.utf8
PG  domain  a-b.example | a.b.example | ab.example | acme2.example | acme-corp.example | acme.example | Acme.example | acme.example.com | xn--bcher-kva.example
PGC domain  Acme.example | a-b.example | a.b.example | ab.example | acme-corp.example | acme.example | acme.example.com | acme2.example | xn--bcher-kva.example
JS  domain  Acme.example | a-b.example | a.b.example | ab.example | acme-corp.example | acme.example | acme.example.com | acme2.example | xn--bcher-kva.example
PG  kid     2025-a | -k | _k | key-1 | key_1 | Key-1 | Key_1 | KEY1 | key10 | key2
PGC kid     -k | 2025-a | KEY1 | Key-1 | Key_1 | _k | key-1 | key10 | key2 | key_1
JS  kid     -k | 2025-a | KEY1 | Key-1 | Key_1 | _k | key-1 | key10 | key2 | key_1
```

The `COLLATE "C"` order equals the JS code-unit order in both sets; `en_US.utf8` differs (punctuation and case are secondary). So memory twins and SQL disagree on every non-canonical text key on CI's image, while SQLite BINARY agrees with JS. This is the evidence for ORD-01/05 (collation-defined keys assert self-consistency) and for DOM-04 (`emailDomains` read back ascending: the `.sort()` in `ConnectionRecords.ts:186`/`SamlRecords.ts:263` versus `ORDER BY domain`). [VERIFIED: ran this session on `postgres:16` 16.16]

### BASE-07: lock-order draft for ADR-EA-041

**Where it lands:** `spec/decisions/041-domain-store-ports.md` is at Revision 1.7 (80 lines; Document Control table with a long `Change History` row; Decision items 1-9 where **9** is "Plugin record stores follow decisions 2 and 6", with the `SqlStore.atomically` key convention `<table>:<scope>:<id>`). The draft file in the phase directory should be a ready-to-paste "Decision 10" (live-organization gate and lock order) plus the Revision 1.8 Change History line and a Consequences note; Phase 11 pastes it and bumps Revision and Change History together (LIVE-04 also adds the per-backend guarantee table). `spec/decisions/index.yaml:165` indexes ADR-EA-041.

**Every lock site in `packages/*/src`** [VERIFIED: grep and reads this session] (the draft's lock table; one row each):

| Key | Site | Taken by |
|-----|------|----------|
| `organization_membership:org:<id>` | `MembershipRecords.ts:575` (`create` with `within`), `:679` (`updateRole`, `remove`) | member add / role change / remove |
| `organization_membership:owner:<userId>` | `MembershipRecords.ts:594` (`create` with `ownedWithin`) | taken **before** the org key in the same call (`:594` wraps `:575`) |
| `organization_team:org:<id>` | `TeamRecords.ts:1018` (`forest`): `createTeam`, `moveTeam`, `removeTeam` | team lifecycle |
| `organization_domain_claim:org:<id>` | `DomainClaims.ts:168,195,208` (`claim`, `release`, `releaseAllForOrganization`; key at `:162`) | connection create/update/remove (lifecycle), **and org delete** (order -1 contribution) |
| `organization_invitation:inviter:<userId>` | `InvitationRecords.ts:527` | invitation create with `pendingWithin` |
| `organization_role:org:<id>` | `OrgRoleRecords.ts:339` | role create with `within` |
| `webhooks_endpoint:tenant:<tenantId or "-">` | `WebhookRecords.ts:1180` | endpoint create with `within` |
| `two_factor_recovery_code:user:<userId>` | `TwoFactorStore.ts:496` (key), `:557,:599` | recovery-code set writes |
| `qadi_claims:user:<userId>` | `qadi/src/UserClaims.ts:220` | claims modify |
| raw `pg_advisory_xact_lock(<const>)` | `ImpersonationRecords.ts:522,583` (`CHAIN_LOCK_KEY`), `SessionStoreSql.ts:417` (`hashtext("session-cap:<userId>")`, 32-bit), `:588` (`session-amr:<id>`) | outside `SqlStore.atomically` and outside organization scope |
| none (plain `sqlTransaction.withTransaction`) | `scim/src/Scim.ts:781` `atomically` (name collision: not `SqlStore.atomically`), used at `:867,1128,1140,1480` | SCIM provisioning; calls `members.add`/`setRoles` and so takes the membership key underneath |

`SqlStore.atomically` is `pg_advisory_xact_lock(hashtextextended(key, 0))` inside `SqlTransaction.transactional(sql)` (a savepoint inside a caller's transaction), no-op on SQLite (`packages/sql/src/SqlStore.ts:78-93`). A nested call inside an outer transaction keeps its lock until the **outermost** transaction ends, so a gate acquired by an outer unit stays held across everything the unit calls.

**Shared lock primitive** (verified on the container): `pg_advisory_xact_lock_shared(bigint)` exists (and the `(int, int)` form, plus `pg_try_advisory_xact_lock_shared` for tests). Same-key behaviour measured: a session holding `pg_advisory_xact_lock(hashtextextended('gate:org:x',0))` made `pg_try_advisory_xact_lock_shared` on the same key return `f`, a different key returned `t`; two shared requests on one key in one transaction both succeeded. So the gate key must be a text key hashed identically (`hashtextextended(key, 0)`) for both modes, and a shared and an exclusive request of the same key conflict as intended. [VERIFIED: psql this session]

**How delete runs vs the decided order:** the decided order is gate -> domain claim -> per-store. Today's delete order is: five plain table deletes (row locks only) -> domain-claim lock (inside contribution -1) -> other contributions (connection rows, SCIM/SAML handlers) -> organization row delete. Under the gate, the delete takes the gate exclusively first and then runs the same body; the domain-claim lock is then taken second, as decided. Deletion needs no per-store advisory key because it uses plain `DELETE`s (already true). Nothing in the current delete takes a per-store key, so the decided order is satisfiable on the delete side without reordering.

**Present-code facts the draft must state or flag** (each is a place today's code would violate "no IO or veto hook under any lock" or invert the intended order):
1. `OrganizationTeams.create` (`OrganizationTeams.ts:385-451`) runs `HookPoint.aborted(BeforeAddTeamMember)` for each initial member and `options.attach(fresh)` (SCIM group attach) **inside** the `withTransaction` after `createTeam` has taken `organization_team:org:<id>`, so a veto hook and caller code run under the team lock and, after Phase 11, under the gate too. Violation of the locked "no veto hook under any lock"; Phase 11 must move the veto before the transaction or accept and document it. [VERIFIED: read]
2. `MembershipRecords.create` takes the user key before the org key (both per-store; fine) but `OrganizationDirectory.create` (org does not exist yet, no gate needed) wraps `members.create(… ownedWithin)` in its own transaction: the draft should say organization creation takes no gate (nothing to gate) and why.
3. `OrganizationConnectionLifecycle` takes the domain-claim lock first inside a unit and `requireActive` re-reads under it (`:266`): this is the existing in-lock re-check precedent; under the gate the shared gate precedes it.
4. SCIM provisioning (`Scim.ts`) wraps `members.add` in a plain transaction, so the SCIM unit takes the membership key without a gate and without a re-check: the LIVE-02 motivation.
5. `MembershipRecords.remove`/`updateRole` take the membership key then (for remove) clear active contexts and team memberships in the same transaction; team memberships are updated by plain statements (no `organization_team` key), so there is no team-after-membership pair today. If Phase 11 adds the team key there, the per-store order must be fixed in the draft (suggest alphabetical by table name: `organization_invitation`, `organization_membership`, `organization_role`, `organization_team`, matching the sorted-insert precedent in `DomainClaims.claim`).
6. Upgrade hazard to state: a transaction that holds the gate **shared** and later requests it **exclusive** (a child write followed by a delete in one unit) deadlocks with itself or with a second such unit; the rule "a unit never upgrades; delete takes it exclusively first" belongs in the draft. A request queued for exclusive access also makes later shared requests wait (documented PostgreSQL lock-queue behaviour, A2: not measured here), and a lock already held by the same transaction is re-granted immediately, so acquiring the gate once, at the outermost point of a unit, is both safe and required.

The draft also needs the chosen key string. It must differ from every row above and follow `<scope>:org:<id>`, e.g. `organization_live:org:<id>` (the CONTEXT leaves the choice to the draft; a different prefix than `organization_*` store names avoids reading it as a store key, e.g. `organization_gate:org:<id>`). Recommend `organization_live:org:<id>`; collision with another key's 64-bit hash only adds serialisation (`SqlStore.ts:63-65`).

## Common Pitfalls

### Pitfall 1: A `.fails` test that "passes" for the wrong reason
**What goes wrong:** the BASE-02 or BASE-03 test is wrapped in `.fails` and goes green in the gates while failing on a typo, a timeout, a wrong table name or an unrelated `StoreUnavailable`; the recorded red is then fictional.
**Why it happens:** Vitest's `fails` inverts any thrown failure.
**How to avoid:** run each test unwrapped against the real backend before wrapping and record the verbatim assertion diff; assert one composite object so the diff names the fields; put the unwrapped output in `08-GO-NO-GO.md`.
**Warning signs:** the recorded failure is a timeout, a `ReferenceError`, or `OrganizationNotFound` raised at the first check.

### Pitfall 2: Race test that hangs when the first fiber fails early
**What goes wrong:** fiber A fails before the hook (rate limits, suspended org, teams disabled), so the test fiber waits forever on `first.arrive`.
**How to avoid:** `teams: { enabled: true, … }` for the team case (default config has teams off; `requireEnabled` fails with `TeamsDisabled`); set `{ timeout }` on the test; the unwrapped run proves the path reaches the hook.

### Pitfall 3: Default-gate side effects of the held tests
**What goes wrong:** the "every existing gate still matches the baseline" criterion trips because the new tests change counts.
**How to avoid:** the Postgres-only file adds skipped tests under `pnpm test` (files +1, skipped +2) and expected-fail tests under `pnpm test:pg`; the web test adds one expected fail and one passing test under `pnpm test` and `pnpm coverage`. The phase-close comparison is "baseline plus these exact additions, nothing else changed": write the additions into the baseline doc up front. Coverage must stay at or above the floors; `packages/*/src` is unchanged, so coverage should not move.

### Pitfall 4: Stale `lib/` when running cross-package tests
**What goes wrong:** `Keyset` undefined at import (`TypeError: Cannot read properties of undefined (reading 'key')` at `OrganizationRecords.ts:57`) because `packages/sql/lib` was built before `Keyset` landed.
**How to avoid:** `npx tsc -b tsconfig.json` before any vitest run (hit this session; 14 s). Run it again after removing a probe so a stale `lib/` of a deleted probe cannot linger (it does not trigger a gate, but clean it).

### Pitfall 5: Baseline captured on a tree that is not the baseline
**What goes wrong:** a probe file, a spike test or the `test-pg.sh` edit exists in the working tree when the gates run.
**How to avoid:** capture BASE-01 first, assert the v1.0 precondition before the first gate and again after the last (plus `git status --short -- packages spec features examples docs .changeset knip.json scripts` showing only `?? examples/prototype-devtools/`); run all spikes and probes after the baseline, delete them, and re-check.

### Pitfall 6: `SHOW lc_collate` and other PG16 differences
`SHOW lc_collate` is not a valid parameter on this server; use `pg_database.datcollate`. `psql` meta-commands (`\pset`) only work through `-f` / stdin, not `-c`.

### Pitfall 7: Docker side effects
Starting Docker Desktop this session also restarted unrelated local containers (`dawa-*`), so the daemon is up but busy. The executor should create a uniquely named container, pick a free port (55433 was free; 55434 was used for research then freed), and remove only its own container at the end.

### Pitfall 8: Recording a pre-known outcome as a surprise
The spikes already showed red for BASE-02 and BASE-03. The recorded documents should state the rule, then the measured outcome, and may note the pre-phase spike; they must not rewrite the rule after the fact (the one-way decision).

## Code Examples

### BASE-03 test composition (verified shape)
```typescript
// Source: throwaway spike run this session (packages/web), same scaffolding as packages/web/test/Session.test.ts:35-45
const down = Layer.mock(Users.Users, {
  findById: () => Effect.fail(new Errors.StoreUnavailable({ operation: "Users.findById" })),
});
const layer = Layer.mergeAll(
  down,
  Sessions.layer.pipe(Layer.provide(Persistence.memory)),
  Credentials.PrincipalResolverLive,
  TestClock.layer(),
).pipe(
  Layer.provideMerge(NodeCrypto.layer),
  Layer.provideMerge(AuthEvents.layer),
  Layer.provideMerge(AuditLog.layer.pipe(Layer.provide(Persistence.memory))),
  Layer.provideMerge(Hooks.HooksLive),
);
// issue: sessions.issue({ userId: Users.UserId("ghost") }).pipe(TestAuth.withoutRequest)
// then: await getSession(headersWithCookie(`${Api.SessionCookie.key}=${Redacted.value(token)}`), runtime)
// red today: resolves undefined; fixed (RES-01): rejects with StoreUnavailable
```

### Baseline commit ordering (BASE-01 / BASE-02 / BASE-03)
```text
1. docs(08): gate baseline on the untouched tree            (08-BASELINE.md; precondition exit 0 before and after)
2. docs(08): go/no-go rules for BASE-02 and BASE-03          (rules only; no tests yet)
3. test(08): BASE-02 and BASE-03 race/outage tests (red)      (unwrapped run output saved; then held with .fails in the same commit or the next)
4. docs(08): record BASE-02 and BASE-03 outcomes beside the rules
5. docs(08): ORDER BY census / capture-site table / collation / ADR draft   (any order, independent)
6. chore(08): scripts/test-pg.sh defaults to Debian postgres:16             (own commit, after the baseline)
7. docs(08): phase-close comparison against the baseline
```
Co-author trailer on each commit per the session attribution; never `git add` `.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/`, `examples/prototype-devtools/`.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Local `test:pg` on `postgres:16-alpine` (musl, C-like order) | Debian `postgres:16` (glibc `en_US.utf8`) = CI | decided in this phase | collation drift becomes visible locally |
| Race tests gated by `pg_sleep` margins | gated by advisory-lock waiters (v1.0 IN-03) or, here, by `Rendezvous` at a module hook | v1.0 -> now | no wall-clock dependence for the go/no-go |
| `knip` baseline with 3 unlisted deps | `knip.json` `ignoreIssues` for the fixture | commit `2f16075c` | baseline is only untracked-tool-dir noise |

**Deprecated/outdated:** the CONTEXT claim that `waitForAdvisoryWaiter` ships in `@awthaq/test`; the "three unlisted deps" knip baseline; SUMMARY.md's "59 - 11 - 1 = 47" arithmetic (counts have moved).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | A `BEFORE INSERT` latch-trigger variant on `organization_membership` would also reproduce the orphan without a veto hook | BASE-02 | Low: it is optional; the hook-gap test is the go/no-go |
| A2 | In PostgreSQL a queued exclusive advisory request makes later shared requests wait (fair lock queue); a transaction re-acquiring a lock it already holds is granted immediately | BASE-07 | Medium: affects how the draft words "acquire the gate once, outermost" and any starvation claim; Phase 11's race tests would reveal it |
| A3 | The 47 equals M2 (60) minus the three bus-oracle core files (13); an arithmetic coincidence | BASE-05 | Low: the table decides; only the reconciliation text is affected |
| A4 | Team-member add vs organization delete can deadlock or leave an orphan membership (reasoned from `TeamRecords.addTeamMember` row locks and `removeAllTeamsForOrganization` order) | BASE-02 | Medium for Phase 11 scope (a kind LIVE-01 may list); not measured |
| A5 | CI's floating `postgres:16` tag keeps `en_US.utf8` and the same glibc ordering as the 16.16 image pulled today | BASE-06 | Low-medium: BASE-06 records the minor version; a CI image change could move the order |
| A6 | A full `pnpm test:pg` on the script's default 64 MB `/dev/shm` degrades, so the script needs `--shm-size=1g` | BASE-01 | Low: v1.0 observed it on a loaded machine with a large leaked database; the baseline run should record whether it was needed |
| A7 | `examples/prototype-devtools/` does not affect any gate count | BASE-01 | Low: `workspace:check` passed with it present; confirm in the baseline run |

## Open Questions

1. **Does `OrganizationLiveGate.sql.test.ts` also get a SQLite/memory twin now?**
   - What we know: the red reproduces on all three backends; Phase 11 needs the SQLite re-check proved anyway.
   - What's unclear: whether the maintainer wants it in Phase 8 (the locked decision says Postgres-only file).
   - Recommendation: Postgres-only file as decided; note the twin as a Phase 11 item. No decision needed to start.
2. **Add `--shm-size=1g` to `scripts/test-pg.sh`?** Recommend yes in the same commit as the image change; the baseline doc records it as part of the decision.
3. **Does the recorded `getSession` rule cover the opt-in `PrincipalResolverWithUserFactsLive`?** Recommend the rule names the default resolver only and the optional third test documents the other.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Docker daemon | Debian `postgres:16` for BASE-01, 02, 06 | yes, **started by this research session** (`open -a Docker`; it was down at discuss time) | Docker Desktop (daemon answered `docker info`) | none; without it Postgres legs cannot be recorded |
| `postgres:16` image | same | yes, pulled (digest `sha256:ce811508…ea65dc37a…` printed on pull) | PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1), aarch64 | `docker pull postgres:16` |
| container `awthaq-p3-pg` (v1.0) | CONTEXT's reuse option | **no** (not in `docker ps -a`) | - | create `awthaq-p8-pg`, `--shm-size=1g`, port 55433 |
| container used by research | - | removed after use (`awthaq-p8-research-pg`, port 55434) | - | - |
| node | all | yes | v26.13.0 (engines `>=22.12.0`; CI 22.22.0) | - |
| pnpm | gates | yes | 11.20.0 | - |
| local `psql`/`postgres` binaries | - | no | - | `docker exec … psql` |
| TypeScript | gates | yes | `Version 7.0.2+effect-tsgo.0.67.4` was v1.0's; re-run `npx tsc -v` | - |

**Missing dependencies with no fallback:** none (Docker must stay running during execution).
**Missing dependencies with fallback:** the v1.0 container (recreate it).

## Validation Architecture

> `.planning/config.json` contains only `{"workflow": {"use_worktrees": false}}`, so `workflow.nyquist_validation` is absent and treated as enabled.

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.0.2 with `@effect/vitest` 4.0.0-rc.116; root `vitest.config.ts` projects `packages/*`, three examples; BDD in `features/` |
| Config file | `vitest.config.ts` (root), `packages/organization/vitest.config.ts`, `packages/web/vitest.config.ts` |
| Quick run command | `npx tsc -b tsconfig.json && npx vitest run packages/web/test/Session.test.ts` (web) ; `AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55433/awthaq npx vitest run packages/organization/test/OrganizationLiveGate.sql.test.ts` (race) |
| Full suite command | `pnpm test`, `pnpm test:bdd`, `pnpm coverage`; Postgres: `AWTHAQ_POSTGRES_URL=… pnpm test` and `pnpm test:bdd` (what `pnpm test:pg` runs) |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| BASE-01 | Every gate matches the baseline on an untouched tree; `test-pg.sh` default decided | gate capture (document) | the gate list in BASE-01; recheck `git diff --quiet 28324954 -- packages spec features examples docs .changeset knip.json scripts` and `git status --short -- <same>` | Wave 0: `08-BASELINE.md` |
| BASE-02 | Member and team create vs delete: red/green outcome recorded under a pre-committed rule | integration (Postgres-only) | `AWTHAQ_POSTGRES_URL=… npx vitest run packages/organization/test/OrganizationLiveGate.sql.test.ts`; unwrapped red run recorded once | Wave 0: new file |
| BASE-03 | `getSession` outage answer recorded; missing user still `undefined` | unit (Promise runtime) | `npx vitest run packages/web/test/Session.test.ts` (or the sibling file) | Wave 0: new cases |
| BASE-04 | Census complete: every `ORDER BY`/sort line and every list operation is a row | document + scripted cross-check | a phase-dir script that greps `ORDER BY` / sort sites and fails if any `file:line` is not in the table | Wave 0: script + table |
| BASE-05 | Every M1/M2/M3 hit is a row or an explicit exclusion; counts reconciled; core/test decision recorded | document + scripted cross-check + probe record | same style script over the three grep methods | Wave 0: script + table |
| BASE-06 | Postgres order vs JS code-unit order recorded verbatim | one-off measurement | `docker exec -i <c> psql … -f - < 08-collation-probe.sql`, node script for JS order | Wave 0: sql + doc |
| BASE-07 | Draft fixes gate -> claim -> per-store order, with every lock key listed | document review + cross-check | a check that every `SqlStore.atomically`/`pg_advisory` site from `grep -rn "atomically\|pg_advisory" packages/*/src` appears in the draft's lock table | Wave 0: draft + check |
| (phase) | No production `src` change; gates unchanged | git + gates | `git diff --name-only 28324954 HEAD -- 'packages/*/src' 'packages/*/package.json'` must print nothing; rerun the BASE-01 table and compare | n/a |

### Sampling Rate
- **Per task commit:** the single new test file or the document's cross-check script; `npx tsc -b tsconfig.json` first for anything cross-package.
- **Per wave merge:** `pnpm test` and `pnpm test:bdd`; the Postgres leg for waves touching BASE-02.
- **Phase gate:** the full BASE-01 table re-run and compared (baseline plus the exact additions), the precondition and path-allowlist checks, `git diff --name-only` showing only tests, scripts, `.planning/`, and `scripts/test-pg.sh`.

### Wave 0 Gaps
- [ ] `packages/organization/test/OrganizationLiveGate.sql.test.ts` - BASE-02
- [ ] BASE-03 cases in `packages/web/test/Session.test.ts` (or a sibling) - BASE-03
- [ ] cross-check scripts for BASE-04, BASE-05, BASE-07 (shell or `.mjs` in the phase directory; count-based, no timing)
- [ ] `08-collation-probe.sql` and its JS-order script - BASE-06
- [ ] no framework install needed

## Security Domain

`security_enforcement` is absent from `.planning/config.json`, so it is treated as enabled. This phase adds tests, documents and a script; it handles no user input, no credentials in product code and no cryptography.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no (BASE-03 observes an outage-handling defect: a store failure shown as "signed out") | n/a for this phase; fix is RES-01 |
| V3 Session Management | observed only | BASE-03 measures `getSession`; no session logic changes |
| V4 Access Control | observed only | BASE-02 measures a tenant-integrity gap (child rows in a deleted organization); fix is LIVE-01 |
| V5 Input Validation | no | - |
| V6 Cryptography | no | none hand-rolled |

### Known Threat Patterns for this phase

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Test database credentials committed | Information disclosure | the Postgres URL (`postgres://postgres:pw@localhost:55433/awthaq`) is a throwaway local credential, pass it as an environment variable, never write real credentials; `scripts/test-pg.sh` already uses `pw` |
| Suites `DROP SCHEMA`/`DROP TABLE` on the target | Tampering | only point `AWTHAQ_POSTGRES_URL` at the scratch container |
| Staging untracked tool dirs (`.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/`) into a docs commit | Information disclosure | `git add` explicit paths only; `git status --short` before each commit |
| Fail-open session answer (BASE-03 red) | Spoofing/Denial | recorded finding; remediation in RES-01 |
| Orphan child rows under a deleted tenant (BASE-02 red) | Tampering | recorded finding; remediation in LIVE-01 |

## Sources

### Primary (HIGH confidence)
- In-repo files read this session: `packages/organization/src/{OrganizationMembers,OrganizationTeams,OrganizationDirectory,MembershipRecords,TeamRecords,DomainClaims,OrganizationConnectionLifecycle,OrganizationDeletion,InvitationRecords,OrgRoleRecords}.ts`, `packages/sql/src/SqlStore.ts`, `packages/web/src/Session.ts`, `packages/server/src/internal/PrincipalResolver.ts`, `packages/test/src/{Rendezvous,index}.ts`, `packages/organization/test/{OrganizationConnectionLifecycle.sql,OrganizationMembers,OrganizationDirectory,OrganizationTeams}.test.ts`, `packages/scim/test/ScimConnectionGate.sql.test.ts`, `packages/web/test/Session.test.ts`, `features/step-definitions/shared/EventCapture.ts`, `features/features/_guard/world-table.steps.test.ts`, `scripts/test-pg.sh`, `package.json`, `vitest.config.ts`, `knip.json`, `.github/workflows/check.yml`, `spec/decisions/041-domain-store-ports.md`
- Throwaway spikes run this session and deleted: BASE-02 orphan (memory, SQLite, Postgres 16.16), BASE-03 outage (three compositions), BASE-05 core/test probe (tsc, circular, workspace:check, knip, one core test)
- Direct `psql` on `postgres:16` 16.16: advisory lock function inventory, shared/exclusive conflict, `datcollate`, collation order probe
- `.planning/milestones/v1.0-phases/06-record-store-scaffolding/06-BASELINE.md`, `.planning/milestones/v1.0-phases/03-keyset-page-module/{03-RESEARCH,03-VERIFICATION}.md`, `.planning/research/SUMMARY.md`

### Secondary (MEDIUM confidence)
- `.planning/research/{ARCHITECTURE,FEATURES,PITFALLS}.md` counts (superseded by today's measurements where they differ)

### Tertiary (LOW confidence)
- PostgreSQL lock-queue fairness for a waiting exclusive request (A2): from documented behaviour, not measured

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH, nothing new; versions read from the running tools
- Architecture (race and outage designs): HIGH, both reproduced by spikes on the real backends
- Censuses: MEDIUM-HIGH, commands and sizing measured; row-level classification is the plans' job
- Lock order draft inputs: HIGH for the lock inventory and the present-code violations, MEDIUM for queue-fairness wording
- Pitfalls: HIGH

**Research date:** 2026-12-01
**Valid until:** 2026-12-15 (the repo is the moving part: any `packages/` change before capture invalidates the counts; recheck `git diff 28324954 -- packages` first)
