---
phase: 13-one-declared-order-per-records-listing
reviewed: 2026-12-03T00:00:00Z
depth: standard
files_reviewed: 54
files_reviewed_list:
  - .changeset/declared-listing-order.md
  - docs/plugin-authoring.md
  - examples/plugin-template/src/Template.ts
  - examples/plugin-template/test/contract/NoteRecords.ts
  - packages/admin/src/ImpersonationRecords.ts
  - packages/admin/test/contract/ImpersonationRecords.ts
  - packages/api-key/src/ApiKeyClientRecords.ts
  - packages/api-key/src/ApiKeyRecords.ts
  - packages/api-key/test/contract/ApiKeyClientRecords.ts
  - packages/api-key/test/contract/ApiKeyRecords.ts
  - packages/device-authorization/src/DeviceClientRecords.ts
  - packages/device-authorization/src/DeviceGrantRecords.ts
  - packages/device-authorization/test/contract/DeviceClientRecords.ts
  - packages/device-authorization/test/contract/DeviceGrantRecords.ts
  - packages/jwt/src/SigningKeyRecords.ts
  - packages/jwt/test/contract/SigningKeyRecords.ts
  - packages/organization/src/ConnectionRecords.ts
  - packages/organization/src/InvitationRecords.ts
  - packages/organization/src/MembershipRecords.ts
  - packages/organization/src/OrgRoleRecords.ts
  - packages/organization/src/OrganizationRecords.ts
  - packages/organization/src/TeamRecords.ts
  - packages/organization/test/contract/ConnectionRecords.ts
  - packages/organization/test/contract/DomainClaims.ts
  - packages/organization/test/contract/InvitationRecords.ts
  - packages/organization/test/contract/MembershipRecords.ts
  - packages/organization/test/contract/OrgRoleRecords.ts
  - packages/organization/test/contract/OrganizationRecords.ts
  - packages/organization/test/contract/TeamRecords.ts
  - packages/passkey/src/PasskeyCredentials.ts
  - packages/passkey/test/contract/PasskeyCredentials.ts
  - packages/ports/src/Keyset.ts
  - packages/ports/src/UserStore.ts
  - packages/ports/test/Keyset.test.ts
  - packages/ports/test/Keyset.types.test.ts
  - packages/ports/test/KeysetOrder.test.ts
  - packages/ports/test/KeysetOrder.types.test.ts
  - packages/roles/test/contract/RoleAssignments.ts
  - packages/saml/src/SamlRecords.ts
  - packages/saml/test/contract/SamlRecords.ts
  - packages/scim/src/ScimRecords.ts
  - packages/scim/test/contract/ScimRecords.ts
  - packages/sql/src/KeysetSql.ts
  - packages/sql/test/KeysetSql.test.ts
  - packages/sql/test/KeysetSqlOrder.test.ts
  - packages/test/README.md
  - packages/test/src/RecordsContract.ts
  - packages/test/src/internal/contract.ts
  - packages/test/test/RecordsContract.list.test.ts
  - packages/test/test/RecordsContract.list.types.test.ts
  - packages/test/test/support/Listings.ts
  - packages/two-factor/test/contract/TwoFactorRecoveryCodes.ts
  - packages/webhooks/src/WebhookRecords.ts
  - packages/webhooks/test/contract/WebhookRecords.ts
findings:
  critical: 0
  warning: 3
  info: 2
  total: 5
  necessity: 0
status: issues_found
---

# Phase 13: Code Review Report

**Reviewed:** 2026-12-03T00:00:00Z
**Depth:** standard
**Files Reviewed:** 54
**Status:** issues_found

## Summary

I read every `src` file in the diff (`Keyset.ts`, `KeysetSql.ts`, `contract.ts`, `RecordsContract.ts`, all the `*Records.ts` adapters) and, for the suites, the phase diff plus the arrangements. No structural-findings block was supplied. The necessity rubric was read; I found no necessity finding (see the note on `findCurrent` below).

