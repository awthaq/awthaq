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

    it.live.fails(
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
  },
);
