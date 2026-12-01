# Phase 8: Baseline and go/no-go measurements - Context

**Gathered:** 2026-12-01
**Status:** Ready for planning

<domain>
## Phase Boundary

Before any production `src` change in milestone v1.1, the maintainer gets recorded measurements instead of code-reading claims: a gate baseline on the untouched tree (and the Debian `postgres:16` default decision for `scripts/test-pg.sh`), the C3 orphan race (BASE-02) and the C6 `getSession` outage swallow (BASE-03) measured with their go/no-go rules written before they run, the `ORDER BY`/memory-sort census (BASE-04), the event-capture site table (BASE-05), the Postgres collation probe for domain-shaped and non-canonical `kid` strings (BASE-06), and a draft ADR-EA-041 revision fixing the lock order (BASE-07).

The phase diff is tests, measurement scripts, `scripts/test-pg.sh`, planning documents and spec drafts. No production `src` file changes, and every existing gate still matches the recorded baseline at phase close.

Requirements: BASE-01, BASE-02, BASE-03, BASE-04, BASE-05, BASE-06, BASE-07.

</domain>

<decisions>
## Implementation Decisions

### Go/no-go rule for the organization-delete race (BASE-02)
- Red means an orphan exists after both fibers settle (a member or team row whose organization row is gone, or a create that reported success for a deleted organization), or the race ends in a deadlock or `StoreUnavailable` (LIVE-03 requires zero of either); either kind red starts LIVE-01/03 for every child kind LIVE-01 lists, both green shrinks Phase 11 to LIVE-02 and LIVE-05 records the finding — **Reversibility:** one-way — the rule is fixed before the test runs and decides whether Phase 11's main scope proceeds; changing it after the measurement would fit the rule to the result

### Lock order for the live-organization gate (BASE-07)
- The gate is taken first (shared advisory lock for child writes, exclusive for organization delete), then the domain-claim lock (`organization_domain_claim:org:<id>`), then the per-store locks (`organization_team:org:<id>`, `organization_membership:org:<id>` and the rest), all inside one transaction, with no IO or veto hook under any of them; deletion and every writer meet at the gate before any finer lock, so deletion never needs a child store's key — **Reversibility:** costly — Phase 11 builds the gate and its Postgres race proofs on this order and ADR-EA-041 records it; changing it later means re-proving every race and another ADR revision

