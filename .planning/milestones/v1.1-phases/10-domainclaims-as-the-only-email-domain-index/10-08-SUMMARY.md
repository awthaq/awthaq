---
phase: 10-domainclaims-as-the-only-email-domain-index
plan: 08
subsystem: spec
tags: [spec, adr, traceability, phase-close, domain-claims]

requires:
  - phase: 10-domainclaims-as-the-only-email-domain-index
    provides: "plans 10-01..10-07: one claim index, lifecycle read side, discovery through routes, records without domains, both per-protocol tables dropped"
provides:
  - "BEH-EA-317/318 rev 1.16, ADR-EA-023 rev 1.6, ADR-EA-040 rev 1.4, models 09-sso 1.4 and 10-saml 1.3, traceability rev 1.99 describing the end state"
  - "phase-close gate table against the Phase 9 close and one full local Postgres run"
affects: [verify-work for phase 10]

actuals:
  tokens: 9000
  tasks: 2
  commits: 2
plan_head_before: 365754c101b0aa255b11af69171d99339d643dd7
plan_head_after: 488900bbdb291e3650e9cc4a80bc6b23b03b3d4b

key-files:
  created: []
  modified:
    - spec/behaviors/29-saml-sp.md
    - spec/decisions/023-enterprise-federation-packages.md
    - spec/decisions/040-plugin-exposes-domain-services.md
    - spec/traceability.md
    - spec/models/09-sso.md
    - spec/models/10-saml.md

key-decisions:
  - "Effective Date of each revised document moved to 2026-12-02 together with Revision and Change History, as the earlier revisions of these files did"
  - "BEH-EA-318's RecordsContract race list now reads update, refresh, remove, saveSession: the plan said 'as plan 10-05 left it', and create lost its only race case there"

requirements-completed: [DOM-04, DOM-05]

duration: 25min
completed: 2026-12-02
status: complete
---

# Phase 10 Plan 08: Spec revisions and phase close Summary

**BEH-EA-317/318, ADR-EA-023/040, both models and the traceability matrix now describe one claim table (unique on (domain, protocol)) read through `OrganizationConnectionLifecycle.routes`/`domainsOf`, and every phase-close gate matches the Phase 9 close plus the recorded deltas, with one full local Postgres run green.**

## Accomplishments

- BEH-EA-317 rev 1.16: the email hint is the part after the last `@`, lower-cased, resolved through `OrganizationConnectionLifecycle.routes` (at most one connection per protocol, `oauth` answered as `oidc`); the organization-id hint through the two stores' `discover`; one connection of an organization per domain and protocol. The plan-10 paragraph says the claim table is the one index and the per-protocol tables are dropped, names the three migrations and their refusals (`organization.domainClaimDuplicate`, `organization.oauthDomainRouteMismatch`, `saml.domainRouteMismatch`), the read side (JS code-unit order) and the three new tests. BEH-EA-318's records paragraph says the records hold the connection row only and the store composes `emailDomains` from `domainsOf`.
- ADR-EA-023 rev 1.6 (Decision 4), ADR-EA-040 rev 1.4 (revision note: read side, `previous` removed, records hold no domains), `09-sso.md` 1.4, `10-saml.md` 1.3 (claims, not a column; `trustsEmail` "inside the domains the connection claims").
- `traceability.md` rev 1.99: rows for `OrganizationDomainClaimMigration.test.ts`, `SsoDiscoveryPins.test.ts`, `EmailDomain.test.ts`; the claims, lifecycle and RecordsBoundary rows revised. The `.sql.test.ts` row did not name domain rows, so it is unchanged.
- This plan edited no source or test file (`git diff --name-only 365754c1 HEAD` lists only `spec/` files).

## Task Commits

1. **Task 1 (tracer): BEH-EA-317/318, ADR-EA-023/040, traceability** - `6d229fbe` (docs). Tracer gate (auto, verify-only): `pnpm spec:verify:strict` PASS 32 FAIL 0 before and after the models; the Task 1 acceptance greps hold (1.16, 1.6, 1.4, 1.99 each once; `against BOTH`, `defence in depth`, `one step in \`SamlRecords\`` 0; `routes(` 1; the three test names in traceability).
2. **Task 2: the two models, then the gates** - `488900bb` (docs). The gate run records results only.

**Plan metadata:** the `docs(10-08)` commit that carries this file, STATE.md, ROADMAP.md and REQUIREMENTS.md.

## Phase-close gates

Run once each at HEAD `488900bb` (only `spec/` differs from `365754c1`). Env: `env -u AWTHAQ_POSTGRES_URL`. Logs in the session scratchpad (`g-*.log`).

