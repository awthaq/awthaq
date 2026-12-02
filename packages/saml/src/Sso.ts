// @awthaq/saml — Sso
//
// BEH-EA-317 (ADR-EA-023 Decision 4): the thin dispatcher in front of the two enterprise sign-in protocols. `Saml` and `OAuth` own
// their protocol routes; `Sso` only answers "where does this person sign in?": it routes an email domain (or an organization id)
// to an organization's OIDC/OAuth2 connection (`OrganizationConnectionStore`, `@awthaq/organization`) or to its SAML connection
// (`SamlConnectionStore`) and hands back the URL of the protocol plugin's own login route, which the browser then follows: the
// state cookies, the redirect and every check stay the owning plugin's. An email domain routes through the organization's
// connection lifecycle (`OrganizationConnectionLifecycle.routes`, one route per protocol, one read for both); an organization id
// through each store's `discover`.
//
// `POST /auth/sso/start { email | organizationId, callbackURL? }` -> `{ protocol, connectionId, organizationId, loginUrl }`.
// When BOTH protocols route the same hint (the same domain claimed by an OIDC connection and a SAML one), the configured
// `preferred` protocol wins (default `saml`) and `Sso.discoverAll` lists every match, so the conflict is visible rather than
// silently resolved. Nothing routing to a connection is one uniform `SsoNotFound`, whatever the reason (no such domain, no such
// organization, no hint at all); the endpoint is rate limited per source address because it does say whether a domain has SSO,
// which is what a "Sign in with SSO" button needs to know and what a scraper should not be able to sweep for.

import { Api } from "@awthaq/api";
import { AuthPlugin, ConfigDescriptor, RateLimits } from "@awthaq/core";
import {
  Organization,
  OrganizationConnectionLifecycle,
  OrganizationConnections,
} from "@awthaq/organization";
import { RateLimiter, Tenant } from "@awthaq/ports";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";
import * as Saml from "./Saml.ts";
import * as SamlConfig from "./SamlConfig.ts";
import * as SamlConnections from "./SamlConnections.ts";

export type SsoProtocol = "saml" | "oidc";

/** Where an email or an organization routes: the connection, and the protocol plugin's login URL for it. */
export interface SsoRoute {
  readonly protocol: SsoProtocol;
  readonly connectionId: string;
  readonly organizationId: string;
  /** Relative to the application's origin: the protocol plugin's own login endpoint. */
  readonly loginUrl: string;
}

/** Nothing routes: uniformly, whatever the reason. */
export class SsoNotFound extends Schema.TaggedError<SsoNotFound>()(
  "SsoNotFound",
  {},
  { httpApiStatus: 404 },
) {}

const HintSchema = Schema.String.pipe(
  Schema.check(
    Schema.makeFilter((value: string) =>
      value.length > 0 && value.length <= 320 ? undefined : "a hint of 1 to 320 characters",
    ),
  ),
);

export const StartPayload = Schema.Struct({
  email: Schema.optional(HintSchema),
  organizationId: Schema.optional(HintSchema),
  /** Forwarded to the protocol plugin, which resolves it against its own trusted origins. */
  callbackURL: Schema.optional(Schema.String),
});
export type StartPayload = typeof StartPayload.Type;

export class StartResponse extends Schema.Class<StartResponse>("SsoStartResponse")({
  protocol: Schema.Literals(["saml", "oidc"]),
  connectionId: Schema.String,
  organizationId: Schema.String,
  loginUrl: Schema.String,
}) {}

export const SsoGroup = HttpApiGroup.make("sso")
  .add(
    HttpApiEndpoint.post("start", "/auth/sso/start", {
      payload: StartPayload,
      success: StartResponse,
      error: [SsoNotFound, Api.RateLimited, Api.StoreUnavailable],
    }),
  )
  // BEH-EA-201: a pre-authentication lookup (which login does this address route to?) that reads no credential and changes
  // nothing, so there is no ambient credential to forge: `awthaq doctor` skips its CSRF check.
  .annotate(Api.BackChannel, true)
  // ADR-EA-047: declared last, so it is outermost and every middleware and handler above reads its facts.
  .middleware(Api.RequestContext);

