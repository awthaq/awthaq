# ADR-EA-042: Credential Resolution Is One Module; Every Entry Point Derives Its Chain From a Middleware Declaration

> **Document Control**
>
> | Property | Value |
> |---|---|
> | Document ID | EFAUTH-ADR-042 |
> | Revision | 1.3 |
> | Effective Date | 2026-12-03 |
> | Status | Accepted — implemented |
> | Author | awthaq Engineering |
> | Classification | Architectural Decision |
> | Change History | 1.0 (2026-10-18): Initial release (architecture plan 11) <br> 1.1 (2026-11-08): Related: ADR-EA-047, request facts are read from `AuthRequestContext` (architecture plan 26) <br> 1.2 (2026-11-10): decision 9: CurrentUser.Caller is the domain caller; admin-tier modules take it (architecture plan 40) <br> 1.3 (2026-12-03): decision 10, settle then deliver, the one-call user option and PrincipalFacts; alternatives (f) to (i) (phase 14, RES-02..RES-04) |

---

## Context

"Which credential on this request names the caller, and what is it allowed to be" is one policy: the impersonation cookie (only when its session carries `actingAs`), the session cookie, `x-api-key` on the machine tier, then `Authorization: Bearer` (offered to the claimed-credential registry first, to `Sessions` otherwise); a credential that does not resolve falls through to the next one; a store outage stops the chain with a 503; the tier admits only some principals; a rotated secret is delivered back the way it came.

It was written four times: `Authentication.ts` (the user and machine tiers and, separately, the optional tier), `@awthaq/qadi`'s `SubjectExtractor` (Path B) and `@awthaq/web`'s `getSession`. The copies drifted into two live bugs. `@awthaq/web` and `@awthaq/next` named the session cookie from the default constants, so under `SessionCookie.SecureDomain` (`__Secure-session`) `getSession` always resolved `undefined`, `hasSessionCookie` always answered `false` and a rotation was written as `__Host-session` with `SameSite=Strict`. Path B took the first present credential and never fell through, so a stale cookie beside a valid bearer was anonymous on Path B and the user on Path A, and a route behind both bridges authorised one identity and served another. Smaller divergences: Path B judged the impersonation rule after the `PrincipalResolver` (Path A before it), parsed the bearer and the API key differently, and admitted any claimed principal.

## Decision

**1. One module, `Credentials`, in `@awthaq/server`.** It reads what a request presents (`presented`), picks a tier derived from the middleware declaration (`tier(declaration, admits)`), and runs either one carrier (`step`) or the whole chain (`resolve`, a fold over the tier's carriers). Its implementation holds everything the copies shared: the per-request single-flight memo (for sessions and for claimed credentials), the outage short-circuit, the impersonation rule, tier admission, the rotation hand-off, spans and logs. `web` and `qadi` already depend on `server`, so no package edge is added; it cannot live in `core` (the tiers are `Api` declarations and `PrincipalResolver` and the registry are server modules) or in `api` (no implementations, ADR-EA-003).

**2. A `Scope` seam with two adapters.** `httpScope(request)` keys the memo on `request.source` (so `request.modify` re-wraps share it, NHS-006), delivers a rotation through a pre-response handler and claims through the `CredentialResolvers` registry. `collecting` is a framework call (web `getSession`): a fresh memo identity, rotations collected and rendered by the caller under the configured cookie.

**3. Path A keeps one handler per declared scheme**, each running exactly one carrier through `step`; Effect's security loop over the declaration is the chain (REQ-EA-203 redeclares the record and expects the order to change). The optional tier, Path B (over the machine tier's declaration) and the web adapter (over the user tier) call `resolve`, which falls through on `Unauthenticated` exactly as Effect's loop does. The group A parity tests serve the same table through both and so keep them equal.

**4. Tier admission applies to every principal**, session-derived or claimed: the user tier admits only a `User` (BEH-EA-066). A custom `PrincipalResolver` that maps a session to a non-`User` is `Unauthenticated` on the user tier instead of a defect in every handler.

**5. The impersonation rule is judged on the session** (`actingAs`), before the `PrincipalResolver`, for every entry point.

**6. Claimed credentials join the per-request memo.** One request through Path A and Path B spends one API-key throttle charge and verifies a JWT once.

**7. The web adapter renders inside the host's runtime.** `getSession` reads the cookie names from the runtime's `SessionCookieConfig`, renders a rotation with `SessionCookie.render` (runtime `Clock`) and returns it as `Session.rotated = { token, cookie }`; the dedup unit an adapter injects is the whole cookie-header resolution (`resolveSessionCookies`).

**8. The cookie naming rule lives in `@awthaq/api`** (`Api.sessionCookieName`), the stratum that already owns both default names, so `hasSessionCookie` can follow the configured mode without importing `@awthaq/core` at runtime (edge-safe). `hasSessionCookie(request, cookie)` takes the mode.

**9. Housekeeping on the same path:** `CurrentUser.current` (core) replaces eleven hand-written "the principal must be a `User`" guards; `Sessions.IssuedSession`/`VerifiedSession` replace seven declarations; `ClientAddress.facts`/`address` build the explicit `ip`/`userAgent` arguments plugin Shapes take (plan 01 Q1: they stay explicit).

