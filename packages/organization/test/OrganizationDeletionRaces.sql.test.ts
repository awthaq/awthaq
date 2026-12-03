// Phase 14.1 (live-gate census F1 to F8, P9): races between organization deletion (or another team-forest writer)
// and a team, member or active-context write, forced through the real API on Postgres. Findings F2 F3 F5 F8, P9 and
// F1c; the rule and the recorded red and green outcome of each case are in
// `.planning/phases/14.1-address-tech-debt-live-gate-census-f1-f7/14.1-GO-NO-GO.md`. Without AWTHAQ_POSTGRES_URL the
// Postgres-only blocks are skipped, so `pnpm test` is unaffected. Each case parks one fiber inside its unit with a
// statement latch (`Rendezvous.holdAdvisoryLatch` + `withLatchTrigger`), runs the other operation, waits on a lock
// waiter (never on time), releases, and asserts one composite object of outcome classes and row counts. A case is held
// with `it.live.fails` from its red run until the commit that carries its fix, which flips it to `it.live`.
import { randomInt } from "node:crypto";
import { Auth, Erasure, Users } from "@awthaq/core";
import { SqlTransaction } from "@awthaq/ports";
import { Rendezvous, TestAuth } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as Organization from "../src/Organization.ts";
import * as OrganizationActiveContext from "../src/OrganizationActiveContext.ts";
import * as OrganizationActor from "../src/OrganizationActor.ts";
import * as OrganizationDirectory from "../src/OrganizationDirectory.ts";
import * as OrganizationInvitations from "../src/OrganizationInvitations.ts";
import * as OrganizationMembers from "../src/OrganizationMembers.ts";
import * as OrganizationTeams from "../src/OrganizationTeams.ts";

const built = Auth.make([Organization.Organization]);
const actor = OrganizationActor.application("OrganizationDeletionRaces.sql.test");
const unbounded = OrganizationActor.Bound.Unbounded();

const OWNER = Users.UserId("owner-deletion-races");
const MEMBER = Users.UserId("member-deletion-races");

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

/** A plain number drawn per run, so two runs against one database never share it (and never a hashed text key). */
const LATCH_KEY = randomInt(1, 2 ** 31);

/** The organization live gate's key: `organization_live:org:<id>` (ADR-EA-041 decision 10), hashed as `SqlStore.atomically` does. */
const gateKey = (organizationId: string) => `organization_live:org:${organizationId}`;

/** The pointers at an organization: sessions whose active organization it is (CWM-003). */
const pointerRows = (organizationId: string) =>
  countRows("organization_active_context", `"activeOrganizationId" = '${organizationId}'`);

const session = (sessionId: string): OrganizationActiveContext.SessionRef => ({
  sessionId,
  userId: OWNER,
});

/** The team forest's key: `organization_team:org:<id>` (ADR-EA-041 decision 9), hashed as `SqlStore.atomically` does. */
const forestKey = (organizationId: string) => `organization_team:org:${organizationId}`;

const teamsOn = {
  enabled: true,
  maximumTeams: Number.POSITIVE_INFINITY,
  maximumMembersPerTeam: Number.POSITIVE_INFINITY,
  allowRemovingAllTeams: true,
};

/** The organization and its services on a per-case schema; the arrangement runs before any trigger exists. */
const world = (suite: string) => {
  const layer = TestAuth.layer(built, {
    records: "sql",
    suite,
    services: Organization.config({ teams: teamsOn }),
  });
  const arrange = Effect.gen(function* () {
    const directory = yield* OrganizationDirectory.OrganizationDirectory;
    const members = yield* OrganizationMembers.OrganizationMembers;
    const teams = yield* OrganizationTeams.OrganizationTeams;
    const org = yield* directory.create(actor, {
      owner: OWNER,
      name: suite,
      slug: suite.replaceAll("_", "-"),
    });
    return { directory, members, teams, org };
  }).pipe(Effect.orDie);
  return { layer, arrange };
};

/**
 * R6 to R8 (F8): a member removal parked at its member-count update (after it deleted the team membership), with
 * `teams.remove` forked behind it. `remover` is the removal under test; it runs on a team the member belongs to.
 */
