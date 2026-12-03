// BASE-02, phase 8 of architecture deepening batch 4: can a member-create or a team-create that has passed its
// liveness check still insert into an organization that deletion removed meanwhile? Postgres only: without
// AWTHAQ_POSTGRES_URL the file is skipped, so `pnpm test` is unaffected. Each case parks a create in its veto hook
// (after `requireActive`, before the insert) with two `Rendezvous.make(2)` meetings while `OrganizationDirectory.delete`
// commits, then asserts one composite object of outcome classes and row counts, never which fiber finished first.
// Held with `it.effect.fails` until LIVE-03 (flipped across plans 11-02..11-05); the rule and the recorded outcome are in
// `.planning/phases/08-baseline-and-go-no-go-measurements/08-GO-NO-GO.md`.
import { randomInt } from "node:crypto";
import { Auth, Users } from "@awthaq/core";
import { Rendezvous, TestAuth, TestMailbox } from "@awthaq/test";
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
    it.effect(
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

    it.effect(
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

// ---- LIVE-03 (11-01): one scenario per gated kind, run three ways ---------------------------------------------------
// The hook gap (below, no `skipIf`: SQLite under `pnpm test`, Postgres under `pnpm test:pg`) and the two Postgres
// interleavings (further below) share the same per-kind create. Invitation accept, connection create and SCIM
// connection create have no veto hook between their early check and their write, so they have no hook-gap case here.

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

const OWNER = Users.UserId("owner-live-gate");

interface Services {
  readonly members: OrganizationMembers.OrganizationMembersShape;
  readonly teams: OrganizationTeams.OrganizationTeamsShape;
  readonly invitations: OrganizationInvitations.OrganizationInvitationsShape;
  readonly roles: OrganizationRoles.OrganizationRolesShape;
}

interface Kind<Prep> {
  readonly config?: Partial<Organization.OrganizationConfigShape>;
  /** The veto tap that parks the create after its early check. */
  readonly tap: (hold: Hold) => Taps;
  /** What the create needs besides the organization; runs before any tap or trigger is installed. */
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

/** A second organization member and a team to add them to, arranged before any tap or trigger is installed. */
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

const member: Kind<void> = {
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
};

const team: Kind<void> = {
  // The default config has teams off, and `TeamsDisabled` before the hook would hang the test on `first`.
  config: { teams: teamsOn },
  tap: (hold) => OrganizationHooks.BeforeCreateTeam.tap(hold),
  create: (s, organizationId) => s.teams.create(actor, { organizationId, name: "gate-team" }),
  child: (organizationId) => ({
    table: "organization_team",
    where: `"organizationId" = '${organizationId}'`,
  }),
};

const teamMember: Kind<{ readonly teamId: string }> = {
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
};

const roster: Kind<{ readonly teamId: string }> = {
  ...teamMember,
  create: (s, organizationId, prep) =>
    s.teams.applyRoster(actor, {
      organizationId,
      teamId: prep.teamId,
      add: [Users.UserId("u2")],
      remove: [],
      bound: unbounded,
    }),
};

const invitation: Kind<void> = {
  tap: (hold) => OrganizationHooks.BeforeCreateInvitation.tap(hold),
  create: (s, organizationId) =>
    s.invitations.create(actor, {
      organizationId,
      inviterId: OWNER,
      email: "invitee@example.com",
      role: ["member"],
      bound: unbounded,
    }),
  child: (organizationId) => ({
    table: "organization_invitation",
    where: `"organizationId" = '${organizationId}'`,
  }),
};

const role: Kind<void> = {
  // Dynamic access control is off by default, and `DynamicAccessControlDisabled` before the hook would hang the test on `first`.
  config: {
    dynamicAccessControl: { enabled: true, maximumRolesPerOrganization: Number.POSITIVE_INFINITY },
  },
  tap: (hold) => OrganizationHooks.BeforeCreateRole.tap(hold),
  create: (s, organizationId) =>
    s.roles.create(actor, { organizationId, role: "billing", permission: {}, bound: unbounded }),
  child: (organizationId) => ({
    table: "organization_role",
    where: `"organizationId" = '${organizationId}'`,
  }),
};

/** The organization, its services and what the kind arranges, with `taps` installed. */
const world = <Prep>(kind: Kind<Prep>, suite: string, taps: Taps = Layer.empty) => {
  const layer = TestAuth.layer(built, {
    records: "sql",
    suite,
    services: Organization.config(kind.config ?? {}),
    taps,
  });
  const arrange = Effect.gen(function* () {
    const directory = yield* OrganizationDirectory.OrganizationDirectory;
    const services: Services = {
      members: yield* OrganizationMembers.OrganizationMembers,
      teams: yield* OrganizationTeams.OrganizationTeams,
      invitations: yield* OrganizationInvitations.OrganizationInvitations,
      roles: yield* OrganizationRoles.OrganizationRoles,
    };
    const org = yield* directory.create(actor, {
      owner: OWNER,
      name: suite,
      slug: suite.replaceAll("_", "-"),
    });
    // `Prep` is `void` exactly when the kind has no `prepare`.
    const prep = (yield* kind.prepare?.(services, org.id) ?? Effect.void) as Prep;
    return { directory, services, org, prep };
  });
  return { layer, arrange };
};

/** The hook gap: the create parked in its veto hook while the organization is deleted, then one composite assertion. */
const hookGap =
  <Prep>(kind: Kind<Prep>, suite: string) =>
  () => {
    // `first` = the create is past its check, `second` = the delete has committed.
    const first = Effect.runSync(Rendezvous.make(2));
    const second = Effect.runSync(Rendezvous.make(2));
    const hold: Hold = (input) =>
      first.arrive.pipe(Effect.andThen(second.arrive), Effect.as(input));
    const { layer, arrange } = world(kind, suite, kind.tap(hold));
    return Effect.gen(function* () {
      const { directory, services, org, prep } = yield* arrange;
      const creating = yield* Effect.forkChild(Effect.exit(kind.create(services, org.id, prep)));
      yield* first.arrive;
      const deleted = outcome(
        yield* Effect.exit(directory.delete(actor, { organizationId: org.id })),
      );
      yield* second.arrive;
      const create = outcome(yield* Fiber.join(creating));
      const { table, where } = kind.child(org.id, prep);
      const childRows = yield* countRows(table, where);
      const orgRows = yield* countRows("organization_org", `id = '${org.id}'`);
      assert.deepStrictEqual(
        { create, deleted, childRows, orgRows },
        { create: "OrganizationNotFound", deleted: "ok", childRows: 0, orgRows: 0 },
      );
    }).pipe(Effect.provide(layer));
  };

describe("organization child writes racing organization deletion: the hook gap per kind (SQLite under pnpm test, Postgres under pnpm test:pg, LIVE-03)", () => {
  it.effect(
    "member add parked in BeforeAddMember while the organization is deleted leaves no member row and is refused",
    hookGap(member, "organization_LiveGate_twin_member"),
    { timeout: 30_000 },
  );

  it.effect(
    "team create parked in BeforeCreateTeam while the organization is deleted leaves no team row and is refused",
    hookGap(team, "organization_LiveGate_twin_team"),
    { timeout: 30_000 },
  );

  it.effect(
    "team-member add parked in BeforeAddTeamMember while the organization is deleted leaves no team-member row and is refused",
    hookGap(teamMember, "organization_LiveGate_twin_team_member"),
    { timeout: 30_000 },
  );

  it.effect(
    "roster apply parked in BeforeAddTeamMember while the organization is deleted leaves no team-member row and is refused",
    hookGap(roster, "organization_LiveGate_twin_roster"),
    { timeout: 30_000 },
  );

  it.effect(
    "invitation create parked in BeforeCreateInvitation while the organization is deleted leaves no invitation row and is refused",
    hookGap(invitation, "organization_LiveGate_twin_invitation"),
    { timeout: 30_000 },
  );

  it.effect(
    "role create parked in BeforeCreateRole while the organization is deleted leaves no role row and is refused",
    hookGap(role, "organization_LiveGate_twin_role"),
    { timeout: 30_000 },
  );
});

// ---- the two interleavings, Postgres only (11-01) ------------------------------------------------------------------
// Each is forced by what each session waits on (an advisory-lock waiter), never by elapsed time, and settles without a
// timeout both before the gate and after it: a `raceFirst` between "the gate waiter exists" (the gate is taken in
// the mode the other fiber needs) and "the other fiber finished" (it never waited at a gate). Before the gate the
// second branch wins and the orphan is written; after it the first wins and the second fiber waits at the gate.

/** The gate's key: `organization_live:org:<id>` (ADR-EA-041 decision 10), hashed as `SqlStore.atomically` does. */
const gateKey = (organizationId: string) => `organization_live:org:${organizationId}`;

/** A plain number drawn per run, so two runs against one database never share it (and never a hashed text key). */
const LATCH_KEY = randomInt(1, 2 ** 31);

/** The deletion holds the gate: parked at its organization-row delete on the latch, the create must wait at the gate. */
const deletionHoldsGate =
  <Prep>(kind: Kind<Prep>, name: string) =>
  () => {
    const { layer, arrange } = world(kind, `organization_LiveGate_dh_${name}`);
    return Effect.gen(function* () {
      const { directory, services, org, prep } = yield* arrange;
      const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
      const [deleted, created] = yield* Rendezvous.withLatchTrigger({
        name: `live_gate_dh_${name}`,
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
            Effect.exit(kind.create(services, org.id, prep)),
          );
          yield* Effect.raceFirst(
            Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), { mode: "shared" }),
            Effect.asVoid(Fiber.await(creating)),
          );
          yield* latch.release;
          return [yield* Fiber.join(deleting), yield* Fiber.join(creating)] as const;
        }).pipe(Effect.ensuring(latch.release)),
      );
      const { table, where } = kind.child(org.id, prep);
      assert.deepStrictEqual(
        {
          delete: outcome(deleted),
          create: outcome(created),
          childRows: yield* countRows(table, where),
          orgRows: yield* countRows("organization_org", `id = '${org.id}'`),
        },
        { delete: "ok", create: "OrganizationNotFound", childRows: 0, orgRows: 0 },
      );
    }).pipe(Effect.provide(layer));
  };

