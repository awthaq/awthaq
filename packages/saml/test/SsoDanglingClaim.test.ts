// Hand-wired like SsoDiscoveryPins.test.ts. A claim whose connection row is gone routes nowhere on either protocol:
// the pre-phase OIDC lookup joined the connection table, so a dangling claim could not answer.
import { TestAuth } from "@awthaq/test";
import { RequestContext } from "@awthaq/server";
import { OrganizationActor, OrganizationConnections } from "@awthaq/organization";
import { ConnectionRecords } from "@awthaq/organization/records";
import { RateLimiter } from "@awthaq/ports";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Sso from "../src/Sso.ts";
import { atNow, SamlLive, seedConnection } from "./support.ts";

const OidcStoreLive = OrganizationConnections.layerStore.pipe(
  Layer.provideMerge(OrganizationConnections.OrganizationConnections.layer),
  Layer.provideMerge(ConnectionRecords.layerMemory),
);

const SsoLive = Sso.Sso.layer.pipe(
  Layer.provide(RequestContext.RequestContextLive),
  Layer.provideMerge(OidcStoreLive),
  Layer.provideMerge(SamlLive({}, RateLimiter.layerPermissive)),
);

describe("a dangling OIDC claim", () => {
  it.effect("routes nowhere once its connection row is gone", () =>
    Effect.gen(function* () {
      yield* atNow;
      const { organizationId } = yield* seedConnection({ slug: "acme", emailDomains: [] });
      const store = yield* OrganizationConnections.OrganizationConnectionStore;
      const view = yield* store.create(OrganizationActor.application("sso test"), {
        organizationId,
        kind: "oidc",
        name: "Acme OIDC",
        issuer: "https://oidc.acme.example",
        discoveryUrl: "https://oidc.acme.example/.well-known/openid-configuration",
        clientId: "client-1",
        clientSecret: Redacted.make("secret"),
        emailDomains: ["dangling.example"],
      });
      const dispatcher = yield* Sso.Sso;
      assert.lengthOf(yield* dispatcher.discoverAll({ email: "ada@dangling.example" }), 1);

      // Remove the row only: the claim stays, as after an interleaved delete.
      const records = yield* ConnectionRecords.ConnectionRecords;
      yield* records.remove(organizationId, view.id);
      assert.deepStrictEqual(yield* dispatcher.discoverAll({ email: "ada@dangling.example" }), []);
    }).pipe(TestAuth.withoutRequest, Effect.provide(SsoLive)),
  );
});
