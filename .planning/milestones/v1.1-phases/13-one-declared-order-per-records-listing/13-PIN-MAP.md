# Phase 13 record order pin map (ORD-03)

**Phase base:** `29778433`
**Rule:** the four files `packages/{organization,saml,scim,webhooks}/test/RecordOrderPins.test.ts` are deleted only in the 13-10 commit whose body carries the output of `bash .planning/phases/13-one-declared-order-per-records-listing/13-pin-map-check.sh --run` (taken before the deletion) and the mutation log of the `## Mutation shapes` below. Until that commit the pins stay as they are, unedited.
**Check:** `bash .planning/phases/13-one-declared-order-per-records-listing/13-pin-map-check.sh` (static: the pin titles in the four files equal the pin titles in this table, 11 rows) and its `--run` mode (every pin test and every mapped generated test passes, on memory and on SQL).

The pin titles are copied verbatim from the files. `Generated title` is the exact title the 13-02 runner gives the generated case of a `list` verdict, `<operation> [list]: the declared order (<column> <direction>, ...) on tied rows`, with the keys the pin asserts, so the deletion proof also fixes the declared keys. `Store key` is the `RecordsContract` suite key; the generated case registers under `RecordsContract: <store key> (<mode>)`.

| # | Pin file | Pin title | Store key | Operation | Generated title | Shape | Adopting plan |
|---|----------|-----------|-----------|-----------|-----------------|-------|---------------|
| 1 | organization | `ConnectionRecords.listByOrganization: time first, then id, ascending` | `awthaq/organization/records/ConnectionRecords` | `listByOrganization` | `listByOrganization [list]: the declared order (createdAt asc, id asc) on tied rows` | asc | 13-05 |
| 2 | organization | `TeamRecords.getDescendants: depth first, then (createdAt, id) within a level` | `awthaq/organization/records/TeamRecords` | `getDescendants` | `getDescendants [list]: the declared order (c.depth asc, t.createdAt asc, t.id asc) on tied rows` | CTE | 13-05 |
| 3 | organization | `TeamRecords.getSubtree: the team, then its descendants in that order` | `awthaq/organization/records/TeamRecords` | `getSubtree` | `getSubtree [list]: the declared order (c.depth asc, t.createdAt asc, t.id asc) on tied rows` | CTE | 13-05 |
| 4 | saml | `SamlRecords.listByOrganization: time first, then id, ascending` | `awthaq/saml/records/SamlRecords` | `listByOrganization` | `listByOrganization [list]: the declared order (createdAt asc, id asc) on tied rows` | asc | 13-06 |
| 5 | saml | `SamlRecords.listSpKeys: newest first, then id descending` | `awthaq/saml/records/SamlRecords` | `listSpKeys` | `listSpKeys [list]: the declared order (createdAt desc, id desc) on tied rows` | desc | 13-06 |
| 6 | scim | `ScimRecords.listConnections: time first, then id, ascending` | `awthaq/scim/records/ScimRecords` | `listConnections` | `listConnections [list]: the declared order (createdAt asc, id asc) on tied rows` | asc | 13-06 |
| 7 | scim | `ScimRecords.list orders a connection's links by (createdAt, resourceId)` | `awthaq/scim/records/ScimRecords` | `list` | `list [list]: the declared order (createdAt asc, resourceId asc) on tied rows` | offset | 13-06 |
| 8 | scim | `ScimRecords.linksOfResource orders by (createdAt, connectionId)` | `awthaq/scim/records/ScimRecords` | `linksOfResource` | `linksOfResource [list]: the declared order (createdAt asc, scimConnectionId asc) on tied rows` | asc | 13-06 |
| 9 | webhooks | `WebhookRecords.listEndpoints: time first, then id, ascending` | `awthaq/webhooks/records/WebhookRecords` | `listEndpoints` | `listEndpoints [list]: the declared order (createdAt asc, id asc) on tied rows` | asc | 13-07 |
| 10 | webhooks | `WebhookRecords.listEnabledEndpoints: time first, then id, ascending` | `awthaq/webhooks/records/WebhookRecords` | `listEnabledEndpoints` | `listEnabledEndpoints [list]: the declared order (createdAt asc, id asc) on tied rows` | asc | 13-07 |
| 11 | webhooks | `WebhookRecords.listBySubject: time first, then id, ascending` | `awthaq/webhooks/records/WebhookRecords` | `listBySubject` | `listBySubject [list]: the declared order (createdAt asc, id asc) on tied rows` | asc | 13-07 |

## Mutation shapes

For 13-10, one mutation per distinct shape, made on a scratch copy outside the repo (never in the working tree), each shown failing both the pin and its generated case before the deletion:

- asc: row 1 (`ConnectionRecords.listByOrganization`)
- desc: row 5 (`SamlRecords.listSpKeys`)
- offset: row 7 (`ScimRecords.list`)
- CTE: row 2 (`TeamRecords.getDescendants`)
- collation: `SigningKeyRecords.listVerifiable` (no pin: its generated case alone, with `kid` strings that differ between code-unit order and the database collation)

## Check runs

All runs at HEAD `c1c33893` plus this map (only `.planning/` differs from the phase base `29778433`). Mutated copies were written under `${TMPDIR:-/tmp}/awthaq-p13-mut/`, never inside the repo.

**(1) Static mode, exit 0:** `bash .planning/phases/13-one-declared-order-per-records-listing/13-pin-map-check.sh` printed `ok <title>` for each of the 11 pin titles and nothing else.

**(2) Mutation, row 5 removed, exit 1:** `PIN_MAP_DOC=<copy without the row of SamlRecords.listSpKeys> bash .../13-pin-map-check.sh` names the listSpKeys title (the other ten lines are `ok`):

```text
MISSING SamlRecords.listSpKeys: newest first, then id descending
MISSING the map has 10 rows, not 11
```

**(3) Run mode at the base, exit 1:** `bash .../13-pin-map-check.sh --run` runs vitest over `Contract.test.ts` and `RecordOrderPins.test.ts` of the four packages. Every pin test passed on memory and on SQL (no `pin test` item is missing); every row lacks only its generated test, because no `list` case exists yet:

```text
MISSING 1 generated test (memory), generated test (sql)
MISSING 2 generated test (memory), generated test (sql)
MISSING 3 generated test (memory), generated test (sql)
MISSING 4 generated test (memory), generated test (sql)
MISSING 5 generated test (memory), generated test (sql)
MISSING 6 generated test (memory), generated test (sql)
MISSING 7 generated test (memory), generated test (sql)
MISSING 8 generated test (memory), generated test (sql)
MISSING 9 generated test (memory), generated test (sql)
MISSING 10 generated test (memory), generated test (sql)
MISSING 11 generated test (memory), generated test (sql)
```

**(4) Case-name keeper, exit 0 on the untouched suites, exit 1 on an edited scratch copy:** `bash .../13-cases-kept.sh packages/organization/test/contract/InvitationRecords.ts packages/webhooks/test/contract/WebhookRecords.ts`

```text
kept packages/organization/test/contract/InvitationRecords.ts
kept packages/webhooks/test/contract/WebhookRecords.ts
```

Then `CASES_FILE_ROOT=<scratch root holding InvitationRecords.ts with "refuses" edited to "REFUSES" in the case at line 226> bash .../13-cases-kept.sh packages/organization/test/contract/InvitationRecords.ts`:

```text
LOST packages/organization/test/contract/InvitationRecords.ts: "pendingWithin refuses at the inviter's limit (InvitationRecords/LimitReached); a settled one frees a slot"
```