### Decided autonomously
- [Red tests] Q: "How is a red measurement test held until its fix lands?" → Selected: "As an expected failure (`it.effect.fails`) in its Postgres-only or unit file, with a comment naming the requirement that turns it green (LIVE-03 or RES-01), following `packages/test/test/PluginMigrations.test.ts`; a green outcome keeps the test as a plain passing regression pin" — one test modifier, flipped in its own commit by the fixing phase
- [Red tests] Q: "When are the go/no-go rules written?" → Selected: "In their own commit before the measurement tests run; outcomes are appended in a later commit" — ordering of documents only
- [Red tests] Q: "Which child kinds does BASE-02 race?" → Selected: "Member-create and team-create against organization-delete, as BASE-02 states; Phase 11 extends the race to every gated kind under LIVE-03" — adding race cases later is purely additive
- [Red tests] Q: "What does the BASE-03 test model?" → Selected: "A whole-store `Users` outage (every `Users` read fails with `StoreUnavailable`, sessions still resolve) and the caller-visible answer: a rejection is green, `undefined` is red; a companion case pins that a missing user still answers `undefined`" — test-only
- [Baseline] Q: "Should `scripts/test-pg.sh` default to the Debian `postgres:16` image CI uses?" → Selected: "Yes, switched in its own commit after the baseline is captured on the untouched tree (CI parity; `en_US.utf8` collation becomes visible locally)" — one word in one script
- [Baseline] Q: "What does the baseline record?" → Selected: "The v1.0 `06-BASELINE.md` table (every gate with command, exit code, summary line, wall time; knip raw output), plus test file and test counts and coverage floors, plus `pnpm test:pg` on Debian `postgres:16`" — a document
- [Censuses] Q: "Where do the BASE-04 census and BASE-05 site table live?" → Selected: "Markdown tables in the phase directory, one row per site with a stable id and `file:line`, so Phases 9 and 13 can turn them into exempt lists in code" — documents, converted later
- [Censuses] Q: "What counts as one event-capture site?" → Selected: "One subscription to `AuthEvents` in test code that collects events for a later assertion; each of the 47/58/59 counting methods is rerun and reconciled against this definition, and non-event `startImmediately` uses (for example `ports/test/PasswordHasherConcurrency.test.ts`) are excluded with a note" — a census rule
- [Censuses] Q: "May `core/test` use the recorder from `@awthaq/test`?" → Selected: "Yes through the existing relative-path precedent (`../../test/src/TestEncryption.ts`, `TestSql.ts`) if a probe keeps `tsc -b`, `pnpm circular`, `pnpm knip` and `pnpm workspace:check` at baseline and one core test passes through it; otherwise the core/test sites are exempt with the probe failure as the reason. `core/test/AuthEvents.test.ts` stays exempt either way (it is the recorder's oracle)" — row classifications in a table before Phase 9 acts on them
- [Collation] Q: "What form does the BASE-06 measurement take?" → Selected: "A one-off SQL file in the phase directory run against the Debian container, its output recorded verbatim beside the JS `Order.String` (code-unit) order of the same strings; no permanent vitest pin (Phase 13 adds self-consistency assertions)" — a script and a document
- [Lock order] Q: "Where does the ADR-EA-041 draft live?" → Selected: "In the phase directory; Phase 11 applies it to `spec/decisions/041-domain-store-ports.md` once, with one Revision and Change History bump" — a draft file
- [Lock order] Q: "What is the gate's lock key?" → Selected: "A per-organization key in the existing `<scope>:org:<id>` convention that differs from every existing key; the exact string is chosen in the draft" — an internal constant, pre-1.0 and unpublished

### Claude's Discretion
All other choices are at Claude's discretion under the standing rule: the cleanest end state, complexity accepted. Constraints already fixed:
- No production `src` change (success criterion 5). The diff is tests, measurement scripts, `scripts/test-pg.sh`, planning documents and spec drafts.
- The baseline is captured first, on a tree where `packages`, `spec`, `features`, `examples`, `docs`, `.changeset`, `knip.json` and `scripts` are untouched since the phase base; the go/no-go rules commit before any measurement test runs.
- Race tests are driven by `Rendezvous` and `waitForAdvisoryWaiter` from `@awthaq/test` and assert outcome classes and final row counts, never timing or which fiber finished first.
- Postgres runs locally on the CI image: Debian `postgres:16` (reuse the v1.0 container `awthaq-p3-pg` on port 55433 if it still exists, otherwise create one with `--shm-size=1g`), with `AWTHAQ_POSTGRES_URL` passed explicitly. The Docker daemon was not running at discuss time and must be started before execution.
- No git remote: Postgres results are recorded as "run locally on the CI image (Debian postgres:16), CI confirmation open", as in v1.0.
- The knip baseline is already dirty (untracked `.claude/` files and three unlisted deps in `packages/sql/test/fixtures/readme-quickstart.ts`): record it, do not fix it by adding `@awthaq/core` to sql (cycle).
- Never stage `.reports/`, `.claude/` or `.scratch/`.

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- Race harness: `packages/test/src/Rendezvous.ts` (with `waitForAdvisoryWaiter`), used in `packages/organization/test/{OrganizationMembers,OrganizationTeams,OrganizationInvitations,OrganizationRoles,OrganizationDirectory}.test.ts`.
- Postgres race precedents: `packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts` (Postgres-only, skipped without `AWTHAQ_POSTGRES_URL`, interleaving gated on advisory-lock waiters, asserts outcome classes and row counts) and `packages/scim/test/ScimConnectionGate.sql.test.ts`.
- SQL-backed suites: `TestAuth.layer(Auth.make([...]), { records: "sql", suite, services })` and `TestSql`.
- Expected-fail precedents: `packages/test/test/PluginMigrations.test.ts` (`it.fails` until a named phase) and `packages/oauth/test/JwsDifferential.test.ts` (`it.effect.fails`).
- BASE-03 target: `packages/web/src/Session.ts` `resolveCookies` (lines 101-125) decorates `PrincipalResolver` with `users.findById(session.userId).pipe(Effect.option)` run beside `base.resolve`; the header comment says a `StoreUnavailable` propagates as a rejection.
- BASE-05 targets: `features/step-definitions/shared/EventCapture.ts` (47 lines) and `packages/test/src/TestMailbox.ts` (the recorder template for Phase 9).
- Relative-path precedent for `core/test`: `packages/core/test/{Verification,Retention,EventRelay,FederatedIdentitySql}.test.ts` import `../../test/src/TestEncryption.ts` or `TestSql.ts`.
- Baseline format: `.planning/milestones/v1.0-phases/06-record-store-scaffolding/06-BASELINE.md`.

