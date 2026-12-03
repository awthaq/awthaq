// Hand-wired on purpose: `getSession` over exactly the services it needs, without a router (plan 08 exemption).
// spec/behaviors/24-nextjs-ssr.md, BEH-EA-185.
//
// `getSession` is a plain `Promise`-returning function, the shape a Next.js
// Server Component/server action actually calls — so these tests build a
// real `ManagedRuntime` (over memory `Sessions`/`Users` and the real
// `PrincipalResolverLive`, the same services `getSession` itself needs) and
// call it directly, rather than wrapping it in `@effect/vitest`'s
// `it.effect`. `TestClock.layer` is included explicitly in that runtime's
// own composed `Layer` (unlike `it.effect`'s ambient auto-provided
// `TestClock`, which only applies inside that Effect's own execution, not a
// separately-constructed `ManagedRuntime`) so the expiry test can advance
// simulated time and have `Sessions.layerMemory`'s own `DateTime.now` reads
// see it.
import { TestAuth } from "@awthaq/test";
import { Api } from "@awthaq/api";
import {
  AuditLog,
  AuthEvents,
  Errors,
  Hooks,
  Persistence,
  SessionCookie,
  Sessions,
  Users,
} from "@awthaq/core";
import { Credentials } from "@awthaq/server";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, describe, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import {
  applyRotatedSession,
  getSession,
  makeGetSession,
  resolveSessionCookies,
} from "../src/Session.ts";
import type { HeadersLike } from "../src/CookieHeader.ts";

const TestLayer = Layer.mergeAll(
  Users.layer.pipe(Layer.provide(Persistence.memory)),
  Sessions.layer.pipe(Layer.provide(Persistence.memory)),
  Credentials.PrincipalResolverLive,
  TestClock.layer(),
).pipe(
  Layer.provideMerge(NodeCrypto.layer),
  Layer.provideMerge(AuthEvents.layer),
  Layer.provideMerge(AuditLog.layer.pipe(Layer.provide(Persistence.memory))),
  Layer.provideMerge(Hooks.HooksLive),
);

/**
 * ETVS-006: a fresh runtime per case, disposed in `finally` — the clock-
 * mutating cases (`TestClock.adjust`) must not leak simulated time into
 * their neighbours, so the suite passes under `--sequence.shuffle`.
 */
const withRuntime = async <R, A>(
  layer: Layer.Layer<R>,
  body: (runtime: ManagedRuntime.ManagedRuntime<R, never>) => Promise<A>,
): Promise<A> => {
  const runtime = ManagedRuntime.make(layer);
  try {
    return await body(runtime);
  } finally {
    await runtime.dispose();
  }
};

/** BO-001/IC-001: a short `touchEvery` so a rotation is reachable without an implausibly long `TestClock.adjust`. */
const ShortTouchLayer = Layer.mergeAll(
  Users.layer.pipe(Layer.provide(Persistence.memory)),
  Sessions.layer.pipe(Layer.provide(Persistence.memory)),
  Credentials.PrincipalResolverLive,
  TestClock.layer(),
).pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      NodeCrypto.layer,
      AuthEvents.layer.pipe(
        Layer.provideMerge(AuditLog.layer.pipe(Layer.provide(Persistence.memory))),
      ),
      Hooks.HooksLive,
      Layer.succeed(Sessions.SessionConfig, {
        absolute: Duration.days(30),
        idle: Duration.days(7),
        touchEvery: Duration.minutes(1),
      }),
    ),
  ),
);

/** IC-007: the `ShortTouchLayer` composition under a domain-scoped session cookie (`__Secure-session`). */
const SecureDomainLayer = Layer.mergeAll(
  ShortTouchLayer,
  SessionCookie.config({
    mode: SessionCookie.SecureDomain({ domain: "example.com", sameSite: "lax" }),
  }),
);

const headersWithCookie = (cookieHeader: string | null): HeadersLike => ({
  get: (name) => (name.toLowerCase() === "cookie" ? cookieHeader : null),
});

