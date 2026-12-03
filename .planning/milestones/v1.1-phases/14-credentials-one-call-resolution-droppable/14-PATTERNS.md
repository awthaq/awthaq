# Phase 14: Credentials one-call resolution - Pattern Map

**Mapped:** 2026-12-03
**Files analyzed:** 17 new/modified
**Analogs found:** 17 / 17 (all tracked; each path verified present in the working tree, none is a gitignored mirror)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `packages/web/src/Session.ts` (RES-01 fix, then shrink in RES-03) | service/adapter | request-response | itself (`:104-135`) | exact |
| `packages/web/test/Session.test.ts` (flip `it.fails` :513; P2/W2 pin; RSC-007 stays) | test | request-response | itself (`:510-572`, `:345-406`, `:479`) | exact |
| `packages/server/src/internal/Resolution.ts` (settle, userMemo, overloaded resolve, `Resolved.rotation/user`) | service/engine | request-response, memo | itself (`once` :70-92, `verified` :121-157, `step` :197-234) | exact |
| `packages/server/src/internal/PrincipalResolver.ts` (`PrincipalFacts`, `resolve(session, facts?)`) | service | request-response | itself (`:60-86`) | exact |
| `packages/server/src/internal/Scopes.ts` (doc comments only) | utility | event-driven (pre-response handler) | itself (`:28-48`) | exact |
| `packages/server/src/Credentials.ts` (+ `PrincipalFacts`, `ResolvedWithUser` type re-exports) | facade | n/a | itself (`:20-24` re-export lists) | exact |
| `packages/server/test/CredentialsSurface.test.ts` (pin changes) | test (type pins) | n/a | itself `:36-66,120,168-215`; Phase 13 `Pin change:` commits | exact |
| `packages/server/test/Credentials.test.ts` (settle-once, one-read tests) | test | request-response | itself groups M1-M5, C1 | exact |
| `packages/server/test/support/CredentialTable.ts` (`users` field on `Variant`) | test support | n/a | `decorate` Variant (`:65-90`) | exact |
| `packages/server/test/Authentication.test.ts` (P1/P2/P4/P5 pins; structural guard) | test | request-response | itself `RotationApi`/`serve` (:333-378, 516-690); `QadiBridgePathBSteps.ts:418-421` source-grep | exact |
| `.changeset/get-session-users-outage.md` (`@awthaq/web` patch), `.changeset/<kebab>.md` (`@awthaq/server` minor + web patch) | config | n/a | `.changeset/team-roster-veto-before-create.md` | exact |
| `spec/decisions/042-credential-resolution-module.md` (1.2 to 1.3, decision 10) | spec | n/a | its own 1.2 revision (decision 9) | exact |
| `spec/behaviors/24-nextjs-ssr.md` (1.3 to 1.4), `07-sessions.md` (1.12 to 1.13, PIL-005), `09-authentication-middleware.md` (1.7 to 1.8, BEH-EA-069 snippet) | spec | n/a | each file's own Document Control block | exact |
| `.planning/phases/14-*/14-BASELINE.md`, `14-pin-neutral.sh` | planning tool | n/a | `13-BASELINE.md`, `13-pin-neutral.sh` | role-match |

## Pattern Assignments

### `Resolution.ts` — settle (RES-02) and shared lazy user read (RES-03)

**Analog (single-flight):** same file, `once` at lines 56-92. Add a third WeakMap table beside `sessionMemo`/`claimMemo`:
```typescript
const sessionMemo = new WeakMap<object, Map<string, Deferred.Deferred<Sessions.VerifiedSession, Failure>>>();
const claimMemo   = new WeakMap<object, Map<string, Deferred.Deferred<Option.Option<Api.Principal>, Failure>>>();
const once = <A>(table, key: object, slot: string, effect: () => Effect.Effect<A, Failure>) =>
  Effect.gen(function* () {
    const claimed = yield* Effect.sync(() => { /* get/set perScope Map; existing => owner:false */ });
    if (!claimed.owner) return yield* Deferred.await(claimed.deferred);
    yield* effect().pipe(
      Effect.onInterrupt(() => Effect.sync(() => claimed.perScope.delete(slot))),
      Deferred.into(claimed.deferred));
    return yield* Deferred.await(claimed.deferred);
  });
```
Use `once(userMemo, scope.key, session.userId, () => read)` where read = `users.findById(id).pipe(Effect.map(Option.some), Effect.catchTag("UserNotFound", () => Effect.succeed(Option.none())))`. `Failure` is `Unauthenticated | StoreUnavailable`; the user read only fails `StoreUnavailable`, which fits.

