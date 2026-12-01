---
phase: 08-baseline-and-go-no-go-measurements
reviewed: 2026-12-01T23:30:00Z
depth: standard
files_reviewed: 3
files_reviewed_list:
  - packages/organization/test/OrganizationLiveGate.sql.test.ts
  - packages/web/test/Session.test.ts
  - scripts/test-pg.sh
findings:
  critical: 0
  warning: 1
  info: 2
  total: 3
status: issues_found
---

# Phase 8: Code Review Report

**Reviewed:** 2026-12-01
**Depth:** standard
**Files Reviewed:** 3
**Status:** issues_found

## Summary

Only the phase 8 changes were reviewed (`git diff 28324954`). Necessity assessment was not performed (the reference file was not loaded).

I ran the held tests to confirm they fail for the stated reason:

- **Session.test.ts, BASE-03 held case.** With `it.fails` temporarily flipped to `it` in a scratch copy, the case fails on the outcome assertion: `expected { resolved: undefined } to deeply equal { rejected: 'StoreUnavailable' }`. The cause is `resolveCookies` in `packages/web/src/Session.ts`, which pipes `users.findById` through `Effect.option` and so swallows `StoreUnavailable`. The setup is covered by the two sibling cases. The positive control proves a ghost-user session still yields `undefined` on healthy `Users`. The `PrincipalResolverWithUserFactsLive` case proves the same `UsersDown` layer rejects with `StoreUnavailable`, so `issue` works under `UsersDown`. The scratch copy was removed.
- **OrganizationLiveGate.sql.test.ts, both cases.** Against a throwaway `postgres:16` container with `it.effect.fails` flipped, both cases fail on the composite assertion. The actual result was `{create:"ok", deleted:"ok", childRows:1, orgRows:0}` against the expected `{create:"OrganizationNotFound", ..., childRows:0}`. With the holds in place the file reports "2 expected fail". Without `AWTHAQ_POSTGRES_URL` it reports "2 skipped". The scratch copy and container were removed.

The held tests work as designed. One residual way for a held test to pass for an unrelated reason remains (WR-01).

## Warnings

### WR-01: A hang before the veto hook makes the held SQL cases pass for the wrong reason

**File:** `packages/organization/test/OrganizationLiveGate.sql.test.ts:47-103, 106-156`
**Issue:** The comment at lines 100-101 says a create that fails before the hook leaves the test waiting on `first.arrive`, and the Vitest timeout then interrupts it. Under `it.effect.fails`, a timeout counts as the expected failure, so the case reports green. The following all produce a silent pass instead of a loud failure:

- A config change that enables a membership limit or `TeamsDisabled`.
- A regression in `requireActive`.
- A broken `records: "sql"` or hook wiring, so the tap never runs.

The race measurement then stops measuring anything while the go/no-go record still looks intact. Nothing outside the held assertion proves the hook is reached. The `it.effect.fails` mechanism also cannot tell an assertion failure from a timeout.

**Fix:** Add an unheld control in the same `describe`. It runs the same create without a delete, with a hook that only records that it fired. It asserts `create === "ok"`, the row count is 1, and the hook ran.

```ts
it.effect("control: member-create reaches BeforeAddMember and inserts when nothing deletes", () => {
  let reached = false;
  return Effect.gen(function* () {
    // ... create org, members.add(...)
    assert.deepStrictEqual({ reached, rows }, { reached: true, rows: 1 });
  }).pipe(
    Effect.provide(
      TestAuth.layer(built, {
        records: "sql",
        suite: "organization_LiveGate_member_control",
        services: Organization.config({}),
        taps: OrganizationHooks.BeforeAddMember.tap((i) => Effect.sync(() => { reached = true; return i; })),
      }),
    ),
  );
});
```

Add the same control for the team case. As an alternative, bound the wait with a real-clock timeout inside the held body and `Effect.die` a distinctive message, then assert in a wrapper that the failure is not that message.

## Info

### IN-01: The test-pg.sh header implies CI has a 1 GB /dev/shm, but CI does not set one

**File:** `scripts/test-pg.sh:3-4, 23`
**Issue:** The comment reads "the Debian image the CI service uses, glibc `en_US.utf8` collation, with a 1 GB /dev/shm". `.github/workflows/check.yml:36-48` uses `postgres:16` with no `--shm-size`, so CI keeps Docker's 64 MB default. The image and collation now match CI. The shm size deliberately does not, and a shared-memory failure seen in CI would not reproduce locally. The wording reads as if the two environments were identical.
**Fix:** Reword to state the difference, for example: "(the Debian image the CI service uses, glibc collation; the local container gets a 1 GB /dev/shm, CI keeps the Docker default)". Or add `--shm-size` to the CI service `options` so the two match.

### IN-02: The session-issuing boilerplate is repeated verbatim three times

**File:** `packages/web/test/Session.test.ts:520-526, 541-547, 562-568`
**Issue:** The `Effect.gen` that issues a ghost-user session under `TestAuth.withoutRequest`, followed by the `getSession(headersWithCookie(cookieHeaderFor(...)))` call, is copy-pasted into each of the three new cases. `outageLayer`'s generic `RU` parameter is also never exercised. The three real calls all pass fully built layers.
**Fix:** Add a small helper, `ghostSessionAnswer(runtime)`, that issues the session and returns `answerOf(getSession(...))`. Each case then reduces to its layer and expected value.

---

_Reviewed: 2026-12-01_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