/** The create holds the gate: parked at its insert on the latch, the deletion must wait at the gate. */
const createHoldsGate =
  <Prep>(kind: Kind<Prep>, name: string) =>
  () => {
    const { layer, arrange } = world(kind, `organization_LiveGate_ch_${name}`);
    return Effect.gen(function* () {
      const { directory, services, org, prep } = yield* arrange;
      const { table, where } = kind.child(org.id, prep);
      const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
      // Installed after the arrangement, so the arrangement's own inserts are not parked.
      const [created, deleted] = yield* Rendezvous.withLatchTrigger({
        name: `live_gate_ch_${name}`,
        table,
        event: "INSERT",
        key: LATCH_KEY,
      })(
        Effect.gen(function* () {
          const creating = yield* Effect.forkChild(
            Effect.exit(kind.create(services, org.id, prep)),
          );
          yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
          const deleting = yield* Effect.forkChild(
            Effect.exit(directory.delete(actor, { organizationId: org.id })),
          );
          yield* Effect.raceFirst(
            Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), { mode: "exclusive" }),
            Effect.asVoid(Fiber.await(deleting)),
          );
          yield* latch.release;
          return [yield* Fiber.join(creating), yield* Fiber.join(deleting)] as const;
        }).pipe(Effect.ensuring(latch.release)),
      );
      assert.deepStrictEqual(
        {
          create: outcome(created),
          delete: outcome(deleted),
          childRows: yield* countRows(table, where),
          orgRows: yield* countRows("organization_org", `id = '${org.id}'`),
        },
        // The create commits first and the deletion's cascade then removes its row.
        { create: "ok", delete: "ok", childRows: 0, orgRows: 0 },
      );
    }).pipe(Effect.provide(layer));
  };

