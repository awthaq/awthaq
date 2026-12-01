# Phase 8: Baseline and go/no-go measurements - Pattern Map

**Mapped:** 2026-12-01
**Files analyzed:** 13 (2 new tests, 1 script edit, 1 SQL, 9 planning documents; the two `.md` pairs below are counted once each)
**Analogs found:** 11 / 13 (all analog paths verified git-tracked; no mirror paths)

No production `src` file changes. Every analog below is read-only reference.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `packages/organization/test/OrganizationLiveGate.sql.test.ts` | test (Postgres-only race) | event-driven (forced interleaving) | `packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts` (+ `OrganizationMembers.test.ts:185-200` for the hook tap, `packages/test/src/Rendezvous.ts`) | exact (shell) / role-match (interleaving) |
| `packages/web/test/Session.test.ts` (append) or sibling `SessionOutage.test.ts` | test (unit, Promise-style runtime) | request-response | `packages/web/test/Session.test.ts:15-110` | exact |
| `scripts/test-pg.sh` | config (script) | batch | itself (one-token edit: image `postgres:16-alpine` to `postgres:16`, plus `--shm-size=1g`) | exact |
| `08-collation-probe.sql` | utility (one-off SQL) | transform | none in repo (psql recipe in RESEARCH BASE-06) | no analog |
| `08-BASELINE.md` | planning doc | batch | `.planning/milestones/v1.0-phases/06-record-store-scaffolding/06-BASELINE.md` | exact |
| `08-GO-NO-GO.md` | planning doc | n/a | `06-BASELINE.md` section style (rule-before-outcome has no precedent) | partial |
| `08-ORDER-CENSUS.md` | planning doc (table) | transform | none (RESEARCH BASE-04 lists the rows) | no analog |
| `08-CAPTURE-SITES.md` | planning doc (table) | transform | `features/step-definitions/shared/EventCapture.ts` + `packages/test/src/TestMailbox.ts` as the adopt target | role-match |
| `08-COLLATION.md` | planning doc | transform | `06-BASELINE.md` (verbatim-output style) | partial |
| `08-ADR-EA-041-DRAFT.md` | spec draft | n/a | `spec/decisions/041-domain-store-ports.md` (Document Control, Decision 9, Change History) | exact |

## Pattern Assignments

### `packages/organization/test/OrganizationLiveGate.sql.test.ts` (test, forced-interleaving race)

**Analog:** `packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts`

**Header comment and imports** (lines 1-29; copy the intent comment style: Postgres-only, skipped without URL, asserts outcome classes and row counts):
```typescript
import { Auth, Users } from "@awthaq/core";
import { TestAuth } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as Organization from "../src/Organization.ts";
import * as OrganizationActor from "../src/OrganizationActor.ts";
import * as OrganizationDirectory from "../src/OrganizationDirectory.ts";
// plus OrganizationHooks / OrganizationMembers / OrganizationTeams, and Rendezvous from "@awthaq/test"
const actor = OrganizationActor.application("OrganizationLiveGate.sql.test");
```

**Layer pattern** (lines 33-45): `TestAuth.layer(Auth.make([...]), { records: "sql", suite: "<unique>", services: Organization.config({}) })`. Add `taps` for the hook (see below). Use a distinct `suite` per case (e.g. `organization_LiveGate_member`, `organization_LiveGate_team`). Team case needs `Organization.config({ teams: { enabled: true, ... } })` (see `OrganizationTeams.test.ts:23`), otherwise `TeamsDisabled` fires before the hook and the test hangs on `first.arrive`.

**Outcome and row-count helpers** (lines 71-85; copy verbatim):
```typescript
const outcome = (exit: Exit.Exit<unknown, { readonly _tag: string }>) =>
  Exit.isSuccess(exit)
    ? "ok"
    : (Option.getOrUndefined(Exit.findErrorOption(exit))?._tag ?? "defect");

const countRows = (table: string, where: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql
      .unsafe(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)
      .pipe(Effect.orDie);
    const first = rows[0];
    return typeof first === "object" && first !== null && "n" in first ? Number(first.n) : -1;
  });
```
Tables: `organization_membership`, `organization_team`, `organization_org` (org row table name; see lifecycle test line ~301).

**Org creation helper** (lines 61-64):
```typescript
const organization = (slug: string) =>
  Effect.flatMap(OrganizationDirectory.OrganizationDirectory, (directory) =>
    directory.create(actor, { owner: Users.UserId(`owner-${slug}`), name: slug, slug }),
  );
```

**Skip guard and test wrapper** (lines 198-201):
```typescript
describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)("...", () => {
  it.live("...", () => Effect.gen(function* () { ... }));
```

