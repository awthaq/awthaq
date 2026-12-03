---
"@awthaq/ports": minor
"@awthaq/sql": minor
"@awthaq/test": minor
"@awthaq/organization": minor
"@awthaq/saml": minor
"@awthaq/scim": minor
"@awthaq/webhooks": minor
"@awthaq/api-key": minor
"@awthaq/device-authorization": minor
"@awthaq/jwt": minor
"@awthaq/admin": minor
"@awthaq/passkey": minor
---

Every Records listing now declares its order once, and the memory comparator and the SQL `ORDER BY` both derive from that declaration (BEH-EA-036). `@awthaq/ports` adds `Keyset.Order`, `Keyset.OrderKey`, `Keyset.Text`, `Keyset.TextOf`, `Keyset.sorted` and `Keyset.reverse`, and `Keyset.Declaration` is now an `Order` plus `cursorOf`; `@awthaq/sql` adds `KeysetSql.orderBy`; `@awthaq/test` adds the `list` verdict to `RecordsContract`, whose runner generates an equal-`createdAt` case from the declared order on memory, SQLite and Postgres. Each plugin records module exports the order it declared (`pageOrder`, `membershipOrder`, `teamOrder`, `endpointOrder`, `signingKeyOrder`, `credentialOrder` and the others the module's listings use).

The nine listings that had no order (invitations by organization, email and inviter, organization roles, memberships by user, team members, teams by user, SAML sessions, organizations by id) and passkey credentials now return `(createdAt, id)` ascending. `OrganizationRecords.listByIds` returns organizations in that chronological order, not the order of its `ids` argument, each organization once. Webhook ids compare by code unit on every adapter. Membership `offset` and SCIM `startIndex` keep their offset paging, with the `ORDER BY` derived from the declared order. `kid`, `clientId` and authenticator credential ids are collation-defined text: their order is asserted self-consistent per backend, and `COLLATE` stays unused.

Migration: `Keyset.chronological` is removed; declare a `Keyset.Order` with `Keyset.key` and sort with `Keyset.sorted(order, rows)` (`Keyset.reverse(order)` for the opposite direction), and in SQL write `ORDER BY ${KeysetSql.orderBy(order)(sql)}`.

Migration: `Keyset.key` requires `text: "canonical" | "collation"` on a key whose value is a string (`canonical` for minted lowercase UUIDv7 ids, `collation` for any other text) and refuses `text` on a key of another type.

Migration: in a `RecordsContract` suite an operation that returns an array, a `Keyset.Page` or `{ items }` moves from `read` to `list: { order, arrange, cases }` (or `list: { unordered: "<reason>", cases }` when it promises no order); `read` no longer type-checks for it.

No wire, cursor, schema or index change.