`CurrentUser.of` is the one re-brand of a verified user principal; `CurrentUser.current` returns a `CurrentUser.Caller` (`userId`, `sessionId`, `actingAs`) and no wire principal. A domain module that needs its caller takes a `CurrentUser.Caller`, never `Api.UserPrincipal`. The caller is not `OrganizationActor.Actor` (plan 04 Q7 stands): a caller is who asks and may be authorized; an actor is who acted and never is. The principal-any readers that are not user-tier handlers stay on the wire principal: `device-authorization` (optional tier), qadi's `Resolvers` reauth obligation and `SubjectResolver`, roles' subject resolver, and `jwt`.

**10. Settle, then deliver; one call answers the user (revision 1.3).** (a) A rotation is delivered when its session settles: it resolved the request after admission (decision 4) and the impersonation rule (decision 5), or its principal resolution failed with `StoreUnavailable`. It is delivered at most once per (scope, session), on the carrier the session resolved through; `verify` no longer hands anything to the scope, and the `Scope` seam keeps its shape. A session that verified but was refused (a planted ordinary session in the impersonation cookie, a principal the tier does not admit) is never delivered; its previous secret stays valid through `rotationGrace`. (b) The `Session` member of `Resolved` carries `rotation`, the rotation `settle` delivered. (c) `resolve(presented, tier, scope, { user: true })` (overloads; the option is the literal `true`) answers `ResolvedWithUser`, whose `Session` member also carries `user: Option<UserRecord>`, and requires `Users`; `make` keeps `Sessions | PrincipalResolver`. The read is lazy and single-flight per (scope, user id) and runs concurrently with the resolver, which receives it as `PrincipalFacts` through `PrincipalResolver.resolve(session, facts?)`; `PrincipalResolverWithUserFactsLive` reads `emailVerified` from the facts when they are given, and does its own lookup otherwise. A one-argument resolver still compiles. (d) Known limit: on the HTTP path nobody asks for the user, so a resolver that needs it reads once per resolver call, and a request whose Path A steps each reach the resolver may read more than once. (e) Path A keeps one `step` per declared scheme (decision 3), now pinned by a structural test over `Authentication.ts`.

## Alternatives considered

- **(a) A whole-chain handler for Path A too.** Rejected: a redeclared record would stop changing the order, against BEH-EA-072 and REQ-EA-203.
- **(b) The precedence as a `Context.Service` a host may override.** Rejected: BEH-EA-072 forbids a second ordering mechanism and no caller needs it.
- **(c) Living in `core`.** Rejected: the tiers are `Api` declarations and `PrincipalResolver` and the registry are server modules.
- **(d) Per-adapter copies kept in step by a shared test table only.** Rejected: the copies would still drift between test runs, as they did.
- **(e) A per-request whole-resolution memo.** Not needed: the per-credential memos and the outage record make a rerun of the chain free, and a whole-chain memo would have to be per tier.
- **(f) A verify-time carrier filter.** Rejected: the same token in both cookies would still lose the session-cookie refresh.
- **(g) `facts` as a plain value read before the resolver.** Rejected: it serialises the two reads and deadlocks the concurrency case RSC-007.
- **(h) `Users` in `make`.** Rejected: it changes four public layer types, qadi's `SubjectExtractorLive` among them, and every server fixture.
- **(i) A `user` field always present, `None` when not asked, or a separate `resolveWithUser`.** Rejected: a caller that forgets the option would read "user gone" and answer signed out, and a second entry point must be kept in step.

## Consequences

**Positive**: one implementation of credential precedence, tier admission and rotation hand-off; both live bugs fixed and pinned by one table (23 request shapes over three tiers, plus the served Path A parity); Path A's adapter shrinks from 908 to about 230 lines and Path B to about 50; the claimed-credential memo removes a double throttle charge; the cookie name is one rule every reader and renderer follows.

**Negative**: a deployment whose custom `PrincipalResolver` maps a session to a non-`User` now gets 401 on user-tier groups instead of a `NonUserPrincipal` defect (the machine tier still admits it); Path B admits more than before (a fall-through can authorise as the bearer's principal where it was anonymous), which is what Path A already serves; `hasSessionCookie` takes the cookie mode and `Session.rotated` is `{ token, cookie }` (pre-1.0, with a changeset migration line).

**Revision 1.3**: one rotation rule for every entry point; web resolves in one call with one user read; one-argument custom resolvers compile unchanged. Negative: a session refused by the tier rotates in the store while the client keeps its old secret until `rotationGrace` ends, and the HTTP path still reads the user once per resolver call.

## Related

[BEH-EA-065](../behaviors/09-authentication-middleware.md) to [BEH-EA-072](../behaviors/09-authentication-middleware.md), [BEH-EA-153](../behaviors/20-qadi-bridge-path-b.md#beh-ea-153-subjectextractor-runs-session-resolution-on-the-raw-request), [BEH-EA-185](../behaviors/24-nextjs-ssr.md#beh-ea-185-getsession-verifies-the-cookie-against-the-database), [BEH-EA-055](../behaviors/07-sessions.md), [ADR-EA-028](028-infrastructure-error-policy.md) (the outage record), [ADR-EA-015](015-qadi-bridge-path-selection.md) (both bridges resolve the same identity), [ADR-EA-012](012-slots-exclusive-registries-aggregate.md) (the registry).

[ADR-EA-047](047-request-facts-from-auth-request-context.md): `Credentials.httpScope(request, context)` hands a claim the request context the authentication middleware requires; Path B reads it optionally and captures it on a bare route.
