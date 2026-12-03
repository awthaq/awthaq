// @awthaq/organization — TeamRecords
//
// spec.md's "Teams" (opt-in via `OrganizationConfig.teams.enabled`):
// persistence for `organization_team` and `organization_team_membership`,
// mirroring `MembershipRecords.ts`/`OrgRoleRecords.ts`'s own shape. `team`'s
// `memberCount` is a durable counter (better-auth's own design: "a durable
// counter used to enforce capacity") maintained directly on
// `addTeamMember`/`removeTeamMember` rather than recomputed via `COUNT`
// every time.
//
// OHS-002: each `layerSql` operation that is inherently several statements
// (`removeTeam`, `removeAllTeamsForOrganization`, `addTeamMember`,
// `removeTeamMember`, `removeUserFromOrganizationTeams`) runs in one
// `sql.withTransaction`, so it is atomic even when called directly; inside a
// caller's own transaction (`Organization`'s cascades) it is a savepoint. This
// is the bounded exception BEH-EA-035 documents for a plugin's own records
// service — composing *two* records calls stays the domain service's job.
//
// OHS-001 (wayfinder ticket 34): teams form a per-organization forest. `parentId`
// is the adjacency (write side); `organization_team_closure` under `layerSql`
// holds every (ancestor, descendant, depth) pair — self rows at depth 0 — so
// `getAncestors`/`getDescendants`/`getSubtree` are single indexed lookups, and
// create/move/remove keep it in step inside one transaction. `layerMemory`
// derives the same answers by walking parent pointers. Hierarchy is structure
// only: it grants no permission inheritance (OHS-004).

import { Keyset, SqlTransaction } from "@awthaq/ports";
import { Users } from "@awthaq/core";
import { KeysetSql, Models as SqlModels, SqlStore, StoreFailure, TenantScoped } from "@awthaq/sql";
import * as Brand from "effect/Brand";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ord from "effect/Order";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

export interface TeamRecord {
  readonly id: string;
  readonly name: string;
  readonly organizationId: string;
  readonly memberCount: number;
  /** OHS-001: the parent team, `None` for a root. Always in the same organization. */
  readonly parentId: Option.Option<string>;
  readonly createdAt: DateTime.Utc;
  readonly updatedAt: DateTime.Utc;
}

interface TeamMembershipFields {
  readonly id: string;
  readonly teamId: string;
  readonly userId: Users.UserId;
  /** OHS-004: team-scoped role names (`["member"]` by default), resolved through `OrganizationConfig.teamStatements`. */
  readonly role: ReadonlyArray<string>;
  readonly createdAt: DateTime.Utc;
}

/** MTI-001: branded like `MembershipRecords.MembershipRecord` — the witness `ActiveContextRecords.setTeam` requires. */
export type TeamMembershipRecord = Brand.Branded<TeamMembershipFields, "TeamMembershipRecord">;
const brandTeamMembership = Brand.nominal<TeamMembershipRecord>();

export class TeamRecordNotFound extends Data.TaggedError("TeamRecordNotFound")<{
  readonly id: string;
}> {}

/** OHS-001: a move would place a team under itself or one of its own descendants. */
export class TeamHierarchyCycle extends Data.TaggedError("TeamRecords/HierarchyCycle")<{
  readonly id: string;
  readonly parentId: string;
}> {}

/** OHS-001: a team that still has child teams cannot be removed; move or remove them first. */
export class TeamHasChildren extends Data.TaggedError("TeamRecords/HasChildren")<{
  readonly id: string;
}> {}

/** `removeTeam`'s `keepOne`: the team is its organization's last (`allowRemovingAllTeams: false`). */
export class TeamRecordLastTeam extends Data.TaggedError("TeamRecords/LastTeam")<{
  readonly organizationId: string;
}> {}

/** `createTeam`'s `within`: the organization already has that many teams (`maximumTeams`). */
export class TeamRecordLimitReached extends Data.TaggedError("TeamRecords/LimitReached")<{
  readonly organizationId: string;
  readonly limit: number;
}> {}

/** `addTeamMember`'s `within`: the team already has that many members (`maximumMembersPerTeam`). */
export class TeamRecordMemberLimitReached extends Data.TaggedError(
  "TeamRecords/MemberLimitReached",
)<{
  readonly teamId: string;
  readonly limit: number;
}> {}

export class TeamMembershipRecordNotFound extends Data.TaggedError("TeamMembershipRecordNotFound")<{
  readonly teamId: string;
  readonly userId: string;
}> {}

/** OHS-003: `(teamId, userId)` is unique — a second add is refused, so `memberCount` can never over-count. */
export class TeamMembershipRecordAlreadyExists extends Data.TaggedError(
  "TeamMembershipRecordAlreadyExists",
)<{
  readonly teamId: string;
  readonly userId: string;
}> {}

