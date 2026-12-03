// LIVE-01 (phase 11): `OrganizationLiveGate`, tested at its own interface on memory and SQL records (SQLite
// `:memory:` under `pnpm test`, Postgres under `pnpm test:pg`, where the lock probe is real). `child` runs its
// effect only for an organization that exists and is not suspended; a missing and a suspended organization
// are one `OrganizationGone` (MTI-009). `deletion` takes the exclusive lock and reads nothing.
import { Auth, Users } from "@awthaq/core";
import { Rendezvous, TestAuth } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as SqlClient from "effect/sql/SqlClient";
import * as Organization from "../src/Organization.ts";
import * as OrganizationActor from "../src/OrganizationActor.ts";
import * as OrganizationDirectory from "../src/OrganizationDirectory.ts";
import * as OrganizationLiveGate from "../src/OrganizationLiveGate.ts";

const built = Auth.make([Organization.Organization]);
const application = OrganizationActor.application("OrganizationLiveGate.test");
const admin = OrganizationActor.platformAdmin(Users.UserId("admin-1"));

const MemoryLive = OrganizationLiveGate.OrganizationLiveGate.layer.pipe(
  Layer.provideMerge(
    TestAuth.layer(built, {
      services: Organization.config({}),
    }),
  ),
);
const SqlLive = OrganizationLiveGate.OrganizationLiveGate.layer.pipe(
  Layer.provideMerge(
    TestAuth.layer(built, {
      records: "sql",
      suite: "organization_LiveGate_unit_sql",
      services: Organization.config({}),
    }),
  ),
);

const arrange = Effect.gen(function* () {
  const directory = yield* OrganizationDirectory.OrganizationDirectory;
  const gate = yield* OrganizationLiveGate.OrganizationLiveGate;
  const org = yield* directory.create(application, {
    owner: Users.UserId("owner-1"),
    name: "Acme",
    slug: "acme",
  });
  return { directory, gate, org };
});

const key = (organizationId: string) => `organization_live:org:${organizationId}`;

const sharedCases = (
  mode: "memory" | "sql",
  Live: Layer.Layer<
    OrganizationLiveGate.OrganizationLiveGate | OrganizationDirectory.OrganizationDirectory,
    unknown
  >,
) =>
  describe(`OrganizationLiveGate over ${mode} records`, () => {
    it.effect("child on a live organization runs the effect once and returns its value", () =>
      Effect.gen(function* () {
        const { gate, org } = yield* arrange;
        const runs = yield* Ref.make(0);
        const value = yield* gate.child(org.id)(Ref.updateAndGet(runs, (n) => n + 1));
        assert.strictEqual(value, 1);
        assert.strictEqual(yield* Ref.get(runs), 1);
      }).pipe(Effect.provide(Live)),
    );

    it.effect(
      "child on an unknown id and on a suspended organization fail alike, running nothing",
      () =>
        Effect.gen(function* () {
          const { directory, gate, org } = yield* arrange;
          const runs = yield* Ref.make(0);
          const effect = Ref.update(runs, (n) => n + 1);
          const unknown = yield* gate.child("no-such-organization")(effect).pipe(Effect.flip);
          yield* directory.suspend(admin, { organizationId: org.id });
          const suspended = yield* gate.child(org.id)(effect).pipe(Effect.flip);
          assert.deepStrictEqual(
            unknown,
            new OrganizationLiveGate.OrganizationGone({ organizationId: "no-such-organization" }),
          );
          assert.deepStrictEqual(
            suspended,
            new OrganizationLiveGate.OrganizationGone({ organizationId: org.id }),
          );
          assert.strictEqual(unknown._tag, suspended._tag);
          assert.strictEqual(unknown._tag, "OrganizationLiveGate/Gone");
          assert.strictEqual(yield* Ref.get(runs), 0);
        }).pipe(Effect.provide(Live)),
    );

    it.effect("child propagates the effect's own failure unchanged", () =>
      Effect.gen(function* () {
        const { gate, org } = yield* arrange;
        assert.strictEqual(
          yield* gate.child(org.id)(Effect.fail("refused")).pipe(Effect.flip),
          "refused",
        );
      }).pipe(Effect.provide(Live)),
    );

    it.effect("a second child on a gone organization refuses exactly as the first did", () =>
      Effect.gen(function* () {
        const { directory, gate, org } = yield* arrange;
        yield* directory.delete(application, { organizationId: org.id });
        const first = yield* gate.child(org.id)(Effect.void).pipe(Effect.flip);
        const second = yield* gate.child(org.id)(Effect.void).pipe(Effect.flip);
        assert.deepStrictEqual(first, second);
        assert.strictEqual(first._tag, "OrganizationLiveGate/Gone");
      }).pipe(Effect.provide(Live)),
    );

    it.effect("deletion runs the effect and reads nothing: a deleted id still runs it", () =>
      Effect.gen(function* () {
        const { directory, gate, org } = yield* arrange;
        yield* directory.delete(application, { organizationId: org.id });
        assert.strictEqual(yield* gate.deletion(org.id)(Effect.succeed("ran")), "ran");
        assert.strictEqual(yield* gate.deletion("never-existed")(Effect.succeed("ran")), "ran");
      }).pipe(Effect.provide(Live)),
    );
  });

