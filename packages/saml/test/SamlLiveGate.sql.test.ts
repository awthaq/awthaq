// Phase 14.1 (live-gate census F1a and F1b, D-01, D-11, D-13): the SAML SP signing key is written inside the gated
// connection unit, and the Single Logout session record of a sign-in is written under the organization's live gate.
// Before, `create` and `update` generated the key after `OrganizationConnectionLifecycle` returned, so an organization
// deletion committed in between left a sealed private key behind (and a failed key generation left a saved connection);
// likewise the sign-in continuation wrote its `saml_session` row with no gate, so a deletion committed in between left
// a session record (name id, session index) for a deleted organization.
// Rules R13 to R20 and their recorded red and green outcomes are in
// `.planning/phases/14.1-address-tech-debt-live-gate-census-f1-f7/14.1-GO-NO-GO.md`. Without AWTHAQ_POSTGRES_URL the
// Postgres block is skipped, so `pnpm test` runs R19 and R20 only. Each Postgres case parks one fiber inside its unit with a
// statement latch (`Rendezvous.holdAdvisoryLatch` + `withLatchTrigger`), runs the other operation, waits on a lock
// waiter (never on time), releases, and asserts one composite object of outcome classes and row counts. Key material is
// never read: only rows are counted.
import { randomInt } from "node:crypto";
import { Hooks } from "@awthaq/core";
import { OrganizationActor, OrganizationDirectory, Organization } from "@awthaq/organization";
import { Rendezvous, TestAuth } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as Saml from "../src/Saml.ts";
import * as SamlConnections from "../src/SamlConnections.ts";
import { idp } from "./samlFixtures.ts";
import {
  IDP_ENTITY_ID,
  SamlLiveSql,
  atNow,
  idpResponse,
  ownerPrincipal,
  seedConnection,
  startLogin,
} from "./support.ts";

const actor = OrganizationActor.application("SamlLiveGate.sql.test");

/** `"ok"` for a success, else the failing `_tag`, `"defect"` for a die. */
const outcome = (exit: Exit.Exit<unknown, { readonly _tag: string }>) =>
  Exit.isSuccess(exit)
    ? "ok"
    : (Option.getOrUndefined(Exit.findErrorOption(exit))?._tag ?? "defect");

const countRows = (table: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql.unsafe(`SELECT COUNT(*) AS n FROM ${table}`).pipe(Effect.orDie);
    const first = rows[0];
    return typeof first === "object" && first !== null && "n" in first ? Number(first.n) : -1;
  });

/** A plain number drawn per run, so two runs against one database never share it (and never a hashed text key). */
const LATCH_KEY = randomInt(1, 2 ** 31);

/** The organization live gate's key: `organization_live:org:<id>` (ADR-EA-041 decision 10), hashed as `SqlStore.atomically` does. */
const gateKey = (organizationId: string) => `organization_live:org:${organizationId}`;

/** A signing connection's input for `organizationId`, trusting the fixture IdP. */
const signingInput = (organizationId: string) => ({
  organizationId,
  name: "Acme Okta",
  idp: {
    entityId: IDP_ENTITY_ID,
    ssoUrl: "https://idp.example.com/sso",
    certificates: [idp.cert],
  },
  emailDomains: ["acme.example"],
  authnRequestsSigned: true,
});

/** An ACS sign-in through `connectionId` as the browser and the IdP play it; `fresh` brackets the assertion around the real clock (`it.live`). */
const acsSignIn = (connectionId: string, fresh: boolean) =>
  Effect.gen(function* () {
    const saml = yield* Saml.Saml;
    const started = yield* startLogin(connectionId);
    const now = Date.now();
    return yield* saml.acs({
      samlResponse: idpResponse(
        started,
        connectionId,
        fresh
          ? {
              notBefore: new Date(now - 60_000).toISOString(),
              notOnOrAfter: new Date(now + 300_000).toISOString(),
            }
          : {},
      ),
      cookieState: started.state,
    });
  });