export interface TeamRecordsShape {
  /**
   * With a `parentId`, that team must exist in the same organization (`TeamRecordNotFound` otherwise). Atomic
   * (plan 25): with `within`, refuses with `TeamRecordLimitReached` when the organization already has that many
   * teams. SQL runs under the organization's forest lock, so a parent cannot be removed between the check and
   * the insert (plan 24 C2).
   */
  readonly createTeam: (
    input: {
      /** The team's id when the caller generated it ahead (team create runs its roster vetoes with it); generated here otherwise. */
      readonly id?: string | undefined;
      readonly organizationId: string;
      readonly name: string;
      readonly parentId?: string | undefined;
    },
    options?: { readonly within?: number | undefined },
  ) => Effect.Effect<
    TeamRecord,
    TeamRecordNotFound | TeamRecordLimitReached | StoreFailure.StoreUnavailable
  >;
  readonly findTeamById: (
    organizationId: string,
    id: string,
  ) => Effect.Effect<Option.Option<TeamRecord>, StoreFailure.StoreUnavailable>;
  /**
   * RZS-005: resolves a team from its id alone, for callers (the qadi
   * `team-member` relation) that are handed only a resource id and must tell
   * "no such team" apart from "not a member". Not tenant-scoped by design —
   * it answers existence, never data, to the relationship resolver.
   */
  readonly findTeamByIdAnyOrg: (
    grant: TenantScoped.CrossTenant,

    id: string,
  ) => Effect.Effect<Option.Option<TeamRecord>, StoreFailure.StoreUnavailable>;
  /** Ordered by `(createdAt, id)` (plan 24 R3). */
  readonly listTeamsByOrganization: (
    organizationId: string,
  ) => Effect.Effect<ReadonlyArray<TeamRecord>, StoreFailure.StoreUnavailable>;
  readonly countTeamsByOrganization: (
    organizationId: string,
  ) => Effect.Effect<number, StoreFailure.StoreUnavailable>;
  readonly updateTeam: (
    organizationId: string,
    id: string,
    name: string,
  ) => Effect.Effect<TeamRecord, TeamRecordNotFound | StoreFailure.StoreUnavailable>;
  /**
   * OHS-001: re-parents a team — with its whole subtree — under `parentId`, or
   * to the root with `None`. A parent in another organization is
   * `TeamRecordNotFound`; the team itself or any of its descendants is
   * `TeamHierarchyCycle`.
   */
  readonly moveTeam: (input: {
    readonly organizationId: string;
    readonly id: string;
    readonly parentId: Option.Option<string>;
  }) => Effect.Effect<
    TeamRecord,
    TeamRecordNotFound | TeamHierarchyCycle | StoreFailure.StoreUnavailable
  >;
  // Atomic (plan 25, plan 24 C1): SQL runs under the organization's forest lock, so two crossing moves cannot
  // both pass the cycle check.
  /** OHS-001: the team's ancestors, nearest first, excluding the team itself. */
  readonly getAncestors: (
    organizationId: string,
    id: string,
  ) => Effect.Effect<ReadonlyArray<TeamRecord>, StoreFailure.StoreUnavailable>;
  /** OHS-001: every team below this one, nearest first, excluding the team itself. */
  readonly getDescendants: (
    organizationId: string,
    id: string,
  ) => Effect.Effect<ReadonlyArray<TeamRecord>, StoreFailure.StoreUnavailable>;
  /** OHS-001: the team itself followed by its descendants. */
  readonly getSubtree: (
    organizationId: string,
    id: string,
  ) => Effect.Effect<ReadonlyArray<TeamRecord>, StoreFailure.StoreUnavailable>;
  /**
   * Removes the team and cascades every one of its `TeamMembershipRecord` rows.
   * OHS-001: a team with children is `TeamHasChildren`. Atomic (plan 25): with `keepOne`, the organization's
   * last team is `TeamRecordLastTeam`; the count, the children check and the delete are one step (SQL: under
   * the organization's forest lock).
   */
  readonly removeTeam: (
    organizationId: string,
    id: string,
    options?: { readonly keepOne?: boolean | undefined },
  ) => Effect.Effect<
    void,
    TeamRecordNotFound | TeamHasChildren | TeamRecordLastTeam | StoreFailure.StoreUnavailable
  >;
  /** Used by `Organization.delete`'s own cascade. */
  readonly removeAllTeamsForOrganization: (
    organizationId: string,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  /**
   * Increments the owning team's `memberCount`; atomic with the row insert under `layerSql`. Atomic (plan 25):
   * with `within`, refuses with `TeamRecordMemberLimitReached` when the team already has that many members
   * (SQL: one conditional `UPDATE ... WHERE "memberCount" < within`).
   */
  readonly addTeamMember: (
    input: {
      readonly teamId: string;
      readonly userId: Users.UserId;
      readonly role?: ReadonlyArray<string> | undefined;
    },
    options?: { readonly within?: number | undefined },
  ) => Effect.Effect<
    TeamMembershipRecord,
    TeamMembershipRecordAlreadyExists | TeamRecordMemberLimitReached | StoreFailure.StoreUnavailable
  >;
  /** OHS-004: replaces a team membership's role names. */
  readonly updateTeamMemberRole: (
    teamId: string,
    userId: Users.UserId,
    role: ReadonlyArray<string>,
  ) => Effect.Effect<
    TeamMembershipRecord,
    TeamMembershipRecordNotFound | StoreFailure.StoreUnavailable
  >;
  /** Decrements the owning team's `memberCount`. */
  readonly removeTeamMember: (
    teamId: string,
    userId: Users.UserId,
  ) => Effect.Effect<void, TeamMembershipRecordNotFound | StoreFailure.StoreUnavailable>;
  /**
   * CWM-003/N9: removes a user from every team of one organization (the
   * user left or was removed from it), decrementing each `memberCount`.
   * Returns the ids of the teams the user was actually on, so the caller can
   * publish one `teamMemberRemoved` per row. Atomic under `layerSql`.
   */
  readonly removeUserFromOrganizationTeams: (
    organizationId: string,
    userId: Users.UserId,
  ) => Effect.Effect<ReadonlyArray<string>, StoreFailure.StoreUnavailable>;
  /**
   * CSG-001: removes a user from every team of every organization (the account is
   * being erased), decrementing each `memberCount`. Idempotent; atomic under `layerSql`.
   */
  readonly removeUserFromAllTeams: (
    grant: TenantScoped.CrossTenant,

    userId: Users.UserId,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  /** RRC-003 (BEH-EA-162): a decision read — always the primary, never `ReadRouting`-eligible, so a removal is visible on the very next decision. */
  readonly findTeamMembership: (
    teamId: string,
    userId: Users.UserId,
  ) => Effect.Effect<Option.Option<TeamMembershipRecord>, StoreFailure.StoreUnavailable>;
  readonly listTeamMembers: (
    teamId: string,
  ) => Effect.Effect<ReadonlyArray<TeamMembershipRecord>, StoreFailure.StoreUnavailable>;
  /** Every team, within one organization, the given user belongs to. */
  readonly listTeamsByUser: (
    organizationId: string,
    userId: Users.UserId,
  ) => Effect.Effect<ReadonlyArray<TeamRecord>, StoreFailure.StoreUnavailable>;
}

export class TeamRecords extends Context.Service<TeamRecords, TeamRecordsShape>()(
  "awthaq/organization/records/TeamRecords",
) {}

const teamNotFound = (id: string): TeamRecordNotFound => new TeamRecordNotFound({ id });
const teamMembershipNotFound = (teamId: string, userId: string): TeamMembershipRecordNotFound =>
  new TeamMembershipRecordNotFound({ teamId, userId });

/**
 * The one order a team listing answers in on every adapter: `(createdAt, id)` ascending, `id` by code unit. The
 * columns are qualified so the join statement and the aliased single-table statement read the same ones.
 */
export const teamOrder: Keyset.Order<TeamRecord> = {
  keys: [
    Keyset.key({
      column: "t.createdAt",
      direction: "asc",
      order: DateTime.Order,
      row: (team) => team.createdAt,
    }),
    Keyset.key({
      column: "t.id",
      direction: "asc",
      text: "canonical",
      order: Ord.String,
      row: (team) => team.id,
    }),
  ],
};

/** `listTeamMembers`' order: `(createdAt, id)` ascending, `id` by code unit. */
export const teamMemberOrder: Keyset.Order<TeamMembershipRecord> = {
  keys: [
    Keyset.key({
      column: "createdAt",
      direction: "asc",
      order: DateTime.Order,
      row: (member) => member.createdAt,
    }),
    Keyset.key({
      column: "id",
      direction: "asc",
      text: "canonical",
      order: Ord.String,
      row: (member) => member.id,
    }),
  ],
};

/** A team and its closure depth from the team asked about: `0` for that team, `1` for a parent or child, and so on. */
export interface Positioned {
  readonly team: TeamRecord;
  readonly depth: number;
}

/** `getAncestors`' order: nearest first. A chain has one ancestor per depth, so the one key is total. */
export const ancestorOrder: Keyset.Order<Positioned> = {
  keys: [
    Keyset.key({
      column: "c.depth",
      direction: "asc",
      order: Ord.Number,
      row: (position) => position.depth,
    }),
  ],
};

/** `getDescendants`' and `getSubtree`' order: by depth, then `(createdAt, id)` ascending within a depth. */
export const descendantOrder: Keyset.Order<Positioned> = {
  keys: [
    Keyset.key({
      column: "c.depth",
      direction: "asc",
      order: Ord.Number,
      row: (position) => position.depth,
    }),
    Keyset.key({
      column: "t.createdAt",
      direction: "asc",
      order: DateTime.Order,
      row: (position) => position.team.createdAt,
    }),
    Keyset.key({
      column: "t.id",
      direction: "asc",
      text: "canonical",
      order: Ord.String,
      row: (position) => position.team.id,
    }),
  ],
};

// ---- layerMemory ------------------------------------------------------------

interface State {
  readonly teams: HashMap.HashMap<string, TeamRecord>;
  readonly memberships: HashMap.HashMap<string, TeamMembershipRecord>;
}

const DEFAULT_TEAM_ROLE: ReadonlyArray<string> = ["member"];

const membershipKeyOf = (teamId: string, userId: string): string => `${teamId}:${userId}`;

export const layerMemory = Layer.effect(
  TeamRecords,
  Effect.gen(function* () {
    const state = yield* Ref.make<State>({ teams: HashMap.empty(), memberships: HashMap.empty() });
    const random = yield* SecureRandom.SecureRandom;

    const createTeam: TeamRecordsShape["createTeam"] = Effect.fnUntraced(
      function* (input, options) {
        const within = options?.within;
        const id = input.id ?? (yield* random.uuidV7());
        const now = yield* DateTime.now;
        const record: TeamRecord = {
          id,
          name: input.name,
          organizationId: input.organizationId,
          memberCount: 0,
          parentId: Option.fromNullishOr(input.parentId),
          createdAt: now,
          updatedAt: now,
        };
        return yield* Ref.modify(
          state,
          (
            s,
          ): readonly [
            Result.Result<TeamRecord, TeamRecordNotFound | TeamRecordLimitReached>,
            State,
          ] => {
            if (input.parentId !== undefined) {
              const parent = HashMap.get(s.teams, input.parentId);
              if (Option.isNone(parent) || parent.value.organizationId !== input.organizationId) {
                return [Result.fail(teamNotFound(input.parentId)), s];
              }
            }
            if (
              within !== undefined &&
              Array.from(HashMap.values(s.teams)).filter(
                (row) => row.organizationId === input.organizationId,
              ).length >= within
            ) {
              return [
                Result.fail(
                  new TeamRecordLimitReached({
                    organizationId: input.organizationId,
                    limit: within,
                  }),
                ),
                s,
              ];
            }
            return [Result.succeed(record), { ...s, teams: HashMap.set(s.teams, id, record) }];
          },
        ).pipe(Effect.flatMap(Effect.fromResult));
      },
    );

    // OHS-001: derived from parent pointers; the SQL layer reads its closure table instead.
    const ancestorsIn = (teams: HashMap.HashMap<string, TeamRecord>, start: TeamRecord) => {
      const chain: Array<Positioned> = [];
      const seen = new Set<string>([start.id]);
      let cursor = start.parentId;
      while (Option.isSome(cursor) && !seen.has(cursor.value)) {
        const next = HashMap.get(teams, cursor.value);
        if (Option.isNone(next)) break;
        seen.add(next.value.id);
        chain.push({ team: next.value, depth: chain.length + 1 });
        cursor = next.value.parentId;
      }
      return chain;
    };

    const descendantsIn = (teams: HashMap.HashMap<string, TeamRecord>, start: TeamRecord) => {
      const all = Array.from(HashMap.values(teams));
      const out: Array<Positioned> = [];
      let level: ReadonlyArray<string> = [start.id];
      for (let depth = 1; level.length > 0; depth++) {
        const parents = new Set(level);
        const next = all.filter(
          (row) => Option.isSome(row.parentId) && parents.has(row.parentId.value),
        );
        out.push(...next.map((team) => ({ team, depth })));
        level = next.map((row) => row.id);
      }
      return out;
    };

    const getAncestors: TeamRecordsShape["getAncestors"] = (organizationId, id) =>
      Ref.get(state).pipe(
        Effect.map((s) => {
          const team = HashMap.get(s.teams, id);
          return Option.isSome(team) && team.value.organizationId === organizationId
            ? Keyset.sorted(ancestorOrder, ancestorsIn(s.teams, team.value)).map((row) => row.team)
            : [];
        }),
      );

    const getDescendants: TeamRecordsShape["getDescendants"] = (organizationId, id) =>
      Ref.get(state).pipe(
        Effect.map((s) => {
          const team = HashMap.get(s.teams, id);
          return Option.isSome(team) && team.value.organizationId === organizationId
            ? Keyset.sorted(descendantOrder, descendantsIn(s.teams, team.value)).map(
                (row) => row.team,
              )
            : [];
        }),
      );

    const getSubtree: TeamRecordsShape["getSubtree"] = (organizationId, id) =>
      Ref.get(state).pipe(
        Effect.map((s) => {
          const team = HashMap.get(s.teams, id);
          return Option.isSome(team) && team.value.organizationId === organizationId
            ? Keyset.sorted(descendantOrder, [
                { team: team.value, depth: 0 },
                ...descendantsIn(s.teams, team.value),
              ]).map((row) => row.team)
            : [];
        }),
      );

    const moveTeam: TeamRecordsShape["moveTeam"] = (input) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        return yield* Ref.modify(
          state,
          (
            s,
          ): readonly [
            Result.Result<TeamRecord, TeamRecordNotFound | TeamHierarchyCycle>,
            State,
          ] => {
            const team = HashMap.get(s.teams, input.id);
            if (Option.isNone(team) || team.value.organizationId !== input.organizationId) {
              return [Result.fail(teamNotFound(input.id)), s] as const;
            }
            if (Option.isSome(input.parentId)) {
              const parentId = input.parentId.value;
              const parent = HashMap.get(s.teams, parentId);
              if (Option.isNone(parent) || parent.value.organizationId !== input.organizationId) {
                return [Result.fail(teamNotFound(parentId)), s] as const;
              }
              const cyclic =
                parentId === input.id ||
                descendantsIn(s.teams, team.value).some((row) => row.team.id === parentId);
              if (cyclic) {
                return [
                  Result.fail(new TeamHierarchyCycle({ id: input.id, parentId })),
                  s,
                ] as const;
              }
            }
            const updated: TeamRecord = { ...team.value, parentId: input.parentId, updatedAt: now };
            return [
              Result.succeed(updated),
              { ...s, teams: HashMap.set(s.teams, input.id, updated) },
            ] as const;
          },
        ).pipe(Effect.flatMap(Effect.fromResult));
      });

    const findTeamById: TeamRecordsShape["findTeamById"] = (organizationId, id) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          HashMap.get(s.teams, id).pipe(
            Option.filter((row) => row.organizationId === organizationId),
          ),
        ),
      );

