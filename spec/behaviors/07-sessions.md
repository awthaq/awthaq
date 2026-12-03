# Sessions

> **Document Control**
>
> | Property | Value |
> |---|---|
> | Document ID | EFAUTH-BEH-07 |
> | Revision | 1.13 |
> | Effective Date | 2026-12-03 |
> | Status | Effective |
> | Author | awthaq Engineering |
> | Classification | Functional Specification |
> | Change History | 1.0 (2026-09-12): Initial release (CCR-EA-001) <br> 1.1 (2026-09-12): Added a cross-reference to ADR-EA-014 (session storage backend neutrality) and a note on the revoke/in-flight-request TOCTOU window (CCR-EA-002) <br> 1.2 (2026-09-29): Replaced the pre-implementation banner with implementation pointers (DTWS-001, CCR-EA-006) <br> 1.3 (2026-10-13): Added BEH-EA-319: `reauthenticate` advances only a live session the caller owns (plan 10 item 3) <br> 1.4 (2026-10-13): Added BEH-EA-320: `requireFresh`, the one fresh-session gate (plan 10 item 4) <br> 1.5 (2026-10-13): The retention-sweep note cites ADR-EA-031, not ADR-EA-033 (plan 10 item 8) <br> 1.6 (2026-10-13): BEH-EA-053 names the ownership rule for `supersedes`; RRS-003's reuse is published once; THS-003's union and TIR-008's revoke are one atomic step in both layers (plan 02 phase 0) <br> 1.7 (2026-10-13): One implementation over `SessionStore`: the supersede is one store primitive (BEH-EA-053), a rotation is a compare-and-swap that never rotates a tombstone and whose loser re-checks liveness (BEH-EA-052), the listing is bounded on every adapter (BEH-EA-054), session writes capture the causal token (plan 02 phase 6) <br> 1.8 (2026-10-18): BEH-EA-055 `SecureDomain` readers: the web adapter reads and renders under the configured cookie too; the naming rule is `Api.sessionCookieName` (plan 11 phase 0) <br> 1.9 (2026-10-18): the decision over a presented credential is one pure function, and a rotation loser announces an expiry (plan 19) <br> 1.10 (2026-11-08): request facts are read from `Api.AuthRequestContext` (ADR-EA-047, architecture plan 26) <br> 1.11 (2026-11-08): BEH-EA-053: `changePassword`'s rotation, revocation and credential write are one unit (BEH-EA-345, architecture plan 27) <br> 1.12 (2026-11-09): BEH-EA-350: the SAML ACS lands through the same-site bounce page (architecture plan 33) <br> 1.13 (2026-12-03): PIL-005: a rotation is delivered when its session settles, after admission, on its resolving carrier; a refused session is not delivered (RES-02) |

---

> Implemented in `@awthaq/core` (`Sessions.ts`, `SessionCookie.ts`; tests `packages/core/test/Sessions.test.ts`); the tests behind each behavior are mapped in [`spec/traceability.md`](../traceability.md) §5, and a behavior whose text differs from the shipped code carries an *Implementation* or *Deviation* note. The design was drawn from `archive/PRD.md` §13 and `archive/design/usage-examples-v4.md` §5.

## BEH-EA-049: A session token is an opaque `id.secret` pair

> **See:** [ADR-EA-014](../decisions/014-session-storage-backend-neutrality.md)

```ts
const { session, token } = yield* sessions.issue({ userId })   // records the request context's ip and user agent
// token: Redacted<"<id>.<secret>">
```

```text
REQUIREMENT: `Sessions.issue` MUST mint a token composed of a public `id`
             (used for lookup) and a `secret` (used for verification),
             joined as `id.secret`; the secret component MUST exist only in
             the value returned at issuance and in the client's cookie —
             never reconstructable from what is persisted.
```

A presented value is a session token only when it has a non-empty id before its first `.`; anything else is offered to the legacy bridge (BAM-003) and otherwise answered `SessionNotFound`.

