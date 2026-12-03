// Hand-wired on purpose: the credential module is the unit under test; the fixtures here are its own (plan 08 exemption).
// spec/behaviors/09-authentication-middleware.md, BEH-EA-065 through BEH-EA-072; ADR-EA-042.
//
// The policy is tested once, at `Credentials`' interface, as a table: 23 request shapes (T1 to T23) run through the
// three tiers. Path A over `HttpApiTest` runs the same table in `Authentication.test.ts` (group A), and the
// qadi and web adapters keep only what they add.
import { AuditLog, AuthEvents, Errors, Hooks, Persistence, Sessions, Users } from "@awthaq/core";
import { Api } from "@awthaq/api";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, describe, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Credentials from "../src/Credentials.ts";
import {
  A,
  claimed,
  headersFor,
  isAny,
  layerFor,
  layerWithUsers,
  none,
  requestWith,
  rows,
  secureDomain,
  seed,
  show,
  tiers,
  variantOf,
} from "./support/CredentialTable.ts";
import type { Variant } from "./support/CredentialTable.ts";

describe("Credentials: the resolution table (T1 to T23 x user, machine, optional tier)", () => {
  for (const row of rows) {
    for (const [name, tier] of tiers) {
      const expected = row[name];
      it.effect(`${row.id} ${name}: ${expected}`, () =>
        Effect.gen(function* () {
          const tokens = yield* seed;
          const credentials = yield* Credentials.make;
          const request = requestWith(headersFor(row, tokens));
          const presented = yield* Credentials.fromRequest(request);
          const outcome = yield* credentials
            .resolve(
              presented,
              tier,
              Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
            )
            .pipe(
              Effect.map(show),
              Effect.catchTag("Unauthenticated", () => Effect.succeed(none)),
            );
          assert.strictEqual(outcome, expected);
        }).pipe(
          Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
          Effect.provide(layerFor(variantOf(row))),
        ),
      );
    }
  }

  it.effect("T17: a claimed bearer that fails never reaches Sessions.verify", () => {
    const verifies = { count: 0 };
    return Effect.gen(function* () {
      const credentials = yield* Credentials.make;
      const request = requestWith({ authorization: "Bearer jwtu.bad" });
      const presented = yield* Credentials.fromRequest(request);
      const failure = yield* credentials
        .resolve(
          presented,
          Credentials.userTier,
          Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
        )
        .pipe(Effect.flip);
      assert.strictEqual(failure._tag, "Unauthenticated");
      assert.strictEqual(verifies.count, 0);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(
        layerFor({
          decorate: (base) => ({
            ...base,
            verify: (token) =>
              Effect.sync(() => {
                verifies.count += 1;
              }).pipe(Effect.andThen(base.verify(token))),
          }),
        }),
      ),
    );
  });
});

// ---- group M: the per-scope memo ------------------------------------------------------------------------

describe("Credentials: the per-request memo (PCS-006, TS-003, NHS-006)", () => {
  const countingSessions = (verifies: { count: number }): Variant => ({
    decorate: (base) => ({
      ...base,
      verify: (token) => {
        return Effect.sync(() => {
          verifies.count += 1;
        }).pipe(
          Effect.andThen(Effect.sleep(Duration.millis(10))),
          Effect.andThen(base.verify(token)),
        );
      },
    }),
  });

  it.effect(
    "M1 PCS-006: two concurrent steps for one scope and credential call verify exactly once",
    () => {
      const verifies = { count: 0 };
      return Effect.gen(function* () {
        const tokens = yield* seed;
        const credentials = yield* Credentials.make;
        const request = requestWith({ cookie: `__Host-session=${tokens.own}` });
        const presented = yield* Credentials.fromRequest(request);
        const scope = Credentials.httpScope(request, Api.AuthRequestContext.noRequest);
        const call = credentials.step("cookie", presented, Credentials.userTier, scope);
        const fiber = yield* Effect.all([call, call, call], { concurrency: "unbounded" }).pipe(
          Effect.forkChild,
        );
        yield* TestClock.adjust(Duration.millis(20));
        const all = yield* Fiber.join(fiber);
        assert.deepStrictEqual(all.map(show), ["A@cookie", "A@cookie", "A@cookie"]);
        assert.strictEqual(verifies.count, 1);
      }).pipe(
        Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
        Effect.provide(layerFor(countingSessions(verifies))),
      );
    },
  );

  it.effect("M2 NHS-006: a re-wrapped request (request.modify) shares the original's scope", () => {
    const verifies = { count: 0 };
    return Effect.gen(function* () {
      const tokens = yield* seed;
      const credentials = yield* Credentials.make;
      const request = requestWith({ cookie: `__Host-session=${tokens.own}` });
      const prefixed = request.modify({ url: "/y" });
      const presented = yield* Credentials.fromRequest(request);
      const first = yield* credentials
        .step(
          "cookie",
          presented,
          Credentials.userTier,
          Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
        )
        .pipe(Effect.forkChild);
      yield* TestClock.adjust(Duration.millis(20));
      yield* Fiber.join(first);
      yield* credentials.step(
        "cookie",
        presented,
        Credentials.userTier,
        Credentials.httpScope(prefixed, Api.AuthRequestContext.noRequest),
      );
      assert.strictEqual(verifies.count, 1);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerFor(countingSessions(verifies))),
    );
  });

  it.effect("M3 TS-003: an interrupted first step does not wedge a second caller", () => {
    const verifies = { count: 0 };
    return Effect.gen(function* () {
      const credentials = yield* Credentials.make;
      const request = requestWith({ cookie: "__Host-session=some-id.some-secret" });
      const presented = yield* Credentials.fromRequest(request);
      const scope = Credentials.httpScope(request, Api.AuthRequestContext.noRequest);
      const step = credentials
        .step("cookie", presented, Credentials.userTier, scope)
        .pipe(Effect.flip);
      const first = yield* step.pipe(Effect.forkChild);
      yield* Effect.yieldNow;
      yield* Fiber.interrupt(first);
      const second = yield* step.pipe(Effect.forkChild);
      yield* TestClock.adjust(Duration.millis(20));
      const failure = yield* Fiber.join(second);
      assert.strictEqual(failure._tag, "Unauthenticated");
      assert.strictEqual(verifies.count, 2);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerFor(countingSessions(verifies))),
    );
  });

  it.effect("M4 PCS-006: a claimed credential resolves once per scope across two tiers", () =>
    Effect.gen(function* () {
      const credentials = yield* Credentials.make;
      const request = requestWith({ authorization: "Bearer jwtu.ok" });
      const presented = yield* Credentials.fromRequest(request);
      const scope = Credentials.httpScope(request, Api.AuthRequestContext.noRequest);
      const before = claimed.resolves;
      yield* credentials.resolve(presented, Credentials.userTier, scope);
      yield* credentials.resolve(presented, Credentials.machineTier, scope);
      assert.strictEqual(claimed.resolves - before, 1);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerFor()),
    ),
  );

  it.effect(
    "M5 PIL-005: a rotating verify hands exactly one Rotation to scope.deliver, carrying the carrier it came in on",
    () => {
      const rotations: Array<Credentials.Rotation> = [];
      return Effect.gen(function* () {
        const sessions = yield* Sessions.Sessions;
        const issued = yield* sessions.issue({ userId: Users.UserId(A) });
        yield* TestClock.adjust(Duration.millis(200));
        const credentials = yield* Credentials.make;
        const request = requestWith({ authorization: `Bearer ${Redacted.value(issued.token)}` });
        const presented = yield* Credentials.fromRequest(request);
        const scope = {
          ...Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
          deliver: (rotation: Credentials.Rotation) =>
            Effect.sync(() => {
              rotations.push(rotation);
            }),
        };
        yield* credentials.resolve(presented, Credentials.userTier, scope);
        yield* credentials.resolve(presented, Credentials.machineTier, scope);
        assert.strictEqual(rotations.length, 1);
        assert.strictEqual(rotations[0]?.carrier, "bearer");
        assert.strictEqual(rotations[0]?.session.id, issued.session.id);
        assert.notStrictEqual(
          Redacted.value(rotations[0]?.token ?? Redacted.make("")),
          Redacted.value(issued.token),
        );
      }).pipe(
        Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
        Effect.provide(
          layerFor({
            sessionConfig: Layer.succeed(Sessions.SessionConfig, {
              absolute: Duration.millis(1000),
              idle: Duration.millis(500),
              touchEvery: Duration.millis(100),
            }),
          }),
        ),
      );
    },
  );
});

// ---- group O: the outage short-circuit (MA-004) ---------------------------------------------------------

describe("Credentials: a store outage stops the chain (MA-004)", () => {
  const outage = new Api.StoreUnavailable({ operation: "Sessions.verify" });
  const down: Variant = { decorate: (base) => ({ ...base, verify: () => Effect.fail(outage) }) };

  it.effect(
    "O1: a cookie-carrier outage fails StoreUnavailable, and the bearer step on the same scope fails with it, not Unauthenticated",
    () =>
      Effect.gen(function* () {
        const credentials = yield* Credentials.make;
        const request = requestWith({
          cookie: "__Host-session=some-id.some-secret",
          authorization: "Bearer other-id.other-secret",
        });
        const presented = yield* Credentials.fromRequest(request);
        const scope = Credentials.httpScope(request, Api.AuthRequestContext.noRequest);
        const first = yield* credentials
          .step("cookie", presented, Credentials.userTier, scope)
          .pipe(Effect.flip);
        assert.strictEqual(first._tag, "StoreUnavailable");
        const second = yield* credentials
          .step("bearer", presented, Credentials.userTier, scope)
          .pipe(Effect.flip);
        assert.strictEqual(second._tag, "StoreUnavailable");
      }).pipe(
        Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
        Effect.provide(layerFor(down)),
      ),
  );

  it.effect("O2: a claimed-credential outage stops resolve; later carriers are not tried", () => {
    const verifies = { count: 0 };
    return Effect.gen(function* () {
      const credentials = yield* Credentials.make;
      const request = requestWith({
        authorization: "Bearer svc.outage",
        cookie: "__Host-session=some-id.some-secret",
      });
      const presented = yield* Credentials.fromRequest(request);
      const failure = yield* credentials
        .resolve(
          { ...presented, cookie: Option.none(), impersonation: Option.none() },
          Credentials.machineTier,
          Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
        )
        .pipe(Effect.flip);
      assert.strictEqual(failure._tag, "StoreUnavailable");
      assert.strictEqual(verifies.count, 0);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(
        layerFor({
          decorate: (base) => ({
            ...base,
            verify: (token) =>
              Effect.sync(() => {
                verifies.count += 1;
              }).pipe(Effect.andThen(base.verify(token))),
          }),
        }),
      ),
    );
  });

  it.effect(
    "O3: the optional tier surfaces an outage as StoreUnavailable, never as anonymous",
    () =>
      Effect.gen(function* () {
        const credentials = yield* Credentials.make;
        const request = requestWith({ cookie: "__Host-session=some-id.some-secret" });
        const presented = yield* Credentials.fromRequest(request);
        const failure = yield* credentials
          .resolve(
            presented,
            Credentials.optionalTier,
            Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
          )
          .pipe(Effect.flip);
        assert.strictEqual(failure._tag, "StoreUnavailable");
      }).pipe(
        Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
        Effect.provide(layerFor(down)),
      ),
  );
});

// ---- group D: tiers derive from the declarations (BEH-EA-072) --------------------------------------------

describe("Credentials: tiers are derived from the middleware declarations (BEH-EA-072)", () => {
  const declarations = [
    ["Authentication", Api.Authentication, Credentials.userTier],
    [
      "AdminAuthentication",
      Api.AdminAuthentication,
      Credentials.tier(Api.AdminAuthentication, isAny),
    ],
    ["OptionalAuthentication", Api.OptionalAuthentication, Credentials.optionalTier],
    ["MachineAuthentication", Api.MachineAuthentication, Credentials.machineTier],
  ] as const;

  it("D1: every declared key of every authentication middleware is a carrier, so the tier lists every scheme", () => {
    for (const [name, declaration, tier] of declarations) {
      assert.strictEqual(
        tier.carriers.length,
        Object.keys(declaration.security).length,
        `${name} declares a key that is not a known carrier`,
      );
    }
  });

  it("D2: the tiers' carriers equal the declarations' key order", () => {
    for (const [, declaration, tier] of declarations) {
      assert.deepStrictEqual(tier.carriers, Object.keys(declaration.security));
    }
    assert.deepStrictEqual(Credentials.machineTier.carriers, [
      "impersonation",
      "cookie",
      "apiKey",
      "bearer",
    ]);
  });

  it("D3: a redeclared record ({ bearer, cookie }) yields a tier in that order", () => {
    const reordered = Credentials.tier(
      { security: { bearer: Api.BearerToken, cookie: Api.SessionCookie } },
      (_principal): _principal is Api.Principal => true,
    );
    assert.deepStrictEqual(reordered.carriers, ["bearer", "cookie"]);
  });

  it("D4: a key that is not a carrier is dropped, so a typo cannot silently reorder the chain", () => {
    const odd = Credentials.tier(
      { security: { session: Api.SessionCookie, bearer: Api.BearerToken } },
      (_principal): _principal is Api.Principal => true,
    );
    assert.deepStrictEqual(odd.carriers, ["bearer"]);
  });
});

// ---- group P: parsing parity with Effect's own security decode ---------------------------------------------

describe("Credentials: the reader equals Effect's security decode (parity)", () => {
  const decoded = <S extends Parameters<typeof HttpApiBuilder.securityDecode>[0]>(
    security: S,
    request: HttpServerRequest.HttpServerRequest,
  ) =>
    HttpApiBuilder.securityDecode(security).pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, request),
      Effect.provideService(HttpServerRequest.ParsedSearchParams, {}),
      Effect.map((value) => (Redacted.isRedacted(value) ? Redacted.value(value) : "")),
    );

  const valueOf = (option: Option.Option<Redacted.Redacted<string>>) =>
    Option.match(option, { onNone: () => "", onSome: Redacted.value });

  it.effect("P1: the bearer reader equals securityDecode(Api.BearerToken)", () =>
    Effect.gen(function* () {
      for (const header of [
        "Bearer t",
        "bearer t",
        "BEARER  t",
        "Bearer",
        "Bearer ",
        "Basic t",
        "Bearert",
        "Bearer t ",
        "Bearer a b",
        "",
      ]) {
        const request = requestWith(header === "" ? {} : { authorization: header });
        const presented = yield* Credentials.fromRequest(request);
        assert.strictEqual(
          valueOf(presented.bearer),
          yield* decoded(Api.BearerToken, request),
          `authorization: ${JSON.stringify(header)}`,
        );
      }
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerFor()),
    ),
  );

  it.effect(
    "P2: the cookie reader equals securityDecode(Api.SessionCookie) under the default config",
    () =>
      Effect.gen(function* () {
        for (const cookie of [
          "",
          "__Host-session=abc",
          "__Host-session=",
          "other=1; __Host-session=x.y",
        ]) {
          const request = requestWith(cookie === "" ? {} : { cookie });
          const presented = yield* Credentials.fromRequest(request);
          assert.strictEqual(valueOf(presented.cookie), yield* decoded(Api.SessionCookie, request));
          assert.strictEqual(
            valueOf(presented.impersonation),
            yield* decoded(Api.ImpersonationCookie, request),
          );
        }
      }).pipe(
        Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
        Effect.provide(layerFor()),
      ),
  );

  it.effect("P2: the cookie reader reads the configured name under SecureDomain", () =>
    Effect.gen(function* () {
      const request = requestWith({
        cookie: "__Host-session=host; __Secure-session=secure; __Secure-impersonation=imp",
      });
      const presented = yield* Credentials.fromRequest(request);
      assert.strictEqual(valueOf(presented.cookie), "secure");
      assert.strictEqual(valueOf(presented.impersonation), "imp");
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerFor({ cookie: secureDomain })),
    ),
  );

  it.effect("P3: x-api-key is read as sent, and an empty value is absent", () =>
    Effect.gen(function* () {
      const request = requestWith({ "x-api-key": "ak_1" });
      const presented = yield* Credentials.fromRequest(request);
      assert.strictEqual(valueOf(presented.apiKey), yield* decoded(Api.ApiKeyHeader, request));
      const empty = yield* Credentials.fromRequest(requestWith({ "x-api-key": "" }));
      assert.isTrue(Option.isNone(empty.apiKey));
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerFor()),
    ),
  );
});