export const SsoApi = HttpApi.make("auth").add(SsoGroup);

export interface SsoConfigShape {
  /** Which protocol wins when both route the same hint. Default `saml`. */
  readonly preferred: SsoProtocol;
}

const defaultSsoConfig: SsoConfigShape = { preferred: "saml" };

export const SsoConfig: Context.Reference<SsoConfigShape> = Context.Reference(
  "awthaq/saml/SsoConfig",
  {
    defaultValue: () => defaultSsoConfig,
  },
);

export const SsoConfigScoped = Tenant.perDeployment(SsoConfig);

export const config = (partial: Partial<SsoConfigShape>) =>
  SsoConfigScoped.layer({ preferred: partial.preferred ?? "saml" });

export interface SsoShape {
  /** Every connection the hint routes to, across both protocols (the preferred protocol first). */
  readonly discoverAll: (hint: {
    readonly email?: string | undefined;
    readonly organizationId?: string | undefined;
    readonly callbackURL?: string | undefined;
  }) => Effect.Effect<ReadonlyArray<SsoRoute>, Api.StoreUnavailable>;
  /** The route the hint resolves to: the preferred protocol's, else the other's; `None` when nothing routes. */
  readonly discover: (hint: {
    readonly email?: string | undefined;
    readonly organizationId?: string | undefined;
    readonly callbackURL?: string | undefined;
  }) => Effect.Effect<Option.Option<SsoRoute>, Api.StoreUnavailable>;
  /** The HTTP operation: rate limited per request address (ADR-EA-047), then `discover`. */
  readonly start: (
    input: StartPayload,
  ) => Effect.Effect<
    SsoRoute,
    SsoNotFound | Api.RateLimited | Api.StoreUnavailable,
    Api.AuthRequestContext
  >;
}

const withCallback = (path: string, callbackURL: string | undefined, hasQuery: boolean) =>
  callbackURL === undefined
    ? path
    : `${path}${hasQuery ? "&" : "?"}callbackURL=${encodeURIComponent(callbackURL)}`;

/**
 * BEH-EA-317/105/107/111: `POST /auth/sso/start` tells a caller whether an email domain has single sign-on,
 * so it is throttled per source address, declared once (it used to be enforced without being declared or
 * registered). The static `rateLimits` listing is derived from this table at the default number
 * (`SamlConfig.rateLimits.sso` tunes it at build).
 */
const rules = {
  start: RateLimits.rule({
    group: "sso",
    endpoint: "start",
    key: RateLimits.Key.ip,
    ...SamlConfig.defaultRateLimits.sso,
  }),
};

