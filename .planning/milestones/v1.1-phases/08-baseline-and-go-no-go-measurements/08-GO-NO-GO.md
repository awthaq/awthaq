# Phase 8 Go/No-Go Rules and Outcomes

The two rules below are committed before either measurement test exists in the tree. They are never edited afterwards. Outcomes are appended under `## Outcomes` in later commits; nothing above that heading changes.

## BASE-02 rule (go/no-go for LIVE-01/03)

The locked rule, quoted from `08-CONTEXT.md`:

> Red means an orphan exists after both fibers settle (a member or team row whose organization row is gone, or a create that reported success for a deleted organization), or the race ends in a deadlock or `StoreUnavailable` (LIVE-03 requires zero of either); either kind red starts LIVE-01/03 for every child kind LIVE-01 lists, both green shrinks Phase 11 to LIVE-02 and LIVE-05 records the finding.

Operational form. For each case (member-create, team-create) the test parks the create between its liveness check and its insert, commits `OrganizationDirectory.delete` meanwhile, releases the create, and records one composite object:

```text
{ create, deleted, childRows, orgRows }
```

- `create` and `deleted` are `"ok"` or the failing `_tag` (`"defect"` for a die; a deadlock victim surfaces as `StoreUnavailable`).
- `childRows` counts the member rows (`organization_membership`) or team rows (`organization_team`) for the organization id.
- `orgRows` counts the organization row (`organization_org`).

A case is **red** when `create` is `"ok"`, or `childRows` is above 0, or `create` or `deleted` is `StoreUnavailable` or `defect`.

A case is **green** when `create` is a refusal tag other than `StoreUnavailable`, `childRows` is 0, `orgRows` is 0 and `deleted` is `"ok"`.

Consequence: either case red starts LIVE-01/03 for every child kind LIVE-01 lists. Both cases green shrink Phase 11 to LIVE-02, and LIVE-05 records the finding.

Measurement validity: an outcome counts only from an unwrapped run on Debian `postgres:16` whose result is either a pass or the composite-object assertion diff. A timeout, a `TypeError`/`ReferenceError`, or `OrganizationNotFound` raised before the hook is a broken instrument: it is fixed in the test and the case is re-run.

Disclosure: a throwaway research spike before this phase (`08-RESEARCH.md`, "Spike result") observed red on memory, SQLite and Postgres 16.16. This rule is written without regard to that prediction.

## BASE-03 rule (go/no-go for RES-01)

The rule is about the default resolver: `Credentials.PrincipalResolverLive`, the default of `AuthHost`, `AuthHttp` and `TestAuth`. The scenario is a `Users` outage: every `Users` read fails `StoreUnavailable` while `Sessions` still resolves the cookie.

- `getSession` rejecting with `StoreUnavailable` is **green**.
- `getSession` resolving `undefined` is **red**.

Consequence: red lands RES-01 in Phase 14. Green records the finding and RES-01 changes no code.

The companion (a valid session for a user that does not exist answers `undefined`) must hold either way and is not part of the go/no-go. The opt-in `PrincipalResolverWithUserFactsLive` is outside the rule (a separate pin documents it).

Disclosure: the same research spike observed `undefined` under the default resolver. This rule is written without regard to that prediction.

## Outcomes

Appended after the measurements; nothing above this heading changes.

### BASE-02 outcome

**Result: red on both cases.** LIVE-01/03 start for every child kind LIVE-01 lists.

A pre-phase research spike predicted this outcome (08-RESEARCH.md, Spike result); the rule above was committed before the committed test ran.

#### Environment

- Container `awthaq-p8-pg`, image Debian `postgres:16`; version line from 08-BASELINE.md: `PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on aarch64-unknown-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit`.
- URL `postgres://postgres:pw@localhost:55434/awthaq` (a throwaway local credential), passed explicitly on each command; `docker port awthaq-p8-pg 5432` printed `0.0.0.0:55434` before each Postgres run.
- Test file `packages/organization/test/OrganizationLiveGate.sql.test.ts`, one `describe.skipIf` (no URL: skipped), two cases, a distinct per-case schema (`organization_LiveGate_member`, `organization_LiveGate_team`), `{ timeout: 30_000 }` each. No `packages/*/src` file changed (`git diff --quiet 28324954 -- 'packages/*/src'` exits 0).

