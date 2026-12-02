// CONN-03/CONN-05, phase 4 Wave 0 (architecture deepening batch 3): the Postgres race oracle for the OIDC connection
// store's claim and release order. Postgres only: without AWTHAQ_POSTGRES_URL the file is skipped, so `pnpm test`
// is unaffected. Each case forces its interleaving with a `pg_sleep` trigger created in the suite schema and dropped
// in a finalizer, then asserts outcome classes and final row counts, never which fiber finished first.
// Red against the pre-phase stores (a deadlock between the claim-then-row update and the row-then-release remove, the
// opposite-order owner-row deadlock between two organizations, and the deletion-vs-create orphan); green once 04-03
// (lock, sorted owner inserts) and 04-05 (claims-first lifecycle, in-lock re-check) land. Strengthened by the phase 4
// code review (IN-03): the deletion-vs-create case now gates its interleaving on advisory-lock waiters instead of
// wall-clock sleeps and asserts the create's outcome. The two cases that still race on `pg_sleep` margins assert
// outcome classes and final row counts that hold on either side of the race.
import { randomInt } from "node:crypto";
import { Auth, Users } from "@awthaq/core";
import { Rendezvous, TestAuth } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as SqlClient from "effect/sql/SqlClient";
import * as Organization from "../src/Organization.ts";
import * as OrganizationActor from "../src/OrganizationActor.ts";
import * as OrganizationConnections from "../src/OrganizationConnections.ts";
import * as OrganizationDirectory from "../src/OrganizationDirectory.ts";

const actor = OrganizationActor.application("OrganizationConnectionLifecycle.sql.test");

// The `RealLive` composition: the stores over the real SQL records, so it compiles unchanged when their requirements change.
const Live = Layer.mergeAll(
  OrganizationConnections.layerStore,
  OrganizationConnections.connectionsOnOrganizationDelete,
).pipe(
  Layer.provideMerge(OrganizationConnections.OrganizationConnections.layer),
  Layer.provideMerge(
    TestAuth.layer(Auth.make([Organization.Organization]), {
      records: "sql",
      suite: "organization_ConnectionLifecycleRace",
      services: Organization.config({}),
    }),
  ),
);

const oidcInput = (
  organizationId: string,
  emailDomains: ReadonlyArray<string>,
): OrganizationConnections.ConnectionCreateInput => ({
  organizationId,
  kind: "oidc",
  name: "Acme SSO",
  issuer: "https://idp.acme.example",
  discoveryUrl: "https://idp.acme.example/.well-known/openid-configuration",
  clientId: "client-1",
  clientSecret: Redacted.make("super-secret"),
  emailDomains,
});

const organization = (slug: string) =>
  Effect.flatMap(OrganizationDirectory.OrganizationDirectory, (directory) =>
    directory.create(actor, { owner: Users.UserId(`owner-${slug}`), name: slug, slug }),
  );

const create = (organizationId: string, emailDomains: ReadonlyArray<string>) =>
  Effect.flatMap(OrganizationConnections.OrganizationConnectionStore, (store) =>
    store.create(actor, oidcInput(organizationId, emailDomains)),
  );

/** `"ok"` for a success, else the failing `_tag` (`StoreUnavailable` is how a deadlock victim surfaces). */
const outcome = (exit: Exit.Exit<unknown, { readonly _tag: string }>) =>
  Exit.isSuccess(exit)
    ? "ok"
    : (Option.getOrUndefined(Exit.findErrorOption(exit))?._tag ?? "defect");

const countRows = (table: string, where: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql
      .unsafe(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)
      .pipe(Effect.orDie);
    const first = rows[0];
    return typeof first === "object" && first !== null && "n" in first ? Number(first.n) : -1;
  });

/** Runs `effect` with a trigger on `table` that sleeps before the write, dropped afterwards whatever happens. */
const withSleepTrigger =
  (options: {
    readonly name: string;
    readonly table: string;
    readonly event: "INSERT" | "UPDATE" | "DELETE";
    readonly scope: "ROW" | "STATEMENT";
    readonly seconds: number;
  }) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql
        .unsafe(
          `CREATE OR REPLACE FUNCTION ${options.name}() RETURNS trigger LANGUAGE plpgsql AS $$
           BEGIN PERFORM pg_sleep(${options.seconds}); RETURN ${options.scope === "ROW" ? "NEW" : "NULL"}; END $$`,
        )
        .pipe(Effect.orDie);
      yield* sql
        .unsafe(
          `CREATE TRIGGER ${options.name} BEFORE ${options.event} ON ${options.table}
           FOR EACH ${options.scope} EXECUTE FUNCTION ${options.name}()`,
        )
        .pipe(Effect.orDie);
      return yield* effect.pipe(
        Effect.ensuring(
          sql
            .unsafe(`DROP TRIGGER IF EXISTS ${options.name} ON ${options.table}`)
            .pipe(
              Effect.andThen(sql.unsafe(`DROP FUNCTION IF EXISTS ${options.name}()`)),
              Effect.orDie,
            ),
        ),
      );
    });

