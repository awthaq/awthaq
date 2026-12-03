---
"@awthaq/server": minor
"@awthaq/web": patch
---

A rotated session secret is now delivered once its session settles, for the session that resolved the request, on the carrier it resolved through. A session that verified but was refused (a planted ordinary session in the impersonation cookie, or a principal the tier does not admit) is no longer rotated into the response, and the same token in both cookies now refreshes the session cookie; a resolver or user-read outage still carries the rotated secret on the 503. `Credentials.resolve(presented, tier, scope, { user: true })` also answers the user (`ResolvedWithUser`), read once and concurrently with the principal; `Resolved` carries `rotation`; `PrincipalResolver.resolve(session, facts?)` receives that shared read as `PrincipalFacts`, and `PrincipalResolverWithUserFactsLive` uses it. `@awthaq/web`'s `getSession` resolves in one call and reads the user once (two reads before under `PrincipalResolverWithUserFactsLive`).

Migration: none required. A custom PrincipalResolver keeps compiling; it may take the second facts argument to reuse the request's user read. A client that relied on a rotation being written for a session that did not resolve the request no longer receives it; the previous secret stays valid through rotationGrace.

No wire, cookie name, schema or index change.