    const findTeamByIdAnyOrg: TeamRecordsShape["findTeamByIdAnyOrg"] = (_grant, id) =>
      Ref.get(state).pipe(Effect.map((s) => HashMap.get(s.teams, id)));

    const listTeamsByOrganization: TeamRecordsShape["listTeamsByOrganization"] = (organizationId) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Keyset.sorted(
            teamOrder,
            Array.from(HashMap.values(s.teams)).filter(
              (row) => row.organizationId === organizationId,
            ),
          ),
        ),
      );

    const countTeamsByOrganization: TeamRecordsShape["countTeamsByOrganization"] = (
      organizationId,
    ) => listTeamsByOrganization(organizationId).pipe(Effect.map((rows) => rows.length));

    const updateTeam: TeamRecordsShape["updateTeam"] = (organizationId, id, name) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        return yield* Ref.modify(
          state,
          (s): readonly [Result.Result<TeamRecord, TeamRecordNotFound>, State] => {
            const existing = HashMap.get(s.teams, id);
            if (Option.isNone(existing) || existing.value.organizationId !== organizationId) {
              return [Result.fail(teamNotFound(id)), s] as const;
            }
            const updated: TeamRecord = { ...existing.value, name, updatedAt: now };
            return [
              Result.succeed(updated),
              { ...s, teams: HashMap.set(s.teams, id, updated) },
            ] as const;
          },
        ).pipe(Effect.flatMap(Effect.fromResult));
      });

    const removeTeam: TeamRecordsShape["removeTeam"] = (organizationId, id, options) =>
      Ref.modify(
        state,
        (
          s,
        ): readonly [
          Result.Result<void, TeamRecordNotFound | TeamHasChildren | TeamRecordLastTeam>,
          State,
        ] => {
          const existing = HashMap.get(s.teams, id);
          if (Option.isNone(existing) || existing.value.organizationId !== organizationId) {
            return [Result.fail(teamNotFound(id)), s];
          }
          const hasChildren = Array.from(HashMap.values(s.teams)).some(
            (row) => Option.isSome(row.parentId) && row.parentId.value === id,
          );
          if (hasChildren) return [Result.fail(new TeamHasChildren({ id })), s];
          if (
            options?.keepOne === true &&
            Array.from(HashMap.values(s.teams)).filter(
              (row) => row.organizationId === organizationId,
            ).length <= 1
          ) {
            return [Result.fail(new TeamRecordLastTeam({ organizationId })), s];
          }
          const memberships = Array.from(HashMap.entries(s.memberships)).reduce(
            (acc, [key, row]) => (row.teamId === id ? HashMap.remove(acc, key) : acc),
            s.memberships,
          );
          return [Result.succeed(undefined), { teams: HashMap.remove(s.teams, id), memberships }];
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const removeAllTeamsForOrganization: TeamRecordsShape["removeAllTeamsForOrganization"] = (
      organizationId,
    ) =>
      Ref.update(state, (s) => {
        const removedIds = new Set(
          Array.from(HashMap.values(s.teams))
            .filter((row) => row.organizationId === organizationId)
            .map((row) => row.id),
        );
        const teams = Array.from(HashMap.entries(s.teams)).reduce(
          (acc, [key, row]) =>
            row.organizationId === organizationId ? HashMap.remove(acc, key) : acc,
          s.teams,
        );
        const memberships = Array.from(HashMap.entries(s.memberships)).reduce(
          (acc, [key, row]) => (removedIds.has(row.teamId) ? HashMap.remove(acc, key) : acc),
          s.memberships,
        );
        return { teams, memberships };
      });

    const addTeamMember: TeamRecordsShape["addTeamMember"] = Effect.fnUntraced(
      function* (input, options) {
        const within = options?.within;
        const id = yield* random.uuidV7();
        const now = yield* DateTime.now;
        const record = brandTeamMembership({
          id,
          teamId: input.teamId,
          userId: input.userId,
          role: input.role ?? DEFAULT_TEAM_ROLE,
          createdAt: now,
        });
        const key = membershipKeyOf(input.teamId, input.userId);
        return yield* Ref.modify(
          state,
          (
            s,
          ): readonly [
            Result.Result<
              TeamMembershipRecord,
              TeamMembershipRecordAlreadyExists | TeamRecordMemberLimitReached
            >,
            State,
          ] => {
            if (HashMap.has(s.memberships, key)) {
              return [
                Result.fail(
                  new TeamMembershipRecordAlreadyExists({
                    teamId: input.teamId,
                    userId: input.userId,
                  }),
                ),
                s,
              ];
            }
            const team = HashMap.get(s.teams, input.teamId);
            if (within !== undefined && Option.isSome(team) && team.value.memberCount >= within) {
              return [
                Result.fail(
                  new TeamRecordMemberLimitReached({ teamId: input.teamId, limit: within }),
                ),
                s,
              ];
            }
            const teams = Option.isSome(team)
              ? HashMap.set(s.teams, input.teamId, {
                  ...team.value,
                  memberCount: team.value.memberCount + 1,
                })
              : s.teams;
            return [
              Result.succeed(record),
              { teams, memberships: HashMap.set(s.memberships, key, record) },
            ];
          },
        ).pipe(Effect.flatMap(Effect.fromResult));
      },
    );

    const updateTeamMemberRole: TeamRecordsShape["updateTeamMemberRole"] = (teamId, userId, role) =>
      Ref.modify(
        state,
        (
          s,
        ): readonly [Result.Result<TeamMembershipRecord, TeamMembershipRecordNotFound>, State] => {
          const key = membershipKeyOf(teamId, userId);
          const existing = HashMap.get(s.memberships, key);
          if (Option.isNone(existing)) {
            return [Result.fail(teamMembershipNotFound(teamId, userId)), s] as const;
          }
          const updated = brandTeamMembership({ ...existing.value, role });
          return [
            Result.succeed(updated),
            { ...s, memberships: HashMap.set(s.memberships, key, updated) },
          ] as const;
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const removeTeamMember: TeamRecordsShape["removeTeamMember"] = (teamId, userId) =>
      Ref.modify(
        state,
        (s): readonly [Result.Result<void, TeamMembershipRecordNotFound>, State] => {
          const key = membershipKeyOf(teamId, userId);
          if (!HashMap.has(s.memberships, key)) {
            return [Result.fail(teamMembershipNotFound(teamId, userId)), s] as const;
          }
          const team = HashMap.get(s.teams, teamId);
          const teams = Option.isSome(team)
            ? HashMap.set(s.teams, teamId, {
                ...team.value,
                memberCount: Math.max(0, team.value.memberCount - 1),
              })
            : s.teams;
          return [
            Result.succeed(undefined),
            { teams, memberships: HashMap.remove(s.memberships, key) },
          ] as const;
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const removeUserFromOrganizationTeams: TeamRecordsShape["removeUserFromOrganizationTeams"] = (
      organizationId,
      userId,
    ) =>
      Ref.modify(state, (s): readonly [ReadonlyArray<string>, State] => {
        const orgTeamIds = new Set(
          Array.from(HashMap.values(s.teams))
            .filter((row) => row.organizationId === organizationId)
            .map((row) => row.id),
        );
        const removed = Array.from(HashMap.entries(s.memberships)).filter(
          ([, row]) => row.userId === userId && orgTeamIds.has(row.teamId),
        );
        const memberships = removed.reduce((acc, [key]) => HashMap.remove(acc, key), s.memberships);
        const teams = removed.reduce((acc, [, row]) => {
          const team = HashMap.get(acc, row.teamId);
          return Option.isSome(team)
            ? HashMap.set(acc, row.teamId, {
                ...team.value,
                memberCount: Math.max(0, team.value.memberCount - 1),
              })
            : acc;
        }, s.teams);
        return [removed.map(([, row]) => row.teamId), { teams, memberships }] as const;
      });

    const removeUserFromAllTeams: TeamRecordsShape["removeUserFromAllTeams"] = (_grant, userId) =>
      Ref.update(state, (s): State => {
        const removed = Array.from(HashMap.entries(s.memberships)).filter(
          ([, row]) => row.userId === userId,
        );
        const memberships = removed.reduce((acc, [key]) => HashMap.remove(acc, key), s.memberships);
        const teams = removed.reduce((acc, [, row]) => {
          const team = HashMap.get(acc, row.teamId);
          return Option.isSome(team)
            ? HashMap.set(acc, row.teamId, {
                ...team.value,
                memberCount: Math.max(0, team.value.memberCount - 1),
              })
            : acc;
        }, s.teams);
        return { teams, memberships };
      });

    const findTeamMembership: TeamRecordsShape["findTeamMembership"] = (teamId, userId) =>
      Ref.get(state).pipe(
        Effect.map((s) => HashMap.get(s.memberships, membershipKeyOf(teamId, userId))),
      );

    const listTeamMembers: TeamRecordsShape["listTeamMembers"] = (teamId) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Keyset.sorted(
            teamMemberOrder,
            Array.from(HashMap.values(s.memberships)).filter((row) => row.teamId === teamId),
          ),
        ),
      );

    const listTeamsByUser: TeamRecordsShape["listTeamsByUser"] = (organizationId, userId) =>
      Ref.get(state).pipe(
        Effect.map((s) => {
          const teamIds = new Set(
            Array.from(HashMap.values(s.memberships))
              .filter((row) => row.userId === userId)
              .map((row) => row.teamId),
          );
          return Keyset.sorted(
            teamOrder,
            Array.from(HashMap.values(s.teams)).filter(
              (row) => row.organizationId === organizationId && teamIds.has(row.id),
            ),
          );
        }),
      );

    return {
      createTeam,
      findTeamById,
      findTeamByIdAnyOrg,
      listTeamsByOrganization,
      countTeamsByOrganization,
      updateTeam,
      moveTeam,
      getAncestors,
      getDescendants,
      getSubtree,
      removeTeam,
      removeAllTeamsForOrganization,
      addTeamMember,
      updateTeamMemberRole,
      removeTeamMember,
      removeUserFromOrganizationTeams,
      removeUserFromAllTeams,
      findTeamMembership,
      listTeamMembers,
      listTeamsByUser,
    };
  }),
);

// ---- layerSql -----------------------------------------------------------------

const makeTeamRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    organizationId: Schema.String,
    memberCount: Schema.Number,
    parentId: Schema.NullOr(Schema.String),
    createdAt: wire.dateTime,
    updatedAt: wire.dateTime,
  });

