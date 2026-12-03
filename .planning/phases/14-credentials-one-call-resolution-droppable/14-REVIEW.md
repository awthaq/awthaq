---
phase: 14-credentials-one-call-resolution-droppable
reviewed: 2026-12-03T00:00:00Z
depth: standard
files_reviewed: 22
files_reviewed_list:
  - .changeset/credentials-one-call-resolution.md
  - .changeset/get-session-users-outage.md
  - packages/server/README.md
  - packages/server/src/Credentials.ts
  - packages/server/src/internal/PrincipalResolver.ts
  - packages/server/src/internal/Resolution.ts
  - packages/server/src/internal/Scopes.ts
  - packages/server/src/internal/SessionCookie.ts
  - packages/server/src/SessionDelivery.ts
  - packages/server/test/Authentication.test.ts
  - packages/server/test/Credentials.test.ts
  - packages/server/test/Credentials.types.test.ts
  - packages/server/test/CredentialsSurface.test.ts
  - packages/server/test/support/CredentialTable.ts
  - packages/web/README.md
  - packages/web/src/Session.ts
  - packages/web/test/Session.test.ts
  - spec/behaviors/07-sessions.md
  - spec/behaviors/09-authentication-middleware.md
  - spec/behaviors/24-nextjs-ssr.md
  - spec/decisions/042-credential-resolution-module.md
  - spec/traceability.md
findings:
  critical: 0
  warning: 1
  info: 1
  total: 2
  necessity: 1
status: issues_found
---

# Phase 14: Code Review Report

**Reviewed:** 2026-12-03
**Depth:** standard
**Files Reviewed:** 22
**Status:** issues_found

## Summary

All seven `src` files and `CredentialTable.ts` were read in full. The tests, specs, ADR, READMEs and changesets were read as the phase diff plus surrounding lines. I found no defects in the production logic. I traced each of the six flagged points against the code and against Effect 4.1.2's `Deferred.into` / `Deferred.await` source.

1. **Interruption of the shared user read** (`Resolution.ts:232`, `once` at 101-123).
   - `Deferred.into` runs `exit(restore(self))` and then `done(deferred, exit)` under `uninterruptibleMask`. An owner fiber interrupted by a failing sibling therefore completes its Deferred with the interrupt exit, and `onInterrupt` removes the slot.
   - The only fiber that can still wait on that Deferred is the resolver's own, in the same `Effect.all`. It is interrupted too.
   - The failure is `StoreUnavailable`, which `stepWith` records in `outages`, so no later step touches `userMemo`.
   - `userMemo` is read only through `resolve(..., { user: true })`, which has one fiber per scope and no cross-fiber sharing. A later waiter cannot hang or inherit an interrupt.
2. **`settle` double or wrong-carrier delivery.**
   - The synchronous get-or-add on `settledSessions` is atomic, and it is only reached when `rotated` is `Some`.
   - Delivery happens after admission, or in `tapError` for the outage. An outage records `outages`, so no later step resolves the same session.
   - A refused step never marks the session as settled, so a later carrier with the same secret (the memoised verify) still delivers on its own carrier. Test E2/E3/E5 pin this.
3. **`userMemo` keyed by user id.** The user record is a function of the user id, not of the session, so two sessions of one user rightly share one read. A `UserNotFound` becomes `None` only for that scope and is a real, consistent fact. `StoreUnavailable` is cached as a failure, and the outage record makes the 503 stick.
4. **`StoreUnavailable` swallowed, or `user: None` where the option was off.** `readUser` maps only `UserNotFound`. `resolve` without the literal `true` returns `fold()` and never builds a `user` field. A `Claimed` result carries no `user`.
5. **Web `Session.ts`.** The `const [own] = yield* rotations` pattern is gone. `own` comes from `resolved.rotation`, the rotation of the resolved session only. `rotated` is rendered from `own.session`, `own.carrier` and `own.token`, so the cookie belongs to the resolved session.
6. **Overload soundness.** The overloads are function declarations with no `as` assertion on the return. The implementation signature (`R = Users.Users`, options `{ user: true } | undefined`) is compatible with both overloads. A `boolean` or a widened options object matches neither overload, and the types test pins that.

The locked decisions (settle-then-deliver, interruption loss recovered by the grace window, `R = Sessions | PrincipalResolver`, optional `facts`) are consistent across code, spec and ADR. One robustness gap in the tests and one vestigial API are listed below.

## Warnings

### WR-01: No test covers a failing resolver racing an in-flight user read (the one path where a memo owner is interrupted by a sibling)

**File:** `packages/server/test/Credentials.test.ts:583` (`resolverDown`), `:687` (E4) and the U1-U11 block (`:279` onward in the diff)
**Issue:** `Resolution.ts:232` runs `Effect.all([resolver.resolve(session, facts), facts.user], { concurrency: "unbounded" })`. When a custom resolver fails with `StoreUnavailable`, the `facts.user` fiber is interrupted. If that fiber is the `once` owner mid-read, the Deferred is completed with an interrupt exit and the slot is deleted. I traced this and it is sound. The reasons are listed in the Summary: the only waiter is the interrupted sibling, the outage is recorded, and `userMemo` has no other readers. Nothing pins it, though.
- E4 uses `resolverDown` without `{ user: true }`, so no user read is in flight.
- U5, U6 and U9 make `Users` fail, not the resolver.
- No test combines `{ user: true }` with a failing resolver and a slow or gated `findById`.

A later change to `once`, for example one that stops completing the Deferred on interrupt, or a second consumer of `userMemo`, would turn this into a hang or an inherited interrupt with nothing to catch it. U7 already has the Deferred-gated resolver and `Users` pair needed to write the test. `resolve` is called once on a fresh scope, so the in-flight read is gated, not raced.
**Fix:** Add a case beside U7. The resolver fails with `StoreUnavailable` as soon as `readStarted` fires. `findById` is gated on a Deferred that never completes (or on `Effect.never`). Assert that `resolve(..., { user: true })` fails with `StoreUnavailable` (not hang, which the real-timer race in U7 already guards) and that the rotation of a rotating session is still delivered once. Then call `resolve` again on the same scope. It must fail fast from `outages` and must not await the dead Deferred.

## Info

### IN-01: `Credentials.collecting`'s `rotations` and the `Ref` behind it are vestigial in production

**File:** `packages/server/src/internal/Scopes.ts:105-113`
**Issue:** **Category:** necessity. `collecting` still builds a `Ref`, appends every delivered rotation to it in `deliver`, and returns `rotations: Ref.get(seen)`. Phase 14 moved the only production consumer, `@awthaq/web`'s `getSession`, to `resolved.rotation`: `Session.ts:103` destructures only `{ scope }`. A repo search finds `rotations` read only at `packages/server/test/Credentials.test.ts:504`. The doc comment (`:101-104`) already concedes this ("the collected list stays for callers that read it"), and no such caller exists in the repo. `collecting` is a pinned public name (`CredentialsSurface.test.ts:209`), so removal needs a `Pin change:` commit. The state it keeps cannot be read by anything shipped, and `Resolved.rotation` now carries the same information.
**Fix:** Either leave it, if an external consumer is plausible, and say so in the doc comment, or drop the `Ref` and `rotations` in a follow-up under a `Pin change:` commit. `deliver` can then be `() => Effect.void`, because `Resolved.rotation` is the only channel.

---

_Reviewed: 2026-12-03_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