// ---- the collecting scope (a framework call) -------------------------------------------------------------

describe("Credentials: the collecting scope", () => {
  it.effect(
    "C1: rotations are collected with their carrier and never delivered to a response",
    () =>
      Effect.gen(function* () {
        const sessions = yield* Sessions.Sessions;
        const issued = yield* sessions.issue({ userId: Users.UserId(A) });
        yield* TestClock.adjust(Duration.millis(200));
        const credentials = yield* Credentials.make;
        const { scope, rotations } = yield* Credentials.collecting;
        const presented = yield* Credentials.presented({
          cookie: (name) => (name === "__Host-session" ? Redacted.value(issued.token) : undefined),
          header: () => undefined,
        });
        const resolved = yield* credentials.resolve(presented, Credentials.userTier, scope);
        assert.strictEqual(resolved._tag, "Session");
        const collected = yield* rotations;
        assert.strictEqual(collected.length, 1);
        assert.strictEqual(collected[0]?.carrier, "cookie");
      }).pipe(
        Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
        Effect.provide(
          layerFor({
            sessionConfig: Layer.succeed(Sessions.SessionConfig, {
              absolute: Duration.millis(1000),
              idle: Duration.millis(500),
              touchEvery: Duration.millis(100),
            }),
          }),
        ),
      ),
  );

  it.effect("C2: claim is never consulted for a cookie-only call", () => {
    const before = claimed.resolves;
    return Effect.gen(function* () {
      const credentials = yield* Credentials.make;
      const { scope } = yield* Credentials.collecting;
      const presented = yield* Credentials.presented({
        cookie: () => undefined,
        header: (name) => (name === "authorization" ? "Bearer jwtu.ok" : undefined),
      });
      const failure = yield* credentials
        .resolve(presented, Credentials.userTier, scope)
        .pipe(Effect.flip);
      assert.strictEqual(failure._tag, "Unauthenticated");
      assert.strictEqual(claimed.resolves, before);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerFor()),
    );
  });
});