const cookieHeaderFor = (token: Redacted.Redacted<string>): string =>
  `${Api.SessionCookie.key}=${Redacted.value(token)}`;

/** BASE-03: every `Users` read fails with `StoreUnavailable`, the whole-store outage (Sessions still resolve). */
const UsersDown = Layer.mock(Users.Users)({
  findById: () => Effect.fail(new Errors.StoreUnavailable({ operation: "Users.findById" })),
});

/** `TestLayer`'s composition with the given `Users` and resolver layers substituted. */
const outageLayer = <RU>(
  users: Layer.Layer<Users.Users, never, RU>,
  resolver: Layer.Layer<Credentials.PrincipalResolver>,
) =>
  Layer.mergeAll(
    users,
    Sessions.layer.pipe(Layer.provide(Persistence.memory)),
    resolver,
    TestClock.layer(),
  ).pipe(
    Layer.provideMerge(NodeCrypto.layer),
    Layer.provideMerge(AuthEvents.layer),
    Layer.provideMerge(AuditLog.layer.pipe(Layer.provide(Persistence.memory))),
    Layer.provideMerge(Hooks.HooksLive),
  );

/** One composite answer, so a wrong-reason failure shows a different diff than the measured one. */
const answerOf = (promise: Promise<unknown>) =>
  promise.then(
    (value) => ({ resolved: value }),
    (error: unknown) => ({
      rejected:
        typeof error === "object" && error !== null && "_tag" in error
          ? String(error._tag)
          : String(error),
    }),
  );

describe("makeGetSession: the injected cookie-header resolver (BO-004)", () => {
  it("routes the whole cookie header through the injected resolver, so an adapter can dedupe per render: two calls in one render verify once", () =>
    withRuntime(TestLayer, async (runtime) => {
      const issued = await runtime.runPromise(
        Effect.gen(function* () {
          const users = yield* Users.Users;
          const sessions = yield* Sessions.Sessions;
          const user = yield* users.create({
            identity: { _tag: "Email", email: "bo004@example.com" },
            name: "Neutral",
          });
          return yield* sessions.issue({ userId: user.id }).pipe(TestAuth.withoutRequest);
        }),
      );
      const seen: Array<string | null> = [];
      const memo = new Map<string | null, ReturnType<typeof resolveSessionCookies>>();
      const dedupedGetSession = makeGetSession((cookieHeader, rt) => {
        seen.push(cookieHeader);
        const hit = memo.get(cookieHeader);
        if (hit !== undefined) return hit;
        const fresh = resolveSessionCookies(cookieHeader, rt);
        memo.set(cookieHeader, fresh);
        return fresh;
      });
      const cookieHeader = cookieHeaderFor(issued.token);
      const headers = headersWithCookie(cookieHeader);
      const [first, second] = await Promise.all([
        dedupedGetSession(headers, runtime),
        dedupedGetSession(headers, runtime),
      ]);
      assert.deepStrictEqual(seen, [cookieHeader, cookieHeader]);
      assert.strictEqual(memo.size, 1);
      assert.strictEqual(first?.session.id, issued.session.id);
      assert.strictEqual(second, first);
    }));
});

