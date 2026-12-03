---
phase: 13-one-declared-order-per-records-listing
plan: 01
subsystem: testing
tags: [ordering, census, keyset, records-contract, pins, baseline, bash]

requires:
  - phase: 12-tenancy-catalogue
    provides: the tree and gate numbers this phase starts from (phase source base 29778433)
provides:
  - 13-BASELINE.md, every phase gate measured at 1aebd986 before any change (full Postgres run with its BDD leg, lint and knip findings included)
  - 13-ORDER-CENSUS.md, the 39 operations the declared order and the read-ban reach (28 listings plus 11 outside the census; 33 adopt, 6 exempt) with order sites and the outside-the-Records table
  - 13-order-census-check.sh, default mode (every ORDER BY and sort line cited, counts and statuses checked) and --end mode for 13-10
  - 13-PIN-MAP.md and 13-pin-map-check.sh, the 11 RecordOrderPins cases mapped to the generated list cases that replace them (static and --run modes)
  - 13-cases-kept.sh, the check that a suite conversion kept every contract case name it had at the base
affects: [13-02, 13-03, 13-04, 13-05, 13-06, 13-07, 13-08, 13-09, 13-10, 13-11, 13-12]

actuals:
  tokens: 14074
  tasks: 3
  commits: 3
plan_head_before: 1aebd9868a79d4bca59b256b5cf435da890421e4
plan_head_after: 6999d85ed0ee0f923bd893f7c52f3296cd2965bf

tech-stack:
  added: []
  patterns:
    - "census cross-check: every hit-set line must appear as a basename:line token inside a table row; counts and statuses are machine-read from the rows"
    - "end-state mode: hand-written order lines must each be cited by an exempt row of an `## End state` table, and a stale row is an offender"
    - "pin deletion proof: pin titles equal the map (static) and pin plus generated test both pass in vitest JSON (--run), before the files are deleted"

key-files:
  created:
    - .planning/phases/13-one-declared-order-per-records-listing/13-BASELINE.md
    - .planning/phases/13-one-declared-order-per-records-listing/13-ORDER-CENSUS.md
    - .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh
    - .planning/phases/13-one-declared-order-per-records-listing/13-PIN-MAP.md
    - .planning/phases/13-one-declared-order-per-records-listing/13-pin-map-check.sh
    - .planning/phases/13-one-declared-order-per-records-listing/13-cases-kept.sh
  modified: []

key-decisions:
  - "The 11 operations outside the 28-listing census are the three Team closure reads, DomainClaims.routes and domainsOf, PasskeyCredentials.listByUser, the three RoleAssignments reads, TwoFactorRecoveryCodes.listUnused and the plugin template's NoteRecords.listByOwner; 33 adopt, 6 exempt, as CONTEXT decided"
  - "Operation rows carry ids ORD13-1..39; order sites are ORD13-S1..10 and the outside-the-Records rows ORD13-O1..16, so the script's last-cell status check covers all 65 id rows and the Kind column counts only the 39"
  - "The pin map's Generated title is fixed now (`<operation> [list]: the declared order (<keys>) on tied rows`) so 13-02's runner must produce exactly that title, and the deletion proof also fixes the declared keys"

patterns-established:
  - "Mutation runs are recorded verbatim in the artifact they protect (`## Check runs`), with mutated copies kept outside the repo"

requirements-completed: []
requirements-groundwork: [ORD-02, ORD-03]

duration: 17min
completed: 2026-12-03
status: complete
---

# Phase 13 Plan 01: Gate baseline, 39-operation order census and pin map Summary

**Measured starting point for the declared-order phase: every gate recorded at the base, a 39-operation census (33 adopt, 6 exempt) checked by a script that cites every ORDER BY and sort line, and a map of the 11 RecordOrderPins cases to their generated list cases, all without touching a production file.**

## Performance

- **Duration:** 17 min of work plus the gate runs (the full gate sequence, including both Postgres legs, ran about 16 min in the background)
- **Tasks:** 3 of 3
- **Files created:** 6 (all under `.planning/phases/13-one-declared-order-per-records-listing/`); no file modified

## Accomplishments

- **Baseline (Task 1, `c49f6fd0`):** every gate run on its own at `1aebd986` (source base `29778433`). All pass and equal the Phase 12 close figures: unit `6918 passed | 2 expected fail | 54 skipped`, BDD `1587 passed | 45 skipped`, full Postgres vitest leg `6992 passed | 2 expected fail | 1 skipped`, Postgres BDD leg `1588 passed | 44 skipped`, error tags `165 / 137`, 21 contract classes, spec `PASS: 32`. `tsc -b` and the test typecheck are clean (2 pre-existing `warning TS377149`). knip exits 1 only on 165 rows under the untracked `.claude/`, `.codex/`, `.reports/`; nothing under tracked directories. Lint exits 1 on the 2 `consistent-type-assertions` errors (`Saml.ts:401`, `OrganizationMigrations.ts:564`) and 7 `require-yield` warnings, exactly the planning-time reading. No `awthaq-test-pg-*` container remained; no `dawa-*` container was touched. No unexplained difference, no known intermittent seen.
- **Census (Task 2, `c1c33893`):** `13-ORDER-CENSUS.md` has the 28 listings and the 11 outside operations (39 operation rows: 33 `adopt (<declaration>)`, 6 `exempt: <reason>`), 10 order-site rows (queue claim, `findCurrent`, ledger, `closeOrder`, the JWK sort, the claim-lock sort, declaration lines) and 16 outside-the-Records rows. Hit sets measured A=44, B=33, C=5, as expected.
- **Pin map (Task 3, `6999d85e`):** `13-PIN-MAP.md` maps each of the 11 pins to its store key, operation, exact generated title, shape and adopting plan, with the five mutation shapes for 13-10. `13-cases-kept.sh` takes a suite file and fails if any contract case name from `29778433` is missing from the working tree.

