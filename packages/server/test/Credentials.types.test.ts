// RES-03: what the compiler must accept and refuse around `credentials.resolve(..., { user: true })`. Checked by
// `tsc -p tsconfig.test.json` (vitest does not typecheck): the `Expect` rows must hold and every `@ts-expect-error`
// must be used, so a widened option, a plain call that needs `Users` or a changed `step` arity breaks the build.
// One runtime case: an option that is not the literal `true` takes the plain path, with no `Users` in context.
import { Api } from "@awthaq/api";
import { Sessions, Users } from "@awthaq/core";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Credentials from "../src/Credentials.ts";
import { A, layerFor, requestWith } from "./support/CredentialTable.ts";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type Engine = Effect.Success<typeof Credentials.make>;

// The calls themselves, never run: their types are what the rows below state.
export const plain = (engine: Engine, presented: Credentials.Presented, scope: Credentials.Scope) =>
  engine.resolve(presented, Credentials.userTier, scope);
export const asked = (engine: Engine, presented: Credentials.Presented, scope: Credentials.Scope) =>
  engine.resolve(presented, Credentials.userTier, scope, { user: true });

export type PlainNeedsNothing = Expect<Equal<Effect.Services<ReturnType<typeof plain>>, never>>;
export type AskedNeedsUsers = Expect<Equal<Effect.Services<ReturnType<typeof asked>>, Users.Users>>;
export type PlainAnswers = Expect<
  Equal<Effect.Success<ReturnType<typeof plain>>, Credentials.Resolved<Api.UserPrincipal>>
>;
export type AskedAnswers = Expect<
  Equal<Effect.Success<ReturnType<typeof asked>>, Credentials.ResolvedWithUser<Api.UserPrincipal>>
>;

/** A resolver written before RES-03 (one argument) is still a `PrincipalResolverShape`. */
type OneArgument = (
  session: Sessions.SessionView,
) => Effect.Effect<Api.Principal, Api.StoreUnavailable>;
export type OneArgumentResolverFits = Expect<
  OneArgument extends Credentials.PrincipalResolverShape["resolve"] ? true : false
>;

/** Path A's `step` is untouched: four parameters, no options. */
export type StepKeepsFourParameters = Expect<Equal<Parameters<Engine["step"]>["length"], 4>>;

type Failure = Api.Unauthenticated | Api.StoreUnavailable;

/** Forms the compiler must refuse. Never called: they only have to type-check (or fail to, as marked). */
export const refused = (
  engine: Engine,
  presented: Credentials.Presented,
  scope: Credentials.Scope,
  plainResult: Credentials.Resolved<Api.UserPrincipal>,
  runtimeBoolean: boolean,
) => {
  const tier = Credentials.userTier;
  // @ts-expect-error a boolean known only at runtime must not decide whether `user` exists
  const fromBoolean = engine.resolve(presented, tier, scope, { user: runtimeBoolean });
  // @ts-expect-error `false` is not an option: leave it out
  const fromFalse = engine.resolve(presented, tier, scope, { user: false });
  if (plainResult._tag === "Session") {
    // @ts-expect-error a result of a plain call has no `user`
    return plainResult.user;
  }
  return [fromBoolean, fromFalse];
};

/** A call the compiler refuses, typed as the plain call it is at runtime (TypeScript recovers with the asked overload). */
const resolveLoose = (
  engine: Engine,
  presented: Credentials.Presented,
  scope: Credentials.Scope,
  loose: { readonly user: number },
): Effect.Effect<Credentials.Resolved<Api.UserPrincipal>, Failure> =>
  // @ts-expect-error `{ user: 1 }` is not the literal `true`; at runtime only `true` asks for the user
  // @effect-diagnostics-next-line missingEffectContext:off
  engine.resolve(presented, Credentials.userTier, scope, loose);

it.effect("a non-true option takes the plain path: no Users in context, no user key", () =>
  Effect.gen(function* () {
    const sessions = yield* Sessions.Sessions;
    const issued = yield* sessions.issue({ userId: Users.UserId(A) });
    const credentials = yield* Credentials.make;
    const request = requestWith({
      cookie: `${Api.SessionCookie.key}=${Redacted.value(issued.token)}`,
    });
    const presented = yield* Credentials.fromRequest(request);
    const scope = Credentials.httpScope(request, Api.AuthRequestContext.noRequest);
    const resolved = yield* resolveLoose(credentials, presented, scope, { user: 1 });
    assert.strictEqual(resolved._tag, "Session");
    assert.isFalse("user" in resolved);
  }).pipe(
    Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
    Effect.provide(layerFor()),
  ),
);
