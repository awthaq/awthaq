// @awthaq/saml — Saml
//
// spec/behaviors/29-saml-sp.md, BEH-EA-238 through 245; spec/models/10-saml.md; ADR-EA-023. `Auth.make([Organization,
// Saml])` composes: `Saml` `dependsOn: [Organization]` — a SAML connection is an organization's own identity
// provider (the tenant model, ADR-EA-018), and a sign-in through it acts as that organization's tenant.
//
// The chain at `POST /auth/saml/acs`, cheap and structural before cryptography, every failure the SAME
// `SamlAssertionRejected` (the reason is logged and audited, never returned):
//
//    1. the request is bound to a browser: the `__Host-saml-request` cookie holds the state of a login THIS server
//       started (an unsolicited, IdP-initiated response has no cookie and is refused; so is a login-CSRF attempt that
//       posts an attacker's own valid response into a victim's browser);
//    2. size cap, before base64 is decoded and before any parse (BEH-EA-238);
//    3. the AuthnRequest id in that state is consumed, exactly once, and names the connection — the trust set is
//       chosen by what THIS server stored, never by anything inside the document (BEH-EA-241/244);
//    4. `XmlSignature.verify`: DOCTYPE/comments refused, exactly one Assertion, the signature covers the Assertion or
//       the Response containing it, allow-listed algorithms, pinned certificate within its window (BEH-EA-239/240);
//    5. the data is read ONLY from the signed bytes the port returned, then judged: issuer, audience, recipient,
//       destination, bearer confirmation answering THIS request id, bounded time window with skew (BEH-EA-241..243);
//    6. the assertion id is reserved once (a replay of a captured assertion fails even under a new request id);
//    7. the account is `(saml:<organizationId>:<connectionId>, NameID, issuer)` — never linked by email alone
//       (BEH-EA-245) — and `Users.assertCanSignIn` runs before a session exists.
//
// Beyond the ACS (each with its own behavior): signed AuthnRequests (BEH-EA-314), Single Logout in both directions
// (BEH-EA-315, `SamlSlo`), the administrator's connection CRUD (BEH-EA-318, `SamlAdmin`), and organization role mapping under a
// ceiling (BEH-EA-316, `SamlRoleMapping`). Not offered, by decision (spec/behaviors/29-saml-sp.md BEH-EA-244, ADR-EA-036):
// IdP-initiated LOGIN and encrypted assertions.

import { Api, type SessionLifecycle } from "@awthaq/api";
import {
  CurrentUser,
  AuthEvents,
  AuthPlugin,
  Errors,
  FederatedIdentity,
  HookPoint,
  Hooks,
  Migrations,
  RateLimits,
  Retention,
  Sessions,
  SignIn,
  Tenant,
  Users,
  Verification,
  VerificationLink,
} from "@awthaq/core";
import {
  Defects,
  type Encryption,
  Hmac,
  RateLimiter,
  SqlTransaction,
  XmlSignature,
} from "@awthaq/ports";
import {
  Organization,
  OrganizationActor,
  OrganizationAuthority,
  OrganizationConnectionLifecycle,
  OrganizationDeletion,
  OrganizationDirectory,
  OrganizationLiveGate,
  OrganizationMembers,
} from "@awthaq/organization";
import { SessionDelivery } from "@awthaq/server";
import { StoreFailure, TenantScoped } from "@awthaq/sql";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as HttpEffect from "effect/http/HttpEffect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as SqlClient from "effect/sql/SqlClient";
import * as SafeXml from "./SafeXml.ts";
import * as SamlAdmin from "./SamlAdmin.ts";
import * as SamlApi from "./SamlApi.ts";
import {
  AssertionInvalid,
  readAssertion,
  validateAssertion,
  type SignedAssertion,
} from "./SamlAssertion.ts";
import * as SamlConfig from "./SamlConfig.ts";
import * as SamlConnections from "./SamlConnections.ts";
import * as SamlEvents from "./SamlEvents.ts";
import { trustSetOf } from "./SamlConnections.ts";
import { authnRequestXml, redirectUrl, spMetadataXml } from "./SamlProtocol.ts";
import * as SamlRecords from "./SamlRecords.ts";
import * as SamlRoleMapping from "./SamlRoleMapping.ts";
import * as SamlSlo from "./SamlSlo.ts";
import * as SamlSpKeys from "./SamlSpKeys.ts";

/** ADR-EA-045: the session lifecycle this module's endpoints declare; named so the inferred handler and layer types can be emitted (TS2883 needs the `SessionLifecycle` namespace in scope). */
export type SamlLifecycle = SessionLifecycle.Mints | SessionLifecycle.Ends;

/** The session-row sweep covers every connection's sign-ins. */
const sweepGrant = TenantScoped.crossTenant(
  "saml: retention sweep of every connection's session rows",
);

export { SamlConfig, config } from "./SamlConfig.ts";
export type { SamlConfigShape, SamlConfigInput } from "./SamlConfig.ts";

export const REQUEST_COOKIE = "__Host-saml-request";
export const LOGOUT_COOKIE = SamlSlo.LOGOUT_COOKIE;
// BEH-EA-057: a codec-only purpose (the request state is burn-first, ADR-EA-039 decision 6).
const REQUEST = { name: "saml-request" } as const;
const ASSERTION_PREFIX = "saml-assertion:";

/** The `providerId` accounts link under: `saml:<organizationId>:<connectionId>` (BEH-EA-245). */
export const providerIdOf = (organizationId: string, connectionId: string): string =>
  `saml:${organizationId}:${connectionId}`;

/**
 * BEH-EA-245: a connection that trusts email is trusted only for the domains it claims (BEH-EA-317), read from the
 * claims (`domains`), so a trusting connection can never link or verify an address that belongs to another
 * organization. An empty list links nothing.
 */
const emailTrustOf = (connection: SamlRecords.ConnectionRecord, domains: ReadonlyArray<string>) =>
  connection.trustsEmail ? FederatedIdentity.trusted(domains) : FederatedIdentity.untrusted;

const RequestPayload = Schema.Struct({
  connectionId: Schema.String,
  requestId: Schema.String,
  callbackURL: Schema.String,
});
const decodeRequestPayload = Schema.decodeUnknownOption(RequestPayload);

type ServerError = Errors.StoreUnavailable;

