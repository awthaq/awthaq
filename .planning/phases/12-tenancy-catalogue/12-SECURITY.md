---
phase: "12"
slug: "tenancy-catalogue"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-02"
---

# Phase 12 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

The phase moves tenancy declaration validation (`core/Auth.ts`) and row-level-security coverage derivation (`TenantScope.coverage`) into one module, `@awthaq/sql` `TenancyCatalogue`, replaces three identifier regexes with one internal predicate, and drops seven `TenantScope` pass-through exports. It adds no endpoint, auth path, schema migration or dependency. The threats concern tenant isolation: whether a tenant table could silently lose its RLS policy in the move, whether a non-plain identifier could reach DDL, and whether the pins that prove "byte for byte unchanged" could be bent to pass.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Plugin declarations → RLS DDL | Table and column names from plugin tenancy declarations become `ALTER TABLE` / `CREATE POLICY` text on Postgres (`TenantScope.enableRls`) | Identifiers (validated by `isPlain`), tenancy kinds |
| `@awthaq/sql` catalogue → `@awthaq/core` | `Auth.make` maps the catalogue's first plain-data violation to the core-owned `Auth/TenancyDeclarationInvalid` | Plugin id, table, cause, detail text |
| Committed pins → later plans | The matrix, real-composition and Postgres literals are the oracle the move must reproduce | Coverage lists, refusal messages, policy texts |
| Test harness → shared Postgres | Full runs share one database; each suite has its own schema | Test schemas only |
| Working tree → git history | Commits from a tree holding untracked tool directories | Source, tests, spec, planning documents |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-12-01 | Information disclosure | RLS coverage of tenant tables | high | mitigate | Pins committed before the first `src` commit (`64591dc6`, `3baae8b3`, `47f0600d` precede `a6fdae4d`): 40-case matrix x 4 combinations, real-composition literals (8/10/23/25 covered), Postgres policy set and RLS flags on the real composition (leg 1 confirmed) and stub tables; all green at close (12-04: full `pnpm test:pg` 6992 passed, BDD leg 1588) | closed |
| T-12-02 | Tampering | pin literals | high | mitigate | Literals printed from a run of the unchanged tree; 40/40 rows and O1-O4 agree with the research divergence table (12-01-SUMMARY); no `console.log` left in the three pin files (grep count 0); matrix and composition pins have exactly one add commit plus the `Pin change:` commit `4d0c9729`; the Postgres stub pin has one commit | closed |
| T-12-03 | Tampering | identifier validation at DDL time | medium | mitigate | Matrix cases 28-33 pin link-time refusals and the Global skip; `TenancyCatalogue.postgres.test.ts:351` pins `enableRls`'s plain `Error` `awthaq: bad"t is not a plain SQL identifier`, green before and after the move | closed |
| T-12-04 | Information disclosure | git staging | medium | mitigate | `git diff --name-only 841a195a HEAD` has no `.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/`, `examples/prototype-devtools/`, `.planning/config.json`/`state.json` or `*.iter*.md` path; stash list unchanged (the one foreign entry) | closed |
| T-12-05 | Denial of service | Postgres runs on a developer machine | low | mitigate | Only `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`; no `awthaq-test-pg-*` container left; the five `dawa-*` containers still running untouched | closed |
| T-12-06 | Information disclosure | `TenancyCatalogue.coverage` / `violations` (Derived-parent rules merged or reordered) | high | mitigate | `coverage` moved line for line (12-REVIEW: "matches the removed `TenantScope.coverage` line for line"); both Derived-parent rules kept; every 12-01 pin passed unedited through 12-02 (`git diff --quiet 569f4876` on the pin paths) | closed |
| T-12-07 | Tampering | identifier validation before DDL (`isPlain`) | high | mitigate | One regex left in `packages/` (`packages/sql/src/internal/Identifier.ts:3`); `TenantScope.ts:50` keeps the plain-Error text; `SealedColumn` keeps `SealedColumn/InvalidDeclaration`; Global skip kept (case 33) | closed |
| T-12-08 | Tampering | first-violation identity and check order | medium | mitigate | `violations` runs identifiers, then parents, then cycles over all entries; `Auth.make` throws `violations(order)[0]` at the same call position; O1-O4 throw-order probes and `AuthTenancy.test.ts` (unchanged) green | closed |
| T-12-09 | Information disclosure | catalogue growing schema facts | low | mitigate | `TenancyCatalogue.ts` imports only `CoreTables`, `internal/Identifier` and a type from `TenantScoped`; export key-set test in `TenancyCatalogue.test.ts` | closed |
| T-12-10 | Denial of service | build: import cycle or declaration-emit failure | low | mitigate | `pnpm circular` clean; `tsc -b` and `tsc -p tsconfig.test.json` 0 `error TS` after every wave; the catalogue does not import `TenantScope` | closed |
| T-12-11 | Tampering | the `Pin change:` commit | high | mitigate | `4d0c9729` diff changes reference names, imports, describe titles and one `oxfmt` line wrap only (read line by line by the orchestrator); `12-pin-neutral.sh` printed `unchanged` for all five files in the commit body; leg-2 Postgres pin untouched | closed |
| T-12-12 | Information disclosure | `enableRls` after export removal | medium | mitigate | `TenantScoped.TENANT_SETTING` is the same constant; `TenantScope.postgres`, `TenancyCatalogue.postgres`, `CoreTablePins` and `TenancyMatrixPins` 68 passed on Postgres in 12-03; full run green in 12-04 | closed |
| T-12-13 | Elevation of privilege | conformance suite proving fewer tables than declared | medium | mitigate | `TenantConformance` and `contractRunner` read `TenancyCatalogue.declared`; `TenantConformance` and plugin contract suites green on SQLite and Postgres (12-03); `check:contract-tests` 21 classes | closed |
| T-12-14 | Repudiation | spec revisions overstating a behavior change | low | mitigate | TEN-04 notes restate the existing rationale only; REQUIREMENT blocks untouched; `pnpm spec:verify:strict` PASS 32 FAIL 0 SKIP 0 | closed |
| T-12-15 | Repudiation | closing from flaky or partial evidence | medium | mitigate | One full no-file `pnpm test:pg` at close (vitest 6992 passed / 2 expected fail / 1 skipped; BDD 1588 / 44 skipped), compared with `12-BASELINE.md`; no intermittent appeared; CI confirmation recorded open | closed |
| T-12-16 | Information disclosure | pre-existing hazards (non-atomic `enableRls`; core-name plugin table replacing a core policy) | low | accept | Out of scope (coverage must stay byte for byte); both pinned (G3, matrix case 39) and recorded as follow-ups in 12-04-SUMMARY.md | closed |
| T-12-17 | Tampering | gates passed by editing `knip.json`, pins or baselines | medium | mitigate | `knip.json` unchanged since `841a195a`; `12-BASELINE.md` has one commit; knip `Unused files (165)` untracked only | closed |
| T-12-SC | Tampering | npm/pip/cargo installs | low | accept | No `package.json` or `pnpm-lock.yaml` change in `841a195a..HEAD` | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-12-01 | T-12-16 | Pre-existing behaviour that the phase must keep byte for byte; pinned and recorded as follow-ups | plan-time register (12-04) | 2026-12-02 |
| AR-12-02 | T-12-SC | No dependency changes in this phase | plan-time register (all plans) | 2026-12-02 |

*Accepted risks do not resurface in future audit runs.*

Noted, not threats closed here: review findings IN-01/IN-02 (deferred tidy-ups) and IN-03/IN-04 (skipped, reasons in `12-REVIEW-DISPOSITION.md`); the Postgres confirmation is on local Debian `postgres:16` only (no git remote).

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-02 | 18 | 18 | 0 | secure-phase (L1 short-circuit, orchestrator) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-02