**Settle replaces this (lines 151-155), delete it from `verified`:**
```typescript
Effect.tap(({ session, rotated }) =>
  Option.isSome(rotated) ? scope.deliver({ carrier, session, token: rotated.value }) : Effect.void),
```
Keep the comment at 117-120 but reword with PIL-005's new text. Put `settle` after `admission.admits` in `step` (`:214`) and in a `tapError` wrapping the whole principal stage (`Effect.all([resolver.resolve(session, facts), facts.user])`) for `StoreUnavailable` (Pitfall 3b). The `viaSession` filter at `:167-170` (`filterOrFail` on `actingAs`) and the `outages` `tapError` at `:225-229` are the in-file templates for the "refuse" and "on StoreUnavailable" branches:
```typescript
Effect.tapError((error) =>
  Predicate.isTagged(error, "StoreUnavailable")
    ? Effect.sync(() => outages.set(scope.key, error)) : Effect.void),
```
**Return rebuild:** `step` rebuilds the object at `:216-223`; carry `rotation` (and `user` when asked) there. Keep `step`'s 4 public params; add an internal `stepWith(..., options?)` used by `resolve` (RESEARCH RES-04 hint). Overload shape for `resolve`: RESEARCH Pattern 3 (three declarations, implementation reads `Users.Users` only inside the option branch, no `as`; oxlint `consistent-type-assertions` is an error, and existing `as const` at `:175` is the allowed form).

### `PrincipalResolver.ts` (service, request-response)

**Analog:** `PrincipalResolverWithUserFactsLive` `:70-86` (shown above in the source). Change to `resolve: (session, facts?: PrincipalFacts) => (facts !== undefined ? facts.user : own findById read)`, then `Option.some` to `Users.isEmailVerified`, `None` to `false`. Keep `Layer.effect(PrincipalResolver, ...)` with the `Users` requirement and keep the object's only key `resolve` (BDD `AuthenticationSteps.ts:580` asserts `Object.keys(resolver)` equals `["resolve"]`). `PrincipalResolverLive` (`:60`, `{ resolve: (session) => Effect.succeed(userPrincipalOf(session)) }`) needs no change; one-arg resolvers stay assignable.

### `Session.ts` — RES-01 expression, then RES-03 shrink

**RES-01 (own commit with test flip):** replace `users.findById(session.userId).pipe(Effect.option)` (`:110`) with
```typescript
users.findById(session.userId).pipe(
  Effect.map(Option.some),
  Effect.catchTag("UserNotFound", () => Effect.succeed(Option.none<Users.UserRecord>())))
```
The `Option.isNone(user)` check at `:130` stays. **RES-03 shrink:** target body is RESEARCH "Web after RES-03 (sketch)"; delete the `alongside` decorator (`:104-118`) and the id filter `:133`; render with `SessionCookie.render` as today. Existing `Layer.mock(Users.Users)({ findById })` mocks: the engine must call only `findById`.

### `Session.test.ts` — the held `it.fails` and its flip

**Analog:** the BASE-03 describe, `:510-513`:
```typescript
describe("getSession under a Users outage (BASE-03, go/no-go for RES-01)", () => {
  // RES-01 turns this green: flip it.fails to it in the same commit as the fix.
  it.fails("rejects with StoreUnavailable when every Users read fails ... (default PrincipalResolverLive)", () =>
    withRuntime(outageLayer(UsersDown, Credentials.PrincipalResolverLive), async (runtime) => { ... }));
```
Flip: delete `.fails` and the comment line in the SAME commit as the `Session.ts` fix (counts: unit 2 expected-fail to 1, passed +1). Companion `:529` and WithUserFacts pin `:551` stay plain `it`. For RES-02, write held pins (HTTP P1/P2/P4, web W2 near `:479` "getSession rotation rendering") as `it.fails`, run once unwrapped to see a real assertion diff, and flip in the commit that moves delivery to settle. RSC-007 (`:345-406`, gated `findById` plus resolver that completes the gate) must stay unedited: it proves the concurrent `Effect.all`.