export interface SamlShape {
  /** BEH-EA-241: the SP metadata document for one connection. */
  readonly metadata: (
    connectionId: string,
  ) => Effect.Effect<string, SamlApi.SamlConnectionNotFound | ServerError>;
  /** SP-initiated login: reserves the AuthnRequest id and returns the IdP redirect and the state the browser cookie must carry. */
  readonly authnRequest: (
    connectionId: string,
    input: { readonly callbackURL?: string | undefined },
  ) => Effect.Effect<
    { readonly location: string; readonly state: Redacted.Redacted<string> },
    SamlApi.SamlConnectionNotFound | Api.RateLimited | ServerError | ServerError,
    Api.AuthRequestContext
  >;
  /** The Assertion Consumer Service. `cookieState` is the value of the request cookie, if the browser sent one. */
  readonly acs: (input: {
    readonly samlResponse: string;
    readonly cookieState: string | undefined;
  }) => Effect.Effect<
    { readonly callbackURL: string; readonly session: Sessions.IssuedSession },
    | SamlApi.SamlAssertionRejected
    | Users.UserSuspended
    | HookPoint.HookAborted
    | Hooks.TwoFactorRequired
    | Api.RateLimited
    | ServerError
    | ServerError,
    Api.AuthRequestContext
  >;
  /**
   * BEH-EA-315: a Single Logout message delivered by the IdP's browser (a `LogoutRequest` to end sessions, or the
   * `LogoutResponse` to our own request); resolves to what the browser does next.
   */
  readonly slo: (
    input: SamlSlo.SloInput,
  ) => Effect.Effect<
    SamlSlo.SloOutcome,
    SamlApi.SamlLogoutRejected | Api.RateLimited | ServerError | ServerError,
    Api.AuthRequestContext
  >;
  /** BEH-EA-315: the signed-in user's own SP-initiated logout: ends their session and, when the connection has a logout endpoint, sends the IdP a `LogoutRequest`. */
  readonly logout: (
    caller: CurrentUser.Caller,
    input: { readonly callbackURL?: string | undefined },
  ) => Effect.Effect<SamlSlo.LogoutStart, ServerError | ServerError>;
  /** BEH-EA-318: the administrator's operations (the `saml.admin` group). */
  readonly admin: SamlAdmin.SamlAdminShape;
}

// ---- migrations --------------------------------------------------------------------------------

