// Plan 25 ticket 22 (ADR-EA-041 decision 9): `SamlRecords`' contract, run on memory and SQL (Postgres under
// `pnpm test:pg`) from `Contract.test.ts`, a fresh store per case, Organization's migrations first. A connection's
// email domains are not stored here: they are claims in `@awthaq/organization` (BEH-EA-317, DOM-03), proven by the
// `DomainClaims` contract and the lifecycle's `domain races`. A connection is removed with its SP keys and
// sessions as one step, so an update racing a removal never brings it back. Plan 24 C10: `saveSession` is one
// upsert. These cases replace `SamlRecords.test.ts`' bespoke suite and its tenant-isolation run.
import { Tenant } from "@awthaq/ports";
import { SealedColumn, TenantScoped } from "@awthaq/sql";
import { RecordsContract, type TestAuth, TestSql } from "@awthaq/test";
import { assert } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Scheduler from "effect/Scheduler";
import * as TestClock from "effect/testing/TestClock";
import * as SamlRecords from "../../src/SamlRecords.ts";
import { idp, idpNext, NOT_AFTER, NOT_BEFORE } from "../samlFixtures.ts";

/** The witness these cases present where a protocol message or a maintenance sweep would. */
const grant = TenantScoped.crossTenant("saml records contract: a cross-organization caller");

/**
 * Racing fibers yield to the scheduler every few steps, so they interleave between the statements of one write.
 * (Effect 4.1.2 stalls with a budget below 4.)
 */
const fineGrained = Effect.provideService(Scheduler.MaxOpsBeforeYield, 4);

/** Races `writers` and returns every outcome. */
const raced = <A, E, R>(writers: ReadonlyArray<Effect.Effect<A, E, R>>) =>
  Effect.all(
    writers.map((writer) => Effect.exit(writer)),
    { concurrency: "unbounded" },
  ).pipe(fineGrained);

const many = <A>(make: (n: number) => A) =>
  Array.from({ length: RecordsContract.CONCURRENCY }, (_, n) => make(n));

/** The tag a failed exit failed with ("" for a success or a defect). */
const failedWith = <A, E extends { readonly _tag: string }>(exit: Exit.Exit<A, E>) =>
  Exit.isFailure(exit)
    ? Option.match(Exit.findErrorOption(exit), { onNone: () => "", onSome: (error) => error._tag })
    : "";

const certificate = (who: typeof idp): SamlRecords.IdpCertificate => ({
  pem: who.cert,
  fingerprint: who.fingerprint,
  notBefore: NOT_BEFORE,
  notAfter: NOT_AFTER,
});

const input = (id: string, organizationId: string): SamlRecords.NewConnection => ({
  id,
  organizationId,
  name: `connection ${id}`,
  idpEntityId: `https://idp-${id}.example.com/metadata`,
  ssoUrl: `https://idp-${id}.example.com/sso`,
  idpCertificates: [certificate(idp)],
  trustsEmail: false,
});

const spKey = (id: string, connectionId: string) => ({
  id,
  connectionId,
  certificate: `cert-${id}`,
  privateKey: Redacted.make(`sealed-${id}`),
  fingerprint: `fp-${id}`,
  notBefore: NOT_BEFORE,
  notAfter: NOT_AFTER,
});

const exists = (id: string) =>
  Effect.flatMap(SamlRecords.SamlRecords, (records) =>
    Effect.map(records.findById(grant, id), Option.isSome),
  );

/** A UUIDv7-shaped id: what the services mint, so the canonical text key holds. */
const uuid = (n: number) => `019a8f00-0000-7000-8000-00000000000${n}`;

const sessionIds = (rows: ReadonlyArray<SamlRecords.SamlSessionRecord>) =>
  rows.map((row) => row.sessionId).toSorted();