describe("getSession (BEH-EA-185)", () => {
  it("resolves undefined when the Cookie header is absent", () =>
    withRuntime(TestLayer, async (runtime) => {
      const session = await getSession(headersWithCookie(null), runtime);
      assert.isUndefined(session);
    }));

  it("resolves undefined for a malformed Cookie header", () =>
    withRuntime(TestLayer, async (runtime) => {
      const session = await getSession(
        headersWithCookie("this is not a cookie header at all; ===;;"),
        runtime,
      );
      assert.isUndefined(session);
    }));

  it("resolves undefined for a well-formed cookie naming a session that doesn't exist", () =>
    withRuntime(TestLayer, async (runtime) => {
      const session = await getSession(
        headersWithCookie(`${Api.SessionCookie.key}=nonexistent.secret`),
        runtime,
      );
      assert.isUndefined(session);
    }));

  it("resolves {principal, user, session} for a valid, unexpired session cookie", () =>
    withRuntime(TestLayer, async (runtime) => {
      const { user, token } = await runtime.runPromise(
        Effect.gen(function* () {
          const users = yield* Users.Users;
          const sessions = yield* Sessions.Sessions;
          const user = yield* users.create({
            identity: { _tag: "Email", email: "getsession@example.com" },
            name: "Getter",
          });
          const { token } = yield* sessions
            .issue({ userId: user.id })
            .pipe(TestAuth.withoutRequest);
          return { user, token };
        }),
      );

      const session = await getSession(headersWithCookie(cookieHeaderFor(token)), runtime);

      assert.isDefined(session);
      if (session === undefined) return;
      assert.strictEqual(session.user.id, user.id);
      assert.strictEqual(session.session.userId, user.id);
      assert.strictEqual(session.principal._tag, "User");
      if (session.principal._tag === "User") {
        assert.strictEqual(session.principal.ref.id, user.id);
        assert.strictEqual(session.principal.sessionId, session.session.id);
      }
    }));

  it("resolves undefined once the session has expired", () =>
    withRuntime(TestLayer, async (runtime) => {
      const token = await runtime.runPromise(
        Effect.gen(function* () {
          const users = yield* Users.Users;
          const sessions = yield* Sessions.Sessions;
          const user = yield* users.create({
            identity: { _tag: "Email", email: "expired@example.com" },
            name: "Expired",
          });
          const { token } = yield* sessions
            .issue({ userId: user.id })
            .pipe(TestAuth.withoutRequest);
          return token;
        }),
      );

      // Default `SessionConfig` (`Sessions.ts`): 30-day absolute expiry.
      await runtime.runPromise(TestClock.adjust(Duration.days(31)));

      const session = await getSession(headersWithCookie(cookieHeaderFor(token)), runtime);
      assert.isUndefined(session);
    }));

  it("BO-001/IC-001: a throttled touch's rotated token rides on session.rotated, and the old cookie stops verifying", () =>
    withRuntime(ShortTouchLayer, async (rotationRuntime) => {
      const token = await rotationRuntime.runPromise(
        Effect.gen(function* () {
          const users = yield* Users.Users;
          const sessions = yield* Sessions.Sessions;
          const user = yield* users.create({
            identity: { _tag: "Email", email: "rotate@example.com" },
            name: "Rotator",
          });
          const { token } = yield* sessions
            .issue({ userId: user.id })
            .pipe(TestAuth.withoutRequest);
          return token;
        }),
      );

      // Past `ShortTouchLayer`'s own 1-minute `touchEvery`, well short of the
      // 7-day idle/30-day absolute expiry — this call's own throttled touch
      // rotates the secret.
      await rotationRuntime.runPromise(TestClock.adjust(Duration.minutes(2)));
      const rotated = await getSession(headersWithCookie(cookieHeaderFor(token)), rotationRuntime);
      assert.isDefined(rotated);
      if (rotated === undefined) return;
      assert.isDefined(rotated.rotated);

      // The old cookie's own secret stops verifying once `SessionConfig.rotationGrace`
      // (default 30s, RRS-005) has passed.
      await rotationRuntime.runPromise(TestClock.adjust(Duration.seconds(31)));
      const staleSession = await getSession(
        headersWithCookie(cookieHeaderFor(token)),
        rotationRuntime,
      );
      assert.isUndefined(staleSession);

      // The freshly rotated token, once delivered, verifies on its own.
      if (rotated.rotated === undefined) return;
      const freshSession = await getSession(
        headersWithCookie(cookieHeaderFor(rotated.rotated.token)),
        rotationRuntime,
      );
      assert.isDefined(freshSession);
      assert.isUndefined(freshSession?.rotated);
    }));

  it("BO-001/IC-001: applyRotatedSession writes the rotated cookie into the jar, and is a no-op otherwise", () =>
    withRuntime(ShortTouchLayer, async (rotationRuntime) => {
      const token = await rotationRuntime.runPromise(
        Effect.gen(function* () {
          const users = yield* Users.Users;
          const sessions = yield* Sessions.Sessions;
          const user = yield* users.create({
            identity: { _tag: "Email", email: "apply-rotate@example.com" },
            name: "Applier",
          });
          const { token } = yield* sessions
            .issue({ userId: user.id })
            .pipe(TestAuth.withoutRequest);
          return token;
        }),
      );

      const written: Array<{ readonly name: string; readonly value: string }> = [];
      const jar = { set: (name: string, value: string) => written.push({ name, value }) };

      // No rotation yet — a no-op.
      const fresh = await getSession(headersWithCookie(cookieHeaderFor(token)), rotationRuntime);
      applyRotatedSession(fresh, jar);
      assert.strictEqual(written.length, 0);

      await rotationRuntime.runPromise(TestClock.adjust(Duration.minutes(2)));
      const rotated = await getSession(headersWithCookie(cookieHeaderFor(token)), rotationRuntime);
      applyRotatedSession(rotated, jar);
      assert.strictEqual(written.length, 1);
      assert.strictEqual(written[0]?.name, Api.SessionCookie.key);
      if (rotated?.rotated === undefined) throw new Error("expected a rotated token");
      assert.strictEqual(written[0]?.value, Redacted.value(rotated.rotated.token));

      // undefined session — also a no-op, not a throw.
      applyRotatedSession(undefined, jar);
      assert.strictEqual(written.length, 1);
    }));

  it("RSC-007: the user and principal lookups run concurrently", () => {
    // `findById` blocks until the resolver has run: a sequential
    // findById-then-resolve deadlocks (the race below reports "deadlock"),
    // a concurrent one completes.
    const gate = Effect.runSync(Deferred.make<void>());
    const GatedUsers = Layer.effect(
      Users.Users,
      Effect.gen(function* () {
        const base = yield* Users.Users;
        return {
          ...base,
          findById: (id: Users.UserRecord["id"]) =>
            Deferred.await(gate).pipe(Effect.andThen(base.findById(id))),
        };
      }),
    ).pipe(Layer.provide(Users.layer.pipe(Layer.provide(Persistence.memory))));
    const GatedResolver = Layer.succeed(Credentials.PrincipalResolver, {
      resolve: (session) =>
        Deferred.succeed(gate, undefined).pipe(
          Effect.as(
            new Api.UserPrincipal({
              ref: new Api.PrincipalRef({ type: "user", id: session.userId }),
              sessionId: session.id,
            }),
          ),
        ),
    });
    return withRuntime(
      Layer.mergeAll(
        GatedUsers,
        Sessions.layer.pipe(Layer.provide(Persistence.memory)),
        GatedResolver,
      ).pipe(
        Layer.provideMerge(NodeCrypto.layer),
        Layer.provideMerge(AuthEvents.layer),
        Layer.provideMerge(AuditLog.layer.pipe(Layer.provide(Persistence.memory))),
        Layer.provideMerge(Hooks.HooksLive),
      ),
      async (runtime) => {
        const token = await runtime.runPromise(
          Effect.gen(function* () {
            const base = yield* Users.Users;
            const sessions = yield* Sessions.Sessions;
            const user = yield* base.create({
              identity: { _tag: "Email", email: "concurrent@example.com" },
              name: "Conc",
            });
            const { token } = yield* sessions
              .issue({ userId: user.id })
              .pipe(TestAuth.withoutRequest);
            return token;
          }),
        );
        const outcome = await Promise.race([
          getSession(headersWithCookie(cookieHeaderFor(token)), runtime),
          new Promise<"deadlock">((resolve) => setTimeout(() => resolve("deadlock"), 500)),
        ]);
        assert.notStrictEqual(outcome, "deadlock");
      },
    );
  });
});

