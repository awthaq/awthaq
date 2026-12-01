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
