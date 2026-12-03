---
phase: 10-domainclaims-as-the-only-email-domain-index
plan: 03
subsystem: auth
tags: [sso, saml, organization, domain-claims, home-realm-discovery, email-parse]

requires:
  - phase: 10-02
    provides: OrganizationConnectionLifecycle.routes (one route per protocol, stored protocol values)
provides:
  - "OrganizationConnectionLifecycle.emailDomainOf: the one email parse (text after the last @, trimmed, lower-cased, no IDNA)"
  - "Sso's email leg through one lifecycle.routes call, oauth mapped to oidc, other protocols dropped, preferred and discoverAll kept"
  - "SamlConnectionStore.discover and OrganizationConnectionStore.discover email legs through lifecycle.routes, connection confirmed by id"
  - "SsoDiscoveryPins.test.ts and EmailDomain.test.ts; a RecordsBoundary assertion keeping Sso off the records"
affects: [10-04, 10-05, 10-06, 10-07, 10-08]

actuals:
  tokens: 30000
  tasks: 2
  commits: 6
plan_head_before: 66ced496ee882784c8a516e85964391cfdaf0049
plan_head_after: 4b02843268385bdf9f48a243925f2e4c120d9a3a

tech-stack:
  added: []
  patterns:
    - "pin first, then flip in a reviewed commit with the reason in its message (the DOM-04 exception)"
    - "a boundary test reads a source file and asserts what it names and does not name"
    - "the email leg is an Effect.cached read, taken only when a protocol's organization leg found nothing"

key-files:
  created:
    - packages/saml/test/SsoDiscoveryPins.test.ts
    - packages/organization/test/EmailDomain.test.ts
    - .changeset/discovery-through-lifecycle-routes.md
  modified:
    - packages/saml/src/Sso.ts
    - packages/saml/src/SamlConnections.ts
    - packages/organization/src/OrganizationConnections.ts
    - packages/organization/src/OrganizationConnectionLifecycle.ts
    - packages/organization/test/RecordsBoundary.test.ts

key-decisions:
  - "Sso now dependsOn Organization (as well as Saml): reading the exposed lifecycle makes it a consumer of an organization service, and Auth.make refuses the composition otherwise"
  - "The SAML store keeps discoveryGrant for its by-id read (reason reworded); the OIDC store's discoveryGrant is removed with findByEmailDomain"
  - "Sso's OIDC email leg builds the provider id from the route without reading the connection (plan flagged assumption; plan 10-06 checks legacy rows)"

requirements-completed: [DOM-02]
status: complete
---

# Phase 10 Plan 03: Discovery through lifecycle routes Summary

**An email hint now routes through one `OrganizationConnectionLifecycle.routes` call in `Sso` and in both connection stores, with `emailDomainOf` (text after the last `@`) as the single parse; the only answers that changed are the SAML store's and `Sso`'s for an email with several `@`, pinned before and flipped in reviewed commits.**

DOM-02 completes with this plan. DOM-04 is shared by plans 10-01..10-08 and stays open.

## Commits (order A-F)

| Step | Commit | What |
| ---- | ------ | ---- |
| A | 259ecf03 | `SsoDiscoveryPins.test.ts`: today's answers, green at the start |
| B | 450fc4d6 | `RecordsBoundary`: Sso must name the lifecycle, call `lifecycle.routes(`, reach no records (red) |
| C | f81c2599 | pin flip, Sso multi-`@` reads the last `@` (red), reason in the message |
| D | 1a8e8654 | `emailDomainOf`, `EmailDomain.test.ts`, Sso email leg on `routes` (green) |
| E | a253f1c6 | pin flip, SAML store multi-`@` reads the last `@` (red), reason in the message |
| F | 4b028432 | both stores' `discover` email leg on `routes`, changeset (green) |

The plan's text says commits end with `Claude Opus 5.5`; the runtime's attribution reminder (Sonnet 5.5) takes precedence and is what the commits carry.

## Pin answers before and after

`E1 = ada@acme.example@other.example`, `E2 = ada@other.example@acme.example`; A holds a SAML connection on `acme.example`, B an OIDC one on `other.example`.