describe("getSession under SecureDomain (IC-007)", () => {
  const seed = (email: string) =>
    Effect.gen(function* () {
      const users = yield* Users.Users;
      const sessions = yield* Sessions.Sessions;
      const admin = yield* users.create({ identity: { _tag: "Email", email }, name: "Admin" });
      const target = yield* users.create({
        identity: { _tag: "Email", email: `target-${email}` },
        name: "Target",
      });
      return {
        admin,
        target,
        own: yield* sessions.issue({ userId: admin.id }).pipe(TestAuth.withoutRequest),
        impersonation: yield* sessions
          .issue({
            userId: target.id,
            actingAs: { type: "user", id: admin.id },
          })
          .pipe(TestAuth.withoutRequest),
      };
    });

  it("IC-007: under SecureDomain, getSession resolves the session from __Secure-session and ignores __Host-session", () =>
    withRuntime(SecureDomainLayer, async (runtime) => {
      const { admin, own } = await runtime.runPromise(seed("secure-read@example.com"));
      const token = Redacted.value(own.token);
      const read = await getSession(headersWithCookie(`__Secure-session=${token}`), runtime);
      assert.strictEqual(read?.user.id, admin.id);
      const ignored = await getSession(headersWithCookie(`__Host-session=${token}`), runtime);
      assert.isUndefined(ignored);
    }));

  it("IC-007: under SecureDomain, an impersonation session in __Secure-impersonation shadows __Secure-session", () =>
    withRuntime(SecureDomainLayer, async (runtime) => {
      const { target, own, impersonation } = await runtime.runPromise(
        seed("secure-imp@example.com"),
      );
      const header = `__Secure-impersonation=${Redacted.value(impersonation.token)}; __Secure-session=${Redacted.value(own.token)}`;
      const shadowed = await getSession(headersWithCookie(header), runtime);
      assert.strictEqual(shadowed?.user.id, target.id);
    }));

  it("IC-007/BO-005: applyRotatedSession writes the rotation as __Secure-session with the Domain, the configured SameSite and a Max-Age from the runtime Clock", () =>
    withRuntime(SecureDomainLayer, async (runtime) => {
      const { own } = await runtime.runPromise(seed("secure-rotate@example.com"));
      await runtime.runPromise(TestClock.adjust(Duration.minutes(2)));
      const rotated = await getSession(
        headersWithCookie(`__Secure-session=${Redacted.value(own.token)}`),
        runtime,
      );
      assert.isDefined(rotated?.rotated);
      const written: Array<{
        readonly name: string;
        readonly options: {
          readonly domain?: string;
          readonly sameSite?: string;
          readonly maxAge?: number;
        };
      }> = [];
      applyRotatedSession(rotated, {
        set: (name, _value, options) => written.push({ name, options }),
      });
      assert.strictEqual(written[0]?.name, "__Secure-session");
      assert.strictEqual(written[0]?.options.domain, "example.com");
      assert.strictEqual(written[0]?.options.sameSite, "lax");
      // 30 days absolute, 2 minutes into the session on the runtime's (Test)Clock.
      assert.strictEqual(written[0]?.options.maxAge, 30 * 24 * 3600 - 120);
    }));
});