const samlMigrations: Migrations.Migrations = [
  {
    name: "create_saml_connection",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE saml_connection (
            id TEXT PRIMARY KEY,
            "organizationId" TEXT NOT NULL,
            name TEXT NOT NULL,
            "idpEntityId" TEXT NOT NULL,
            "ssoUrl" TEXT NOT NULL,
            "idpCertificates" TEXT NOT NULL,
            "createdAt" TIMESTAMPTZ NOT NULL,
            "updatedAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE saml_connection (
            id TEXT PRIMARY KEY,
            "organizationId" TEXT NOT NULL,
            name TEXT NOT NULL,
            "idpEntityId" TEXT NOT NULL,
            "ssoUrl" TEXT NOT NULL,
            "idpCertificates" TEXT NOT NULL,
            "createdAt" TEXT NOT NULL,
            "updatedAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
      yield* sql`CREATE INDEX saml_connection_organization_id ON saml_connection("organizationId")`;
    }),
  },
  {
    // BEH-EA-245: the connection-level "explicit linking policy" (default off).
    name: "add_saml_connection_trusts_email",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () =>
          sql`ALTER TABLE saml_connection ADD COLUMN "trustsEmail" BOOLEAN NOT NULL DEFAULT FALSE`,
        sqlite: () =>
          sql`ALTER TABLE saml_connection ADD COLUMN "trustsEmail" INTEGER NOT NULL DEFAULT 0`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    // The domain is the primary key: an email domain routes to exactly one connection, as a database constraint.
    name: "create_saml_connection_domain",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        CREATE TABLE saml_connection_domain (
          domain TEXT PRIMARY KEY,
          "connectionId" TEXT NOT NULL
        )`;
      yield* sql`CREATE INDEX saml_connection_domain_connection_id ON saml_connection_domain("connectionId")`;
    }),
  },
  {
    // BEH-EA-314/315/316/318: signed AuthnRequests, the IdP's logout endpoint, the metadata URL, and the role mapping (JSON).
    name: "add_saml_connection_signing_logout_roles",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () =>
          sql`ALTER TABLE saml_connection ADD COLUMN "authnRequestsSigned" BOOLEAN NOT NULL DEFAULT FALSE`,
        sqlite: () =>
          sql`ALTER TABLE saml_connection ADD COLUMN "authnRequestsSigned" INTEGER NOT NULL DEFAULT 0`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
      yield* sql`ALTER TABLE saml_connection ADD COLUMN "sloUrl" TEXT`;
      yield* sql`ALTER TABLE saml_connection ADD COLUMN "sloBinding" TEXT NOT NULL DEFAULT 'redirect'`;
      yield* sql`ALTER TABLE saml_connection ADD COLUMN "metadataUrl" TEXT`;
      yield* sql`ALTER TABLE saml_connection ADD COLUMN "roleMapping" TEXT NOT NULL DEFAULT '{"rules":[],"ceiling":["member"],"defaultRoles":[]}'`;
    }),
  },
  {
    // BEH-EA-314: the SP's own signing keys per connection; `privateKey` is the sealed `Encryption` envelope.
    name: "create_saml_sp_key",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE saml_sp_key (
            id TEXT PRIMARY KEY,
            "connectionId" TEXT NOT NULL,
            certificate TEXT NOT NULL,
            "privateKey" TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            "notBefore" TIMESTAMPTZ NOT NULL,
            "notAfter" TIMESTAMPTZ NOT NULL,
            "createdAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE saml_sp_key (
            id TEXT PRIMARY KEY,
            "connectionId" TEXT NOT NULL,
            certificate TEXT NOT NULL,
            "privateKey" TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            "notBefore" TEXT NOT NULL,
            "notAfter" TEXT NOT NULL,
            "createdAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
      yield* sql`CREATE INDEX saml_sp_key_connection_id ON saml_sp_key("connectionId")`;
    }),
  },
  {
    // BEH-EA-315: which local sessions a connection's sign-ins created, by the NameID/SessionIndex the IdP knows them by.
    name: "create_saml_session",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE saml_session (
            "sessionId" TEXT PRIMARY KEY,
            "connectionId" TEXT NOT NULL,
            "nameId" TEXT NOT NULL,
            "nameIdFormat" TEXT,
            "sessionIndex" TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE saml_session (
            "sessionId" TEXT PRIMARY KEY,
            "connectionId" TEXT NOT NULL,
            "nameId" TEXT NOT NULL,
            "nameIdFormat" TEXT,
            "sessionIndex" TEXT,
            "createdAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
      yield* sql`CREATE INDEX saml_session_identity ON saml_session("connectionId", "nameId")`;
      yield* sql`CREATE INDEX saml_session_created_at ON saml_session("createdAt")`;
    }),
  },
  {
    // Plan 10 item 7 (BEH-EA-317): a domain belongs to one organization across protocols. The stored SAML domains are
    // claimed in `@awthaq/organization`'s `organization_domain_claim` (created by its own, earlier migration). If an
    // organization already claims a domain this table gives to another one (an OIDC connection of organization A and
    // a SAML connection of organization B), the migration FAILS naming the domains: which side keeps the domain is
    // the operator's call, so release one before upgrading.
    name: "claim_saml_connection_domains",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clashes = yield* sql<{ readonly domain: string }>`
        SELECT DISTINCT d.domain AS domain
        FROM saml_connection_domain d
        JOIN saml_connection c ON c.id = d."connectionId"
        JOIN organization_domain_claim x ON x.domain = d.domain AND x."organizationId" <> c."organizationId"
        UNION
        SELECT DISTINCT d.domain AS domain
        FROM saml_connection_domain d
        JOIN saml_connection c ON c.id = d."connectionId"
        JOIN saml_connection_domain d2 ON d2.domain = d.domain
        JOIN saml_connection c2 ON c2.id = d2."connectionId" AND c2."organizationId" <> c."organizationId"`;
      if (clashes.length > 0) {
        return yield* Defects.invariantViolation(
          "saml.domainClaimClash",
          `awthaq/saml: these email domains are claimed by two organizations (one over OIDC and one over SAML): ${clashes.map((row) => row.domain).join(", ")}. A domain belongs to one organization (BEH-EA-317); remove the claim from one side, then migrate again`,
        );
      }
      yield* sql`INSERT INTO organization_domain_claim (domain, "connectionId", protocol, "organizationId") SELECT d.domain, d."connectionId", 'saml', c."organizationId" FROM saml_connection_domain d JOIN saml_connection c ON c.id = d."connectionId"`;
      yield* sql`INSERT INTO organization_domain_owner (domain, "organizationId") SELECT DISTINCT x.domain, x."organizationId" FROM organization_domain_claim x WHERE NOT EXISTS (SELECT 1 FROM organization_domain_owner o WHERE o.domain = x.domain)`;
    }),
  },
  // DOM-03 (BEH-EA-317): the claims become the only index of SAML email domains. Re-claim every stored domain (an
  // idempotent re-backfill), then compare exact tuples both ways: this FAILS rather than lose or invent a route, and
  // the operator decides which side is right (CONTEXT). Only then is the table dropped. One transaction: a failure
  // leaves the table and inserts nothing. `dependsOn` Organization runs the organization's own drop first.
  {
    name: "drop_saml_connection_domain",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      // SQLite needs `WHERE true` before `ON CONFLICT` in an `INSERT ... SELECT`; a target-less `DO NOTHING` also
      // skips a clash, which the verification below catches.
      yield* sql`INSERT INTO organization_domain_claim (domain, "connectionId", protocol, "organizationId") SELECT d.domain, d."connectionId", 'saml', c."organizationId" FROM saml_connection_domain d JOIN saml_connection c ON c.id = d."connectionId" WHERE true ON CONFLICT DO NOTHING`;
      yield* sql`INSERT INTO organization_domain_owner (domain, "organizationId") SELECT DISTINCT d.domain, c."organizationId" FROM saml_connection_domain d JOIN saml_connection c ON c.id = d."connectionId" WHERE true ON CONFLICT DO NOTHING`;
      const missing = yield* sql<{
        readonly domain: string;
        readonly connectionId: string;
      }>`SELECT d.domain AS domain, d."connectionId" AS "connectionId" FROM saml_connection_domain d JOIN saml_connection c ON c.id = d."connectionId" WHERE NOT EXISTS (SELECT 1 FROM organization_domain_claim x WHERE x.domain = d.domain AND x."connectionId" = d."connectionId" AND x.protocol = 'saml' AND x."organizationId" = c."organizationId") OR NOT EXISTS (SELECT 1 FROM organization_domain_owner o WHERE o.domain = d.domain AND o."organizationId" = c."organizationId")`;
      const extra = yield* sql<{
        readonly domain: string;
        readonly connectionId: string;
        readonly live: string | null;
      }>`SELECT x.domain AS domain, x."connectionId" AS "connectionId", k.id AS live FROM organization_domain_claim x LEFT JOIN saml_connection k ON k.id = x."connectionId" WHERE x.protocol = 'saml' AND NOT EXISTS (SELECT 1 FROM saml_connection_domain d JOIN saml_connection c ON c.id = d."connectionId" WHERE d.domain = x.domain AND d."connectionId" = x."connectionId" AND c."organizationId" = x."organizationId")`;
      if (missing.length > 0 || extra.length > 0) {
        // Sorted here by code unit, never by SQL `ORDER BY` (BASE-06: collation differs per database).
        const offenders = [
          ...missing.map((row) => ({ ...row, what: "no claim" })),
          ...extra.map((row) => ({
            domain: row.domain,
            connectionId: row.connectionId,
            // An orphan claim (its connection row is gone) routes nowhere, so dropping the table changes no route for it.
            what:
              row.live === null
                ? "claim whose connection is gone"
                : "claim without a stored domain",
          })),
        ]
          .toSorted((a, b) => {
            const left = [a.domain, a.connectionId, a.what];
            const right = [b.domain, b.connectionId, b.what];
            for (const [i, part] of left.entries()) {
              const other = right[i] as string;
              if (part !== other) return part < other ? -1 : 1;
            }
            return 0;
          })
          .map((row) => `${row.domain} -> ${row.connectionId} (${row.what})`);
        return yield* Defects.invariantViolation(
          "saml.domainRouteMismatch",
          `awthaq/saml: saml_connection_domain and the claims disagree (BEH-EA-317): ${offenders.join("; ")}. "no claim" and "claim without a stored domain" would change a SAML email route if the table were dropped; "claim whose connection is gone" routes nowhere. Nothing was changed. Fix the claims or the connection's domains so both agree, then migrate again (delete a claim whose connection is gone, and its organization_domain_owner row once no claim is left for the domain). Run this migration before the new code serves writes`,
        );
      }
      yield* sql`DROP TABLE saml_connection_domain`;
    }),
  },
];

// ---- pieces ------------------------------------------------------------------------------------------

/** A `callbackURL` is a relative path or an origin the deployment trusts; anything else is the default (BEH-EA-128's rule, as OAuth applies it). */
const resolveCallbackURL = (
  raw: string | undefined,
  settings: SamlConfig.SamlConfigShape,
): string => {
  if (raw === undefined) return settings.defaultCallbackURL;
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\")) return raw;
  const parsed = URL.parse(raw);
  return parsed !== null &&
    (parsed.protocol === "https:" || parsed.protocol === "http:") &&
    settings.trustedOrigins.includes(parsed.origin)
    ? raw
    : settings.defaultCallbackURL;
};

/** First present attribute (by any of `names`, case-insensitively), first value. */
const attributeOf = (
  assertion: SignedAssertion,
  names: ReadonlyArray<string>,
): string | undefined => {
  const wanted = names.map((name) => name.toLowerCase());
  for (const [name, values] of Object.entries(assertion.attributes)) {
    if (!wanted.includes(name.toLowerCase())) continue;
    const value = values.find((candidate) => candidate !== "");
    if (value !== undefined) return value;
  }
  return undefined;
};

