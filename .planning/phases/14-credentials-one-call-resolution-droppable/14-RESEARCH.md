# Phase 14: Credentials one-call resolution (droppable) - Research

**Researched:** 2026-12-03
**Domain:** `@awthaq/server` `Credentials` (resolution engine, scopes, `PrincipalResolver`), `@awthaq/web` `getSession`, Effect 4.1.2 concurrency and memo patterns, spec and changeset conventions
**Confidence:** HIGH on the current code, the RES-01 fix, the rotation findings and the one-read design (all probed this session); MEDIUM on the RES-02 "settle" design and the RES-03 type surface (designed here, runtime pieces probed, not yet implemented in the repo)

Provenance tags: `[VERIFIED: file:line]` = opened this session, values quoted; `[VERIFIED: probe]` = scratch probe run this session (outputs pasted, probe files removed from the repo, copies in `scratchpad/14-research/`); `[CITED: path]` = read in a planning or spec document; `[ASSUMED]` = reasoning not run, treat as open.

<user_constraints>
## User Constraints (from 14-CONTEXT.md)

### Locked Decisions

**Scope**
- All of RES-01..04 are built in this phase (user's choice). RES-01 lands first, on its own commit(s) with a `@awthaq/web` changeset and a spec note, so it stands even if RES-02..04 are later cut. Cut order if the phase must shrink: RES-02..04 first, RES-01 stays — **Reversibility:** costly — RES-03 changes the published `@awthaq/server` Credentials surface and the web adapter; backing it out touches every resolution entry point and the ADR.

**One-call user read (RES-03)**
- A per-call option on `credentials.resolve(...)` asks for the user; Credentials performs the one `Users.findById` concurrently with principal resolution and returns the user (an `Option`) in the result; `PrincipalResolver.resolve(session, facts?)` gains an optional second argument, so existing custom resolvers still compile; `PrincipalResolverWithUserFactsLive` keeps its name and reads `emailVerified` from the facts instead of doing its own lookup (one read per request, not two). Rejected: always reading the user (adds a read to every HTTP request), a separate `resolveWithUser` entry point (two entry points to keep in step) — **Reversibility:** costly — the option and the second resolver argument are public `@awthaq/server` API documented in ADR-EA-042 and used by hosts that pass a custom `PrincipalResolver` (`AuthHost`, `AuthHttp`, `@awthaq/test` composition, BDD `AuthenticationWorld`).

**Decided autonomously**
- [RES-01] replace `Effect.option` with a `UserNotFound` catch to `Option.none()`; `StoreUnavailable` propagates as a rejection; flip the held `it.fails` in `packages/web/test/Session.test.ts` to `it` in the same commit as the fix.
- [RES-01] a `patch` changeset for `@awthaq/web` and a BEH-EA-185 note (the outage rejects, a gone user answers `undefined`).
- [RES-02] the one rotation rule lives in the shared resolution engine (`packages/server/src/internal/Resolution.ts`), so `httpScope` and `collecting` both receive only the resolved session's rotation; a rotation is still handed over at verify time when a later step (resolver outage) fails for the session that resolves; the scopes keep their `deliver` seam.
- [RES-02] pinned one test per path: an HTTP request whose impersonation cookie verifies and rotates but falls through (no `actingAs`) delivers only the session cookie's rotation; the same arrangement through web `getSession`; plus a verify-time delivery case when the resolver then fails.
- [RES-04] changesets: `minor` for `@awthaq/server` (additive option and resolver argument), `patch` for `@awthaq/web`.
- [All] branch `gsd/phase-14`, stacked on `gsd/phase-13` (merge order 10, 11, 12, 13, 14).

### Claude's Discretion
- The exact name and shape of the per-call option and of the result field carrying the user (for example `{ user: true }` and `user: Option<UserRecord>`), and whether the rotation to deliver is returned on `Resolved` or only handed to the scope, are for research and planning, inside the decisions above and ADR-EA-042's existing seams (`Scope.deliver`, `Resolved`).
- Which other call sites besides web use `PrincipalResolverWithUserFactsLive` and how each moves (the roadmap's design-pass note).

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| RES-01 | `@awthaq/web` `getSession` propagates a `Users` `StoreUnavailable`; a missing user still answers signed out; lands on its own | Section "RES-01": the exact expression, the probe that flips the held test (16 passed, tsc test config 0 errors), changeset and spec text |
| RES-02 | One rotation rule in shared code: only the resolved session's rotation, HTTP and web, a test per path, still delivered when a later step fails | Section "RES-02": probe table P1-P6/W2 (five wrong deliveries today), the "settle" rule, ADR/PIL/NHS/RRS text kept or changed |
| RES-03 | One call returns principal, session, optional user, rotation; one user read concurrent with principal resolution; web stops decorating | Section "RES-03": shape comparison, lazy shared `facts` design, probe (one read in every combination), requirements and call-site table |
| RES-04 | Path A keeps one `step` per declared scheme; `CredentialsSurface` pins pass in every plan; ADR-EA-042 revised additively | Section "RES-04": Path A locations, pin map with `Pin change:` list, ADR revision mechanics |
</phase_requirements>

## Project Constraints (from AGENTS.md)

No `CLAUDE.md` exists. `AGENTS.md` [VERIFIED: /Users/mohammadalmechkor/Projects/Perso/awthaq/AGENTS.md] routes to: issue tracker as local markdown under `.scratch/` (no git remote), the five triage labels, `docs/plugin-authoring.md` for plugin conventions, and single-context domain docs under `spec/` (`spec/overview.md`, `spec/decisions/`, `spec/behaviors/`, `spec/traceability.md`). Standing rules from the milestone: phase work commits on `gsd/phase-14` and the user merges (memory: GSD phase branches); no endpoint, schema, migration or dependency change (CONTEXT domain); the user's rule "the cleanest solution, not the simplest; complexity accepted". Repo gates relevant here: `oxlint` has `typescript(consistent-type-assertions)` as an error (two existing errors at `packages/saml/src/Saml.ts:401` and `packages/organization/src/OrganizationMigrations.ts:564`, per 13-BASELINE.md), so the design below avoids `as` assertions.

## Summary

`getSession` hides a `Users` outage because of one expression, `users.findById(session.userId).pipe(Effect.option)` at `packages/web/src/Session.ts:110`: `findById`'s error channel is `UserNotFound | StoreUnavailable` (`packages/core/src/Users.ts:242`), and `Effect.option` collapses both to `None`, which `Option.isNone(user)` (Session.ts:130) then reports as signed out. Replacing it with `Effect.map(Option.some)` plus `Effect.catchTag("UserNotFound", () => Effect.succeed(Option.none()))` flips the held BASE-03 `it.fails`: I ran a scratch copy with the fix and the case unwrapped, `Tests 16 passed (16)`, and `tsc -p tsconfig.test.json` printed 0 `error TS` [VERIFIED: probe]. RES-01 is a one-expression, one-test, one-changeset, one-spec-paragraph change.

RES-02: today the HTTP path hands every verify-time rotation to the response, whether or not that session resolves, and web filters by session id (`Session.ts:133`, the only second copy of a rotation rule). Probes through the real Path A router show five deliveries that are not "the resolved session's rotation": an impersonation cookie holding an ordinary rotating session is delivered next to the real session cookie (P1); the same token in both cookies is delivered under the impersonation name only, so the session cookie is never refreshed and the user is signed out after the grace window (P2, and the same on web, W2); a session whose principal the tier refuses is delivered although the request falls through to another credential (P4); web filters only by session id, so P2 and the refused-principal case still pass its filter. The clean rule is: a rotation is handed to the scope when its session is *settled*, meaning the call returns it as the resolved session (with the carrier it resolved under), or the principal-resolution stage fails with a `StoreUnavailable` (so an outage after a successful verify cannot lose it); a session refused by the impersonation rule or by tier admission is never delivered; once per (scope, session). This replaces "deliver inside `verified`" (Resolution.ts:151-155), which cannot know the carrier or the outcome, and it makes web's id filter dead code.

RES-03: `facts` must be a shared, lazily memoised read, not a value. The existing RSC-007 test (`Session.test.ts:345-406`) has a `findById` that blocks until the resolver has run; a value-typed `facts` forces the engine to await the read before calling the resolver, so that test would deadlock. I probed the lazy design with the repo's own `once` single-flight pattern: one `Users.findById` in all six combinations (default or facts resolver, asked or not, outage or not), the gated case completes, and an outage fails both consumers with `StoreUnavailable` [VERIFIED: probe]. `Credentials.make`'s requirements stay `Sessions | PrincipalResolver`: the option is typed through overloads, so only a call that asks for the user requires `Users.Users` in its own `R` (probe: the overloads compile with no assertion, and a widened `boolean` option is rejected). That matters because `SubjectExtractorLive` (`packages/qadi/src/SubjectExtractor.ts:41-48`), `AuthenticationLive`, `MachineAuthenticationLive` and `OptionalAuthenticationLive` (`Authentication.ts:154-157,172-175,206-209`) all declare `Sessions | PrincipalResolver` without `Users`, and every server test fixture (`CredentialTable.ts` `layerFor`) builds `Credentials.make` without `Users`.

**Primary recommendation:** Land in four steps: (1) baseline file and the RES-01 fix with flipped test, changeset and BEH-EA-185 note (own commits, stands alone); (2) RES-02 as a "settle" rule in `Resolution.ts` with held `it.fails` pins for the three wrong-delivery cases flipped by the fix, web's id filter removed; (3) RES-03: `PrincipalFacts` and the optional second resolver argument, `userMemo` plus overloaded `resolve(..., { user: true })`, `Resolved.rotation`, web shrunk to header parse plus one call, each pin change in its own `Pin change:` commit; (4) ADR-EA-042 revision 1.3 (decision 10), spec revisions, changesets, closing gates.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Credential precedence, fall-through, outage record, tier admission | API / Backend (`@awthaq/server` `Credentials` engine) | — | ADR-EA-042 decisions 1-5: one module; adapters only call it [VERIFIED: spec/decisions/042-credential-resolution-module.md] |
| Which rotation is delivered (the new rule) | API / Backend (`Resolution.ts` engine) | Scopes (sink only) | The rule needs the carrier, the session and the outcome, all of which only the engine has |
| Delivering a rotation (`Set-Cookie`, `set-auth-token`) | API / Backend (`httpScope` pre-response handler) | Frontend Server (web renders `Session.rotated`, the framework jar writes it) | HTTP needs the handler registered in the request fiber; web has no response, so it renders a value |
| The single user read (`Users.findById`) | API / Backend (engine, per scope memo) | Database / Storage (`Users` store) | One read must be shared by the resolver and the caller, so the engine owns it |
| Cookie header parsing, mapping to `Session` | Frontend Server (SSR) (`@awthaq/web`, `@awthaq/next`) | — | Edge-safe `CookieHeader.ts` stays in web; the server module takes a `Source` |
| `emailVerified` on the principal | API / Backend (`PrincipalResolverWithUserFactsLive`) | — | A resolver concern; it reads the facts the engine supplies |
| Spec, ADR, changesets | Docs / release metadata | — | Additive revision of ADR-EA-042, BEH-EA-185 note, `.changeset/` |

## Standard Stack

### Core
No new package, no version change, no dependency change (CONTEXT domain). Everything is in-repo code over the already-installed stack.

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `effect` | 4.1.2 [VERIFIED: node_modules/.pnpm/effect@4.1.2/node_modules/effect/package.json `"version": "4.1.2"`] | `Effect.all` concurrency, `Deferred`, the repo's `once` memo | Already the substrate of `Resolution.ts` |
| `@awthaq/server` `Credentials` | workspace | The module being changed | ADR-EA-042 |
| `@awthaq/web` | workspace | Adapter being shrunk | RES-01/RES-03 |
| `vitest` 5.0.2 + `@effect/vitest` | installed [VERIFIED: probe run header `RUN  v5.0.2`] | Unit and type tests | Existing suites |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Per-scope `once` memo for the user read | `Effect.cached` (exists in effect 4.1.2: `export const cached: <A, E, R>(self: Effect<A, E, R>) => Effect<Effect<A, E, R>>`, `effect/src/Effect.ts:14530`) | `cached` memoises per resolution only and has no interrupt-reset; `once` is the pattern already used for `sessionMemo`/`claimMemo`, is GC'd with the scope, resets on interrupt, and also dedupes across the two tiers of one scope. Use `once`. |
| Overloaded `resolve` | One `resolve` with a conditional return type | A conditional return needs an assertion to implement (oxlint error rule); overload declarations with an annotated implementation return compile with none (probe) |
| `make` requires `Users` | Conditional `R` on the call | `make` requiring `Users` changes the declared requirements of four public layers and every server test fixture; rejected |

**Installation:** none. **Version verification:** not applicable, no package is added. Run `npx tsc -b tsconfig.json` before any vitest run that imports a sibling package's `lib` (project rule).

## Package Legitimacy Audit

No external package is installed or added by this phase. `gsd-tools query package-legitimacy` was therefore not run.

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### System Architecture Diagram

```
                                   one call: credentials.resolve(presented, tier, scope[, { user: true }])
 HTTP request (Path A step / optional tier / Path B)                web getSession(cookieHeader)
        |  fromRequest -> Presented                                      |  presented(cookie parse) 
        v                                                                v
   +-------------------- Resolution.ts (the engine) ---------------------------+
   | for each carrier in tier order (resolve folds step; Path A = 1 step each) |
   |   outage recorded for this scope?  -> fail with it (MA-004)               |
   |   credential present? no -> Unauthenticated                               |
   |   session carrier:  verified (once per scope+credential, memo) ----------+|
   |        counts(carrier, session)? (impersonation needs actingAs) no -> Unauthenticated, rotation DROPPED
   |        principal stage:  resolver.resolve(session, facts?)  ||  facts.user (only if asked)   [Effect.all, concurrent]
   |             facts.user = once(userMemo, scope.key, userId, findById -> Some | UserNotFound -> None)
   |             StoreUnavailable here -> settle(rotation) then fail (verify-time guarantee, PIL-005)
   |        tier.admits(principal)? no -> Unauthenticated, rotation DROPPED
   |        settle: scope.deliver(rotation) once per (scope, session); Resolved.rotation = Some(rotation)
   |   claim carrier: viaClaim (registry) -> Claimed (no session, no rotation, no user)
   +--------------------------------------------------------------------------+
        |                                                    |
   httpScope.deliver -> pre-response handler            Resolved { principal, session, rotation, user? }
   (Set-Cookie / set-auth-token, no-store)              web renders rotation with SessionCookie.render -> Session.rotated
```

### Recommended Project Structure
No new file is required (an internal `Facts` helper may live in `Resolution.ts`).
```
packages/server/src/internal/
├── Resolution.ts       # settle, userMemo, overloaded resolve, Resolved.rotation/user
├── PrincipalResolver.ts# PrincipalFacts, resolve(session, facts?), WithUserFacts reads facts
├── Scopes.ts           # unchanged behaviour; doc comments updated (deliver "called once per settled session")
packages/server/src/Credentials.ts   # re-exports: + PrincipalFacts, ResolvedWithUser (type names)
packages/web/src/Session.ts          # shrinks: parse + one call + map
```

### Pattern 1: Settle instead of deliver-in-verify (RES-02)
**What:** `verified` stops calling `scope.deliver`; it only memoises the `VerifiedSession` (`{ session, rotated }`, `packages/core/src/Sessions.ts:209-212`). A new `settle(scope, carrier, verified)` hands the rotation to `scope.deliver` at most once per `(scope.key, session.id)` and returns `Option<Rotation>`. It is called (a) by `step` after tier admission, for the resolved session, with the resolving carrier; (b) in the principal stage's `tapError` on `StoreUnavailable`, before the failure propagates. A session refused by the `actingAs` filter or by admission is never settled.
**When to use:** every session carrier on every entry point (Path A `step`, `resolve`, Path B, web).
**Example (design sketch, not compiled in repo; the overload and facts mechanics were compiled and run in the scratch probe):**
```typescript
// Resolution.ts (sketch)
const settledSessions = new WeakMap<object, Set<string>>(); // scope.key -> session ids already handed over

const settle = (scope: Scope, carrier: SessionCarrier, verified: Sessions.VerifiedSession) =>
  Option.match(verified.rotated, {
    onNone: () => Effect.succeedNone,
    onSome: (token) =>
      Effect.gen(function* () {
        const rotation: Rotation = { carrier, session: verified.session, token };
        const first = yield* Effect.sync(() => {
          const seen = settledSessions.get(scope.key) ?? new Set<string>();
          settledSessions.set(scope.key, seen);
          const had = seen.has(verified.session.id);
          seen.add(verified.session.id);
          return !had; // atomic: JS is single-threaded, same argument as `once`
        });
        if (first) yield* scope.deliver(rotation);
        return Option.some(rotation);
      }),
  });
```

### Pattern 2: One shared lazy user read, concurrent with the resolver (RES-03)
**What:** `PrincipalFacts = { readonly user: Effect<Option<UserRecord>, Api.StoreUnavailable> }`; `facts.user` is `once(userMemo, scope.key, session.userId, read)`. When the caller asked, the engine runs `Effect.all([resolver.resolve(session, facts), facts.user], { concurrency: "unbounded" })`; otherwise `facts` is simply absent. Whoever awaits first owns the read; the other awaits the same `Deferred`.
**Example (probe-verified mechanics, simplified):**
```typescript
// read: UserNotFound -> None (a missing user is an ordinary answer); StoreUnavailable stays in the error channel
const read = (users: Users.UsersShape, id: Users.UserId) =>
  users.findById(id).pipe(
    Effect.map(Option.some),
    Effect.catchTag("UserNotFound", () => Effect.succeed(Option.none<Users.UserRecord>())),
  );
// facts.user = once(userMemo, scope.key, id, () => read(users, id))
// principal stage when asked:
// Effect.all([resolver.resolve(session, facts), facts.user], { concurrency: "unbounded" })
```

### Pattern 3: Overloaded `resolve`, option typed by a literal, no assertions (RES-03)
```typescript
// compiled in the scratch probe against the repo's tsconfig.test.json (0 errors apart from probe plumbing)
function resolve<P extends Api.Principal>(presented: Presented, admission: Tier<P>, scope: Scope):
  Effect.Effect<Resolved<P>, Failure>;
function resolve<P extends Api.Principal>(presented: Presented, admission: Tier<P>, scope: Scope,
  options: { readonly user: true }): Effect.Effect<ResolvedWithUser<P>, Failure, Users.Users>;
function resolve<P extends Api.Principal>(presented: Presented, admission: Tier<P>, scope: Scope,
  options?: { readonly user: true }): Effect.Effect<Resolved<P> | ResolvedWithUser<P>, Failure, Users.Users> { /* … */ }
// a widened `{ user: boolean }` does not match either overload (probe: `@ts-expect-error` held)
```
The implementation must `yield* Users.Users` only inside the `options !== undefined` branch, so the no-option path really needs nothing.

### Anti-Patterns to Avoid
- **`facts` as a plain `Option<UserRecord>` value:** forces read-then-resolve; deadlocks the RSC-007 test (see RES-03 comparison).
- **`make` requiring `Users`:** breaks four public layer types and every server test fixture.
- **Delivering in `verified` and filtering in the sink or in web:** a second copy of the rule, and the carrier is wrong on a memo hit (probe P2/W2).
- **A `user` field present but `None` when not asked:** indistinguishable from "user gone"; a caller that forgets the option would answer signed out (fail-open). The option-typed result removes the field instead.
- **`as` assertions to satisfy the overloads:** oxlint `consistent-type-assertions` is an error here.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Single-flight per request | A new Ref/lock for the user read | The existing `once(table, key, slot, effect)` (Resolution.ts:70-92) with a third WeakMap table | Handles concurrent owners, interrupt reset (M3), GC with the scope |
| Cookie rendering of a rotation | Rendering in the engine | `SessionCookie.render(session, token, kind)` in web (ADR-EA-042 decision 7), `rotationDelivery` in Scopes | Needs runtime `Clock` and `SessionCookieConfig`; stays in the host's runtime |
| "Is the user a missing user or an outage" | A new error mapping | `Effect.catchTag("UserNotFound", …)` over `Users.findById`'s typed channel | The channel already separates them |
| Parity of Path A and the other adapters | Copies kept in step by hand | The credential table (T1-T23) and group A of `Authentication.test.ts` | ADR-EA-042 alternative (d) rejected copies |

**Key insight:** every piece this phase needs (memo, scopes, tiers, pins) already exists; the phase moves two rules (which rotation, which read) from adapters into the engine.

## RES-01 — evidence

**Error channel.** `readonly findById: (id: UserId) => Effect.Effect<UserRecord, UserNotFound | StoreUnavailable>;` [VERIFIED: packages/core/src/Users.ts:242]. "Not found": `export class UserNotFound extends Data.TaggedError("UserNotFound")<{` [VERIFIED: Users.ts:167], tag `"UserNotFound"`. Outage: `StoreUnavailable`, tag `"StoreUnavailable"`; `Errors.StoreUnavailable` is the wire class `Api.StoreUnavailable` (`export import StoreUnavailable = StoreFailure.StoreUnavailable;` [VERIFIED: packages/core/src/Errors.ts:22], class at `packages/api/src/Api.ts:194`), so the types unify in the resolver's declared error `Api.StoreUnavailable`.

**The swallow.** [VERIFIED: packages/web/src/Session.ts:108-116]
```ts
    const alongside = Credentials.PrincipalResolver.of({
      resolve: (session) =>
        Effect.all([base.resolve(session), users.findById(session.userId).pipe(Effect.option)], {
          concurrency: "unbounded",
        }).pipe(
```
and `if (Option.isNone(user)) return undefined;` at Session.ts:130. The header comment at Session.ts:98-99 already promises "A `StoreUnavailable` (a real backing-store outage) is not caught and propagates as a rejection." (also `Session.ts:183-188`, `packages/next/src/GetSession.ts:28-30`).

**The fix (probe-verified).** Replace `users.findById(session.userId).pipe(Effect.option)` by
`users.findById(session.userId).pipe(Effect.map(Option.some), Effect.catchTag("UserNotFound", () => Effect.succeed(Option.none<Users.UserRecord>())))`.
Probe: copied `Session.ts` to a scratch `zzSession.ts` with this change and the test file with `it.fails("rejects` turned into `it("rejects`: output `Test Files  1 passed (1)`, `Tests  16 passed (16)`; `npx tsc -p tsconfig.test.json | grep -c "error TS"` printed `0` with both scratch files present [VERIFIED: probe]. Files removed; `git status --short | grep -v '^??'` shows only the three pre-modified files.

**Held tests.** [VERIFIED: packages/web/test/Session.test.ts:510-572] describe `"getSession under a Users outage (BASE-03, go/no-go for RES-01)"` with three tests:
1. line 513 `it.fails("rejects with StoreUnavailable when every Users read fails while the session still resolves (default PrincipalResolverLive)"` — the held one; the comment above it reads `// RES-01 turns this green: flip it.fails to it in the same commit as the fix.` Asserts `{ rejected: "StoreUnavailable" }` via `answerOf`.
2. line 529 `it("a valid session for a user that does not exist still answers undefined"` — companion, plain `it`; stays green before and after (`{ resolved: undefined }`).
3. line 551 `it("under PrincipalResolverWithUserFactsLive the same outage already rejects (its base resolver reads Users)"` — pin; stays green (its title becomes slightly stale after RES-03; leave or reword in a `Pin change:` commit).
"Flip" = delete the `.fails` modifier (and its stale comment) in the same commit as the source fix. Counts: unit `2 expected fail` becomes `1`, `passed` +1 (`7001 -> 7002 passed | 1 expected fail | 54 skipped`); the Postgres vitest leg `7074 -> 7075 passed | 1 expected fail | 2 skipped` (the file is memory-only, so the movement is identical) [ASSUMED for the Postgres leg: the file has no `describe.skipIf` on a URL; the case is in `Session.test.ts` which is not PG-gated].

**Spec text.** BEH-EA-185 in `spec/behaviors/24-nextjs-ssr.md:17-34` says nothing about an outage; the outage statement exists only in code comments and in ADR-EA-042's Context ("a store outage stops the chain with a 503") and BEH-EA-153 *As shipped* (Path B: "a store outage is `SubjectExtractionFailed`, never anonymous") [VERIFIED: file reads]. The note is a new paragraph after the "Configured cookie names" paragraph (line 34): "**Store outage (RES-01).** A `StoreUnavailable` from `Sessions` or `Users` rejects `getSession`; only a missing user, a missing, malformed, expired or unknown session answers `undefined`." Document Control of that file is Revision 1.3 (line 7) with Change History ending `1.3 (2026-11-08)…` (line 12); add `1.4 (2026-12-03): …` and set Revision 1.4: spec check 14 fails if Revision and the newest Change History version differ [VERIFIED: spec/scripts/check-drift.mjs:203-223].

**Changesets here.** `.changeset/*.md`, YAML front matter with quoted package name and level, then prose, `Migration:` lines when a public API changes, a closing "No wire, cursor, schema or index change." line (example: `.changeset/declared-listing-order.md`). All `@awthaq/*` packages are in one `fixed` group (`.changeset/config.json`), so any bump versions them together; `minor` is used for additive or pre-1.0-breaking API, `patch` for fixes (`.changeset/team-roster-veto-before-create.md` is `minor` for a behaviour change in one package). RES-01 changeset: `"@awthaq/web": patch`, kebab-case file name such as `get-session-users-outage.md` [VERIFIED: .changeset listing and config].

## RES-02 — the rotation rule

### Where rotations are delivered today [VERIFIED: read + probe]
- `verified` calls `scope.deliver({ carrier, session, token: rotated.value })` inside `Effect.tap` right after `sessions.verify` (Resolution.ts:151-155), memoised per `(scope.key, credential value)` (Resolution.ts:121-122), so the carrier recorded is the *first caller's*.
- `httpScope.deliver` registers a pre-response handler (Scopes.ts:88-91); `collecting.deliver` appends to a `Ref` (Scopes.ts:104).
- The only filter is web's: `(yield* rotations).find((rotation) => rotation.session.id === resolved.session.id)` [VERIFIED: Session.ts:133]. Nothing equivalent exists on the HTTP path, in `Scopes.ts` or in `Resolution.ts`. `rotationDelivery` has a different, response-level rule (a handler that already wrote the cookie wins, Scopes.ts:63-66) which is unrelated and stays.

### Probe results (real Path A router for HTTP; real `ManagedRuntime` for web; scratch files `scratchpad/14-research/zzProbeRotation.test.ts`, `zzProbeWeb.test.ts`)
Default `SessionConfig`, `TestClock` advanced 2 hours so every verify rotates. Output verbatim:
```
P1 {"status":200,"cookies":{"__Host-impersonation":"00000000…","__Host-session":"00000000…"}}
P2 {"status":200,"cookies":{"__Host-impersonation":"00000000…"}}
P4 {"status":200,"cookies":{"__Host-session":"00000000…"},"setAuthToken":"present"}
P5 {"status":503,"cookies":{"__Host-session":"00000000…"}}
P6 {"status":200,"cookies":{}}
W2 __Host-impersonation
```
| Probe | Arrangement | Delivered today | "Resolved session's rotation only"? |
|-------|-------------|-----------------|--------------------------------------|
| P1 | impersonation cookie = an ordinary rotating session (no `actingAs`), session cookie = own session | `__Host-impersonation` **and** `__Host-session` | no: the planted session's rotation is delivered (web drops it via its id filter; this is the existing test at Session.test.ts:480) |
| P2 | the same token in both cookies | `__Host-impersonation` only | no, worse: the session cookie is never refreshed; after `rotationGrace` the user is signed out. Same on web: `rotated.cookie.name` is `__Host-impersonation` (W2) because web's filter matches by session id, not carrier |
| P4 | custom resolver maps user U1 to a `ServicePrincipal` (tier refuses it), cookie = U1's session, bearer = U2's session | cookie rotation **and** `set-auth-token` | no: the refused cookie session's rotation is delivered although the bearer resolves |
| P5 | resolver fails `StoreUnavailable` after a rotating verify | 503 **with** `__Host-session` | yes, and this is the "verify-time" guarantee that must survive (PIL-005, Resolution.ts:119-120 comment) |
| P6 | impersonation session with `actingAs` resolves | nothing (an impersonation session issued this way did not rotate in the probe) | not informative |
Other paths: a bearer is first offered to the claim registry (`viaClaim`, Resolution.ts:180-194); a claimed principal has no session and no rotation, an unclaimed bearer goes to `viaSession("bearer")` and its rotation is the resolved session's. Path A with several schemes sharing one scope key delivers per step as above; the optional tier, Path B and web use `resolve` (same `step`).

### Defining "the resolved session" precisely
The session of the `{ _tag: "Session" }` value that a `step` or `resolve` call returns, with the carrier that call resolved it under. Its rotation is the `rotated` token of that session's memoised `VerifiedSession`.

### Options
| Option | Rule | Fixes | Does not fix | Cost |
|--------|------|-------|--------------|------|
| A. Predicate at verify | deliver in `verified` only if `counts(carrier, session)` (impersonation needs `actingAs`) | P1 | P4; P2 becomes a regression: the first caller (impersonation) does not deliver and the second carrier hits the memo, so the rotation is lost entirely | tiny diff; keeps the literal "at verify time" |
| B. Settle at resolution (recommended) | `verified` delivers nothing; `settle` runs for the resolved session after admission (carrier = resolving carrier), and on `StoreUnavailable` in the principal stage before the failure propagates; once per (scope, session) | P1, P2, P4, web W2 and web's id filter becomes dead code | a fiber interrupted between verify and settle (a disconnect mid-resolver) loses that rotation; recovered by the grace window (RRS-005) because the old secret verifies for `rotationGrace` and the next verify rotates again [ASSUMED: not run] | one WeakMap and one function; delivery moves from verify to the end of the principal stage (still before the handler body, so ADR-EA-045's later `SessionDelivery.end` handler ordering is preserved [ASSUMED]) |
| C. Deliver all, decide at the sink | pre-response handler consults a recorded "resolved session" at response time | P1, P4 | still wrong carrier on P2 unless the carrier is also recorded; puts the rule in the sink | a second copy of the rule in `Scopes.ts` |

**Recommendation: B.** How "still delivered at verify time when a later step fails" coexists with "only the resolved session": the failing later step is the principal stage (resolver or, with RES-03, the user read) of the very session that verified; that session is the candidate, so its rotation is settled in the failure branch before the error surfaces (probe P5's behaviour is preserved, now by `tapError`). Failures after settle (a handler failing after authentication) cannot lose it: the pre-response handler is registered during the middleware, before the handler body, exactly as today. A session refused by a deterministic rule after verify (APS-006, tier admission) is the only thing no longer delivered. The phrase "at verify time" in the requirement is satisfied in effect, not literally; flag this to the user (Open Question 1).

### What each option keeps or changes (text)
- **ADR-EA-042** decision 1 ("the rotation hand-off") and 2 (`collecting`: "rotations collected and rendered by the caller") keep their wording; decision 7 (web renders with `SessionCookie.render`, returns `Session.rotated`) keeps; the revision adds decision 10 (below). Alternative (e) "A per-request whole-resolution memo: Not needed" stays true. `Scope` interface comment "Called once, by the one verify that rotated (the memo owner)" (Resolution.ts:30) changes to "called once per settled session".
- **PIL-005** (`spec/behaviors/07-sessions.md:84`): "a `verify` that rotated MUST have the new secret delivered on the response to that same request — on every route style … and every handler outcome" changes under B to "…whose session resolves, or whose resolution fails with a store outage"; a session the credential policy refuses (not counted, not admitted) is not delivered. Needs a Revision bump of `07-sessions.md` (now 1.12) and a Change History row.
- **NHS-006** (a re-wrapped request shares the scope, memo test M2): kept; the new `settledSessions` table keys on `scope.key` like the other three tables.
- **NHS-007** (delivery failure must not turn a response into a 500; `rotationDelivery` logs and returns undecorated): kept, `rotationDelivery` untouched.
- **RRS-005** (grace window, `07-sessions.md:86`): relied on; a dropped rotation of a refused session recovers through the grace window; no text change.
- Path B text (BEH-EA-153 "Sharing the resolution includes sharing its side effect … the delivery of the new secret is registered on the request itself"): still true; the registration moves from verify to settle.

### Pins per path (RES-02)
HTTP: add to `packages/server/test/Authentication.test.ts` (it already has `RotationApi`/`serve`/`RotationLayer`, lines 333-378): (a) impersonation cookie with an ordinary rotating session + own session cookie delivers only `__Host-session` (P1); (b) the same token in both cookies delivers `__Host-session`, not `__Host-impersonation` (P2); (c) refused-principal fall-through to a bearer delivers only `set-auth-token` (P4, needs a resolver variant, `Credentials.PrincipalResolver` layer with a `ServicePrincipal` for one user); (d) resolver outage after a rotating verify: 503 and `__Host-session` still present (P5). Web: extend `Session.test.ts` "getSession rotation rendering" (line 479) with P2/W2. Credentials level: a `settle`-once test in `Credentials.test.ts` group M (user tier then machine tier, one `deliver`, the existing M5 stays unedited and must still pass: exactly one `Rotation` with `carrier: "bearer"`). Write (a)-(c) and the web case first as held `it.fails` (the BASE-02/03 pattern), run unwrapped once to confirm a real assertion diff, flip in the commit that moves delivery.

## RES-03 — design pass

### Shape comparison
| Question | Candidate | Verdict (evidence) |
|----------|-----------|--------------------|
| Type of `facts` | `Option<UserRecord>` value | Rejected. The resolver can only be called after the read, so the read and the resolution are sequential. The RSC-007 test [VERIFIED: Session.test.ts:345-371] has `findById: Deferred.await(gate).pipe(Effect.andThen(base.findById(id)))` and a resolver that does `Deferred.succeed(gate, undefined)`; with a value-typed `facts` the engine awaits `findById` before calling the resolver: deadlock (the test's own comment: "a sequential findById-then-resolve deadlocks"). |
| Type of `facts` | `{ readonly user: Effect<Option<UserRecord>, Api.StoreUnavailable> }`, one shared memoised read | **Recommended.** Probe: default resolver ignoring facts (gated), facts resolver asked, facts resolver not asked, default not asked, and two outage cases: `reads= 1` for every case that reads at all, `reads= 0` for default-not-asked; the gated case completes (concurrent); outage fails with `StoreUnavailable` in both resolver kinds [VERIFIED: probe output below]. |
| Option name and shape | `{ readonly user: true }` as a 4th argument of `resolve` | Recommended (matches CONTEXT's example). `exactOptionalPropertyTypes` is untouched: the property is required with literal type `true`, absent means off; a widened boolean is a compile error (probe `@ts-expect-error` held). |
| Where the user lands | `user: Option<Users.UserRecord>` on the **Session** variant only, via `ResolvedWithUser<P>` | Recommended. `Claimed` has no session, hence no `userId` to read; web already returns `undefined` for `Claimed`. |
| Option off | the field does not exist on the returned type (overload 1) | Recommended over `user: Option.none()` always present, which is indistinguishable from "user gone" and would fail open for a caller that forgot the option. |
| Rotation to deliver | `rotation: Option<Rotation>` on the Session variant of `Resolved` (and so on `ResolvedWithUser`), still handed to `scope.deliver` at settle | Recommended: one call returns everything (the roadmap's wording), web needs no `Ref` and no filter. Cost: the same fact has two channels (value for web, sink for HTTP), both produced by `settle`; `collecting`'s `Ref` becomes unused by in-repo code but stays exported (the 18-name value pin and test C1 keep it). Alternative: `Resolved` unchanged and web reads `rotations[0]` (smaller diff, but then the phase's "returns the rotation" is only true of the scope). |

Probe output (scratchpad `zzProbeFacts.test.ts`, the repo's `once` copied, memory `Users`):
```
default resolver, asked, gated (concurrency) reads= 1 ok= true 
facts resolver, asked reads= 1 ok= true 
facts resolver, not asked (lazy) reads= 1 ok= true 
default resolver, not asked reads= 0 ok= true 
facts resolver, asked, outage reads= 1 ok= false StoreUnavailable
default resolver, asked, outage reads= 1 ok= false StoreUnavailable
```
(The two remaining `tsc` messages in that probe were plumbing in the probe's own `raw` helper, not in the design; the overload block and the `@ts-expect-error` produced no error.)

### The resolver side
`PrincipalResolverShape.resolve: (session, facts?: PrincipalFacts) => Effect<Api.Principal, Api.StoreUnavailable>`. A custom one-argument resolver stays assignable (fewer parameters): `Layer.succeed(Credentials.PrincipalResolver, { resolve: (session) => … })` is the pattern used at `Session.test.ts:361`, `CredentialTable.ts:332`, `SubjectExtractor.test.ts:271`, `BearerReentry.test.ts:203`. `PrincipalResolverWithUserFactsLive` keeps `Layer.effect(PrincipalResolver, …)` and its `Users` requirement, because direct callers pass no facts: `Authentication.test.ts:715-760` (`resolver.resolve(session)`), `AuthHost.test.ts:513`, `features/step-definitions/SessionAssuranceSteps.ts:87,98`, `AuthenticationWorld.ts:580`. Rule: `facts !== undefined ? facts.user : own findById read`, `Option.some` → `Users.isEmailVerified`, `None` → `false` (the current fail-closed `UserNotFound -> false`), `StoreUnavailable` propagates (as today). Direct calls therefore keep their exact current behaviour (their tests stay unedited). BDD `AuthenticationSteps.ts:580` pins `assert.deepEqual(Object.keys(resolver), ["resolve"])`: the resolver object must keep exactly the key `resolve`.

### Requirements and hosts
- `Credentials.make` today: `Sessions | PrincipalResolver` [VERIFIED: Resolution.ts:113-115, `/** Built once per adapter layer (or per web call); `R` = `Sessions | PrincipalResolver`. */`]. **Unchanged** under the recommendation; a call that passes `{ user: true }` has `R = Users.Users`.
- Builders and whether they have `Users`: `AuthenticationLive`, `MachineAuthenticationLive`, `OptionalAuthenticationLive` declare `Sessions.Sessions | Credentials.PrincipalResolver` (Authentication.ts:154-157, 172-175, 206-209): no `Users`, no option used, unchanged. `SubjectExtractorLive` declares `Sessions | PrincipalResolver | ClientAddress | SecureRandom` (qadi `SubjectExtractor.ts:41-48`): unchanged. `AuthHost`/`AuthHttp`/`@awthaq/test` composition only pass `principalResolver` (`AuthHost.ts:80,273-277`, `AuthHttp.ts:126,163`, `composition.ts:115-116,190-192`): unchanged types; `Credentials.PrincipalResolver` is in AuthHost's `Provided` (AuthHost.ts:192). Web is the only caller that asks, and `SessionServices = Sessions.Sessions | Users.Users | Credentials.PrincipalResolver` (Session.ts:149) already includes `Users`: `SessionRuntime` and `@awthaq/next` need no type change.
- On HTTP with `WithUserFactsLive`, nobody asks, so `facts` is absent and the resolver does its own single read per call (status quo). The "one read per request" claim therefore holds where the caller asked (web) and, per resolver call, on HTTP. Making HTTP share one read across steps would need `Users` in `make` (rejected above). Flag (Open Question 2).

### Call sites of `PrincipalResolverWithUserFactsLive` and `PrincipalResolver` (grep, whole repo minus `.planning` history, `lib`, tool dirs) [VERIFIED: grep]
| Site | Use | How it moves |
|------|-----|--------------|
| `packages/server/src/internal/PrincipalResolver.ts:21-25,70-86` | definition | gains `facts?`; WithUserFacts reads facts when given |
| `packages/server/src/Credentials.ts:20-24` | facade re-exports | + `PrincipalFacts` type; value surface unchanged |
| `packages/web/src/Session.ts:104-118` | the decorator | deleted (RES-03) |
| `packages/server/src/AuthHost.ts:79-80`, `AuthHttp.ts:125-126`, `packages/test/src/internal/composition.ts:114-116`, `packages/api/src/Api.ts:40` | doc comments / option types | no code change; comment wording may add "(web `getSession` shares the one read)" |
| `features/step-definitions/AuthenticationWorld.ts:217-219` | the `userFacts` BDD variant | unchanged (HTTP, no facts) |
| `packages/server/test/AuthHost.test.ts:496-520`, `MiddlewareFor.test.ts:153`, `Authentication.test.ts:743,762`, `Session.test.ts:551-571`, `CredentialsSurface.test.ts:176` | tests | green unedited (see "Tests") |
| `packages/jwt/test/BearerReentry.test.ts:203`, `qadi/test/SubjectExtractor.test.ts:271`, `server/test/support/CredentialTable.ts:332`, `Session.test.ts:361` | custom one-arg resolvers | compile unchanged |
| `features/.../SessionAssuranceSteps.ts:87,98`, `AuthenticationWorld.ts:580`, `AuthenticationSteps.ts:455` | direct `resolver.resolve(view)` | unchanged |
| `packages/server/README.md:21`, `packages/test/README.md:6`, `examples/memory-server/app.ts:83` | published docs/example mention only the option name and `PrincipalResolverLive` | no contract text to rewrite |
No README or doc example shows the resolver signature; the published contract for it is ADR-EA-042 and BEH-EA-069 (`spec/behaviors/09-authentication-middleware.md:104-111` still shows `resolve: (session: Session) => Effect.Effect<Principal, never>`, already stale on `E`) — update that snippet in the same revision.

### Web after RES-03 (sketch)
```typescript
const resolveCookies = (cookieHeader: string | null) =>
  Effect.gen(function* () {
    const credentials = yield* Credentials.make;           // Sessions | PrincipalResolver, no decorator
    const { scope } = yield* Credentials.collecting;       // key + claim none; its Ref is not read
    const presented = yield* Credentials.presented({ cookie: (n) => cookieValue(cookieHeader, n), header: () => undefined });
    const resolved = yield* credentials.resolve(presented, Credentials.userTier, scope, { user: true }); // R: Users
    if (resolved._tag === "Claimed") return undefined;
    if (Option.isNone(resolved.user)) return undefined;     // BEH-EA-185: the session's user is gone
    const rotated = Option.isNone(resolved.rotation) ? undefined : { token: resolved.rotation.value.token,
      cookie: yield* SessionCookie.render(resolved.rotation.value.session, resolved.rotation.value.token,
        resolved.rotation.value.carrier === "impersonation" ? "impersonation" : "session") };
    return { principal: resolved.principal, user: resolved.user.value, session: resolved.session, rotated };
  }).pipe(Effect.catchTag("Unauthenticated", () => Effect.succeed(undefined)));
```
Note the Session.test.ts outage mock is `Layer.mock(Users.Users)({ findById })`: the engine's read must call only `findById`.

## RES-04 — Path A, pins, ADR revision

**Path A.** `packages/server/src/Authentication.ts:99-148` `tierHandlers`: `handler(carrier)` calls `credentials.step(carrier, presented, tier, Credentials.httpScope(request, yield* Api.AuthRequestContext))` (line 108) and `serve(resolved.carrier, httpEffect, resolved.principal)`; returns `impersonation: handler("impersonation"), cookie: handler("cookie"), apiKey: handler("apiKey"), bearer` (lines 146-149; the user tier drops `apiKey`, lines 163-167). The header comment at Authentication.ts:90-98 states the invariant: "one handler per declared scheme, each running exactly one carrier through `Credentials.step`; Effect's security loop over the declaration is the chain … A handler that ran the whole chain would ignore its declaration (REQ-EA-203 redeclares it)". The optional tier is the one place that calls `resolve` (Authentication.ts:211-240). **What must be protected:** `step`'s public signature (4 parameters) and its meaning (one carrier, no fall-through), the per-scope outage record (MA-004: `step`'s `tapError` at Resolution.ts:225-229), no handler calling `resolve`, and `serve` consuming only `carrier` and `principal`. Adding fields to the `Resolved` value is harmless to Path A, which rebuilds the object at Resolution.ts:216-223 and must carry the new `rotation` field there. Tests that exercise it: group A of `Authentication.test.ts` (the credential table through the router), BDD "no configuration, priority number, or runtime flag changes which scheme is tried first" (`AuthenticationSteps.ts:625-654`), `ContractStratumSteps.ts:527` (`ReorderedAuthentication`), `QadiBridgePathBSteps.ts:230-250` (`credentials.step("cookie", …)`), `features/step-definitions/shared/ResolveCredential.ts:27-35`. Implementation hint: keep `step` as a thin wrapper over an internal `stepWith(..., options?)` that `resolve` also uses, so no 5th public parameter is added to `step`. Cheap structural guard to add (same style as the BDD source-grep at `QadiBridgePathBSteps.ts:418-421`): a test that reads `Authentication.ts` and asserts `credentials.step(` occurs in `tierHandlers` and `credentials.resolve(` only in `OptionalAuthenticationLive`.

**Type pins.** All in `packages/server/test/CredentialsSurface.test.ts`, checked only by `npx tsc -p tsconfig.test.json` ("nothing runs", header lines 1-7); `tsc -b` compiles `src` only (`packages/server/tsconfig.src.json` includes `src/**/*.ts`), so the src change is checked by `tsc -b` and the pins by the test tsconfig; run both after every task. What they pin today, verbatim:
- `RotationShape` (line 38): `{ readonly carrier: SessionCarrier; readonly session: Sessions.SessionView; readonly token: Redacted.Redacted<string>; }` — unchanged by this phase.
- `ScopeShape` (line 49): `{ readonly key: object; readonly deliver: (rotation: Rotation) => Effect.Effect<void>; readonly claim: (carrier: ClaimCarrier, credential: Redacted.Redacted<string>) => Effect.Effect<Option.Option<Api.Principal>, Failure>; }` — unchanged (the `deliver` seam stays).
- `ResolvedShape` (line 63): `Equal<Resolved<Api.UserPrincipal>, | { readonly _tag: "Session"; readonly carrier: SessionCarrier; readonly principal: Api.UserPrincipal; readonly session: Sessions.SessionView; } | { readonly _tag: "Claimed"; readonly carrier: ClaimCarrier; readonly principal: Api.UserPrincipal; }>` — **changes** (+ `readonly rotation: Option.Option<Rotation>` on `Session`). Additive; `Pin change:` commit.
- `PrincipalResolverShapeShape` (line 120): `{ readonly resolve: (session: Sessions.SessionView) => Effect.Effect<Api.Principal, Api.StoreUnavailable>; }` — **changes** (+ `facts?: PrincipalFacts`). Additive; `Pin change:`.
- `TierShape` (110), `CarrierShape` (80), `SessionCarrierShape` (82), `ClaimCarrierShape` (86), `PresentedShape` (88), `SourceShape` (100), `CredentialResolverContributionShape` (131), `CredentialResolversShapeShape` (149) — unchanged.
- Value surface (line 168): `it("the Credentials value surface is exactly these 18 names"` — unchanged (no new value; `make`'s result type is not pinned by name).
- Type-name surface (line 191): `it("the Credentials type surface is exactly these 12 names, and the facade only re-exports"` lists `Carrier, ClaimCarrier, CredentialResolverContribution, CredentialResolversShape, Presented, PrincipalResolverShape, Resolved, Rotation, Scope, SessionCarrier, Source, Tier` — **changes** to 14 names with `PrincipalFacts` and `ResolvedWithUser` (the facade must name them or consumers hit TS2883 "cannot be named"). Additive; `Pin change:`. New shape pins for the two new types go in the same commit.
Convention for `Pin change:` commits in this milestone: subject starting `Pin change:`, test-files-only (`git log --grep "Pin change"` shows `f672b050`, `42873491`, `76bd5133`), with a mechanical neutrality check (Phase 13's `13-pin-neutral.sh`); here the check is "only added lines/statements" (a `git diff` listing), and `tsc -p tsconfig.test.json` green on both sides of the commit.

**ADR-EA-042 revision, additively.** Header today: `| Revision | 1.2 |`, `Effective Date | 2026-10-18`, Change History `1.0 (2026-10-18): Initial release (architecture plan 11) <br> 1.1 (2026-11-08): Related: ADR-EA-047, request facts are read from `AuthRequestContext` (architecture plan 26) <br> 1.2 (2026-11-10): decision 9: CurrentUser.Caller is the domain caller; admin-tier modules take it (architecture plan 40)` [VERIFIED: spec/decisions/042-credential-resolution-module.md:7-13]. Pattern: bump Revision, append a Change History row, and **append** a numbered decision (9 was appended at 1.2) without rewriting 1-9. Plan: Revision 1.3 (2026-12-03), new **decision 10** "One call resolves a whole request": the optional `{ user: true }` option and `ResolvedWithUser`, `PrincipalResolver.resolve(session, facts?)` with the shared lazy read, `Resolved.rotation`, and the settle rule (one rule, resolved session only, carrier it resolved under, outage-after-verify still delivered); add to "Consequences / Positive" one line; the sentence in decision 2 about `collecting` stays true. Do not reword decisions 1-9; alternative (e) stays. The traceability row at `spec/traceability.md:180` already lists `Session.test.ts`; add the new test names if the row enumerates them. Revisions to bump with matching Change History (check 14): `24-nextjs-ssr.md` 1.3→1.4 (RES-01 note, then RES-03 wording), `07-sessions.md` 1.12→1.13 (PIL-005), `09-authentication-middleware.md` 1.7→1.8 (BEH-EA-069 snippet), the ADR 1.2→1.3. `pnpm spec:verify:strict` must stay `PASS: 32 FAIL: 0 SKIP: 0`.

## Tests

**Pin current behaviour; must stay green unedited**
- `packages/web/test/Session.test.ts`: all of "getSession (BEH-EA-185)" incl. **RSC-007** (line 345, the concurrency proof: with the engine's `Effect.all` it still completes), the planted-rotation case (line 480), "IC-007" cases, the companion (529), the `WithUserFactsLive` outage pin (551), `makeGetSession` dedupe (146).
- `packages/server/test/Credentials.test.ts`: T1-T23 × 3 tiers, T17, M1-M5 (M5 = exactly one `Rotation`, carrier `"bearer"`, across user and machine tier: `settle` must dedupe), O1-O3, D (declarations), C1 (collecting collects 1 rotation, carrier `"cookie"`), C2.
- `packages/server/test/Authentication.test.ts`: group A parity, rotation delivery tests at lines 516-690 (typed-error response still carries the cookie; exactly once; bearer header; ADR-EA-045 sign-out drops `set-auth-token`; no rotation no delivery), `PrincipalResolver amr and user facts` (698-760, direct one-arg `resolve`).
- `packages/server/test/AuthHost.test.ts:496-520`, `MiddlewareFor.test.ts:145-160`, `packages/qadi/test/SubjectExtractor.test.ts` (incl. the PIL-005 Path-B-only rotation case at 160), `packages/jwt/test/BearerReentry.test.ts`, `packages/next/test/GetSession*.test.ts`.
- BDD: `features/features/07-client-integration/24-nextjs-ssr.feature` REQ-EA-522/523/1316 (wired through `NextSsrWorld`), the Authentication scenarios incl. the `userFacts` variant (`AuthenticationSteps.ts:625-654`), `QadiBridgePathBSteps.ts` (greps `SubjectExtractor.ts` for exactly one `credentials.resolve(`: qadi source must not change shape).
- Pins `CredentialsSurface.test.ts`: the value-surface test and the nine unchanged shapes stay as they are.

**Legitimately change**
- `Session.test.ts:513`: `it.fails` → `it` (RES-01), comment removed.
- `CredentialsSurface.test.ts`: `ResolvedShape`, `PrincipalResolverShapeShape`, the type-name list, + two new shape pins (each a `Pin change:` commit).
- `Session.test.ts:551` title (cosmetic) after RES-03.
- New tests: RES-02 pins per path (above), RES-03 one-read tests in `Credentials.test.ts` (needs a `users` field on the `Variant` in `support/CredentialTable.ts`, since `layerFor` has no `Users`; a counting `Users` decorator like the `decorate` Sessions variant), the `Authentication.ts` structural guard, web outage/gone-user cases already exist.

**BDD coverage today:** rotation delivery on HTTP is covered only by unit tests (no `.feature` scenario), `emailVerified` by the `userFacts` variant only for ordering plus the unit tests above, web `getSession` by REQ-EA-522/523/1316 (no outage scenario). No BDD change is required; adding an outage scenario is optional and would raise `BDD passed` by its scenario count.

## Common Pitfalls

### Pitfall 1: delivering in `verified` loses the carrier on a memo hit
**What goes wrong:** the same token under two carriers verifies once (`once` is keyed by credential value); the first caller's carrier is stored (P2/W2).
**How to avoid:** settle with the *resolving* step's carrier; add the P2 pin on both paths.
**Warning signs:** `__Host-impersonation` in a response for a request whose impersonation session carries no `actingAs`.

### Pitfall 2: deadlocking RSC-007 with a value-typed `facts`
**What goes wrong:** read-before-resolve; the gated test hangs 500 ms then reports `"deadlock"` (Session.test.ts:398-402).
**How to avoid:** lazy shared read, `Effect.all(..., { concurrency: "unbounded" })`, only when asked.

### Pitfall 3: the user read's outage swallowed again
**What goes wrong:** any `Effect.option`/`catchAll` on the read re-creates BASE-03.
**How to avoid:** catch exactly `"UserNotFound"`; add the web test for outage under the *facts* path too (the existing pin at Session.test.ts:551 and the held case cover it).

### Pitfall 3b: `settle` skipped on the user-read outage
**What goes wrong:** with RES-03 the principal stage has two failure sources; settling only on resolver failure loses a rotation when the user read fails.
**How to avoid:** `tapError` wraps the whole `Effect.all`, not just the resolver.

### Pitfall 4: overload/`R` mismatch
**What goes wrong:** an implementation that always `yield* Users.Users` makes every plain `resolve` require `Users` at runtime although its type says `never`.
**How to avoid:** read `Users` only in the option branch; add a test that runs a plain `resolve` in a context without `Users` (every existing `layerFor` test already does).

### Pitfall 5: spec revision check
**What goes wrong:** Revision bumped without a Change History row (or vice versa) fails `spec:verify:strict` check 14.

### Pitfall 6: type pins edited in the same commit as behaviour
**What goes wrong:** a pin change hidden in a feature commit; the milestone's rule is pins before moves, `Pin change:` commits. Land `PrincipalFacts`/`rotation` types and their pins first (additive), then the behaviour.

### Pitfall 7: `Effect.all` unbounded and `once` interrupt semantics
**What goes wrong:** when the resolver fails first, the in-flight owner of the user read is interrupted; `once` deletes the slot (`Effect.onInterrupt`, Resolution.ts:87-90), which is correct, but a test that counts reads under an outage must tolerate a count of 1 (probe: `reads= 1`).

## Code Examples

### The held-then-flipped pattern for RES-02 pins (existing style)
```typescript
// Source: packages/web/test/Session.test.ts:512-513 (the BASE-03 hold, verbatim comment)
  // RES-01 turns this green: flip it.fails to it in the same commit as the fix.
  it.fails("rejects with StoreUnavailable when every Users read fails …", () => …)
```

### HTTP pin skeleton (probe-tested arrangement)
```typescript
// P1 (scratchpad/14-research/zzProbeRotation.test.ts): TestClock.adjust(Duration.hours(2)) past touchEvery, then
// serve({ cookie: `${Api.ImpersonationCookie.key}=${planted}; ${Api.SessionCookie.key}=${own}` })
// assert: Object.keys(response.cookies.cookies) deep-equals [Api.SessionCookie.key]
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| web decorates `PrincipalResolver` with a `Ref` (RSC-007, Session.ts:105-116) | engine owns one shared read; resolver gets `facts?` | this phase | web loses `Ref`, decorator, `Users` plumbing |
| deliver in `verified`, filter in web | settle at resolution | this phase | one rule, right carrier |
| `PrincipalResolverWithUserFactsLive` always its own read | reads `facts` when supplied | this phase | one read where the caller asked |

**Deprecated/outdated:** none removed. `collecting` stays exported (value surface pinned at 18) but loses its only in-repo consumer of `rotations`; removing it is a later, separately pinned decision.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Option B (settle) keeps the ADR-EA-045 handler order (later `SessionDelivery.end` handler still removes `set-auth-token`) because `settle` runs inside the middleware before the handler body | RES-02 | The sign-out test at Authentication.test.ts:586 would fail; caught immediately by that unedited test |
| A2 | A fiber interrupted between verify and settle loses that rotation, recovered by the 30 s grace window | RES-02 | If grace is `Duration.zero` in a deployment, that user re-authenticates in a rare disconnect race |
| A3 | The Postgres vitest leg moves by the same −1 expected fail / +1 passed for the flipped case | RES-01 | Baseline arithmetic only |
| A4 | An impersonation session did not rotate in probe P6 because of its session shape, not a bug | RES-02 | None for this phase (P1 uses an ordinary session) |
| A5 | `ResolvedWithUser` and `PrincipalFacts` must be exported from the facade to avoid TS2883 for consumers | RES-04 | If not needed, the type-name pin grows by two names unnecessarily (harmless) |
| A6 | Overload declarations inside the `Effect.gen` closure of `make` compile like the module-level probe | RES-03 | May need to hoist the function or type the returned object explicitly (a named interface for the `make` result) |
| A7 | `Resolved.rotation` (value) plus `scope.deliver` (sink) is preferred over reading `rotations[0]` in web | RES-03 | User may prefer the smaller diff (Open Question 3) |

## Open Questions

1. **"Delivered at verify time" vs "settled at the end of the principal stage"**
   - What we know: literal verify-time delivery cannot know the carrier or whether tier admission will refuse the session; probes P1/P2/P4 show it delivers the wrong rotation or the wrong cookie.
   - What's unclear: whether the user accepts "before any later failure surfaces" as the meaning of "still delivered at verify time when a later step fails".
   - Recommendation: accept Option B and record the reading in ADR decision 10; the resolver-outage pin (P5) proves the guarantee that mattered (ticket 01).
2. **One read per request on the HTTP path with `WithUserFactsLive`**
   - What we know: nobody asks the user on HTTP; the resolver reads itself once per `resolve` call.
   - What's unclear: whether "one read per request, not two" must also hold across two middlewares of one request.
   - Recommendation: out of scope; it would need `Users` in `make`. State it in the ADR.
3. **`Resolved.rotation` on the value vs reading `collecting`'s `Ref`**
   - Recommendation: value (cleanest, matches the roadmap text); cost is the second channel and an idle `Ref`.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| node | everything | ✓ | v26.13.0 | — |
| pnpm | scripts | ✓ | 11.20.0 | — |
| tsc | `tsc -b`, test tsconfig | ✓ | `Version 7.0.2+effect-tsgo.0.67.4` | — |
| vitest | tests | ✓ | 5.0.2 | — |
| Docker | `pnpm test:pg` only | ✓ (not used by me); `docker ps -a | grep -c awthaq-test-pg` printed `0` | — | the Postgres leg is only the closing full run |

No missing dependency. This phase touches no store schema, so Postgres by file is optional; the closing full `pnpm test:pg` is the Phase 13 convention.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.0.2 with `@effect/vitest`; BDD through `features/`; type pins via `tsconfig.test.json` |
| Config file | root `vitest.config.ts` (projects `packages/*`, `examples/*`), per-package `vitest.config.ts`, `tsconfig.test.json` |
| Quick run command | `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json && env -u AWTHAQ_POSTGRES_URL pnpm exec vitest run packages/web/test/Session.test.ts packages/server/test/Credentials.test.ts packages/server/test/CredentialsSurface.test.ts packages/server/test/Authentication.test.ts` |
| Full suite command | `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json && env -u AWTHAQ_POSTGRES_URL pnpm test && env -u AWTHAQ_POSTGRES_URL pnpm test:bdd && pnpm circular && pnpm check:error-tags && pnpm check:contract-tests && pnpm check:readmes && pnpm spec:verify:strict`, then one `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` (no file) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| RES-01 | outage rejects `StoreUnavailable`; gone user answers `undefined` | unit | `pnpm exec vitest run packages/web/test/Session.test.ts -t "BASE-03"` | ✅ (flip `it.fails`) |
| RES-02 | HTTP: P1, P2, P4 pins; P5 verify-time delivery | unit (router) | `pnpm exec vitest run packages/server/test/Authentication.test.ts -t "rotation"` | ❌ Wave 0 (new cases in existing file) |
| RES-02 | web: planted (exists), same-token carrier (W2) | unit | `pnpm exec vitest run packages/web/test/Session.test.ts -t "rotation rendering"` | ✅ exists + ❌ one new case |
| RES-02 | settle once across tiers (M5 unedited) + one-rule at engine level | unit | `pnpm exec vitest run packages/server/test/Credentials.test.ts -t "M5\|settle"` | ✅ + ❌ new |
| RES-03 | one `findById` in every combination; concurrency (RSC-007) | unit | `pnpm exec vitest run packages/server/test/Credentials.test.ts packages/web/test/Session.test.ts -t "user read\|RSC-007"` | ❌ Wave 0 (`Variant.users`, counting `Users`) |
| RES-03 | outage of the read propagates; `UserNotFound` → `None` | unit | same files, `-t "Users outage"` | ✅ web / ❌ Credentials level |
| RES-03 | web no longer decorates (`PrincipalResolver.of` absent from `Session.ts`) | structural | `grep -c "PrincipalResolver.of" packages/web/src/Session.ts` → `0` | n/a |
| RES-04 | `CredentialsSurface` pins (shapes, 18 values, 14 types) | type | `npx tsc -p tsconfig.test.json` and the surface test | ✅ (pin-change commits) |
| RES-04 | Path A one `step` per scheme | structural + BDD | `pnpm exec vitest run packages/server/test/Authentication.test.ts`; `pnpm test:bdd` | ❌ small guard test |
| RES-04 | ADR revision additive, spec checks | script | `pnpm spec:verify:strict` | ✅ |

### Sampling Rate
- **Per task commit:** `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json` plus the task's test files (every plan keeps the `CredentialsSurface` pins green on both).
- **Per wave merge:** `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm check:error-tags`, `pnpm spec:verify:strict`, `pnpm knip 2>&1 | grep -E '^(packages|features|spec|examples|scripts)/'` prints nothing.
- **Phase gate:** the full suite command and one full no-file `pnpm test:pg`.

### Wave 0 Gaps
- [ ] `.planning/phases/14-credentials-one-call-resolution-droppable/14-BASELINE.md` — HEAD sha (this branch, from `8a1e84bc`), toolchain, the gate table below measured at the plan's start, the two expected fails named (`packages/test/test/PluginMigrations.test.ts`, `packages/web/test/Session.test.ts`, per 13-BASELINE.md), the 2 pre-existing `warning TS377149` in `features/step-definitions/TestingHarnessSteps.ts`, lint baseline (2 errors, 7 warnings in tracked code), and the explicit expected movement: RES-01 `7001 -> 7002 passed | 1 expected fail`.
- [ ] `Variant.users` (a counting/gated `Users` layer) in `packages/server/test/support/CredentialTable.ts` for the RES-03 tests.
- [ ] held `it.fails` pins for P1/P2/P4 and web W2 (written, run unwrapped once, flipped in the settle commit).
- [ ] `Authentication.ts` structural guard test.

Baseline numbers recorded by the orchestrator at HEAD (not re-run by me) [CITED: 14 task prompt]: `pnpm test` 7001 passed | 2 expected fail | 54 skipped; `pnpm test:bdd` 1587 passed; full no-file `pnpm test:pg` vitest 7074 passed | 2 expected fail | 2 skipped and BDD leg 1588 passed | 44 skipped; `pnpm check:error-tags` 165/137; knip only `Unused files (165)`. Held case: the BASE-03 `it.fails` becomes a pass (expected fail −1, passed +1). Every new test adds to `passed`; record the per-plan counts in the SUMMARY, the way 13-BASELINE.md compares "Phase close vs measured".

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Credentials engine: fall-through only on `Unauthenticated`, outage stops the chain (MA-004); a store outage is never "signed out" (RES-01) |
| V3 Session Management | yes | Rotation of the session secret delivered to the right cookie, `Cache-Control: no-store`, one delivery per rotation, grace window (RRS-005) |
| V4 Access Control | yes | Tier admission refuses non-`User` principals on the user tier; impersonation cookie counts only with `actingAs` (APS-006) |
| V5 Input Validation | yes | Cookie parsing stays in `CookieHeader.ts`/`presented`; the option is a literal type, the engine tests `options.user === true` at runtime |
| V6 Cryptography | no | no new crypto; tokens remain `Redacted` |

### Known Threat Patterns for this change (STRIDE)
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Fail-open session answer: an outage reported as "signed out" (today's BASE-03) or `user: None` when the option was off | Spoofing / Denial (wrong authz state) | catch only `"UserNotFound"`; the field does not exist when not asked; outage tests on web for default and facts resolvers |
| Rotation delivered to the wrong cookie or for a refused session (P1, P2, P4) | Tampering / Information disclosure (a live secret in an unintended cookie) | settle only for the resolved session, with the resolving carrier; pins P1, P2, P4, W2 |
| Rotation lost on a later failure (P5) | Denial (silent logout after grace) | settle on `StoreUnavailable` in the principal stage; pin P5 |
| Second user read under load (resolver and caller each read) | Denial (extra store load per request) | one `once` read per (scope, user); count test in all combinations |
| Type escape around the new option (`{ user: boolean }`, an assertion, a runtime JS caller passing `{ user: 1 }`) | Elevation / Tampering | overload with literal `true`; no `as`; runtime check `=== true`; `// @ts-expect-error` negative type test in the new type test |
| Planted impersonation session | Elevation of privilege | APS-006 filter stays judged on the session before the resolver; unchanged and still pinned (T-rows) |
| A custom resolver that ignores `facts` | n/a | by design: facts are optional and lazy, an ignoring resolver costs nothing and cannot cause a second read |

## Sources

### Primary (HIGH confidence)
- Repo files read in full this session: `packages/server/src/Credentials.ts`, `internal/Resolution.ts`, `internal/Scopes.ts`, `internal/PrincipalResolver.ts`, `internal/Presented.ts`, `packages/web/src/Session.ts`, `packages/web/test/Session.test.ts`, `packages/server/test/CredentialsSurface.test.ts`, `spec/decisions/042-credential-resolution-module.md`; plus targeted reads of `Authentication.ts`, `Credentials.test.ts`, `Authentication.test.ts`, `CredentialTable.ts`, `Wiring.ts`, `Users.ts`, `Errors.ts`, `Sessions.ts`, `SubjectExtractor.ts`, spec behaviours 07/09/24, `.changeset/*`, `check-drift.mjs`.
- Scratch probes run this session (RES-01 fix flip, HTTP rotation matrix P1-P6, web W2, facts/one-read matrix, overload types), files in `/private/tmp/claude-502/-Users-mohammadalmechkor-Projects-Perso-awthaq/b70c75c0-4eaa-475e-b4e5-0128d7f5c9a2/scratchpad/14-research/`.
- `effect@4.1.2` `src/Effect.ts` (`cached` at line 14530).

### Secondary (MEDIUM confidence)
- `.planning/research/ARCHITECTURE.md` "Candidate 6" (same lazy-facts recommendation, reasoned from code), `08-GO-NO-GO.md` BASE-03 sections, `08-RESEARCH.md`, `13-RESEARCH.md`/`13-BASELINE.md` for conventions.

### Tertiary (LOW confidence)
- None.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — no change, versions read from the install.
- Architecture: MEDIUM — RES-01 and the one-read design are probe-verified; the settle rule and the engine-internal overloads are designed, runtime-probed in isolation, not implemented in the repo.
- Pitfalls: HIGH — each came from a probe or a read test.

**Research date:** 2026-12-03
**Valid until:** 30 days (stable internal code; re-check if Phase 13's branch merges change `Credentials` files, which it should not)