The production code is sound. Each listing's memory adapter and SQL adapter derive from one exported constant. The WHERE/tenant predicate, the derived ORDER BY and any LIMIT/OFFSET sit in the same statement in every adapter I traced (Membership, SCIM `list`, Webhooks `listDeliveries`, the Template, Teams, Invitations). `KeysetSql.orderBy` escapes each column through `sql(...)`, and the escaper splits on dots (`effect/.../Statement.js:545`), so `t.createdAt` and `c.depth` render as `"t"."createdAt"` and `"c"."depth"`. `Keyset.reverse`, `Keyset.window` and the `desc` `against` comparator are correct. `findCurrent` deriving from `signingKeyOrder` is harmless: at most one row has `rotatedAt IS NULL`, so the ORDER BY there is moot. SAML `sessionOrder`'s premise holds: `saveSession` is fed only `context.sessionId` from `Sessions.issue`, which mints it with `random.uuidV7()` (`Saml.ts:1133`, `Sessions.ts:688`), and the legacy bridge mints a fresh session.

My concerns are with the verification harness the phase relies on. The generated `list` case can pass vacuously against exactly the regressions the phase exists to prevent, and the five-mutation proof did not exercise those shapes. Details follow.

## Warnings

### WR-01: The generated order case cannot detect a missing ORDER BY or id tie-break on SQL for listings whose arranged rows get minted ids

**File:** `packages/test/src/internal/contract.ts:158-193` (the exact-order branch), with the arrangements at, for example, `packages/organization/test/contract/InvitationRecords.ts:56-77`, `MembershipRecords.ts:285-302` and `:393-412`, `OrgRoleRecords.ts:226`, `OrganizationRecords.ts:303` and `:511`, `TeamRecords.ts:306-315`, and `examples/plugin-template/test/contract/NoteRecords.ts:87`.
**Issue:** The case derives the expected order from the arranged groups and compares one `listed` read. For the ascending listings whose rows are created through the service (`create`/`createTeam` mint the id with `random.uuidV7()`), the expected order is also the insertion order. `SecureRandom.uuidV7` reads the clock (`TestClock`) and uses a monotonic generator (`effect/dist/crypto/SecureRandom.js:128,145`, `Uuid.makeV7Monotonic`), so two ids minted in the same millisecond still increase with insertion. The tied pair therefore goes in as id1 then id2, and the later row goes in last. A SQL adapter whose `ORDER BY` is missing, or that keeps only `createdAt`, returns rows in storage order. That equals the expected order on SQLite, and normally on Postgres for an unmodified heap.

The "tied pair goes in by descending id, so insertion order cannot pass" comment holds only for suites that supply their own ids (SAML, SCIM, Webhooks, DeviceGrant, ApiKeyRecords, Connection). It does not hold for the minted-id suites above. This includes seven of the nine listings that had no order before this phase (invitations by organization, email and inviter; roles; memberships by user; teams by user; team members), which are the listings where "no ORDER BY at all" was the original defect. Descending listings (`Impersonation list`, whose insertion order fails a descending tie) and the collation suites are not affected. None of the five mutations in `13-10-SUMMARY.md` covered this shape: (a) to (d) invert a tie direction on caller-id suites or the closure CTE, and (e) reverses a memory kid.
**Fix:** Make insertion order differ from the declared order wherever the store allows it. Options:
- Where the records API accepts a caller id (`createTeam({ id })`, Membership/Invitation `create` if it can take one), pass ids in descending order, as the caller-id suites do.
- For purely minted ids, create the `later` row first at `TestClock.adjust` plus 1 ms, then rewind the clock (`TestClock.setTime`) and create the tied pair. The tied ids are then greater than the later row's id, which is the anti-correlated arrangement WR-02 asks for.
- Add a mutation that deletes the ORDER BY of one minted-id ascending listing (`InvitationRecords.listByOrganization`) to the proof log, and confirm it fails on SQLite.

### WR-02: The leading key (createdAt / startedAt) is not distinguishable from an id-only order in most arrangements, and the deleted pins were stronger