### Established Patterns
- Lock primitive: `SqlStore.atomically(sql, key)` in `packages/sql/src/SqlStore.ts` takes `pg_advisory_xact_lock(hashtextextended(key, 0))` (exclusive, transaction-scoped, no-op on SQLite). Keys in use: `organization_team:org:<id>` (`TeamRecords.ts:1018`), `organization_membership:org:<id>` (`MembershipRecords.ts:575,594,679`), `organization_domain_claim:org:<id>` (`DomainClaims.ts:168,195,208`), plus `OrgRoleRecords.ts:339`, `InvitationRecords.ts:527`, `scim/src/Scim.ts:867,1128,1140,1480`, `webhooks/src/WebhookRecords.ts:1180`, `two-factor/src/TwoFactorStore.ts:557,599`, `qadi/src/UserClaims.ts:220`. A shared-mode variant does not exist yet (Phase 11).
- Postgres-only test files skip without `AWTHAQ_POSTGRES_URL`, so `pnpm test` is unaffected; `pnpm test:pg` and CI run them.
- Run `tsc -b` before any cross-package vitest run (consumers resolve built `lib/`).
- Pins and red tests commit before any `src` change; a pin changes only in its own commit with its own reason; spec Revision and Change History bump together.

### Integration Points
- `scripts/test-pg.sh` (defaults to `postgres:16-alpine` on port 55432 today) and `.github/workflows/check.yml` (CI service image `postgres:16`).
- ADR-EA-041 is at Revision 1.7 (`spec/decisions/041-domain-store-ports.md`).
- Downstream consumers: Phase 9 uses the BASE-05 table; Phase 10 uses BASE-06 and BASE-07; Phase 11 uses the BASE-02 outcome and the BASE-07 draft; Phase 13 uses the BASE-04 census and BASE-06; Phase 14 uses the BASE-03 outcome.

</code_context>

<specifics>
## Specific Ideas

- Each go/no-go rule names the requirement it gates and the shrink outcome, and is committed before its measurement runs; the outcome is recorded next to it afterwards.
- BASE-04 census columns: listing, `file:line`, direction, tie-break, memory twin, paged or unpaged, proposed status (adopt, or exempt with a reason); the four unordered Invitation and OrgRole listings and every queue, CTE or "latest one" read appear as rows.
- BASE-05 table columns: site id, `file:line`, mechanism (`subscribe`, `stream`, PubSub), adopt or exempt with a reason; a short section reconciles the 47, 58 and 59 counts.
- BASE-06 strings: domain-shaped values (mixed case, hyphens, digits, dots, a punycode label) and non-canonical `kid` values (mixed case, `-` and `_`, digits), each ordered by Postgres `ORDER BY` and by JS code-unit order, with the differences listed.

</specifics>

<deferred>
## Deferred Ideas

- The C5 tenancy pin matrix (research suggested it could be authored in the baseline phase) stays in Phase 12 as TEN-01 maps it.

</deferred>
