---
phase: 08-baseline-and-go-no-go-measurements
verified: 2026-12-01T23:40:00Z
status: passed
score: 5/5 must-haves verified
covered_files:
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-01-PLAN.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-01-SUMMARY.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-02-PLAN.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-02-SUMMARY.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-03-PLAN.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-03-SUMMARY.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-04-PLAN.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-04-SUMMARY.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-05-PLAN.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-05-SUMMARY.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-06-PLAN.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-06-SUMMARY.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-07-PLAN.md"
  - ".planning/phases/08-baseline-and-go-no-go-measurements/08-07-SUMMARY.md"
  - "packages/organization/test/OrganizationLiveGate.sql.test.ts"
  - "packages/web/test/Session.test.ts"
  - "scripts/test-pg.sh"
covered_digest: "v4:sha256:aaaba892986d6385b590c02866f8c18d3380d53c39eb4f41c832adda8f3d8f8c"
behavior_unverified: 0
overrides_applied: 0
---

# Phase 8: Baseline and go/no-go measurements Verification Report

**Phase Goal:** The maintainer knows, from recorded measurements instead of code reading, which of the milestone's premises hold, how many listings and capture sites are in scope, how Postgres orders non-canonical keys and in what order the locks are taken, before any `src` change.
**Verified:** 2026-12-01
**Status:** passed
**Re-verification:** No, initial verification

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Gate baseline (test counts, coverage floors, knip, circular) committed from an untouched tree, plus the `scripts/test-pg.sh` Debian `postgres:16` decision | VERIFIED | `08-BASELINE.md` has 16 SQLite gates with exit codes and summary lines, Postgres leg, knip raw and filtered form, coverage 91.80/85.31/87.12/92.32 vs floors 89/83/84/90. The capture precondition was `git diff --quiet 28324954` on `packages spec features examples docs .changeset knip.json scripts`. The "test-pg.sh default decision" section records the switch to Debian `postgres:16` with `--shm-size=1g`. The diff of `scripts/test-pg.sh` confirms it (`postgres:16-alpine` to `postgres:16`). |
| 2 | Race test (member/team create vs org delete, via `Rendezvous`) and web `getSession` `StoreUnavailable` test committed and run on Debian `postgres:16`; outcomes recorded next to a rule written before they ran | VERIFIED | Commit order from `git log`: rules `cf9bd967` (22:29:16), then tests `43a6ace7`/`35242db6` (22:30), outcome `2a861d9f`; BASE-03 tests `219933f9`/`e88ddaf3` (23:00), outcome `0297e88b`. `git diff cf9bd967 HEAD -- 08-GO-NO-GO.md` removes no line, so the rule text is unedited and the outcomes only append. Outcomes: BASE-02 red on both cases (`childRows: 1`, `create: "ok"` for a deleted org), BASE-03 red (`getSession` resolves `undefined`). I re-ran both files on a fresh Debian `postgres:16` container (own port, container removed by the script): `Test Files 2 passed (2); Tests 17 passed \| 3 expected fail (20)`. |
| 3 | `ORDER BY`/memory-sort census (direction, tie-break, memory twin, four unordered listings, exempt reads with reason) and capture-site table (adopt/exempt, 47/58/59 settled, `core/test` decision) committed | VERIFIED | `08-ORDER-CENSUS.md`: listing count 30, exempt criteria with examples, unordered listings (the four named plus five more found). I ran `08-order-census-check.sh`: `A=45 B=35 rows=42 listings=30 missing=0`. `08-CAPTURE-SITES.md`: 59 sites (42 adopt, 17 exempt), a "Reconciling 47, 58 and 59" section, and a recorded decision that `core/test` may use `@awthaq/test`, backed by a probe against the baseline. I ran `08-capture-sites-check.sh`: `M1=64 M2=60 M3=58 sites=59 missing=0`. The probe files are not in the tree (not in `git ls-files`). |
| 4 | Collation measurement on Debian `postgres:16` for domain-shaped and non-canonical `kid` strings vs JS code-unit order; draft ADR-EA-041 revision fixing the lock order | VERIFIED | `08-COLLATION.md` carries the verbatim psql output (PG 16.16 Debian, `en_US.utf8`). I recomputed the JS code-unit pair counts from the recorded PG order: 9 of 36 domain pairs and 14 of 45 `kid` pairs differ, matching the doc. `COLLATE "C"` equals JS order. The cited lines `SigningKeyRecords.ts:470`, `:480`, `:171` and `ConnectionRecords.ts:593` and `SamlRecords.ts:710` exist as claimed. I did not re-run the probe (its container was removed at phase close). `08-ADR-EA-041-DRAFT.md` fixes the order gate, then domain-claim, then per-store keys ascending, with a 17-site lock inventory. `08-lock-sites-check.sh`: `sites=17 missing=0`. |
| 5 | No production `src` change; phase diff is tests, scripts, planning/spec drafts; every gate matches the baseline | VERIFIED | `git diff --name-only 28324954 HEAD -- 'packages/*/src' 'packages/*/package.json' features/package.json 'examples/*/package.json' pnpm-lock.yaml knip.json` is empty. Outside `.planning/` the diff is exactly three files: `OrganizationLiveGate.sql.test.ts` (added), `Session.test.ts`, `scripts/test-pg.sh`. These match the allowlist. The phase-close comparison table in `08-BASELINE.md` has 16 SQLite rows plus the Postgres leg, each with a verdict. I did not re-run the full gate set (see below). |