export class Sso extends AuthPlugin.Service<Sso, SsoShape>()("sso", {
  apiVersion: 1,
  contract: SsoApi,
  // PV-241: the typed rule table; the static `rateLimits` listing is derived from it.
  rateLimitRules: rules,
  tables: {},
  migrations: [],
  config: [ConfigDescriptor.make(SsoConfigScoped)],
}) {
  static readonly layer = AuthPlugin.layer(Sso, {
    ports: [RateLimiter.RateLimiter],
    // The lifecycle is an exposed service of `Organization`: the email leg reads its routes.
    dependsOn: [Organization.Organization, Saml.Saml],
    handlers: HttpApiBuilder.group(
      SsoApi,
      "sso",
      Effect.fnUntraced(function* (handlers) {
        const sso = yield* Sso;
        return handlers.handleAll({
          start: Effect.fnUntraced(function* ({ payload }: { payload: StartPayload }) {
            const route = yield* sso.start(payload);
            return new StartResponse(route);
          }),
        });
      }),
    ),
    make: Effect.gen(function* () {
      const saml = yield* SamlConnections.SamlConnectionStore;
      const oidc = yield* OrganizationConnections.OrganizationConnectionStore;
      const lifecycle = yield* OrganizationConnectionLifecycle.OrganizationConnectionLifecycle;
      const settings = yield* yield* Tenant.inForce(SamlConfig.SamlConfigScoped);
      const preference = yield* yield* Tenant.inForce(SsoConfigScoped);
      const limits = yield* RateLimits.budget(Sso, {
        tune: Effect.succeed({ start: settings.rateLimits.sso }),
      });

      // Claim rows store each protocol's own name; Sso speaks `oidc` (CONTEXT). Any other stored protocol routes nowhere here.
      const ssoProtocolOf = (stored: string): Option.Option<SsoProtocol> =>
        stored === "saml"
          ? Option.some("saml")
          : stored === "oauth"
            ? Option.some("oidc")
            : Option.none();

      const samlById = (connectionId: string, callbackURL: string | undefined) =>
        saml.get(connectionId).pipe(
          Effect.map((connection) =>
            Option.some<SsoRoute>({
              protocol: "saml",
              connectionId: connection.id,
              organizationId: connection.organizationId,
              loginUrl: withCallback(
                `/auth/saml/login?connection=${encodeURIComponent(connection.id)}`,
                callbackURL,
                true,
              ),
            }),
          ),
          // Gone between the lookup and the read: nothing routes.
          Effect.catchTag("SamlConnections/NotFound", () => Effect.succeedNone),
        );

      const oidcByIds = (
        organizationId: string,
        connectionId: string,
        callbackURL: string | undefined,
      ): SsoRoute => ({
        protocol: "oidc",
        connectionId,
        organizationId,
        loginUrl: withCallback(
          `/oauth/${encodeURIComponent(OrganizationConnections.providerIdOf(organizationId, connectionId))}/authorize`,
          callbackURL,
          false,
        ),
      });

      const discoverAll: SsoShape["discoverAll"] = Effect.fnUntraced(function* (hint) {
        const domain = OrganizationConnectionLifecycle.emailDomainOf(hint.email);
        // The SAML leg's claim read: made at most once per call, and only when its organization leg found nothing.
        const emailRoutes = yield* Effect.cached(
          Option.isNone(domain)
            ? Effect.succeed<ReadonlyArray<OrganizationConnectionLifecycle.DomainRoute>>([])
            : lifecycle.routes(domain.value),
        );
        const emailRoute = (protocol: SsoProtocol) =>
          Effect.map(emailRoutes, (routes) =>
            Option.fromNullishOr(
              routes.find(
                (route) => Option.getOrUndefined(ssoProtocolOf(route.protocol)) === protocol,
              ),
            ),
          );

        const samlFound = yield* Effect.gen(function* () {
          const byOrganization =
            hint.organizationId === undefined
              ? Option.none<string>()
              : yield* saml.discover({ organizationId: hint.organizationId });
          if (Option.isSome(byOrganization))
            return yield* samlById(byOrganization.value, hint.callbackURL);
          const viaEmail = yield* emailRoute("saml");
          return Option.isNone(viaEmail)
            ? Option.none<SsoRoute>()
            : yield* samlById(viaEmail.value.connectionId, hint.callbackURL);
        });

        const oidcFound = yield* Effect.gen(function* () {
          const byOrganization =
            hint.organizationId === undefined
              ? Option.none<string>()
              : yield* oidc.discover({ organizationId: hint.organizationId });
          // The store's email branch confirms the connection still exists, so a dangling claim routes nowhere (as SAML's does).
          const providerId = Option.isSome(byOrganization)
            ? byOrganization
            : yield* oidc.discover({ email: hint.email });
          return Option.map(
            Option.flatMap(providerId, OrganizationConnections.parseProviderId),
            (parsed) => oidcByIds(parsed.organizationId, parsed.connectionId, hint.callbackURL),
          );
        });

        const ordered =
          preference.preferred === "saml" ? [samlFound, oidcFound] : [oidcFound, samlFound];
        return ordered.flatMap((found) => (Option.isSome(found) ? [found.value] : []));
      });

      const discover: SsoShape["discover"] = (hint) =>
        Effect.map(discoverAll(hint), (routes) => Option.fromNullishOr(routes[0]));

      const start: SsoShape["start"] = Effect.fnUntraced(function* (input) {
        yield* limits.spend("start", {});
        const found = yield* discover({
          email: input.email,
          organizationId: input.organizationId,
          callbackURL: input.callbackURL,
        });
        if (Option.isNone(found)) return yield* Effect.fail(new SsoNotFound());
        return found.value;
      });

      return Sso.of({ discoverAll, discover, start });
    }),
  });
}
