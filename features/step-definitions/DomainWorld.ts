// P20a (AH-003, decision 36 tier 1): the real, SQL-backed composition the domain features
// (06-users-accounts, 08-verification-tokens) run against — `Users`/`Accounts`/`Sessions`/
// `Verification` over an in-memory SQLite database migrated by `@awthaq/sql`'s own
// `CoreMigrations`, a real `SqlTransaction`, plus the password plugin and the core `session`/
// `account` groups on one `HttpRouter` so a scenario can drive the wire *and* the services
// over the very same rows. Memory-store behaviour is proven by the package suites; what only
// a database can show here — the schema-level unique constraints (BEH-EA-041/043), atomic
// consumption (BEH-EA-062), one transaction around consume + state change (BEH-EA-058) — is
// why these features do not run over `Persistence.memory`.
//
// `Effect.runPromise`-style HTTP handlers run on the real clock; a scenario that needs
// expiry uses the direct `ctx` services under `TestClock` and never mixes the two.
import {
  Accounts,
  AuditLog,
  Auth,
  AuthEvents,
  DataExport,
  Errors,
  Sessions,
  Users,
  Verification,
} from "@awthaq/core";
import { type PasswordHasher, RateLimiter } from "@awthaq/ports";
import { Password } from "@awthaq/password";
import { TestAuth, TestEvents, TestMailbox } from "@awthaq/test";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as SqlClient from "effect/sql/SqlClient";
import { Profile } from "./UserFieldsFixture.ts";
import { makeNamedRegistry } from "./shared/Harness.ts";

type NamedRegistry<A> = ReturnType<typeof makeNamedRegistry<A>>;

export interface TransactionSighting {
  readonly operation: string;
  /** `0`: the operation ran outside any SQL transaction. Savepoints share their connection's number. */
  readonly transaction: number;
}

export interface Faults {
  /** BEH-EA-058: makes `Accounts.updateCredentialHash` crash mid-`confirmReset`, after the token was consumed inside the same transaction. */
  failCredentialUpdate: boolean;
  /** BEH-EA-254: makes the `profile` plugin's export section fail as a store outage would. */
  failExportContribution: boolean;
  /** BEH-EA-254: switches every rate-limit rule from permissive to the real in-memory limiter (off by default: this composition is about identity rows). */
  enforceRateLimits: boolean;
  /** PV-221: the deployment policy `Accounts.config({ allowZeroAccounts })`, applied to `unlink` calls. */
  allowZeroAccounts: boolean;
}

export interface Probes {
  readonly faults: Ref.Ref<Faults>;
  readonly sightings: Ref.Ref<ReadonlyArray<TransactionSighting>>;
  /** The recording's cell: empty until the app's layer first builds, then the app's `TestEvents.record`. */
  readonly recorded: Ref.Ref<TestEvents.Recording | undefined>;
  /** The recording, for `waitFor` and `refute`; a defect if the app has not been built yet. */
  readonly recording: Effect.Effect<TestEvents.Recording>;
  /** What the recording holds so far: `[]` until the app's layer first builds. */
  readonly events: Effect.Effect<ReadonlyArray<AuthEvents.PublishedAny>>;
}

// BEH-EA-048/254: the composition carries one plugin, `profile`, that declares user fields and
// contributes an export section — the linker's generated migrations add its columns after core's.
const auth = Auth.make([Profile]);

/** A breach corpus nothing ever matches — this composition is about identity rows, not the breach check. */
const NoBreachHttpClient = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, new Response("", { status: 200 }))),
  ),
);

/**
 * The permissive limiter until a scenario turns enforcement on, then the real in-memory limiter — so
 * the rate-limit claim of BEH-EA-254 runs against real accounting without every other scenario in
 * the feature paying for (or tripping over) it.
 */
const switchableLimiter = (probes: Probes) =>
  Layer.effect(
    RateLimiter.RateLimiter,
    Effect.gen(function* () {
      const real = yield* RateLimiter.RateLimiter;
      const enforcing = Effect.map(Ref.get(probes.faults), (faults) => faults.enforceRateLimits);
      return RateLimiter.RateLimiter.of({
        consume: (input) =>
          Effect.flatMap(enforcing, (on) => (on ? real.consume(input) : Effect.void)),
        check: (input) => Effect.flatMap(enforcing, (on) => (on ? real.check(input) : Effect.void)),
      });
    }),
  ).pipe(Layer.provide(RateLimiter.layerMemory));

/**
 * Which real SQL transaction the fiber is in, read off the SQL client itself (ADR-EA-039: `redeem`
 * opens its own transaction, not through the `SqlTransaction` port). A savepoint shares its
 * connection with the transaction it nests in, so it counts as the same transaction.
 */
