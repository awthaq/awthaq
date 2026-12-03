// @awthaq/test — RecordsContract
//
// Plan 25 (ADR-EA-041 decision 9): the bar every adapter of a plugin's record store must clear, the
// plugin-side twin of `StoreContract`. A plugin's domain is already written once, in its system modules
// (ADR-EA-040); its records modules are the adapters (`layerMemory` over a `Ref`, `layerSql` over the
// ambient `SqlClient`), bundled as `Plugin.records` (BEH-EA-334). What keeps them honest is this:
//
// - one suite per store, keyed by the store's `/records/` key (`Suites<P>`: a missing or surplus key
//   does not compile);
// - every operation of the store's interface carries a verdict next to its cases (`read`, `list`, `write`,
//   `atomic` with at least one `race` case, or `exempt` with a reason); an operation added without one
//   does not compile, and an operation that returns rows (an array, a `Keyset.Page`, an `{ items }` set)
//   cannot take `read`: it takes `list`, so a listing with no declared order does not compile;
// - the runner reads the adapters from `Plugin.records`, never from a hand-built layer, and runs every
//   case on memory and on SQL (SQLite `:memory:` in `pnpm test`, a Postgres schema under
//   `AWTHAQ_POSTGRES_URL`), building a fresh adapter for every case.
//
// Cases are data (`StoreContract.Case`): a name and an `Effect` over the store. They run under a
// `TestClock`, so a case fixes time with `TestClock.adjust`. A `race` case races
// `CONCURRENCY` callers and asserts exact counts: on memory it pins the reference semantics, on
// Postgres it is the point (READ COMMITTED lets a transaction alone skew), on SQLite it is a smoke test.
//
// `runPluginContractTests` requires `records: { suite, suites }` for every plugin whose bundle provides a
// store, and calls `run` with it.

import { Auth, type AuthPlugin, Migrations } from "@awthaq/core";
import { CoreMigrations } from "@awthaq/sql";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";
import {
  type Case,
  CONCURRENCY,
  classify,
  type Entry,
  type Operations,
  race,
  type Verdict,
} from "./internal/contract.ts";
import { recordsFoundation } from "./internal/foundation.ts";
import * as TenantConformance from "./TenantConformance.ts";
import type { TestFramework } from "./TestFramework.ts";
import * as TestSql from "./TestSql.ts";

export { CONCURRENCY, type Case, type Entry, type Operations, race, type Verdict };

/** What every adapter of a mode is built over, and what a case may read besides the stores. */
export { recordsFoundation };

/** The services `recordsFoundation` provides. */
export type Base = Layer.Success<typeof recordsFoundation>;

/** The success of an operation: of a function returning an `Effect`, or of an `Effect` member. */
type SuccessOf<F> = F extends (...args: never) => Effect.Effect<infer A, infer _E, infer _R>
  ? A
  : F extends Effect.Effect<infer A, infer _E, infer _R>
    ? A
    : never;

/** Whether an operation returns rows: an array, or a set carrying `items` (a `Keyset.Page`, SCIM's `{ items, total }`). */
type IsListing<A> = [A] extends [never]
  ? false
  : [A] extends [ReadonlyArray<unknown>]
    ? true
    : [A] extends [{ readonly items: ReadonlyArray<unknown> }]
      ? true
      : false;

/** An operation's verdicts: every one, except `read` when the operation returns rows. */
type VerdictFor<F, R> =
  IsListing<SuccessOf<F>> extends true
    ? Exclude<Verdict<R>, { readonly read: unknown }>
    : Verdict<R>;

/** Runs one effect on a fresh adapter of one mode (memory, SQL, an extra adapter). */
type Runner = TenantConformance.Runner<unknown>;

/** What the runner reads off a suite, whatever store it is for. */
export interface SuiteData {
  readonly entries: ReadonlyArray<Entry>;
  readonly exempt: ReadonlyArray<{
    readonly operation: string;
    readonly reason: string;
  }>;
  readonly sql: ReadonlyArray<Case<unknown>>;
  readonly tenancy?: (
    framework: TestFramework,
    plugin: AuthPlugin.Any,
    adapters: ReadonlyArray<{ readonly name: string; readonly run: Runner }>,
    rls: Runner,
  ) => void;
}

/**
 * A store's suite. `Id` (the store's identifier type) ties it to its key in `Suites`: invariant, so a
 * suite built for one store cannot sit under another's key.
 */
export interface Suite<in out Id> extends SuiteData {
  readonly store: Context.Key<Id, unknown>;
}

/**
 * Builds a store's suite. `operations` is keyed by the store interface's operations: every one carries
 * a verdict, and a new operation without one does not compile. An operation that returns rows takes `list`
 * (its declared order, or `unordered` with a reason), never `read`. Cases may read the store, `Base`, and the
 * stores named in `R` (a sibling or host store the runner provides beside it, to arrange rows).
 */
