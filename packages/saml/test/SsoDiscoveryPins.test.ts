// Hand-wired on purpose: Sso needs the OIDC connection store, which an application composes (no plugin does), as in Sso.test.ts.
// BEH-EA-317 / DOM-04 (phase 10): pins of the email-discovery answers that the phase changes or must not change.
// The multi-`@` answers were pinned before the parse was unified on the last `@` (the mailbox's domain).
import { TestAuth } from "@awthaq/test";
import { RequestContext } from "@awthaq/server";
import { Organization, OrganizationActor, OrganizationConnections } from "@awthaq/organization";
import { ConnectionRecords } from "@awthaq/organization/records";
import { RateLimiter } from "@awthaq/ports";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as SamlConnections from "../src/SamlConnections.ts";
import * as Sso from "../src/Sso.ts";
import { atNow, ownerPrincipal, SamlLive, seedConnection } from "./support.ts";

const OidcStoreLive = OrganizationConnections.layerStore.pipe(
  Layer.provideMerge(OrganizationConnections.OrganizationConnections.layer),
  Layer.provideMerge(ConnectionRecords.layerMemory),
);

const SsoLive = (
  config: Parameters<typeof SamlLive>[0] = {},
  preferred?: Sso.SsoProtocol,
  limiter: Layer.Layer<RateLimiter.RateLimiter> = RateLimiter.layerPermissive,
) =>
  Sso.Sso.layer.pipe(
    Layer.provide(RequestContext.RequestContextLive),
    Layer.provide(preferred === undefined ? Layer.empty : Sso.config({ preferred })),
    Layer.provideMerge(OidcStoreLive),
    Layer.provideMerge(SamlLive(config, limiter)),
  );

const oidcConnection = (organizationId: string, emailDomains: ReadonlyArray<string>) =>
  Effect.flatMap(OrganizationConnections.OrganizationConnectionStore, (store) =>
    store.create(OrganizationActor.application("sso test"), {
      organizationId,
      kind: "oidc",
      name: "Globex OIDC",
      issuer: "https://oidc.globex.example",
      discoveryUrl: "https://oidc.globex.example/.well-known/openid-configuration",
      clientId: "client-1",
      clientSecret: Redacted.make("secret"),
      emailDomains,
    }),
  );

const org = (slug: string) =>
  Effect.flatMap(Organization.Organization, (organization) =>
    organization.create({ caller: ownerPrincipal, name: slug, slug }),
  );

/** Organization A's SAML connection on `acme.example`, organization B's (`globex`) OIDC connection on `other.example`. */
const seeded = Effect.gen(function* () {
  yield* atNow;
  const { connection, organizationId: a } = yield* seedConnection({
    slug: "acme",
    emailDomains: ["acme.example"],
  });
  const other = yield* org("globex");
  const view = yield* oidcConnection(other.id, ["other.example"]);
  return { samlId: connection.id, a, b: other.id, oidc: view };
});

const E1 = "ada@acme.example@other.example";
const E2 = "ada@other.example@acme.example";

const summary = (routes: ReadonlyArray<Sso.SsoRoute>) =>
  routes.map((route) => [route.protocol, route.connectionId, route.organizationId]);

describe("email discovery answers", () => {
  it.effect("the SAML store reads the domain after the first @", () =>
    Effect.gen(function* () {
      const { samlId } = yield* seeded;
      const store = yield* SamlConnections.SamlConnectionStore;
      assert.deepStrictEqual(yield* store.discover({ email: E1 }), Option.some(samlId));
      assert.deepStrictEqual(yield* store.discover({ email: E2 }), Option.none());
    }).pipe(TestAuth.withoutRequest, Effect.provide(SsoLive())),
  );

  it.effect("the OIDC store reads the domain after the last @", () =>
    Effect.gen(function* () {
      const { oidc } = yield* seeded;
      const store = yield* OrganizationConnections.OrganizationConnectionStore;
      assert.deepStrictEqual(yield* store.discover({ email: E1 }), Option.some(oidc.providerId));
      assert.deepStrictEqual(yield* store.discover({ email: E2 }), Option.none());
    }).pipe(TestAuth.withoutRequest, Effect.provide(SsoLive())),
  );

  it.effect("Sso reads the domain after the last @", () =>
    Effect.gen(function* () {
      const { samlId, a, b, oidc } = yield* seeded;
      const dispatcher = yield* Sso.Sso;
      assert.deepStrictEqual(summary(yield* dispatcher.discoverAll({ email: E1 })), [
        ["oidc", oidc.id, b],
      ]);
      assert.deepStrictEqual(summary(yield* dispatcher.discoverAll({ email: E2 })), [
        ["saml", samlId, a],
      ]);
    }).pipe(TestAuth.withoutRequest, Effect.provide(SsoLive())),
  );

  it.effect("a single @, a trailing @ and no @ are unchanged", () =>
    Effect.gen(function* () {
      const { samlId, a, b, oidc } = yield* seeded;
      const dispatcher = yield* Sso.Sso;
      assert.deepStrictEqual(
        summary(yield* dispatcher.discoverAll({ email: "ada@acme.example" })),
        [["saml", samlId, a]],
      );
      assert.deepStrictEqual(
        summary(yield* dispatcher.discoverAll({ email: "ada@other.example" })),
        [["oidc", oidc.id, b]],
      );
      assert.deepStrictEqual(yield* dispatcher.discoverAll({ email: "ada@" }), []);
      assert.deepStrictEqual(yield* dispatcher.discoverAll({ email: "not-an-email" }), []);
    }).pipe(TestAuth.withoutRequest, Effect.provide(SsoLive())),
  );

  it.effect("an organization id wins per protocol, the email answers the other", () =>
    Effect.gen(function* () {
      const { samlId, a, b, oidc } = yield* seeded;
      const dispatcher = yield* Sso.Sso;
      assert.deepStrictEqual(
        summary(yield* dispatcher.discoverAll({ organizationId: a, email: "ada@other.example" })),
        [
          ["saml", samlId, a],
          ["oidc", oidc.id, b],
        ],
      );
    }).pipe(TestAuth.withoutRequest, Effect.provide(SsoLive())),
  );
});
