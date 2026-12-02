// LIVE-03 (phase 11), Postgres only (skipped without AWTHAQ_POSTGRES_URL): a SCIM user provisioning is a nested unit.
// `Scim.createUser` adds the member inside `SignUp.createWith`'s transaction, so the organization's liveness check
// (`BeforeAddMember` runs after it) is separated from the membership insert by the veto hook. The case parks the
// provisioning in that hook while the organization is deleted, and expects no user, no membership and no
// `scim_resource` row behind, and the refusal SCIM gives for an organization that is gone. Postgres only because on
// SQLite the parked create holds the client's one transaction permit and the deletion would wait on it (no
// interleaving to force). The gate (plan 11-02, wired into the unit by 11-03) turns it green.
import { OrganizationActor, OrganizationDirectory, OrganizationHooks } from "@awthaq/organization";
import { Rendezvous } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as Scim from "../src/Scim.ts";
import { ScimLiveSql, seedConnection } from "./support.ts";

const actor = OrganizationActor.application("ScimLiveGate.sql.test");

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

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "SCIM user provisioning racing organization deletion (real Postgres, LIVE-03)",
  () => {
    it.effect(
      "a provisioning parked in BeforeAddMember while the organization is deleted leaves no user, membership or mapping, and is refused",
      () => {
        // `first` = the provisioning is past its liveness check, `second` = the deletion has committed.
        const first = Effect.runSync(Rendezvous.make(2));
        const second = Effect.runSync(Rendezvous.make(2));
        const hold = <A>(input: A) =>
          first.arrive.pipe(Effect.andThen(second.arrive), Effect.as(input));
        return Effect.gen(function* () {
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const scim = yield* Scim.Scim;
          const { organizationId, connection } = yield* seedConnection("live-gate");
          const creating = yield* Effect.forkChild(
            Effect.exit(scim.createUser(connection, { userName: "ada@acme.example" })),
          );
          yield* first.arrive;
          const deleted = outcome(yield* Effect.exit(directory.delete(actor, { organizationId })));
          yield* second.arrive;
          const create = outcome(yield* Fiber.join(creating));
          assert.deepStrictEqual(
            {
              create,
              deleted,
              users: yield* countRows("users", `email = 'ada@acme.example'`),
              memberships: yield* countRows(
                "organization_membership",
                `"organizationId" = '${organizationId}'`,
              ),
              links: yield* countRows("scim_resource", `"scimConnectionId" = '${connection.id}'`),
            },
            { create: "ScimForbidden", deleted: "ok", users: 0, memberships: 0, links: 0 },
          );
        }).pipe(
          Effect.provide(
            ScimLiveSql("scim_live_gate", {}, OrganizationHooks.BeforeAddMember.tap(hold)),
          ),
        );
      },
      // A provisioning that fails before the hook would wait on `first` forever, and `it.effect` runs under TestClock,
      // so `Effect.timeout` never fires: the Vitest timeout interrupts it instead.
      { timeout: 30_000 },
    );
  },
);

// LIVE-04 (phase 11): no veto hook runs while a SCIM unit holds the organization's gate. Each tap records whether the
// session running it holds the gate key. User provisioning runs `BeforeAddMember` before the gate and only deferred
// observe hooks after it; `SignUp.createWith` runs `BeforeSignUp` outside its transaction (no organization id in
// reach), so no other veto runs inside that unit. Group create runs its roster vetoes before the gate (11-05).
describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "SCIM veto hooks never run under the gate (real Postgres, LIVE-04)",
  () => {
    const tapped = [
      "BeforeAddMember",
      "BeforeCreateTeam",
      "BeforeAddTeamMember",
      "BeforeRemoveTeamMember",
      "BeforeUpdateTeam",
    ];
    // LIVE-04 (LIVE-03 harness): held until applyGroupChanges runs no veto after the gate (11-06); flip in that commit.
    it.live.fails(
      "no veto hook runs while a SCIM unit holds the organization gate",
      () => {
        const recorded: Array<{ readonly hook: string; readonly held: boolean }> = [];
        // Armed once the connection exists, so the arrangement's own writes are not recorded.
        let armed = false;
        const probe =
          (hook: string) =>
          <A extends { readonly organizationId: string }>(input: A): Effect.Effect<A> =>
            Effect.gen(function* () {
              if (armed) {
                recorded.push({
                  hook,
                  held: yield* Rendezvous.holdsAdvisoryLock(
                    `organization_live:org:${input.organizationId}`,
                  ),
                });
              }
              return input;
            });
        const taps = Layer.mergeAll(
          OrganizationHooks.BeforeAddMember.tap(probe("BeforeAddMember")),
          OrganizationHooks.BeforeCreateTeam.tap(probe("BeforeCreateTeam")),
          OrganizationHooks.BeforeAddTeamMember.tap(probe("BeforeAddTeamMember")),
          OrganizationHooks.BeforeRemoveTeamMember.tap(probe("BeforeRemoveTeamMember")),
          OrganizationHooks.BeforeUpdateTeam.tap(probe("BeforeUpdateTeam")),
        );
        return Effect.gen(function* () {
          const scim = yield* Scim.Scim;
          const { connection } = yield* seedConnection("live-gate-veto");
          armed = true;
          const ada = (yield* scim.createUser(connection, { userName: "ada@acme.example" })).id;
          const bo = (yield* scim.createUser(connection, { userName: "bo@acme.example" })).id;
          const group = yield* scim.createGroup(connection, {
            displayName: "Eng",
            members: [{ value: ada }],
          });
          yield* scim.patchGroup(connection, group.id, {
            Operations: [
              { op: "add", path: "members", value: [{ value: bo }] },
              { op: "remove", path: `members[value eq "${ada}"]` },
              { op: "replace", path: "displayName", value: "Platform" },
            ],
          });
          yield* scim.replaceGroup(connection, group.id, {
            displayName: "Infra",
            members: [{ value: ada }],
          });
          const seen = new Set(recorded.map((entry) => entry.hook));
          assert.deepStrictEqual(
            {
              held: recorded.filter((entry) => entry.held).map((entry) => entry.hook),
              missing: tapped.filter((hook) => !seen.has(hook)),
            },
            { held: [], missing: [] },
          );
        }).pipe(Effect.provide(ScimLiveSql("scim_live_gate_veto", {}, taps)));
      },
      { timeout: 30_000 },
    );
  },
);
