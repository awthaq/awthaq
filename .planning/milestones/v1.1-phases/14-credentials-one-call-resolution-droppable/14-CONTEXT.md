# Phase 14: Credentials one-call resolution (droppable) - Context

**Gathered:** 2026-12-03
**Status:** Ready for planning

<domain>
## Phase Boundary

A `Users` outage is no longer reported as signed out by `@awthaq/web` `getSession` (RES-01, BASE-03 was red: `Effect.option` at `packages/web/src/Session.ts:110` turns `StoreUnavailable` into "no user"). Then, in the same phase: one rotation rule in shared code delivers only the resolved session's rotation on both the HTTP path and web (RES-02); Credentials resolves a request in one call returning principal, session, optional user facts and the rotation to deliver, with the one user read concurrent with principal resolution, so web stops decorating `PrincipalResolver` (RES-03); Path A keeps one `step` per declared scheme, the `CredentialsSurface` type pins pass under `tsc -b` and the test tsconfig in every plan, and ADR-EA-042 is revised additively (RES-04). No endpoint, schema, migration or dependency change.
</domain>

<decisions>
## Implementation Decisions

### Scope
- All of RES-01..04 are built in this phase (user's choice). RES-01 lands first, on its own commit(s) with a `@awthaq/web` changeset and a spec note, so it stands even if RES-02..04 are later cut. Cut order if the phase must shrink: RES-02..04 first, RES-01 stays — **Reversibility:** costly — RES-03 changes the published `@awthaq/server` Credentials surface and the web adapter; backing it out touches every resolution entry point and the ADR.

### One-call user read (RES-03)
- A per-call option on `credentials.resolve(...)` asks for the user; Credentials performs the one `Users.findById` concurrently with principal resolution and returns the user (an `Option`) in the result; `PrincipalResolver.resolve(session, facts?)` gains an optional second argument, so existing custom resolvers still compile; `PrincipalResolverWithUserFactsLive` keeps its name and reads `emailVerified` from the facts instead of doing its own lookup (one read per request, not two). Rejected: always reading the user (adds a read to every HTTP request), a separate `resolveWithUser` entry point (two entry points to keep in step) — **Reversibility:** costly — the option and the second resolver argument are public `@awthaq/server` API documented in ADR-EA-042 and used by hosts that pass a custom `PrincipalResolver` (`AuthHost`, `AuthHttp`, `@awthaq/test` composition, BDD `AuthenticationWorld`).

### Rotation rule (RES-02, post-research)
- Settle, then deliver: `verified` hands nothing to the scope; a rotation is delivered once per (scope, session), for the session that resolves, on its resolving carrier, after tier admission, and also when principal resolution fails with `StoreUnavailable` (so a resolver-outage 503 still carries the rotated secret). PIL-005's MUST in `spec/behaviors/07-sessions.md` is reworded from "at verify time" to "once the session settles, before any later failure surfaces" (rev 1.12 to 1.13); NHS-006, NHS-007 and RRS-005 are kept, and every existing rotation test stays unedited. Rejected: a verify-time carrier filter (the same token in both cookies would still lose the session-cookie refresh) — **Reversibility:** costly — reworded spec MUST and a delivery-timing change on every HTTP route and web; undoing it re-opens the signed-out-after-grace bug the probes found (P1, P2, P4, W2 in 14-RESEARCH.md).

### HTTP user read (RES-03, post-research)
- `Credentials.make` keeps `R = Sessions | PrincipalResolver`; only a `resolve` call that passes the user option requires `Users` (web). Web's one call performs exactly one user read, shared between the resolver (through the lazy `facts`) and the caller. On the HTTP path nobody asks, so `PrincipalResolverWithUserFactsLive` keeps its fallback `Users` requirement and reads once per resolver call (today's behaviour); a request whose Path A steps each reach the resolver may read more than once — recorded as a known limit in ADR-EA-042 decision 10. Rejected: adding `Users` to `Credentials.make` (changes four public layer types including qadi's `SubjectExtractorLive`, and every server test fixture) — **Reversibility:** costly — public layer types of `@awthaq/server` and `@awthaq/qadi`.

### Decided autonomously
- [RES-01] Q: "How does getSession tell a missing user from an outage?" → Selected: "replace `Effect.option` with a `UserNotFound` catch to `Option.none()`; `StoreUnavailable` propagates as a rejection; flip the held `it.fails` in `packages/web/test/Session.test.ts` to `it` in the same commit as the fix" — local to one expression in web and its test, the Phase 8 acceptance test already exists.
- [RES-01] Q: "Changeset and spec note?" → Selected: "a `patch` changeset for `@awthaq/web` and a BEH-EA-185 note (the outage rejects, a gone user answers `undefined`)" — doc and changeset text, cheap to amend.
- [RES-02] Q: "Where does the one rotation rule live?" → Selected: "in the shared resolution engine (`packages/server/src/internal/Resolution.ts`), so `httpScope` and `collecting` both receive only the resolved session's rotation; a rotation is still handed over at verify time when a later step (resolver outage) fails for the session that resolves" — internal module behind `Credentials.ts`; the scopes keep their `deliver` seam.
- [RES-02] Q: "How is it pinned?" → Selected: "one test per path: an HTTP request whose impersonation cookie verifies and rotates but falls through (no `actingAs`) delivers only the session cookie's rotation; the same arrangement through web `getSession`; plus a verify-time delivery case when the resolver then fails" — test layout, cheap to move.
- [RES-04] Q: "Changeset levels?" → Selected: "`minor` for `@awthaq/server` (additive option and resolver argument), `patch` for `@awthaq/web`" — changeset text.
- [RES-03] Q: "Does `Resolved` carry the rotation to deliver?" → Selected: "yes, `rotation: Option<Rotation>` on `Resolved` (the research's recommendation); web stops reading `collecting`'s rotations list" — internal to the result type, one Pin change on `ResolvedShape`.
- [RES-03] Q: "Type of `facts`?" → Selected: "a shared lazy read, `PrincipalFacts = { user: Effect<Option<UserRecord>, StoreUnavailable> }`, single-flight per resolution; the option is `{ user: true }` typed through overloads, the user lands on the Session variant as `ResolvedWithUser`" — a plain value would deadlock the RSC-007 concurrency test (research probe); shape stays behind the optional argument.
- [All] Q: "Branch?" → Selected: "`gsd/phase-14`, stacked on `gsd/phase-13` (merge order 10, 11, 12, 13, 14)" — standing branch policy.

### Claude's Discretion
- The exact name and shape of the per-call option and of the result field carrying the user (for example `{ user: true }` and `user: Option<UserRecord>`), and whether the rotation to deliver is returned on `Resolved` or only handed to the scope, are for research and planning, inside the decisions above and ADR-EA-042's existing seams (`Scope.deliver`, `Resolved`).
- Which other call sites besides web use `PrincipalResolverWithUserFactsLive` and how each moves (the roadmap's design-pass note).
</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `packages/server/src/internal/Resolution.ts`: `make` builds `verified` (memoised per scope key, hands a rotation to `scope.deliver` at verify time), `viaSession` (impersonation `actingAs` filter, then `resolver.resolve(session)`), `viaClaim`, `step` (one carrier, Path A) and `resolve` (fold over the tier's carriers; an outage stops it). `Resolved` already carries `session` for the web adapter.
- `packages/server/src/internal/Scopes.ts`: `httpScope` (pre-response handler delivers a `Set-Cookie` or `Api.ROTATED_TOKEN_HEADER`, `no-store`) and `collecting` (web: collects rotations in a `Ref`).
- `packages/server/src/internal/PrincipalResolver.ts`: `PrincipalResolverLive` (pure mapping) and `PrincipalResolverWithUserFactsLive` (own `Users.findById`, `UserNotFound` → unverified).
- `packages/web/test/Session.test.ts`: the BASE-03 describe (three tests; the outage case held with `it.fails` naming RES-01).

### Established Patterns
- Credentials is one public module (`packages/server/src/Credentials.ts`) re-exporting internal modules (ADR-EA-042); type pins in the `CredentialsSurface` tests.
- Rotation delivery happens at verify time so a later failure cannot lose it (PIL-005, upstream-hardening ticket 01).
- Changesets per package; spec notes in `spec/behaviors/*` with revision bumps; `pnpm spec:verify:strict`.

### Integration Points
- `packages/web/src/Session.ts` `resolveCookies` (decorates `PrincipalResolver` today, RSC-007).
- Hosts choosing a resolver: `packages/server/src/AuthHost.ts:79`, `packages/server/src/AuthHttp.ts:125`, `packages/test/src/internal/composition.ts:114`, `features/step-definitions/AuthenticationWorld.ts:217` (`userFacts` variant), `packages/api/src/Api.ts:40` (`emailVerified` doc).
- `spec/decisions/042-credential-resolution-module.md` (ADR-EA-042, revised additively).
</code_context>

<specifics>
## Specific Ideas

- Phase 8 acceptance test for RES-01: "RES-01 turns this green: flip it.fails to it in the same commit as the fix" (`08-GO-NO-GO.md` BASE-03 outcome); "a valid session for a user that does not exist still answers undefined" must hold before and after.
- Roadmap research note: design pass first for `PrincipalResolver.resolve(session, facts?)` and which call sites besides web use `PrincipalResolverWithUserFactsLive`.
</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.
</deferred>