| Reader | E1 before | E1 after | E2 before | E2 after |
| ------ | --------- | -------- | --------- | -------- |
| SAML store `discover` | A's SAML id | `None` | `None` | A's SAML id |
| OIDC store `discover` | B's provider id | B's provider id (unchanged) | `None` | `None` (unchanged) |
| `Sso.discoverAll` | `[saml A, oidc B]` | `[oidc B]` | `[]` | `[saml A]` |

Unchanged and pinned: `ada@acme.example` gives `[saml A]`, `ada@other.example` gives `[oidc B]`, `ada@` and `not-an-email` give `[]`, an organization id wins per protocol and the email answers the other (`[saml A, oidc B]`). `Sso.test.ts`, `SamlConnections.test.ts` and `OrganizationConnections.test.ts` are unedited (`git diff 66ced496` empty; 66ced496 used in place of af1617ee because plans 10-01/10-02 landed).

## Verification

- `npx tsc -b tsconfig.json` clean; `npx tsc -p tsconfig.test.json` has only the pre-existing `schemaClassObjectLiteral` warnings.
- `npx vitest run packages/saml packages/organization packages/scim`: 77 files passed, 4 skipped; 1689 tests passed, 13 skipped.
- `pnpm test:bdd`: 40 files, 1581 passed, 44 skipped (the SAML feature's Sso routing outlines pass unedited).
- `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` on `SsoDiscoveryPins`, `Sso`, `OrganizationConnections`: 3 files, 26 tests passed.
- `pnpm circular` exit 0.
- Acceptance greps (re-measured at HEAD): `emailDomainOf` export 1; `lifecycle.routes(` code lines in `Sso.ts` 1, `OrganizationConnections.ts` 1, `SamlConnections.ts` 1; `OrganizationConnectionLifecycle` in `Sso.ts` 5; `Sso.ts` in `RecordsBoundary.test.ts` 1; `split("@")`, `lastIndexOf("@")`, `findByEmailDomain` (OIDC store), `findByDomain` (SAML store) code lines all 0; changeset `Migration:` 1. Commit order A before C before the first `Sso.ts` commit (D) holds.

## Deviations from Plan

**1. [Rule 3 - Blocking] Sso `dependsOn` gains `Organization.Organization`**
- **Found during:** Task 1, `npx tsc -p tsconfig.test.json` after the Sso email leg moved onto the lifecycle
- **Issue:** `Auth.make([Organization, Saml, Sso])` failed to type-check: Sso now requires a service exposed by `organization`, so the composition demands it in `dependsOn`
- **Fix:** `dependsOn: [Organization.Organization, Saml.Saml]` in `Sso.ts`, one comment line; mentioned in the changeset
- **Files modified:** `packages/saml/src/Sso.ts`, `.changeset/discovery-through-lifecycle-routes.md`
- **Commit:** 1a8e8654 (changeset line in 4b028432)

**2. [Rule 3 - Blocking] unused import removed**
- **Found during:** Task 2, `tsc -b` (TS6133 on `TenantScoped` in `OrganizationConnections.ts` once `discoveryGrant` was removed)
- **Fix:** dropped `TenantScoped` from that import
- **Commit:** 4b028432

**Total deviations:** 2 auto-fixed (both Rule 3). **Impact:** none on behaviour; the `dependsOn` change is a composition-contract consequence of DOM-02 and is in the changeset.

## Known Stubs

None.

## Threat Flags

None. T-10-07 (uniform `None`/`SsoNotFound`, rate limit untouched), T-10-08 (one parse, last `@`, pinned then flipped) and T-10-09 (boundary test) are mitigated as planned.

## Next

Ready for 10-04 (OIDC records without domains, views composed through `domainsOf`).

## Self-Check: PASSED

Created files exist (`SsoDiscoveryPins.test.ts`, `EmailDomain.test.ts`, changeset); commits 259ecf03, 450fc4d6, f81c2599, 1a8e8654, a253f1c6, 4b028432 are on `gsd/phase-10`.
