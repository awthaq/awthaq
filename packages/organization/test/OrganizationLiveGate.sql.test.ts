// BASE-02, phase 8 of architecture deepening batch 4: can a member-create or a team-create that has passed its
// liveness check still insert into an organization that deletion removed meanwhile? Postgres only: without
// AWTHAQ_POSTGRES_URL the file is skipped, so `pnpm test` is unaffected. Each case parks a create in its veto hook
// (after `requireActive`, before the insert) with two `Rendezvous.make(2)` meetings while `OrganizationDirectory.delete`
// commits, then asserts one composite object of outcome classes and row counts, never which fiber finished first.
// Held with `it.effect.fails` until LIVE-03; the rule and the recorded outcome are in
// `.planning/phases/08-baseline-and-go-no-go-measurements/08-GO-NO-GO.md`.
import { Auth, Users } from "@awthaq/core";
import { Rendezvous, TestAuth } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as Organization from "../src/Organization.ts";
import * as OrganizationActor from "../src/OrganizationActor.ts";
import * as OrganizationDirectory from "../src/OrganizationDirectory.ts";
import * as OrganizationHooks from "../src/OrganizationHooks.ts";
import * as OrganizationMembers from "../src/OrganizationMembers.ts";
import * as OrganizationTeams from "../src/OrganizationTeams.ts";