/**
 * Invitation accept has no veto hook between its early check and its write, so it has no hook-gap case; its two
 * interleavings arrange a pending invitation and a verified invitee, then race the accept against the deletion.
 */
const acceptWorld = (name: string) => {
  const { layer, arrange } = world(invitation, `organization_LiveGate_accept_${name}`);
  const arrangeAccept = Effect.gen(function* () {
    const { directory, services, org } = yield* arrange;
    const users = yield* Users.Users;
    const invitee = yield* users.create({
      identity: { _tag: "Email", email: "invitee@example.com" },
      name: "invitee",
    });
    yield* users.verifyEmail(invitee.id);
    const created = yield* services.invitations
      .create(actor, {
        organizationId: org.id,
        inviterId: OWNER,
        email: "invitee@example.com",
        role: ["member"],
        bound: unbounded,
      })
      .pipe(Effect.orDie);
    const box = yield* TestMailbox.Mailbox;
    const mail = (yield* box.mail.messages).find(
      (message) => message.data?.["invitationId"] === created.id,
    );
    const token = TestMailbox.secret(mail ?? (yield* Effect.die(new Error("no invitation mail"))));
    const accept = services.invitations.accept({
      invitationId: created.id,
      token,
      userId: invitee.id,
    });
    return {
      directory,
      org,
      accept,
      inviteeRows: `"organizationId" = '${org.id}' AND "userId" = '${invitee.id}'`,
    };
  });
  return { layer, arrangeAccept };
};