#### Commands

Unwrapped measurement (both cases plain `it.effect`, the instrument as committed apart from the modifier):

```text
npx tsc -b tsconfig.json
AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55434/awthaq npx vitest run packages/organization/test/OrganizationLiveGate.sql.test.ts
```

The member case was first measured alone (log `base02-member-unwrapped.log`), then both together (`base02-team-unwrapped.log`). Both runs exited 1 with a `deepStrictEqual` failure, not a timeout, not a `TypeError`/`ReferenceError`, and not `OrganizationNotFound` raised before the hook, so the instrument reached the hook and the result counts under the measurement-validity clause. Held form, run twice in a row on the same container (`base02-run1.log`, `base02-run2.log`): identical summary both times, `Test Files 1 passed (1)`, `Tests 2 expected fail (2)`, exit 0. Without the URL: `Test Files 1 skipped (1)`, `Tests 2 skipped (2)`.

The committed file equals the measured file once `it.effect.fails(` is read as `it.effect(` (checked with `diff <(sed 's/it\.effect\.fails(/it.effect(/' FILE) MEASURED`, no output).

#### Unwrapped assertion diff, member-create

Received value, as printed by the unwrapped run: `{ create: 'ok', deleted: 'ok', childRows: 1, orgRows: 0 }`.

```text
- Expected
+ Received

  {
-   "childRows": 0,
-   "create": "OrganizationNotFound",
+   "childRows": 1,
+   "create": "ok",
    "deleted": "ok",
    "orgRows": 0,
  }
```

#### Unwrapped assertion diff, team-create

Received value, as printed by the unwrapped run: `{ create: 'ok', deleted: 'ok', childRows: 1, orgRows: 0 }`.

```text
- Expected
+ Received

  {
-   "childRows": 0,
-   "create": "OrganizationNotFound",
+   "childRows": 1,
+   "create": "ok",
    "deleted": "ok",
    "orgRows": 0,
  }
```

#### Two consecutive runs (idempotency)

| Run | Log | Summary |
|-----|-----|---------|
| 1 | `base02-run1.log` | Test Files 1 passed (1); Tests 2 expected fail (2) |
| 2 | `base02-run2.log` | Test Files 1 passed (1); Tests 2 expected fail (2) |

#### Classification under the unedited rule

| Case | `create` | `deleted` | `childRows` | `orgRows` | Class | Deciding field |
|------|----------|-----------|-------------|-----------|-------|----------------|
| member-create | `ok` | `ok` | 1 | 0 | **red** | `create` is `"ok"` for a deleted organization, and `childRows` is above 0: a member row exists whose organization row is gone |
| team-create | `ok` | `ok` | 1 | 0 | **red** | `create` is `"ok"` for a deleted organization, and `childRows` is above 0: a team row exists whose organization row is gone |

No `StoreUnavailable`, no deadlock and no `defect` surfaced: the orphan is the whole failure. Decision consequence, in the rule's words: either case red starts LIVE-01/03 for every child kind LIVE-01 lists. Both cases are red, so Phase 11 keeps its main scope (LIVE-01/03); it does not shrink to LIVE-02 alone.

Both cases are held with `it.effect.fails` and a comment naming LIVE-03, which flips each to `it.effect` in the same commit as the gate.

#### Hand-off to Phase 11