**Hook tap shape** (`OrganizationMembers.test.ts:193-199`): `OrganizationHooks.BeforeAddMember.tap((input) => Effect.succeed(input))`; team case uses `OrganizationHooks.BeforeCreateTeam.tap`. Rendezvous (`packages/test/src/Rendezvous.ts:14-24`): `Rendezvous.make(2)` returns `{ arrive }`; the hold is `first.arrive.pipe(Effect.andThen(second.arrive), Effect.as(input))`. Full skeleton is RESEARCH Pattern 1 (fork `Effect.exit(members.add(...))` with `Effect.forkChild`, `first.arrive`, `directory.delete`, `second.arrive`, `Fiber.join`).

**Expected-fail hold** (analog `packages/oauth/test/JwsDifferential.test.ts:70`: `const test = driftList.includes(vector.name) ? it.effect.fails : it.effect;`; `packages/test/test/PluginMigrations.test.ts:13-14`: comment `// it.fails until phase 7 ...` above `it.fails(...)`). Write the assertions of the fixed behaviour as one composite `assert.deepStrictEqual({ create, childRows, orgRows, storeUnavailable }, { create: "OrganizationNotFound", childRows: 0, orgRows: 0, storeUnavailable: 0 })`, comment `// LIVE-03 turns this green`.

**Do not copy:** `withSleepTrigger`, `withLatchTrigger`, `holdLatch`, and `waitForAdvisoryWaiter` (lines 87-196). `waitForAdvisoryWaiter` is file-local here and in `ScimConnectionGate.sql.test.ts`, NOT exported by `@awthaq/test`. The hook-gap design needs none of them. Gotcha: `it.effect` runs under `TestClock`, so `Effect.timeout` never fires; use `it.live` or the Vitest `{ timeout: 30_000 }` option.

---

### `packages/web/test/Session.test.ts` additions (test, request-response over a ManagedRuntime)

**Analog:** same file, lines 15-71 (append cases there, reusing the file-local helpers; a sibling file would have to copy them).

**Runtime scaffold** (lines 44-71): the `TestLayer` is `Layer.mergeAll(Users.layer.pipe(Layer.provide(Persistence.memory)), Sessions.layer..., Credentials.PrincipalResolverLive, TestClock.layer())` with `provideMerge` of `NodeCrypto.layer`, `AuthEvents.layer`, `AuditLog.layer`, `Hooks.HooksLive`; `withRuntime(layer, async (runtime) => ...)` creates and disposes a `ManagedRuntime` per case (ETVS-006). Helpers `headersWithCookie`, `cookieHeaderFor` at lines 104-109.

**Outage variant (new):** build the same layer but replace the `Users.layer` entry with `Layer.mock(Users.Users, { findById: () => Effect.fail(new Errors.StoreUnavailable({ operation: "Users.findById" })) })`. Issue the session with `sessions.issue({ userId: Users.UserId("ghost") }).pipe(TestAuth.withoutRequest)` (Sessions does not read Users). Cases:
1. outage under default `PrincipalResolverLive`: expect `getSession(...)` to reject with `StoreUnavailable` (try/catch on the Promise); hold with plain Vitest `it.fails` (Promise-style, not `it.effect`), comment `// RES-01 turns this green`.
2. companion: real memory `Users`, session for a never-created user, expect `undefined`; plain `it`.
3. optional pin: `PrincipalResolverWithUserFactsLive` + failing `Users` already rejects (shows red depends on the resolver).
Run unwrapped once and record the diff before wrapping.

---

### `scripts/test-pg.sh` (config, batch)

**Analog:** itself, lines 20-25. One-token edit in its own commit, after the baseline:
```bash
  docker run -d --name "$name" -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=awthaq \
    -p "$port:5432" postgres:16-alpine >/dev/null
```
becomes `postgres:16` (and decide `--shm-size=1g`, recorded in the baseline decision; v1.0 needed it). The script must name no test file (`pnpm check:contract-tests`).

---

### `08-BASELINE.md` (planning doc)

**Analog:** `.planning/milestones/v1.0-phases/06-record-store-scaffolding/06-BASELINE.md` (lines 1-30 read). Copy: header block (HEAD, phase base commit, capture date, precondition `git diff --quiet <base> -- packages spec features examples docs .changeset knip.json scripts` before first and after last gate, toolchain line, method line), then the table `| Gate | Command | Exit | Summary line printed | Wall time |` with the rows tsc -b, tests typecheck, circular, error tags, transactions, contract tests, lint, format, readmes, workspace, bdd, unit, coverage, spec, knip, package smoke, then "Known intermittents". Additions for this phase: `git status --short -- <same paths>` companion (expected `?? examples/prototype-devtools/`), test file/test counts, coverage floors 89/83/84/90, `pnpm test:pg` on Debian `postgres:16` (record minor version 16.16), the stale-CONTEXT corrections (knip shows 165 unused files under `.reports/ .claude/ .codex/`, no unlisted deps), the `tsc -b` `TS377000` warning, and the exact expected additions from the new tests (Pitfall 3).

---