**Score:** 5/5 truths verified.

### Post-close change: the two added control tests

Commit `e7f62714` (after the phase-close record) adds two unheld controls to `OrganizationLiveGate.sql.test.ts`. They are `control: member-create reaches the hook...` and `control: team-create reaches the hook...`. They run the create with no concurrent delete and assert `{ reached: true, create: "ok", childRows: 1 }`. The two held `it.effect.fails` cases are byte-unchanged in intent: they still assert the orphan-free outcome and still fail today.

Consistency with the phase-close rule (`08-BASELINE.md`, rule 2: counts equal the capture plus the expected additions, and any other difference in passed or skipped tests is "recorded with the files that account for it"):

- The file goes from 2 expected fail to `2 passed | 2 expected fail` on Postgres. I observed `17 passed | 3 expected fail` for this file plus `Session.test.ts`, which is 15 and 1 for Session plus 2 and 2 for the gate file.
- Without a URL, the SQLite leg now skips 4 cases in the file (two held, two controls) and reports `Test Files 1 passed | 1 skipped (2); Tests 15 passed | 1 expected fail | 4 skipped` for the two files.
- The expected-fail count is unchanged (still the two held race cases), so the part of the rule that must not move did not move. The deltas are +2 passed on Postgres and +2 skipped on SQLite, and both are accounted for by one named file.
- The Postgres delta is recorded in `08-REVIEW-DISPOSITION.md` (WR-01, "+2 passed, not drift"). The SQLite skipped delta (+2) is not stated in `08-BASELINE.md` or the disposition. It follows mechanically from the same file, so this is a documentation nit and not a deviation. The phase-close counts in `08-BASELINE.md` are a snapshot at `ac07af3c` and are not rewritten, which fits a baseline file.
- The path allowlist still holds, because the edit is inside the already-allowlisted file. `oxfmt --check` passes for it.

Verdict: consistent with the rule. The change strengthens the measurement, because the controls prove the held cases reach the hook, so their expected failure is the outcome assertion and not a hang. Later phases comparing counts need the numbers `2 passed | 2 expected fail` (Postgres) and `4 skipped` (SQLite) for this file. The `a6512aa1` change is comment-only, and the shipped header now says that `--shm-size=1g` is local, which is accurate.

### Required Artifacts

| Artifact | Status | Details |
|----------|--------|---------|
| `08-BASELINE.md` | VERIFIED | Substantive, 219 lines, with gate tables and the decision. |
| `08-GO-NO-GO.md` | VERIFIED | Rules, then Outcomes, append-only. |
| `packages/organization/test/OrganizationLiveGate.sql.test.ts` | VERIFIED | Real `Rendezvous` + `directory.delete` race, composite assertion, `describe.skipIf` no URL. Held with `it.effect.fails` plus a LIVE-03 comment. |
| `packages/web/test/Session.test.ts` (BASE-03 describe) | VERIFIED | `it.fails` outage case plus two passing pins. |
| `08-ORDER-CENSUS.md` + check script | VERIFIED | Script re-run, `missing=0`. |
| `08-CAPTURE-SITES.md` + check script | VERIFIED | Script re-run, `missing=0`. |
| `08-COLLATION.md` + probe sql/sh | VERIFIED | Output and counts internally consistent. |
| `08-ADR-EA-041-DRAFT.md` + lock check script | VERIFIED | Script re-run, `sites=17 missing=0`. |
| `scripts/test-pg.sh` | VERIFIED | Debian image and `--shm-size=1g`. I ran it with `AWTHAQ_TEST_PG_PORT=55435` and no URL. It started and removed its own container, and `docker ps -a --filter name=awthaq-test-pg-` printed nothing. |

