// @awthaq/server — internal Resolution
//
// ADR-EA-042 decisions 1, 2 and 5: the resolution engine and the `Scope` seam types, with the per-request
// memo tables beside `make`, one of the internal modules behind `Credentials.ts`.

import { Observability, Sessions, Users } from "@awthaq/core";
import { Api } from "@awthaq/api";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import type { ClaimCarrier } from "./CredentialResolvers.ts";
import { PrincipalResolver, readUser } from "./PrincipalResolver.ts";
import type { PrincipalFacts } from "./PrincipalResolver.ts";
import type { Carrier, Presented, SessionCarrier, Tier } from "./Presented.ts";

// ---- the seam: a scope ----------------------------------------------------------------------------------

/** PIL-005: a verify that rotated, delivered when its session settles, with the carrier it resolved through (the delivery's channel and cookie kind). */
export interface Rotation {
  readonly carrier: SessionCarrier;
  readonly session: Sessions.SessionView;
  readonly token: Redacted.Redacted<string>;
}

/** The seam. One implementation per entry point kind (HTTP request, framework call). */
export interface Scope {
  /** PCS-006: the identity the per-request memo and outage record hang off. HTTP: `request.source` (NHS-006). */
  readonly key: object;
  /**
   * Called at most once per session per scope, when that session settles: it resolved the request (after admission
   * and the impersonation rule) or its principal resolution failed with `StoreUnavailable`.
   */
  readonly deliver: (rotation: Rotation) => Effect.Effect<void>;
  /** MAPS-001: the registry's principal for a claimed credential; `None` when nobody claims it. */
  readonly claim: (
    carrier: ClaimCarrier,
    credential: Redacted.Redacted<string>,
  ) => Effect.Effect<Option.Option<Api.Principal>, Api.Unauthenticated | Api.StoreUnavailable>;
}

/**
 * What a request resolved to. `Session` carries the row the web adapter needs and the rotation settle delivered for
 * this resolution (`None` when nothing rotated or the session was already settled on the scope); `Claimed` has none.
 */
export type Resolved<P extends Api.Principal> =
  | {
      readonly _tag: "Session";
      readonly carrier: SessionCarrier;
      readonly principal: P;
      readonly session: Sessions.SessionView;
      readonly rotation: Option.Option<Rotation>;
    }
  | { readonly _tag: "Claimed"; readonly carrier: ClaimCarrier; readonly principal: P };

/**
 * RES-03: what `resolve` answers when asked for the user (`{ user: true }`). `Session` adds the session's user, `None`
 * when it is gone; `Claimed` has no session, so no user. A flat union, so a structural pin can state it.
 */
export type ResolvedWithUser<P extends Api.Principal> =
  | {
      readonly _tag: "Session";
      readonly carrier: SessionCarrier;
      readonly principal: P;
      readonly session: Sessions.SessionView;
      readonly rotation: Option.Option<Rotation>;
      readonly user: Option.Option<Users.UserRecord>;
    }
  | { readonly _tag: "Claimed"; readonly carrier: ClaimCarrier; readonly principal: P };

type Failure = Api.Unauthenticated | Api.StoreUnavailable;

// PCS-006/TS-003: single-flight per (scope, slot). One Deferred per credential, created in one synchronous
// get-or-create step (JS is single-threaded, so it is atomic): the verify (or the claim) runs at most once per
// (scope, credential) under any interleaving. Keyed by `scope.key`, like Effect's own per-request state
// (`requestPreResponseHandlers` is a `WeakMap` on `request.source`), so the entry is garbage-collected with the
// request and needs no cleanup.
const sessionMemo = new WeakMap<
  object,
  Map<string, Deferred.Deferred<Sessions.VerifiedSession, Failure>>
>();
const claimMemo = new WeakMap<
  object,
  Map<string, Deferred.Deferred<Option.Option<Api.Principal>, Failure>>
>();
// RES-03: the one user read per (scope, user id), shared by the resolver and the caller that asked for the user.
const userMemo = new WeakMap<
  object,
  Map<string, Deferred.Deferred<Option.Option<Users.UserRecord>, Api.StoreUnavailable>>