/** The deletion holds the gate: the accept waits at it (shared), then answers what an invitation of a gone organization answers. */
const acceptWhileDeletionHolds = () => {
  const { layer, arrangeAccept } = acceptWorld("dh");
  return Effect.gen(function* () {
    const { directory, org, accept, inviteeRows } = yield* arrangeAccept;
    const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
    const [deleted, accepted] = yield* Rendezvous.withLatchTrigger({
      name: "live_gate_accept_dh",
      table: "organization_org",
      event: "DELETE",
      key: LATCH_KEY,
    })(
      Effect.gen(function* () {
        const deleting = yield* Effect.forkChild(
          Effect.exit(directory.delete(actor, { organizationId: org.id })),
        );
        yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
        const accepting = yield* Effect.forkChild(Effect.exit(accept));
        yield* Effect.raceFirst(
          Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), { mode: "shared" }),
          Effect.asVoid(Fiber.await(accepting)),
        );
        yield* latch.release;
        return [yield* Fiber.join(deleting), yield* Fiber.join(accepting)] as const;
      }).pipe(Effect.ensuring(latch.release)),
    );
    assert.deepStrictEqual(
      {
        delete: outcome(deleted),
        accept: outcome(accepted),
        membershipRows: yield* countRows("organization_membership", inviteeRows),
        orgRows: yield* countRows("organization_org", `id = '${org.id}'`),
      },
      { delete: "ok", accept: "InvitationNotFound", membershipRows: 0, orgRows: 0 },
    );
  }).pipe(Effect.provide(layer));
};

