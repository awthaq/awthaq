// @awthaq/saml — SamlConnections
//
// spec/models/10-saml.md, BEH-EA-241/314/316/318: the write side of an organization's SAML connections —
// `SamlConnectionStore`, which the administrator's HTTP surface (`saml.admin`, BEH-EA-318) and an application call. It validates
// everything an organization supplies, because an IdP description is exactly the input that decides whose signatures this
// server believes:
//
//   - the SSO URL and the single-logout URL are https without credentials (`OutboundUrl`; the browser is redirected there, this
//     server never fetches them, but a `javascript:` or `http:` URL has no business in a redirect);
//   - each certificate is parsed as X.509, RSA of at least 2048 bits (the only key type the XML-DSig adapter
//     verifies), and stored with its SHA-256 fingerprint and its own validity window — the trust set that pins the
//     signer and lets a rotation overlap (add the next certificate before the IdP starts using it, remove the old
//     one after);
//   - the organization must exist;
//   - an email domain routes to exactly one connection;
//   - a connection that signs its AuthnRequests has an SP signing key (generated when there is none, BEH-EA-314);
//   - a role mapping names only roles the organization has, confers no more than its ceiling (the `canGrant` rule of RRM-001,
//     `OrganizationAuthority.checkRoleCeiling`), and mentions `owner` only where the deployment allowed it (BEH-EA-316).
//
// An IdP's metadata can be imported (`idp: { metadataXml }`, or fetched by the caller from a URL and passed the same way) and
// refreshed (`refreshMetadata`): the certificates it lists become the trust set. That is exactly as trustworthy as the channel
// the metadata arrived by (TLS from the IdP's own URL, through the SSRF-safe pinned fetcher, or pasted from its administrator);
// what gets pinned afterwards is the fingerprint, not the document.

import type { Api } from "@awthaq/api";
import { OrganizationAuthority, OrganizationConnectionLifecycle } from "@awthaq/organization";
import { OutboundUrl, Tenant } from "@awthaq/ports";
import { StoreFailure, TenantScoped } from "@awthaq/sql";
import type { XmlSignature } from "@awthaq/ports";
import { X509Certificate } from "node:crypto";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SamlConfig from "./SamlConfig.ts";
import { parseIdpMetadata } from "./SamlProtocol.ts";
import * as SamlRecords from "./SamlRecords.ts";
import * as SamlRoleMapping from "./SamlRoleMapping.ts";
import * as SamlSpKeys from "./SamlSpKeys.ts";

/** What an organization supplied is not acceptable; `reason` names the rule. */
export class InvalidSamlConnection extends Data.TaggedError("InvalidSamlConnection")<{
  readonly reason: string;
}> {}

export class SamlConnectionNotFound extends Data.TaggedError("SamlConnections/NotFound")<{
  readonly id: string;
}> {}

const invalid = (reason: string) => new InvalidSamlConnection({ reason });

/** What the connection lifecycle needs to know about SAML: its stored name and its own refusal and taken-domain errors. */
const samlProtocol: OrganizationConnectionLifecycle.ConnectionProtocol<
  InvalidSamlConnection,
  SamlRecords.SamlDomainTaken
> = {
  protocol: "saml",
  refuse: invalid,
  taken: (domain) => new SamlRecords.SamlDomainTaken({ domain }),
  isGone: (error) => error instanceof SamlConnectionNotFound,
};