**File:** `packages/test/src/internal/contract.ts:147-157` (no guard on the correlation of group order and name order); arrangements at `packages/saml/test/contract/SamlRecords.ts:336-346`, `:574-585`, `:681-691`; `packages/api-key/test/contract/ApiKeyRecords.ts:131-147`; `packages/organization/test/contract/ConnectionRecords.ts:179-186`; `packages/device-authorization/test/contract/DeviceGrantRecords.ts:433-447`; `packages/scim/test/contract/ScimRecords.ts:253-260`, `:533-545`, `:689-697`; `packages/webhooks/test/contract/WebhookRecords.ts:510-517`, `:546-555`, `:1300-1307`.
**Issue:** In these arrangements the later (or, for desc, earlier) group's names sort the same way as the group order. Example: `sessionOrder` has groups `[[uuid(1), uuid(2)], [uuid(3)]]`; `spKeyOrder` (desc) has `[[uuid(1)], [uuid(2), uuid(3)]]`. An adapter that orders by the text key alone (`ORDER BY "sessionId"`, or `ORDER BY id DESC` for SP keys) produces the expected sequence, so removing `createdAt` from a declaration, or reversing its direction, passes. The retained hand cases do not catch it either: `listSpKeys` expects `["k2","k1"]`, which is the id-descending order as well. The pre-phase `RecordOrderPins.test.ts` did prove the leading key: `X = ...09` was created first with the highest id, and the expected orders were `[X, A, B, C]` and `[C, B, A, X]`. Deleting those pins after "the generated cases assert the same orders" therefore lost that assertion for the SAML connections and SP keys. The collation suites (`kid`, `clientId`, credential ids) and the Team descendants arrangement (depth beats time, `TeamRecords.ts:306-315`) do prove their leading key, so the coverage is uneven rather than absent.
**Fix:** Add a runner guard in `orderCase`. When the last key is canonical text and there are two or more groups, require at least one inversion: some name in an earlier group (in declared order) sorts after some name in a later group by code unit (mirrored for descending grouping), otherwise refuse with "the arrangement cannot tell the leading keys from the id order". Then re-arrange the caller-id suites, for example `groups: [[uuid(3), uuid(4)], [uuid(1)]]` with the `later` row holding the smallest id. Add a unit test in `RecordsContract.list.test.ts` for the refusal.

### WR-03: The `pages` walks are unbounded, so a faulty adapter hangs the suite instead of failing it

**File:** `packages/organization/test/contract/MembershipRecords.ts:306-315`, `packages/scim/test/contract/ScimRecords.ts:548-558`, `packages/organization/test/contract/OrganizationRecords.ts:308-318`, `packages/admin/test/contract/ImpersonationRecords.ts:55-71` (`walk`) and `:493`, `packages/webhooks/test/contract/WebhookRecords.ts:1203-1214`.
**Issue:** The generated case calls `pages(limit)` for every limit from 1 to the number of names (`contract.ts:197-203`). Each helper loops with only a data-driven exit: the Membership and SCIM helpers until an empty page, Organization and Impersonation until `nextCursor` is `None`, Webhooks until a short page. An adapter that ignores `OFFSET` (the Membership and SCIM helpers then see the same non-empty page for ever) or that returns a cursor that does not advance (Organization, Impersonation) never leaves the loop and keeps appending to `seen`. The runner (`RecordsContract.ts:309-318`) runs cases with `Effect.runPromise` and has no interruption on timeout. A vitest timeout reports the test as failed while the fiber keeps spinning and allocating in the background, so one broken adapter can degrade every later case in the same worker. This is exactly the failure class the `pages` walk was added to catch.
**Fix:** Bound the walk. Either each helper stops after `names.length + 1` iterations and returns what it has, so the comparison fails, or the runner wraps the call: `yield* pages(limit).pipe(Effect.timeoutOrElse({ duration: "10 seconds", orElse: () => refuse(\`pages of ${limit} did not terminate\`, once, []) }))`. The runner-level bound fixes all five helpers at once.

## Info

### IN-01: The "a collation key must be last" invariant is enforced only by the test runner

**File:** `packages/ports/src/Keyset.ts:61-114`, `packages/test/src/internal/contract.ts:145-146`.
**Issue:** `Keyset.key`, `Keyset.sorted`, `KeysetSql.orderBy` and `KeysetSql.make` accept `text: "collation"` on any key and on any `Declaration`. Only `orderCase` refuses a collation key that is not last, and only for a `list` verdict. A paged `Declaration` with a collation key would make the memory `window` (code-unit `against`) and the SQL row-value seek (backend collation) disagree across backends, and nothing at declaration time prevents it. No declaration in this phase does this, so no bug exists today.
**Fix:** Either refuse it where the declaration is built (a `KeysetSql.make` guard next to the mixed-direction guard, and a note on `Declaration`), or state in the `Keyset.Text` doc that `collation` is for unpaged, last keys only.

### IN-02: `describe` in `contract.ts` reads like the test-framework function

**File:** `packages/test/src/internal/contract.ts:98`.
**Issue:** The module-level `describe` (the `column direction` label formatter) shadows the name every reader associates with `framework.describe`/vitest `describe`, which the sibling `RecordsContract.ts` uses heavily. It is correct, only misleading.
**Fix:** Rename it to `describeOrder`.

---

_Reviewed: 2026-12-03T00:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
