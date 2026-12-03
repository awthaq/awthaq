# Phase 9: Event recorder - Pattern Map

**Mapped:** 2026-12-01
**Files analyzed:** about 40 touched files (new: 4 in `packages/test`, 1 changeset; modified: `index.ts`, `TestMailbox.ts`, 4 Worlds, `EventCapture.types.ts`, `world-table.steps.test.ts`, 42 adopt sites across ~25 test files, ADR-054, BEH-EA-354 file, traceability; removed: `EventCapture.ts`)
**Analogs found:** all with a match. Per-site mapping (all 42 rows, mechanical or not) is already in 09-RESEARCH.md "Per-site map"; this file adds the code to copy and the before-state excerpts.
All analog paths below are git-tracked (checked with `git ls-files`).

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `packages/test/src/TestEvents.ts` (new) | test utility / recorder | event-driven + request-response reads | `packages/test/src/TestMailbox.ts` (`makeOutbox`, lines 93-132) | exact |
| `packages/test/src/internal/recording.ts` (new, discretion) | utility | transform | `TestMailbox.ts` `realTimer`, `untilSnapshot` (66-91), moved | exact |
| `packages/test/src/index.ts` | barrel | n/a | its own line `export * as TestMailbox` | exact |
| `packages/test/test/TestEvents.test.ts` (new) | test | event-driven | `packages/test/test/TestMailbox.test.ts` | exact |
| `packages/test/test/TestEvents.guard.test.ts` (new) | census/guard test | file-I/O | `packages/core/test/ConfigScope.guard.test.ts` | exact |
| `features/step-definitions/shared/EventCapture.ts` (remove) | scaffold | event-driven | replaced by `TestEvents.record` | n/a |
| `EventCapture.types.ts` (retarget) | type pin | n/a | itself | exact |
| `AdminWorld.ts`, `PasswordWorld.ts`, `DomainWorld.ts`, `OrganizationWorld.ts` | World | event-driven | `AdminWorld.ts:105,268` | exact |
| `features/features/_guard/world-table.steps.test.ts` | guard | file-I/O | itself (must change, see below) | exact |
| 42 adopt sites | tests | see per-shape below | RESEARCH per-site map | exact |
| `spec/decisions/054-...md`, `spec/behaviors/25-testing-harness.md`, `spec/traceability.md` | spec | docs | their own current rows | exact |
| `.changeset/<name>.md` | release note | docs | `.changeset/test-sql-schema-release.md` | exact |

## Pattern Assignments

### `packages/test/src/TestEvents.ts` (recorder)
**Analog:** `packages/test/src/TestMailbox.ts`

Header and imports (lines 1-16): header comment states the BEH id, "every deadline here is a real timer (`setTimeout`), never `Clock`", and "a failure text names ... position and count; never [payload]". Imports use `import * as X from "effect/X"` per module, `import { Defects, ... } from "@awthaq/ports"`, `import type * as Duration` plus value `import * as DurationModule`.

Match and describe (lines 18-21, 59-63):
```ts
export type Match<M> = { ... } | ((message: M) => boolean);
const describe = <M>(match: Match<M>) =>
  typeof match === "function" ? "a predicate" : `template ${...}`;
```
(TestEvents: `Match<E> = string | ReadonlyArray<string> | predicate`, `describe` returns "a predicate" or `tag a,b`; compare `_tag` strings only.)

Timer and snapshot wait (lines 66-91), copy verbatim into the shared internal module:
```ts
const realTimer = <A>(duration: Duration.Input, onFire: () => Effect.Effect<A>) =>
  Effect.callback<A>((resume) => {
    const handle = setTimeout(() => resume(onFire()), DurationModule.toMillis(duration));
    return Effect.sync(() => clearTimeout(handle));
  });
const untilSnapshot = <M, A>(ref, decide) =>
  Effect.scoped(Effect.gen(function* () {
    const subscription = yield* PubSub.subscribe(ref.pubsub);
    let snapshot = yield* SubscriptionRef.get(ref);
    let decided = decide(snapshot);
    while (decided === undefined) { snapshot = yield* PubSub.take(subscription); decided = decide(snapshot); }
    return decided;
  }));
```