>();
// MA-004: Effect's security chain falls through to the next scheme on *any* typed failure and answers with
// the last one's, so a `StoreUnavailable` from the cookie scheme would be overwritten by the bearer scheme's
// ordinary `Unauthenticated`. The first carrier that sees an outage records it here (weak-keyed on the scope)
// and every later step of the same scope fails with it before doing any work, so the final answer is the 503.
const outages = new WeakMap<object, Api.StoreUnavailable>();
// PIL-005: the session ids already handed to `scope.deliver`, per scope (weak-keyed like the tables above), so a
// session that several steps of one request resolve is delivered once.
const settledSessions = new WeakMap<object, Set<string>>();

const once = <A, E>(
  table: WeakMap<object, Map<string, Deferred.Deferred<A, E>>>,
  key: object,
  slot: string,
  effect: () => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const claimed = yield* Effect.sync(() => {
      const perScope = table.get(key) ?? new Map<string, Deferred.Deferred<A, E>>();
      table.set(key, perScope);
      const existing = perScope.get(slot);
      if (existing !== undefined) return { deferred: existing, owner: false, perScope };
      const deferred = Deferred.makeUnsafe<A, E>();
      perScope.set(slot, deferred);
      return { deferred, owner: true, perScope };
    });
    if (!claimed.owner) return yield* Deferred.await(claimed.deferred);
    yield* effect().pipe(
      Effect.onInterrupt(() => Effect.sync(() => claimed.perScope.delete(slot))),
      Deferred.into(claimed.deferred),
    );
    return yield* Deferred.await(claimed.deferred);
  });

/**
 * MAPS-007: names the principal (and, for a user, its session) on the current span and on
 * every log the handler writes — ids only (`auth.principal.ref`, `auth.session.id`), never
 * a name, email or credential — so a trace or a log line identifies who and which session
 * without a join.
 */
export const principalFields = (principal: Api.Principal) => ({
  [Observability.Field.principalType]: principal.ref.type,
  [Observability.Field.principalRef]: principal.ref.id,
  ...(principal._tag === "User" ? { [Observability.Field.sessionId]: principal.sessionId } : {}),
});

/** RES-03: the request's lazy user read for `session`, awaited by whoever needs it first, read once per (scope, user id). */
const factsFor = (
  users: Users.UsersShape,
  scope: Scope,
  session: Sessions.SessionView,
): PrincipalFacts => ({
  user: once(userMemo, scope.key, session.userId, () => readUser(users, session.userId)),
});

const annotatePrincipal = (principal: Api.Principal) =>
  Effect.annotateCurrentSpan({
    ...principalFields(principal),
    [Observability.Field.outcome]: "success",
  });

