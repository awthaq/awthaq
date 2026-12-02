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
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as Organization from "../src/Organization.ts";
import * as OrganizationActor from "../src/OrganizationActor.ts";
import * as OrganizationDirectory from "../src/OrganizationDirectory.ts";
import * as OrganizationHooks from "../src/OrganizationHooks.ts";
import * as OrganizationInvitations from "../src/OrganizationInvitations.ts";
import * as OrganizationMembers from "../src/OrganizationMembers.ts";
import * as OrganizationRoles from "../src/OrganizationRoles.ts";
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

// ---- the hook gap for every gated kind that has a veto hook between its early check and its write (11-01) --------
// The same interleaving as the pair above, one case per kind, with NO `skipIf`: it runs on SQLite under `pnpm test`
// and on Postgres under `pnpm test:pg` (the parked create sits in its veto hook outside any transaction, so the
// deletion commits meanwhile on either backend). Invitation accept, connection create and SCIM connection create have
// no such gap (their veto runs before the early check, or they run none), so they have no case here.

type Hold = <A>(input: A) => Effect.Effect<A>;
type Taps = Layer.Layer<
  never,
  never,
  Layer.Success<typeof OrganizationHooks.OrganizationHooksLive>
>;

const teamsOn = {
  enabled: true,
  maximumTeams: Number.POSITIVE_INFINITY,
  maximumMembersPerTeam: Number.POSITIVE_INFINITY,
  allowRemovingAllTeams: false,
};

interface Services {
  readonly members: OrganizationMembers.OrganizationMembersShape;
  readonly teams: OrganizationTeams.OrganizationTeamsShape;
  readonly invitations: OrganizationInvitations.OrganizationInvitationsShape;
  readonly roles: OrganizationRoles.OrganizationRolesShape;
}

interface Scenario<Prep> {
  /** The Postgres schema name; one per case. */
  readonly suite: string;
  readonly config?: Partial<Organization.OrganizationConfigShape>;
  /** The veto tap that parks the create after its early check. */
  readonly tap: (hold: Hold) => Taps;
  /** What the create needs besides the organization; runs before the tap can fire. */
  readonly prepare?: (services: Services, organizationId: string) => Effect.Effect<Prep>;
  readonly create: (
    services: Services,
    organizationId: string,
    prep: Prep,
  ) => Effect.Effect<unknown, { readonly _tag: string }>;
  /** The child rows a create leaves behind (a count of 0 is the post-gate answer). */
  readonly child: (
    organizationId: string,
    prep: Prep,
  ) => { readonly table: string; readonly where: string };
}

/** A test body: the create parked in its veto hook while the organization is deleted, then one composite assertion. */
const hookGap =
  <Prep>(scenario: Scenario<Prep>) =>
  () => {
    const first = Effect.runSync(Rendezvous.make(2));
    const second = Effect.runSync(Rendezvous.make(2));
    const hold: Hold = (input) =>
      first.arrive.pipe(Effect.andThen(second.arrive), Effect.as(input));
    return Effect.gen(function* () {
      const directory = yield* OrganizationDirectory.OrganizationDirectory;
      const services: Services = {
        members: yield* OrganizationMembers.OrganizationMembers,
        teams: yield* OrganizationTeams.OrganizationTeams,
        invitations: yield* OrganizationInvitations.OrganizationInvitations,
        roles: yield* OrganizationRoles.OrganizationRoles,
      };
      const org = yield* directory.create(actor, {
        owner: Users.UserId(`owner-${scenario.suite}`),
        name: scenario.suite,
        slug: scenario.suite.replaceAll("_", "-"),
      });
      const prep = (yield* scenario.prepare?.(services, org.id) ?? Effect.void) as Prep;
      const creating = yield* Effect.forkChild(
        Effect.exit(scenario.create(services, org.id, prep)),
      );
      yield* first.arrive;
      const deleted = outcome(
        yield* Effect.exit(directory.delete(actor, { organizationId: org.id })),
      );
      yield* second.arrive;
      const create = outcome(yield* Fiber.join(creating));
      const { table, where } = scenario.child(org.id, prep);
      const childRows = yield* countRows(table, where);
      const orgRows = yield* countRows("organization_org", `id = '${org.id}'`);
      assert.deepStrictEqual(
        { create, deleted, childRows, orgRows },
        { create: "OrganizationNotFound", deleted: "ok", childRows: 0, orgRows: 0 },
      );
    }).pipe(
      Effect.provide(
        TestAuth.layer(built, {
          records: "sql",
          suite: scenario.suite,
          services: Organization.config(scenario.config ?? {}),
          taps: scenario.tap(hold),
        }),
      ),
    );
  };

/** A second organization member and a team to add them to, arranged before the tap can fire. */
const teamAndMember = (services: Services, organizationId: string) =>
  Effect.gen(function* () {
    yield* services.members.add(actor, {
      organizationId,
      userId: Users.UserId("u2"),
      role: ["member"],
      bound: unbounded,
    });
    const { team } = yield* services.teams.create(actor, { organizationId, name: "eng" });
    return { teamId: team.id };
  }).pipe(Effect.orDie);