`waitFor` / `refute` (lines 98-129):
```ts
waitFor: (match, options = {}) => {
  const nth = options.nth ?? 1;
  const found = untilSnapshot(ref, (snapshot) => snapshot.filter(matches(match))[nth - 1]);
  const deadline = realTimer(options.timeout ?? "5 seconds", () =>
    Effect.flatMap(SubscriptionRef.get(ref), (recorded) =>
      Defects.invariantViolation("TestMailbox",
        `no mail matching ${describe(match)} (#${nth}) arrived in time; ${recorded.length} recorded`)));
  return Effect.raceFirst(found, deadline);
},
refute: (match, options = {}) => {
  const beyond = options.beyond ?? 0;
  const tooMany = untilSnapshot(ref, (s) => s.filter(matches(match)).length > beyond ? s.length : undefined)
    .pipe(Effect.flatMap((recorded) => Defects.invariantViolation("TestMailbox",
      `more than ${beyond} mail matching ${describe(match)} was recorded (${recorded} in all)`)));
  return Effect.raceFirst(tooMany, realTimer(options.window ?? "50 millis", () => Effect.void));
},
```
Layout: `Outbox` interface with JSDoc on each member (lines 23-42): `messages` becomes `events`. Core feed, finalizer and drain: use the skeleton in RESEARCH "Recorder skeleton" (subscribe, `forkScoped({ startImmediately: true })`, `Effect.addFinalizer` comparing `droppedCount`). Failure name: `"TestEvents"`. RESEARCH suggests a default timeout below 5 s (vitest's own timeout is 5 s).

### `packages/test/src/index.ts`
Add beside line 14: `export * as TestEvents from "./TestEvents.ts";` after `export * as TestMailbox from "./TestMailbox.ts";`. `index.ts` file is `packages/test/src/index.ts`.

### `packages/test/test/TestEvents.test.ts`
**Analog:** `packages/test/test/TestMailbox.test.ts`. Header: one comment line naming the BEH id and behaviours (lines 1-2). Imports (3-9): `assert, describe, it` from `@effect/vitest`, `Cause`, `Exit`, `Effect`, then `import * as TestMailbox from "../src/TestMailbox.ts"`. Style: `describe("TestMailbox (BEH-...)", () => { it.effect("...", () => Effect.gen(function* () {...}).pipe(Effect.provide(TestMailbox.layer))) })`. For TestEvents: `Live = AuthEvents.layer over AuditLog.layer over Persistence.memory` (as `MailDispatch.test.ts` builds `EventsLive`); race tests A and B and the dropped test are in RESEARCH "Race tests". Failure-text asserts use `Effect.exit` plus `Cause` as TestMailbox.test.ts does. Tests must name no payload.

### `packages/test/test/TestEvents.guard.test.ts`
**Analog:** `packages/core/test/ConfigScope.guard.test.ts`

Walk and loader (lines 5-30):
```ts
import { readdirSync, readFileSync, statSync } from "node:fs";
import { assert, describe, it } from "@effect/vitest";
const root = new URL("../../../", import.meta.url);
const sourceFiles = (dir: URL): ReadonlyArray<URL> =>
  readdirSync(dir).flatMap((name) => {
    const entry = new URL(name, dir);
    return statSync(entry).isDirectory() ? sourceFiles(new URL(`${name}/`, dir))
      : name.endsWith(".ts") ? [entry] : [];
  });