describe("OrganizationLiveGate over SQL records, units of work and locks", () => {
  const Live = SqlLive;
  const probe = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql.unsafe(`DROP TABLE IF EXISTS live_gate_probe`);
    yield* sql.unsafe(`CREATE TABLE live_gate_probe (k TEXT PRIMARY KEY)`);
    const rows = () =>
      Effect.map(sql<{ readonly k: string }>`SELECT k FROM live_gate_probe ORDER BY k`, (found) =>
        found.map((row) => row.k),
      );
    const write = (k: string) => sql.unsafe(`INSERT INTO live_gate_probe (k) VALUES ('${k}')`);
    return { sql, rows, write };
  });

  it.effect("child nested in child commits with the outer one and rolls back with it", () =>
    Effect.gen(function* () {
      const { gate, org } = yield* arrange;
      const { rows, write } = yield* probe;
      yield* gate.child(org.id)(Effect.andThen(gate.child(org.id)(write("inner")), write("outer")));
      assert.deepStrictEqual(yield* rows(), ["inner", "outer"]);
      const failed = yield* gate
        .child(org.id)(
          Effect.andThen(gate.child(org.id)(write("doomed")), Effect.fail("outer failed")),
        )
        .pipe(Effect.flip);
      assert.strictEqual(failed, "outer failed");
      assert.deepStrictEqual(yield* rows(), ["inner", "outer"]);
    }).pipe(Effect.provide(Live)),
  );

  it.effect(
    "the shared gate lock is held inside child and deletion's exclusive one inside deletion (Postgres)",
    () =>
      Effect.gen(function* () {
        const { gate, org } = yield* arrange;
        const sql = yield* SqlClient.SqlClient;
        const onPg = yield* sql.onDialectOrElse({
          pg: () => Effect.succeed(true),
          orElse: () => Effect.succeed(false),
        });
        const holds = (mode: "shared" | "exclusive") =>
          Rendezvous.holdsAdvisoryLock(key(org.id), { mode });
        const inChild = yield* gate.child(org.id)(
          Effect.all({ shared: holds("shared"), exclusive: holds("exclusive") }),
        );
        const inDeletion = yield* gate.deletion(org.id)(
          Effect.all({ shared: holds("shared"), exclusive: holds("exclusive") }),
        );
        assert.deepStrictEqual(inChild, { shared: onPg, exclusive: false });
        assert.deepStrictEqual(inDeletion, { shared: false, exclusive: onPg });
        assert.deepStrictEqual(
          { shared: yield* holds("shared"), exclusive: yield* holds("exclusive") },
          { shared: false, exclusive: false },
        );
      }).pipe(Effect.provide(Live)),
  );
});

sharedCases("memory", MemoryLive);
sharedCases("sql", SqlLive);