const EMAIL_ATTRIBUTES = [
  "email",
  "mail",
  "emailaddress",
  "urn:oid:0.9.2342.19200300.100.1.3",
  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
];
const NAME_ATTRIBUTES = [
  "displayname",
  "name",
  "cn",
  "urn:oid:2.16.840.1.113730.3.1.241",
  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name",
];
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const emailOf = (assertion: SignedAssertion): string | undefined => {
  const attribute = attributeOf(assertion, EMAIL_ATTRIBUTES);
  if (attribute !== undefined && EMAIL_SHAPE.test(attribute)) return attribute.toLowerCase();
  return assertion.nameId.format === "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress" &&
    EMAIL_SHAPE.test(assertion.nameId.value)
    ? assertion.nameId.value.toLowerCase()
    : undefined;
};

/** The request cookie: same attributes when set and when cleared, or a conforming browser will not match it. The POST from the IdP is cross-site, so `SameSite=None`. */
const requestCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "none",
  path: "/",
} as const;

const expireRequestCookie = HttpEffect.appendPreResponseHandler((_request, response) =>
  HttpServerResponse.expireCookie(response, REQUEST_COOKIE, requestCookieOptions).pipe(
    Effect.orDie,
  ),
);

const noReferrer = HttpEffect.appendPreResponseHandler((_request, response) =>
  Effect.succeed(HttpServerResponse.setHeader(response, "referrer-policy", "no-referrer")),
);

// ---- handlers ----------------------------------------------------------------------------------------

export const SamlHandlers = HttpApiBuilder.group(
  SamlApi.SamlApi,
  "saml",
  Effect.fnUntraced(function* (handlers) {
    const saml = yield* Saml;
    const settings = yield* yield* Tenant.inForce(SamlConfig.SamlConfigScoped);
    // ADR-EA-047: no handler reads the address or the user agent; the group's request context carries them.
    return handlers.handleAll({
      metadata: Effect.fnUntraced(function* ({ query }: { query: SamlApi.ConnectionQuery }) {
        return yield* saml.metadata(query.connection);
      }),

      login: Effect.fnUntraced(function* ({ query }: { query: SamlApi.LoginQuery }) {
        yield* noReferrer;
        const started = yield* saml.authnRequest(query.connection, {
          callbackURL: query.callbackURL,
        });
        return yield* HttpServerResponse.setCookie(
          HttpServerResponse.redirect(started.location),
          REQUEST_COOKIE,
          Redacted.value(started.state),
          { ...requestCookieOptions, maxAge: settings.requestTtl },
        ).pipe(Effect.orDie);
      }),

      acs: Effect.fnUntraced(function* ({
        payload,
        request,
      }: {
        payload: SamlApi.AcsPayload;
        request: HttpServerRequest.HttpServerRequest;
      }) {
        yield* noReferrer;
        // The request state is single-use: every ACS response, success or failure, clears it.
        yield* expireRequestCookie;
        const outcome = yield* saml.acs({
          samlResponse: payload.SAMLResponse,
          cookieState: request.cookies[REQUEST_COOKIE],
        });
        // BEH-EA-353 / PV-016: the IdP's POST is cross-site, so under a Strict session cookie the landing goes
        // through the same-site interstitial (`SessionDelivery.land`); the session cookie rides it (ADR-EA-045, `Mints`).
        return yield* SessionDelivery.land(outcome.callbackURL, outcome.session);
      }),

      slo: Effect.fnUntraced(function* ({
        params,
        query,
        request,
      }: {
        params: SamlApi.SloParams;
        query: SamlApi.SloQuery;
        request: HttpServerRequest.HttpServerRequest;
      }) {
        yield* noReferrer;
        // The signature covers the RAW query the IdP sent; the handler hands it on untouched.
        const questionMark = request.url.indexOf("?");
        const outcome = yield* saml.slo({
          connectionId: params.connection,
          binding: "redirect",
          rawQuery: questionMark < 0 ? undefined : request.url.slice(questionMark + 1),
          samlRequest: query.SAMLRequest,
          samlResponse: query.SAMLResponse,
          relayState: query.RelayState,
          cookieState: request.cookies[LOGOUT_COOKIE],
        });
        return yield* respondToBrowser(outcome);
      }),

      sloPost: Effect.fnUntraced(function* ({
        params,
        payload,
        request,
      }: {
        params: SamlApi.SloParams;
        payload: SamlApi.SloPayload;
        request: HttpServerRequest.HttpServerRequest;
      }) {
        yield* noReferrer;
        const outcome = yield* saml.slo({
          connectionId: params.connection,
          binding: "post",
          rawQuery: undefined,
          samlRequest: payload.SAMLRequest,
          samlResponse: payload.SAMLResponse,
          relayState: payload.RelayState,
          cookieState: request.cookies[LOGOUT_COOKIE],
        });
        return yield* respondToBrowser(outcome);
      }),
    });
  }),
);

/** The logout state is single-use: every response at the logout endpoint clears the cookie, and a page that carries a form must not be cached. */
const expireLogoutCookie = HttpEffect.appendPreResponseHandler((_request, response) =>
  HttpServerResponse.expireCookie(response, LOGOUT_COOKIE, requestCookieOptions).pipe(Effect.orDie),
);

const respondToBrowser = Effect.fnUntraced(function* (outcome: SamlSlo.SloOutcome) {
  yield* expireLogoutCookie;
  switch (outcome._tag) {
    case "redirect":
      return HttpServerResponse.redirect(outcome.location);
    case "done":
      return HttpServerResponse.redirect(outcome.callbackURL);
    case "postForm":
      return HttpServerResponse.text(outcome.html, {
        contentType: "text/html; charset=utf-8",
      }).pipe(HttpServerResponse.setHeader("cache-control", "no-store"));
  }
});

/** BEH-EA-315: the signed-in user's own logout (`saml.account`). */
export const SamlAccountHandlers = HttpApiBuilder.group(
  SamlApi.SamlApi,
  "saml.account",
  Effect.fnUntraced(function* (handlers) {
    const saml = yield* Saml;
    const settings = yield* yield* Tenant.inForce(SamlConfig.SamlConfigScoped);
    return handlers.handleAll({
      logout: Effect.fnUntraced(function* ({ payload }: { payload: SamlApi.LogoutPayload }) {
        yield* noReferrer;
        const caller = yield* CurrentUser.current;
        const started = yield* saml.logout(caller, { callbackURL: payload.callbackURL });
        // The caller's own session ended (`SessionLifecycle.Ends`), so its cookie is expired and a bearer
        // client told so, whatever the IdP does next.
        yield* SessionDelivery.end;
        if (started._tag === "local") return HttpServerResponse.redirect(started.callbackURL);
        const response =
          started._tag === "redirect"
            ? HttpServerResponse.redirect(started.location)
            : HttpServerResponse.text(started.html, {
                contentType: "text/html; charset=utf-8",
              }).pipe(HttpServerResponse.setHeader("cache-control", "no-store"));
        // The IdP's LogoutResponse comes back cross-site (POST), so the state cookie is `SameSite=None`.
        return yield* HttpServerResponse.setCookie(
          response,
          LOGOUT_COOKIE,
          Redacted.value(started.state),
          { ...requestCookieOptions, maxAge: settings.requestTtl },
        ).pipe(Effect.orDie);
      }),
    });
  }),
);

