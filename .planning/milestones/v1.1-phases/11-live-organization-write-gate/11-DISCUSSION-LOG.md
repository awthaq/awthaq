# Phase 11: Live-organization write gate - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-02
**Phase:** 11-live-organization-write-gate
**Areas discussed:** Gate module, Gated operations, Team-create roster veto

---

## Gate module

| Option | Description | Selected |
|--------|-------------|----------|
| Exposed `OrganizationLiveGate` service | One exposed gate module (`child`/`deletion`), used by the organization stores, the lifecycle and SCIM; the liveness knowledge lives once | ✓ |
| Records method | `OrganizationRecords.withLive` called per store; SCIM still has to go through the lifecycle | |
| Primitive + re-checks | A shared-lock `SqlStore` primitive and a re-check repeated at each site | |

**User's choice:** Accept (Recommended)

---

## Gated operations

| Option | Description | Selected |
|--------|-------------|----------|
| Inserts only | Every write that inserts an organization-owned row; updates, removes, cascades, erasure, connection remove and reads exempt with reasons in the census | ✓ |
| Every child write | Uniform rule; updates racing a delete answer "gone"; more locks | |

**User's choice:** Inserts only (Recommended)

---

## Team-create roster veto

| Option | Description | Selected |
|--------|-------------|----------|
| Move before the transaction | Team id generated ahead, payload unchanged; a hook that reads the team no longer finds it (documented, changeset); no exception to "no veto hook under any lock" | ✓ |
| Record the exception | Hook semantics unchanged; a slow roster hook holds the team lock and the shared gate and delays deletion | |

**User's choice:** Move before (Recommended)

---

## Decided autonomously

[auto] [Gate] — Q: "Which SQL primitive takes the shared lock?" → Selected: "A shared twin of `SqlStore.atomically` in `@awthaq/sql`, no-op on SQLite" (reversible technical — decided autonomously: additive, unpublished package)
[auto] [Gate] — Q: "How does a gate refusal reach callers?" → Selected: "One internal tagged failure, mapped at each surface to today's answer" (reversible technical — decided autonomously: internal; LIVE-04 pins the surfaces)
[auto] [SCIM] — Q: "How does SCIM connection create get the gate?" → Selected: "Directly; the `scimProtocol` descriptor and SCIM's `lifecycle.create` use are deleted" (reversible technical — decided autonomously: local to `ScimConnections.ts`)
[auto] [SCIM] — Q: "Are `scim_resource` mapping rows gated?" → Selected: "Only inside a gated unit (`attach`)" (reversible technical — decided autonomously: standalone gating is a REQUIREMENTS future item)
[auto] [Tests] — Q: "What shape do the race tests take?" → Selected: "Per gated kind, both interleavings, exact counts, held cases flip, SQLite twins, three full-parallel Postgres runs" (reversible technical — decided autonomously: tests only)
[auto] [Tests] — Q: "Where does the lock-waiter helper live?" → Selected: "`@awthaq/test` beside `Rendezvous`" (reversible technical — decided autonomously: test helper)
[auto] [Spec] — Q: "What form do the spec changes take?" → Selected: "ADR-EA-041 Revision 1.8 from the Phase 8 draft plus census and guarantee table; census table with a cross-check script" (reversible technical — decided autonomously: documents)

## Claude's Discretion

None.

## Deferred Ideas

- Gating `saml_sp_key`, `saml_session`, `ActiveContextRecords` and standalone `scim_resource` writes
- A one-off audit of pre-gate orphan rows
- Hiding suspended organizations from `Sso` discovery