describe("getSession rotation rendering (IC-001, BEH-EA-185)", () => {
  it("a planted ordinary session's rotation in the impersonation cookie is not rendered into Session.rotated", () =>
    withRuntime(ShortTouchLayer, async (runtime) => {
      const { own, planted } = await runtime.runPromise(
        Effect.gen(function* () {
          const users = yield* Users.Users;
          const sessions = yield* Sessions.Sessions;
          const user = yield* users.create({
            identity: { _tag: "Email", email: "planted-rotation@example.com" },
            name: "Planted",
          });
          return {
            own: yield* sessions.issue({ userId: user.id }).pipe(TestAuth.withoutRequest),
            planted: yield* sessions.issue({ userId: user.id }).pipe(TestAuth.withoutRequest),
          };
        }),
      );
      // Past `touchEvery`: both verifies rotate their session's secret.
      await runtime.runPromise(TestClock.adjust(Duration.minutes(2)));
      const header = `${Api.ImpersonationCookie.key}=${Redacted.value(planted.token)}; ${cookieHeaderFor(own.token)}`;
      const session = await getSession(headersWithCookie(header), runtime);
      assert.strictEqual(session?.session.id, own.session.id);
      // Only the resolved session's rotation is rendered, under the session cookie's name.
      assert.strictEqual(session?.rotated?.cookie.name, Api.SessionCookie.key);
      const fresh = session?.rotated?.token;
      if (fresh === undefined) throw new Error("expected the own session to rotate");
      const again = await getSession(headersWithCookie(cookieHeaderFor(fresh)), runtime);
      assert.strictEqual(again?.session.id, own.session.id);
    }));
});