/** BEH-EA-318: the administrator's group (`saml.admin`): admin tier by its id, fail-closed by `canManageSaml`. */
export const SamlAdminHandlers = HttpApiBuilder.group(
  SamlApi.SamlApi,
  "saml.admin",
  Effect.fnUntraced(function* (handlers) {
    const saml = yield* Saml;
    const admin = saml.admin;
    return handlers.handleAll({
      createConnection: Effect.fnUntraced(function* ({
        payload,
      }: {
        payload: SamlApi.CreateConnectionPayload;
      }) {
        return yield* admin.createConnection(yield* CurrentUser.current, payload);
      }),
      listConnections: Effect.fnUntraced(function* ({
        query,
      }: {
        query: SamlApi.ListConnectionsQuery;
      }) {
        return yield* admin.listConnections(yield* CurrentUser.current, query.organizationId);
      }),
      getConnection: Effect.fnUntraced(function* ({
        params,
      }: {
        params: SamlApi.ConnectionIdParams;
      }) {
        return yield* admin.getConnection(yield* CurrentUser.current, params.connectionId);
      }),
      updateConnection: Effect.fnUntraced(function* ({
        params,
        payload,
      }: {
        params: SamlApi.ConnectionIdParams;
        payload: SamlApi.UpdateConnectionPayload;
      }) {
        return yield* admin.updateConnection(
          yield* CurrentUser.current,
          params.connectionId,
          payload,
        );
      }),
      deleteConnection: Effect.fnUntraced(function* ({
        params,
      }: {
        params: SamlApi.ConnectionIdParams;
      }) {
        yield* admin.deleteConnection(yield* CurrentUser.current, params.connectionId);
      }),
      refreshMetadata: Effect.fnUntraced(function* ({
        params,
      }: {
        params: SamlApi.ConnectionIdParams;
      }) {
        return yield* admin.refreshMetadata(yield* CurrentUser.current, params.connectionId);
      }),
      rotateSigningKey: Effect.fnUntraced(function* ({
        params,
        payload,
      }: {
        params: SamlApi.ConnectionIdParams;
        payload: SamlApi.SigningKeyPayload;
      }) {
        return yield* admin.rotateSigningKey(
          yield* CurrentUser.current,
          params.connectionId,
          payload,
        );
      }),
      listSigningKeys: Effect.fnUntraced(function* ({
        params,
      }: {
        params: SamlApi.ConnectionIdParams;
      }) {
        return yield* admin.listSigningKeys(yield* CurrentUser.current, params.connectionId);
      }),
    });
  }),
);

// ---- rate limits --------------------------------------------------------------------------------------

/**
 * BEH-EA-105/107/111: the rules `Saml` enforces, declared once (they used to be enforced without being
 * declared or registered). The static `rateLimits` listing is derived from this table at the default numbers
 * (`SamlConfig.rateLimits`/`adminRate` tune them at build). `login`, `acs` and `slo` are per source address
 * on the unauthenticated endpoints (`slo` covers `slo` and `sloPost`); `admin` is per administrator, past the
 * `canManageSaml` gate, and a group-wide rule: the breach event reports the admin action as its endpoint.
 */
const rules = {
  login: RateLimits.rule({
    group: "saml",
    endpoint: "login",
    key: RateLimits.Key.ip,
    ...SamlConfig.defaultRateLimits.login,
  }),
  acs: RateLimits.rule({
    group: "saml",
    endpoint: "acs",
    key: RateLimits.Key.ip,
    ...SamlConfig.defaultRateLimits.acs,
  }),
  slo: RateLimits.rule({
    group: "saml",
    endpoint: "slo",
    key: RateLimits.Key.ip,
    ...SamlConfig.defaultRateLimits.slo,
  }),
  admin: RateLimits.rule({
    group: "saml.admin",
    endpoint: "*",
    key: RateLimits.Key.user,
    ...SamlConfig.defaultAdminRate,
  }),
};

// ---- the sign-in continuation ----------------------------------------------------------------------

/** What an ACS sign-in owes once its session exists (ADR-EA-038); JSON, because a second factor may hold it for minutes. */
const SamlContinuationPayload = Schema.Struct({
  connectionId: Schema.String,
  nameId: Schema.String,
  nameIdFormat: Schema.optionalKey(Schema.String),
  sessionIndex: Schema.optionalKey(Schema.String),
  /** The roles the connection's rules mapped from the assertion; absent when no rule matched (BEH-EA-316). */
  roles: Schema.optionalKey(Schema.Array(Schema.String)),
});

// ---- the plugin --------------------------------------------------------------------------------------

/**
 * Plan 04 (F7): an organization's deletion removes its SAML connections with their domains, SP keys and
 * Single Logout session rows, in the deletion's own transaction. Without it those rows outlived the
 * organization. The email domains the connections claimed are freed by the organization's own contribution
 * at order -1, so this one removes rows only.
 */
export const samlOrganizationDeletion = OrganizationDeletion.contribute({
  id: "saml",
  make: Effect.gen(function* () {
    const records = yield* SamlRecords.SamlRecords;
    return {
      inTransaction: (organizationId: string) =>
        Effect.flatMap(records.listByOrganization(organizationId), (connections) =>
          Effect.forEach(
            connections,
            (connection) =>
              records
                .remove(organizationId, connection.id)
                // Removed meanwhile: the goal state holds.
                .pipe(Effect.catchTag("SamlRecordNotFound", () => Effect.void)),
            { discard: true },
          ),
        ),
    };
  }),
});

/**
 * Plan 10 item 6: the session-record sweep is a retention contribution, not a side effect of a
 * sign-in (ADR-EA-031 Decision 6). `Retention.sweep` (or `Retention.layerScheduled`) ages out the
 * rows older than `sessionRecordRetention`; the ACS no longer prunes.
 */
export const samlSessionRetention = Retention.contribute({
  id: "saml.sessions",
  make: Effect.gen(function* () {
    const records = yield* SamlRecords.SamlRecords;
    const settings = yield* yield* Tenant.inForce(SamlConfig.SamlConfigScoped);
    return (now: DateTime.Utc) =>
      records.pruneSessions(
        sweepGrant,
        DateTime.subtractDuration(now, settings.sessionRecordRetention),
      );
  }),
});