describe("organization child writes racing organization deletion: the hook gap per kind (SQLite under pnpm test, Postgres under pnpm test:pg, LIVE-03)", () => {
  // LIVE-03 turns this green: flip it.effect.fails to it.effect in the same commit as the gate for this kind.
  it.effect.fails(
    "member add parked in BeforeAddMember while the organization is deleted leaves no member row and is refused",
    hookGap({
      suite: "organization_LiveGate_twin_member",
      tap: (hold) => OrganizationHooks.BeforeAddMember.tap(hold),
      create: (s, organizationId) =>
        s.members.add(actor, {
          organizationId,
          userId: Users.UserId("u1"),
          role: ["member"],
          bound: unbounded,
        }),
      child: (organizationId) => ({
        table: "organization_membership",
        where: `"organizationId" = '${organizationId}' AND "userId" = 'u1'`,
      }),
    }),
    { timeout: 30_000 },
  );

  // LIVE-03 turns this green: flip it.effect.fails to it.effect in the same commit as the gate for this kind.
  it.effect.fails(
    "team create parked in BeforeCreateTeam while the organization is deleted leaves no team row and is refused",
    hookGap({
      suite: "organization_LiveGate_twin_team",
      // The default config has teams off, and `TeamsDisabled` before the hook would hang the test on `first`.
      config: { teams: teamsOn },
      tap: (hold) => OrganizationHooks.BeforeCreateTeam.tap(hold),
      create: (s, organizationId) => s.teams.create(actor, { organizationId, name: "gate-team" }),
      child: (organizationId) => ({
        table: "organization_team",
        where: `"organizationId" = '${organizationId}'`,
      }),
    }),
    { timeout: 30_000 },
  );

  // LIVE-03 turns this green: flip it.effect.fails to it.effect in the same commit as the gate for this kind.
  it.effect.fails(
    "team-member add parked in BeforeAddTeamMember while the organization is deleted leaves no team-member row and is refused",
    hookGap({
      suite: "organization_LiveGate_twin_team_member",
      config: { teams: teamsOn },
      tap: (hold) => OrganizationHooks.BeforeAddTeamMember.tap(hold),
      prepare: teamAndMember,
      create: (s, organizationId, prep) =>
        s.teams.addMember(actor, {
          organizationId,
          teamId: prep.teamId,
          userId: Users.UserId("u2"),
          bound: unbounded,
        }),
      child: (_organizationId, prep) => ({
        table: "organization_team_membership",
        where: `"teamId" = '${prep.teamId}'`,
      }),
    }),
    { timeout: 30_000 },
  );

  // LIVE-03 turns this green: flip it.effect.fails to it.effect in the same commit as the gate for this kind.
  it.effect.fails(
    "roster apply parked in BeforeAddTeamMember while the organization is deleted leaves no team-member row and is refused",
    hookGap({
      suite: "organization_LiveGate_twin_roster",
      config: { teams: teamsOn },
      tap: (hold) => OrganizationHooks.BeforeAddTeamMember.tap(hold),
      prepare: teamAndMember,
      create: (s, organizationId, prep) =>
        s.teams.applyRoster(actor, {
          organizationId,
          teamId: prep.teamId,
          add: [Users.UserId("u2")],
          remove: [],
          bound: unbounded,
        }),
      child: (_organizationId, prep) => ({
        table: "organization_team_membership",
        where: `"teamId" = '${prep.teamId}'`,
      }),
    }),
    { timeout: 30_000 },
  );

  // LIVE-03 turns this green: flip it.effect.fails to it.effect in the same commit as the gate for this kind.
  it.effect.fails(
    "invitation create parked in BeforeCreateInvitation while the organization is deleted leaves no invitation row and is refused",
    hookGap({
      suite: "organization_LiveGate_twin_invitation",
      tap: (hold) => OrganizationHooks.BeforeCreateInvitation.tap(hold),
      create: (s, organizationId) =>
        s.invitations.create(actor, {
          organizationId,
          inviterId: Users.UserId("owner-organization_LiveGate_twin_invitation"),
          email: "invitee@example.com",
          role: ["member"],
          bound: unbounded,
        }),
      child: (organizationId) => ({
        table: "organization_invitation",
        where: `"organizationId" = '${organizationId}'`,
      }),
    }),
    { timeout: 30_000 },
  );

  // LIVE-03 turns this green: flip it.effect.fails to it.effect in the same commit as the gate for this kind.
  it.effect.fails(
    "role create parked in BeforeCreateRole while the organization is deleted leaves no role row and is refused",
    hookGap({
      suite: "organization_LiveGate_twin_role",
      // Dynamic access control is off by default, and `DynamicAccessControlDisabled` before the hook would hang the test on `first`.
      config: {
        dynamicAccessControl: {
          enabled: true,
          maximumRolesPerOrganization: Number.POSITIVE_INFINITY,
        },
      },
      tap: (hold) => OrganizationHooks.BeforeCreateRole.tap(hold),
      create: (s, organizationId) =>
        s.roles.create(actor, {
          organizationId,
          role: "billing",
          permission: {},
          bound: unbounded,
        }),
      child: (organizationId) => ({
        table: "organization_role",
        where: `"organizationId" = '${organizationId}'`,
      }),
    }),
    { timeout: 30_000 },
  );
});
