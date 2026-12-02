// F-04-01 (CONN-F1), Postgres only (skipped without AWTHAQ_POSTGRES_URL): an organization deletion racing a SCIM
// connection create leaves no connection behind, and the create is refused. The interleaving is forced by what each
// session waits on (an advisory-lock waiter), not by elapsed time: the deletion takes the organization's live gate
// exclusively and blocks at the organization-row delete on a latch; the create passes its early check (the deletion
// is uncommitted); the latch opens only once the create waits for the gate in shared mode, so it must see the
// committed deletion in the gate's re-check.
import { randomInt } from "node:crypto";
import { OrganizationActor, OrganizationDirectory } from "@awthaq/organization";
import { Users } from "@awthaq/core";
import { Rendezvous, TestAuth } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as ScimConnections from "../src/ScimConnections.ts";
import { ScimLiveSql } from "./support.ts";

const actor = OrganizationActor.application("ScimConnectionGate.sql.test");

/** `"ok"` for a success, else the failing `_tag`. */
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

/** The advisory-lock key the latch trigger waits on: a plain number drawn per run, so two runs against one database never share it (and never one `SqlStore.atomically` derives: those hash text keys). */
const LATCH_KEY = randomInt(1, 2 ** 31);

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "SCIM connection create versus organization deletion (real Postgres, F-04-01)",
  () => {
    it.live(
      "a deletion racing a create leaves no SCIM connection behind, and the create is refused",
      () =>
        Effect.gen(function* () {
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const store = yield* ScimConnections.ScimConnectionStore;
          const org = yield* directory.create(actor, {
            owner: Users.UserId("owner-race"),
            name: "race",
            slug: "race",
          });
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [deleted, created] = yield* Rendezvous.withLatchTrigger({
            name: "scim_race_latch_org_delete",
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
                Effect.exit(store.create({ organizationId: org.id, name: "racer" })),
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
              connectionRows: yield* countRows("scim_connection", `"organizationId" = '${org.id}'`),
            },
            {
              delete: "ok",
              create: "InvalidScimConnection",
              connectionRows: 0,
            },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(ScimLiveSql("scim_connection_gate_race"))),
      { timeout: 30_000 },
    );

    // Green-only: before the gate the deleter waits on the claim lock this create holds and no gate waiter appears.
    it.live(
      "a create holding the gate commits, then the deletion that waited at the gate removes the connection",
      () =>
        Effect.gen(function* () {
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const store = yield* ScimConnections.ScimConnectionStore;
          const org = yield* directory.create(actor, {
            owner: Users.UserId("owner-hold"),
            name: "hold",
            slug: "hold",
          });
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          // The create takes the gate and parks at the connection insert on the latch; the deletion must wait
          // for the gate (exclusive); only then does the latch open.
          const [created, deleted] = yield* Rendezvous.withLatchTrigger({
            name: "scim_hold_latch_connection_insert",
            table: "scim_connection",
            event: "INSERT",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const creating = yield* Effect.forkChild(
                Effect.exit(store.create({ organizationId: org.id, name: "holder" })),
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
              connectionRows: yield* countRows("scim_connection", `"organizationId" = '${org.id}'`),
            },
            // The create commits first and the SCIM deletion contribution then removes the row.
            { create: "ok", delete: "ok", connectionRows: 0 },
          );
        }).pipe(TestAuth.withoutRequest, Effect.provide(ScimLiveSql("scim_connection_gate_hold"))),
      { timeout: 30_000 },
    );
  },
);
