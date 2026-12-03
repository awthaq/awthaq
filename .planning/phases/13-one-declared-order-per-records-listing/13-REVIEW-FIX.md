---
phase: 13-one-declared-order-per-records-listing
fixed_at: 2026-12-03T05:20:00Z
review_path: .planning/phases/13-one-declared-order-per-records-listing/13-REVIEW.md
iteration: 2
findings_in_scope: 2
fixed: 2
skipped: 0
status: all_fixed
---

# Phase 13: Code Review Fix Report

**Fixed at:** 2026-12-03T05:20:00Z
**Source review:** .planning/phases/13-one-declared-order-per-records-listing/13-REVIEW.md
**Iteration:** 2

**Summary:**
- Findings in scope: 2 (WR-01, WR-02; IN-03 folded into the WR-02 commit)
- Fixed: 2
- Skipped: 0

Edits and commits ran in the main checkout (`workflow.use_worktrees` is `false`). Verification ran in the main checkout.

## Fixed Issues

### WR-01: `PAGES_BOUND` (10 s) is longer than the default test timeout (5 s)

**Files modified:** `packages/test/src/internal/contract.ts`
**Commit:** 23c9f66c
**Applied fix:** `PAGES_BOUND` is now `"3 seconds"`, with a doc comment saying why it must stay below vitest's default 5 s `testTimeout`. The optional `pagesBound` parameter the unit test uses is unchanged.
**Slowest Postgres walk:** measured with a temporary timer around each `pages(limit)` walk (reverted with `git checkout`, never committed) over the admin, organization, scim, webhooks, api-key, jwt, device-authorization, passkey, saml, roles and two-factor `Contract.test.ts` files plus `RecordsContract.list.test.ts`: 21 walks, slowest 16 ms (`page`, limit 2), next 14 ms, the rest 9 ms or less. The 3 s bound is about 190 times the slowest walk.

### WR-02: The id-only guard skips collation keys

**Files modified:** `packages/test/src/internal/contract.ts`, `packages/test/test/RecordsContract.list.test.ts`, `packages/test/test/support/Listings.ts`, `packages/api-key/test/contract/ApiKeyClientRecords.ts`, `packages/jwt/test/contract/SigningKeyRecords.ts`, `packages/device-authorization/test/contract/DeviceClientRecords.ts`, `packages/passkey/test/contract/PasskeyCredentials.ts`, `docs/plugin-authoring.md` (IN-03)
**Commit:** 49bb9c5a
**Status note:** a logic change to a test guard; the mutation run below is its proof, but a human may want to read the guard once.
**Applied fix:**
- `orderCase`, collation branch: after `before` is obtained, the guard walks the groups in listing order and refuses (`the arrangement cannot tell the leading keys from the collation order ...`) unless some name of an earlier group is passed by a later group's name under the backend's own `before` (mirrored for a descending last key). It applies only when there is more than one group.
- The later row of the four collation suites, and of the `byName` fixture in `packages/test/test/support/Listings.ts` (which Postgres also refused: `key2` sorts above the tied names under `en_US`), is renamed from `key2` to `A-later`. The BASE-06 tied strings are unchanged. `A-later` sorts below every tied name in code-unit order (`A` 0x41 below `K` 0x4B) and in en_US order (`a` before `k`); the Postgres run passes all five files.
- Unit tests: "collation names whose order is the groups' order, so a name-only order would pass" (ascending and descending refusal) and "collation names with one inversion pass the guard" (both directions).
- IN-03: `docs/plugin-authoring.md` now says `arrange` writes the tied rows at one instant and the later rows at another, gives the minted-id recipe (create the later row first at `TestClock.adjust`, `TestClock.setTime` back, see `NoteRecords.ts`), and notes the collation counterpart.
- Case names kept: `13-cases-kept.sh` prints `kept` for the four suites.

**Mutation proof (not committed, restored with `git checkout -- packages/api-key/src/ApiKeyClientRecords.ts`):** `ORDER BY ${KeysetSql.orderBy(apiKeyClientOrder)(sql)}` replaced by `ORDER BY "clientId" DESC` in `ApiKeyClientRecords.ts` `listByOwner`. On Postgres the generated case fails:

```
awthaq/api-key/records/ApiKeyClientRecords (sql) listByOwner [list]: the declared order (createdAt desc, clientId desc) on tied rows: AssertionError: listByOwner [list]: a tie group is not contiguous in its place; expected [A-later], listed [key10]
```

(1 failed, 78 passed in `packages/api-key/test/Contract.test.ts`.)

## Gates

- `npx tsc -b tsconfig.json` and `npx tsc -p tsconfig.test.json`: 0 errors (existing warnings only). `oxfmt --check` clean on the touched files.
- `env -u AWTHAQ_POSTGRES_URL pnpm test`: 7001 passed | 2 expected fail | 54 skipped (6999 before; +2 unit tests). The StoreContract SQLite `:memory:` case did not time out.
- `env -u AWTHAQ_POSTGRES_URL pnpm test:bdd`: 1587 passed | 45 skipped.
- `pnpm check:error-tags`: 165/137. `pnpm circular`: exit 0. `pnpm knip`: only `Unused files (165)`.
- Postgres (`AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`): api-key, jwt, device-authorization, passkey `Contract.test.ts` and `RecordsContract.list.test.ts`: 346 passed | 1 skipped. A first run failed 3 tests of `RecordsContract.list.test.ts` because the `byName` fixture still used `key2`; fixed in the same commit. No `awthaq-test-pg-*` container left; `dawa-*` containers untouched.

## Notes for the caller

- Spec and the v1.0 follow-up: nothing under `spec/`, `docs/` (besides the recipe), the roadmap or the changeset mentions `key2`, `key_1` or `KEY1`, so nothing there changed. The recorded BASE-06 `kid` order evidence in `13-08-SUMMARY.md` (six strings including `key2`, two orders per backend) stays true as a probe of those six strings; the suites now arrange five of them plus `A-later`. The summaries `13-03`, `13-08` and `13-09` describe the old arrangement ("`key2` a millisecond later"); they were not edited.
- The `RecordsContract.list.test.ts` SQLite probe case still checks the six BASE-06 strings including `key2` and is unchanged.
- IN-01, IN-02 and IN-04 (info) are out of scope and untouched.

---

_Fixed: 2026-12-03T05:20:00Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 2_
