---
phase: 10-domainclaims-as-the-only-email-domain-index
fixed_at: 2026-12-02T00:00:00Z
review_path: .planning/phases/10-domainclaims-as-the-only-email-domain-index/10-REVIEW.md
iteration: 3
findings_in_scope: 0
fixed: 0
skipped: 0
status: all_fixed
---

# Phase 10: Code Review Fix Report

**Fixed at:** 2026-12-02
**Source review:** .planning/phases/10-domainclaims-as-the-only-email-domain-index/10-REVIEW.md
**Iteration:** 2

**Summary:**
- Findings in scope: 1 (WR-01; IN-01..IN-04 are out of scope under `critical_warning`, and IN-01/IN-02 are necessity findings)
- Fixed: 1
- Skipped: 0

## Fixed Issues

### WR-01: A real OIDC upgrade refuses an orphan stored domain, while the changeset says it is dropped and SAML drops it silently

**Files modified:** `packages/organization/src/OrganizationMigrations.ts`, `packages/saml/src/Saml.ts`, `packages/organization/test/OrganizationDomainClaimMigration.test.ts`, `packages/saml/test/SamlDomainClaimMigration.test.ts`, `.changeset/drop-organization-oauth-connection-domain.md`, `.changeset/drop-saml-connection-domain.md`, `spec/traceability.md`
**Commit:** fcc506b5
**Status:** fixed (message and documentation change; the migration's accept/refuse behaviour is unchanged, so no human logic check is needed beyond reading the new wording)

**Applied fix:** The review's suggested DELETE was NOT applied, by orchestrator decision (the phase's standing migration rule: a migration fails and names what it found; nothing is deleted automatically; the operator decides). Instead the refusal was made truthful.
- Both drop migrations (OIDC in `OrganizationMigrations.ts`, SAML in `Saml.ts`) now LEFT JOIN the connection table in the `extra` select. A claim with no stored domain is labelled `claim whose connection is gone` when its connection row is absent (an orphan that routes nowhere), and `claim without a stored domain` when the connection exists. The refusal condition is unchanged: the OIDC drop still fails closed on the orphan.
- The error text no longer says the drop "would change these routes" for every row. It now says "no claim" and "claim without a stored domain" would change a route, that "claim whose connection is gone" routes nowhere, that nothing was changed, names the remedy (delete the orphan claim and its `organization_domain_owner` row once no claim is left for the domain), and adds "Run this migration before the new code serves writes".
- `.changeset/drop-organization-oauth-connection-domain.md`: removed the false "is dropped with the table" sentence. It now explains the two labels, the operator remedy for each (recreate the stored row for a live connection; delete an orphan claim), why the OIDC drop refuses an orphan (the shipped backfill claimed it), and the migrate-before-new-writes ordering note.
- `.changeset/drop-saml-connection-domain.md`: same labels, remedy and ordering note, and says plainly that a SAML stored domain row whose connection is gone never routed, never got a claim (the SAML backfill JOINs the connection) and is discarded with the table.
- `spec/traceability.md`: one-phrase update to the offender list for the migration test row.
- Files formatted with `oxfmt`.

**Test assertions changed (wording only, not weakened):** three assertions pinned the old label `claim without a stored domain` for claims whose connection row does not exist. Each now asserts the same offender line with the accurate label `claim whose connection is gone`:
- `OrganizationDomainClaimMigration.test.ts`: `ghost.example -> c-ghost` and `orphan.example -> c-gone` (the real-upgrade orphan case).
- `SamlDomainClaimMigration.test.ts`: `ghost.example -> s-ghost`.
- Added one test in `OrganizationDomainClaimMigration.test.ts` that asserts both labels in one failure (a live connection's claim stays `claim without a stored domain`), plus the remedy text and the ordering sentence, and that the table is still present afterwards.
- No pin file from the do-not-edit list was touched (`SamlDomainClaimMigration.test.ts` is not `SamlDomainClaims.test.ts`).

## Verification

Run in the main checkout (`workflow.use_worktrees` is false, so no worktree was created).
- `npx tsc -b tsconfig.json`: clean.
- `npx tsc -p tsconfig.test.json`: 0 errors (only pre-existing warnings in `features/step-definitions/TestingHarnessSteps.ts`).
- `npx vitest run packages/organization packages/saml packages/scim`: 78 test files passed, 4 skipped; 1656 tests passed, 13 skipped; 0 failed.
- Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`): `OrganizationDomainClaimMigration.test.ts` 14 passed; `SamlDomainClaimMigration.test.ts` 11 passed.
- `oxfmt --check` on the four changed source and test files: clean.

---

_Fixed: 2026-12-02_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 2_

## Iteration 3 (orchestrator)

The iteration-3 re-review (`10-REVIEW.md`) returned 0 critical and 0 warning, with 5 info findings (IN-01..IN-05, two of them necessity). Nothing is left in the `critical_warning` fix scope, so no fixer pass ran. Fixes across the loop: `40c514cd` (iteration 1, WR-01), `52e6eb7c` (iteration 1, WR-02), `0e638dfc` (iteration 1, WR-03), `fcc506b5` (iteration 2, WR-01). The info findings stay in `10-REVIEW.md` and are recorded in `10-REVIEW-DISPOSITION.md`.