/** A PEM certificate as a trust-set entry: fingerprint and validity read from the certificate itself. */
export const certificateOf = (
  pem: string,
): Effect.Effect<SamlRecords.IdpCertificate, InvalidSamlConnection> =>
  Effect.try({
    try: () => {
      const certificate = new X509Certificate(pem);
      if (certificate.publicKey.asymmetricKeyType !== "rsa") {
        throw invalid("a signing certificate must carry an RSA key");
      }
      if ((certificate.publicKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) {
        throw invalid("a signing certificate's RSA key must be at least 2048 bits");
      }
      return {
        pem: certificate.toString(),
        fingerprint: certificate.fingerprint256.replaceAll(":", "").toLowerCase(),
        notBefore: DateTime.makeUnsafe(certificate.validFromDate),
        notAfter: DateTime.makeUnsafe(certificate.validToDate),
      };
    },
    catch: (cause) =>
      cause instanceof InvalidSamlConnection
        ? cause
        : invalid("a certificate is not a valid X.509 certificate"),
  });

/** The record's certificates as the port's trust set. */
export const trustSetOf = (record: SamlRecords.ConnectionRecord): XmlSignature.TrustSet => ({
  certificates: record.idpCertificates.map((certificate) => ({
    fingerprint: certificate.fingerprint,
    pem: certificate.pem,
    notBefore: certificate.notBefore,
    notAfter: certificate.notAfter,
  })),
});

export type IdpSource =
  | { readonly metadataXml: string }
  | {
      readonly entityId: string;
      readonly ssoUrl: string;
      /** PEM certificates: the trust set. At least one. */
      readonly certificates: ReadonlyArray<string>;
      /** The IdP's single-logout endpoint, if it has one. */
      readonly sloUrl?: string | undefined;
      readonly sloBinding?: SamlRecords.SloBinding | undefined;
    };

const MAX_RULES = 50;
const MAX_NAME = 255;

/** The admin surface names a connection by its own id; `SamlAdmin` authorizes the caller against that connection's organization. */
const adminGrant = TenantScoped.crossTenant(
  "saml admin: a connection is named by its own id; the caller is authorized against its organization",
);
/** Home-realm discovery reads the connection its domain routes to by its id, across organizations. */
const discoveryGrant = TenantScoped.crossTenant(
  "saml: home-realm discovery reads the connection an email domain routes to by its id, across organizations",
);

/** A connection as the store answers it: its record and the domains it claims, ascending in code-unit order (BASE-06). */
export interface SamlConnectionView extends SamlRecords.ConnectionRecord {
  readonly emailDomains: ReadonlyArray<string>;
}

const viewOf = (
  record: SamlRecords.ConnectionRecord,
  emailDomains: ReadonlyArray<string>,
): SamlConnectionView => ({ ...record, emailDomains });

export interface SamlConnectionStoreShape {
  readonly create: (input: {
    readonly organizationId: string;
    readonly name: string;
    readonly idp: IdpSource;
    readonly emailDomains?: ReadonlyArray<string> | undefined;
    /** BEH-EA-245: allow first sign-ins to link to an existing local account with a verified matching email. Default false. */
    readonly trustsEmail?: boolean | undefined;
    /** BEH-EA-314: sign AuthnRequests. Default: what the IdP's metadata asks for (`WantAuthnRequestsSigned`), else false. */
    readonly authnRequestsSigned?: boolean | undefined;
    /** Overrides the single-logout endpoint the metadata offered (or supplies one for a hand-made connection). */
    readonly sloUrl?: string | undefined;
    readonly sloBinding?: SamlRecords.SloBinding | undefined;
    /** BEH-EA-318: where the metadata was fetched from, kept so it can be refreshed. */
    readonly metadataUrl?: string | undefined;
    /** BEH-EA-316. */
    readonly roleMapping?: SamlRecords.RoleMapping | undefined;
  }) => Effect.Effect<
    SamlConnectionView,
    InvalidSamlConnection | SamlRecords.SamlDomainTaken | Api.StoreUnavailable
  >;
  readonly get: (
    id: string,
  ) => Effect.Effect<SamlConnectionView, SamlConnectionNotFound | Api.StoreUnavailable>;
  readonly list: (
    organizationId: string,
  ) => Effect.Effect<ReadonlyArray<SamlConnectionView>, Api.StoreUnavailable>;
  /** Fields left out are unchanged; `certificates`, when given, REPLACES the trust set (that is how a rotation retires the old key). */
  readonly update: (
    id: string,
    patch: {
      readonly name?: string | undefined;
      readonly entityId?: string | undefined;
      readonly ssoUrl?: string | undefined;
      readonly certificates?: ReadonlyArray<string> | undefined;
      readonly emailDomains?: ReadonlyArray<string> | undefined;
      readonly trustsEmail?: boolean | undefined;
      readonly authnRequestsSigned?: boolean | undefined;
      /** `null` removes the single-logout endpoint. */
      readonly sloUrl?: string | null | undefined;
      readonly sloBinding?: SamlRecords.SloBinding | undefined;
      readonly metadataUrl?: string | null | undefined;
      readonly roleMapping?: SamlRecords.RoleMapping | undefined;
    },
  ) => Effect.Effect<
    SamlConnectionView,
    | InvalidSamlConnection
    | SamlConnectionNotFound
    | SamlRecords.SamlDomainTaken
    | Api.StoreUnavailable
  >;
  /**
   * BEH-EA-318: re-reads the IdP's metadata (fetched by the caller) into the connection: the trust set is REPLACED by the
   * certificates it lists, and the SSO and single-logout endpoints follow. The metadata must name the connection's own entity
   * id (an IdP whose identity changed is a new connection, not a refresh).
   */
  readonly refreshMetadata: (
    id: string,
    metadataXml: string,
  ) => Effect.Effect<
    SamlConnectionView,
    InvalidSamlConnection | SamlConnectionNotFound | Api.StoreUnavailable
  >;
  readonly remove: (
    id: string,
  ) => Effect.Effect<void, SamlConnectionNotFound | Api.StoreUnavailable>;
  /**
   * Home-realm discovery: the connection an organization id (its first-created one) or an email's domain routes
   * to. `None` when there is none — the caller falls back to another way in.
   */
  readonly discover: (hint: {
    readonly organizationId?: string | undefined;
    readonly email?: string | undefined;
  }) => Effect.Effect<Option.Option<string>, Api.StoreUnavailable>;
}

export class SamlConnectionStore extends Context.Service<
  SamlConnectionStore,
  SamlConnectionStoreShape
>()("awthaq/saml/SamlConnectionStore") {}

/** Requires `SamlRecords`, the exposed `OrganizationConnectionLifecycle` (the gate, the domain claims and their atomicity) and `OrganizationAuthority`, `SamlSpKeys`, `SecureRandom` and `SamlConfig`. */
export const layerStore = Layer.effect(
  SamlConnectionStore,
  Effect.gen(function* () {
    const records = yield* SamlRecords.SamlRecords;
    const lifecycle = yield* OrganizationConnectionLifecycle.OrganizationConnectionLifecycle;
    const authority = yield* OrganizationAuthority.OrganizationAuthority;
    const spKeys = yield* SamlSpKeys.SamlSpKeys;
    const random = yield* SecureRandom.SecureRandom;
    const settings = yield* yield* Tenant.inForce(SamlConfig.SamlConfigScoped);

    const validatedUrl = (field: string, url: string) => {
      const problem = OutboundUrl.problem(field, url, {
        allowPrivate: settings.allowPrivateTargets,
      });
      return Option.isSome(problem) ? Effect.fail(invalid(problem.value)) : Effect.succeed(url);
    };

    const certificatesOf = (pems: ReadonlyArray<string>) =>
      pems.length === 0
        ? Effect.fail(invalid("at least one IdP signing certificate is required"))
        : Effect.forEach(pems, certificateOf).pipe(
            // The same certificate listed twice is one trust entry.
            Effect.map((all) =>
              all.filter(
                (entry, index) =>
                  all.findIndex((other) => other.fingerprint === entry.fingerprint) === index,
              ),
            ),
          );

    const metadataOf = (xml: string) =>
      parseIdpMetadata(xml).pipe(
        Effect.mapError((error) =>
          invalid(
            error._tag === "InvalidMetadata" ? error.detail : "the metadata could not be read",
          ),
        ),
      );

    /** BEH-EA-316: the mapping is well-formed, names only roles the organization has, and confers no more than its ceiling. */
    const validatedRoleMapping = Effect.fnUntraced(function* (
      organizationId: string,
      mapping: SamlRecords.RoleMapping,
    ) {
      if (mapping.rules.length > MAX_RULES)
        return yield* Effect.fail(invalid(`at most ${MAX_RULES} role rules`));
      if (mapping.ceiling.length === 0) {
        return yield* Effect.fail(
          invalid("a role mapping needs a ceiling (the roles it may confer at most)"),
        );
      }
      for (const rule of mapping.rules) {
        if (rule.attribute.trim() === "" || rule.attribute.length > MAX_NAME) {
          return yield* Effect.fail(
            invalid("a role rule needs an attribute name of 1 to 255 characters"),
          );
        }
        if (rule.value !== undefined && (rule.value === "" || rule.value.length > MAX_NAME)) {
          return yield* Effect.fail(
            invalid("a role rule's value is 1 to 255 characters, or absent to match any value"),
          );
        }
        if (rule.roles.length === 0) {
          return yield* Effect.fail(invalid("a role rule needs at least one role"));
        }
      }
      if (SamlRoleMapping.mentionsOwner(mapping) && !settings.allowOwnerRoleMapping) {
        return yield* Effect.fail(
          invalid("a role mapping may not confer owner (allowOwnerRoleMapping is off)"),
        );
      }
      const conferred = [
        ...new Set([...mapping.rules.flatMap((rule) => rule.roles), ...mapping.defaultRoles]),
      ];
      const verdict = yield* authority
        .checkRoleCeiling({
          organizationId,
          roles: conferred,
          ceiling: mapping.ceiling,
        })
        .pipe(
          Effect.catchTag("OrganizationNotFound", () =>
            Effect.fail(invalid("the organization does not exist")),
          ),
        );
      if (Option.isSome(verdict)) {
        return yield* Effect.fail(
          invalid(
            verdict.value === "unknownRole"
              ? "a role rule names a role the organization does not have"
              : verdict.value === "unknownCeiling"
                ? "the role ceiling names a role the organization does not have"
                : "a role rule confers more than the connection's role ceiling",
          ),
        );
      }
      return mapping;
    });

    /** BEH-EA-314: a connection that signs has a key. Generated when there is none; a present key is never replaced here. */
    const ensureSigningKey = (connection: SamlRecords.ConnectionRecord) =>
      connection.authnRequestsSigned
        ? spKeys.list(connection.id).pipe(
            Effect.flatMap((keys) =>
              keys.length > 0 ? Effect.void : Effect.asVoid(spKeys.generate(connection.id)),
            ),
            Effect.catchTag("InvalidSigningKey", Effect.die),
          )
        : Effect.void;

    const create: SamlConnectionStoreShape["create"] = Effect.fnUntraced(function* (input) {
      const { record: created, emailDomains } = yield* lifecycle.create(
        samlProtocol,
        input.organizationId,
        Effect.gen(function* () {
          const name = input.name.trim();
          if (name === "") return yield* Effect.fail(invalid("a connection needs a name"));
          const idp =
            "metadataXml" in input.idp
              ? yield* Effect.map(metadataOf(input.idp.metadataXml), (metadata) => ({
                  entityId: metadata.entityId,
                  ssoUrl: metadata.ssoUrl,
                  certificates: metadata.certificates,
                  sloUrl: metadata.slo?.url,
                  sloBinding: metadata.slo?.binding,
                  wantsSignedRequests: metadata.wantsSignedRequests,
                }))
              : {
                  entityId: input.idp.entityId,
                  ssoUrl: input.idp.ssoUrl,
                  certificates: input.idp.certificates,
                  sloUrl: input.idp.sloUrl,
                  sloBinding: input.idp.sloBinding,
                  wantsSignedRequests: false,
                };
          if (idp.entityId.trim() === "")
            return yield* Effect.fail(invalid("the IdP entity id is empty"));
          const ssoUrl = yield* validatedUrl("ssoUrl", idp.ssoUrl);
          const sloUrlRaw = input.sloUrl ?? idp.sloUrl;
          const sloUrl =
            sloUrlRaw === undefined ? undefined : yield* validatedUrl("sloUrl", sloUrlRaw);
          const idpCertificates = yield* certificatesOf(idp.certificates);
          const emailDomains = yield* OrganizationConnectionLifecycle.normalizeDomains(
            samlProtocol,
            input.emailDomains ?? [],
          );
          const roleMapping =
            input.roleMapping === undefined
              ? undefined
              : yield* validatedRoleMapping(input.organizationId, input.roleMapping);
          const id = yield* random
            .uuidV7()
            .pipe(Effect.catch(StoreFailure.storeUnavailable("SamlConnectionStore.create")));
          return {
            connectionId: id,
            domains: emailDomains,
            write: records
              .create({
                id,
                organizationId: input.organizationId,
                name,
                idpEntityId: idp.entityId.trim(),
                ssoUrl,
                idpCertificates,
                trustsEmail: input.trustsEmail ?? false,
                authnRequestsSigned: input.authnRequestsSigned ?? idp.wantsSignedRequests,
                sloUrl,
                sloBinding:
                  input.sloBinding ??
                  (sloUrl === idp.sloUrl ? idp.sloBinding : undefined) ??
                  "redirect",
                metadataUrl: input.metadataUrl,
                roleMapping,
              })
              .pipe(
                Effect.tap((record) => ensureSigningKey(record)),
                Effect.map((record) => ({ record, emailDomains })),
              ),
          };
        }),
      );
      return viewOf(created, emailDomains.toSorted());
    });

    /** The row alone: the write paths only need its organization and fields. */
    const recordOf = (id: string) =>
      records.findById(adminGrant, id).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(new SamlConnectionNotFound({ id })),
            onSome: Effect.succeed,
          }),
        ),
      );

    const get: SamlConnectionStoreShape["get"] = (id) =>
      Effect.flatMap(recordOf(id), (record) =>
        Effect.map(lifecycle.domainsOf(id), (domains) => viewOf(record, domains)),
      );

    const update: SamlConnectionStoreShape["update"] = Effect.fnUntraced(function* (id, patch) {
      const current = yield* recordOf(id);
      const { record: updated, viewDomains } = yield* lifecycle.update(
        samlProtocol,
        current.organizationId,
        Effect.gen(function* () {
          const ssoUrl =
            patch.ssoUrl === undefined ? undefined : yield* validatedUrl("ssoUrl", patch.ssoUrl);
          const sloUrl =
            patch.sloUrl === undefined || patch.sloUrl === null
              ? patch.sloUrl
              : yield* validatedUrl("sloUrl", patch.sloUrl);
          const idpCertificates =
            patch.certificates === undefined
              ? undefined
              : yield* certificatesOf(patch.certificates);
          const emailDomains =
            patch.emailDomains === undefined
              ? undefined
              : yield* OrganizationConnectionLifecycle.normalizeDomains(
                  samlProtocol,
                  patch.emailDomains,
                );
          if (patch.entityId !== undefined && patch.entityId.trim() === "") {
            return yield* Effect.fail(invalid("the IdP entity id is empty"));
          }
          const roleMapping =
            patch.roleMapping === undefined
              ? undefined
              : yield* validatedRoleMapping(current.organizationId, patch.roleMapping);
          // An update naming no domains leaves them as they are: read them before the write, so a read outage
          // fails the call before anything commits.
          const viewDomains = emailDomains ?? (yield* lifecycle.domainsOf(id));
          const write = records
            .update(current.organizationId, id, {
              name: patch.name?.trim(),
              idpEntityId: patch.entityId?.trim(),
              ssoUrl,
              idpCertificates,
              trustsEmail: patch.trustsEmail,
              authnRequestsSigned: patch.authnRequestsSigned,
              sloUrl,
              sloBinding: patch.sloBinding,
              metadataUrl: patch.metadataUrl,
              roleMapping,
            })
            .pipe(
              Effect.catchTag("SamlRecordNotFound", () =>
                Effect.fail(new SamlConnectionNotFound({ id })),
              ),
              Effect.tap((record) => ensureSigningKey(record)),
              Effect.map((record) => ({ record, viewDomains })),
            );
          // D-11: a signing connection may get a key in this write, so the write takes the live gate even when it names no domain.
          return {
            connectionId: id,
            domains: emailDomains,
            write,
            gated: (patch.authnRequestsSigned ?? current.authnRequestsSigned) === true,
          };
        }),
      );
      return viewOf(updated, viewDomains.toSorted());
    });

    const refreshMetadata: SamlConnectionStoreShape["refreshMetadata"] = Effect.fnUntraced(
      function* (id, metadataXml) {
        const current = yield* recordOf(id);
        const { record: refreshed, viewDomains } = yield* lifecycle.refresh(
          samlProtocol,
          current.organizationId,
          Effect.gen(function* () {
            const metadata = yield* metadataOf(metadataXml);
            if (metadata.entityId !== current.idpEntityId) {
              return yield* Effect.fail(
                invalid(
                  "the metadata names another entity id: an IdP whose identity changed is a new connection",
                ),
              );
            }
            const ssoUrl = yield* validatedUrl("ssoUrl", metadata.ssoUrl);
            const sloUrl =
              metadata.slo === undefined ? null : yield* validatedUrl("sloUrl", metadata.slo.url);
            const idpCertificates = yield* certificatesOf(metadata.certificates);
            // Read before the write, so a read outage fails the call before anything commits.
            const viewDomains = yield* lifecycle.domainsOf(id);
            const write = records
              .refresh(current.organizationId, id, {
                ssoUrl,
                idpCertificates,
                sloUrl,
                ...(metadata.slo === undefined ? {} : { sloBinding: metadata.slo.binding }),
              })
              .pipe(
                Effect.catchTag("SamlRecordNotFound", () =>
                  Effect.fail(new SamlConnectionNotFound({ id })),
                ),
                Effect.map((record) => ({ record, viewDomains })),
              );
            return { write };
          }),
        );
        return viewOf(refreshed, viewDomains);
      },
    );

    const discover: SamlConnectionStoreShape["discover"] = Effect.fnUntraced(function* (hint) {
      if (hint.organizationId !== undefined) {
        const [first] = yield* records.listByOrganization(hint.organizationId);
        if (first !== undefined) return Option.some(first.id);
      }
      const domain = OrganizationConnectionLifecycle.emailDomainOf(hint.email);
      if (Option.isNone(domain)) return Option.none<string>();
      const route = (yield* lifecycle.routes(domain.value)).find(
        (found) => found.protocol === samlProtocol.protocol,
      );
      if (route === undefined) return Option.none<string>();
      // Confirms the connection exists, as the JOIN did.
      return Option.map(
        yield* records.findById(discoveryGrant, route.connectionId),
        (record) => record.id,
      );
    });

    return SamlConnectionStore.of({
      create,
      get,
      list: (organizationId) =>
        records
          .listByOrganization(organizationId)
          .pipe(
            Effect.flatMap((rows) =>
              Effect.forEach(rows, (row) =>
                Effect.map(lifecycle.domainsOf(row.id), (domains) => viewOf(row, domains)),
              ),
            ),
          ),
      update,
      refreshMetadata,
      remove: (id) =>
        recordOf(id).pipe(
          Effect.flatMap((current) =>
            lifecycle.remove(
              samlProtocol,
              current.organizationId,
              id,
              // Mapped inside the unit, where the lifecycle needs to see the connection is gone.
              records
                .remove(current.organizationId, id)
                .pipe(
                  Effect.catchTag("SamlRecordNotFound", () =>
                    Effect.fail(new SamlConnectionNotFound({ id })),
                  ),
                ),
            ),
          ),
        ),
      discover,
    });
  }),
);