### `08-GO-NO-GO.md` (planning doc, rules committed before measurement)

**Analog:** none for the rule-first structure; reuse 06-BASELINE section styling. Commit 1: rules only (BASE-02 red/green text from CONTEXT decisions, BASE-03 rule naming the default `PrincipalResolverLive`; state that a pre-phase spike predicted red). Commit 2: append verbatim unwrapped test output, then outcomes. Never edit the rule text afterwards.

---

### `08-ORDER-CENSUS.md` and `08-CAPTURE-SITES.md` (planning doc tables)

No code analog; row sources are in RESEARCH BASE-04/05 (grep commands and per-file counts). BASE-05 adopt target: `features/step-definitions/shared/EventCapture.ts` lines 33-46:
```typescript
export function captureEvents<E extends AuthEvents.PublishedAny>(
  into: Ref.Ref<ReadonlyArray<E>>,
  keep: (event: AuthEvents.PublishedAny) => event is E = (_event): _event is E => true,
): Capture {
  return Layer.effectDiscard(
    Effect.gen(function* () {
      const authEvents = yield* AuthEvents.AuthEvents;
      yield* authEvents.stream.pipe(
        Stream.filter(keep),
        Stream.runForEach((event) => Ref.update(into, (existing) => [...existing, event])),
        Effect.forkScoped({ startImmediately: true }),
      );
    }),
  );
}
```
Mechanism column values: `subscribe`, `stream`, `scaffold:captureEvents`, `PubSub`. Four Worlds already adopt it (adopt by re-export). Column sets are fixed in CONTEXT `<specifics>`.

---

### `08-collation-probe.sql` and `08-COLLATION.md`

No analog. Run recipe (RESEARCH BASE-06): `docker exec -i <container> psql -U postgres -d awthaq -v ON_ERROR_STOP=1 -f - < 08-collation-probe.sql`; read collation from `SELECT datname, datcollate FROM pg_database` (not `SHOW lc_collate`, which errors on PG16); temp `TEXT` table, passes `ORDER BY s` and `ORDER BY s COLLATE "C"`, plus a `(a, b) > (?, ?)` row-value seek case; JS side compares with `a < b ? -1 : a > b ? 1 : 0`. Existing `COLLATE "C"` precedents to cite: `packages/core/src/AuditLogStoreSql.ts:132`, `RelayCursorStoreSql.ts:47`.

---

### `08-ADR-EA-041-DRAFT.md` (spec draft)

**Analog:** `spec/decisions/041-domain-store-ports.md` (Revision 1.7; Decision items 1-9, Document Control table with a Change History row). Draft is a paste-ready "Decision 10" plus a Revision 1.8 Change History line and Consequences note. Lock primitive to cite: `packages/sql/src/SqlStore.ts:78-93` (`pg_advisory_xact_lock(hashtextextended(${key}, 0))`, no-op on SQLite). Content (lock-site table, shared variant `pg_advisory_xact_lock_shared(hashtextextended(key,0))`, key `organization_live:org:<id>`, no-upgrade rule, six present-code flags) is in RESEARCH BASE-07 lines 365-399.

## Shared Patterns

### Tests commit before src changes, one modifier flipped later
**Apply to:** both new tests. `it.effect.fails` / `it.fails` plus a comment naming the fixing requirement (LIVE-03, RES-01); run unwrapped once and record the verbatim failure first (masking risk, RESEARCH Pitfall 1).

### Postgres-only skip
**Source:** `OrganizationConnectionLifecycle.sql.test.ts:198`. `describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)`; the file name ends `.sql.test.ts`.

### Race harness
**Source:** `packages/test/src/Rendezvous.ts:14-24` (`make(parties)` returns `{ arrive }`). Assert outcome classes and row counts, never timing or finishing order.

### Run order
`npx tsc -b tsconfig.json` before any cross-package vitest run (stale `lib/`). Baseline capture first on the untouched tree; spikes/probes after, deleted, then re-check `git status --short packages` is empty.

### Never stage
`.reports/`, `.claude/`, `.scratch/`.

## No Analog Found

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `08-collation-probe.sql` | one-off SQL | transform | No standalone SQL measurement scripts exist; use the RESEARCH recipe |
| `08-ORDER-CENSUS.md` | census table | transform | First census document; row sources via grep commands in RESEARCH |

## Metadata

**Analog search scope:** `packages/organization/test`, `packages/web/test`, `packages/test/src`, `packages/oauth/test`, `features/step-definitions/shared`, `scripts`, `.planning/milestones/v1.0-phases/06-record-store-scaffolding`
**Files read:** about 8 (lock-site and census detail taken from 08-RESEARCH.md, not re-derived)
**Tracked check:** `git ls-files --error-unmatch` passed for the lifecycle test, `Session.test.ts`, `test-pg.sh`, `EventCapture.ts`
**Pattern extraction date:** 2026-12-01