- The hook-gap test stays valid once the gate lands: the create parks before taking the shared gate, the delete commits, the create then takes the gate, re-checks and refuses with `OrganizationNotFound`.
- LIVE-03 also needs the opposite interleaving (delete holding the gate exclusively while the create waits on it). That needs a lock-waiter helper. The existing `waitForAdvisoryWaiter` is file-local in `packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts` and `packages/scim/test/ScimConnectionGate.sql.test.ts`, not exported by `@awthaq/test` (08-CONTEXT.md says it is), so Phase 11 moves it into `@awthaq/test` or copies it.
- A SQLite twin of this race is a Phase 11 item: the orphan needs no Postgres feature (the gap is in module code; the research spike saw red on memory and SQLite too), and LIVE-01 keeps the re-check on SQLite.
- Evidence that the delete takes no gate and no per-store advisory lock: `OrganizationDirectory.ts` delete path (`requireActive`, the deletion checks and veto, then one `sqlTransaction.withTransaction` running the five table deletes, the registered contributions, then `orgs.delete`); it takes the domain-claim lock only inside `releaseAllForOrganization`. The stores' inserts (`MembershipRecords.create`, `TeamRecords.createTeam`) take their own `organization_*:org:<id>` lock and never read the organization row, and no foreign key exists to refuse the insert (ADR-EA-004/041).
- Team-member add vs delete is a further reasoned, unmeasured candidate (research A4): the add inserts a team-membership row then updates the team row's member count, while delete removes memberships first, then teams, an opposite lock order and a deadlock or `StoreUnavailable` candidate that LIVE-03's "zero `StoreUnavailable`" would catch.

### BASE-03 outcome

**Result: red.** `getSession` resolves `undefined` under the default `Credentials.PrincipalResolverLive` when every `Users` read fails with `StoreUnavailable`. RES-01 lands in Phase 14.

A pre-phase research spike predicted this outcome (08-RESEARCH.md, BASE-03 spike table); the rule above was committed before the test ran.

#### Command

Unwrapped measurement (the outage case as plain `it`, the instrument as committed apart from the `it.fails` modifier, its comment, and a later generic on the `outageLayer` helper that does not touch the case; log `base03-unwrapped.log`, copy `Session.unwrapped.ts`):

```text
npx tsc -b tsconfig.json
npx vitest run packages/web/test/Session.test.ts
```

The run exited 1 with a `deepStrictEqual` failure, not a type error, not a runtime build failure and not a timeout, so the instrument reached `getSession` and the result counts. The other 13 tests passed.

#### Unwrapped assertion diff

```text
AssertionError: expected { resolved: undefined } to deeply equal { rejected: 'StoreUnavailable' }

- Expected
+ Received

  {
-   "rejected": "StoreUnavailable",
+   "resolved": undefined,
  }
```

Held form: `Test Files 1 passed (1)`, `Tests 15 passed | 1 expected fail (16)`, exit 0.

#### Classification under the unedited rule

`getSession` resolved `undefined` (not a `StoreUnavailable` rejection): **red**. Consequence, in the rule's words: red lands RES-01 in Phase 14.

#### Code pointer

`packages/web/src/Session.ts:110`: `users.findById(session.userId).pipe(Effect.option)` turns `UserNotFound` and `StoreUnavailable` alike into `None`; the later `Option.isNone(user)` branch then returns `undefined`. The header comment of `resolveCookies` says a `StoreUnavailable` "is not caught and propagates as a rejection"; the code does not do that for this read.

#### Resolver note

The default `PrincipalResolverLive` (the production default in `AuthHost`/`AuthHttp`) reads nothing from `Users`, so only the `Effect.option` read in `Session.ts` touches the outage. The opt-in `PrincipalResolverWithUserFactsLive` reads `Users` and already rejects with `StoreUnavailable` under the same outage (pinned: "under PrincipalResolverWithUserFactsLive the same outage already rejects (its base resolver reads Users)"), so the red depends on the composed resolver.

#### Companion result

"a valid session for a user that does not exist still answers undefined" passes with a real memory `Users` and no user row: `{ resolved: undefined }`. It holds before and after RES-01.

#### Hand-off to Phase 14

The outage case is held with `it.fails` and a comment naming RES-01 ("RES-01 turns this green: flip it.fails to it in the same commit as the fix"). It is RES-01's acceptance test: the fix must separate `UserNotFound` (still `undefined`) from `StoreUnavailable` (propagates), keeping the companion green.