/** Built once per adapter layer (or per web call); `R` = `Sessions | PrincipalResolver`. */
export const make = Effect.gen(function* () {
  const sessions = yield* Sessions.Sessions;
  const resolver = yield* PrincipalResolver;

  /** Hands the session's rotation to the scope once per (scope, session id), on the carrier the session resolved through. */
  const settle = (
    scope: Scope,
    carrier: SessionCarrier,
    session: Sessions.SessionView,
    rotated: Option.Option<Redacted.Redacted<string>>,
  ): Effect.Effect<Option.Option<Rotation>> =>
    Option.match(rotated, {
      onNone: () => Effect.succeedNone,
      onSome: (token) =>
        Effect.gen(function* () {
          // JS is single-threaded: one synchronous get-or-add is atomic, like `once`.
          const first = yield* Effect.sync(() => {
            const seen = settledSessions.get(scope.key) ?? new Set<string>();
            settledSessions.set(scope.key, seen);
            const had = seen.has(session.id);
            seen.add(session.id);
            return !had;
          });
          if (!first) return Option.none<Rotation>();
          const rotation: Rotation = { carrier, session, token };
          yield* scope.deliver(rotation);
          return Option.some(rotation);
        }),
    });

  // BEH-EA-069/070: an empty credential and an invalid or expired session are both `Unauthenticated`. NHS-002/MA-004:
  // an outage is the typed `StoreUnavailable`; only `Sessions/NotFound`/`SessionExpired` mean "not a session".
  // PIL-005: verify only memoises (its `rotated` token rides on the memoised value); the rotation is delivered by
  // `settle` when the session resolves the request or its principal stage fails, so a refused session or a carrier
  // the request did not resolve through never gets the new secret, and a resolver outage still does.
  const verified = (carrier: SessionCarrier, credential: Redacted.Redacted<string>, scope: Scope) =>
    once(sessionMemo, scope.key, Redacted.value(credential), () =>
      sessions.verify(credential).pipe(
        // EOTS-003: a rejected credential is otherwise silent. One structured debug line
        // (fixed vocabulary, ticket 27 §3) and a span outcome — never the credential or
        // the session id: the id is the public half of the bearer credential, and a
        // *rejected* one is attacker-supplied input that must not reach the logs. The
        // failure counter lives in `Sessions.verify` itself
        // (`awthaq_session_verify_failed_total{reason}`).
        Effect.tapError((error) =>
          Effect.annotateCurrentSpan({
            [Observability.Field.outcome]: "failure",
            [Observability.Field.reason]: error._tag,
          }).pipe(
            Effect.andThen(
              Effect.logDebug("awthaq: session verification failed").pipe(
                Effect.annotateLogs({
                  [Observability.Field.event]: "session.verify.failed",
                  [Observability.Field.outcome]: "failure",
                  [Observability.Field.reason]: error._tag,
                  "auth.scheme": carrier,
                }),
              ),
            ),
          ),
        ),
        Effect.catchTags({
          "Sessions/NotFound": () => Effect.fail(new Api.Unauthenticated()),
          SessionExpired: () => Effect.fail(new Api.Unauthenticated()),
        }),
      ),
    );

  /**
   * RES-03: the principal. When the caller asked for the user, the resolver and the shared user read run concurrently
   * (RSC-007: a resolver may await `facts.user` or ignore it); otherwise no facts, and no read here.
   */
  const principalStage = (
    session: Sessions.SessionView,
    scope: Scope,
    users?: Users.UsersShape,
  ) => {
    if (users === undefined) return resolver.resolve(session);
    const facts = factsFor(users, scope, session);
    return Effect.all([resolver.resolve(session, facts), facts.user], {
      concurrency: "unbounded",
    }).pipe(Effect.map(([principal]) => principal));
  };

  const viaSession = (
    carrier: SessionCarrier,
    credential: Redacted.Redacted<string>,
    scope: Scope,
    users?: Users.UsersShape,
  ) =>
    verified(carrier, credential, scope).pipe(
      // APS-006: only a session carrying `actingAs` counts from the impersonation cookie — judged on the
      // session, before the resolver, for every entry point.
      Effect.filterOrFail(
        ({ session }) => carrier !== "impersonation" || Option.isSome(session.actingAs),
        () => new Api.Unauthenticated(),
      ),
      Effect.flatMap(({ session, rotated }) =>
        principalStage(session, scope, users).pipe(
          // The principal stage's only failure is `StoreUnavailable` (the resolver's or the user read's): deliver
          // before it surfaces.
          Effect.tapError(() => settle(scope, carrier, session, rotated)),
          Effect.map(
            (principal) => ({ _tag: "Session", carrier, principal, session, rotated }) as const,
          ),
        ),
      ),
    );

  const viaClaim = (
    carrier: ClaimCarrier,
    credential: Redacted.Redacted<string>,
    scope: Scope,
    users?: Users.UsersShape,
  ) =>
    Effect.gen(function* () {
      const claimed = yield* once(
        claimMemo,
        scope.key,
        `${carrier}:${Redacted.value(credential)}`,
        () => scope.claim(carrier, credential),
      );
      if (Option.isSome(claimed)) {
        return { _tag: "Claimed", carrier, principal: claimed.value } as const;
      }
      // MAPS-001: an unclaimed bearer is an opaque session token; an unclaimed api key is nothing.
      if (carrier !== "bearer") return yield* Effect.fail(new Api.Unauthenticated());
      return yield* viaSession("bearer", credential, scope, users);
    });

  const stepWith = <P extends Api.Principal>(
    carrier: Carrier,
    presentedCredentials: Presented,
    admission: Tier<P>,
    scope: Scope,
    users?: Users.UsersShape,
  ) =>
    Effect.gen(function* () {
      const outage = outages.get(scope.key);
      if (outage !== undefined) return yield* Effect.fail(outage);
      const credential = presentedCredentials[carrier];
      if (Option.isNone(credential)) return yield* Effect.fail(new Api.Unauthenticated());
      const resolved =
        carrier === "impersonation" || carrier === "cookie"
          ? yield* viaSession(carrier, credential.value, scope, users)
          : yield* viaClaim(carrier, credential.value, scope, users);
      const principal = resolved.principal;
      // OCM-002: admission applies to every principal, session-derived or claimed.
      if (!admission.admits(principal)) return yield* Effect.fail(new Api.Unauthenticated());
      yield* annotatePrincipal(principal);
      if (resolved._tag === "Session") {
        const rotation = yield* settle(scope, resolved.carrier, resolved.session, resolved.rotated);
        return {
          _tag: "Session",
          carrier: resolved.carrier,
          principal,
          session: resolved.session,
          rotation,
        } as const;
      }
      return { _tag: "Claimed", carrier: resolved.carrier, principal } as const;
    }).pipe(
      Effect.tapError((error) =>
        Predicate.isTagged(error, "StoreUnavailable")
          ? Effect.sync(() => outages.set(scope.key, error))
          : Effect.void,
      ),
      // MAPS-007: every authenticated request's trace has this span, one per carrier tried.
      Effect.withSpan(Observability.Span.principalResolve, {
        attributes: { "auth.scheme": carrier },
      }),
    );

  /** One carrier: what Path A's handler for that declared scheme runs (no user read). */
  const step = <P extends Api.Principal>(
    carrier: Carrier,
    presentedCredentials: Presented,
    admission: Tier<P>,
    scope: Scope,
  ) => stepWith(carrier, presentedCredentials, admission, scope);

  /**
   * The whole chain, for entry points with no security loop of their own (the optional tier, Path B, the web
   * adapter): the tier's carriers in declaration order, falling through on `Unauthenticated` exactly as
   * Effect's loop does. An outage stops it: `step` records it, so every later carrier fails with it.
   *
   * RES-03: `{ user: true }` also answers the session's user, read once and shared with the resolver; only that call
   * needs `Users`, and a result without the option has no `user` field to forget.
   */
  function resolve<P extends Api.Principal>(
    presentedCredentials: Presented,
    admission: Tier<P>,
    scope: Scope,
  ): Effect.Effect<Resolved<P>, Failure>;
  function resolve<P extends Api.Principal>(
    presentedCredentials: Presented,
    admission: Tier<P>,
    scope: Scope,
    options: { readonly user: true },
  ): Effect.Effect<ResolvedWithUser<P>, Failure, Users.Users>;
  function resolve<P extends Api.Principal>(
    presentedCredentials: Presented,
    admission: Tier<P>,
    scope: Scope,
    options?: { readonly user: true },
  ): Effect.Effect<Resolved<P> | ResolvedWithUser<P>, Failure, Users.Users> {
    const fold = (users?: Users.UsersShape) =>
      admission.carriers.reduce<Effect.Effect<Resolved<P>, Failure>>(
        (previous, carrier) =>
          previous.pipe(
            Effect.catchTag("Unauthenticated", () =>
              stepWith(carrier, presentedCredentials, admission, scope, users),
            ),
          ),
        Effect.fail(new Api.Unauthenticated()),
      );
    if (options?.user !== true) return fold();
    return Effect.gen(function* () {
      const users = yield* Users.Users;
      const resolved = yield* fold(users);
      if (resolved._tag === "Claimed") return resolved;
      // A memo hit: the principal stage already asked for this session's user.
      const user = yield* factsFor(users, scope, resolved.session).user;
      return { ...resolved, user };
    });
  }

  return { step, resolve };
});