// ---- plan 05: tenant isolation, once, by the store ----------------------------------------------------
//
// `saml_connection` is Keyed by `organizationId`; the other two are Derived through it. One records interface
// serves all three, so each case classifies every method: the ones that belong to another table are `derived`
// and probed in that table's case.

interface Row {
  readonly id: string;
  readonly organizationId: string;
  readonly keyId: string;
  readonly sessionId: string;
}

let isolationCounter = 0;

const orgOf = (row: Row, as: "owner" | "other") =>
  as === "owner" ? row.organizationId : "another-organization";

const using = <A, E, R>(use: (records: SamlRecords.SamlRecordsShape) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(SamlRecords.SamlRecords, use);

const insertRow = Effect.gen(function* () {
  const records = yield* SamlRecords.SamlRecords;
  isolationCounter += 1;
  const organizationId = yield* Effect.map(
    Tenant.TenantContext,
    Option.getOrElse(() => "platform-organization"),
  );
  const id = `isolation-${isolationCounter}`;
  yield* records.create(input(id, organizationId));
  const keyId = `isolation-key-${isolationCounter}`;
  yield* records.saveSpKey(spKey(keyId, id));
  const sessionId = `isolation-session-${isolationCounter}`;
  yield* records.saveSession({ sessionId, connectionId: id, nameId: "ada", sessionIndex: "i1" });
  return { id, organizationId, keyId, sessionId } satisfies Row;
});

type Methods = TestAuth.TableCase<
  SamlRecords.SamlRecordsShape,
  Row,
  SamlRecords.SamlRecords
>["methods"];

const derivedElsewhere = (table: string) => ({
  derived: `operates on ${table}; classified in that table's case`,
});

const allElsewhere = (table: string): Methods => ({
  create: { insert: true },
  findById: derivedElsewhere(table),
  listByOrganization: derivedElsewhere(table),
  update: derivedElsewhere(table),
  refresh: derivedElsewhere(table),
  remove: derivedElsewhere(table),
  saveSpKey: derivedElsewhere(table),
  listSpKeys: derivedElsewhere(table),
  saveSession: derivedElsewhere(table),
  findSessions: derivedElsewhere(table),
  findSession: derivedElsewhere(table),
  removeSession: derivedElsewhere(table),
  pruneSessions: derivedElsewhere(table),
});

const connectionMethods: Methods = {
  ...allElsewhere("saml_sp_key and saml_session"),
  findById: {
    crossTenant: {
      run: (row) => using((records) => Effect.map(records.findById(grant, row.id), Option.isSome)),
    },
  },
  listByOrganization: {
    keyed: {
      run: (row, as) =>
        using((records) =>
          Effect.map(records.listByOrganization(orgOf(row, as)), (rows) =>
            rows.some((found) => found.id === row.id),
          ),
        ),
    },
  },
  update: {
    keyed: {
      run: (row, as) =>
        using((records) =>
          records.update(orgOf(row, as), row.id, { name: "renamed" }).pipe(
            Effect.as(true),
            Effect.catchTag("SamlRecordNotFound", () => Effect.succeed(false)),
          ),
        ),
    },
  },
  refresh: {
    keyed: {
      run: (row, as) =>
        using((records) =>
          records.refresh(orgOf(row, as), row.id, { name: "renamed" }).pipe(
            Effect.as(true),
            Effect.catchTag("SamlRecordNotFound", () => Effect.succeed(false)),
          ),
        ),
    },
  },
  remove: {
    keyed: {
      run: (row, as) =>
        using((records) =>
          records.remove(orgOf(row, as), row.id).pipe(
            Effect.as(true),
            Effect.catchTag("SamlRecordNotFound", () => Effect.succeed(false)),
          ),
        ),
    },
  },
};

const keyMethods: Methods = {
  ...allElsewhere("saml_connection and saml_session"),
  saveSpKey: { insert: true },
  listSpKeys: {
    derived:
      "keyed by a connection id the caller resolved through an organization-keyed connection read",
  },
};

const sessionMethods: Methods = {
  ...allElsewhere("saml_connection and saml_sp_key"),
  saveSession: { insert: true },
  findSessions: {
    derived:
      "keyed by a connection id the caller resolved through an organization-keyed connection read",
  },
  findSession: {
    derived: "keyed by a local session id, a tenant-scoped core row the caller already resolved",
  },
  removeSession: {
    derived: "keyed by a local session id, a tenant-scoped core row the caller already resolved",
  },
  pruneSessions: {
    crossTenant: {
      run: (row) =>
        using((records) =>
          Effect.gen(function* () {
            const before = yield* records.findSession(row.sessionId);
            yield* records.pruneSessions(
              grant,
              DateTime.makeUnsafe(Date.now() + 86_400_000 * 3650),
            );
            return (
              Option.isSome(before) && Option.isNone(yield* records.findSession(row.sessionId))
            );
          }),
        ),
    },
  },
};

export const samlRecords = RecordsContract.suite(SamlRecords.SamlRecords, {
  operations: {
    create: {
      write: [
        {
          name: "a connection round-trips with its certificates and flag",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            const created = yield* records.create({
              ...input("c1", "org-1"),
              trustsEmail: true,
            });
            const found = Option.getOrThrow(yield* records.findById(grant, "c1"));
            assert.deepStrictEqual(found, created);
            assert.strictEqual(found.organizationId, "org-1");
            assert.strictEqual(found.idpEntityId, "https://idp-c1.example.com/metadata");
            assert.isTrue(found.trustsEmail);
            assert.deepStrictEqual(
              found.idpCertificates.map((entry) => [
                entry.fingerprint,
                DateTime.toEpochMillis(entry.notBefore),
                DateTime.toEpochMillis(entry.notAfter),
              ]),
              [
                [
                  idp.fingerprint,
                  DateTime.toEpochMillis(NOT_BEFORE),
                  DateTime.toEpochMillis(NOT_AFTER),
                ],
              ],
            );
            assert.strictEqual(found.idpCertificates[0]?.pem, idp.cert);
          }),
        },
        {
          name: "the signing, logout, metadata and role-mapping fields round-trip and default to what a pre-existing connection always was",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            const plain = yield* records.create(input("c1", "org-1"));
            assert.isFalse(plain.authnRequestsSigned);
            assert.isTrue(Option.isNone(plain.sloUrl));
            assert.strictEqual(plain.sloBinding, "redirect");
            assert.isTrue(Option.isNone(plain.metadataUrl));
            assert.deepStrictEqual(plain.roleMapping, SamlRecords.EMPTY_ROLE_MAPPING);
            const mapping: SamlRecords.RoleMapping = {
              rules: [
                { attribute: "groups", value: "admins", roles: ["admin"] },
                { attribute: "department", roles: ["member"] },
              ],
              ceiling: ["admin"],
              defaultRoles: ["member"],
            };
            const full = yield* records.create({
              ...input("c2", "org-1"),
              authnRequestsSigned: true,
              sloUrl: "https://idp.example.com/slo",
              sloBinding: "post",
              metadataUrl: "https://idp.example.com/metadata.xml",
              roleMapping: mapping,
            });
            const read = Option.getOrThrow(yield* records.findById(grant, "c2"));
            assert.deepStrictEqual(read, full);
            assert.isTrue(read.authnRequestsSigned);
            assert.deepStrictEqual(read.sloUrl, Option.some("https://idp.example.com/slo"));
            assert.strictEqual(read.sloBinding, "post");
            assert.deepStrictEqual(
              read.metadataUrl,
              Option.some("https://idp.example.com/metadata.xml"),
            );
            assert.deepStrictEqual(read.roleMapping, mapping);
          }),
        },
      ],
    },
    findById: {
      read: [
        {
          name: "a connection by its own id, across organizations; None for an unknown id",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.create(input("c1", "org-1"));
            assert.strictEqual(
              Option.getOrThrow(yield* records.findById(grant, "c1")).organizationId,
              "org-1",
            );
            assert.isTrue(Option.isNone(yield* records.findById(grant, "nope")));
          }),
        },
      ],
    },
    listByOrganization: {
      list: {
        order: SamlRecords.connectionOrder,
        arrange: Effect.gen(function* () {
          const records = yield* SamlRecords.SamlRecords;
          // The tied pair goes in by descending id, so insertion order cannot pass for id order, and the later row
          // holds the smallest id, so an order by id alone cannot pass.
          const tiedSecond = yield* records.create(input(uuid(3), "org-1"));
          const tiedFirst = yield* records.create(input(uuid(2), "org-1"));
          yield* records.create(input(uuid(4), "org-2"));
          yield* TestClock.adjust(Duration.millis(1));
          const later = yield* records.create(input(uuid(1), "org-1"));
          return {
            groups: [[tiedFirst.id, tiedSecond.id], [later.id]],
            listed: Effect.map(records.listByOrganization("org-1"), (rows) =>
              rows.map((row) => row.id),
            ),
          };
        }),
        cases: [
          {
            name: "per organization, oldest first",
            run: Effect.gen(function* () {
              const records = yield* SamlRecords.SamlRecords;
              yield* records.create(input("c2", "org-1"));
              yield* TestClock.adjust(Duration.millis(5));
              yield* records.create(input("c1", "org-1"));
              yield* records.create(input("c3", "org-2"));
              assert.deepStrictEqual(
                (yield* records.listByOrganization("org-1")).map((row) => row.id),
                ["c2", "c1"],
              );
              assert.deepStrictEqual(yield* records.listByOrganization("org-none"), []);
            }),
          },
        ],
      },
    },
    update: {
      atomic: [
        {
          name: "changes only what is given; certificates are replaced whole",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.create(input("c1", "org-1"));
            const renamed = yield* records.update("org-1", "c1", { name: "renamed" });
            assert.strictEqual(renamed.name, "renamed");
            assert.strictEqual(renamed.ssoUrl, "https://idp-c1.example.com/sso");
            const rotated = yield* records.update("org-1", "c1", {
              idpCertificates: [certificate(idpNext)],
              trustsEmail: true,
            });
            assert.deepStrictEqual(
              rotated.idpCertificates.map((entry) => entry.fingerprint),
              [idpNext.fingerprint],
            );
            assert.isTrue(rotated.trustsEmail);
            assert.strictEqual(rotated.name, "renamed");
          }),
        },
        {
          name: "a patch changes what it names; null clears the two optional URLs",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            const mapping: SamlRecords.RoleMapping = {
              rules: [{ attribute: "groups", value: "admins", roles: ["admin"] }],
              ceiling: ["admin"],
              defaultRoles: ["member"],
            };
            yield* records.create({
              ...input("c2", "org-1"),
              authnRequestsSigned: true,
              sloUrl: "https://idp.example.com/slo",
              sloBinding: "post",
              metadataUrl: "https://idp.example.com/metadata.xml",
              roleMapping: mapping,
            });
            const patched = yield* records.update("org-1", "c2", {
              authnRequestsSigned: false,
              sloUrl: null,
              metadataUrl: null,
            });
            assert.isFalse(patched.authnRequestsSigned);
            assert.isTrue(Option.isNone(patched.sloUrl));
            assert.isTrue(Option.isNone(patched.metadataUrl));
            assert.strictEqual(patched.sloBinding, "post");
            assert.deepStrictEqual(patched.roleMapping, mapping);
            const remapped = yield* records.update("org-1", "c2", {
              roleMapping: SamlRecords.EMPTY_ROLE_MAPPING,
            });
            assert.deepStrictEqual(remapped.roleMapping, SamlRecords.EMPTY_ROLE_MAPPING);
          }),
        },
        {
          name: "an unknown connection, or another organization's, is SamlRecordNotFound",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.create(input("c1", "org-1"));
            const missing = yield* records.update("org-1", "nope", { name: "x" }).pipe(Effect.flip);
            assert.strictEqual(missing._tag, "SamlRecordNotFound");
            const foreign = yield* records.update("org-2", "c1", { name: "x" }).pipe(Effect.flip);
            assert.strictEqual(foreign._tag, "SamlRecordNotFound");
            assert.strictEqual(
              Option.getOrThrow(yield* records.findById(grant, "c1")).name,
              "connection c1",
            );
          }),
        },
      ],
      race: [
        {
          name: "updates racing the connection's removal never bring it back, and never fail otherwise",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.create(input("c1", "org-1"));
            const outcomes = yield* raced([
              ...many((n) => records.update("org-1", "c1", { name: `renamed-${n}` })),
              records.remove("org-1", "c1"),
            ]);
            for (const outcome of outcomes) {
              assert.include(["", "SamlRecordNotFound"], failedWith(outcome));
              assert.isTrue(Exit.isSuccess(outcome) || failedWith(outcome) !== "");
            }
            assert.isFalse(yield* exists("c1"));
          }),
        },
      ],
    },
    refresh: {
      atomic: [
        {
          name: "rewrites what it names, and an unknown or foreign connection is SamlRecordNotFound",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.create(input("c1", "org-1"));
            const refreshed = yield* records.refresh("org-1", "c1", {
              ssoUrl: "https://idp-new.example.com/sso",
              idpCertificates: [certificate(idpNext)],
              sloUrl: null,
            });
            assert.strictEqual(refreshed.ssoUrl, "https://idp-new.example.com/sso");
            assert.deepStrictEqual(
              refreshed.idpCertificates.map((entry) => entry.fingerprint),
              [idpNext.fingerprint],
            );
            assert.isTrue(Option.isNone(refreshed.sloUrl));
            assert.strictEqual(refreshed.name, "connection c1");
            const stored = Option.getOrThrow(yield* records.findById(grant, "c1"));
            assert.deepStrictEqual(stored, refreshed);
            const missing = yield* records
              .refresh("org-1", "nope", { name: "x" })
              .pipe(Effect.flip);
            assert.strictEqual(missing._tag, "SamlRecordNotFound");
            const foreign = yield* records.refresh("org-2", "c1", { name: "x" }).pipe(Effect.flip);
            assert.strictEqual(foreign._tag, "SamlRecordNotFound");
          }),
        },
      ],
      race: [
        {
          name: "refreshes racing the connection's removal never bring it back, and never fail otherwise",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.create(input("c1", "org-1"));
            const outcomes = yield* raced([
              ...many((n) => records.refresh("org-1", "c1", { name: `refreshed-${n}` })),
              records.remove("org-1", "c1"),
            ]);
            for (const outcome of outcomes) {
              assert.include(["", "SamlRecordNotFound"], failedWith(outcome));
            }
            assert.isFalse(yield* exists("c1"));
          }),
        },
      ],
    },
    remove: {
      atomic: [
        {
          name: "deletes the connection with its SP keys and sessions; then SamlRecordNotFound",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.create(input("c1", "org-1"));
            yield* records.saveSpKey(spKey("k1", "c1"));
            yield* records.saveSpKey(spKey("k2", "other"));
            yield* records.saveSession({ sessionId: "s1", connectionId: "c1", nameId: "ada" });
            yield* records.saveSession({ sessionId: "s2", connectionId: "other", nameId: "ada" });
            const foreign = yield* records.remove("org-2", "c1").pipe(Effect.flip);
            assert.strictEqual(foreign._tag, "SamlRecordNotFound");
            yield* records.remove("org-1", "c1");
            assert.isFalse(yield* exists("c1"));
            assert.deepStrictEqual(yield* records.listSpKeys("c1"), []);
            assert.strictEqual((yield* records.listSpKeys("other")).length, 1);
            assert.isTrue(Option.isNone(yield* records.findSession("s1")));
            assert.isTrue(Option.isSome(yield* records.findSession("s2")));
            assert.strictEqual(
              (yield* records.remove("org-1", "c1").pipe(Effect.flip))._tag,
              "SamlRecordNotFound",
            );
          }),
        },
      ],
      race: [
        {
          name: "8 concurrent removals: exactly one removes, the others are SamlRecordNotFound",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.create(input("c1", "org-1"));
            yield* records.saveSpKey(spKey("k1", "c1"));
            yield* records.saveSession({ sessionId: "s1", connectionId: "c1", nameId: "ada" });
            const outcomes = yield* raced(many(() => records.remove("org-1", "c1")));
            assert.strictEqual(outcomes.filter(Exit.isSuccess).length, 1);
            assert.deepStrictEqual(
              outcomes.filter(Exit.isFailure).map(failedWith),
              many(() => "SamlRecordNotFound").slice(1),
            );
            assert.isFalse(yield* exists("c1"));
            assert.deepStrictEqual(yield* records.listSpKeys("c1"), []);
            assert.isTrue(Option.isNone(yield* records.findSession("s1")));
          }),
        },
      ],
    },
    saveSpKey: {
      write: [
        {
          name: "BEH-EA-314: a key is stored sealed and opens to what was saved",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            const saved = yield* records.saveSpKey(spKey("k1", "c1"));
            assert.strictEqual(
              Redacted.value(yield* SealedColumn.orDie(saved.privateKey.open)),
              "sealed-k1",
            );
            assert.strictEqual(saved.fingerprint, "fp-k1");
          }),
        },
      ],
    },
    listSpKeys: {
      list: {
        order: SamlRecords.spKeyOrder,
        arrange: Effect.gen(function* () {
          const records = yield* SamlRecords.SamlRecords;
          // The tied pair goes in by ascending id, so insertion order cannot pass for the descending tie, and the
          // earlier key holds the largest id, so an order by id alone cannot pass.
          const earlier = yield* records.saveSpKey(spKey(uuid(3), "c1"));
          yield* TestClock.adjust(Duration.millis(1));
          const tiedFirst = yield* records.saveSpKey(spKey(uuid(1), "c1"));
          const tiedSecond = yield* records.saveSpKey(spKey(uuid(2), "c1"));
          yield* records.saveSpKey(spKey(uuid(4), "other"));
          return {
            groups: [[earlier.id], [tiedFirst.id, tiedSecond.id]],
            listed: Effect.map(records.listSpKeys("c1"), (rows) => rows.map((row) => row.id)),
          };
        }),
        cases: [
          {
            name: "SP signing keys are listed newest first per connection",
            run: Effect.gen(function* () {
              const records = yield* SamlRecords.SamlRecords;
              yield* records.create(input("c1", "org-1"));
              yield* records.saveSpKey(spKey("k1", "c1"));
              yield* TestClock.adjust(Duration.seconds(1));
              yield* records.saveSpKey(spKey("k2", "c1"));
              yield* records.saveSpKey(spKey("k3", "other"));
              const listed = yield* records.listSpKeys("c1");
              assert.deepStrictEqual(
                listed.map((row) => row.id),
                ["k2", "k1"],
              );
              assert.strictEqual(
                Redacted.value(
                  yield* SealedColumn.orDie(
                    Option.getOrThrow(Option.fromNullishOr(listed[0])).privateKey.open,
                  ),
                ),
                "sealed-k2",
              );
              assert.strictEqual(
                DateTime.toEpochMillis(listed[0]?.notAfter ?? NOT_BEFORE),
                DateTime.toEpochMillis(NOT_AFTER),
              );
              assert.deepStrictEqual(yield* records.listSpKeys("nobody"), []);
            }),
          },
        ],
      },
    },
    saveSession: {
      atomic: [
        {
          name: "BEH-EA-315: saving the same session id again replaces its row rather than adding one",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.saveSession({
              sessionId: "s1",
              connectionId: "c1",
              nameId: "ada",
              nameIdFormat: "emailAddress",
              sessionIndex: "i1",
            });
            yield* records.saveSession({ sessionId: "s2", connectionId: "c1", nameId: "ada" });
            yield* records.saveSession({
              sessionId: "s1",
              connectionId: "c1",
              nameId: "ada",
              sessionIndex: "i1-again",
            });
            assert.deepStrictEqual(
              sessionIds(yield* records.findSessions({ connectionId: "c1", nameId: "ada" })),
              ["s1", "s2"],
            );
            const s1 = Option.getOrThrow(yield* records.findSession("s1"));
            assert.deepStrictEqual(s1.sessionIndex, Option.some("i1-again"));
            assert.isTrue(Option.isNone(s1.nameIdFormat));
          }),
        },
      ],
      race: [
        {
          name: "plan 24 C10: 8 concurrent saves of one session id all succeed and leave exactly one row",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            const outcomes = yield* raced(
              many((n) =>
                records.saveSession({
                  sessionId: "s1",
                  connectionId: "c1",
                  nameId: "ada",
                  sessionIndex: `i${n}`,
                }),
              ),
            );
            assert.strictEqual(outcomes.filter(Exit.isSuccess).length, RecordsContract.CONCURRENCY);
            const rows = yield* records.findSessions({ connectionId: "c1", nameId: "ada" });
            assert.strictEqual(rows.length, 1);
            assert.include(
              many((n) => `i${n}`),
              Option.getOrNull(rows[0]?.sessionIndex ?? Option.none()),
            );
          }),
        },
      ],
    },
    findSessions: {
      list: {
        order: SamlRecords.sessionOrder,
        arrange: Effect.gen(function* () {
          const records = yield* SamlRecords.SamlRecords;
          const save = (sessionId: string, nameId: string, connectionId = "c1") =>
            records.saveSession({ sessionId, connectionId, nameId });
          // The tied pair goes in by descending id, so insertion order cannot pass for id order, and the later
          // session holds the smallest id, so an order by id alone cannot pass.
          yield* save(uuid(3), "ada");
          yield* save(uuid(2), "ada");
          yield* save(uuid(4), "grace");
          yield* TestClock.adjust(Duration.millis(1));
          yield* save(uuid(1), "ada");
          return {
            groups: [[uuid(2), uuid(3)], [uuid(1)]],
            listed: Effect.map(
              records.findSessions({ connectionId: "c1", nameId: "ada" }),
              (rows) => rows.map((row) => row.sessionId),
            ),
          };
        }),
        cases: [
          {
            name: "BEH-EA-315: the sessions of one identity at one connection; with a SessionIndex, only that one",
            run: Effect.gen(function* () {
              const records = yield* SamlRecords.SamlRecords;
              yield* records.saveSession({
                sessionId: "s1",
                connectionId: "c1",
                nameId: "ada",
                sessionIndex: "i1",
              });
              yield* records.saveSession({
                sessionId: "s2",
                connectionId: "c1",
                nameId: "ada",
                sessionIndex: "i2",
              });
              yield* records.saveSession({ sessionId: "s3", connectionId: "c1", nameId: "grace" });
              yield* records.saveSession({
                sessionId: "s4",
                connectionId: "other",
                nameId: "ada",
                sessionIndex: "i1",
              });
              assert.deepStrictEqual(
                sessionIds(yield* records.findSessions({ connectionId: "c1", nameId: "ada" })),
                ["s1", "s2"],
              );
              assert.deepStrictEqual(
                sessionIds(
                  yield* records.findSessions({
                    connectionId: "c1",
                    nameId: "ada",
                    sessionIndex: "i2",
                  }),
                ),
                ["s2"],
              );
              assert.deepStrictEqual(
                yield* records.findSessions({ connectionId: "c1", nameId: "nobody" }),
                [],
              );
            }),
          },
        ],
      },
    },
    findSession: {
      read: [
        {
          name: "a session by its id, with its NameID format and SessionIndex when given",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.saveSession({
              sessionId: "s1",
              connectionId: "c1",
              nameId: "ada",
              nameIdFormat: "emailAddress",
              sessionIndex: "i1",
            });
            yield* records.saveSession({ sessionId: "s3", connectionId: "c1", nameId: "grace" });
            const s1 = Option.getOrThrow(yield* records.findSession("s1"));
            assert.deepStrictEqual(s1.nameIdFormat, Option.some("emailAddress"));
            assert.deepStrictEqual(s1.sessionIndex, Option.some("i1"));
            assert.strictEqual(s1.connectionId, "c1");
            const s3 = Option.getOrThrow(yield* records.findSession("s3"));
            assert.isTrue(Option.isNone(s3.sessionIndex));
            assert.isTrue(Option.isNone(yield* records.findSession("nope")));
          }),
        },
      ],
    },
    removeSession: {
      write: [
        {
          name: "removes one session row; removing it again is a no-op",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.saveSession({ sessionId: "s5", connectionId: "c1", nameId: "ada" });
            yield* records.saveSession({ sessionId: "s6", connectionId: "c1", nameId: "ada" });
            yield* records.removeSession("s5");
            assert.isTrue(Option.isNone(yield* records.findSession("s5")));
            assert.isTrue(Option.isSome(yield* records.findSession("s6")));
            yield* records.removeSession("s5");
          }),
        },
      ],
    },
    pruneSessions: {
      write: [
        {
          name: "drops the rows created before the cutoff, counts them, and keeps the newer ones",
          run: Effect.gen(function* () {
            const records = yield* SamlRecords.SamlRecords;
            yield* records.saveSession({ sessionId: "s1", connectionId: "c1", nameId: "ada" });
            yield* TestClock.adjust(Duration.days(2));
            yield* records.saveSession({ sessionId: "s2", connectionId: "c1", nameId: "ada" });
            yield* records.saveSession({ sessionId: "s3", connectionId: "c2", nameId: "grace" });
            yield* TestClock.adjust(Duration.days(3));
            yield* records.saveSession({ sessionId: "fresh", connectionId: "c1", nameId: "ada" });
            assert.strictEqual(
              yield* records.pruneSessions(
                grant,
                DateTime.subtract(yield* DateTime.now, { days: 2 }),
              ),
              3,
            );
            assert.isTrue(Option.isNone(yield* records.findSession("s2")));
            assert.isTrue(Option.isSome(yield* records.findSession("fresh")));
          }),
        },
      ],
    },
  },
  sql: [
    {
      name: "a failure deleting the SP keys rolls the connection's removal back",
      run: Effect.gen(function* () {
        const records = yield* SamlRecords.SamlRecords;
        yield* records.create(input("c1", "org-1"));
        yield* records.saveSpKey(spKey("k1", "c1"));
        yield* TestSql.injectFailure({
          name: "saml_key_delete_refused",
          table: "saml_sp_key",
          event: "DELETE",
        });
        const refused = yield* records.remove("org-1", "c1").pipe(Effect.flip);
        assert.strictEqual(refused._tag, "StoreUnavailable");
        assert.isTrue(yield* exists("c1"));
        assert.strictEqual((yield* records.listSpKeys("c1")).length, 1);
      }),
    },
  ],
  tenancy: {
    covers: ["saml_connection", "saml_sp_key", "saml_session"],
    cases: [
      { table: "saml_connection", insert: insertRow, methods: connectionMethods },
      { table: "saml_sp_key", insert: insertRow, methods: keyMethods },
      { table: "saml_session", insert: insertRow, methods: sessionMethods },
    ],
  },
});