`archive/PRD.md` §13 fixes this two-part shape so that a lookup does not require scanning every session for a matching hash: the `id` half indexes the row directly, and only the `secret` half needs the cryptographic comparison described in BEH-EA-056. `archive/design/usage-examples-v4.md` §5.2 shows the intended return type directly as `Redacted<"<id>.<secret>">`, underscoring that the raw value is meant to never appear in a log or span unredacted.

**Authentication methods are recorded per session (THS-003, APS-007).** A session carries `amr` — RFC 8176 authentication method references, a closed set (`pwd`, `hwk`, `swk`, `user`, `otp`, `mfa`, `fed`, `email`) — answering "with which factors", where `authenticatedAt` answers only "how recently". The authenticating plugin sets it at `issue` (password `["pwd"]`, OAuth `["fed"]`, passkey `["hwk"]`, plus `"user"` when the authenticator performed user verification; a legacy-bridge or impersonation session records none); `reauthenticate` unions newly proven methods in — order-preserving, without duplicates, and never removing one (monotone within a session). It is exposed on `SessionView`, `SessionListItem`, `SessionDto` and the resolved `UserPrincipal`, so a host or a qadi obligation (e.g. "requires `mfa`") can gate on how the session was proven rather than on "has a session"; SQL stores it as a JSON-array text column (migration 20).

## BEH-EA-050: Only `SHA-256(secret)` is persisted; the plaintext secret is never stored

