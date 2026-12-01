---
phase: "08"
slug: "baseline-and-go-no-go-measurements"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-01"
---

# Phase 08 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

The phase changes no production `src` (`git diff --name-only 28324954 HEAD -- 'packages/*/src'` prints nothing). Its threats concern the measurement process: which database the tests hit, what gets staged, and whether recorded outcomes can be trusted. Two rows (T-08-06, T-08-07) are pre-existing product defects the phase measured; they are transferred to the phases that fix them.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Test runner → local Docker Postgres | Postgres-only suites connect through `AWTHAQ_POSTGRES_URL`; this machine also runs unrelated `dawa-*` databases on 55432/55433 | Test data; a throwaway local credential |
| Working tree → git history | Commits from a tree holding untracked tool directories (`.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/`) | Planning documents, tests, one script |
| Measurement → decision record | `08-GO-NO-GO.md` outcomes decide Phase 11 and Phase 14 scope | Go/no-go rules and recorded outcomes |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-08-01 | Tampering | `AWTHAQ_POSTGRES_URL` target (08-01) | high | mitigate | Dedicated `awthaq-p8-pg` on 55434; `docker port` checked before each run (08-BASELINE.md:13); `dawa-*` containers still running at close | closed |
| T-08-02 | Information disclosure | git staging of `08-BASELINE.md` | medium | mitigate | No `.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/` or `prototype-devtools` path in `git diff --name-only 28324954 HEAD` | closed |
| T-08-03 | Repudiation | baseline provenance | medium | mitigate | Precondition diff and `git status --short` recorded before and after (08-BASELINE.md:3-4) | closed |
| T-08-04 | Repudiation | `08-GO-NO-GO.md` rule text | high | mitigate | Rules commit `cf9bd967` is an ancestor of the first test commit `43a6ace7`; `git diff --numstat cf9bd967 HEAD` on the file: 140 added, 0 removed | closed |
| T-08-05 | Repudiation | `.fails` hold in `OrganizationLiveGate.sql.test.ts` | high | mitigate | Unwrapped runs and diffs recorded verbatim (08-GO-NO-GO.md:62-73) under the measurement-validity clause (:27) | closed |
| T-08-06 | Tampering | child rows written into a deleted organization (pre-existing defect) | high | transfer | Owned by Phase 11 (LIVE-01/03); the held test names LIVE-03 (`OrganizationLiveGate.sql.test.ts:6,46,105`) | closed |
| T-08-07 | Spoofing / DoS | `getSession` signed-out on a `Users` outage (pre-existing defect) | high | transfer | Owned by RES-01 (Phase 14); held case in `Session.test.ts:510` names RES-01 | closed |
| T-08-08 | Repudiation | `it.fails` hold of the outage case | high | mitigate | Unwrapped diff `{ resolved: undefined }` vs `{ rejected: "StoreUnavailable" }` recorded in 08-GO-NO-GO.md `### BASE-03 outcome` | closed |
| T-08-09 | Tampering | `08-ORDER-CENSUS.md` completeness | medium | mitigate | `08-order-census-check.sh` exits 0 (`missing=0`); mutation run recorded (08-ORDER-CENSUS.md:128) | closed |
| T-08-10 | Tampering | probe files under `packages/` | medium | mitigate | `git status --short -- packages` prints nothing; no `packages/test/lib/zzProbe.*` | closed |
| T-08-11 | Tampering | `08-CAPTURE-SITES.md` completeness | medium | mitigate | `08-capture-sites-check.sh` exits 0 (`sites=59 missing=0`); mutation run recorded (08-CAPTURE-SITES.md:163) | closed |
| T-08-12 | DoS (later deadlock) | lock order in `08-ADR-EA-041-DRAFT.md` | medium | mitigate | `08-lock-sites-check.sh` exits 0 (`sites=17 missing=0`); acquire-once and no-upgrade rules written (draft :13, :55) | closed |
| T-08-13 | Tampering / DoS | Docker cleanup | high | mitigate | Only `awthaq-p8-pg` removed by exact name; no `awthaq*` container remains; all five `dawa-*` containers still running | closed |
| T-08-14 | DoS | `scripts/test-pg.sh` after the switch | medium | mitigate | End-to-end run of the switched script recorded in 08-07-SUMMARY.md; `pnpm check:contract-tests` exit 0; default port unchanged | closed |
| T-08-15 | Tampering | `AWTHAQ_POSTGRES_URL` target (08-02) | high | mitigate | Same as T-08-01; 08-02-SUMMARY.md Threat Flags | closed |
| T-08-16 | Information disclosure | git staging (08-02) | medium | mitigate | One named file per commit; phase diff has no forbidden path | closed |
| T-08-17 | Information disclosure | git staging (08-03) | medium | mitigate | As T-08-16 | closed |
| T-08-18 | Repudiation | `08-GO-NO-GO.md` rule text (08-03) | high | mitigate | As T-08-04 (ancestry and 0 removed lines) | closed |
| T-08-19 | Information disclosure | git staging (08-04) | medium | mitigate | As T-08-16; 08-04-SUMMARY.md Threat Flags | closed |
| T-08-20 | Information disclosure | git staging (08-05) | medium | mitigate | As T-08-16 | closed |
| T-08-21 | Tampering | collation probe target container | high | mitigate | Probe defaults to `awthaq-p8-pg`, `docker port` checked; TEMP tables only (08-COLLATION.md) | closed |
| T-08-22 | Information disclosure | git staging (08-06) | medium | mitigate | As T-08-16 | closed |
| T-08-23 | Tampering | `AWTHAQ_POSTGRES_URL` target (08-07) | high | mitigate | Switched-script check ran with the URL unset on its own container (port 55435), trap removed it | closed |
| T-08-24 | Information disclosure | git staging (08-07) | medium | mitigate | As T-08-16; allowlist proof covers the whole phase diff | closed |
| T-08-SC | Tampering | npm/pip/cargo installs | low | accept | No package installed, added or upgraded in this phase | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-08-01 | T-08-SC | No dependency changes in a measurement-only phase | plan-time register (all plans) | 2026-12-01 |

*Accepted risks do not resurface in future audit runs.*

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-01 | 25 | 25 | 0 | secure-phase (L1 short-circuit, orchestrator) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-01