type TeamRow = ReturnType<typeof makeTeamRow>["Type"];

const toTeamRecord = (row: TeamRow): TeamRecord => ({
  id: row.id,
  name: row.name,
  organizationId: row.organizationId,
  memberCount: row.memberCount,
  parentId: Option.fromNullOr(row.parentId),
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const makeTeamMembershipRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    id: Schema.String,
    teamId: Schema.String,
    userId: Schema.String,
    role: Schema.String,
    createdAt: wire.dateTime,
  });

type TeamMembershipRow = ReturnType<typeof makeTeamMembershipRow>["Type"];

/** `role` is a JSON array in a TEXT column, exactly like `organization_membership.role`. */
const RoleNames = Schema.Array(Schema.String);
const decodeRoleNames = Schema.decodeUnknownSync(Schema.fromJsonString(RoleNames));

const toTeamMembershipRecord = (row: TeamMembershipRow): TeamMembershipRecord =>
  brandTeamMembership({
    id: row.id,
    teamId: row.teamId,
    userId: Users.UserId(row.userId),
    role: decodeRoleNames(row.role),
    createdAt: row.createdAt,
  });

export const layerSql = Layer.effect(
  TeamRecords,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const unavailable = StoreFailure.labelled("TeamRecords");
    // TS-001: the row codecs follow the ambient client's dialect (Date on pg, ISO string on SQLite).
    const wire = SqlModels.dialectFields(yield* SqlModels.resolveDialect(sql));
    const TeamRow = makeTeamRow(wire);
    const TeamMembershipRow = makeTeamMembershipRow(wire);
    const random = yield* SecureRandom.SecureRandom;

    const insertTeam = SqlSchema.findOne({
      Request: Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        organizationId: Schema.String,
        memberCount: Schema.Number,
        parentId: Schema.NullOr(Schema.String),
        createdAt: wire.dateTime,
        updatedAt: wire.dateTime,
      }),
      Result: TeamRow,
      execute: (r) => sql`
          INSERT INTO organization_team (id, name, "organizationId", "memberCount", "parentId", "createdAt", "updatedAt")
          VALUES (${r.id}, ${r.name}, ${r.organizationId}, ${r.memberCount}, ${r.parentId}, ${r.createdAt}, ${r.updatedAt})
          RETURNING *
        `,
    });

    // OHS-001: closure-table reads. `depth > 0` is the strict ancestors/descendants,
    // `depth >= 0` adds the team itself. Tenant-scoped on the joined team row.
    const closureRelatives = (direction: "ancestors" | "descendants", minDepth: number) =>
      SqlSchema.findAll({
        Request: Schema.Struct({ organizationId: Schema.String, id: Schema.String }),
        Result: TeamRow,
        execute: (r) =>
          direction === "ancestors"
            ? sql`
                SELECT t.* FROM organization_team t
                INNER JOIN organization_team_closure c ON c."ancestorId" = t.id
                WHERE c."descendantId" = ${r.id} AND c.depth >= ${minDepth}
                  AND t."organizationId" = ${r.organizationId}
                ORDER BY ${KeysetSql.orderBy(ancestorOrder)(sql)}`
            : sql`
                SELECT t.* FROM organization_team t
                INNER JOIN organization_team_closure c ON c."descendantId" = t.id
                WHERE c."ancestorId" = ${r.id} AND c.depth >= ${minDepth}
                  AND t."organizationId" = ${r.organizationId}
                ORDER BY ${KeysetSql.orderBy(descendantOrder)(sql)}`,
      });
    const ancestorsQuery = closureRelatives("ancestors", 1);
    const descendantsQuery = closureRelatives("descendants", 1);
    const subtreeQuery = closureRelatives("descendants", 0);

    const countChildrenQuery = SqlSchema.findOne({
      Request: Schema.Struct({ organizationId: Schema.String, id: Schema.String }),
      Result: Schema.Struct({ count: Schema.Number }),
      execute: (r) =>
        sql`SELECT CAST(COUNT(*) AS INTEGER) AS count FROM organization_team WHERE "parentId" = ${r.id} AND "organizationId" = ${r.organizationId}`,
    });

    const isInSubtreeQuery = SqlSchema.findOne({
      Request: Schema.Struct({ ancestorId: Schema.String, descendantId: Schema.String }),
      Result: Schema.Struct({ count: Schema.Number }),
      execute: (r) =>
        sql`SELECT CAST(COUNT(*) AS INTEGER) AS count FROM organization_team_closure WHERE "ancestorId" = ${r.ancestorId} AND "descendantId" = ${r.descendantId}`,
    });

    const setParentQuery = SqlSchema.findOne({
      Request: Schema.Struct({
        organizationId: Schema.String,
        id: Schema.String,
        parentId: Schema.NullOr(Schema.String),
        updatedAt: wire.dateTime,
      }),
      Result: TeamRow,
      execute: (r) => sql`
          UPDATE organization_team SET "parentId" = ${r.parentId}, "updatedAt" = ${r.updatedAt}
          WHERE id = ${r.id} AND "organizationId" = ${r.organizationId}
          RETURNING *
        `,
    });

    const findTeamByIdQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ organizationId: Schema.String, id: Schema.String }),
      Result: TeamRow,
      execute: (r) =>
        sql`SELECT * FROM organization_team WHERE id = ${r.id} AND "organizationId" = ${r.organizationId}`,
    });

    const findTeamByIdAnyOrgQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: TeamRow,
      execute: (id) => sql`SELECT * FROM organization_team WHERE id = ${id}`,
    });

    // MTI-005: a COUNT(*), never a full-row materialization.
    const countTeamsByOrganizationQuery = SqlSchema.findOne({
      Request: Schema.String,
      Result: Schema.Struct({ count: Schema.Number }),
      execute: (organizationId) =>
        sql`SELECT CAST(COUNT(*) AS INTEGER) AS count FROM organization_team WHERE "organizationId" = ${organizationId}`,
    });

    const listTeamsByOrganizationQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: TeamRow,
      execute: (organizationId) =>
        sql`SELECT * FROM organization_team t WHERE t."organizationId" = ${organizationId} ORDER BY ${KeysetSql.orderBy(teamOrder)(sql)}`,
    });

    const updateTeamQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({
        organizationId: Schema.String,
        id: Schema.String,
        name: Schema.String,
        updatedAt: wire.dateTime,
      }),
      Result: TeamRow,
      execute: (r) => sql`
          UPDATE organization_team SET name = ${r.name}, "updatedAt" = ${r.updatedAt}
          WHERE id = ${r.id} AND "organizationId" = ${r.organizationId}
          RETURNING *
        `,
    });

    const deleteTeamQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ organizationId: Schema.String, id: Schema.String }),
      Result: TeamRow,
      execute: (r) =>
        sql`DELETE FROM organization_team WHERE id = ${r.id} AND "organizationId" = ${r.organizationId} RETURNING *`,
    });

    const insertTeamMembership = SqlSchema.findOne({
      Request: Schema.Struct({
        id: Schema.String,
        teamId: Schema.String,
        userId: Schema.String,
        role: Schema.String,
        createdAt: wire.dateTime,
      }),
      Result: TeamMembershipRow,
      execute: (r) => sql`
          INSERT INTO organization_team_membership (id, "teamId", "userId", role, "createdAt")
          VALUES (${r.id}, ${r.teamId}, ${r.userId}, ${r.role}, ${r.createdAt})
          RETURNING *
        `,
    });

    const updateTeamMemberRoleQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ teamId: Schema.String, userId: Schema.String, role: Schema.String }),
      Result: TeamMembershipRow,
      execute: (r) => sql`
          UPDATE organization_team_membership SET role = ${r.role}
          WHERE "teamId" = ${r.teamId} AND "userId" = ${r.userId}
          RETURNING *
        `,
    });

    const findTeamMembershipQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ teamId: Schema.String, userId: Schema.String }),
      Result: TeamMembershipRow,
      execute: (r) =>
        sql`SELECT * FROM organization_team_membership WHERE "teamId" = ${r.teamId} AND "userId" = ${r.userId}`,
    });

    const listTeamMembersQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: TeamMembershipRow,
      execute: (teamId) =>
        sql`SELECT * FROM organization_team_membership WHERE "teamId" = ${teamId} ORDER BY ${KeysetSql.orderBy(teamMemberOrder)(sql)}`,
    });

    const deleteTeamMembershipQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ teamId: Schema.String, userId: Schema.String }),
      Result: TeamMembershipRow,
      execute: (r) =>
        sql`DELETE FROM organization_team_membership WHERE "teamId" = ${r.teamId} AND "userId" = ${r.userId} RETURNING *`,
    });

    const listTeamsByUserQuery = SqlSchema.findAll({
      Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
      Result: TeamRow,
      execute: (r) => sql`
          SELECT t.* FROM organization_team t
          INNER JOIN organization_team_membership tm ON tm."teamId" = t.id
          WHERE t."organizationId" = ${r.organizationId} AND tm."userId" = ${r.userId}
          ORDER BY ${KeysetSql.orderBy(teamOrder)(sql)}
        `,
    });

    const listOrganizationTeamIdsOfUserQuery = SqlSchema.findAll({
      Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
      Result: Schema.Struct({ teamId: Schema.String }),
      execute: (r) => sql`
          SELECT tm."teamId" AS "teamId" FROM organization_team_membership tm
          INNER JOIN organization_team t ON t.id = tm."teamId"
          WHERE t."organizationId" = ${r.organizationId} AND tm."userId" = ${r.userId}
        `,
    });

    const listTeamIdsOfUserQuery = SqlSchema.findAll({
      Request: Schema.Struct({ userId: Schema.String }),
      Result: Schema.Struct({ teamId: Schema.String }),
      execute: (r) =>
        sql`SELECT "teamId" AS "teamId" FROM organization_team_membership WHERE "userId" = ${r.userId}`,
    });

    // Plan 24 C3: floored at zero, so a decrement can never take a count negative.
    const adjustMemberCount = (teamId: string, delta: number) =>
      sql`UPDATE organization_team SET "memberCount" = CASE WHEN "memberCount" + ${delta} < 0 THEN 0 ELSE "memberCount" + ${delta} END WHERE id = ${teamId}`.pipe(
        Effect.asVoid,
      );

    /** Plan 25 (ADR-EA-041 decision 9, plan 24 C1/C2): every write to an organization's team forest takes its lock. */
    const forest = (organizationId: string) =>
      SqlStore.atomically(sql, `organization_team:org:${organizationId}`);

    const createTeam: TeamRecordsShape["createTeam"] = Effect.fnUntraced(
      function* (input, options) {
        const id = input.id ?? (yield* random.uuidV7());
        const now = yield* DateTime.now;
        const within = options?.within;
        return yield* forest(input.organizationId)(
          Effect.gen(function* () {
            if (
              within !== undefined &&
              (yield* countTeamsByOrganizationQuery(input.organizationId)).count >= within
            ) {
              return yield* Effect.fail(
                new TeamRecordLimitReached({ organizationId: input.organizationId, limit: within }),
              );
            }
            const parentId = input.parentId ?? null;
            if (parentId !== null) {
              const parent = yield* findTeamByIdQuery({
                organizationId: input.organizationId,
                id: parentId,
              });
              if (Option.isNone(parent)) return yield* Effect.fail(teamNotFound(parentId));
            }
            const row = yield* insertTeam({
              id,
              name: input.name,
              organizationId: input.organizationId,
              memberCount: 0,
              parentId,
              createdAt: now,
              updatedAt: now,
            });
            yield* sql`INSERT INTO organization_team_closure ("ancestorId", "descendantId", depth) VALUES (${id}, ${id}, 0)`;
            if (parentId !== null) {
              yield* sql`
                INSERT INTO organization_team_closure ("ancestorId", "descendantId", depth)
                SELECT "ancestorId", ${id}, depth + 1 FROM organization_team_closure
                WHERE "descendantId" = ${parentId}`;
            }
            return toTeamRecord(row);
          }),
        ).pipe(
          Effect.catchTags({
            SqlError: StoreFailure.storeUnavailable("TeamRecords.createTeam"),
            SchemaError: Effect.die,
            NoSuchElementError: Effect.die,
          }),
        );
      },
    );

    const moveTeam: TeamRecordsShape["moveTeam"] = Effect.fnUntraced(function* (input) {
      const now = yield* DateTime.now;
      return yield* forest(input.organizationId)(
        Effect.gen(function* () {
          const team = yield* findTeamByIdQuery({
            organizationId: input.organizationId,
            id: input.id,
          });
          if (Option.isNone(team)) return yield* Effect.fail(teamNotFound(input.id));
          const parentId = Option.getOrNull(input.parentId);
          if (parentId !== null) {
            const parent = yield* findTeamByIdQuery({
              organizationId: input.organizationId,
              id: parentId,
            });
            if (Option.isNone(parent)) return yield* Effect.fail(teamNotFound(parentId));
            // The closure holds (id, id, 0), so this also covers "under itself".
            const below = yield* isInSubtreeQuery({
              ancestorId: input.id,
              descendantId: parentId,
            });
            if (below.count > 0) {
              return yield* Effect.fail(new TeamHierarchyCycle({ id: input.id, parentId }));
            }
          }
          // Detach the subtree from its old ancestors, then hang it under the new parent.
          yield* sql`
              DELETE FROM organization_team_closure
              WHERE "descendantId" IN (SELECT "descendantId" FROM organization_team_closure WHERE "ancestorId" = ${input.id})
                AND "ancestorId" NOT IN (SELECT "descendantId" FROM organization_team_closure WHERE "ancestorId" = ${input.id})`;
          if (parentId !== null) {
            yield* sql`
                INSERT INTO organization_team_closure ("ancestorId", "descendantId", depth)
                SELECT p."ancestorId", c."descendantId", p.depth + c.depth + 1
                FROM organization_team_closure p
                CROSS JOIN organization_team_closure c
                WHERE p."descendantId" = ${parentId} AND c."ancestorId" = ${input.id}`;
          }
          const row = yield* setParentQuery({
            organizationId: input.organizationId,
            id: input.id,
            parentId,
            updatedAt: now,
          });
          return toTeamRecord(row);
        }),
      ).pipe(
        Effect.catchTags({
          SqlError: StoreFailure.storeUnavailable("TeamRecords.moveTeam"),
          SchemaError: Effect.die,
          NoSuchElementError: Effect.die,
        }),
      );
    });

    const getAncestors: TeamRecordsShape["getAncestors"] = (organizationId, id) =>
      ancestorsQuery({ organizationId, id }).pipe(
        Effect.map((rows) => rows.map(toTeamRecord)),
        unavailable("getAncestors"),
      );

    const getDescendants: TeamRecordsShape["getDescendants"] = (organizationId, id) =>
      descendantsQuery({ organizationId, id }).pipe(
        Effect.map((rows) => rows.map(toTeamRecord)),
        unavailable("getDescendants"),
      );

    const getSubtree: TeamRecordsShape["getSubtree"] = (organizationId, id) =>
      subtreeQuery({ organizationId, id }).pipe(
        Effect.map((rows) => rows.map(toTeamRecord)),
        unavailable("getSubtree"),
      );

    const findTeamById: TeamRecordsShape["findTeamById"] = (organizationId, id) =>
      findTeamByIdQuery({ organizationId, id }).pipe(
        Effect.map(Option.map(toTeamRecord)),
        unavailable("findTeamById"),
      );

    const listTeamsByOrganization: TeamRecordsShape["listTeamsByOrganization"] = (organizationId) =>
      listTeamsByOrganizationQuery(organizationId).pipe(
        Effect.map((rows) => rows.map(toTeamRecord)),
        unavailable("listTeamsByOrganization"),
      );

    const countTeamsByOrganization: TeamRecordsShape["countTeamsByOrganization"] = (
      organizationId,
    ) =>
      countTeamsByOrganizationQuery(organizationId).pipe(
        Effect.map((row) => row.count),
        unavailable("countTeamsByOrganization"),
      );

    const findTeamByIdAnyOrg: TeamRecordsShape["findTeamByIdAnyOrg"] = (grant, id) =>
      findTeamByIdAnyOrgQuery(id).pipe(
        Effect.map(Option.map(toTeamRecord)),
        TenantScoped.liftOn(sql, grant),
        unavailable("findTeamByIdAnyOrg"),
      );

    const updateTeam: TeamRecordsShape["updateTeam"] = Effect.fnUntraced(
      function* (organizationId, id, name) {
        const now = yield* DateTime.now;
        const row = yield* updateTeamQuery({ organizationId, id, name, updatedAt: now }).pipe(
          unavailable("updateTeam"),
        );
        if (Option.isNone(row)) return yield* Effect.fail(teamNotFound(id));
        return toTeamRecord(row.value);
      },
    );

    // OHS-002: every multi-statement op below runs in one `sql.withTransaction`, so
    // a failure between its statements can never strand a half-applied change.
    // Nested inside a caller's own transaction (`Organization`'s cascades) it
    // becomes a savepoint, so a records op is atomic on its own *and* composes.
    const removeTeam: TeamRecordsShape["removeTeam"] = (organizationId, id, options) =>
      forest(organizationId)(
        Effect.gen(function* () {
          const team = yield* findTeamByIdQuery({ organizationId, id });
          if (Option.isNone(team)) return yield* Effect.fail(teamNotFound(id));
          const children = yield* countChildrenQuery({ organizationId, id });
          if (children.count > 0) return yield* Effect.fail(new TeamHasChildren({ id }));
          if (
            options?.keepOne === true &&
            (yield* countTeamsByOrganizationQuery(organizationId)).count <= 1
          ) {
            return yield* Effect.fail(new TeamRecordLastTeam({ organizationId }));
          }
          // D-14: memberships and closure before the team row, the order member removal, erasure and deletion use (F8).
          yield* sql`DELETE FROM organization_team_membership WHERE "teamId" = ${id}`;
          yield* sql`DELETE FROM organization_team_closure WHERE "descendantId" = ${id} OR "ancestorId" = ${id}`;
          const row = yield* deleteTeamQuery({ organizationId, id });
          if (Option.isNone(row)) return yield* Effect.fail(teamNotFound(id));
          // P9: an add that committed after the first delete held the team row until its commit; this sweep removes its membership.
          yield* sql`DELETE FROM organization_team_membership WHERE "teamId" = ${id}`;
        }),
      ).pipe(
        Effect.catchTags({
          SqlError: StoreFailure.storeUnavailable("TeamRecords.removeTeam"),
          SchemaError: Effect.die,
          NoSuchElementError: Effect.die,
        }),
      );

    // D-07: deletion takes the team-forest key, so removeTeam and moveTeam serialize with its team deletes (F2, F3).
    const removeAllTeamsForOrganization: TeamRecordsShape["removeAllTeamsForOrganization"] = (
      organizationId,
    ) =>
      forest(organizationId)(
        Effect.gen(function* () {
          yield* sql`
              DELETE FROM organization_team_membership
              WHERE "teamId" IN (SELECT id FROM organization_team WHERE "organizationId" = ${organizationId})
            `;
          yield* sql`
              DELETE FROM organization_team_closure
              WHERE "descendantId" IN (SELECT id FROM organization_team WHERE "organizationId" = ${organizationId})
                 OR "ancestorId" IN (SELECT id FROM organization_team WHERE "organizationId" = ${organizationId})
            `;
          yield* sql`DELETE FROM organization_team WHERE "organizationId" = ${organizationId}`;
        }),
      ).pipe(unavailable("removeAllTeamsForOrganization"));

    const addTeamMember: TeamRecordsShape["addTeamMember"] = Effect.fnUntraced(
      function* (input, options) {
        const id = yield* random.uuidV7();
        const now = yield* DateTime.now;
        const within = options?.within;
        return yield* SqlTransaction.transactional(sql)(
          Effect.gen(function* () {
            const row = yield* insertTeamMembership({
              id,
              teamId: input.teamId,
              userId: input.userId,
              role: JSON.stringify(input.role ?? DEFAULT_TEAM_ROLE),
              createdAt: now,
            });
            if (within === undefined) {
              yield* adjustMemberCount(input.teamId, 1);
            } else {
              // Plan 25: the single-row technique: the row lock makes the bounded increment race-free.
              const bumped = yield* sql<{
                readonly id: string;
              }>`UPDATE organization_team SET "memberCount" = "memberCount" + 1 WHERE id = ${input.teamId} AND "memberCount" < ${within} RETURNING id`;
              if (bumped.length === 0) {
                const exists = yield* sql<{
                  readonly id: string;
                }>`SELECT id FROM organization_team WHERE id = ${input.teamId}`;
                if (exists.length > 0) {
                  return yield* Effect.fail(
                    new TeamRecordMemberLimitReached({ teamId: input.teamId, limit: within }),
                  );
                }
              }
            }
            return toTeamMembershipRecord(row);
          }),
        ).pipe(
          StoreFailure.orConflict(
            "TeamRecords.addTeamMember",
            () =>
              new TeamMembershipRecordAlreadyExists({
                teamId: input.teamId,
                userId: input.userId,
              }),
          ),
        );
      },
    );

    const updateTeamMemberRole: TeamRecordsShape["updateTeamMemberRole"] = (teamId, userId, role) =>
      updateTeamMemberRoleQuery({ teamId, userId, role: JSON.stringify(role) }).pipe(
        unavailable("updateTeamMemberRole"),
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(teamMembershipNotFound(teamId, userId)),
            onSome: (row) => Effect.succeed(toTeamMembershipRecord(row)),
          }),
        ),
      );

    const removeTeamMember: TeamRecordsShape["removeTeamMember"] = (teamId, userId) =>
      SqlTransaction.transactional(sql)(
        Effect.gen(function* () {
          const row = yield* deleteTeamMembershipQuery({ teamId, userId });
          if (Option.isNone(row)) {
            return yield* Effect.fail(teamMembershipNotFound(teamId, userId));
          }
          yield* adjustMemberCount(teamId, -1);
        }),
      ).pipe(
        Effect.catchTags({
          SqlError: StoreFailure.storeUnavailable("TeamRecords.removeTeamMember"),
          SchemaError: Effect.die,
        }),
      );

    const removeUserFromOrganizationTeams: TeamRecordsShape["removeUserFromOrganizationTeams"] = (
      organizationId,
      userId,
    ) =>
      SqlTransaction.transactional(sql)(
        Effect.gen(function* () {
          const rows = yield* listOrganizationTeamIdsOfUserQuery({ organizationId, userId });
          const removed: Array<string> = [];
          for (const { teamId } of rows) {
            // Plan 24 C3: decrement only for a row this statement actually deleted.
            const deleted = yield* sql<{
              readonly teamId: string;
            }>`DELETE FROM organization_team_membership WHERE "teamId" = ${teamId} AND "userId" = ${userId} RETURNING "teamId"`;
            if (deleted.length === 0) continue;
            yield* adjustMemberCount(teamId, -1);
            removed.push(teamId);
          }
          return removed;
        }),
      ).pipe(unavailable("removeUserFromOrganizationTeams"));

    const removeUserFromAllTeams: TeamRecordsShape["removeUserFromAllTeams"] = (grant, userId) =>
      SqlTransaction.transactional(sql)(
        Effect.gen(function* () {
          for (const { teamId } of yield* listTeamIdsOfUserQuery({ userId })) {
            // Plan 24 C3: decrement only for a row this statement actually deleted.
            const deleted = yield* sql<{
              readonly teamId: string;
            }>`DELETE FROM organization_team_membership WHERE "teamId" = ${teamId} AND "userId" = ${userId} RETURNING "teamId"`;
            if (deleted.length > 0) yield* adjustMemberCount(teamId, -1);
          }
        }),
      ).pipe(TenantScoped.liftOn(sql, grant), unavailable("removeUserFromAllTeams"));

    const findTeamMembership: TeamRecordsShape["findTeamMembership"] = (teamId, userId) =>
      findTeamMembershipQuery({ teamId, userId }).pipe(
        Effect.map(Option.map(toTeamMembershipRecord)),
        unavailable("findTeamMembership"),
      );

    const listTeamMembers: TeamRecordsShape["listTeamMembers"] = (teamId) =>
      listTeamMembersQuery(teamId).pipe(
        Effect.map((rows) => rows.map(toTeamMembershipRecord)),
        unavailable("listTeamMembers"),
      );

    const listTeamsByUser: TeamRecordsShape["listTeamsByUser"] = (organizationId, userId) =>
      listTeamsByUserQuery({ organizationId, userId }).pipe(
        Effect.map((rows) => rows.map(toTeamRecord)),
        unavailable("listTeamsByUser"),
      );

    return {
      createTeam,
      findTeamById,
      findTeamByIdAnyOrg,
      listTeamsByOrganization,
      countTeamsByOrganization,
      updateTeam,
      moveTeam,
      getAncestors,
      getDescendants,
      getSubtree,
      removeTeam,
      removeAllTeamsForOrganization,
      addTeamMember,
      updateTeamMemberRole,
      removeTeamMember,
      removeUserFromOrganizationTeams,
      removeUserFromAllTeams,
      findTeamMembership,
      listTeamMembers,
      listTeamsByUser,
    };
  }),
);
