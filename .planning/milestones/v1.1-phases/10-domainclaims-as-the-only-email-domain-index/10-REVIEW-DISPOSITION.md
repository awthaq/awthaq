---
phase: 10
review: 10-REVIEW.md
titles: json
findings:
  - id: IN-01
    severity: info
    disposition: fixed
    title: "`ssoProtocolOf`'s `\"oauth\"` mapping and `emailRoute`'s protocol parameter are dead (unchanged)"
  - id: IN-02
    severity: info
    disposition: deferred
    title: "`SamlRecords.refresh` and `RefreshPatch` duplicate `update` and `ConnectionPatch` (unchanged)"
  - id: IN-03
    severity: info
    disposition: deferred
    title: "`list` reads `domainsOf` once per connection (unchanged, performance, out of v1 scope)"
  - id: IN-04
    severity: info
    disposition: skipped
    title: "The \"claim without a stored domain\" label and its remedy assume the live connection belongs to the claim's organization"
  - id: IN-05
    severity: info
    disposition: fixed
    title: "The SAML migration has no test for the live-connection label or the remedy text, and the message text is copy-pasted"
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "A real OIDC upgrade refuses an orphan stored domain, while the changeset says it is dropped and SAML drops it silently"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "Update paths read `domainsOf` after the write and the event"
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "orphan-row migration test pins an outcome a real upgrade cannot reach"
open: 0
total: 8
recorded: 2026-12-02T16:22:15.838Z
---

# Phase 10: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| IN-01 | info | fixed | 68cfaef4: one SAML lookup replaces `emailRoute`/`ssoProtocolOf`; Sso, SsoDiscoveryPins, SsoDanglingClaim green on SQLite and Postgres |
| IN-02 | info | deferred | `SamlRecords` is a public export (`packages/saml/src/index.ts:22`); removing `refresh`/`RefreshPatch` is a breaking API change, not a review fix: needs a changeset `Migration:` line and its own decision |
| IN-03 | info | deferred | Performance only (answers unchanged); a batched read needs a new `DomainClaims`/lifecycle read (`domainsOf` over many ids) with its own tenancy and contract cases |
| IN-04 | info | skipped | Needs a hand-edited claim pointing at another organization's live connection; the message's general remedy ("fix the claims or the connection's domains so both agree") covers it, and the offender line names domain and connection |
| IN-05 | info | fixed | 5f9bbc22: SAML drop case pins both labels, the remedy and the ordering sentence; 12 passed on SQLite and Postgres |
| WR-01 | warning | fixed | 10-REVIEW-FIX.md (not in the current review) |
| WR-02 | warning | fixed | 10-REVIEW-FIX.iter2.md (not in the current review) |
| WR-03 | warning | fixed | 10-REVIEW-FIX.iter2.md (not in the current review) |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