## Check runs (exit codes)

| Run | Command | Exit | Last line / result |
|-----|---------|------|--------------------|
| census default | `13-order-census-check.sh` | 0 | `A=44 B=33 C=5 rows=65 listings=28 operations=39 missing=0` |
| census `--end` at the base | `13-order-census-check.sh --end` | 1 | `end: chronological=13 localeCompare=2 handwritten=48 cited=0 offenders=48` |
| census mutation (c), ORD13-6 `InvitationRecords.listByEmail` row deleted | `CENSUS_DOC=<copy> ...` | 1 | `listing count mismatch: stated=28 rows=27`, `operation count mismatch: stated=39 rows=38`, `missing operation InvitationRecords.listByEmail`, `... missing=3` |
| census mutation (c2), ORD13-15 `ApiKeyRecords.listByOwner` row deleted (extra) | `CENSUS_DOC=<copy> ...` | 1 | names `ApiKeyRecords.ts:99`, `:100`, `:248`, the module, both counts and the operation; `missing=7` |
| census mutation (d), ORD13-1 status `adopt` without a declaration | `CENSUS_DOC=<copy> ...` | 1 | `bad status ORD13-1: adopt`, `missing=1` |
| pin map static | `13-pin-map-check.sh` | 0 | 11 `ok <title>` lines |
| pin map mutation, row 5 removed | `PIN_MAP_DOC=<copy> ...` | 1 | `MISSING SamlRecords.listSpKeys: newest first, then id descending`, `MISSING the map has 10 rows, not 11` |
| pin map `--run` at the base | `13-pin-map-check.sh --run` | 1 | rows 1-11 each `MISSING <#> generated test (memory), generated test (sql)`; no pin test missing (all 22 pin registrations pass) |
| case names, untouched suites | `13-cases-kept.sh .../InvitationRecords.ts .../WebhookRecords.ts` | 0 | `kept` for both |
| case names, scratch copy with one name edited | `CASES_FILE_ROOT=<scratch> 13-cases-kept.sh .../InvitationRecords.ts` | 1 | `LOST ...: "pendingWithin refuses at the inviter's limit (...); a settled one frees a slot"` |

The census runs and the pin-map runs are also recorded verbatim under `## Check runs` in `13-ORDER-CENSUS.md` and `13-PIN-MAP.md`.

## Task Commits

1. **Task 1: gate baseline** - `c49f6fd0` (docs)
2. **Task 2: census and its check** - `c1c33893` (docs)
3. **Task 3: pin map, its check, the case-name keeper** - `6999d85e` (docs)

## Deviations from Plan

### Auto-fixed Issues

None. One deliberate addition and one observation:

- **Extra mutation run (c2).** The plan's mutation (c) deletes the `InvitationRecords.listByEmail` row and expects the script to name "the missing lines and the count mismatch". That listing has no `ORDER BY` and no sort at the base, so no hit-set line is cited only by its row: the script names the two count mismatches and the missing operation, not a line. To also record the script naming lines, a second mutation (c2, the `ApiKeyRecords.listByOwner` row, which carries three hit lines) was run and is recorded next to it. Both exit 1.
- **Hit-line citation form.** The check matches `<basename>:<line>` as a whole token, so a range such as `:285-286` does not cite `:286`; the census cites every hit line as its own `File.ts:NNN` token (as Phase 8 did).

**Total deviations:** 0 auto-fixed, 1 addition (extra mutation run). **Impact:** none on scope; no production file changed.

## Known Stubs

None.

## Threat Flags

None: no endpoint, auth path, file access or schema change; docs and scripts only. T-13-01 mitigated (rows re-derived from grep by the script, counts and statuses machine-checked, three census mutations and one map mutation recorded failing, `--end` shown refusing the base); T-13-02 mitigated (explicit-path `git add`, no `git stash`, mutated copies outside the repo); T-13-03 mitigated (only `pnpm test:pg` on port 55435, `awthaq-test-pg` container count 0 afterwards).

## Issues Encountered

None. ORD-02 and ORD-03 are shared with later plans and were not marked complete in REQUIREMENTS.md.

## Next Phase Readiness

Ready for 13-02 (the `Keyset.Order` declaration API, the `list` verdict and the tracer `ApiKeyRecords.listByOwner`). 13-02 must register the generated case under exactly the `Generated title` format of `13-PIN-MAP.md` (`<operation> [list]: the declared order (<column> <direction>, ...) on tied rows`) and run `13-cases-kept.sh` on every suite it converts. As adoption changes `packages/*/src` lines, each plan must re-point the census rows it moves (the default mode reads line numbers from the tree).

## Self-Check: PASSED

- Created files all exist: the six files above (`[ -f ]` FOUND).
- Task commits `c49f6fd0`, `c1c33893`, `6999d85e` are ancestors of HEAD (`git merge-base --is-ancestor`).
- Acceptance criteria re-run: `Unused files` 2 lines, `Test Files .*passed` 4 lines, `consistent-type-assertions` 2 lines in the baseline; `**Listing count:** 28` once, 39 operation rows, 6 exempt operation rows, both scripts executable (mode 100755 in the index); 11 pin-map rows; `git diff --quiet 29778433 -- packages examples features spec docs .changeset` exits 0.
- Plan verification: census default exit 0 and `--end` exit 1; pin map static exit 0 and `--run` exit 1; no production file changed.
