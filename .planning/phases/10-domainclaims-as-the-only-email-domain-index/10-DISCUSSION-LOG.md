# Phase 10: DomainClaims as the only email-domain index - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-02
**Phase:** 10-DomainClaims as the only email-domain index
**Areas discussed:** Migrations and data, Read side on the exposed lifecycle

---

## Migrations and data

| Option | Description | Selected |
|--------|-------------|----------|
| Accept recommended | One release (UNIQUE migration, then each plugin re-backfills, verifies and drops its table); the pre-check fails the migration naming duplicate domain, protocol and connection ids | ✓ |
| Change Q1 | Expand/contract: stop reading the two domain tables now, drop them in a later release | |
| Change Q2 | Auto-deduplicate: keep the oldest connection's claim and delete the others | |
| Discuss deeper | Go through the migration questions one at a time | |

**User's choice:** Accept recommended
**Notes:** None.

---

## Read side on the exposed lifecycle

| Option | Description | Selected |
|--------|-------------|----------|
| Accept recommended | `routes(domain)` (at most one connection per protocol) and `domainsOf(connectionId)` ascending; stored `"oauth"` and `SsoProtocol` `"oidc"` unchanged, `Sso` maps at its boundary; caller-supplied `previous` removed with a `Migration:` changeset | ✓ |
| Change Q1 | Per-protocol `route(domain, protocol)` returning an optional connection | |
| Change Q2 | Migration rewriting stored `"oauth"` to `"oidc"` and changing the `DomainClaims` vocabulary | |
| Change Q3 | Keep `previous` as an optional, ignored argument | |

**User's choice:** Accept recommended
**Notes:** None.

---

## Decided autonomously

[auto] [Tests] — Q: "Where does the red duplicate test live?" → Selected: "A DomainClaims records-contract case run on memory, SQLite and Postgres, committed red before the migration" (reversible technical — decided autonomously: test layout only)
[auto] [Tests] — Q: "Where do the ConnectionDomainTaken / SamlDomainTaken cases go once the per-protocol tables are gone?" → Selected: "Into the lifecycle suite, answers byte-identical" (reversible technical — decided autonomously: test layout; answers pinned by DOM-04)
[auto] [Tests] — Q: "How is 'Sso does not read claims directly' kept?" → Selected: "Extend RecordsBoundary.test.ts: Sso.ts imports neither DomainClaims nor organization records" (reversible technical — decided autonomously: one assertion)
[auto] [Reads] — Q: "How do connection reads get emailDomains?" → Selected: "Composed from the claim table inside the records read, no SQL view; domains sorted in JS" (reversible technical — decided autonomously: no persisted object is created)
[auto] [Reads] — Q: "Does discovery take the claim lock?" → Selected: "No, as today" (reversible technical — decided autonomously: matches current behaviour)
[auto] [Ordering] — Q: "How are domains ordered?" → Selected: "JS sort, following the COLLATE 'C' lock-out" (reversible technical — decided autonomously: follows a locked decision)
[auto] [Migrations] — Q: "How are the re-backfills written?" → Selected: "INSERT ... ON CONFLICT DO NOTHING (Postgres) / INSERT OR IGNORE (SQLite)" (reversible technical — decided autonomously: SQL inside one unshipped migration)
[auto] [Release] — Q: "How is the CI Postgres confirmation recorded with no git remote?" → Selected: "CI confirmation open plus a local Debian postgres:16 run, as Phase 8 did" (reversible technical — decided autonomously: process note only)

## Claude's Discretion

Plan split, file names, helper placement and test harness details, under the standing rule: the cleanest end state, complexity accepted.

## Deferred Ideas

None.