describe("getSession under a Users outage (BASE-03, go/no-go for RES-01)", () => {
  // The session is issued for a user with no row: `Sessions` does not read `Users`.
  it("rejects with StoreUnavailable when every Users read fails while the session still resolves (default PrincipalResolverLive)", () =>
    withRuntime(outageLayer(UsersDown, Credentials.PrincipalResolverLive), async (runtime) => {
      const issued = await runtime.runPromise(
        Effect.gen(function* () {
          const sessions = yield* Sessions.Sessions;
          return yield* sessions
            .issue({ userId: Users.UserId("ghost") })
            .pipe(TestAuth.withoutRequest);
        }),
      );
      assert.deepStrictEqual(
        await answerOf(getSession(headersWithCookie(cookieHeaderFor(issued.token)), runtime)),
        { rejected: "StoreUnavailable" },
      );
    }));

  it("a valid session for a user that does not exist still answers undefined", () =>
    withRuntime(
      outageLayer(
        Users.layer.pipe(Layer.provide(Persistence.memory)),
        Credentials.PrincipalResolverLive,
      ),
      async (runtime) => {
        const issued = await runtime.runPromise(
          Effect.gen(function* () {
            const sessions = yield* Sessions.Sessions;
            return yield* sessions
              .issue({ userId: Users.UserId("ghost") })
              .pipe(TestAuth.withoutRequest);
          }),
        );
        assert.deepStrictEqual(
          await answerOf(getSession(headersWithCookie(cookieHeaderFor(issued.token)), runtime)),
          { resolved: undefined },
        );
      },
    ));

  it("under PrincipalResolverWithUserFactsLive the same outage already rejects (its base resolver reads Users)", () =>
    withRuntime(
      outageLayer(
        UsersDown,
        Credentials.PrincipalResolverWithUserFactsLive.pipe(Layer.provide(UsersDown)),
      ),
      async (runtime) => {
        const issued = await runtime.runPromise(
          Effect.gen(function* () {
            const sessions = yield* Sessions.Sessions;
            return yield* sessions
              .issue({ userId: Users.UserId("ghost") })
              .pipe(TestAuth.withoutRequest);
          }),
        );
        assert.deepStrictEqual(
          await answerOf(getSession(headersWithCookie(cookieHeaderFor(issued.token)), runtime)),
          { rejected: "StoreUnavailable" },
        );
      },
    ));
});