const built = Auth.make([Organization.Organization]);
const actor = OrganizationActor.application("OrganizationLiveGate.sql.test");
const unbounded = OrganizationActor.Bound.Unbounded();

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

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "organization child writes racing organization deletion (real Postgres, BASE-02, go/no-go for LIVE-01/03)",
  () => {
    // LIVE-03 turns this green: flip it.effect.fails to it.effect in the same commit as the gate.
    it.effect.fails(
      "member-create parked past its liveness check while the organization is deleted leaves no member row and is refused",
      () => {
        // The meetings are made before the layer so the hook closes over them: `first` = the create is past its check,
        // `second` = the delete has committed.
        const first = Effect.runSync(Rendezvous.make(2));
        const second = Effect.runSync(Rendezvous.make(2));
        const hold = <A>(input: A) =>
          first.arrive.pipe(Effect.andThen(second.arrive), Effect.as(input));
        return Effect.gen(function* () {
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const members = yield* OrganizationMembers.OrganizationMembers;
          const org = yield* directory.create(actor, {
            owner: Users.UserId("owner-gate-member"),
            name: "gate-member",
            slug: "gate-member",
          });
          const creating = yield* Effect.forkChild(
            Effect.exit(
              members.add(actor, {
                organizationId: org.id,
                userId: Users.UserId("u1"),
                role: ["member"],
                bound: unbounded,
              }),
            ),
          );
          yield* first.arrive;
          const deleted = outcome(
            yield* Effect.exit(directory.delete(actor, { organizationId: org.id })),
          );
          yield* second.arrive;
          const create = outcome(yield* Fiber.join(creating));
          const childRows = yield* countRows(
            "organization_membership",
            `"organizationId" = '${org.id}'`,
          );
          const orgRows = yield* countRows("organization_org", `id = '${org.id}'`);
          assert.deepStrictEqual(
            { create, deleted, childRows, orgRows },
            { create: "OrganizationNotFound", deleted: "ok", childRows: 0, orgRows: 0 },
          );
        }).pipe(
          Effect.provide(
            TestAuth.layer(built, {
              records: "sql",
              suite: "organization_LiveGate_member",
              services: Organization.config({}),
              taps: OrganizationHooks.BeforeAddMember.tap(hold),
            }),
          ),
        );
      },
      // A create that fails before the hook would wait on `first` forever, and `it.effect` runs under TestClock, so
      // `Effect.timeout` never fires: the Vitest timeout interrupts it instead.
      { timeout: 30_000 },
    );

    // LIVE-03 turns this green: flip it.effect.fails to it.effect in the same commit as the gate.
    it.effect.fails(
      "team-create parked past its liveness check while the organization is deleted leaves no team row and is refused",
      () => {
        const first = Effect.runSync(Rendezvous.make(2));
        const second = Effect.runSync(Rendezvous.make(2));
        const hold = <A>(input: A) =>
          first.arrive.pipe(Effect.andThen(second.arrive), Effect.as(input));
        return Effect.gen(function* () {
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const teams = yield* OrganizationTeams.OrganizationTeams;
          const org = yield* directory.create(actor, {
            owner: Users.UserId("owner-gate-team"),
            name: "gate-team",
            slug: "gate-team",
          });
          const creating = yield* Effect.forkChild(
            Effect.exit(teams.create(actor, { organizationId: org.id, name: "gate-team" })),
          );
          yield* first.arrive;
          const deleted = outcome(
            yield* Effect.exit(directory.delete(actor, { organizationId: org.id })),
          );
          yield* second.arrive;
          const create = outcome(yield* Fiber.join(creating));
          const childRows = yield* countRows("organization_team", `"organizationId" = '${org.id}'`);
          const orgRows = yield* countRows("organization_org", `id = '${org.id}'`);
          assert.deepStrictEqual(
            { create, deleted, childRows, orgRows },
            { create: "OrganizationNotFound", deleted: "ok", childRows: 0, orgRows: 0 },
          );
        }).pipe(
          Effect.provide(
            TestAuth.layer(built, {
              records: "sql",
              suite: "organization_LiveGate_team",
              // The default config has teams off, and `TeamsDisabled` before the hook would hang the test on `first`.
              services: Organization.config({
                teams: {
                  enabled: true,
                  maximumTeams: Number.POSITIVE_INFINITY,
                  maximumMembersPerTeam: Number.POSITIVE_INFINITY,
                  allowRemovingAllTeams: false,
                },
              }),
              taps: OrganizationHooks.BeforeCreateTeam.tap(hold),
            }),
          ),
        );
      },
      { timeout: 30_000 },
    );

    // Control: proves the held member case reaches the hook, so its expected failure is the outcome assertion and not a timeout.
    it.effect(
      "control: member-create reaches the hook and inserts exactly one row when nothing deletes",
      () => {
        const first = Effect.runSync(Rendezvous.make(1));
        let reached = false;
        const hold = <A>(input: A) =>
          first.arrive.pipe(Effect.andThen(Effect.sync(() => (reached = true))), Effect.as(input));
        return Effect.gen(function* () {
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const members = yield* OrganizationMembers.OrganizationMembers;
          const org = yield* directory.create(actor, {
            owner: Users.UserId("owner-gate-member"),
            name: "gate-member",
            slug: "gate-member",
          });
          const create = outcome(
            yield* Effect.exit(
              members.add(actor, {
                organizationId: org.id,
                userId: Users.UserId("u1"),
                role: ["member"],
                bound: unbounded,
              }),
            ),
          );
          const childRows = yield* countRows(
            "organization_membership",
            // The owner's own membership row exists too; the control counts the created member only.
            `"organizationId" = '${org.id}' AND "userId" = 'u1'`,
          );
          assert.deepStrictEqual(
            { reached, create, childRows },
            { reached: true, create: "ok", childRows: 1 },
          );
        }).pipe(
          Effect.provide(
            TestAuth.layer(built, {
              records: "sql",
              suite: "organization_LiveGate_member_control",
              services: Organization.config({}),
              taps: OrganizationHooks.BeforeAddMember.tap(hold),
            }),
          ),
        );
      },
      { timeout: 30_000 },
    );

    // Control: proves the held team case reaches the hook, so its expected failure is the outcome assertion and not a timeout.
    it.effect(
      "control: team-create reaches the hook and inserts exactly one row when nothing deletes",
      () => {
        const first = Effect.runSync(Rendezvous.make(1));
        let reached = false;
        const hold = <A>(input: A) =>
          first.arrive.pipe(Effect.andThen(Effect.sync(() => (reached = true))), Effect.as(input));
        return Effect.gen(function* () {
          const directory = yield* OrganizationDirectory.OrganizationDirectory;
          const teams = yield* OrganizationTeams.OrganizationTeams;
          const org = yield* directory.create(actor, {
            owner: Users.UserId("owner-gate-team"),
            name: "gate-team",
            slug: "gate-team",
          });
          const create = outcome(
            yield* Effect.exit(teams.create(actor, { organizationId: org.id, name: "gate-team" })),
          );
          const childRows = yield* countRows("organization_team", `"organizationId" = '${org.id}'`);
          assert.deepStrictEqual(
            { reached, create, childRows },
            { reached: true, create: "ok", childRows: 1 },
          );
        }).pipe(
          Effect.provide(
            TestAuth.layer(built, {
              records: "sql",
              suite: "organization_LiveGate_team_control",
              services: Organization.config({
                teams: {
                  enabled: true,
                  maximumTeams: Number.POSITIVE_INFINITY,
                  maximumMembersPerTeam: Number.POSITIVE_INFINITY,
                  allowRemovingAllTeams: false,
                },
              }),
              taps: OrganizationHooks.BeforeCreateTeam.tap(hold),
            }),
          ),
        );
      },
      { timeout: 30_000 },
    );
  },
);