```
Packages are located with `readdirSync(new URL("packages/", root))` then `packages/${pkg}/test/` using `statSync(..., { throwIfNoEntry: false })?.isDirectory()`; adapt to also walk `features` and `examples` and skip `node_modules`, `lib`, accept `.tsx`.

In-code exempt list (lines 32-37 pattern: a `const HOST_LEVEL = [...]` with a comment citing the reason). For TestEvents it is a `Record<path, count>` with the BASE-05 reason as a comment per entry (counts in RESEARCH "Guard design"). Assertion style: `assert.deepStrictEqual(offenders, [])` (lines 41-44, 58, 69).

Comment stripping: reuse `stripComments` from `features/features/_guard/world-table.steps.test.ts` (defined above line 85; its self-check sample at lines 88-91 is the model for a self-check). Note a hit-count guard must not trip itself: build the regex from strings or skip its own path.

### `features/features/_guard/world-table.steps.test.ts` (must change, not in CONTEXT)
Currently pins the scaffold (lines 109-124):
```ts
if (kind === "scaffolded" && /\.(stream|subscribe|on|onBatch)\b/.test(code)) { ... }
if (kind === "scaffolded" && !/\bcaptureEvents\(/.test(code)) { ... "never calls captureEvents(" }
const importsScaffold = /\bimport\b[^;]*?\bfrom\s*["']\.\/shared\/EventCapture\.ts["']/.test(code);
if (importsScaffold !== (kind === "scaffolded")) { ... }
```
Removing `EventCapture.ts` makes the last two fail. Retarget to the recorder (`TestEvents.record(` / the World's cell helper and an `@awthaq/test` import) or drop them; planner must decide. Also line 111 contains `.stream`/`.subscribe` text counted by the EVT-03 guard (exempt count 1, recount after edit).

### `EventCapture.types.ts` (retarget)
Keep the three claims unchanged (lines 15-31). Replace line 13 and 15:
```ts
import { captureEvents } from "./EventCapture.ts";
const helper = captureEvents(Ref.makeUnsafe<ReadonlyArray<AuthEvents.PublishedAny>>([]));
```
with the recorder layer (RESEARCH Pattern 2 `tap`, typed `Layer<never, never, AuthEvents>`). Keep `// @ts-expect-error` and `@effect-diagnostics-next-line missingLayerContext:off` on lines 29-30. The file may move, since it sits in `shared/` with the removed scaffold; the existing pre-existing `TS377000` warning at (30,6) is baseline.

### The four Worlds (World handoff)
**Analog:** `AdminWorld.ts`. Before-state:
- line 105: `taps: captureEvents(events, AuthEvents.is(worldEvents)),` (Password/Domain use `services`, Organization line 119)
- lines 268-270: `export const publishedEvents = Effect.fn("features.admin.publishedEvents")(function* () { const { events } = yield* appHandle(); return yield* Ref.get(events); });`
After: the cell design in RESEARCH Pattern 2 (`Ref.makeUnsafe<Option<Recording>>(Option.none())`, `Layer.effectDiscard(TestEvents.record(keep).pipe(flatMap(set cell)))`, read returns `[]` before first build). `AppHandle.events` and `Probes.events` (DomainWorld.ts:62,178) change type. `AdminSteps.ts` and the `.feature` must have an empty `git diff` (EVT-04).

### Read shape 1: snapshot after a wait (mechanical): `packages/core/test/Sessions.test.ts:1112-1124` (EVT-core-22 `collecting`)
```ts
const seen = yield* Ref.make<ReadonlyArray<AuthEvents.AuthEvent>>([]);
yield* Effect.forkChild(
  events.stream.pipe(
    Stream.filter((event) => event._tag.startsWith("auth.session.")),
    Stream.runForEach((event) => Ref.update(seen, (all) => [...all, AuthEvents.payloadOf(event)])),
  ),
  { startImmediately: true },
);
yield* body;
for (let i = 0; i < 20; i++) yield* Effect.yieldNow;
return yield* Ref.get(seen);
```
Replace with `TestEvents.record((e) => e._tag.startsWith("auth.session."))`, wrap helper in `Effect.scoped`, map `payloadOf` at the read. The unknown-N loop is RESEARCH Open Question 2 (not resolved here; check section beyond line 438 of RESEARCH).

### Read shape 2: take(n) then join: `packages/core/test/Verification.test.ts:152-171` (EVT-core-26)
```ts
const replayed = yield* Effect.forkChild(
  events.stream.pipe(Stream.filter(AuthEvents.is("auth.token.replay")), Stream.take(2), Stream.runCollect),
  { startImmediately: true });
...
const collected = yield* Fiber.join(replayed);
assert.strictEqual(collected.length, 2);
```
Replace with `rec = yield* TestEvents.record(AuthEvents.is("auth.token.replay"))` and `yield* rec.waitFor(() => true, { nth: 2 })`, then assert on `yield* rec.events`.
Variant with no `startImmediately` plus `Effect.yieldNow` (ordering): `packages/password/test/Password.test.ts:252-259` and `274-276` (EVT-password-1; reasons read in publish order from `rec.events`).

### Read shape 3: refute via pollUnsafe: `packages/admin/test/Admin.test.ts:109-128` (EVT-admin-1)
```ts
const seen = yield* Effect.forkChild(events.stream.pipe(Stream.filter(AuthEvents.is("auth.admin.impersonationDenied")), Stream.take(1), Stream.runCollect), { startImmediately: true });
...
yield* TestClock.adjust(Duration.millis(10));
assert.isUndefined(seen.pollUnsafe());
yield* Fiber.interrupt(seen);
```
Replace with `rec.refute("auth.admin.impersonationDenied")`; drop `adjust` and interrupt (RESEARCH says the BASE-05 row wrongly calls this a join).

### Read shape 4: pulled sentinel: `packages/core/test/AccountErasure.test.ts:470, 482-485` (EVT-core-1)
```ts
const stream = yield* events.subscribe;
...
yield* events.publish({ _tag: "auth.token.replay", identifier: "sentinel" });
const [first] = yield* stream.pipe(Stream.take(1), Stream.runCollect);
assert.strictEqual(first?._tag, "auth.token.replay");
```
Replace `subscribe` with `const rec = yield* TestEvents.record()` at line 470 and `first = yield* rec.waitFor(() => true)`. Note: TestAuth `it.effect` supplies Scope; the test is wrapped in `Effect.provide(layer)`.

### Cross-package import precedent (core/test)
`core/test` uses `../../test/src/TestEvents.ts` by relative path; run `npx tsc -b tsconfig.json` before cross-package vitest runs (RESEARCH Pitfall 6).

## Spec revision format

**ADR** (`spec/decisions/054-test-observation-off-the-ports.md` lines 5-14): Document Control table with `| Revision | 1.0 |` and `| Change History | 1.0 (2026-11-10): Initial release (architecture plan 35) |`. Revision 1.1 appends ` <br> 1.1 (2026-12-01): decision 2 names TestEvents beside TestMailbox and the read contract (Phase 9)` and sets `| Revision | 1.1 |` in the same edit (drift check `spec/scripts/check-drift.mjs:213-221`). Decision 2 (line ~25) currently reads "It lives in `@awthaq/test` as `TestMailbox`: ..."; decision 4 is "Waiting for a forked send is the mailbox's job: by subscription, with a deadline on the real clock".

**BEH-EA-354** (`spec/behaviors/25-testing-harness.md:376`): add a paragraph plus a second `*Implementation*` clause citing `packages/test/src/TestEvents.ts` and `packages/test/test/TestEvents.test.ts`; keep the heading. Bump file Revision 1.16 to 1.17 with a Change History row. BEH-EA-359 does not exist; do not introduce it.

**Traceability** (`spec/traceability.md`; Revision 1.96, the Change History is the single long cell on line 13): update ADR-EA-054 row (line 191):
`| [ADR-EA-054](decisions/054-test-observation-off-the-ports.md) | A Port's Interface ... | \`packages/test/test/TestMailbox.test.ts\`, \`packages/ports/test/Mailer.test.ts\`, \`packages/ports/test/SmsSender.test.ts\` |`
and add beside line 285 a row of the form
`| \`packages/test/test/TestEvents.test.ts\` | BEH-EA-354: <what it pins> |` (and one for `TestEvents.guard.test.ts`). Write rows after the files exist (the check requires cited paths to exist). Append ` <br> 1.97 (2026-12-01): ... (Phase 9)` to line 13 and set Revision 1.97.

**Changeset** (`.changeset/test-sql-schema-release.md`):
```
---
"@awthaq/test": patch
---

<one paragraph, prose, ends with "there is nothing to migrate" when no public surface changed>
```
For `TestEvents` (new export) use `minor` or `patch` per the planner (RESEARCH assumes a changeset is expected; `.changeset` has 10 files).

## Shared Patterns

### Real-clock deadlines
Source `TestMailbox.ts:66-70` (`realTimer`). Apply to every `waitFor`/`refute`. Never `Effect.sleep`/`timeout`; suites run under `TestClock`.

### Failure channel
`Defects.invariantViolation(name, message)` from `@awthaq/ports`. Message: match description, position, count recorded; no payload.

### Subscribe-then-read
`untilSnapshot` (`TestMailbox.ts:76-91`): shared by waitFor and refute.

### Positive canary
Keep a positive assertion beside any `refute` (an empty recording on a wrong bus passes vacuously; RESEARCH Pitfall 3).

## No Analog Found

| File | Role | Reason |
|---|---|---|
| Cell helper (`TestEvents.tap` or per-World cell) | World wiring | No existing "recording created in the layer, read from outside" cell; use RESEARCH Pattern 2. |
| Dropped-events test (1 100 publishes, stuck second subscriber) | test | New; measured shape in RESEARCH "Dropped-events test". |

## Metadata

**Analog search scope:** `packages/test`, `packages/core/test`, `packages/admin/test`, `packages/password/test`, `features/step-definitions`, `features/features/_guard`, `spec`, `.changeset`
**Files read:** TestMailbox.ts, TestMailbox.test.ts (head), ConfigScope.guard.test.ts, EventCapture.ts, EventCapture.types.ts, index.ts, plus targeted ranges of Sessions, Verification, Admin, AccountErasure, Password tests, AdminWorld.ts, world-table.steps.test.ts, ADR-054, traceability.md
**Not read (limit):** RESEARCH.md lines 439-565 (State of the Art, Open Questions, Validation); the planner should read Open Questions 1-3 there.
**Pattern extraction date:** 2026-12-01
