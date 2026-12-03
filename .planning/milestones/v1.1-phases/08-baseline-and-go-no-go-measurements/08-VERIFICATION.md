---
phase: 08-baseline-and-go-no-go-measurements
verified: 2026-12-03T11:30:00Z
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
covered_digest: "v4:sha256:930971ff78c94edee8c581c231a0c329d3cd1d0fd54783f614c72d13eb6fa64e"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 5/5
  gaps_closed: []
  gaps_remaining: []
  regressions: []
---

# Phase 8: Baseline and go/no-go measurements Verification Report

**Phase Goal:** The maintainer knows, from recorded measurements instead of code reading, which of the milestone's premises hold, how many listings and capture sites are in scope, how Postgres orders non-canonical keys and in what order the locks are taken, before any `src` change.
**Verified:** 2026-12-03
**Status:** passed
**Re-verification:** Yes. The 2026-12-01 report went stale because covered test files were changed by later phases of the same milestone. No phase-8 deliverable is missing or false without a later phase owning the change.

## Why the first report went stale (milestone evolution, not gaps)

Phase 8 is a measurement phase, so its held tests and its point-in-time documents are expected to be overtaken by the phases that act on them. Each change below is owned by a named later phase.

| Phase-8 artifact | What changed | Owning phase and commit | Verdict |
|---|---|---|---|
| `packages/web/test/Session.test.ts`, BASE-03 outage case (`it.fails` held for RES-01) | Flipped to a plain `it`; `getSession` now propagates a `Users` `StoreUnavailable`. The two companion pins (missing user answers `undefined`; `PrincipalResolverWithUserFactsLive` already rejects) are unchanged and green. The file also gained RES-02/RES-03 pins. | Phase 14: `b0eed0cc` (RES-01), `aa1587e7`, `aeb3c4b5`, `0dc5d730`, `554d2f7d` | Expected. The rule recorded in `08-GO-NO-GO.md` said red lands RES-01 in Phase 14, and it did. |
| `packages/organization/test/OrganizationLiveGate.sql.test.ts`, the two held BASE-02 race cases | Header says "held with `it.effect.fails` until LIVE-03 (flipped across plans 11-02..11-05)"; no `it.effect.fails` / `it.fails` remains in either file. The file gained the per-kind hook-gap and both-interleaving cases. | Phase 11: `ce66e9f1`, `f446abd6`, `5070827b`, `3e79da9a`, `8bf540a3`, `fbd868f2`, `54e8a2eb`, `4a9761e8`, `8ec95923` | Expected. Red BASE-02 kept LIVE-01/03 at full scope, and LIVE-03 flipped the held cases. |
| `08-ADR-EA-041-DRAFT.md` and `08-lock-sites-check.sh` | Draft carries a "Superseded (phase 14.1, D-02)" banner; the script prints a notice and `exit 0`s before its checks (body kept as written). The gate key `organization_live:` is now used in `packages/*/src`, which the script's final assertion forbids, so it could not pass at HEAD by design. | Phase 14.1: `340be283`; the order is maintained in `.planning/phases/11-live-organization-write-gate/11-CENSUS.md` section 3 and `spec/decisions/041-domain-store-ports.md` decision 10, Revision 1.11 | Expected. The BASE-07 draft was consumed by Phase 11 (Revision 1.8 applies its order) and then superseded. |
| `08-order-census-check.sh` and `08-capture-sites-check.sh` at HEAD | Both report `missing>0` at HEAD (`A=52 B=5 ... missing=41`; `M1=42 M2=32 M3=20 ... missing=43`). The checks are line-anchored to commit `914ab1b0`; Phase 9 (EVT-02 adopted the recorder, so M1/M2/M3 fall from 64/60/58) and Phase 13 (ORD-01..03 moved every listing's `ORDER BY`) rewrote those lines. | Phase 9, Phase 13 | Expected, and not a gap, see the anchor re-run below. |

**Anchor re-run.** I checked out `914ab1b0` into a temporary worktree (since removed) and ran the three check scripts against the unmodified phase-8 documents there. All three are clean: census `A=45 B=35 rows=42 listings=30 missing=0`; capture sites `M1=64 M2=60 M3=58 sites=59 missing=0`; lock draft (with its superseded `exit 0` stripped for the run) `sites=17 missing=0`. The recorded numbers are therefore still true of the tree they describe. They read as drift only when run against a tree the milestone has since changed.

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Gate baseline (test counts, coverage floors, knip, circular) committed from an untouched tree, plus the `scripts/test-pg.sh` Debian `postgres:16` decision | VERIFIED | `08-BASELINE.md` is unmodified since phase close (`git log` shows only phase-8 commits `cf7cf7e6` and earlier). `scripts/test-pg.sh` at HEAD still uses `postgres:16` with `--shm-size=1g`; its only change since `ac07af3c` is the comment-only `a6512aa1`, also a phase-8 commit. Later full runs match the spirit of the baseline: `pnpm test` at HEAD is 443 files, 7051 passed, 1 expected fail; Phase 14.1 recorded three full-parallel `pnpm test:pg` runs of 7140 passed each (`14.1-08-SUMMARY.md`). The baseline is a snapshot, so later counts differ by the later phases' additions; it is not rewritten. |
| 2 | Race test (member/team create vs org delete, via `Rendezvous`) and web `getSession` `StoreUnavailable` test committed and run on Debian `postgres:16`; outcomes recorded next to a rule written before they ran | VERIFIED | Ordering from git: rules `cf9bd967`, then tests `43a6ace7`/`35242db6`, outcome `2a861d9f`; BASE-03 tests `219933f9`/`e88ddaf3`, outcome `0297e88b`. `git diff cf9bd967 HEAD -- 08-GO-NO-GO.md` removes no line (0 deleted lines), so the rule text is untouched and outcomes only append. Recorded outcomes: BASE-02 red on both cases, BASE-03 red (`resolved: undefined`, not `StoreUnavailable`). At HEAD both test files pass on the SQLite leg (`Session.test.ts` plus `OrganizationLiveGate.sql.test.ts`: `25 passed, 17 skipped`, the skips being the Postgres-only cases). The former red cases are now green by Phase 11 and Phase 14, as the table above records. I did not run the Postgres leg (parallel verifiers; no Docker). Phase 14.1's three full `pnpm test:pg` runs, 7140 passed each, cover it. |
| 3 | `ORDER BY`/memory-sort census (direction, tie-break, memory twin, four unordered listings, exempt reads with reason) and capture-site table (adopt/exempt, 47/58/59 settled, `core/test` decision) committed | VERIFIED | `08-ORDER-CENSUS.md` (listing count 30, 42 `ORD-` rows) and `08-CAPTURE-SITES.md` (59 `EVT-` rows) are unmodified since phase close. Both check scripts are clean at the anchor commit `914ab1b0` (see above). Downstream consumption is evidence the censuses were used as the contract: Phase 9 adopted the "adopt" sites (EVT-02 marked complete), Phase 13 covered the listings (ORD-02 marked complete). |
| 4 | Collation measurement on Debian `postgres:16` for domain-shaped and non-canonical `kid` strings vs JS code-unit order; draft ADR-EA-041 revision fixing the lock order | VERIFIED | `08-COLLATION.md` (verbatim psql output, PG 16.16 Debian `en_US.utf8`) is unmodified since close; the probe sql/sh files are present. The draft ADR is present with the lock order (gate, domain claim, per-store keys ascending) and a 17-site inventory (anchor check `sites=17 missing=0`). It was applied: `spec/decisions/041-domain-store-ports.md` decision 10 carries the gate key and order, Revision 1.8 (Phase 11) through 1.11 (Phase 14.1). The draft's only later edit is the supersession banner. I did not re-run the collation probe (needs a Postgres container); its numbers were recomputed by hand in the first verification. |
| 5 | No production `src` change; phase diff is tests, scripts, planning/spec drafts; every gate matches the baseline | VERIFIED | Measured at the phase-close commit `885ef965`: `git diff --name-only 28324954 885ef965 -- 'packages/*/src' 'packages/*/package.json' features/package.json 'examples/*/package.json' pnpm-lock.yaml knip.json` is empty (0 files), and outside `.planning/` the diff is exactly `OrganizationLiveGate.sql.test.ts`, `Session.test.ts` and `scripts/test-pg.sh`. A diff to HEAD would be meaningless because Phases 9 to 14.1 deliberately changed `src`. The phase-close comparison table in `08-BASELINE.md` has a verdict per gate. |

**Score:** 5/5 truths verified. No behavior-dependent truth is left unexercised (`behavior_unverified: 0`).

### Required Artifacts

| Artifact | Status | Details |
|----------|--------|---------|
| `08-BASELINE.md`, `08-GO-NO-GO.md` | VERIFIED | Present, unchanged since close; GO-NO-GO rules precede outcomes and append-only. |
| `packages/organization/test/OrganizationLiveGate.sql.test.ts` | VERIFIED, evolved | Phase-8 race scenario kept (`describe.skipIf` no Postgres URL); held cases flipped by Phase 11. |
| `packages/web/test/Session.test.ts` (BASE-03 describe) | VERIFIED, evolved | Describe and both companion pins intact; outage case flipped by Phase 14. |
| `08-ORDER-CENSUS.md` + `08-order-census-check.sh` | VERIFIED at anchor | Clean at `914ab1b0`; drift at HEAD owned by Phases 9/13. |
| `08-CAPTURE-SITES.md` + `08-capture-sites-check.sh` | VERIFIED at anchor | Clean at `914ab1b0`; drift at HEAD owned by Phases 9/13. |
| `08-COLLATION.md` + `08-collation-probe.{sh,sql}` | VERIFIED | Present, unchanged. |
| `08-ADR-EA-041-DRAFT.md` + `08-lock-sites-check.sh` | VERIFIED, superseded | Draft applied to the spec by Phase 11, marked superseded by Phase 14.1. |
| `scripts/test-pg.sh` | VERIFIED | Debian `postgres:16`, `--shm-size=1g`, container named `awthaq-test-pg-*`. |

### Key Link Verification

| From | To | Status | Details |
|------|----|--------|---------|
| Rule file | Test files | WIRED | Rules commit precedes both test commits; rule text has 0 deleted lines since. |
| Race test | `OrganizationDirectory.delete` / member and team hooks via `Rendezvous` | WIRED | Still the basis of the Phase 11 cases in the same file. |
| BASE-03 test | `getSession` in `packages/web/src/Session.ts` | WIRED | Test passes at HEAD against the RES-01 fix. |
| Census / capture tables | check scripts | WIRED at anchor | Clean at `914ab1b0`. |
| Lock draft | ADR-EA-041 decision 10 | WIRED | Order applied in the spec and carried to 1.11. |

### Requirements Coverage

All seven IDs are claimed by plan frontmatter (08-01 BASE-01; 08-02 BASE-02; 08-03 BASE-03; 08-04 BASE-04; 08-05 BASE-05; 08-06 BASE-06 and BASE-07; 08-07 all seven) and mapped `Phase 8 | Complete` in `REQUIREMENTS.md`. No orphans: no other ID maps to Phase 8.

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| BASE-01 | 08-01, 08-07 | SATISFIED | `08-BASELINE.md`; `scripts/test-pg.sh` on Debian `postgres:16`. |
| BASE-02 | 08-02, 08-07 | SATISFIED | Rule before test, recorded red; downstream LIVE-03 (Phase 11) consumed it. |
| BASE-03 | 08-03, 08-07 | SATISFIED | Rule before test, recorded red; RES-01 (Phase 14) consumed it. |
| BASE-04 | 08-04, 08-07 | SATISFIED | Census, 30 listings; ORD-02 consumed it. |
| BASE-05 | 08-05, 08-07 | SATISFIED | 59 sites, 47/58/59 settled; EVT-02 consumed it. |
| BASE-06 | 08-06, 08-07 | SATISFIED | `08-COLLATION.md`. |
| BASE-07 | 08-06, 08-07 | SATISFIED | Draft ADR; applied as ADR-EA-041 decision 10 (Revision 1.8). |

### Anti-Patterns Found

None blocking. The two test files have no `it.fails` / `it.effect.fails` left. A debt-marker grep (`TBD|FIXME|XXX`) over the three covered code files was not repeated beyond the first report, which found none; the later phases that edited them ran their own review gates.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Both phase-8 test files at HEAD, SQLite leg | `env -u AWTHAQ_POSTGRES_URL npx vitest run packages/web/test/Session.test.ts packages/organization/test/OrganizationLiveGate.sql.test.ts` | `25 passed, 17 skipped (42)` | PASS |
| Check scripts at the phase anchor `914ab1b0` | worktree run of the three `08-*-check.sh` | `missing=0` each | PASS |
| Check scripts at HEAD | same scripts in the main tree | `missing=41`, `missing=43`, lock script a no-op | Drift, owned by Phases 9/13/14.1 |
| `GO-NO-GO` rules untouched | `git diff cf9bd967 HEAD -- 08-GO-NO-GO.md` deleted-line count | 0 | PASS |
| No `src` change in phase 8 | `git diff --name-only 28324954 885ef965 -- 'packages/*/src' ...` | 0 files | PASS |

### Probe Execution

No probe-based verification is declared. `08-collation-probe.sh` needs a Postgres container; skipped because of the no-Docker constraint, not failed.

### Human Verification Required

None. The Postgres results are local, on Debian `postgres:16` 16.16, because the repository has no git remote; the documents disclose "CI confirmation open".

### Gaps Summary

No gaps. Every phase-8 deliverable exists and is true of the commit it measures; every divergence at HEAD is a deliberate later-phase change with a named owner.

Limits of this verification: I did not run Postgres (`pnpm test:pg`, the collation probe), the 16-gate SQLite suite, or `tsc`. Evidence for those is the latest recorded runs cited in the truths.

---

_Verified: 2026-12-03_
_Verifier: Claude (gsd-verifier)_
