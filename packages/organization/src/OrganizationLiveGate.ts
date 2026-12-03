// @awthaq/organization — OrganizationLiveGate
//
// LIVE-01, ADR-EA-041 decision 10. The one place that knows what "the organization is live" means for a
// write under it, and the lock that keeps it true until the write commits. An organization row is read
// "live" (present, not suspended) early in a surface; without a lock, the organization deletion can
// commit between that read and the child's insert, and the child lands under an organization that is gone.
//
// - `child(organizationId)(effect)`: `effect` runs in one unit of work (a savepoint inside a caller's) that
//   first takes the SHARED lock `organization_live:org:<id>`, then re-reads the organization. A missing and a
//   suspended organization fail with the same `OrganizationGone` (MTI-009: gone and suspended are one answer),
//   and `effect` never runs. Children hold the lock together; deletion excludes them.
// - `deletion(organizationId)(effect)`: `effect` runs under the EXCLUSIVE lock of the same key and reads
//   nothing, so it waits for every child already past its check and every later child sees the row gone.
//
// Callers put `child` at the outermost point of a unit, in the place of the unit's own transaction (the unit
// IS the gate's transaction), and run no veto hook and no IO inside it: a shared holder that waits on anything
// delays the deletion that waits on it. When `child` runs in a caller's transaction, its lock is held until
// the outermost transaction ends, unless `child` itself fails: Postgres releases a lock taken after a savepoint
// when the savepoint rolls back, so a caller that catches a failed `child` and goes on has no lock for the writes
// after it. Every gated write therefore calls `child` itself, and a write that ran inside the rolled-back
// savepoint is rolled back with it.
//
// Outage contract: a lock or transaction `SqlError` leaves `child` and `deletion` unchanged in the error
// channel (the caller keeps the mapping it already had for its unit). The liveness read's own outage is the
// records' labelled `StoreUnavailable`, the class every record call inside a unit already answers.
//
// `OrganizationGone` is internal and never on the wire: each surface maps it to the refusal its early check
// already gives. The module depends on `OrganizationRecords` only; the directory module uses it for
// deletion, so reading liveness through the directory would be a layer cycle. The key itself lives in the
// records twin, which owns `SqlClient`.

import type { StoreFailure } from "@awthaq/sql";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as SqlError from "effect/sql/SqlError";
import * as OrganizationRecords from "./OrganizationRecords.ts";

/** The organization is not there to write under: it does not exist or is suspended (one answer, MTI-009). */
export class OrganizationGone extends Data.TaggedError("OrganizationLiveGate/Gone")<{
  readonly organizationId: string;
}> {}

export interface OrganizationLiveGateShape {
  /** Runs `effect` under the shared gate lock once the organization is read live, else fails `OrganizationGone` without running it. */
  readonly child: (
    organizationId: string,
  ) => <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<
    A,
    E | OrganizationGone | StoreFailure.StoreUnavailable | SqlError.SqlError,
    R
  >;
  /** Runs `effect` under the exclusive gate lock and reads nothing: organization deletion's wrapper. */
  readonly deletion: (
    organizationId: string,
  ) => <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | SqlError.SqlError, R>;
}

export class OrganizationLiveGate extends Context.Service<
  OrganizationLiveGate,
  OrganizationLiveGateShape
>()("awthaq/plugin/organization/LiveGate") {
  static readonly layer = Layer.effect(
    OrganizationLiveGate,
    Effect.gen(function* () {
      const orgs = yield* OrganizationRecords.OrganizationRecords;
      return OrganizationLiveGate.of({
        child: (organizationId) => (effect) =>
          orgs.withGateShared(organizationId)(
            orgs.findById(organizationId).pipe(
              Effect.filterOrFail(
                (found) => Option.isSome(found) && Option.isNone(found.value.suspendedAt),
                () => new OrganizationGone({ organizationId }),
              ),
              Effect.andThen(effect),
            ),
          ),
        deletion: (organizationId) => orgs.withGateExclusive(organizationId),
      });
    }),
  );
}
