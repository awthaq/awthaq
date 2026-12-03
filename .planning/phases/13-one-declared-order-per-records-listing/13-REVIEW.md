---
phase: 13-one-declared-order-per-records-listing
reviewed: 2026-12-03T05:45:00Z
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
  warning: 0
  info: 3
  total: 3
  necessity: 0
status: issues_found
---

# Phase 13: Code Review Report

**Reviewed:** 2026-12-03T05:45:00Z
**Depth:** standard
**Files Reviewed:** 54
**Status:** issues_found (info only)

## Summary

Iteration 3 of 3. This pass reviewed `git diff d5f5928e..HEAD` in full (8 files: `contract.ts`, the unit file, `Listings.ts`, the four collation suites, the docs paragraph) plus the surrounding `orderCase`. No warning or critical finding remains. Verified by execution: `RecordsContract.list.test.ts` and the `Contract.test.ts` of api-key, jwt, device-authorization and passkey pass on memory and SQLite (343 tests). I did not run Postgres.

**WR-01 (pages bound) is fixed.** `PAGES_BOUND` is 3 s, below the 5 s `testTimeout` that every `packages/*/vitest.config.ts` uses when `AWTHAQ_POSTGRES_URL` is unset (60 s with it). The named refusal can now fire before vitest ends the case. The walk loop runs the limits in order and the case fails on the first that hangs, so the worst case stays near 3 s plus the earlier, millisecond-scale walks. The injected `pagesBound` parameter is unchanged, so the unit test still covers the mechanism.

**WR-02 (guard skips collation keys) is fixed and correct.** I traced the guard (`contract.ts:189-211`) on all four listings against their declarations:
- `groups` is in ascending order of the leading keys, and `listing` reverses it for a descending grouping, as the expectation and the contiguity loop below it do. Same orientation, so no side or direction mix-up.
- Ascending last key: the guard asks `before(later, name)`, true when a later group's name would sort ahead of an earlier group's under a name-only order. Descending: `before(name, later)`. Both are right. One inversion is enough, because the name-only sequence then places that later name ahead of the earlier one and so differs from the declared order, which the contiguity check would catch.
- ApiKeyClient and SigningKey (`createdAt desc`, `clientId`/`kid desc`): listing is `[A-later, tied]`, and `before("A-later", "key-1")` is true. DeviceClient and Passkey (both `asc`): listing is `[tied, A-later]`, and `before("A-later", "key-1")` is true. `A-later` sorts below every tied name in code-unit order (`A` 0x41 below `K` 0x4B and `k` 0x6B) and in en_US order (`a` before `k`), so the guard holds on all three backends.
- Not vacuous: the guard applies whenever `groups.length > 1`, and a collation last key with `groups.length < 2` is already refused at `contract.ts:165-168`. The `||=` short-circuits only after an inversion is found, so a missing inversion cannot be skipped. The backend `before` is the same SQL comparison the `ORDER BY` collation uses (`CAST(? AS TEXT) <`, default collation, no `COLLATE`), so it is not a stand-in comparator.
- The two new unit tests exercise both directions in both outcomes (refusal text, then pass-through to the next refusal `does not hold exactly the arranged rows`). I re-derived each by hand and all four match the guard.
- The rename lost no case name: the generated name depends on the order's columns and directions, not on row names. `grep key2` finds only the BASE-06 probe strings (`KeysetOrder.test.ts`, `RecordsContract.list.test.ts:316-318`), which are deliberately unchanged. `A-later` stays in the same tie/later position (same `createdAt`, and the `TestClock.adjust` order in SigningKey and Passkey is unchanged), and the other-owner / other-user rows are untouched. Only these four listings declare a `collation` key (`grep '"collation"'` over the `src` trees), so no suite is left without the guard.
- The docs paragraph (`plugin-authoring.md:282`) is accurate: for both a descending listing (later row first) and an ascending one (later row last), the guard needs the later row's name to sort below the tied names.

## Info

### IN-01: The "a collation key must be last" invariant is enforced only by the test runner (carried over)

**File:** `packages/ports/src/Keyset.ts:61-114`, `packages/test/src/internal/contract.ts:161-162`
**Issue:** `Keyset.key`, `Keyset.sorted`, `KeysetSql.orderBy` and `KeysetSql.make` accept `text: "collation"` on any key and on any `Declaration`. Only `orderCase` refuses a collation key that is not last, and only for a `list` verdict. A paged `Declaration` with a collation key would make memory (code-unit comparison) and the SQL row-value seek (backend collation) disagree. No declaration in this phase does this.
**Fix:** Refuse it where the declaration is built (a `KeysetSql.make` guard beside the mixed-direction guard), or state in the `Keyset.Text` doc that `collation` is for unpaged, last keys only.

### IN-02: `describe` in `contract.ts` reads like the test-framework function (carried over)

**File:** `packages/test/src/internal/contract.ts:99`
**Issue:** The module-level `describe` (the `column direction` label formatter) shadows the name readers associate with vitest's `describe`, which the sibling `RecordsContract.ts` uses heavily. Correct, only misleading.
**Fix:** Rename it `describeOrder`.

### IN-03: The collation guard runs after the first `listed` read, and its refusal prints a meaningless expected/listed pair

**File:** `packages/test/src/internal/contract.ts:188-211`
**Issue:** The canonical id-only guard (`:179-187`) refuses before the listing is read, a pure arrangement check. The collation guard needs `before` (a backend query), so it sits after `const once = yield* listed`. Behaviour is correct, but a weak arrangement is now reported only after a read, and an operation that fails at that read masks the arrangement refusal. Its refusal also passes `expected` and `[]` as the expected/listed pair, so the message ends `listed []` as if the listing were empty, as the other pre-read refusals do. Cosmetic.
**Fix:** Optional. Move `const once = yield* listed` below the guard (the guard uses only `groups`, `names` and `before`), so both guards precede the read.

---

_Reviewed: 2026-12-03T05:45:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