const makeSighting = (probes: Probes, sql: SqlClient.SqlClient) => {
  const numbers = new WeakMap<object, number>();
  let issued = 0;
  return (operation: string) =>
    Effect.gen(function* () {
      const current = yield* Effect.serviceOption(sql.transactionService);
      let transaction = 0;
      if (Option.isSome(current)) {
        const [connection] = current.value;
        transaction = numbers.get(connection) ?? ++issued;
        numbers.set(connection, transaction);
      }
      yield* Ref.update(probes.sightings, (seen) => [...seen, { operation, transaction }]);
    });
};

/** Observes (never alters) which transaction each of the three effects of `confirmReset` runs in, and lets a scenario crash the credential write. */
const probesLayer = (probes: Probes) => {
  const AccountsProbe = Layer.effect(
    Accounts.Accounts,
    Effect.gen(function* () {
      const real = yield* Accounts.Accounts;
      const sighting = makeSighting(probes, yield* SqlClient.SqlClient);
      return Accounts.Accounts.of({
        ...real,
        updateCredentialHash: (id, hash) =>
          Effect.gen(function* () {
            yield* sighting("Accounts.updateCredentialHash");
            if ((yield* Ref.get(probes.faults)).failCredentialUpdate) {
              return yield* Effect.die(
                new Error("injected: crash while applying the new password"),
              );
            }
            return yield* real.updateCredentialHash(id, hash);
          }),
      });
    }),
  );
  const VerificationProbe = Layer.effect(
    Verification.Verification,
    Effect.gen(function* () {
      const real = yield* Verification.Verification;
      const sighting = makeSighting(probes, yield* SqlClient.SqlClient);
      return Verification.Verification.of({
        ...real,
        // Recorded inside `use`, so the number is the claim's own transaction.
        redeem: (input) =>
          real.redeem({
            ...input,
            use: (token) => sighting("Verification.redeem").pipe(Effect.andThen(input.use(token))),
          }),
      });
    }),
  );
  const SessionsProbe = Layer.effect(
    Sessions.Sessions,
    Effect.gen(function* () {
      const real = yield* Sessions.Sessions;
      const sighting = makeSighting(probes, yield* SqlClient.SqlClient);
      return Sessions.Sessions.of({
        ...real,
        revokeAll: (userId, reason) =>
          sighting("Sessions.revokeAll").pipe(Effect.andThen(real.revokeAll(userId, reason))),
      });
    }),
  );
  return { AccountsProbe, VerificationProbe, SessionsProbe };
};

const makeProbes = () => {
  const recorded = Ref.makeUnsafe<TestEvents.Recording | undefined>(undefined);
  return {
    faults: Ref.makeUnsafe<Faults>({
      failCredentialUpdate: false,
      failExportContribution: false,
      enforceRateLimits: false,
      allowZeroAccounts: false,
    }),
    sightings: Ref.makeUnsafe<ReadonlyArray<TransactionSighting>>([]),
    recorded,
    recording: Effect.flatMap(Ref.get(recorded), (recording) =>
      recording === undefined
        ? Effect.die(new Error("the app has not been built, so no events are recorded"))
        : Effect.succeed(recording),
    ),
    events: Effect.flatMap(Ref.get(recorded), (recording) =>
      recording === undefined ? Effect.succeed([]) : recording.events,
    ),
  };
};

const built = Auth.make([Profile, Password.Password]);

/**
 * `Auth.make([Profile, Password])` through `TestAuth.layer({ records: "sql" })`: `Users`/`Accounts`/`Sessions`/
 * `Verification` over an in-memory SQLite database migrated by core's own migrations and the plugins' (the linker's
 * generated user-field columns included), a real `SqlTransaction`, the password plugin and the core `session`/`account`
 * groups on one router. The probes wrap the real services (`decorate`), the switchable limiter and the
 * `profile` export section are this world's own `services`.
 */
