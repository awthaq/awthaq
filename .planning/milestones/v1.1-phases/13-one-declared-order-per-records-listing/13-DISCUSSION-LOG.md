# Phase 13: One declared order per Records listing - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-02
**Phase:** 13-one-declared-order-per-records-listing
**Areas discussed:** Declaration API, Orders callers see

---

## Declaration API

| # | Question | Recommended | Alternative | Selected |
|---|----------|-------------|-------------|----------|
| 1 | Unpaged-list declaration | New keys-only `Keyset.Order<Row>`; `Declaration` = `Order` + `cursorOf` | Reuse `Declaration` with `Cursor = never` | Recommended |
| 2 | Canonical vs collation-defined | `text: "canonical" \| "collation"` on `Keyset.key`, required for string values | A per-listing map of text keys | Recommended |
| 3 | Contract refusal | New `list` verdict carrying the order; array/Page operations cannot take `read` | Keep `read`, refuse at runtime | Recommended |
| 4 | `Keyset.chronological` | Remove with a `Migration:` line | Keep as deprecated alias | Recommended |

**User's choice:** Accept all (Recommended)

---

## Orders callers see

| # | Question | Recommended | Alternative | Selected |
|---|----------|-------------|-------------|----------|
| 1 | Nine unordered listings | `(createdAt, id)` ascending | `id` ascending only | Recommended |
| 2 | `OrganizationRecords.listByIds` | Chronological | Order of the `ids` argument | Recommended |

**User's choice:** Accept all (Recommended)

---

## Decided autonomously

[auto] [Pins] — Q: "In what order do pins, generated cases and src changes land?" → Selected: "Pins and generated cases before any src move; RecordOrderPins deleted only in the proving commit" (reversible technical — decided autonomously: test and process only)
[auto] [Census] — Q: "Which census is authoritative?" → Selected: "BASE-04 refreshed at the Phase 13 base, 28 listings, adapted check script" (reversible technical — decided autonomously: planning artifact)
[auto] [Webhooks] — Q: "How is localeCompare removed?" → Selected: "Code-unit id compare; claimDue stays exempt; listDeliveries declares id desc" (reversible technical — decided autonomously: internal comparator)
[auto] [Collation] — Q: "How are kid and clientId keys treated?" → Selected: "Collation-defined, COLLATE 'C' unused, kid follow-up closed as accepted" (reversible technical — decided autonomously: fixed by the roadmap)
[auto] [Team CTE] — Q: "Are the depth-ordered Team reads supported or exempt?" → Selected: "Research decides; exempt with a reason if qualified columns or mixed direction are unsupported" (reversible technical — decided autonomously: internal SQL)

---

## After research (open questions)

| # | Question | Recommended | Alternative | Selected |
|---|----------|-------------|-------------|----------|
| OQ-1 | Team depth-ordered reads | Supported (`{ team, depth }` rows, qualified columns) | Exempt with reason | Recommended |
| OQ-2 | `PasskeyCredentials.listByUser` | Adopt `(createdAt, id)`, id `text: "collation"` | Exempt, unordered | Recommended |
| Names | Public API names | `Keyset.Order`, `OrderKey`, `Text`, `sorted`, `reverse`, `KeysetSql.orderBy`, `list` verdict with `arrange` | Planner picks | Recommended |

[auto] [Order] — Q: "Does findCurrent derive from the listing's order?" → Selected: "Yes; claimDue stays exempt" (reversible technical — decided autonomously: internal call site)
[auto] [Index] — Q: "Do the new ORDER BYs get indexes?" → Selected: "No index, no migration" (reversible technical — decided autonomously: nothing added)