export const suite = <Id, Shape, RowId = never, R = never>(
  store: Context.Key<Id, Shape>,
  definition: {
    readonly operations: {
      readonly [K in keyof Operations<NoInfer<Shape>>]: VerdictFor<
        Operations<NoInfer<Shape>>[K],
        Id | Base | R
      >;
    };
    /** Adapter-level cases that read rows directly (atomicity under `TestSql.injectFailure`, a dialect codec). SQL mode only. */
    readonly sql?: ReadonlyArray<Case<Id | Base | R | SqlClient.SqlClient>>;
    /** Plan 05's tenant-isolation cases for this store's tables, run over the same adapters (with RLS on Postgres). */
    readonly tenancy?: {
      /** The declared tables this store owns (each needs a case unless Global). */
      readonly covers: ReadonlyArray<string>;
      readonly cases: ReadonlyArray<TenantConformance.TableCase<Shape, RowId, Id | Base | R>>;
      /**
       * Why the Postgres RLS backstop cannot be probed for these tables, when it cannot: it confines by
       * the ambient tenant, so a table whose tenant is the row's own id, or a row of another plugin's
       * table, never holds a row the case's `insert` can file under tenant B. Shown as a passing test.
       */
      readonly withoutRls?: string;
    };
  },
): Suite<Id> => {
  const { entries, exempt } = classify<Id | Base | R>(definition.operations);
  const tenancy = definition.tenancy;
  return {
    store,
    entries,
    exempt,
    sql: definition.sql ?? [],
    ...(tenancy === undefined
      ? {}
      : {
          tenancy: (framework, plugin, adapters, rls) => {
            const withoutRls = tenancy.withoutRls;
            TenantConformance.runTenantIsolationWith(framework, {
              plugin,
              adapters,
              cases: tenancy.cases,
              covers: tenancy.covers,
              ...(withoutRls === undefined ? { rls: { run: rls } } : {}),
            });
            if (withoutRls !== undefined) {
              for (const table of tenancy.covers) {
                framework.it(`rls / ${table} is not probed: ${withoutRls}`, () => {});
              }
            }
          },
        }),
  };
};

/** One suite per store the plugin's bundle provides, keyed by its `/records/` key. A missing or surplus key does not compile. */
export type Suites<P> = {
  readonly [S in AuthPlugin.RecordsOut<P> as AuthPlugin.RecordKeysOf<S>]: Suite<S>;
};

export interface RunConfig<P> {
  readonly suites: Suites<P>;
  /** Names the Postgres schema (`TestSql.layer`); one per test file. */
  readonly suite: string;
  /** Another adapter of some of the stores (passkey's `ChallengeStore.layerCookie`), run on the suites of the keys it provides. */
  readonly adapters?: ReadonlyArray<{
    readonly name: string;
    /** The `/records/` keys whose suites run on it (it provides those stores, over `recordsFoundation`). */
    readonly stores: ReadonlyArray<string>;
    readonly layer: Layer.Layer<never, unknown, unknown>;
  }>;
}

/** Runs an effect whose requirements a layer it provided covers at runtime (the records bundles are typed `AuthPlugin.AnyRecords`). */
const runClosed = <A, E>(effect: Effect.Effect<A, E, unknown>) =>
  Effect.runPromiseWith(Context.makeUnsafe<unknown>(new Map()))(effect);

const runnerOf =
  (layer: Layer.Layer<never, unknown, unknown>): Runner =>
  (effect) =>
    runClosed(Effect.scoped(Effect.provide(effect, layer)));

/** A client migrated with core's migrations and then `migrations` (the composition's), `SqlClient` in the output. */
const migratedClient = (
  migrations: Auth.Built<ReadonlyArray<AuthPlugin.Any>>["migrations"],
  suiteName: string,
) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      yield* Migrator.make({})({
        loader: CoreMigrations.coreMigrations,
        table: "effect_sql_migrations",
      });
      yield* Migrations.run(migrations);
    }),
  ).pipe(Layer.provideMerge(TestSql.layer(suiteName)));

/**
 * The base every adapter of a mode is built over: `recordsFoundation`, and in SQL mode a client migrated
 * with core's migrations and then the composition's (SQLite `:memory:`, or this suite's Postgres schema
 * under `AWTHAQ_POSTGRES_URL`). Built afresh by every case.
 */
export const recordsBase = (
  mode: "memory" | "sql",
  migrations: Auth.Built<ReadonlyArray<AuthPlugin.Any>>["migrations"],
  suiteName: string,
): Layer.Layer<Base | SqlClient.SqlClient, unknown> | Layer.Layer<Base, unknown> =>
  mode === "memory"
    ? recordsFoundation
    : Layer.merge(recordsFoundation, migratedClient(migrations, suiteName));