/** Named so the class's inferred `records` type can be emitted (TS2883 needs the `Encryption` namespace in scope). */
export type RecordsEncryption = Encryption.Encryption;

/** Named so the plugin layer's inferred type can be emitted (TS2883 needs the `OrganizationConnectionLifecycle` namespace in scope). */
export type ConnectionLifecycle = OrganizationConnectionLifecycle.OrganizationConnectionLifecycle;

export class Saml extends AuthPlugin.Service<Saml, SamlShape>()("saml", {
  apiVersion: 1,
  contract: SamlApi.SamlApi,
  // PV-241: the typed rule table; the static `rateLimits` listing is derived from it.
  rateLimitRules: rules,
  tables: {
    saml_connection: AuthPlugin.Table.keyed("organizationId"),
    saml_sp_key: AuthPlugin.Table.derived("saml_connection", "connectionId"),
    saml_session: AuthPlugin.Table.derived("saml_connection", "connectionId"),
  },
  // Plan 17: the sealed SP private key, declared beside the records that seal it.
  sealedColumns: [SamlRecords.privateKeyColumn],
  migrations: samlMigrations,
  // ADR-EA-049: the events this plugin publishes (`SamlAdmin`, `SamlSlo`), defined in `SamlEvents.ts`.
  events: SamlEvents.events,
  // Plan 08 (BEH-EA-T4): the connection/key/session store, memory and SQL, matched.
  records: SamlRecords.records,
}) {
  static readonly layer = AuthPlugin.layer(Saml, {
    ports: [RateLimiter.RateLimiter, SqlTransaction.SqlTransaction, XmlSignature.XmlSignature],
    dependsOn: [Organization.Organization],
    contributes: Layer.mergeAll(samlOrganizationDeletion, samlSessionRetention),
    handlers: Layer.mergeAll(SamlHandlers, SamlAccountHandlers, SamlAdminHandlers),
    make: Effect.gen(function* () {
      const sessions = yield* Sessions.Sessions;
      const verification = yield* Verification.Verification;
      const events = yield* AuthEvents.AuthEvents;
      const records = yield* SamlRecords.SamlRecords;
      const lifecycle = yield* OrganizationConnectionLifecycle.OrganizationConnectionLifecycle;
      const directory = yield* OrganizationDirectory.OrganizationDirectory;
      const liveGate = yield* OrganizationLiveGate.OrganizationLiveGate;
      // ADR-EA-040: the role mapping goes through the exposed members module, bounded by the connection's ceiling.
      const memberSystem = yield* OrganizationMembers.OrganizationMembers;
      const authority = yield* OrganizationAuthority.OrganizationAuthority;
      const spKeys = yield* SamlSpKeys.SamlSpKeys;
      const xmlSignature = yield* XmlSignature.XmlSignature;
      const random = yield* SecureRandom.SecureRandom;
      const hasher = yield* Digest.Digest;
      const settings = yield* yield* Tenant.inForce(SamlConfig.SamlConfigScoped);
      const federation = yield* FederatedIdentity.make;
      const completion = yield* SignIn.make;

      const acsUrl = SamlConfig.acsUrl(settings);
      // The configured numbers tune the declared defaults (`sso` belongs to the `Sso` plugin's own budget).
      const limits = yield* RateLimits.budget(Saml, {
        tune: Effect.succeed({
          login: settings.rateLimits.login,
          acs: settings.rateLimits.acs,
          slo: settings.rateLimits.slo,
          admin: settings.adminRate,
        }),
      });
      const admin = yield* SamlAdmin.makeAdmin((adminId, action) =>
        limits.spend("admin", { userId: adminId }, { endpoint: action }),
      );

      /** A connection that exists AND whose organization exists and is not suspended (BEH-EA-237); anything else is `None`. */
      const usableConnection = (connectionId: string) =>
        records.findById(SamlSlo.protocolGrant, connectionId).pipe(
          Effect.flatMap(
            Option.match({
              onNone: () => Effect.succeedNone,
              onSome: (connection) =>
                directory
                  .findActive(connection.organizationId)
                  .pipe(
                    Effect.map((organization) =>
                      Option.isSome(organization)
                        ? Option.some(connection)
                        : Option.none<SamlRecords.ConnectionRecord>(),
                    ),
                  ),
            }),
          ),
        );

      const metadata: SamlShape["metadata"] = Effect.fnUntraced(function* (connectionId) {
        const connection = yield* usableConnection(connectionId);
        if (Option.isNone(connection))
          return yield* Effect.fail(new SamlApi.SamlConnectionNotFound());
        return spMetadataXml({
          entityId: settings.spEntityId(connection.value.id),
          acsUrl,
          authnRequestsSigned: connection.value.authnRequestsSigned,
          certificates: yield* spKeys.certificates(connection.value.id),
          sloUrl: Option.isSome(connection.value.sloUrl)
            ? SamlConfig.sloUrl(settings, connection.value.id)
            : undefined,
        });
      });

      const authnRequest: SamlShape["authnRequest"] = Effect.fnUntraced(
        function* (connectionId, input) {
          yield* limits.spend("login", {});
          const connection = yield* usableConnection(connectionId);
          if (Option.isNone(connection))
            return yield* Effect.fail(new SamlApi.SamlConnectionNotFound());
          const uuid = yield* random.uuidV7();
          // The AuthnRequest id is an NCName: a letter or underscore first.
          const requestId = `_${uuid}`;
          const identifier = VerificationLink.identifierOf(REQUEST.name, uuid);
          const { value } = yield* verification.issue({
            identifier,
            ttl: settings.requestTtl,
            payload: {
              connectionId,
              requestId,
              callbackURL: resolveCallbackURL(input.callbackURL, settings),
            },
          });
          const now = yield* DateTime.now;
          // BEH-EA-314: a connection that signs its requests never sends one unsigned. No usable key is a defect (the store
          // guarantees one exists, so this means every key has expired or cannot be opened), not a silent downgrade.
          const signing = connection.value.authnRequestsSigned
            ? yield* spKeys.signingKey(connectionId)
            : Option.none();
          if (connection.value.authnRequestsSigned && Option.isNone(signing)) {
            return yield* Defects.invariantViolation(
              "saml.signingKeyUsable",
              `awthaq/saml: connection ${connectionId} signs its AuthnRequests but has no usable signing key`,
            );
          }
          const location = redirectUrl({
            endpoint: connection.value.ssoUrl,
            kind: "SAMLRequest",
            xml: authnRequestXml({
              id: requestId,
              issueInstant: now,
              destination: connection.value.ssoUrl,
              acsUrl,
              issuer: settings.spEntityId(connectionId),
            }),
            signWith: Option.isSome(signing)
              ? Redacted.value(signing.value.privateKeyPem)
              : undefined,
          });
          // The cookie carries `<identifier>.<secret>`: the browser proves it is the one that started this login.
          return {
            location,
            state: VerificationLink.encode({ purpose: REQUEST.name, publicId: uuid, value }),
          };
        },
      );

      // ---- the ACS chain -------------------------------------------------------------------------------

      /** Steps 1-3: the state cookie, the size cap, and the single-consume request. */
      const consumeRequest = Effect.fnUntraced(function* (cookieState: string | undefined) {
        // Unsolicited (IdP-initiated) responses, and any browser that did not start this login, stop here.
        if (cookieState === undefined)
          return yield* Effect.fail(new AssertionInvalid({ reason: "noRequestState" }));
        const decoded = VerificationLink.decode(cookieState, REQUEST);
        if (Option.isNone(decoded)) {
          return yield* Effect.fail(new AssertionInvalid({ reason: "requestStateMalformed" }));
        }
        // ADR-EA-039: burn-first on purpose (BEH-EA-244: the ACS consumes the request state exactly once;
        // the assertion id is reserved separately, so giving the request back would not let a response be reused).
        const consumed = yield* verification
          .consume(decoded.value.identifier, decoded.value.value)
          .pipe(
            Effect.catchTag("Verification/TokenConsumed", () =>
              Effect.fail(new AssertionInvalid({ reason: "requestUnknownOrConsumed" })),
            ),
          );
        const payload = decodeRequestPayload(consumed.payload);
        if (Option.isNone(payload))
          return yield* Effect.fail(new AssertionInvalid({ reason: "requestPayloadInvalid" }));
        return payload.value;
      });

      /** BEH-EA-238: the response is capped before base64 is decoded and before any XML parser sees it. */
      const decodeResponse = Effect.fnUntraced(function* (samlResponse: string) {
        const compact = samlResponse.replace(/\s+/g, "");
        // Base64 inflates by 4/3: a longer string cannot decode to a permitted size.
        if (compact.length > Math.ceil((settings.maxResponseBytes * 4) / 3) + 4) {
          return yield* Effect.fail(new AssertionInvalid({ reason: "tooLarge" }));
        }
        const bytes = Base64.decode(compact);
        if (Result.isFailure(bytes))
          return yield* Effect.fail(new AssertionInvalid({ reason: "notBase64" }));
        if (bytes.success.length > settings.maxResponseBytes) {
          return yield* Effect.fail(new AssertionInvalid({ reason: "tooLarge" }));
        }
        return yield* Effect.try({
          try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes.success),
          catch: () => new AssertionInvalid({ reason: "notUtf8" }),
        });
      });

      /** Steps 4-6: signature, the signed data, the checks, and the one-time assertion id. */
      const verifyResponse = Effect.fnUntraced(function* (
        xml: string,
        connection: SamlRecords.ConnectionRecord,
        requestId: string,
      ) {
        const verified = yield* xmlSignature
          .verify({
            xml,
            trust: trustSetOf(connection),
            policy: {
              maxBytes: settings.maxResponseBytes,
              signedElements: [
                { namespace: "urn:oasis:names:tc:SAML:2.0:assertion", localName: "Assertion" },
                { namespace: "urn:oasis:names:tc:SAML:2.0:protocol", localName: "Response" },
              ],
              exactlyOne: [
                { namespace: "urn:oasis:names:tc:SAML:2.0:assertion", localName: "Assertion" },
              ],
              forbidden: [
                {
                  namespace: "urn:oasis:names:tc:SAML:2.0:assertion",
                  localName: "EncryptedAssertion",
                },
              ],
            },
          })
          .pipe(
            Effect.mapError(
              (error) => new AssertionInvalid({ reason: `signature:${error.reason}` }),
            ),
          );
        const assertion = yield* readAssertion(verified.signedXml);
        const now = yield* DateTime.now;
        yield* validateAssertion(assertion, {
          idpEntityId: connection.idpEntityId,
          spEntityId: settings.spEntityId(connection.id),
          acsUrl,
          inResponseTo: requestId,
          now,
          skewMillis: Duration.toMillis(settings.clockSkew),
        });
        // A Response that was NOT signed still carries a Destination; when it is there it may only tighten (BEH-EA-242).
        if (verified.signedElement.localName === "Assertion") {
          const outer = yield* SafeXml.parse(xml, settings.maxResponseBytes).pipe(
            Effect.mapError(() => new AssertionInvalid({ reason: "unsignedResponseUnreadable" })),
          );
          const destination = SafeXml.attribute(outer, "Destination");
          if (destination !== undefined && destination !== acsUrl) {
            return yield* Effect.fail(new AssertionInvalid({ reason: "destinationMismatch" }));
          }
        }
        // One-time assertion id: kept until the assertion could no longer pass the time window anyway.
        const digest = Hmac.toHex(
          yield* hasher.digest(
            Digest.sha256,
            new TextEncoder().encode(`${connection.idpEntityId}|${assertion.id}`),
          ),
        );
        const remaining = Math.max(
          0,
          DateTime.toEpochMillis(assertion.notOnOrAfter ?? now) - DateTime.toEpochMillis(now),
        );
        const fresh = yield* verification.reserve({
          identifier: `${ASSERTION_PREFIX}${digest}`,
          ttl: Duration.millis(remaining + Duration.toMillis(settings.clockSkew) + 60_000),
        });
        if (!fresh || assertion.id === "")
          return yield* Effect.fail(new AssertionInvalid({ reason: "assertionReplayed" }));
        return assertion;
      });

      /**
       * BEH-EA-316: the roles the connection's rules mapped from the assertion's attributes, applied to the
       * organization's membership under the connection's ceiling (`canGrant`, RRM-001). A mapping that cannot be
       * applied (a role that no longer exists, a member who out-privileges the connection, the last owner, a
       * membership limit) is logged and skipped: the identity provider proved who the user is, and that is still
       * true; what it may confer is bounded, never a reason to lock them out.
       */
      const applyRoles = (
        connection: SamlRecords.ConnectionRecord,
        roles: ReadonlyArray<string>,
        userId: Users.UserId,
      ) =>
        authority.ceilingOf(connection.organizationId, connection.roleMapping.ceiling).pipe(
          Effect.flatMap((bound) =>
            memberSystem.setRoles(OrganizationActor.identityProvider(connection.id), {
              organizationId: connection.organizationId,
              userId,
              roles,
              bound,
              ifAbsent: "add",
            }),
          ),
          Effect.asVoid,
          Effect.catch((error) =>
            Effect.logWarning("awthaq/saml: role mapping not applied", {
              connectionId: connection.id,
              reason: error._tag,
            }),
          ),
        );

      /**
       * ADR-EA-038: what this connection's sign-in owes once its session exists, whichever request mints
       * that session: role mapping (BEH-EA-316) and the Single Logout record (BEH-EA-315). It runs from
       * `SignIn.issue` in the connection's tenant, so a sign-in finished by a second factor
       * (`/two-factor/verify`) is recorded and role-mapped exactly like one the ACS finishes itself.
       * Role mapping is applied only to a fully authenticated sign-in, still before the session
       * reaches the client.
       */
      const continuation = SignIn.continuation({
        id: "saml",
        kind: "saml.acs",
        payload: SamlContinuationPayload,
        make: Effect.succeed(
          (payload: typeof SamlContinuationPayload.Type, context: SignIn.ContinuationContext) =>
            Effect.gen(function* () {
              const connection = yield* usableConnection(payload.connectionId);
              if (payload.roles !== undefined && Option.isSome(connection)) {
                yield* applyRoles(connection.value, payload.roles, context.userId);
              }
              // D-13: a gone or suspended organization, or a gone connection, skips the record; the sign-in still succeeds, as role mapping does.
              if (Option.isSome(connection)) {
                // BEH-EA-315: remember which identity the IdP knows this session by, so a Single Logout can find it again.
                yield* liveGate
                  .child(connection.value.organizationId)(
                    records.saveSession({
                      sessionId: context.sessionId,
                      connectionId: payload.connectionId,
                      nameId: payload.nameId,
                      nameIdFormat: payload.nameIdFormat,
                      sessionIndex: payload.sessionIndex,
                    }),
                  )
                  .pipe(
                    Effect.catchTag("OrganizationLiveGate/Gone", () => Effect.void),
                    Effect.catchTag("SqlError", StoreFailure.storeUnavailable("Saml.saveSession")),
                  );
              }
            }),
        ),
      });
      yield* continuation.register;

      /** Step 7: the account, the sign-in gate, the hooks and the session. Runs as the connection's tenant. */
      const signIn = Effect.fnUntraced(function* (
        connection: SamlRecords.ConnectionRecord,
        assertion: SignedAssertion,
      ) {
        const providerId = providerIdOf(connection.organizationId, connection.id);
        // BEH-EA-245: trust is never widened or defaulted on an outage; a failed read fails the sign-in (StoreUnavailable).
        const trusted = connection.trustsEmail ? yield* lifecycle.domainsOf(connection.id) : [];
        // ADR-EA-043: which local user is this NameID is core's `FederatedIdentity` (the anchor, a trusted email
        // match within the connection's claimed domains, or a sign-up through `SignUp`); a lost race signs in
        // as the user the winner linked. Both refusals stay the uniform rejection.
        const resolved = yield* federation
          .resolve(
            {
              providerId,
              subject: assertion.nameId.value,
              issuer: Option.some(connection.idpEntityId),
              // A signed assertion has no per-claim verified flag: the IdP's directory is speaking, and whether
              // that directory is believed is the connection's `trustsEmail` verdict.
              email: Option.map(Option.fromNullishOr(emailOf(assertion)), (address) => ({
                address,
                verified: true,
              })),
              name: Option.fromNullishOr(attributeOf(assertion, NAME_ATTRIBUTES)),
              image: Option.none(),
              tokens: Option.none(),
            },
            emailTrustOf(connection, trusted),
          )
          .pipe(
            Effect.catchTags({
              // BEH-EA-245: never linked by email alone; the reason is logged, not revealed.
              "FederatedIdentity/EmailInUse": () =>
                Effect.fail(new AssertionInvalid({ reason: "emailInUse" })),
              "FederatedIdentity/Contended": () =>
                Effect.fail(new AssertionInvalid({ reason: "identityContended" })),
            }),
          );
        const targetUserId = resolved.userId;

        // ADR-EA-038: the IdP proved the identity, so core's sign-in takes over (gate, veto, MFA divert, session,
        // announcement). The role mapping and the Single Logout record ride as a continuation, so they also
        // apply when a second factor finishes the sign-in.
        const roles = SamlRoleMapping.rolesFor(connection.roleMapping, assertion);
        return yield* completion
          .complete({
            userId: targetUserId,
            strategy: providerId,
            amr: ["fed"],
            continuation: yield* continuation.of({
              connectionId: connection.id,
              nameId: assertion.nameId.value,
              ...(assertion.nameId.format === undefined
                ? {}
                : { nameIdFormat: assertion.nameId.format }),
              ...(assertion.sessionIndex === undefined
                ? {}
                : { sessionIndex: assertion.sessionIndex }),
              ...(roles === undefined ? {} : { roles }),
            }),
          })
          .pipe(
            // An erasure can run between the IdP's proof and here: the uniform rejection, not a server error.
            Effect.catchTag("SignIn/UserGone", () =>
              Effect.fail(new AssertionInvalid({ reason: "accountMissing" })),
            ),
          );
      });

      const acs: SamlShape["acs"] = Effect.fnUntraced(function* (input) {
        yield* limits.spend("acs", {});
        // Which connection the attempt was for, once known, so the audit event can name it.
        let strategy = "saml";
        const reject = (reason: string) =>
          Effect.all(
            [
              Effect.logWarning("awthaq/saml: assertion rejected", { reason }),
              completion.failed({ strategy, reason: "assertionInvalid" }),
            ],
            { discard: true },
          ).pipe(Effect.andThen(Effect.fail(new SamlApi.SamlAssertionRejected())));

        const chain = Effect.gen(function* () {
          const request = yield* consumeRequest(input.cookieState);
          const xml = yield* decodeResponse(input.samlResponse);
          const connection = yield* usableConnection(request.connectionId);
          if (Option.isNone(connection))
            return yield* Effect.fail(new AssertionInvalid({ reason: "connectionUnavailable" }));
          strategy = providerIdOf(connection.value.organizationId, connection.value.id);
          const assertion = yield* verifyResponse(xml, connection.value, request.requestId);
          const run = signIn(connection.value, assertion);
          const issued = yield* settings.tenantScoped
            ? run.pipe(Tenant.withTenant(connection.value.organizationId))
            : run;
          return { callbackURL: request.callbackURL, session: issued };
        });

        return yield* chain.pipe(
          Effect.catchTag("AssertionInvalid", (invalid) => reject(invalid.reason)),
        );
      });

      const slo = SamlSlo.makeSlo({
        settings,
        usableConnection,
        records,
        sessions,
        verification,
        events,
        xmlSignature,
        spKeys,
        random,
        hasher,
        rateLimit: limits.spend("slo", {}),
        resolveCallbackURL: (raw) => resolveCallbackURL(raw, settings),
      });

      return Saml.of({ metadata, authnRequest, acs, slo: slo.slo, logout: slo.logout, admin });
    }),
  }).pipe(
    // Plan 08 (Q1): the connection store and the SP key store are always required and storage-agnostic (built
    // over `SamlRecords`), so they ship with the plugin instead of in every host's graph. The metadata fetcher
    // stays the host's: it is a network adapter (`layerPinned` in production, a fake in tests).
    Layer.provideMerge(SamlConnections.layerStore.pipe(Layer.provideMerge(SamlSpKeys.layer))),
  );
}
