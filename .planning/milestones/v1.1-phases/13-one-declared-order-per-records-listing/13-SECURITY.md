---
phase: "13"
slug: "one-declared-order-per-records-listing"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-03"
---

# Phase 13 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

The phase gives every records listing one declared order (`Keyset.Order`), derives the SQL `ORDER BY` from it (`KeysetSql.orderBy`) and the memory sort from the same declaration, adds a generated `list` contract case with a read-ban on array- and page-valued operations, and deletes `RecordOrderPins`. It adds no endpoint, auth path, migration, index or dependency, and writes no `COLLATE`. The threats are about tenant and owner isolation in the rewritten listing statements, identifier safety in the derived `ORDER BY`, and whether the oracle that replaced the pins can pass vacuously.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Declaration literals → SQL `ORDER BY` | `KeysetSql.orderBy` renders column names from `Keyset.Order` declarations | Identifiers (escaped by `sql(...)`, dotted names split), two fixed direction keywords |
| Caller → listing statements | Tenant, owner and connection predicates, `LIMIT`/`OFFSET` and the `before` seek stay in the rewritten statements | Bound parameters only |
| Contract harness → adapters | The generated `list` case is the oracle that replaced the deleted pins | Arranged rows, expected order |
| Test harness → shared Postgres | Per-suite schemas on a throwaway `postgres:16` container | Test schemas only |
| Working tree → git history | Commits from a tree holding untracked tool directories | Source, tests, spec, planning documents |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Evidence | Status |
|-----------|----------|-----------|----------|-------------|----------|--------|
| T-13-01 | Tampering | census and pin map as oracle | high | mitigate | `13-order-census-check.sh` default and `--end` exit 0 (`offenders=0`); mutation runs recorded in 13-01/13-10 summaries | closed |
| T-13-02 | Information disclosure | git staging | medium | mitigate | `git diff --name-only 29778433 HEAD` has no excluded path or `*.iter*.md`; stash list unchanged (the one foreign entry) | closed |
| T-13-03 | Denial of service | Postgres runs on the developer machine | low | mitigate | Only `pnpm test:pg` on 55435; no `awthaq-test-pg-*` container left; retained Docker logs show container deletes only for `awthaq-test-pg-*` by name (see note below) | closed |
| T-13-04 | Tampering | `KeysetSql.orderBy` identifier | high | mitigate | Columns pass through `sql(column)`; direction is `ASC`/`DESC` only; hostile-column test in `KeysetSqlOrder.test.ts` | closed |
| T-13-05 | Information disclosure | `ApiKeyRecords.listByOwner` | high | mitigate | `WHERE "ownerId"` kept (code review: every adapter keeps its predicate, ORDER BY and LIMIT in one statement); other-owner row in the arrangement | closed |
| T-13-06 | Repudiation | contract cases and pins | medium | mitigate | `13-cases-kept.sh` prints `kept` for every touched suite (including the review-fix re-arrangements); 3 `Pin change:` commits carry `13-pin-neutral.sh` output | closed |
| T-13-07 | Elevation of privilege | type escape in `Keyset.key` | low | mitigate | Lint baseline holds; `@ts-expect-error` cases in `KeysetOrder.types.test.ts`; `tsc -p tsconfig.test.json` 0 errors | closed |
| T-13-08 | Tampering | collation probe in `orderCase` | medium | mitigate | Names are bound parameters in the `sql` template | closed |
| T-13-09 | Repudiation | vacuous arrangements | high | mitigate | Guards plus the review-fix guards (id-only and name-only orders refused for canonical and collation keys, both directions; `pages` bounded at 3 s); 17 cases in `RecordsContract.list.test.ts`; mutation proofs in `13-REVIEW-FIX.md` history | closed |
| T-13-10 | Tampering | `KeysetSql.orderBy` identifiers | high | mitigate | Hostile- and qualified-column compile tests (with T-13-04) | closed |
| T-13-11 | Information disclosure | Invitation, Membership, OrgRole listings | high | mitigate | ORDER BY appended after the unchanged `WHERE`; non-matching rows in the arrangements; tenancy suites green on Postgres (full `test:pg` at 13-12) | closed |
| T-13-12 | Denial of service | `listByIds` with repeated ids | low | mitigate | Memory `Set` filter, SQL `IN`; generated case with a repeated id | closed |
| T-13-13 | Tampering | Membership offset paging | medium | mitigate | One derived ORDER BY before LIMIT/OFFSET; `pages` walk at every size | closed |
| T-13-14 | Information disclosure | closure and join statements | high | mitigate | `t."organizationId"` and `c.depth` predicates kept; other-organization rows arranged | closed |
| T-13-15 | Tampering | qualified columns | medium | mitigate | `"c"."depth"` compile assertion; columns are declaration literals | closed |
| T-13-16 | Denial of service | memory cycle check after `descendantsIn` | medium | mitigate | `moveTeam` cycle cases green on memory | closed |
| T-13-17 | Elevation of privilege | `findSessions` rewrite | high | mitigate | `connectionId`/`nameId`/`sessionIndex` predicates kept; other-name-id session arranged; `sessionOrder` canonical premise confirmed by review (ids minted by `uuidV7`) | closed |
| T-13-18 | Information disclosure | SCIM `listLinks` | high | mitigate | Connection and `kind` predicates kept; ORDER BY before LIMIT/OFFSET; `pages` walk | closed |
| T-13-19 | Tampering | column vs field name | medium | mitigate | Generated case runs on SQL and memory and would disagree | closed |
| T-13-20 | Information disclosure | `listDeliveries` rewrite | high | mitigate | `deliveryScope` and `endpointId` kept; `before` bound via `Seek.after`; other-endpoint delivery arranged | closed |
| T-13-21 | Tampering | `before` cursor | medium | mitigate | One declaration drives memory window and SQL seek; `pages` walk | closed |
| T-13-22 | Denial of service | `claimDue` queue order | medium | mitigate | Only the memory tiebreak changed; race cases and SQL lease unchanged and green | closed |
| T-13-23 | Spoofing | `findCurrent` under ties | medium | accept | See AR-13-01 | closed |
| T-13-24 | Information disclosure | client and grant rewrites | high | mitigate | `ownerId`/`userId` predicates kept; other-owner/user rows arranged | closed |
| T-13-25 | Tampering | impersonation cursor | medium | mitigate | `git diff 29778433 HEAD` on the three admin goldens is empty; goldens green | closed |
| T-13-26 | Denial of service | JWKS after the order change | low | mitigate | `listVerifiable` keeps its `retiresAt` predicate; BDD 1587 passed | closed |
| T-13-27 | Information disclosure | passkey `listByUserQuery` | high | mitigate | `WHERE "userId"` kept; other-user credential arranged | closed |
| T-13-28 | Information disclosure | template `listByOwner` | high | mitigate | `TenantScoped.predicate` kept; template tenancy suite green with RLS on Postgres | closed |
| T-13-29 | Repudiation | unordered operations | medium | mitigate | Case names kept; consumers recorded in summaries | closed |
| T-13-30 | Repudiation | pin deletion | high | mitigate | `19952b37` body carries the `--run` output and five failing mutations | closed |
| T-13-31 | Tampering | a future edit to a declared order | medium | accept | See AR-13-02 | closed |
| T-13-32 | Elevation of privilege | type escape around the read-ban | low | mitigate | Positive-control pairs in `RecordsContract.list.types.test.ts`; whole-repo `tsc` clean | closed |
| T-13-33 | Repudiation | close gates | medium | mitigate | Every gate compared with `13-BASELINE.md` at 13-12, re-run after the review fixes (unit 7001, BDD 1587, error-tags 165/137, knip `Unused files (165)` only) | closed |
| T-13-34 | Information disclosure | docs recommending an unsafe practice | low | mitigate | Phase adds 0 `COLLATE` lines (the 6 in src are pre-existing audit-log and relay-cursor byte comparisons); docs match the tested collation behaviour | closed |
| T-13-SC | Tampering | npm/pip/cargo installs | low | accept | No `package.json` or lockfile change in `29778433..HEAD` | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-13-01 | T-13-23 | Two unrotated keys created in the same millisecond may be chosen differently by memory and Postgres; both are valid current keys and both stay in the JWKS. The review found at most one row has `rotatedAt IS NULL` in practice | plan-time register (CONTEXT [Collation]) | 2026-12-03 |
| AR-13-02 | T-13-31 | A deliberate change to a declaration changes both adapters and the generated case together; it is a reviewed `src` change recorded in BEH-EA-036 and the census | plan-time register (13-10) | 2026-12-03 |
| AR-13-03 | T-13-SC | No dependency changes in this phase | plan-time register (all plans) | 2026-12-03 |

*Accepted risks do not resurface in future audit runs.*

Noted, not threats closed here: on the 12 ascending listings whose ids are minted in insertion order, an adapter that dropped only the id tie-break would still pass (a missing ORDER BY or an id-only order is caught); review info items IN-01..IN-03 are deferred in `13-REVIEW-DISPOSITION.md`; the Postgres confirmation is on local Debian `postgres:16` only (no git remote).

Environment note (T-13-03): at this audit the unrelated `dawa-*` containers and their compose networks no longer exist on the Docker host, while their three volumes (`dawa-dev_purepg_data`, `dawa-dev_purepg_rustfs_data`, `dawa-testdb_purepg_data`) do. The retained Docker Desktop logs (from 2026-12-03T01:47Z) show container deletes only for `awthaq-test-pg-*` by exact name, and `scripts/test-pg.sh` removes only its own `awthaq-test-pg-$$`. The removal falls outside the retained log window and is not attributed to this phase; it is reported to the user.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-03 | 35 | 35 | 0 | secure-phase (L1 short-circuit, orchestrator) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-03