describe("getSession delivers the settled rotation (RES-02)", () => {
  it("W2 one rotating token in both cookies is rendered under the session cookie's name", () =>
    withRuntime(ShortTouchLayer, async (runtime) => {
      const own = await runtime.runPromise(
        Effect.gen(function* () {
          const users = yield* Users.Users;
          const sessions = yield* Sessions.Sessions;
          const user = yield* users.create({
            identity: { _tag: "Email", email: "same-token-rotation@example.com" },
            name: "Same token",
          });
          return yield* sessions.issue({ userId: user.id }).pipe(TestAuth.withoutRequest);
        }),
      );
      await runtime.runPromise(TestClock.adjust(Duration.minutes(2)));
      const token = Redacted.value(own.token);
      const header = `${Api.ImpersonationCookie.key}=${token}; ${Api.SessionCookie.key}=${token}`;
      const session = await getSession(headersWithCookie(header), runtime);
      assert.strictEqual(session?.session.id, own.session.id);
      assert.strictEqual(session?.rotated?.cookie.name, Api.SessionCookie.key);
    }));
});

/** RES-03: the memory `Users` decorated to count every `findById` (one shared counter); every other member passes through. */
const countingUsers = () => {
  const reads = { findById: 0 };
  const layer = Layer.effect(
    Users.Users,
    Effect.gen(function* () {
      const real = yield* Users.Users;
      return Users.Users.of({
        ...real,
        findById: (id) =>
          Effect.suspend(() => {
            reads.findById += 1;
            return real.findById(id);
          }),
      });
    }),
  ).pipe(Layer.provide(Users.layer.pipe(Layer.provide(Persistence.memory))));
  return { layer, reads };
};

/** `TestLayer`'s composition with one `Users` layer value feeding both the runtime and the resolver (one instance). */
const oneUsersLayer = <RU>(
  users: Layer.Layer<Users.Users, never, RU>,
  resolver: Layer.Layer<Credentials.PrincipalResolver, never, Users.Users>,
) =>
  Layer.mergeAll(
    resolver,
    Sessions.layer.pipe(Layer.provide(Persistence.memory)),
    TestClock.layer(),
  ).pipe(
    Layer.provideMerge(users),
    Layer.provideMerge(NodeCrypto.layer),
    Layer.provideMerge(AuthEvents.layer),
    Layer.provideMerge(AuditLog.layer.pipe(Layer.provide(Persistence.memory))),
    Layer.provideMerge(Hooks.HooksLive),
  );

/** Creates a user and a session, resets the counter, calls `getSession` once; the answer and the reads it made. */
const readsOfOneGetSession = <R>(
  layer: Layer.Layer<R | Users.Users | Sessions.Sessions | Credentials.PrincipalResolver>,
  reads: { findById: number },
) =>
  withRuntime(layer, async (runtime) => {
    const issued = await runtime.runPromise(
      Effect.gen(function* () {
        const users = yield* Users.Users;
        const sessions = yield* Sessions.Sessions;
        const user = yield* users.create({
          identity: { _tag: "Email", email: "one-read@example.com" },
          name: "One read",
        });
        return {
          user,
          issued: yield* sessions.issue({ userId: user.id }).pipe(TestAuth.withoutRequest),
        };
      }),
    );
    reads.findById = 0;
    const session = await getSession(
      headersWithCookie(cookieHeaderFor(issued.issued.token)),
      runtime,
    );
    return { resolvedUser: session?.user.id === issued.user.id, findById: reads.findById };
  });

describe("getSession reads the user once (RES-03)", () => {
  // Held until 14-05's one call: today the resolver's own read and the one beside it make two.
  it.fails("R1 under PrincipalResolverWithUserFactsLive one getSession makes exactly one findById", async () => {
    const { layer, reads } = countingUsers();
    assert.deepStrictEqual(
      await readsOfOneGetSession(
        oneUsersLayer(layer, Credentials.PrincipalResolverWithUserFactsLive),
        reads,
      ),
      { resolvedUser: true, findById: 1 },
    );
  });

  it("R2 under PrincipalResolverLive one getSession makes exactly one findById", async () => {
    const { layer, reads } = countingUsers();
    assert.deepStrictEqual(
      await readsOfOneGetSession(oneUsersLayer(layer, Credentials.PrincipalResolverLive), reads),
      { resolvedUser: true, findById: 1 },
    );
  });
});
