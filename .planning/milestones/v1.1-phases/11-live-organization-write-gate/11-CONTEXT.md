# Phase 11: Live-organization write gate - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

A child row cannot be written into an organization that is gone or suspended, on Postgres, through one gate shared by the connection lifecycle, SCIM and every organization child write (LIVE-01..05). BASE-02 went red on both cases (`08-GO-NO-GO.md`), so the phase keeps its main scope: LIVE-01/03 run, and LIVE-05 records that the shrink path was not taken. The gate lands on the lifecycle as Phase 10 rewrote it (branch `gsd/phase-11`, stacked on the unmerged `gsd/phase-10`).

Already decided and not reopened: shared advisory lock for child writers and exclusive for deletion; SQLite keeps the re-check without a lock; memory stays sequential (ADR-EA-041 decision 9); suspension takes no gate lock (a write already past the in-lock re-check may complete, documented); key `organization_live:org:<id>` and the lock order (gate, then `organization_domain_claim:org:<id>`, then per-store keys ascending) from `.planning/phases/08-baseline-and-go-no-go-measurements/08-ADR-EA-041-DRAFT.md`; no IO or veto hook under any lock; refusal answers per surface and the early check before veto hooks (BEH-EA-287) unchanged; no foreign keys, `SERIALIZABLE` or `FOR UPDATE`.

</domain>

<decisions>
## Implementation Decisions

### Gate module
- One `OrganizationLiveGate` service in `@awthaq/organization`, exposed through `Organization` beside `OrganizationConnectionLifecycle` (ADR-EA-040): `child(organizationId)(effect)` runs `effect` in one transaction holding the gate shared and re-checking liveness inside it; `deletion(organizationId)(effect)` holds the gate exclusively; memory and SQLite twins re-check only. The organization stores' insert paths, the connection lifecycle and SCIM call it; the liveness knowledge lives in this one module — **Reversibility:** costly — an exposed cross-plugin interface that SCIM and the lifecycle build on, and the Postgres race proofs are written against it

### Gated operations
- Every write that inserts an organization-owned row takes the gate: member add (including invitation accept and SCIM provisioning), team create and team-member add, invitation create, role create, connection create, connection update when it claims domains (it inserts claim rows), SCIM connection create. Updates and removes of existing rows, cascade deletes, erasure, connection remove and reads are exempt, each listed in the census with its reason (the cascade deletes what they touch, so they cannot orphan) — **Reversibility:** costly — it fixes the census and the per-backend guarantee table in ADR-EA-041 Revision 1.8

### Team-create roster veto
- `BeforeAddTeamMember` for the initial roster moves before team create's transaction: the team id is generated ahead and handed to `createTeam`, the hook payload shape is unchanged, and a hook that reads the team no longer finds it (documented, with a changeset). The rule "no veto hook under any lock" holds without exception; `options.attach` stays inside the unit (it writes rows, no IO) — **Reversibility:** costly — a plugin-author-visible hook timing contract and a `TeamRecords.createTeam` input change

### Decided autonomously
- [Gate] Q: "Which SQL primitive takes the shared lock?" → Selected: "A shared twin of `SqlStore.atomically` in `@awthaq/sql` (`pg_advisory_xact_lock_shared`), no-op on SQLite" — additive, unpublished package
- [Gate] Q: "How does a gate refusal reach callers?" → Selected: "One internal tagged failure from the gate, mapped at each surface to the answer it gives today" — internal; LIVE-04 pins the surfaces
- [SCIM] Q: "How does SCIM connection create get the gate (LIVE-02)?" → Selected: "It calls the gate directly; the `scimProtocol` descriptor and SCIM's `lifecycle.create` use are deleted" — local to `packages/scim/src/ScimConnections.ts`
- [SCIM] Q: "Are `scim_resource` mapping rows gated?" → Selected: "Only as part of a gated unit (`attach`), never on their own" — REQUIREMENTS lists standalone gating as a future item
- [Tests] Q: "What shape do the race tests take?" → Selected: "One Postgres race per gated kind in both interleavings (create holding the gate, delete holding it), exact outcome and row counts, zero `StoreUnavailable`; the two held `it.effect.fails` cases flip in the gate commit; a SQLite twin per kind; three consecutive full-parallel `pnpm test:pg` runs recorded" — tests only
- [Tests] Q: "Where does the lock-waiter helper live?" → Selected: "One `waitForAdvisoryWaiter` in `@awthaq/test` beside `Rendezvous`, replacing the file-local copies" — test helper
- [Spec] Q: "What form do the spec changes take?" → Selected: "ADR-EA-041 Revision 1.8 applied once from the Phase 8 draft, plus the census and a per-backend guarantee table; the census is a markdown table in the phase directory with `file:line` and a cross-check script, as Phase 8 did" — documents