### `CredentialsSurface.test.ts` — pin changes, Phase 13 style

**Analog commits:** `f672b050`, `42873491`, `76bd5133` ("Pin change: text added to the string keys of ...Test.ts"). Message shape:
```
Pin change: <what> added to <pin>

14-NN Task K: <why the pin states it first>; additions only, every case, expected value and assertion unchanged.

14-pin-neutral.sh HEAD:
neutral packages/server/test/CredentialsSurface.test.ts

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
```
Rules: test files only, one commit per pin change, `tsc -p tsconfig.test.json` and `tsc -b` green on both sides.
**Neutrality script analog:** `.planning/phases/13-one-declared-order-per-records-listing/13-pin-neutral.sh` (tracked): `git diff --name-only <c>~1 <c>`, rejects files outside `packages/*/test/`, normalizes with `tr -d '[:space:],'` then `sed` for the token the phase adds, compares `git show <c>~1:file` to `<c>:file`. For phase 14 the additions are not strippable by one sed token, so write `14-pin-neutral.sh` as "only added lines": fail if `git diff --numstat <c>~1 <c>` shows any deletions other than the lines a pin legitimately rewrites (the `Equal<...>` object literal gains a member; the `deepStrictEqual` list gains names). Simplest faithful form: strip the added tokens (`readonly rotation: Option.Option<Rotation>;`, `facts?: PrincipalFacts`, the two new type names) with sed before the compare.

Pins that change (all in this file): `ResolvedShape` (`:63`, + `readonly rotation: Option.Option<Rotation>` on `Session`), `PrincipalResolverShapeShape` (`:120`, + `facts?: PrincipalFacts`), type-name test (`:191`, title "12 names" becomes 14, add `PrincipalFacts`, `ResolvedWithUser`, alphabetical in the `.sort()`ed list), new shape pins for the two types. Unchanged: `RotationShape` (`:38`), `ScopeShape` (`:49`), the 18-name value test (`:168`).
```typescript
export type RotationShape = Expect<Equal<Rotation, {
  readonly carrier: SessionCarrier; readonly session: Sessions.SessionView; readonly token: Redacted.Redacted<string>; }>>;
```

### `CredentialTable.ts` (+ `Credentials.test.ts`) — `users` variant

**Analog:** the `decorate` hook. `Variant` `:75-80`, `sessionStack` `:65-73`, `layerFor` `:82-`:
```typescript
export interface Variant {
  readonly resolver?: Layer.Layer<Credentials.PrincipalResolver>;
  readonly cookie?: Layer.Layer<never>;
  readonly decorate?: (base: Sessions.SessionsShape) => Sessions.SessionsShape;
  readonly sessionConfig?: Layer.Layer<never>;
}
// sessionStack: Layer.effect(Sessions.Sessions, Effect.map(Sessions.Sessions, base => decorate(base))).pipe(Layer.provide(sessions))
```
Add `readonly users?: ...` as an optional counting `Users` decorator applied the same way, provided via `Layer.provideMerge` (optional; `layerFor` has no `Users` today and plain-resolve tests must keep running without it, Pitfall 4). Do not change the 23 rows. Credentials.test.ts: M5 (one `Rotation`, carrier `"bearer"` across user then machine tier) and C1 stay unedited and must pass; add a settle-once test beside group M and one-read tests (six combinations from the RESEARCH probe: asked or not, default or facts resolver, outage) beside it.

### `Authentication.ts` structural guard and Path A (RES-04)

No source change to `tierHandlers` (`:99-149`); `step` signature stays. **Analog for the guard:** `features/step-definitions/QadiBridgePathBSteps.ts:418-421`, a source-grep asserting exactly one `credentials.resolve(` in `SubjectExtractor.ts` (so qadi source must not change shape). Mirror it: read `Authentication.ts` as text, assert `credentials.step(` is in `tierHandlers` and `credentials.resolve(` only in `OptionalAuthenticationLive`. Add the test to `Authentication.test.ts`.