const buildStack = (probes: Probes) => {
  const { AccountsProbe, VerificationProbe, SessionsProbe } = probesLayer(probes);

  // The plugin's own export section (BEH-EA-254): the user fields it holds, under its own id.
  const ProfileExport = DataExport.contribute({
    id: "profile",
    make: Effect.gen(function* () {
      const users = yield* Users.Users;
      return (subject) =>
        Effect.gen(function* () {
          if ((yield* Ref.get(probes.faults)).failExportContribution) {
            return yield* Effect.fail(new Errors.StoreUnavailable({ operation: "profile.export" }));
          }
          const fields = yield* users.getFields(subject.userId).pipe(Effect.orDie);
          return { fields };
        });
    }),
  });

  const appLayer = TestAuth.layer(built, {
    records: "sql",
    suite: "features_DomainWorld",
    services: Layer.mergeAll(
      NoBreachHttpClient,
      Password.config({}),
      switchableLimiter(probes),
      ProfileExport,
      Layer.effectDiscard(
        Effect.flatMap(TestEvents.record(), (recording) => Ref.set(probes.recorded, recording)),
      ),
    ),
    decorate: Layer.mergeAll(AccountsProbe, VerificationProbe, SessionsProbe),
  });

  return { appLayer };
};

/** What a direct (non-HTTP) step may ask of the composition. */
export type DomainServices =
  | Users.Users
  | Accounts.Accounts
  | Sessions.Sessions
  | Verification.Verification
  | AuthEvents.AuthEvents
  | AuditLog.AuditLog
  | PasswordHasher.PasswordHasher
  | SqlClient.SqlClient;

/** A person a scenario names ("alice"): the credentials it registered, and what the app has told us about them since. */
export interface Person {
  readonly email: string;
  readonly password: string;
  readonly userId: Option.Option<Users.UserId>;
  /** The bare `name=value` session cookie, once the person is signed in over the wire. */
  readonly cookie: Option.Option<string>;
}

/** A verification token a scenario holds: the row's identifier, and the plaintext value only the recipient ever sees. */
export interface HeldToken {
  readonly identifier: string;
  /** The mailed form `<identifier>.<secret>`. */
  readonly mailed: string;
  /** The secret half alone — what `Verification.consume` takes with the identifier. */
  readonly secret: string;
}

export interface WorldShape {
  readonly handler: (request: Request) => Promise<Response>;
  readonly ctx: Context.Context<DomainServices>;
  readonly probes: Probes;
  /** The mailbox the app's `TestAuth` base records into. */
  readonly mailbox: TestMailbox.MailboxShape;
  readonly people: NamedRegistry<Person>;
  readonly tokens: NamedRegistry<HeldToken>;
  readonly responses: NamedRegistry<Response>;
  /** Outcomes of direct service calls, by the name a step chose. */
  readonly exits: NamedRegistry<Exit.Exit<unknown, unknown>>;
  /** Scalars a step wants a later step to compare against (counts, flags). */
  readonly numbers: NamedRegistry<number>;
  readonly strings: NamedRegistry<string>;
}

export class World extends Context.Service<World, WorldShape>()("features/DomainWorld") {}

export const WorldLive = Layer.effect(
  World,
  Effect.gen(function* () {
    const probes = makeProbes();
    const { appLayer } = buildStack(probes);
    // Built on the real clock, outside the step's `TestClock`: `CsrfProtection` (and every other service that reads
    // the clock when it is *built*) would otherwise be pinned to 1970 and reject the real-clock CSRF cookie. The
    // context is kept: a direct step runs on the CALLER's fiber (so its `TestClock` moves what it reads), against the
    // very instances the handler serves from (one memo map).
    const app = yield* TestAuth.serve(appLayer);
    const ctx = yield* Effect.promise(() => app.context());
    const mailbox = Context.get(ctx, TestMailbox.Mailbox);
    return World.of({
      handler: app.handler,
      ctx,
      probes,
      mailbox,
      people: makeNamedRegistry<Person>("person"),
      tokens: makeNamedRegistry<HeldToken>("token"),
      responses: makeNamedRegistry<Response>("response"),
      exits: makeNamedRegistry<Exit.Exit<unknown, unknown>>("outcome"),
      numbers: makeNamedRegistry<number>("number"),
      strings: makeNamedRegistry<string>("string"),
    });
  }),
);

/**
 * Runs a service-level effect against the same composition (and rows) the HTTP handler serves.
 * Anything that fails is a defect here — a step that means to observe a typed failure uses
 * `directExit` instead.
 */
export const direct = <A, E>(effect: Effect.Effect<A, E, DomainServices>) =>
  Effect.gen(function* () {
    const { ctx } = yield* World;
    return yield* Effect.provide(effect, ctx).pipe(Effect.orDie);
  });

/** Like `direct`, but the outcome — typed failure included — is the value. */
export const directExit = <A, E>(effect: Effect.Effect<A, E, DomainServices>) =>
  Effect.gen(function* () {
    const { ctx } = yield* World;
    return yield* Effect.exit(Effect.provide(effect, ctx));
  });

/** The composition's own `Auth.make` result: what the manifest and the user-field registry say the `profile` plugin declared. */
export const profileAuth = auth;