### Claude's Discretion
- None beyond the autonomous decisions above.

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `SqlStore.atomically(sql, key)` (`packages/sql/src/SqlStore.ts:65`): `SqlTransaction.transactional` plus `pg_advisory_xact_lock(hashtextextended(key, 0))` via `onDialectOrElse`, no-op on SQLite; the shared twin follows it.
- `OrganizationConnectionLifecycle` (`packages/organization/src/OrganizationConnectionLifecycle.ts`): `requireActive` early check (`:298`) and the in-lock re-check under the claim lock (`:308`), the precedent the gate generalises; `unit` wraps `transaction.withTransaction`.
- Race harness: `packages/test/src/Rendezvous.ts`; `waitForAdvisoryWaiter` is file-local today in `packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts` and a SCIM test.
- Held red races: `OrganizationLiveGate.sql.test.ts` (member-create and team-create vs organization delete, `it.effect.fails`, plus two unheld controls).
- Lock inventory and order: `08-ADR-EA-041-DRAFT.md` (17 sites, `08-lock-sites-check.sh`).

### Established Patterns
- Exposed system interfaces (ADR-EA-040): `Organization` `exposes: { services: OrganizationSystem.services, layer: OrganizationSystem.layer }` (`packages/organization/src/Organization.ts:136`); SCIM and Sso consume the lifecycle this way.
- Atomic-primitive rule (ADR-EA-041 decision 9, `docs/plugin-authoring.md:243`): the record method that writes decides; system modules keep an early check before their veto hook.
- Organization delete (`packages/organization/src/OrganizationDirectory.ts:338`): early `requireActive`, `BeforeDeleteOrganization` veto, then one transaction running the five-table cascade, the `OrganizationDeletion` contributions and `orgs.delete`; events after commit.
- Pins and red tests commit before `src` changes; spec Revision and Change History bump together; `tsc -b` before cross-package vitest.

### Integration Points
- Team create (`packages/organization/src/OrganizationTeams.ts:362`): `BeforeCreateTeam` before the transaction, `createTeam` then roster `BeforeAddTeamMember` and `options.attach` inside it (`:385-433`); SCIM group create uses `attach` (`packages/scim/src/Scim.ts:1384`).
- SCIM provisioning units: plain `sqlTransaction.withTransaction` (`packages/scim/src/Scim.ts:781`) around `members.add`/`setRoles`; SCIM connection create through `lifecycle.create(scimProtocol, …)` (`packages/scim/src/ScimConnections.ts:54,118`).
- Organization stores' insert paths: `MembershipRecords`, `TeamRecords`, `InvitationRecords`, `OrgRoleRecords` (keys and lines in the Phase 8 lock inventory).

</code_context>

<specifics>
## Specific Ideas

- The ADR draft's "present-code facts" 1-6 are the checklist: fact 1 is resolved by the roster-veto decision, fact 4 by LIVE-02, fact 6 by deletion taking the gate exclusively first (no upgrade).
- Research questions from the roadmap: the lock hierarchy proof, the deterministic race harness, whether `scim_resource` rows are children needing the gate (decided: no, recorded as a finding), invitation (inviter-scoped) and role lock acquisition under the gate.
- Research assumption A2 (a queued exclusive request makes later shared requests wait; a re-request in the same transaction is granted at once) is confirmed by the race tests, not assumed.

</specifics>

<deferred>
## Deferred Ideas

- Gating `saml_sp_key`, `saml_session`, `ActiveContextRecords` and standalone SCIM `scim_resource` writes (REQUIREMENTS future; LIVE-04 records them as findings).
- A one-off audit of orphan rows left before the gate existed.
- Hiding suspended organizations from `Sso` discovery.

</deferred>