const memberRemovalRace = <R>(
  suite: string,
  trigger: string,
  remover: (ids: {
    readonly organizationId: string;
    readonly teamId: string;
  }) => Effect.Effect<unknown, { readonly _tag: string }, R>,
) => {
  const { layer, arrange } = world(suite);
  return Effect.gen(function* () {
    const { members, teams, org } = yield* arrange;
    const { team } = yield* teams
      .create(actor, { organizationId: org.id, name: "eng" })
      .pipe(Effect.orDie);
    yield* members
      .add(actor, { organizationId: org.id, userId: MEMBER, role: ["member"], bound: unbounded })
      .pipe(Effect.orDie);
    yield* teams
      .addMember(actor, {
        organizationId: org.id,
        teamId: team.id,
        userId: MEMBER,
        bound: unbounded,
      })
      .pipe(Effect.orDie);
    const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
    // Installed after the arrangement; the team removal never updates `organization_team`, so only the member removal's count update parks.
    const [member, removed] = yield* Rendezvous.withLatchTrigger({
      name: trigger,
      table: "organization_team",
      event: "UPDATE",
      key: LATCH_KEY,
    })(
      Effect.gen(function* () {
        const leaving = yield* Effect.forkChild(
          Effect.exit(remover({ organizationId: org.id, teamId: team.id })),
        );
        // The member removal has deleted the membership and is parked at the member-count update.
        yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
        const removing = yield* Effect.forkChild(
          Effect.exit(teams.remove(actor, { organizationId: org.id, teamId: team.id })),
        );
        // Before the fix the removal waits on the membership row the member removal deleted; after it, it still does.
        yield* Effect.raceFirst(
          Rendezvous.waitForRowLockWaiter("organization_team_membership"),
          Effect.asVoid(Fiber.await(removing)),
        );
        yield* latch.release;
        return [yield* Fiber.join(leaving), yield* Fiber.join(removing)] as const;
      }).pipe(Effect.ensuring(latch.release)),
    );
    return {
      member: outcome(member),
      removed: outcome(removed),
      teamRows: yield* countRows("organization_team", `"organizationId" = '${org.id}'`),
      memberRows: yield* countRows("organization_team_membership", `"teamId" = '${team.id}'`),
    };
  }).pipe(Effect.provide(layer));
};

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "organization deletion racing team writes (real Postgres, phase 14.1)",
  () => {
    it.live(
      "R1 F2: teams.remove racing a deletion parked at its closure delete answers TeamNotFound, no deadlock",
      () => {
        const { layer, arrange } = world("organization_DeletionRaces_r1");
        return Effect.gen(function* () {
          const { directory, members, teams, org } = yield* arrange;
          const { team } = yield* teams
            .create(actor, { organizationId: org.id, name: "eng" })
            .pipe(Effect.orDie);
          yield* members
            .add(actor, {
              organizationId: org.id,
              userId: MEMBER,
              role: ["member"],
              bound: unbounded,
            })
            .pipe(Effect.orDie);
          yield* teams
            .addMember(actor, {
              organizationId: org.id,
              teamId: team.id,
              userId: MEMBER,
              bound: unbounded,
            })
            .pipe(Effect.orDie);
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          // Installed after the arrangement, so the arrangement's own deletes are not parked.
          const [deleted, removed] = yield* Rendezvous.withLatchTrigger({
            name: "deletion_races_r1",
            table: "organization_team_closure",
            event: "DELETE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const removing = yield* Effect.forkChild(
                Effect.exit(teams.remove(actor, { organizationId: org.id, teamId: team.id })),
              );
              // Before the fix the removal waits on a membership row the deletion already deleted; after it, on the key.
              yield* Effect.raceFirst(
                Rendezvous.waitForRowLockWaiter("organization_team_membership"),
                Rendezvous.waitForAdvisoryWaiter(forestKey(org.id), { mode: "exclusive" }),
              );
              yield* latch.release;
              return [yield* Fiber.join(deleting), yield* Fiber.join(removing)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              deleted: outcome(deleted),
              removed: outcome(removed),
              teamRows: yield* countRows("organization_team", `"organizationId" = '${org.id}'`),
              orgRows: yield* countRows("organization_org", `id = '${org.id}'`),
            },
            { deleted: "ok", removed: "TeamNotFound", teamRows: 0, orgRows: 0 },
          );
        }).pipe(Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live(
      "R2 F3: teams.move racing a deletion parked at its team delete answers TeamNotFound, no closure residue",
      () => {
        const { layer, arrange } = world("organization_DeletionRaces_r2");
        return Effect.gen(function* () {
          const { directory, teams, org } = yield* arrange;
          const { team: parent } = yield* teams
            .create(actor, { organizationId: org.id, name: "parent" })
            .pipe(Effect.orDie);
          const { team: child } = yield* teams
            .create(actor, { organizationId: org.id, name: "child", parentId: parent.id })
            .pipe(Effect.orDie);
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [deleted, moved] = yield* Rendezvous.withLatchTrigger({
            name: "deletion_races_r2",
            table: "organization_team",
            event: "DELETE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const moving = yield* Effect.forkChild(
                Effect.exit(
                  teams.move(actor, {
                    organizationId: org.id,
                    teamId: child.id,
                    parentId: Option.none(),
                  }),
                ),
              );
              // Before the fix the move waits on a closure row the deletion already deleted; after it, on the key.
              yield* Effect.raceFirst(
                Effect.raceFirst(
                  Rendezvous.waitForRowLockWaiter("organization_team_closure"),
                  Rendezvous.waitForAdvisoryWaiter(forestKey(org.id), { mode: "exclusive" }),
                ),
                Effect.asVoid(Fiber.await(moving)),
              );
              yield* latch.release;
              return [yield* Fiber.join(deleting), yield* Fiber.join(moving)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          const ids = `'${parent.id}', '${child.id}'`;
          assert.deepStrictEqual(
            {
              deleted: outcome(deleted),
              moved: outcome(moved),
              closureRows: yield* countRows(
                "organization_team_closure",
                `"ancestorId" IN (${ids}) OR "descendantId" IN (${ids})`,
              ),
              teamRows: yield* countRows("organization_team", `"organizationId" = '${org.id}'`),
            },
            { deleted: "ok", moved: "TeamNotFound", closureRows: 0, teamRows: 0 },
          );
        }).pipe(Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live(
      "R3 F5: the erasure contribution racing a deletion parked at its invitation delete erases, no deadlock",
      () => {
        const { layer, arrange } = world("organization_DeletionRaces_r3");
        return Effect.gen(function* () {
          const { directory, members, teams, org } = yield* arrange;
          const invitations = yield* OrganizationInvitations.OrganizationInvitations;
          const registry = yield* Erasure.ErasureRegistry;
          const transaction = yield* SqlTransaction.SqlTransaction;
          const contribution = (yield* registry.contributions).find(
            (candidate) => candidate.id === "organization",
          );
          if (contribution === undefined)
            return yield* Effect.die(new Error("no organization erasure"));
          const { team } = yield* teams
            .create(actor, { organizationId: org.id, name: "eng" })
            .pipe(Effect.orDie);
          yield* members
            .add(actor, {
              organizationId: org.id,
              userId: MEMBER,
              role: ["member"],
              bound: unbounded,
            })
            .pipe(Effect.orDie);
          yield* teams
            .addMember(actor, {
              organizationId: org.id,
              teamId: team.id,
              userId: MEMBER,
              bound: unbounded,
            })
            .pipe(Effect.orDie);
          // The deletion must reach an `organization_invitation` DELETE, so one invitation is pending.
          yield* invitations
            .create(actor, {
              organizationId: org.id,
              inviterId: OWNER,
              email: "pending-r3@example.com",
              role: ["member"],
              bound: unbounded,
            })
            .pipe(Effect.orDie);
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [deleted, erased] = yield* Rendezvous.withLatchTrigger({
            name: "deletion_races_r3",
            table: "organization_invitation",
            event: "DELETE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              // The deletion has deleted the organization memberships when it reaches the invitations.
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const erasing = yield* Effect.forkChild(
                Effect.exit(
                  // `eraseAccount` runs every contribution in one transaction; a bare `erase` would commit its team delete early.
                  transaction
                    .withTransaction(
                      contribution.erase({ userId: MEMBER, email: "member-r3@example.com" }),
                    )
                    .pipe(Effect.catchTag("SqlError", Effect.die)),
                ),
              );
              yield* Rendezvous.waitForRowLockWaiter("organization_membership");
              yield* latch.release;
              return [yield* Fiber.join(deleting), yield* Fiber.join(erasing)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              deleted: outcome(deleted),
              erased: outcome(erased),
              orgRows: yield* countRows("organization_org", `id = '${org.id}'`),
              memberRows:
                (yield* countRows("organization_membership", `"userId" = '${MEMBER}'`)) +
                (yield* countRows("organization_team_membership", `"userId" = '${MEMBER}'`)),
            },
            { deleted: "ok", erased: "ok", orgRows: 0, memberRows: 0 },
          );
        }).pipe(Effect.provide(layer));
      },
      { timeout: 30_000 },
    );
    it.live(
      "R10 F1c: setOrganization parked at its pointer insert while the organization is deleted leaves no pointer",
      () => {
        const { layer, arrange } = world("organization_DeletionRaces_r10");
        return Effect.gen(function* () {
          const { directory, org } = yield* arrange;
          const active = yield* OrganizationActiveContext.OrganizationActiveContext;
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [set, deleted] = yield* Rendezvous.withLatchTrigger({
            name: "deletion_races_r10",
            table: "organization_active_context",
            event: "INSERT",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const setting = yield* Effect.forkChild(
                Effect.exit(active.setOrganization(session("r10-session"), Option.some(org.id))),
              );
              // The set is past its membership check and parked at the pointer insert.
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              // Before the fix the deletion runs to its end; after it, it waits on the gate the set holds shared.
              yield* Effect.raceFirst(
                Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), { mode: "exclusive" }),
                Effect.asVoid(Fiber.await(deleting)),
              );
              yield* latch.release;
              return [yield* Fiber.join(setting), yield* Fiber.join(deleting)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              set: outcome(set),
              deleted: outcome(deleted),
              pointerRows: yield* pointerRows(org.id),
              orgRows: yield* countRows("organization_org", `id = '${org.id}'`),
            },
            { set: "ok", deleted: "ok", pointerRows: 0, orgRows: 0 },
          );
        }).pipe(Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live(
      "R11 F1c: setOrganization racing a deletion parked at its organization delete answers MembershipNotFound, no pointer",
      () => {
        const { layer, arrange } = world("organization_DeletionRaces_r11");
        return Effect.gen(function* () {
          const { directory, org } = yield* arrange;
          const active = yield* OrganizationActiveContext.OrganizationActiveContext;
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [deleted, set] = yield* Rendezvous.withLatchTrigger({
            name: "deletion_races_r11",
            table: "organization_org",
            event: "DELETE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const deleting = yield* Effect.forkChild(
                Effect.exit(directory.delete(actor, { organizationId: org.id })),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const setting = yield* Effect.forkChild(
                Effect.exit(active.setOrganization(session("r11-session"), Option.some(org.id))),
              );
              // Before the fix the set runs to its end; after it, it waits on the gate the deletion holds exclusive.
              yield* Effect.raceFirst(
                Rendezvous.waitForAdvisoryWaiter(gateKey(org.id), { mode: "shared" }),
                Effect.asVoid(Fiber.await(setting)),
              );
              yield* latch.release;
              return [yield* Fiber.join(deleting), yield* Fiber.join(setting)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              deleted: outcome(deleted),
              set: outcome(set),
              pointerRows: yield* pointerRows(org.id),
              orgRows: yield* countRows("organization_org", `id = '${org.id}'`),
            },
            { deleted: "ok", set: "MembershipNotFound", pointerRows: 0, orgRows: 0 },
          );
        }).pipe(Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live(
      "R4 P9: roster apply parked at its member-count update while the team is removed answers TeamNotFound, no orphan membership",
      () => {
        const { layer, arrange } = world("organization_DeletionRaces_r4");
        return Effect.gen(function* () {
          const { members, teams, org } = yield* arrange;
          const { team } = yield* teams
            .create(actor, { organizationId: org.id, name: "eng" })
            .pipe(Effect.orDie);
          yield* members
            .add(actor, {
              organizationId: org.id,
              userId: MEMBER,
              role: ["member"],
              bound: unbounded,
            })
            .pipe(Effect.orDie);
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          // Installed after the arrangement; the removal never updates `organization_team`, so only the add's count update parks.
          const [rostered, removed] = yield* Rendezvous.withLatchTrigger({
            name: "deletion_races_r4",
            table: "organization_team",
            event: "UPDATE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const adding = yield* Effect.forkChild(
                Effect.exit(
                  teams.applyRoster(actor, {
                    organizationId: org.id,
                    teamId: team.id,
                    add: [MEMBER],
                    remove: [],
                    bound: unbounded,
                  }),
                ),
              );
              // The add has inserted its membership and is parked at the member-count update.
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const removing = yield* Effect.exit(
                teams.remove(actor, { organizationId: org.id, teamId: team.id }),
              );
              yield* latch.release;
              return [yield* Fiber.join(adding), removing] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              rostered: outcome(rostered),
              removed: outcome(removed),
              teamRows: yield* countRows("organization_team", `"organizationId" = '${org.id}'`),
              memberRows: yield* countRows(
                "organization_team_membership",
                `"teamId" = '${team.id}'`,
              ),
            },
            { rostered: "TeamNotFound", removed: "ok", teamRows: 0, memberRows: 0 },
          );
        }).pipe(Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live(
      "R5 P9: addMember parked at its member-count update while the team is removed answers TeamNotFound, no orphan membership",
      () => {
        const { layer, arrange } = world("organization_DeletionRaces_r5");
        return Effect.gen(function* () {
          const { members, teams, org } = yield* arrange;
          const { team } = yield* teams
            .create(actor, { organizationId: org.id, name: "eng" })
            .pipe(Effect.orDie);
          yield* members
            .add(actor, {
              organizationId: org.id,
              userId: MEMBER,
              role: ["member"],
              bound: unbounded,
            })
            .pipe(Effect.orDie);
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          // Installed after the arrangement; the removal never updates `organization_team`, so only the add's count update parks.
          const [added, removed] = yield* Rendezvous.withLatchTrigger({
            name: "deletion_races_r5",
            table: "organization_team",
            event: "UPDATE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const adding = yield* Effect.forkChild(
                Effect.exit(
                  teams.addMember(actor, {
                    organizationId: org.id,
                    teamId: team.id,
                    userId: MEMBER,
                    bound: unbounded,
                  }),
                ),
              );
              // The add has inserted its membership and is parked at the member-count update.
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const removing = yield* Effect.exit(
                teams.remove(actor, { organizationId: org.id, teamId: team.id }),
              );
              yield* latch.release;
              return [yield* Fiber.join(adding), removing] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          assert.deepStrictEqual(
            {
              added: outcome(added),
              removed: outcome(removed),
              teamRows: yield* countRows("organization_team", `"organizationId" = '${org.id}'`),
              memberRows: yield* countRows(
                "organization_team_membership",
                `"teamId" = '${team.id}'`,
              ),
            },
            { added: "TeamNotFound", removed: "ok", teamRows: 0, memberRows: 0 },
          );
        }).pipe(Effect.provide(layer));
      },
      { timeout: 30_000 },
    );

    it.live.fails(
      "R6 F8: teams.remove racing teams.removeMember parked at its member-count update removes both, no deadlock",
      () =>
        Effect.gen(function* () {
          const seen = yield* memberRemovalRace(
            "organization_DeletionRaces_r6",
            "deletion_races_r6",
            ({ organizationId, teamId }) =>
              Effect.gen(function* () {
                const teams = yield* OrganizationTeams.OrganizationTeams;
                return yield* teams.removeMember(actor, { organizationId, teamId, userId: MEMBER });
              }),
          );
          assert.deepStrictEqual(
            {
              memberRemoved: seen.member,
              teamRemoved: seen.removed,
              teamRows: seen.teamRows,
              memberRows: seen.memberRows,
            },
            { memberRemoved: "ok", teamRemoved: "ok", teamRows: 0, memberRows: 0 },
          );
        }),
      { timeout: 30_000 },
    );

    it.live.fails(
      "R7 F8: teams.remove racing an organization member remove parked at its team-membership cleanup removes both, no deadlock",
      () =>
        Effect.gen(function* () {
          const seen = yield* memberRemovalRace(
            "organization_DeletionRaces_r7",
            "deletion_races_r7",
            ({ organizationId }) =>
              Effect.gen(function* () {
                const members = yield* OrganizationMembers.OrganizationMembers;
                return yield* members.remove(actor, { organizationId, userId: MEMBER });
              }),
          );
          assert.deepStrictEqual(
            {
              memberRemoved: seen.member,
              teamRemoved: seen.removed,
              teamRows: seen.teamRows,
              memberRows: seen.memberRows,
            },
            { memberRemoved: "ok", teamRemoved: "ok", teamRows: 0, memberRows: 0 },
          );
        }),
      { timeout: 30_000 },
    );

    it.live.fails(
      "R8 F8: teams.remove racing the erasure contribution parked at its team-membership cleanup removes both, no deadlock",
      () =>
        Effect.gen(function* () {
          const seen = yield* memberRemovalRace(
            "organization_DeletionRaces_r8",
            "deletion_races_r8",
            () =>
              Effect.gen(function* () {
                const registry = yield* Erasure.ErasureRegistry;
                const transaction = yield* SqlTransaction.SqlTransaction;
                const contribution = (yield* registry.contributions).find(
                  (candidate) => candidate.id === "organization",
                );
                if (contribution === undefined)
                  return yield* Effect.die(new Error("no organization erasure"));
                // `eraseAccount` runs every contribution in one transaction; a bare `erase` would commit its team delete early.
                return yield* transaction
                  .withTransaction(
                    contribution.erase({ userId: MEMBER, email: "member-r8@example.com" }),
                  )
                  .pipe(Effect.catchTag("SqlError", Effect.die));
              }),
          );
          assert.deepStrictEqual(
            {
              erased: seen.member,
              teamRemoved: seen.removed,
              teamRows: seen.teamRows,
              memberRows: seen.memberRows,
            },
            { erased: "ok", teamRemoved: "ok", teamRows: 0, memberRows: 0 },
          );
        }),
      { timeout: 30_000 },
    );

    it.live(
      "R9 P9 guard: a roster add racing teams.remove parked at its closure delete leaves no membership for the removed team",
      () => {
        const { layer, arrange } = world("organization_DeletionRaces_r9");
        return Effect.gen(function* () {
          const { members, teams, org } = yield* arrange;
          const { team } = yield* teams
            .create(actor, { organizationId: org.id, name: "eng" })
            .pipe(Effect.orDie);
          yield* members
            .add(actor, {
              organizationId: org.id,
              userId: MEMBER,
              role: ["member"],
              bound: unbounded,
            })
            .pipe(Effect.orDie);
          const latch = yield* Rendezvous.holdAdvisoryLatch(LATCH_KEY);
          const [removed, rostered] = yield* Rendezvous.withLatchTrigger({
            name: "deletion_races_r9",
            table: "organization_team_closure",
            event: "DELETE",
            key: LATCH_KEY,
          })(
            Effect.gen(function* () {
              const removing = yield* Effect.forkChild(
                Effect.exit(teams.remove(actor, { organizationId: org.id, teamId: team.id })),
              );
              // The removal is parked at its closure delete; which of its other deletes ran is the order under test.
              yield* Rendezvous.waitForAdvisoryWaiter(LATCH_KEY);
              const rostering = yield* Effect.forkChild(
                Effect.exit(
                  teams.applyRoster(actor, {
                    organizationId: org.id,
                    teamId: team.id,
                    add: [MEMBER],
                    remove: [],
                    bound: unbounded,
                  }),
                ),
              );
              // With the team row deleted first the add waits on that row; with it deleted last the add commits.
              yield* Effect.raceFirst(
                Rendezvous.waitForRowLockWaiter("organization_team"),
                Effect.asVoid(Fiber.await(rostering)),
              );
              yield* latch.release;
              return [yield* Fiber.join(removing), yield* Fiber.join(rostering)] as const;
            }).pipe(Effect.ensuring(latch.release)),
          );
          const rosterAnswer = outcome(rostered);
          assert.deepStrictEqual(
            {
              rostered:
                rosterAnswer === "ok" || rosterAnswer === "TeamNotFound"
                  ? "sequential"
                  : rosterAnswer,
              removed: outcome(removed),
              teamRows: yield* countRows("organization_team", `"organizationId" = '${org.id}'`),
              memberRows: yield* countRows(
                "organization_team_membership",
                `"teamId" = '${team.id}'`,
              ),
            },
            { rostered: "sequential", removed: "ok", teamRows: 0, memberRows: 0 },
          );
        }).pipe(Effect.provide(layer));
      },
      { timeout: 30_000 },
    );
  },
);

// SQLite and Postgres: no interleaving to force, the organization row is simply gone under a live membership.
describe("organization deletion and the active-organization pointer (SQLite and Postgres, phase 14.1)", () => {
  it.effect(
    "R12 F1c twin: setOrganization naming an organization whose row is gone answers MembershipNotFound, no pointer",
    () => {
      const { layer, arrange } = world("organization_DeletionRaces_r12");
      return Effect.gen(function* () {
        const { org } = yield* arrange;
        const active = yield* OrganizationActiveContext.OrganizationActiveContext;
        const sql = yield* SqlClient.SqlClient;
        // Only the organization row: the membership stays, so the early membership check passes and the suspension check reads none.
        yield* sql.unsafe(`DELETE FROM organization_org WHERE id = '${org.id}'`).pipe(Effect.orDie);
        const set = yield* Effect.exit(
          active.setOrganization(session("r12-session"), Option.some(org.id)),
        );
        assert.deepStrictEqual(
          { set: outcome(set), pointerRows: yield* pointerRows(org.id) },
          { set: "MembershipNotFound", pointerRows: 0 },
        );
      }).pipe(Effect.provide(layer));
    },
  );
});