/** An organization and the services, on a per-case schema; the arrangement runs before any trigger exists. */
const world = (suite: string) => {
  const layer = SamlLiveSql(suite);
  const arrange = Effect.gen(function* () {
    const directory = yield* OrganizationDirectory.OrganizationDirectory;
    const organization = yield* Organization.Organization;
    const store = yield* SamlConnections.SamlConnectionStore;
    const org = yield* organization.create({
      caller: ownerPrincipal,
      name: "Acme",
      slug: "acme",
    });
    return { directory, store, org };
  }).pipe(Effect.orDie);
  return { layer, arrange };
};

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "SAML writes racing organization deletion (real Postgres, phase 14.1 F1a and F1b)",
  () => {
    it.live(
      "R13 F1a: a signing create parked at its key insert while the organization is deleted leaves no key and no connection",
      () => {
        const { layer, arrange } = world("saml_LiveGate_r13");
        return Effect.gen(function* () {
          const { directory, store, org } = yield* arrange;
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          // Installed after the arrangement, so the arrangement's own inserts are not parked.
          const [created, deleted] = yield* Rendezvous.withLatchTrigger({
            name: "saml_live_gate_r13",
            table: "saml_sp_key",
            event: "INSERT",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const creating = yield* Effect.forkChild(
                Effect.exit(store.create(signingInput(org.id))),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              // Before the fix the deletion finds no gate holder and exits; after it, it waits for the gate.
              yield* Effect.raceFirst(
                Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), {
                  mode: "exclusive",
                }),
                Effect.asVoid(Fiber.await(deleting)),
              );
              yield* latch.release;
              return [yield* Fiber.join(creating), yield* Fiber.join(deleting)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              created: outcome(created),
              deleted: outcome(deleted),
              keyRows: yield* countRows("saml_sp_key"),
              connectionRows: yield* countRows("saml_connection"),
            },
            { created: "ok", deleted: "ok", keyRows: 0, connectionRows: 0 },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    // Green-only (the create's lifecycle is already gated): pins that the key generation moved into the unit without
    // losing the refusal.
    it.live(
      "R14 F1a: a signing create racing a deletion parked at its organization delete is refused, no key, no connection",
      () => {
        const { layer, arrange } = world("saml_LiveGate_r14");
        return Effect.gen(function* () {
          const { directory, store, org } = yield* arrange;
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [deleted, created] = yield* Rendezvous.withLatchTrigger({
            name: "saml_live_gate_r14",
            table: "organization_org",
            event: "DELETE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const creating = yield* Effect.forkChild(
                Effect.exit(store.create(signingInput(org.id))),
              );
              yield* Effect.raceFirst(
                Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), {
                  mode: "shared",
                }),
                Effect.asVoid(Fiber.await(creating)),
              );
              yield* latch.release;
              return [yield* Fiber.join(deleting), yield* Fiber.join(creating)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              deleted: outcome(deleted),
              created: outcome(created),
              keyRows: yield* countRows("saml_sp_key"),
              connectionRows: yield* countRows("saml_connection"),
            },
            {
              deleted: "ok",
              created: "InvalidSamlConnection",
              keyRows: 0,
              connectionRows: 0,
            },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live(
      "R15 F1a D-11: a signing update naming no domain, parked at its key insert while the organization is deleted, leaves no key",
      () => {
        const { layer, arrange } = world("saml_LiveGate_r15");
        return Effect.gen(function* () {
          const { directory, store, org } = yield* arrange;
          const { connection } = yield* seedConnection({
            organizationId: org.id,
            authnRequestsSigned: false,
          }).pipe(Effect.orDie);
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [updated, deleted] = yield* Rendezvous.withLatchTrigger({
            name: "saml_live_gate_r15",
            table: "saml_sp_key",
            event: "INSERT",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const updating = yield* Effect.forkChild(
                Effect.exit(store.update(connection.id, { authnRequestsSigned: true })),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              yield* Effect.raceFirst(
                Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), {
                  mode: "exclusive",
                }),
                Effect.asVoid(Fiber.await(deleting)),
              );
              yield* latch.release;
              return [yield* Fiber.join(updating), yield* Fiber.join(deleting)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              updated: outcome(updated),
              deleted: outcome(deleted),
              keyRows: yield* countRows("saml_sp_key"),
              connectionRows: yield* countRows("saml_connection"),
            },
            { updated: "ok", deleted: "ok", keyRows: 0, connectionRows: 0 },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live(
      "R16 D-11: a signing update naming no domain racing a deletion parked at its organization delete is refused, no key",
      () => {
        const { layer, arrange } = world("saml_LiveGate_r16");
        return Effect.gen(function* () {
          const { directory, store, org } = yield* arrange;
          const { connection } = yield* seedConnection({
            organizationId: org.id,
            authnRequestsSigned: false,
          }).pipe(Effect.orDie);
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [deleted, updated] = yield* Rendezvous.withLatchTrigger({
            name: "saml_live_gate_r16",
            table: "organization_org",
            event: "DELETE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const updating = yield* Effect.forkChild(
                Effect.exit(store.update(connection.id, { authnRequestsSigned: true })),
              );
              // Before the fix the update waits on the connection row the deletion already deleted; after it, at the gate.
              yield* Effect.raceAll([
                Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), {
                  mode: "shared",
                }),
                Rendezvous.waitForRowLockWaiter("saml_connection"),
                Effect.asVoid(Fiber.await(updating)),
              ]);
              yield* latch.release;
              return [yield* Fiber.join(deleting), yield* Fiber.join(updating)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              deleted: outcome(deleted),
              updated: outcome(updated),
              keyRows: yield* countRows("saml_sp_key"),
              connectionRows: yield* countRows("saml_connection"),
            },
            {
              deleted: "ok",
              updated: "InvalidSamlConnection",
              keyRows: 0,
              connectionRows: 0,
            },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live.fails(
      "R17 F1b: an ACS sign-in parked at its session record insert while the organization is deleted leaves no session record",
      () => {
        const { layer, arrange } = world("saml_LiveGate_r17");
        return Effect.gen(function* () {
          const { directory, org } = yield* arrange;
          const { connection } = yield* seedConnection({ organizationId: org.id }).pipe(
            Effect.orDie,
          );
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [signedIn, deleted] = yield* Rendezvous.withLatchTrigger({
            name: "saml_live_gate_r17",
            table: "saml_session",
            event: "INSERT",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const signing = yield* Effect.forkChild(Effect.exit(acsSignIn(connection.id, true)));
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              // Before the fix the deletion finds no gate holder and exits; after it, it waits for the gate.
              yield* Effect.raceFirst(
                Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), {
                  mode: "exclusive",
                }),
                Effect.asVoid(Fiber.await(deleting)),
              );
              yield* latch.release;
              return [yield* Fiber.join(signing), yield* Fiber.join(deleting)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              signedIn: outcome(signedIn),
              deleted: outcome(deleted),
              sessionRows: yield* countRows("saml_session"),
              orgRows: yield* countRows("organization_org"),
            },
            { signedIn: "ok", deleted: "ok", sessionRows: 0, orgRows: 0 },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live.fails(
      "R18 F1b: an ACS sign-in racing a deletion parked at its organization delete succeeds and records no session",
      () => {
        const { layer, arrange } = world("saml_LiveGate_r18");
        return Effect.gen(function* () {
          const { directory, org } = yield* arrange;
          const { connection } = yield* seedConnection({ organizationId: org.id }).pipe(
            Effect.orDie,
          );
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [deleted, signedIn] = yield* Rendezvous.withLatchTrigger({
            name: "saml_live_gate_r18",
            table: "organization_org",
            event: "DELETE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const signing = yield* Effect.forkChild(Effect.exit(acsSignIn(connection.id, true)));
              // Before the fix the sign-in runs to its end (or waits on the connection row the deletion removed); after
              // it, it waits at the gate.
              yield* Effect.raceAll([
                Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), {
                  mode: "shared",
                }),
                Rendezvous.waitForRowLockWaiter("saml_connection"),
                Effect.asVoid(Fiber.await(signing)),
              ]);
              yield* latch.release;
              return [yield* Fiber.join(deleting), yield* Fiber.join(signing)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              deleted: outcome(deleted),
              signedIn: outcome(signedIn),
              sessionRows: yield* countRows("saml_session"),
              orgRows: yield* countRows("organization_org"),
            },
            { deleted: "ok", signedIn: "ok", sessionRows: 0, orgRows: 0 },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(layer));
      },
      { timeout: 30_000 },
    );
  },
);

// R19, SQLite only (the hook tap and the sequential removal need no Postgres): the organization is removed after the ACS
// checked the connection and before the continuation records the session, which `BeforeSessionIssue` (run after the
// ACS's own check and before the continuation) lets a tap do once, through the real API.
describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] !== undefined)(
  "SAML session record for a removed organization (SQLite, phase 14.1 F1b)",
  () => {
    it.effect.fails(
      "R19 F1b twin: an organization removed between the ACS check and the continuation leaves no session record and the sign-in succeeds",
      () => {
        const { layer, arrange } = world("saml_LiveGate_r19");
        let removeOrganization: Effect.Effect<void> = Effect.void;
        // Runs once: the stored effect, then nothing.
        const tap = Hooks.BeforeSessionIssue.tap(() =>
          Effect.suspend(() => {
            const run = removeOrganization;
            removeOrganization = Effect.void;
            return Effect.as(run, Option.none());
          }),
        );
        return Effect.gen(function* () {
          yield* atNow;
          const { org } = yield* arrange;
          const { connection } = yield* seedConnection({ organizationId: org.id }).pipe(
            Effect.orDie,
          );
          const sql = yield* SqlClient.SqlClient;
          removeOrganization = sql
            .unsafe(`DELETE FROM organization_org WHERE id = '${org.id}'`)
            .pipe(Effect.orDie, Effect.asVoid);
          const signedIn = yield* Effect.exit(acsSignIn(connection.id, false));
          assert.deepStrictEqual(
            { signedIn: outcome(signedIn), sessionRows: yield* countRows("saml_session") },
            { signedIn: "ok", sessionRows: 0 },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(tap.pipe(Layer.provideMerge(layer))));
      },
    );
  },
);

// R20, SQLite only (the raising trigger is SQLite dialect; Postgres exercises the same unit through R13 to R16): the
// key and the connection are one unit, so a key generation that fails during a signing create leaves no connection.
describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] !== undefined)(
  "SAML signing create is one unit with its key (SQLite, phase 14.1 F1a)",
  () => {
    it.effect(
      "R20 F1a twin: a failing key insert fails the create and leaves no connection and no key",
      () => {
        const { layer, arrange } = world("saml_LiveGate_r20");
        return Effect.gen(function* () {
          const { store, org } = yield* arrange;
          const sql = yield* SqlClient.SqlClient;
          yield* sql
            .unsafe(
              `CREATE TRIGGER zz141_r20 BEFORE INSERT ON saml_sp_key BEGIN SELECT RAISE(ABORT, 'r20'); END`,
            )
            .pipe(Effect.orDie);
          const created = yield* Effect.exit(store.create(signingInput(org.id))).pipe(
            Effect.ensuring(Effect.orDie(sql.unsafe(`DROP TRIGGER zz141_r20`))),
          );
          assert.deepStrictEqual(
            {
              created: outcome(created),
              connectionRows: yield* countRows("saml_connection"),
              keyRows: yield* countRows("saml_sp_key"),
            },
            { created: "StoreUnavailable", connectionRows: 0, keyRows: 0 },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(layer));
      },
    );
  },
);