/** The accept holds the gate: parked at its membership insert, the deletion waits (exclusive), and its cascade then removes everything. */
const acceptWhileAcceptHolds = () => {
  const { layer, arrangeAccept } = acceptWorld("ah");
  return Effect.gen(function* () {
    const { directory, org, accept, inviteeRows } = yield* arrangeAccept;
    const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
    // Installed after the arrangement, so the owner's own membership insert is not parked.
    const [accepted, deleted] = yield* Rendezvous.withLatchTrigger({
      name: "live_gate_accept_ah",
      table: "organization_membership",
      event: "INSERT",
      key: LATCH_KEY,
    })(
      Effect.gen(function* () {
        const accepting = yield* Effect.forkChild(Effect.exit(accept));
        yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
        const deleting = yield* Effect.forkChild(
          Effect.exit(directory.delete(actor, { organizationId: org.id })),
        );
        yield* Effect.raceFirst(
          Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), { mode: "exclusive" }),
          Effect.asVoid(Fiber.await(deleting)),
        );
        yield* latch.release;
        return [yield* Fiber.join(accepting), yield* Fiber.join(deleting)] as const;
      }).pipe(Effect.ensuring(latch.release)),
    );
    assert.deepStrictEqual(
      {
        accept: outcome(accepted),
        delete: outcome(deleted),
        membershipRows: yield* countRows("organization_membership", inviteeRows),
        invitationRows: yield* countRows(
          "organization_invitation",
          `"organizationId" = '${org.id}'`,
        ),
        orgRows: yield* countRows("organization_org", `id = '${org.id}'`),
      },
      { accept: "ok", delete: "ok", membershipRows: 0, invitationRows: 0, orgRows: 0 },
    );
  }).pipe(Effect.provide(layer));
};

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "organization child writes racing organization deletion: both interleavings (real Postgres, LIVE-03)",
  () => {
    it.live(
      "member add while the deletion holds the gate: the create waits, then is refused, and no row is left",
      deletionHoldsGate(member, "member"),
      { timeout: 30_000 },
    );

    it.live(
      "team create while the deletion holds the gate: the create waits, then is refused, and no row is left",
      deletionHoldsGate(team, "team"),
      { timeout: 30_000 },
    );

    // Green-only: before the gate this add blocks on the row lock of the team the deleter removed, and no gate waiter appears.
    it.live(
      "team-member add while the deletion holds the gate: the add waits, then is refused, and no row is left",
      deletionHoldsGate(teamMember, "team_member"),
      { timeout: 30_000 },
    );

    it.live(
      "invitation create while the deletion holds the gate: the create waits, then is refused, and no row is left",
      deletionHoldsGate(invitation, "invitation"),
      { timeout: 30_000 },
    );

    it.live(
      "role create while the deletion holds the gate: the create waits, then is refused, and no row is left",
      deletionHoldsGate(role, "role"),
      { timeout: 30_000 },
    );

    it.live(
      "member add while the create holds the gate: the deletion waits, and the cascade removes the row",
      createHoldsGate(member, "member"),
      { timeout: 30_000 },
    );

    it.live(
      "team create while the create holds the gate: the deletion waits, and the cascade removes the row",
      createHoldsGate(team, "team"),
      { timeout: 30_000 },
    );

    it.live(
      "team-member add while the create holds the gate: the deletion waits, and the cascade removes the row",
      createHoldsGate(teamMember, "team_member"),
      { timeout: 30_000 },
    );

    it.live(
      "invitation create while the create holds the gate: the deletion waits, and the cascade removes the row",
      createHoldsGate(invitation, "invitation"),
      { timeout: 30_000 },
    );

    // Green-only: before the gate an accept blocks on the deleter's row lock and no gate waiter appears, so a red-first run cannot settle (11-01 objective table).
    it.live(
      "invitation accept while the deletion holds the gate: the accept waits, then answers InvitationNotFound, and no row is left",
      acceptWhileDeletionHolds,
      { timeout: 30_000 },
    );

    // Green-only: before the gate an accept blocks on the deleter's row lock and no gate waiter appears, so a red-first run cannot settle (11-01 objective table).
    it.live(
      "invitation accept while the accept holds the gate: the deletion waits, and the cascade removes the membership and the invitation",
      acceptWhileAcceptHolds,
      { timeout: 30_000 },
    );

    it.live(
      "role create while the create holds the gate: the deletion waits, and the cascade removes the row",
      createHoldsGate(role, "role"),
      { timeout: 30_000 },
    );
  },
);