/** The advisory-lock key the latch trigger waits on: a plain number drawn per run, so two runs against one database never share it (and never one `SqlStore.atomically` derives: those hash text keys). */
const LATCH_KEY = randomInt(1, 2 ** 31);

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "OIDC connection lifecycle races (real Postgres, CONN-03/CONN-05)",
  () => {
    it.live(
      "an update racing a remove of the same connection ends with nothing left and no deadlock",
      () =>
        Effect.gen(function* () {
          const store = yield* OrganizationConnections.OrganizationConnectionStore;
          const org = yield* organization("a");
          const view = yield* create(org.id, ["one.example"]);

          const [updated, removed] = yield* withSleepTrigger({
            name: "race_sleep_connection_update",
            table: "organization_oauth_connection",
            event: "UPDATE",
            scope: "STATEMENT",
            seconds: 0.3,
          })(
            Effect.gen(function* () {
              const updating = yield* Effect.forkChild(
                Effect.exit(
                  store.update(actor, org.id, view.id, { emailDomains: ["two.example"] }),
                ),
              );
              yield* Effect.sleep(Duration.millis(50));
              const removal = yield* Effect.exit(store.remove(actor, org.id, view.id));
              return [yield* Fiber.join(updating), removal] as const;
            }),
          );

          const updateOutcome = outcome(updated);
          assert.deepStrictEqual(
            {
              remove: outcome(removed),
              update:
                updateOutcome === "ok" || updateOutcome === "ConnectionRecordNotFound"
                  ? "ok or ConnectionRecordNotFound"
                  : updateOutcome,
              storeUnavailable: [updated, removed].filter(
                (exit) => outcome(exit) === "StoreUnavailable",
              ).length,
              connectionRows: yield* countRows(
                "organization_oauth_connection",
                `id = '${view.id}'`,
              ),
              claimRows: yield* countRows(
                "organization_domain_claim",
                `"connectionId" = '${view.id}'`,
              ),
              ownerRows: yield* countRows(
                "organization_domain_owner",
                `"organizationId" = '${org.id}'`,
              ),
            },
            {
              remove: "ok",
              update: "ok or ConnectionRecordNotFound",
              storeUnavailable: 0,
              connectionRows: 0,
              claimRows: 0,
              ownerRows: 0,
            },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(Live)),
      { timeout: 30_000 },
    );

    it.live(
      "two organizations claiming the same two domains in opposite order: one wins, the other is refused, no deadlock",
      () =>
        Effect.gen(function* () {
          const first = yield* organization("a");
          const second = yield* organization("b");

          const [a, b] = yield* withSleepTrigger({
            name: "race_sleep_owner_insert",
            table: "organization_domain_owner",
            event: "INSERT",
            scope: "ROW",
            seconds: 0.3,
          })(
            Effect.all(
              [
                Effect.exit(create(first.id, ["x.example", "y.example"])),
                Effect.exit(create(second.id, ["y.example", "x.example"])),
              ],
              { concurrency: 2 },
            ),
          );

          const sql = yield* SqlClient.SqlClient;
          const owners = yield* sql
            .unsafe<{ readonly domain: string; readonly organizationId: string }>(
              `SELECT domain, "organizationId" FROM organization_domain_owner
               WHERE domain IN ('x.example', 'y.example') ORDER BY domain`,
            )
            .pipe(Effect.orDie);
          const winner = outcome(a) === "ok" ? first.id : second.id;
          assert.deepStrictEqual(
            {
              storeUnavailable: [a, b].filter((exit) => outcome(exit) === "StoreUnavailable")
                .length,
              outcomes: [outcome(a), outcome(b)].toSorted(),
              owners: owners.map((row) => ({
                domain: row.domain,
                winner: row.organizationId === winner,
              })),
            },
            {
              storeUnavailable: 0,
              outcomes: ["ConnectionDomainTaken", "ok"],
              owners: [
                { domain: "x.example", winner: true },
                { domain: "y.example", winner: true },
              ],
            },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(Live)),
      { timeout: 30_000 },
    );

    it.live(
      "an organization deletion racing a create for it leaves no connection, claim or owner row behind, and the create is refused",
      () =>
        Effect.gen(function* () {
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const org = yield* organization("a");
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);

          // The interleaving is forced by what each session waits on, not by elapsed time: the deletion takes the
          // organization's live gate exclusively and then blocks at the organization-row delete on the latch; the
          // create passes its early check (the deletion is uncommitted) and waits for the gate in shared mode;
          // only then does the latch open. The create must see the committed deletion in the gate's re-check.
          const [deleted, created] = yield* Rendezvous.withLatchTrigger({
            name: "race_latch_org_delete",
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
                Effect.exit(create(org.id, ["acme.example"])),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(`organization_live:org:${org.id}`, {
                mode: "shared",
              });
              yield* latch.release;
              return [yield* Fiber.join(deleting), yield* Fiber.join(creating)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );

          assert.deepStrictEqual(
            {
              delete: outcome(deleted),
              create: outcome(created),
              connectionRows: yield* countRows(
                "organization_oauth_connection",
                `"organizationId" = '${org.id}'`,
              ),
              claimRows: yield* countRows(
                "organization_domain_claim",
                `"organizationId" = '${org.id}'`,
              ),
              ownerRows: yield* countRows(
                "organization_domain_owner",
                `"organizationId" = '${org.id}'`,
              ),
            },
            {
              delete: "ok",
              create: "InvalidConnection",
              connectionRows: 0,
              claimRows: 0,
              ownerRows: 0,
            },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(Live)),
      { timeout: 30_000 },
    );

    // Green-only: before the gate this create waits on the claim lock the deleter holds and no gate waiter appears.
    it.live(
      "a create holding the gate commits, then the deletion that waited at the gate removes its connection, claim and owner rows",
      () =>
        Effect.gen(function* () {
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const org = yield* organization("a");
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);

          // The create takes the gate, claims, and parks at the connection insert on the latch; the deletion must
          // wait for the gate (exclusive); only then does the latch open.
          const [created, deleted] = yield* Rendezvous.withLatchTrigger({
            name: "race_latch_connection_insert",
            table: "organization_oauth_connection",
            event: "INSERT",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const creating = yield* Effect.forkChild(
                Effect.exit(create(org.id, ["acme.example"])),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(`organization_live:org:${org.id}`, {
                mode: "exclusive",
              });
              yield* latch.release;
              return [yield* Fiber.join(creating), yield* Fiber.join(deleting)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );

          assert.deepStrictEqual(
            {
              create: outcome(created),
              delete: outcome(deleted),
              connectionRows: yield* countRows(
                "organization_oauth_connection",
                `"organizationId" = '${org.id}'`,
              ),
              claimRows: yield* countRows(
                "organization_domain_claim",
                `"organizationId" = '${org.id}'`,
              ),
              ownerRows: yield* countRows(
                "organization_domain_owner",
                `"organizationId" = '${org.id}'`,
              ),
            },
            // The create commits first and the deletion's cascade then removes everything it wrote.
            { create: "ok", delete: "ok", connectionRows: 0, claimRows: 0, ownerRows: 0 },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(Live)),
      { timeout: 30_000 },
    );

    // Green-only: before the gate this update waits on the claim lock the deleter holds and no gate waiter appears.
    it.live(
      "a domain-claiming update racing a held deletion is refused and leaves no claim or owner row",
      () =>
        Effect.gen(function* () {
          const store = yield* OrganizationConnections.OrganizationConnectionStore;
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const org = yield* organization("a");
          const view = yield* create(org.id, ["one.example"]);
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);

          const [deleted, updated] = yield* Rendezvous.withLatchTrigger({
            name: "race_latch_org_delete_update",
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
                Effect.exit(
                  store.update(actor, org.id, view.id, { emailDomains: ["two.example"] }),
                ),
              );
              yield* Effect.raceFirst(
                Rendezvous.waitForAdvisoryWaiter(`organization_live:org:${org.id}`, {
                  mode: "shared",
                }),
                Effect.asVoid(Fiber.await(updating)),
              );
              yield* latch.release;
              return [yield* Fiber.join(deleting), yield* Fiber.join(updating)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );

          assert.deepStrictEqual(
            {
              delete: outcome(deleted),
              update: outcome(updated),
              claimRows: yield* countRows(
                "organization_domain_claim",
                `"organizationId" = '${org.id}'`,
              ),
              ownerRows: yield* countRows(
                "organization_domain_owner",
                `"organizationId" = '${org.id}'`,
              ),
            },
            { delete: "ok", update: "InvalidConnection", claimRows: 0, ownerRows: 0 },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(Live)),
      { timeout: 30_000 },
    );
  },
);