### Key Link Verification

| From | To | Status | Details |
|------|----|--------|---------|
| Race test | `OrganizationHooks.BeforeAddMember` / `BeforeCreateTeam` taps and `OrganizationDirectory.delete` | WIRED | Taps park on `Rendezvous`, and delete runs in between. Both cases ran on real Postgres and produced the recorded assertion diff. |
| Rule file | Test files | WIRED | Rules commit precedes both test commits. The text is unchanged afterwards. |
| Census and capture tables | Check scripts | WIRED | Scripts re-run clean. |
| Draft ADR lock inventory | `packages/*/src` lock sites | WIRED | `lock-sites-check.sh` re-run, 17 of 17 present. |

### Requirements Coverage

Every ID in the plan frontmatters is mapped in REQUIREMENTS.md as `Phase 8, Complete`. No ID mapped to Phase 8 is unclaimed (plans 01 to 06 each claim their own, plan 07 claims all seven). No orphans.

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| BASE-01 | 08-01, 08-07 | SATISFIED | `08-BASELINE.md`, the test-pg.sh decision and the commit `ac07af3c` diff. |
| BASE-02 | 08-02, 08-07 | SATISFIED | Rule before test, red on both cases, held tests re-run by me on Postgres. |
| BASE-03 | 08-03, 08-07 | SATISFIED | Rule before test, red, held `it.fails`. Run by me on both legs. |
| BASE-04 | 08-04, 08-07 | SATISFIED | Census with listing count 30, check script clean. |
| BASE-05 | 08-05, 08-07 | SATISFIED | Site table 59 (42 adopt, 17 exempt), 47/58/59 settled, `core/test` decision. |
| BASE-06 | 08-06, 08-07 | SATISFIED | `08-COLLATION.md` with output recomputed by me. |
| BASE-07 | 08-06, 08-07 | SATISFIED | ADR draft with lock order and inventory. |

### Anti-Patterns Found

None blocking. In the phase's touched files, `TBD`/`FIXME`/`XXX` markers: none found in the test files or the script. The held `it.fails` and `it.effect.fails` cases are deliberate recorded-red tests, each with a comment naming the requirement that flips it (LIVE-03, RES-01).

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Postgres leg for the two new test files | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <both files>` | 2 files passed; 17 passed, 3 expected fail; container removed | PASS |
| SQLite leg for the same files | `env -u AWTHAQ_POSTGRES_URL npx vitest run <both files>` | 1 passed, 1 skipped; 15 passed, 1 expected fail, 4 skipped | PASS |
| Census, capture and lock scripts | the three `08-*-check.sh` scripts | `missing=0` each | PASS |
| No production change | `git diff --name-only 28324954 HEAD -- 'packages/*/src' ...` | empty | PASS |

### Probe Execution

No probe-based verification declared. The collation probe (`08-collation-probe.sh`) needs the phase container, which was removed at close. I verified its recorded output by recomputation instead. SKIPPED, not failed.

### Human Verification Required

None. The recorded Postgres results are local on Debian `postgres:16` 16.16 and have no CI confirmation, because the repository has no git remote. The documents say so ("CI confirmation open"), so this is disclosed and not a gap. The tag floats, and A5 in `08-COLLATION.md` records that.

### Gaps Summary

No gaps. The recorded premises are red for BASE-02 and BASE-03. Red is a valid, rule-conforming outcome, and it is what the phase had to measure. Phase 11 therefore keeps its main scope, and Phase 14 lands RES-01.

Limits of this verification: I did not re-run the 16-gate SQLite suite or the full `pnpm test:pg`. For those I relied on the recorded close table, plus the zero-diff on `packages/*/src`, `knip.json` and dependency files, the three-file allowlist, and the re-run of the two touched test files on both legs. I did not re-run the collation probe.

---

_Verified: 2026-12-01_
_Verifier: Claude (gsd-verifier)_