/** The service keys a built context holds. */
const keysOf = (context: Context.Context<never>): ReadonlyArray<string> =>
  Array.from(context.mapUnsafe.keys()).sort();

const isRecordKey = (key: string) => key.includes("/records/");

/** Registers every case of every suite, on memory and on SQL, plus the coverage, exemption and tenancy checks. */
export const run = <P extends AuthPlugin.Any>(
  framework: TestFramework,
  plugin: P,
  host: ReadonlyArray<AuthPlugin.Any>,
  config: RunConfig<P>,
): void => {
  const composed: ReadonlyArray<AuthPlugin.Any> = [...host, plugin];
  const [first, ...rest] = composed;
  if (first === undefined) return;
  const migrations = Auth.make([first, ...rest]).migrations;
  const records = (mode: "memory" | "sql") =>
    Layer.mergeAll(
      Layer.empty,
      ...[...host, plugin].map((installed) => installed.records?.[mode] ?? Layer.empty),
    );
  // Every SQL build gets its own Postgres schema: a framework may run the registered cases concurrently
  // (the runner's own recording framework does), and two builds sharing a schema race on its DROP/CREATE.
  let builds = 0;
  /** Every store of the composition over a fresh base; the base stays in the output for the cases. */
  const bundle = (mode: "memory" | "sql", key: string): Layer.Layer<never, unknown, unknown> =>
    records(mode).pipe(
      Layer.provideMerge(
        recordsBase(
          mode,
          migrations,
          `${config.suite}_${key.split("/").pop() ?? key}_${mode === "sql" ? builds++ : 0}`,
        ),
      ),
    );
  /** The keys of the stores the plugin's own bundle provides, read off a built memory bundle. */
  const providedKeys = () =>
    plugin.records === undefined
      ? Promise.resolve<ReadonlyArray<string>>([])
      : runClosed(
          Layer.build(plugin.records.memory.pipe(Layer.provide(recordsFoundation))).pipe(
            Effect.map((context) => keysOf(context).filter(isRecordKey)),
            Effect.scoped,
          ),
        );

  framework.describe(`RecordsContract: ${plugin.id}`, () => {
    const suites = config.suites;
    const listed: ReadonlyArray<readonly [string, SuiteData]> = Object.entries<SuiteData>(suites);

    framework.it(
      "every store the bundle provides has a suite, and every suite names a store it provides",
      async () => {
        const keys = await providedKeys();
        const missing = keys.filter((key) => !listed.some(([named]) => named === key));
        const surplus = listed.map(([named]) => named).filter((named) => !keys.includes(named));
        if (missing.length > 0)
          framework.fail(`stores without a RecordsContract suite: ${missing.join(", ")}`);
        if (surplus.length > 0)
          framework.fail(`suites for stores the bundle does not provide: ${surplus.join(", ")}`);
      },
    );

    for (const [key, storeSuite] of listed) {
      const modes: ReadonlyArray<{
        readonly mode: string;
        readonly layer: () => Layer.Layer<never, unknown, unknown>;
        readonly sql: boolean;
      }> = [
        { mode: "memory", layer: () => bundle("memory", key), sql: false },
        { mode: "sql", layer: () => bundle("sql", key), sql: true },
        ...(config.adapters ?? [])
          .filter((adapter) => adapter.stores.includes(key))
          .map((adapter) => ({
            mode: adapter.name,
            layer: () => adapter.layer.pipe(Layer.provideMerge(recordsFoundation)),
            sql: false,
          })),
      ];
      for (const { mode, layer, sql } of modes) {
        const cases = [
          ...storeSuite.entries.map((entry) => entry.case),
          ...(sql ? storeSuite.sql : []),
        ];
        framework.describe(`RecordsContract: ${key} (${mode})`, () => {
          for (const contractCase of cases) {
            framework.it(contractCase.name, async () => {
              const exit = await runClosed(
                Effect.exit(Effect.scoped(Effect.provide(contractCase.run, layer()))),
              );
              if (Exit.isFailure(exit)) {
                framework.fail(
                  `${key} (${mode}) ${contractCase.name}: ${Cause.pretty(exit.cause)}`,
                );
              }
            });
          }
        });
      }
      for (const exemption of storeSuite.exempt) {
        framework.it(`${key}.${exemption.operation} is exempt: ${exemption.reason}`, () => {});
      }
      storeSuite.tenancy?.(
        framework,
        plugin,
        [
          {
            name: `${key} (memory)`,
            run: (effect) => runnerOf(bundle("memory", key))(effect),
          },
          {
            name: `${key} (sql)`,
            run: (effect) => runnerOf(bundle("sql", key))(effect),
          },
        ],
        (effect) => runnerOf(bundle("sql", key))(effect),
      );
    }
  });
};