// ---- LIVE-04: no veto hook runs while a gated unit holds the gate (11-05) ------------------------------------------
// A slow or hostile veto under the gate would stall the deleter and every other writer of the organization. Each tap
// records whether the session running it holds the organization's gate key (`Rendezvous.holdsAdvisoryLock` reads the
// unit's own connection), so a hook running inside a gated unit records `true`.
// GUARD MUTATION: moving team create's roster veto back inside the gated unit turns this red.
describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "organization veto hooks never run under the gate (real Postgres, LIVE-04)",
  () => {
    it.live(
      "no veto hook runs while its unit holds the gate",
      () => {
        const recorded: Array<{ readonly hook: string; readonly held: boolean }> = [];
        // Armed once the organization exists, so the arrangement's own writes are not recorded.
        let armedKey: string | undefined;
        const probe =
          (hook: string) =>
          <A>(input: A): Effect.Effect<A> =>
            Effect.gen(function* () {
              if (armedKey !== undefined) {
                recorded.push({ hook, held: yield* Rendezvous.holdsAdvisoryLock(armedKey) });
              }
              return input;
            });
        const taps = Layer.mergeAll(
          OrganizationHooks.BeforeAddMember.tap(probe("BeforeAddMember")),
          OrganizationHooks.BeforeCreateInvitation.tap(probe("BeforeCreateInvitation")),
          OrganizationHooks.BeforeAcceptInvitation.tap(probe("BeforeAcceptInvitation")),
          OrganizationHooks.BeforeCreateRole.tap(probe("BeforeCreateRole")),
          OrganizationHooks.BeforeCreateTeam.tap(probe("BeforeCreateTeam")),
          OrganizationHooks.BeforeUpdateTeam.tap(probe("BeforeUpdateTeam")),
          OrganizationHooks.BeforeAddTeamMember.tap(probe("BeforeAddTeamMember")),
          OrganizationHooks.BeforeRemoveTeamMember.tap(probe("BeforeRemoveTeamMember")),
        );
        // Teams and dynamic access control both on; the kind's create and tap are unused here.
        const { layer, arrange } = world(
          { ...team, config: { ...team.config, ...role.config } },
          "organization_LiveGate_no_veto_under_gate",
          taps,
        );
        return Effect.gen(function* () {
          const { services, org } = yield* arrange;
          armedKey = gateKey(org.id);
          const users = yield* Users.Users;
          const invitee = yield* users.create({
            identity: { _tag: "Email", email: "invitee@example.com" },
            name: "invitee",
          });
          yield* users.verifyEmail(invitee.id);
          for (const name of ["u1", "u2", "u3", "u4"]) {
            yield* services.members.add(actor, {
              organizationId: org.id,
              userId: Users.UserId(name),
              role: ["member"],
              bound: unbounded,
            });
          }
          const invited = yield* services.invitations.create(actor, {
            organizationId: org.id,
            inviterId: OWNER,
            email: "invitee@example.com",
            role: ["member"],
            bound: unbounded,
          });
          const box = yield* TestMailbox.Mailbox;
          const mail = (yield* box.mail.messages).find(
            (message) => message.data?.["invitationId"] === invited.id,
          );
          yield* services.invitations.accept({
            invitationId: invited.id,
            token: TestMailbox.secret(mail ?? (yield* Effect.die(new Error("no invitation mail")))),
            userId: invitee.id,
          });
          yield* services.roles.create(actor, {
            organizationId: org.id,
            role: "billing",
            permission: {},
            bound: unbounded,
          });
          const { team: created } = yield* services.teams.create(actor, {
            organizationId: org.id,
            name: "eng",
            initialMembers: [Users.UserId("u1"), Users.UserId("u2")],
          });
          yield* services.teams.addMember(actor, {
            organizationId: org.id,
            teamId: created.id,
            userId: Users.UserId("u3"),
            bound: unbounded,
          });
          yield* services.teams.applyRoster(actor, {
            organizationId: org.id,
            teamId: created.id,
            add: [Users.UserId("u4")],
            remove: [Users.UserId("u1")],
            bound: unbounded,
          });
          yield* services.teams.rename(actor, {
            organizationId: org.id,
            teamId: created.id,
            name: "engineering",
          });
          const hooks = new Set(recorded.map((entry) => entry.hook));
          assert.deepStrictEqual(
            {
              held: recorded.filter((entry) => entry.held).map((entry) => entry.hook),
              missing: [
                "BeforeAddMember",
                "BeforeCreateInvitation",
                "BeforeAcceptInvitation",
                "BeforeCreateRole",
                "BeforeCreateTeam",
                "BeforeUpdateTeam",
                "BeforeAddTeamMember",
                "BeforeRemoveTeamMember",
              ].filter((hook) => !hooks.has(hook)),
            },
            { held: [], missing: [] },
          );
        }).pipe(Effect.provide(layer));
      },
      { timeout: 30_000 },
    );
  },
);