> **Invariant:** [INV-EA-007](../invariants.md#inv-ea-007-a-session-secret-is-never-stored-in-plaintext-only-its-sha-256-hash)

```text
REQUIREMENT: The `Session` row MUST store `SHA-256(secret)`, never the
             secret itself; verifying a presented token MUST hash the
             presented secret and compare the hash, never compare against a
             stored plaintext value.
```

`archive/design/usage-examples-v4.md` §5.3 states the property this is designed to guarantee plainly: "a leaked table cannot authenticate." A database backup, a compromised read replica, or a misconfigured log capturing a row's contents discloses only a hash that cannot be replayed as a bearer credential — the same design goal `archive/PRD.md` §18 states for session secrets generally, alongside passwords and tokens traveling as `Redacted` end to end.

## BEH-EA-051: A session carries independent absolute and idle expiries; idle refresh never extends the absolute deadline

> **Invariant:** [INV-EA-008](../invariants.md#inv-ea-008-a-sessions-absolute-expiry-never-extends-past-its-original-value-under-sliding-idle-refresh)

```ts
type SessionConfig = { readonly absolute: Duration.Duration; readonly idle: Duration.Duration; readonly touchEvery: Duration.Duration; readonly rotationGrace?: Duration.Duration }
```

```text
REQUIREMENT: A session's absolute expiry MUST be fixed at issuance and MUST
             NOT be extended by any subsequent activity; a session's idle
             expiry MAY be pushed forward by activity, but MUST never
             advance past the session's absolute expiry.
```

`archive/PRD.md` §13 names both deadlines as reading from `SessionConfig` together: "absolute plus idle expiry." Without the absolute ceiling, a session touched frequently enough — by a legitimate but forgotten background tab, or by an attacker automating activity — could remain valid indefinitely, which is precisely what an absolute expiry exists to rule out regardless of how the idle window behaves.

**As shipped (CSG-003, ADR-EA-031):** expiry is a read-time rejection; the row stays until `Retention.sweep` (opt-in) physically deletes it. `Sessions.purgeExpired(before)` removes every session whose absolute or idle expiry is before the cutoff, tombstoned refresh-rotation rows included, in bounded batches in both layers; the sweep passes `now - sessionGrace` (default 7 days), so reuse detection (BEH-EA-053) outlives the session's own life by the grace. `packages/core/test/Retention.test.ts` proves a live session and one still inside the grace survive.

## BEH-EA-052: Idle-window refresh is throttled to at most one write per `touchEvery`

```text
REQUIREMENT: A session's idle-refresh write MUST occur at most once per
             configured `touchEvery` interval, regardless of how many
             requests arrive within that interval.
```

`archive/design/usage-examples-v4.md` §5.3 states the default directly: "Sliding idle refresh writes at most once per `touchEvery` (default one hour)." Without this throttle, sliding-window refresh would turn every authenticated request into a session-table write, which is both an unnecessary cost under normal load and an availability risk under the request volumes a session table is expected to serve.

**Rotation delivery (PIL-005).** The throttled write also rotates the secret, so a `verify` that rotated MUST have the new secret delivered on the response to that same request once its session settles, that is once the session resolves the request (after the tier's admission and the impersonation `actingAs` rule) or its principal resolution fails with `StoreUnavailable`, before any later failure surfaces — on every route style (Path A's `Authentication`, Path B's `SubjectExtractor`, see [BEH-EA-153](20-qadi-bridge-path-b.md#beh-ea-153-subjectextractor-runs-session-resolution-on-the-raw-request)) and every handler outcome, including a typed-error response. A session that verified but did not resolve the request (refused by admission or by the `actingAs` rule) is not delivered; its previous secret stays valid through `SessionConfig.rotationGrace` (RRS-005). A cookie-authenticated request receives it as `Set-Cookie`; a bearer-authenticated request receives it in the `set-auth-token` header (`Api.ROTATED_TOKEN_HEADER`); both responses carry `Cache-Control: no-store`, and delivery is exactly once per rotation, on the carrier the session resolved through. A delivery failure (cookie encoding) is logged and the response returned undecorated — it never turns a response into a defect. The rotated token is a long-lived secret: request loggers and tracers MUST redact `set-auth-token` (and `x-jwt-token`) — `AuthHttp.layerRedactedHeaders` extends Effect's default `Headers.CurrentRedactedNames` with both — and proxies MUST preserve the header (MAPS-008).

**Rotation grace window (RRS-005, RRC-006).** The secret a rotation replaces keeps verifying, for *that session only*, for `SessionConfig.rotationGrace` (default 30 seconds; `Duration.zero` restores immediate invalidation). It is stored as a previous-secret hash with its own expiry (`previousSecretHash`/`previousSecretExpiresAt`, one generation deep), written by the same compare-and-swap that rotates. Presenting the previous secret inside the window is a recovery, not a failure: `verify` succeeds, rotates again — handing the caller a fresh secret in `rotated`, the delivery a lost `Set-Cookie`/`set-auth-token` never made — and publishes `auth.session.rotated` with `viaGrace: true`. The window never weakens reuse detection (BEH-EA-053, RRS-003): a previous secret is never a reuse signal, so it can neither trigger family revocation nor an `auth.session.reuse` event, and a tombstoned row's previous secret is refused without side effects. After the window the secret is dead like any other stale one. The comparison against both hashes always runs, so its cost does not reveal whether a window is open. A concurrent request that read after the winner's write is a grace recovery too (the compare-and-swap still lets only one *primary* rotation win); this is what stops the loser of a race from holding a credential that no longer verifies. Two rotations racing means two `Set-Cookie`s, so a jar can end on the earlier secret, which then survives only for the window — size `rotationGrace` to the longest idle gap a client may have between requests it makes back to back, or accept re-authentication in that rare interleaving. The decision (refuse, replay, expire, accept, rotate) is one pure function of the stored row, the presented secret's hash, the instant and the policy (`internal/sessionVerdict.ts`); `verify` executes it against `SessionStore`, whose compare-and-swap and once-only reuse flag stay the authority on every write.

## BEH-EA-053: A new session is issued — never reused — at sign-in and at privilege change; the superseded row is tombstoned atomically with the new row's insertion

```text
REQUIREMENT: Every sign-in and every privilege-changing operation
             (password change, email change) MUST issue a newly minted
             session and supersede the row it replaces, rather than
             extending or re-validating an existing session row. The
             superseded row MUST be tombstoned (RRS-003: `supersededBy`/
             `supersededAt` set, never deleted) in the same atomic unit as
             the successor's insertion — one `SessionStore.insert` primitive
             (one `Ref.modify`; one SQL transaction) — so no failure or interruption
             can leave a tombstoned session without its successor.
```

**As shipped for an email change (REQ-EA-686):** a password change (an authenticated request) rotates the caller's own session and revokes the others; `changePassword`'s supersede, the revocation of the caller's other sessions and the credential write are one unit (BEH-EA-345). An email change is confirmed by a mailed token (`POST /change-email/confirm`, public: the link may be opened in another browser), so the confirming request carries no session to rotate; the confirmation therefore ends **every** session of the account in the same transaction as the address change (`Sessions.revokeAll(userId, "emailChanged")`, which publishes `auth.session.revoked` with reason `emailChanged`), and the owner signs in afresh under the new address. No replacement session is minted: minting one for an unauthenticated confirmer would hand a session to whoever holds the link.

`archive/design/usage-examples-v4.md` §5.3 states this directly: "A new session is issued at every sign-in and after password or email change; the old row is deleted." (Revised by RRS-003/ESR-002: the old row is now tombstoned, atomically with the new row's insertion, so a later presentation of the superseded token is detectable as reuse.) `better-auth/01-core-domain/01-entities-and-invariants.md` §2.3 documents the same rule for a related case — promoting a previously-unverified user on proof of mailbox ownership strips every pre-existing session and account, and a fresh session is minted only afterward by the caller, never by reusing whatever session happened to exist before the proof resolved.

**Ownership and atomicity of the supersede (plan 02 phase 0, INV-EA-018).** `supersedes` names a session the issuing user owns: a foreign user's session, a session already tombstoned and an absent one are all "no ancestor", so the new session founds a fresh family, nothing is tombstoned and no `auth.session.superseded` is published. The event describes the tombstoned row (`userId` is that row's user). Reuse detection is **once-only** (RRS-003): the check that the presented row is tombstoned and not yet flagged, the `reusedAt` mark and the family revocation are one atomic step (one `Ref.modify`; one transaction whose first statement is a conditional `UPDATE ... RETURNING`), so of any number of concurrent presentations exactly one publishes `auth.session.reuse` and the family `auth.session.revoked`. A revocation is one `DELETE ... RETURNING` (TIR-008), so of two concurrent revokes of one session exactly one publishes and the other fails `SessionNotFound`; `reauthenticate`'s union into `amr` is a compare-and-swap in `layerSql` (a lost step-up is retried against the new value), so concurrent step-ups both land (THS-003).

**One implementation over a store port (plan 02, ADR-EA-041, ADR-EA-014).** `Sessions` is written once, over `SessionStore` (a `Ref` adapter in `@awthaq/ports`, a SQL adapter over `@awthaq/sql`'s repository; a KV backend is an implementation of the same nine primitives), whose atomicity is part of its contract and is proven on every adapter by `StoreContract.sessions` (the `Ref`, SQLite, WAL-file and Postgres adapters, concurrency included). Three rules the twins used to disagree on are now one. **Rotation is a compare-and-swap that requires a live row** (BEH-EA-052): the swap applies only if the stored hash still equals the one read and the row is not tombstoned, so a tombstone is never rotated; the call that loses the swap re-applies liveness to the row it finds (absent or tombstoned is `SessionNotFound`, expired is `SessionExpired`, announced with `auth.session.expired` and its kind like any other expired presentation, otherwise it authenticates that row and reports `rotated: none`), instead of authenticating whatever is there. **The listing is bounded** (BEH-EA-054): both adapters answer at most `LIST_LIMIT` rows and the service logs a warning when more exist, so a memory composition no longer lists without bound. **A store may drop a row only once it is past its absolute expiry** (TMS-004, the memory adapter's size bound): a pruned row is `SessionNotFound` with no `auth.session.expired`, the one visible difference. The SQL adapter's session writes (insert, revoke, family revocation, bulk removal) capture the replica causal token (ADR-EA-024), so a fiber that revokes and then lists eventually is held to the primary instead of seeing the revoked session on a lagging replica; the concurrent-session cap is exact on a serializing adapter and may sit one over for a moment on Postgres' READ COMMITTED, the next insert evicting back (SMS-003).

## BEH-EA-054: Sessions expose a device list, per-device revocation, and revoke-others

```ts
yield* client.session.list()          // [{ id, createdAt, lastActiveAt, expiresAt, userAgent, current }, …]
yield* client.session.revoke({ params: { id } })
yield* client.session.revokeOthers()
```

```text
REQUIREMENT: `Sessions` MUST expose a list of a user's own live sessions
             with per-row `userAgent` and `current` metadata, MUST support
             revoking one session by id, and MUST support revoking every
             session except the caller's current one in a single operation.
```

**"Live" is exact, and lookups are keyed (ESS-005/SMS-002/TIR-003/GC-005).** The list contains exactly the sessions `verify` would still accept (modulo the secret): not tombstoned (BEH-EA-053) and past neither the absolute nor the idle expiry (BEH-EA-051) — identically in both `Layer`s, newest activity (`lastActiveAt`) first. It is exhaustive: `layerSql` drains every repository page rather than silently truncating at one (a truncated list used to drop the newest, i.e. current, session and turn `GET /session` into a 500). It is a device list, not a lookup primitive: point queries go through `Sessions.findOwned(userId, id)` (one keyed read plus ownership/tombstone/expiry checks), and revoking one session by id through `Sessions.revokeOwned(userId, id)`, which enforces ownership in the domain operation and answers an unknown and a foreign id identically (`SessionNotFound`, [BEH-EA-086](11-http-error-mapping.md)). Physical removal of expired rows is the retention sweep's job (CSG-003), not the list's.

**`revokeAll` (TIR-006) is the third bulk operation.** `POST /session/revoke-all` revokes every one of the caller's sessions — the current one included, unlike `revokeOthers` — and its response expires the `__Host-session` cookie, so the caller is signed out of this device too.

**Device metadata is recorded at issuance (CSD-003, [ADR-EA-047](../decisions/047-request-facts-from-auth-request-context.md)).** Every session records the facts of the request that minted it, read from `Api.AuthRequestContext`: `Sessions.issue` takes no request argument and names the context in its requirements, so every minting path (the sign-in flows, sign-up, change-password, admin impersonation) records the client address the `ClientAddress` port resolved (a trusted-proxy composition records the real client) and the `User-Agent`, capped at 512 characters (`Api.MAX_USER_AGENT_LENGTH`) by the only constructor of `Api.UserAgentHeader`. Work that answers no request states `Api.AuthRequestContext.noRequest`, and its session records no address and no user agent. A migrated legacy session keeps the legacy row's own facts.

`archive/design/usage-examples-v4.md` §5.1 is the worked example of all three operations reached through the core `session` group (BEH-EA-031): listing devices, revoking a specific one, and revoking the rest after a password change (`sessions.revokeOthers(userId, session.id)`, §5.2) — the operation BEH-EA-053's privilege-change rule is designed to trigger automatically as well as expose for a user to invoke directly.

`revoke`/`revokeOthers` racing against an already-in-flight request is a TOCTOU window this specification resolves explicitly rather than leaving to whichever database read happens to land first: a request whose `Authentication` middleware validated the session *before* the row was deleted is allowed to run to completion on the principal it already resolved — `Sessions.verify` is checked once, at middleware time, not re-checked mid-handler, so an in-flight handler is not required to abort partway through because a concurrent `revoke` call landed while it was running. Only the *next* request against that session id observes the revocation (`Sessions.verify` fails, per ADR-EA-014's "authoritative on the very next read"). This is a deliberate, bounded window — one in-flight request, never a second one, since a second request re-validates from scratch — rather than an attempt to make revocation instantaneously atomic with every already-running handler on the server, which would require a cross-request cancellation mechanism this specification does not otherwise have any use for.

## BEH-EA-055: The session cookie is `__Host-session`, `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, with no `Domain` attribute

```
__Host-session=<id.secret>; Max-Age=<remaining absolute lifetime>; Secure; HttpOnly; SameSite=Strict; Path=/
```

```text
REQUIREMENT: By default the session cookie MUST be named with the `__Host-`
             prefix, MUST carry `Secure`, `HttpOnly`, and `SameSite=Strict`,
             MUST set `Path=/`, and MUST NOT set a `Domain` attribute. A
             deployment MAY opt into one of a closed set of typed modes via
             `SessionCookieConfig` (below); every site that issues or rotates
             the cookie MUST render it through the one shared renderer, so no
             site can drift from another.
```

**Secure default, typed opt-in modes (IC-007, AGA-004, BO-005).** `SessionCookieConfig` is a `Context.Reference` whose default is exactly the attribute set above (plus `Max-Age`). Its `mode` is a closed union and illegal combinations are unrepresentable — only `SecureDomain` carries a `domain`, and it renders a different prefix:

- `Host` (default): `__Host-session`, `SameSite=Strict`, no `Domain`.
- `HostLax` (PV-016): `__Host-session`, `SameSite=Lax`, no `Domain`. The opt-in for an app whose landing page is server-rendered behind an auth check after a redirect chain that began on another site (an OAuth or SAML callback): under `Strict` a plain `302` puts the first landing request in the cross-site chain and it does not carry the cookie (the OAuth callback and the SAML ACS avoid this by default with the same-site bounce page, BEH-EA-122, BEH-EA-350), under `Lax` it does with no bounce needed. It gives up `Strict`'s protection against cross-site top-level GETs (nothing state-changing may hang off a GET) and leaves the CSRF double-submit middleware, whose cookie stays `Strict`, as the defence for unsafe methods; `config audit` flags it like every relaxed `SameSite`.
- `HostEmbedded` (AGA-004): for a third-party-iframe deployment. `__Host-` is kept (CHIPS recommends it for `Partitioned` cookies) but the cookie is `SameSite=None; Partitioned`, and the `__Host-csrf` double-submit cookie follows suit. This trades away `SameSite=Strict`, so the CSRF double-submit middleware ([BEH-EA-073](10-csrf.md#beh-ea-073-sec-fetch-site-is-the-primary-csrf-signal)–078) — already mandatory for cookie auth — is the only cross-site defence.
- `SecureDomain({ domain, sameSite })` (IC-007): `__Secure-session` with a `Domain` for a multi-subdomain app (`__Host-` forbids `Domain`). `sameSite` is required, not defaulted. Every reader (`Authentication`'s cookie handler, `SubjectExtractor`, the legacy-cookie alias middleware, `@awthaq/web`'s `getSession` and `hasSessionCookie`) and every renderer, including the web adapter's rotation, uses the configured name; the naming rule is `Api.sessionCookieName`. The CSRF cookie stays host-only.

`persistence` (BO-005) is `absolute` by default — `Max-Age` is the session's remaining absolute lifetime, recomputed at issuance and at every rotation (so it shrinks toward the absolute expiry and is never negative), so closing the browser does not log a user out of a 30-day session — or `browserSession`, which omits `Max-Age`.

`archive/design/usage-examples-v4.md` §5.3 and `archive/PRD.md` §18 both fix this exact attribute set as a secure default requiring no configuration: the `__Host-` prefix is itself an enforcement mechanism (browsers refuse to accept such a cookie unless it also satisfies `Secure`, `Path=/`, and no `Domain`), so misconfiguring any of the other attributes away from their secure defaults is designed to make the cookie simply not set, rather than silently set it insecurely.

**The cookie is expired when the caller's own session ends (CSS-002).** Every response that ends the caller's own session MUST also expire `__Host-session` (empty value, `Max-Age=0`, epoch `Expires`, with `Secure` and `Path=/` so a browser accepts the write): `signOut`, `revokeAll`, `revoke` when the target is the caller's current session, account deletion, and the "current session vanished" `401` on `GET /session` (EHA-009). Revoking a *different* session leaves the cookie intact. A handler-written session cookie (this expiry, a fresh sign-in) takes precedence over a rotated secret delivered for the same request (BEH-EA-052).

## BEH-EA-056: Session-secret verification is a constant-time comparison over a fixed-length hash

```text
REQUIREMENT: Verifying a presented session secret MUST compare
             `SHA-256(presented secret)` against the stored hash using a
             constant-time equality check (`Crypto.digest` equality on
             fixed-length hashes), never a comparison whose timing can vary
             with how many leading bytes match.
```

`archive/PRD.md` §18 states this directly among the security-model guarantees: "constant-time comparison via `Crypto.digest` equality on fixed-length hashes." A variable-time comparison (an ordinary string or buffer equality that short-circuits on the first mismatched byte) leaks timing information an attacker can use to recover a secret byte-by-byte; fixing both operands to the same hash length and comparing them in constant time removes that channel regardless of what the underlying secret's actual length or content is.

**Proof precedes state (PIL-007).** The `id` half is public — it appears in cookies, JWT `sid` claims and error messages — so `verify` MUST prove the presented secret (hash + constant-time compare, against a fixed dummy hash when the id is unknown) *before* evaluating any row state. Consequently: an id-only caller always receives the uniform `SessionNotFound` (never `SessionExpired`, so expiry state is not disclosed), and BEH-EA-053's reuse detection (family revocation and `auth.session.reuse`) fires only when the presented token carries the superseded row's correct secret — forging `<supersededId>.<anything>` revokes nothing.

_Previous: [BEH-EA-048](06-domain-users-accounts.md#beh-ea-048-a-plugin-contributed-field-on-user-or-account-defaults-to-client-writable-unless-the-plugin-declares-otherwise)_
_Next: [BEH-EA-057](08-verification-tokens.md#beh-ea-057-a-verification-token-is-scoped-to-one-purpose)_

## BEH-EA-258: A session's authentication facts reach the policy layer as attributes

> **See:** [ADR-EA-021](../decisions/021-sms-otp-restricted-plugin.md), [ADR-EA-012](../decisions/012-slots-exclusive-registries-aggregate.md)

```ts
Assurance.assuranceLevel(amr): "aal1" | "aal2" | "aal3"
Assurance.assurance(amr): { level, restricted }
Assurance.satisfies(amr, required, { allowRestricted? }): boolean
// AuthSubject.attributes: { amr, authenticatedAt, aal, restrictedFactor, actingAs? }
// UserPrincipal.authenticatedAt: epoch seconds; JWT claims: amr, auth_time
```

```text
REQUIREMENT: How a session was authenticated MUST reach an authorization
             policy without the policy re-deriving it. The resolved
             `UserPrincipal` MUST carry the session's `amr` and
             `authenticatedAt` (epoch seconds, the OIDC `auth_time`
             convention); the default `SubjectResolver` — and any overriding
             resolver, through the shared `principalAttributes` — MUST place
             `amr` (empty when nothing was recorded), `authenticatedAt`, the
             derived `aal` and `restrictedFactor` on `AuthSubject.attributes`;
             and a principal JWT MUST carry `amr` and `auth_time` when the
             session recorded them. `aal` MUST be derived by one pure
             function that never guesses a stronger level than the recorded
             methods prove, MUST count factors by class (two possession
             methods are one factor), MUST NOT raise a session above aal1 on
             `sms` alone, and MUST flag a restricted factor.
```

The mapping (NIST SP 800-63B): knowledge (`pwd`) and possession (`hwk`, `swk`, `otp`, `sms`, `email`) are different classes; a key method with user verification (`user`) is a multi-factor authenticator; `mfa` states multiple factors outright; `fed` counts for nothing (a federated sign-in is as strong as the identity provider says, which awthaq cannot see). aal3 needs a hardware-bound key with user verification (`hwk` + `user`). A passkey session records `hwk` for a device-bound credential and `swk` for a synced one, plus `user` when the authenticator verified the user (HSK-005), so a policy can require `amr contains "hwk"`. A password plus SMS reaches aal2 nominally but `Assurance.satisfies` ignores a restricted factor unless the caller opts in. A policy states `hasAttribute("aal", oneOf("aal2", "aal3"))` instead of enumerating method combinations.

## BEH-EA-319: `reauthenticate` advances only a live session the caller owns

> **See:** [BEH-EA-051](07-sessions.md#beh-ea-051-a-session-carries-independent-absolute-and-idle-expiries-idle-refresh-never-extends-the-absolute-deadline), [BEH-EA-053](07-sessions.md#beh-ea-053-a-new-session-is-issued--never-reused--at-sign-in-and-at-privilege-change-the-superseded-row-is-tombstoned-atomically-with-the-new-rows-insertion)

```ts
yield* sessions.reauthenticate(userId, sessionId, ["pwd"])
// fails Sessions/NotFound for an absent, foreign, tombstoned or expired session
```

```text
REQUIREMENT: `Sessions.reauthenticate(userId, id, amr?)` MUST set
             `authenticatedAt` (and union `amr`) only on a session that is
             owned by `userId` and live: not tombstoned (BEH-EA-053) and past
             neither the absolute nor the idle expiry (BEH-EA-051) -- the
             same rule as `findOwned`. For an absent, foreign, tombstoned or
             expired session it MUST fail `SessionNotFound` and MUST leave
             the row unchanged. The check and the write MUST be one atomic
             step in each layer (the SQL `UPDATE`'s own `WHERE` carries the
             owner and liveness predicates).
```

A dead or foreign session is "absent", the answer `findOwned` and `isLive` already give, and not `SessionExpired`: that error answers a *presented credential* and carries a cookie-clearing meaning `reauthenticate` has no use for. The tombstoned row of a rotated session is kept for reuse detection (BEH-EA-053), so it must never receive a fresh `authenticatedAt`. `POST /password/reauthenticate` and `POST /passkey/reauthenticate/verify` turn `SessionNotFound` into `Unauthenticated` (401): the session the middleware verified ended between that check and the write (the password path holds a full hash verification in between), which is "no longer authenticated", not an invariant violation.

## BEH-EA-320: `requireFresh` is the one gate for "this session proved a credential recently"

> **See:** [BEH-EA-319](07-sessions.md#beh-ea-319-reauthenticate-advances-only-a-live-session-the-caller-owns), [BEH-EA-255](17-passkey.md), [BEH-EA-263](31-two-factor.md), [BEH-EA-165](21-qadi-resolvers-obligations.md)

```ts
yield* sessions.requireFresh(userId, sessionId, Duration.minutes(5))
// SessionListItem, or fails Sessions/Stale { maxAgeSeconds, reason: "notLive" | "stale" }
```

```text
REQUIREMENT: `Sessions.requireFresh(userId, id, maxAge)` MUST succeed with
             the session only when it is live and owned by `userId`
             (`findOwned`'s rule) and its `authenticatedAt` is no older than
             `maxAge` (a session exactly `maxAge` old is still fresh);
             otherwise it MUST fail `SessionStale` carrying `maxAgeSeconds`
             and a `reason`: `notLive` (absent, foreign, tombstoned or
             expired) or `stale`. Both layers MUST share one implementation
             built on `findOwned`. Every step-up gate (passkey enrolment,
             two-factor enable/disable/regenerate, the qadi `reauth`
             obligation, password email change) MUST use it rather than
             compare `authenticatedAt` itself.
```

The rule lives in the session store; the *wire contract* stays per plugin. Each caller maps `SessionStale` to its own error, so a client keeps decoding what it already decoded: `PasskeyReauthRequired`, `TwoFactorReauthRequired`, `PasswordReauthRequired` or `Api.ReauthRequired` (all HTTP 403, all carrying `maxAgeSeconds`). `reason` is for logs and step-up UX ("your session ended" versus "confirm your password"); a caller never branches an authorization decision on it. A session that is not live fails closed the same as a stale one: there is no live session left to have proven anything recently.