| Gate | Exit | Result | Phase 9 close | Verdict |
|------|------|--------|---------------|---------|
| `npx tsc -b tsconfig.json` | 0 | 0 `error TS`, no warning printed (build up to date, so the one Phase 9 `TS377000` was not re-emitted) | exit 0, 0 errors, one `TS377000` | matches |
| `npx tsc -p tsconfig.test.json` | 0 | 0 `error TS`; two `TS377149` in `TestingHarnessSteps.ts` (851, 853) | exit 0, same two | matches |
| `pnpm test` (unit) | 0 | 434 files passed, 9 skipped; 6806 passed, 2 expected fail, 29 skipped (6837) | 431 files; 6781 passed, 2 expected fail, 29 skipped | +3 files, +25 passed, see below |
| `pnpm test:bdd` | 0 | 40 files; 1581 passed, 44 skipped (1625) | 40 / 1581 / 44 | matches, delta 0 |
| `pnpm coverage` | 0 | Statements 91.82, Branches 85.32, Functions 87.15, Lines 92.33; same 434 / 6806 / 2 / 29 as unit | 91.81 / 85.32 / 87.14 / 92.33 | at or above on every axis (+0.01, 0, +0.01, 0) |
| `pnpm circular` | 0 | no findings | exit 0 | matches |
| `pnpm check:error-tags` | 0 | 164 internal and 137 wire, none shared | same | matches |
| `pnpm check:contract-tests` | 0 | all 21 plugin classes | 21 | matches |
| `pnpm check:transactions` | 0 | no bare `sql.withTransaction` | same | matches |
| `pnpm knip` | 1 | filtered output exactly `$ knip`, `Unused files (165)`, `[ELIFECYCLE]`; every one of the 165 rows is under `.reports/`, `.claude/`, `.codex/`, `.agents/` or `examples/prototype-devtools/`; `git diff --quiet 365754c1 HEAD -- knip.json` exit 0 | exit 1; Unused files (165) | matches the baseline, no new row |
| `pnpm spec:verify:strict` | 0 | PASS 32, FAIL 0, SKIP 0 | PASS 32 | matches |

### Unit delta against the Phase 9 close (431 files, 6781 passed)

+3 files (`OrganizationDomainClaimMigration.test.ts`, `SsoDiscoveryPins.test.ts`, `EmailDomain.test.ts`), +25 passed, expected fail (2) and skipped (29) unchanged. From the plan SUMMARYs: 10-01 +11 (3 contract cases on 2 adapters, 1 SQL-only case, 4 migration cases); 10-02 through 10-04 net +36 (read-side and domain-race cases, the pins and parse cases, one view-order case, less the OIDC records-contract cases deleted; only the 10-04 close total, 6828, was recorded, not each plan's share); 10-05 -39 (SAML records-contract cases deleted or merged, times the adapters that run them); 10-06 +8 (drop-migration cases); 10-07 +9. 11 + 36 - 39 + 8 + 9 = 25. No failure at any plan close, none in this run (no packages/test StoreContract timeout appeared).

### Full local Postgres run (CI confirmation open)

`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` (no file; a throwaway Debian `postgres:16`), exit 0:

| Leg | Test Files | Tests |
|-----|-----------|-------|
| every vitest project | 443 passed (443) | 6853 passed, 4 expected fail, 1 skipped (6858) |
| BDD | 40 passed (40) | 1581 passed, 44 skipped (1625) |

No git remote is configured, so the CI confirmation is open, as in Phase 8. The `dawa-*` containers (ports 55432, 55433, 5000, 59000) were running before and after and were not touched.

## Deviations from Plan

None - plan executed exactly as written. Notes (not deviations):

- Commit trailer is `Claude Sonnet 5.5`, per the runtime's attribution reminder, as in 10-01..10-07.
- The plan's `[HEAD=x @af1617ee]` baselines predate 10-01..10-07; every acceptance count was re-measured at the current HEAD (all equal the EXPECT values: revisions 1.16, 1.6, 1.4, 1.99, 1.4, 1.3 once each; `routes(` 1; `OrganizationConnectionLifecycle.routes` in ADR-EA-023 and `09-sso.md` at least 1; the three new test names in traceability at least 1).
- The final `git grep -e organization_oauth_connection_domain -e saml_connection_domain -- spec` lists three files: BEH-EA-317's plan-10 paragraph (names both tables as dropped), and two traceability rows (the migration `drop_saml_connection_domain` and the dropped tables). No spec text describes either table as live.
- `docs/` and the package READMEs were not edited (plan's flagged assumption).

## Issues Encountered

None. The workspace `git status` carries only the pre-existing untracked tool directories and the three modified machine files (`.claude/scheduled_tasks.lock`, `.planning/config.json`, `.planning/state.json`), none staged.

## Known Stubs

None.

## Threat Flags

None. T-10-19 (Revision and Change History bumped together, strict verifier green), T-10-20 (every gate re-run, no source or test edited) and T-10-28 (explicit-path staging, no stash) held.

## Requirements

DOM-05 completes here. DOM-04 completes here: the BEH-EA-317 behaviour is pinned before it moved (`SsoDiscoveryPins.test.ts`, the `RecordOrderPins` pins, the lifecycle and records pins unedited), and the only two answers that changed are the recorded multi-`@` ones (the SAML store's and `Sso`'s), flipped in reviewed commits in 10-03.

## Next Phase Readiness

Phase 10 is ready for `/gsd-verify-work` and the phase-close review.

## Self-Check: PASSED

- The six spec files carry the new revisions; commits `6d229fbe` and `488900bb` are ancestors of HEAD.
- `pnpm spec:verify:strict`: PASS 32, FAIL 0, SKIP 0.