### Changesets

**Analog:** `.changeset/team-roster-veto-before-create.md` (front matter with quoted package and level, prose, `Migration:` paragraph) and `declared-listing-order.md` (multiple packages, "No wire, cursor, schema or index change." closing line):
```
---
"@awthaq/web": patch
---

`getSession` now rejects with `StoreUnavailable` when the `Users` read fails ... a session whose user is gone still answers `undefined`.
```
Files: RES-01 `get-session-users-outage.md` (web patch); RES-02..04 one file with `"@awthaq/server": minor` and `"@awthaq/web": patch`, a `Migration:` line (custom `PrincipalResolver` needs no change; the second argument is optional; a rotation for a session the request does not resolve under is no longer delivered). All `@awthaq/*` are in one `fixed` group.

### ADR-EA-042 additive revision (1.2 to 1.3)

**Analog:** its own 1.2 revision. Header `:7-13`: `| Revision | 1.2 |`, Change History row 1.2 reads `1.2 (2026-11-10): decision 9: CurrentUser.Caller is the domain caller; admin-tier modules take it (architecture plan 40)` joined with ` <br> `. Do: set `Revision | 1.3`, append ` <br> 1.3 (2026-12-03): decision 10: one call resolves a whole request ...`, and append `**10. One call resolves a whole request.** ...` after decision 9 (the `**9. Housekeeping ...**` paragraph plus its trailing `CurrentUser.of` paragraph, before `## Alternatives considered` at `:45`). Do not reword decisions 1-9. Include the known limit (HTTP path without asked facts may read once per resolver call). Add one line under `## Consequences` (`:53`).

### Spec behaviour revisions (check 14)

**Analog:** `spec/behaviors/07-sessions.md:7-13` (Revision 1.12, long Change History joined by ` <br> `, last row `1.12 (2026-11-09): BEH-EA-350: ...`) and `24-nextjs-ssr.md:7-12` (Revision 1.3). Each bump = change the `Revision` row AND append ` <br> N.M (2026-12-03): ...` (spec check 14, `spec/scripts/check-drift.mjs:203-223`, fails if they differ). Content: `07-sessions.md:84` PIL-005 "at verify time" reworded to "once the session settles, before any later failure surfaces" (NHS-006/007, RRS-005 untouched); `24-nextjs-ssr.md` new "**Store outage (RES-01).**" paragraph after the "Configured cookie names" paragraph (~line 34); `09-authentication-middleware.md:104-111` BEH-EA-069 snippet to the two-argument resolver. Run `pnpm spec:verify:strict` (PASS 32).

### Baseline artifacts

**Analog:** `.planning/phases/13-one-declared-order-per-records-listing/13-BASELINE.md` and `13-pin-neutral.sh`; copy the layout (gate counts before any change; unit `7001 passed | 2 expected fail`).

## Shared Patterns

- **Pins before moves:** additive type pin changes land first as `Pin change:` commits (test-only); behaviour commits follow (Pitfall 6).
- **Held test then flip:** `it.fails` with a comment naming the requirement, flipped in the commit that fixes it (`Session.test.ts:512-513`).
- **Gates after every task:** `npx tsc -b tsconfig.json` (src) and `npx tsc -p tsconfig.test.json` (pins; `tsc -b` does not compile tests), then vitest.
- **No `as` assertions:** overloads with an annotated implementation; `as const` only.
- **Catch exactly `"UserNotFound"`**; never `Effect.option` or `catchAll` on a store read.
- **Commit/branch:** work on `gsd/phase-14`; trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## No Analog Found

None. The `settledSessions` WeakMap has no exact analog but is the same shape as `sessionMemo`/`outages` in `Resolution.ts:56-68`.

## Metadata

**Analog search scope:** `packages/server/{src,test}`, `packages/web/{src,test}`, `spec/{decisions,behaviors}`, `.changeset/`, `.planning/phases/13-*`, `features/step-definitions/`
**Tracked-source gate:** all analog paths are tracked sources (`git ls-files` confirmed for the 13-pin-neutral.sh and `.changeset` files; src/test/spec files are repo sources, not capability mirrors).
**Pattern extraction date:** 2026-12-03