// ---- group E: settle, then deliver (RES-02) -------------------------------------------------------------

describe("Credentials: settle, then deliver (RES-02)", () => {
  const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const layerWithConfig = (resolver?: Layer.Layer<Credentials.PrincipalResolver>) =>
    layerFor({
      ...(resolver === undefined ? {} : { resolver }),
      sessionConfig: Layer.succeed(Sessions.SessionConfig, {
        absolute: Duration.millis(1000),
        idle: Duration.millis(500),
        touchEvery: Duration.millis(100),
      }),
    });
  const rotating = layerWithConfig();

  /** `A` resolves to a service principal (the user tier refuses it); every other session resolves as live. */
  const serviceForA = Layer.effect(
    Credentials.PrincipalResolver,
    Effect.gen(function* () {
      const live = yield* Credentials.PrincipalResolver;
      return {
        resolve: (session: Sessions.SessionView) =>
          session.userId === Users.UserId(A)
            ? Effect.succeed(
                new Api.ServicePrincipal({
                  ref: new Api.PrincipalRef({ type: "service", id: "svc" }),
                  scopes: [],
                }),
              )
            : live.resolve(session),
      };
    }).pipe(Effect.provide(Credentials.PrincipalResolverLive)),
  );

  const resolverDown = Layer.succeed(Credentials.PrincipalResolver, {
    resolve: () =>
      Effect.fail(new Api.StoreUnavailable({ operation: "PrincipalResolver.resolve" })),
  });

  /** A scope over the request's own key whose deliveries are recorded instead of rendered. */
  const recording = (request: HttpServerRequest.HttpServerRequest) => {
    const delivered: Array<Credentials.Rotation> = [];
    const scope = {
      ...Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
      deliver: (rotation: Credentials.Rotation) =>
        Effect.sync(() => {
          delivered.push(rotation);
        }),
    };
    return { delivered, scope };
  };

  const issue = (userId: string) =>
    Sessions.Sessions.pipe(
      Effect.flatMap((sessions) => sessions.issue({ userId: Users.UserId(userId) })),
    );

  it.effect("E1 a planted session in the impersonation cookie is not delivered", () =>
    Effect.gen(function* () {
      const own = yield* issue(A);
      const planted = yield* issue(B);
      yield* TestClock.adjust(Duration.millis(200));
      const credentials = yield* Credentials.make;
      const request = requestWith({
        cookie: `${Api.ImpersonationCookie.key}=${Redacted.value(planted.token)}; ${Api.SessionCookie.key}=${Redacted.value(own.token)}`,
      });
      const presented = yield* Credentials.fromRequest(request);
      const { delivered, scope } = recording(request);
      yield* credentials.resolve(presented, Credentials.userTier, scope);
      assert.strictEqual(delivered.length, 1);
      assert.strictEqual(delivered[0]?.carrier, "cookie");
      assert.strictEqual(delivered[0]?.session.userId, Users.UserId(A));
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(rotating),
    ),
  );

  it.effect("E2 one rotating token in both cookies is delivered on the session cookie", () =>
    Effect.gen(function* () {
      const own = yield* issue(A);
      yield* TestClock.adjust(Duration.millis(200));
      const credentials = yield* Credentials.make;
      const token = Redacted.value(own.token);
      const request = requestWith({
        cookie: `${Api.ImpersonationCookie.key}=${token}; ${Api.SessionCookie.key}=${token}`,
      });
      const presented = yield* Credentials.fromRequest(request);
      const { delivered, scope } = recording(request);
      yield* credentials.resolve(presented, Credentials.userTier, scope);
      assert.strictEqual(delivered.length, 1);
      assert.strictEqual(delivered[0]?.carrier, "cookie");
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(rotating),
    ),
  );

  it.effect("E3 a tier-refused session is not delivered; the bearer's is", () =>
    Effect.gen(function* () {
      const refused = yield* issue(A);
      const bearer = yield* issue(B);
      yield* TestClock.adjust(Duration.millis(200));
      const credentials = yield* Credentials.make;
      const request = requestWith({
        cookie: `${Api.SessionCookie.key}=${Redacted.value(refused.token)}`,
        authorization: `Bearer ${Redacted.value(bearer.token)}`,
      });
      const presented = yield* Credentials.fromRequest(request);
      const { delivered, scope } = recording(request);
      yield* credentials.resolve(presented, Credentials.userTier, scope);
      assert.strictEqual(delivered.length, 1);
      assert.strictEqual(delivered[0]?.carrier, "bearer");
      assert.strictEqual(delivered[0]?.session.userId, Users.UserId(B));
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithConfig(serviceForA)),
    ),
  );

  it.effect("E4 a resolver outage still delivers the rotation, then fails", () =>
    Effect.gen(function* () {
      const own = yield* issue(A);
      yield* TestClock.adjust(Duration.millis(200));
      const credentials = yield* Credentials.make;
      const request = requestWith({
        cookie: `${Api.SessionCookie.key}=${Redacted.value(own.token)}`,
      });
      const presented = yield* Credentials.fromRequest(request);
      const { delivered, scope } = recording(request);
      const failure = yield* credentials
        .resolve(presented, Credentials.userTier, scope)
        .pipe(Effect.flip);
      assert.strictEqual(failure._tag, "StoreUnavailable");
      assert.strictEqual(delivered.length, 1);
      assert.strictEqual(delivered[0]?.carrier, "cookie");
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithConfig(resolverDown)),
    ),
  );

  it.effect("E5 Path A steps on one scope deliver once, on the resolving carrier", () =>
    Effect.gen(function* () {
      const own = yield* issue(A);
      yield* TestClock.adjust(Duration.millis(200));
      const credentials = yield* Credentials.make;
      const token = Redacted.value(own.token);
      const request = requestWith({
        cookie: `${Api.ImpersonationCookie.key}=${token}; ${Api.SessionCookie.key}=${token}`,
      });
      const presented = yield* Credentials.fromRequest(request);
      const { delivered, scope } = recording(request);
      const refused = yield* credentials
        .step("impersonation", presented, Credentials.userTier, scope)
        .pipe(Effect.flip);
      assert.strictEqual(refused._tag, "Unauthenticated");
      const resolved = yield* credentials.step("cookie", presented, Credentials.userTier, scope);
      assert.strictEqual(resolved.carrier, "cookie");
      assert.strictEqual(delivered.length, 1);
      assert.strictEqual(delivered[0]?.carrier, "cookie");
      yield* credentials.step("cookie", presented, Credentials.userTier, scope);
      assert.strictEqual(delivered.length, 1);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(rotating),
    ),
  );
});

// ---- group U: the one user read (RES-03) ----------------------------------------------------------------

/** What `Users.layer` needs besides persistence, so a test layer of `Users` is closed (`Layer<Users.Users>`). */
const usersDeps = Layer.mergeAll(
  NodeCrypto.layer,
  AuthEvents.layer.pipe(Layer.provideMerge(AuditLog.layer.pipe(Layer.provide(Persistence.memory)))),
  Hooks.HooksLive,
);

/** The memory `Users` decorated to count every `findById` on `counter`; every other member passes through. */
const countingUsers = (counter: { reads: number }): Layer.Layer<Users.Users> =>
  Layer.effect(
    Users.Users,
    Effect.gen(function* () {
      const real = yield* Users.Users;
      return Users.Users.of({
        ...real,
        findById: (id) =>
          Effect.suspend(() => {
            counter.reads += 1;
            return real.findById(id);
          }),
      });
    }),
  ).pipe(
    Layer.provide(Users.layer.pipe(Layer.provide(Persistence.memory))),
    Layer.provide(usersDeps),
  );

/** `Users` whose every `findById` counts and fails with `StoreUnavailable`: the whole-store outage. */
const usersDown = (counter: { reads: number }): Layer.Layer<Users.Users> =>
  Layer.mock(Users.Users)({
    findById: () =>
      Effect.suspend(() => {
        counter.reads += 1;
        return Effect.fail(new Errors.StoreUnavailable({ operation: "Users.findById" }));
      }),
  });

describe("Credentials: the one user read (RES-03)", () => {
  const cookieOf = (token: string) => ({ cookie: `${Api.SessionCookie.key}=${token}` });

  /** A user, a session for it, and the cookie header that presents it. */
  const seedUser = (email: string) =>
    Effect.gen(function* () {
      const users = yield* Users.Users;
      const sessions = yield* Sessions.Sessions;
      const user = yield* users.create({ identity: { _tag: "Email", email }, name: "One read" });
      const issued = yield* sessions.issue({ userId: user.id });
      return { user, headers: cookieOf(Redacted.value(issued.token)) };
    });

  /** A session for a user id with no row (nothing in `Users` to read). */
  const seedOrphan = Effect.gen(function* () {
    const sessions = yield* Sessions.Sessions;
    const issued = yield* sessions.issue({ userId: Users.UserId(A) });
    return cookieOf(Redacted.value(issued.token));
  });

  const present = (headers: Record<string, string>) =>
    Effect.gen(function* () {
      const request = requestWith(headers);
      return {
        request,
        presented: yield* Credentials.fromRequest(request),
        scope: Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
      };
    });

  const userIdOf = (resolved: Credentials.ResolvedWithUser<Api.Principal>) =>
    resolved._tag === "Session" ? Option.map(resolved.user, (user) => user.id) : Option.none();

  const rotatingConfig = Layer.succeed(Sessions.SessionConfig, {
    absolute: Duration.millis(1000),
    idle: Duration.millis(500),
    touchEvery: Duration.millis(100),
  });

  it.effect("U1 the default resolver, asked: one read, and the session's user comes back", () => {
    const counter = { reads: 0 };
    return Effect.gen(function* () {
      const { user, headers } = yield* seedUser("u1@example.com");
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present(headers);
      counter.reads = 0;
      const resolved = yield* credentials.resolve(presented, Credentials.userTier, scope, {
        user: true,
      });
      assert.strictEqual(counter.reads, 1);
      assert.strictEqual(resolved._tag, "Session");
      assert.deepStrictEqual(userIdOf(resolved), Option.some(user.id));
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithUsers(countingUsers(counter))),
    );
  });

  it.effect("U2 the default resolver, not asked: no read, and the result has no user", () => {
    const counter = { reads: 0 };
    return Effect.gen(function* () {
      const { headers } = yield* seedUser("u2@example.com");
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present(headers);
      counter.reads = 0;
      const resolved = yield* credentials.resolve(presented, Credentials.userTier, scope);
      assert.strictEqual(counter.reads, 0);
      assert.strictEqual(resolved._tag, "Session");
      assert.isFalse("user" in resolved);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithUsers(countingUsers(counter))),
    );
  });

  it.effect("U3 WithUserFacts, asked: one read, emailVerified from the record", () => {
    const counter = { reads: 0 };
    const shared = countingUsers(counter);
    return Effect.gen(function* () {
      const users = yield* Users.Users;
      const { user, headers } = yield* seedUser("u3@example.com");
      const verified = yield* users.verifyEmail(user.id);
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present(headers);
      counter.reads = 0;
      const resolved = yield* credentials.resolve(presented, Credentials.userTier, scope, {
        user: true,
      });
      assert.strictEqual(counter.reads, 1);
      assert.isTrue(Users.isEmailVerified(verified));
      assert.strictEqual(resolved.principal.emailVerified, Users.isEmailVerified(verified));
      assert.deepStrictEqual(userIdOf(resolved), Option.some(user.id));
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(
        layerWithUsers(shared, {
          resolver: Credentials.PrincipalResolverWithUserFactsLive.pipe(Layer.provide(shared)),
        }),
      ),
    );
  });

  it.effect("U4 WithUserFacts, not asked: its own single read, nobody else's", () => {
    const counter = { reads: 0 };
    const shared = countingUsers(counter);
    return Effect.gen(function* () {
      const { headers } = yield* seedUser("u4@example.com");
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present(headers);
      counter.reads = 0;
      const resolved = yield* credentials.resolve(presented, Credentials.userTier, scope);
      assert.strictEqual(counter.reads, 1);
      assert.isFalse("user" in resolved);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(
        layerWithUsers(shared, {
          resolver: Credentials.PrincipalResolverWithUserFactsLive.pipe(Layer.provide(shared)),
        }),
      ),
    );
  });

  it.effect("U5 the default resolver, asked, Users down: StoreUnavailable after one read", () => {
    const counter = { reads: 0 };
    return Effect.gen(function* () {
      const headers = yield* seedOrphan;
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present(headers);
      counter.reads = 0;
      const failure = yield* credentials
        .resolve(presented, Credentials.userTier, scope, { user: true })
        .pipe(Effect.flip);
      assert.strictEqual(failure._tag, "StoreUnavailable");
      assert.strictEqual(counter.reads, 1);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithUsers(usersDown(counter))),
    );
  });

  it.effect("U6 WithUserFacts, asked, Users down: StoreUnavailable, one read", () => {
    const counter = { reads: 0 };
    const shared = usersDown(counter);
    return Effect.gen(function* () {
      const headers = yield* seedOrphan;
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present(headers);
      counter.reads = 0;
      const failure = yield* credentials
        .resolve(presented, Credentials.userTier, scope, { user: true })
        .pipe(Effect.flip);
      assert.strictEqual(failure._tag, "StoreUnavailable");
      assert.strictEqual(counter.reads, 1);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(
        layerWithUsers(shared, {
          resolver: Credentials.PrincipalResolverWithUserFactsLive.pipe(Layer.provide(shared)),
        }),
      ),
    );
  });

  it.effect("U7 asked: the user read and the resolver run concurrently", () => {
    const resolverStarted = Deferred.makeUnsafe<void>();
    const readStarted = Deferred.makeUnsafe<void>();
    const gatedResolver = Layer.succeed(Credentials.PrincipalResolver, {
      resolve: (session) =>
        Deferred.succeed(resolverStarted, undefined).pipe(
          Effect.andThen(Deferred.await(readStarted)),
          Effect.as(
            new Api.UserPrincipal({
              ref: new Api.PrincipalRef({ type: "user", id: session.userId }),
              sessionId: session.id,
            }),
          ),
        ),
    });
    const gatedUsers = Layer.effect(
      Users.Users,
      Effect.gen(function* () {
        const real = yield* Users.Users;
        return Users.Users.of({
          ...real,
          findById: (id) =>
            Deferred.succeed(readStarted, undefined).pipe(
              Effect.andThen(Deferred.await(resolverStarted)),
              Effect.andThen(real.findById(id)),
            ),
        });
      }),
    ).pipe(
      Layer.provide(Users.layer.pipe(Layer.provide(Persistence.memory))),
      Layer.provide(usersDeps),
    );
    return Effect.gen(function* () {
      const { user, headers } = yield* seedUser("u7@example.com");
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present(headers);
      // A real timer, not `Effect.timeout`: the TestClock never advances here, and the session must verify on it.
      const deadlock = Effect.callback<"deadlock">((resume) => {
        const timer = setTimeout(() => resume(Effect.succeed("deadlock")), 500);
        return Effect.sync(() => clearTimeout(timer));
      });
      const outcome = yield* Effect.raceFirst(
        credentials
          .resolve(presented, Credentials.userTier, scope, { user: true })
          .pipe(Effect.map(userIdOf)),
        deadlock,
      );
      assert.deepStrictEqual(outcome, Option.some(user.id));
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithUsers(gatedUsers, { resolver: gatedResolver })),
    );
  });

  it.effect("U8 asked, user row gone: user None, no failure, one read", () => {
    const counter = { reads: 0 };
    return Effect.gen(function* () {
      const headers = yield* seedOrphan;
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present(headers);
      counter.reads = 0;
      const resolved = yield* credentials.resolve(presented, Credentials.userTier, scope, {
        user: true,
      });
      assert.strictEqual(resolved._tag, "Session");
      assert.deepStrictEqual(userIdOf(resolved), Option.none());
      assert.strictEqual(counter.reads, 1);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithUsers(countingUsers(counter))),
    );
  });

  it.effect("U9 asked, rotating session, Users down: delivered once, then fails", () => {
    const counter = { reads: 0 };
    const delivered: Array<Credentials.Rotation> = [];
    return Effect.gen(function* () {
      const headers = yield* seedOrphan;
      yield* TestClock.adjust(Duration.millis(200));
      const credentials = yield* Credentials.make;
      const { request, presented } = yield* present(headers);
      const scope = {
        ...Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
        deliver: (rotation: Credentials.Rotation) =>
          Effect.sync(() => {
            delivered.push(rotation);
          }),
      };
      counter.reads = 0;
      const failure = yield* credentials
        .resolve(presented, Credentials.userTier, scope, { user: true })
        .pipe(Effect.flip);
      assert.strictEqual(failure._tag, "StoreUnavailable");
      assert.strictEqual(counter.reads, 1);
      assert.strictEqual(delivered.length, 1);
      assert.strictEqual(delivered[0]?.carrier, "cookie");
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithUsers(usersDown(counter), { sessionConfig: rotatingConfig })),
    );
  });

  it.effect("U10 asked twice on one scope: still one read", () => {
    const counter = { reads: 0 };
    return Effect.gen(function* () {
      const { user, headers } = yield* seedUser("u10@example.com");
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present(headers);
      counter.reads = 0;
      const first = yield* credentials.resolve(presented, Credentials.userTier, scope, {
        user: true,
      });
      const second = yield* credentials.resolve(presented, Credentials.userTier, scope, {
        user: true,
      });
      assert.strictEqual(counter.reads, 1);
      assert.deepStrictEqual(userIdOf(first), Option.some(user.id));
      assert.deepStrictEqual(userIdOf(second), Option.some(user.id));
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithUsers(countingUsers(counter))),
    );
  });

  it.effect("U11 asked, a claimed bearer: Claimed, no user, no read", () => {
    const counter = { reads: 0 };
    return Effect.gen(function* () {
      const credentials = yield* Credentials.make;
      const { presented, scope } = yield* present({ authorization: "Bearer jwtu.ok" });
      counter.reads = 0;
      const resolved = yield* credentials.resolve(presented, Credentials.userTier, scope, {
        user: true,
      });
      assert.strictEqual(resolved._tag, "Claimed");
      assert.isFalse("user" in resolved);
      assert.strictEqual(counter.reads, 0);
    }).pipe(
      Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
      Effect.provide(layerWithUsers(countingUsers(counter))),
    );
  });
});

describe("Credentials: a resolver outage while the shared user read is in flight (RES-03, RES-02)", () => {
  const rotatingConfig = Layer.succeed(Sessions.SessionConfig, {
    absolute: Duration.millis(1000),
    idle: Duration.millis(500),
    touchEvery: Duration.millis(100),
  });

  it.effect(
    "W1 asked, resolver down mid-read: StoreUnavailable, delivered once, the next resolve fails from the record",
    () => {
      const counter = { reads: 0, resolves: 0 };
      const readStarted = Deferred.makeUnsafe<void>();
      const delivered: Array<Credentials.Rotation> = [];
      // The resolver fails as soon as the shared read has started, so the read's owner fiber is interrupted by it.
      const resolverDown = Layer.succeed(Credentials.PrincipalResolver, {
        resolve: () =>
          Effect.suspend(() => {
            counter.resolves += 1;
            return Deferred.await(readStarted).pipe(
              Effect.andThen(
                Effect.fail(new Api.StoreUnavailable({ operation: "PrincipalResolver.resolve" })),
              ),
            );
          }),
      });
      const hungUsers = Layer.mock(Users.Users)({
        findById: () =>
          Effect.suspend(() => {
            counter.reads += 1;
            return Deferred.succeed(readStarted, undefined).pipe(Effect.andThen(Effect.never));
          }),
      });
      return Effect.gen(function* () {
        const sessions = yield* Sessions.Sessions;
        const issued = yield* sessions.issue({ userId: Users.UserId(A) });
        yield* TestClock.adjust(Duration.millis(200));
        const credentials = yield* Credentials.make;
        const request = requestWith({
          cookie: `${Api.SessionCookie.key}=${Redacted.value(issued.token)}`,
        });
        const presented = yield* Credentials.fromRequest(request);
        const scope = {
          ...Credentials.httpScope(request, Api.AuthRequestContext.noRequest),
          deliver: (rotation: Credentials.Rotation) =>
            Effect.sync(() => {
              delivered.push(rotation);
            }),
        };
        // A real timer, not `Effect.timeout`: the TestClock never advances here. A hang is the failure this guards.
        const deadlock = Effect.callback<"deadlock">((resume) => {
          const timer = setTimeout(() => resume(Effect.succeed("deadlock")), 500);
          return Effect.sync(() => clearTimeout(timer));
        });
        const resolveAsked = credentials
          .resolve(presented, Credentials.userTier, scope, { user: true })
          .pipe(
            Effect.flip,
            Effect.map((failure) => failure._tag),
          );
        const first = yield* Effect.raceFirst(resolveAsked, deadlock);
        assert.strictEqual(first, "StoreUnavailable");
        assert.strictEqual(counter.reads, 1);
        assert.strictEqual(delivered.length, 1);
        assert.strictEqual(delivered[0]?.carrier, "cookie");
        const second = yield* Effect.raceFirst(resolveAsked, deadlock);
        assert.strictEqual(second, "StoreUnavailable");
        // From the recorded outage: neither the resolver nor the user read ran again.
        assert.strictEqual(counter.resolves, 1);
        assert.strictEqual(counter.reads, 1);
        assert.strictEqual(delivered.length, 1);
      }).pipe(
        Effect.provideService(Api.AuthRequestContext, Api.AuthRequestContext.noRequest),
        Effect.provide(
          layerWithUsers(hungUsers, { resolver: resolverDown, sessionConfig: rotatingConfig }),
        ),
      );
    },
  );
});
