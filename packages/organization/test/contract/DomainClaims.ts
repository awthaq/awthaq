// Plan 25 ticket 14 (ADR-EA-041 decision 9): `DomainClaims`' contract, run on memory and SQL (Postgres under
// `pnpm test:pg`) from `Contract.test.ts`. A domain belongs to one organization (BEH-EA-317): of organizations
// racing to claim it, exactly one wins.
import { TenantScoped } from "@awthaq/sql";
import { assert } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as DomainClaims from "../../src/DomainClaims.ts";
import { ambientOrganization } from "../support.ts";
import { RecordsContract, type TestAuth, TestSql } from "@awthaq/test";

const claim = (
  organizationId: string,
  connectionId: string,
  domains: ReadonlyArray<string>,
  protocol = "oauth",
) =>
  Effect.flatMap(DomainClaims.DomainClaims, (claims) =>
    claims.claim({ organizationId, protocol, connectionId, domains }),
  );

/** `"ok"` for a success, else the failing `_tag` (`StoreUnavailable` is how a deadlock victim surfaces). */
const tagOf = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.match(effect, { onSuccess: () => "ok", onFailure: (error) => error._tag });

const grant = TenantScoped.crossTenant(
  "contract: domain routes and a connection's domains are read across organizations",
);

let isolationCounter = 0;

const using = <A, E, R>(f: (claims: DomainClaims.DomainClaimsShape) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(DomainClaims.DomainClaims, f);

const isolationInsert = Effect.gen(function* () {
  isolationCounter += 1;
  const organizationId = yield* ambientOrganization;
  const id = `isolation-${isolationCounter}`;
  const domain = `${id}.example`;
  yield* claim(organizationId, id, [domain]);
  return { id, organizationId, domain };
});

const orgOf = (row: Row, as: "owner" | "other") =>
  as === "owner" ? row.organizationId : `${row.organizationId}-other`;

interface Row {
  readonly id: string;
  readonly organizationId: string;
  readonly domain: string;
}

const isolationMethods: {
  readonly [K in keyof DomainClaims.DomainClaimsShape]: TestAuth.MethodClass<
    Row,
    DomainClaims.DomainClaims
  >;
} = {
  claim: {
    keyed: {
      run: (row, as) =>
        using((claims) =>
          Effect.gen(function* () {
            // Another organization presenting this row's connection id and domain must change nothing of the owner's.
            const outcome = yield* claims
              .claim({
                organizationId: orgOf(row, as),
                protocol: "oauth",
                connectionId: row.id,
                domains: [row.domain, `${row.domain}.more`],
              })
              .pipe(Effect.exit);
            return as === "owner" && outcome._tag === "Success";
          }),
        ),
    },
  },
  release: {
    keyed: {
      run: (row, as) =>
        using((claims) =>
          Effect.gen(function* () {
            yield* claims.release(orgOf(row, as), row.id);
            // Released means a third organization can now take the domain.
            const outcome = yield* claim(`${row.organizationId}-third`, `third-${row.id}`, [
              row.domain,
            ]).pipe(Effect.exit);
            return outcome._tag === "Success";
          }),
        ),
    },
  },
  routes: {
    crossTenant: {
      run: (row) =>
        using((claims) =>
          Effect.map(claims.routes(grant, row.domain), (routes) =>
            routes.some((route) => route.connectionId === row.id),
          ),
        ),
    },
  },
  domainsOf: {
    crossTenant: {
      run: (row) =>
        using((claims) =>
          Effect.map(claims.domainsOf(grant, row.id), (domains) => domains.includes(row.domain)),
        ),
    },
  },
  releaseAllForOrganization: {
    keyed: {
      run: (row, as) =>
        using((claims) =>
          Effect.gen(function* () {
            yield* claims.releaseAllForOrganization(orgOf(row, as));
            const outcome = yield* claim(`${row.organizationId}-third`, `third-${row.id}`, [
              row.domain,
            ]).pipe(Effect.exit);
            return outcome._tag === "Success";
          }),
        ),
    },
  },
};

export const domainClaims = RecordsContract.suite(DomainClaims.DomainClaims, {
  operations: {
    claim: {
      atomic: [
        {
          name: "another organization cannot claim a domain, over any protocol, and nothing changes",
          run: Effect.gen(function* () {
            yield* claim("org-1", "c1", ["acme.example"], "oauth");
            const clash = yield* claim(
              "org-2",
              "c2",
              ["free.example", "acme.example"],
              "saml",
            ).pipe(Effect.flip);
            assert.strictEqual(clash._tag, "DomainClaimTaken");
            assert.strictEqual(
              clash._tag === "DomainClaimTaken" ? clash.domain : "",
              "acme.example",
            );
            // The refused claim took nothing, not even the domain listed before the clash.
            yield* claim("org-3", "c3", ["free.example"], "saml");
          }),
        },

        {
          name: "the refusal names the first domain, in the order the claim lists them, that another organization owns",
          run: Effect.gen(function* () {
            yield* claim("org-1", "c1", ["b.example", "c.example"]);
            const clash = yield* claim("org-2", "c2", ["a.example", "c.example", "b.example"]).pipe(
              Effect.flip,
            );
            assert.strictEqual(clash._tag, "DomainClaimTaken");
            assert.strictEqual(clash._tag === "DomainClaimTaken" ? clash.domain : "", "c.example");
            // Nothing changed: the refused claim took a.example nowhere, and the owner still holds both.
            yield* claim("org-3", "c3", ["a.example"]);
            const other = yield* claim("org-3", "c4", ["b.example"]).pipe(Effect.flip);
            assert.strictEqual(other._tag, "DomainClaimTaken");
          }),
        },

        {
          name: "the owner may route a domain over both protocols and several connections",
          run: Effect.gen(function* () {
            yield* claim("org-1", "c1", ["acme.example"], "oauth");
            yield* claim("org-1", "c2", ["acme.example", "acme.test"], "saml");
            // Re-asserting the same set is idempotent.
            yield* claim("org-1", "c2", ["acme.example", "acme.test"], "saml");
            const other = yield* claim("org-2", "c3", ["acme.test"], "oauth").pipe(Effect.flip);
            assert.strictEqual(other._tag, "DomainClaimTaken");
          }),
        },

        {
          name: "a second connection of one organization cannot claim a domain over the same protocol, and nothing changes",
          run: Effect.gen(function* () {
            yield* claim("org-1", "c1", ["acme.example"], "oauth");
            yield* claim("org-1", "c2", ["mine.example"], "oauth");
            const clash = yield* claim(
              "org-1",
              "c2",
              ["acme.example", "more.example"],
              "oauth",
            ).pipe(Effect.flip);
            assert.strictEqual(clash._tag, "DomainClaimTaken");
            assert.strictEqual(
              clash._tag === "DomainClaimTaken" ? clash.domain : "",
              "acme.example",
            );
            // c2 still holds its set, and the refused claim added nothing.
            assert.strictEqual(
              (yield* claim("org-2", "y", ["mine.example"]).pipe(Effect.flip))._tag,
              "DomainClaimTaken",
            );
            yield* claim("org-2", "z", ["more.example"]);
            // A connection re-claiming its own set is not a duplicate; another protocol is allowed.
            yield* claim("org-1", "c1", ["acme.example"], "oauth");
            yield* claim("org-1", "c2", ["acme.example"], "saml");
          }),
        },

        {
          name: "a refusal names the first foreign domain before any duplicate, and the first duplicate in the order given",
          run: Effect.gen(function* () {
            yield* claim("org-2", "x", ["foreign.example"]);
            yield* claim("org-1", "c1", ["b.example", "a.example"], "oauth");
            const foreign = yield* claim(
              "org-1",
              "c2",
              ["a.example", "foreign.example"],
              "oauth",
            ).pipe(Effect.flip);
            assert.strictEqual(
              foreign._tag === "DomainClaimTaken" ? foreign.domain : "",
              "foreign.example",
            );
            const duplicate = yield* claim("org-1", "c2", ["b.example", "a.example"], "oauth").pipe(
              Effect.flip,
            );
            assert.strictEqual(
              duplicate._tag === "DomainClaimTaken" ? duplicate.domain : "",
              "b.example",
            );
          }),
        },

        {
          name: "claiming a smaller set releases the domains dropped, and only those",
          run: Effect.gen(function* () {
            yield* claim("org-1", "c1", ["a.example", "b.example"]);
            yield* claim("org-1", "c1", ["a.example"]);
            yield* claim("org-2", "c2", ["b.example"]);
            assert.strictEqual(
              (yield* claim("org-2", "c3", ["a.example"]).pipe(Effect.flip))._tag,
              "DomainClaimTaken",
            );
          }),
        },
      ],
      race: [
        {
          name: "8 organizations racing to claim one domain: exactly one owns it",
          run: Effect.gen(function* () {
            const outcomes = yield* Effect.all(
              Array.from({ length: RecordsContract.CONCURRENCY }, (_, n) =>
                Effect.exit(claim(`org-${n}`, `c-${n}`, ["contested.example"])),
              ),
              { concurrency: "unbounded" },
            );
            assert.strictEqual(outcomes.filter((exit) => exit._tag === "Success").length, 1);
          }),
        },

        {
          name: "8 connections of one organization racing for one domain over one protocol: exactly one holds it",
          run: Effect.gen(function* () {
            const outcomes = yield* Effect.all(
              Array.from({ length: RecordsContract.CONCURRENCY }, (_, n) =>
                tagOf(claim("org-1", `c-${n}`, ["contested.example"], "oauth")),
              ),
              { concurrency: "unbounded" },
            );
            assert.strictEqual(outcomes.filter((tag) => tag === "ok").length, 1);
            assert.deepStrictEqual(
              outcomes.filter((tag) => tag !== "ok" && tag !== "DomainClaimTaken"),
              [],
            );
          }),
        },

        // The two "opposite order" cases below can only fail on Postgres, where two sessions really interleave:
        // the memory twin and SQLite have one writer, so they pass on any implementation there. The Postgres
        // legs (and `OrganizationConnectionLifecycle.sql.test.ts`) are what give them force.
        // Under DOM-01 one protocol routes a domain to one connection of an organization, so the two connections use
        // two protocols; the property (opposite-order claims in one organization never deadlock) does not depend on it.
        {
          name: "one organization's connections claiming the same domains in opposite order all succeed",
          run: Effect.gen(function* () {
            const outcomes = yield* Effect.all(
              Array.from({ length: RecordsContract.CONCURRENCY }, (_, n) =>
                tagOf(
                  claim(
                    "org-1",
                    `c-${n % 2}`,
                    n % 2 === 0 ? ["p.example", "q.example"] : ["q.example", "p.example"],
                    n % 2 === 0 ? "oauth" : "saml",
                  ),
                ),
              ),
              { concurrency: "unbounded" },
            );
            assert.deepStrictEqual(
              outcomes.filter((tag) => tag !== "ok"),
              [],
            );
            // The organization owns both domains; no one else does.
            for (const domain of ["p.example", "q.example"]) {
              assert.strictEqual(
                (yield* claim("org-2", "x", [domain]).pipe(Effect.flip))._tag,
                "DomainClaimTaken",
              );
            }
          }),
        },

        {
          name: "two organizations claiming the same two domains in opposite order: one owner for both, no store failure",
          run: Effect.gen(function* () {
            const outcomes = yield* Effect.all(
              Array.from({ length: RecordsContract.CONCURRENCY }, (_, n) =>
                tagOf(
                  claim(
                    `org-${n % 2}`,
                    `c-${n}`,
                    n % 2 === 0 ? ["x.example", "y.example"] : ["y.example", "x.example"],
                  ),
                ).pipe(Effect.map((tag) => [n % 2, tag] as const)),
              ),
              { concurrency: "unbounded" },
            );
            // Every outcome is a success or a refusal, never StoreUnavailable (a deadlock victim).
            assert.deepStrictEqual(
              outcomes
                .map(([, tag]) => tag)
                .filter((tag) => tag !== "ok" && tag !== "DomainClaimTaken"),
              [],
            );
            const winners = new Set(outcomes.filter(([, tag]) => tag === "ok").map(([org]) => org));
            assert.strictEqual(winners.size, 1);
            const [winner] = [...winners];
            const loser = winner === 0 ? 1 : 0;
            // Both domains have the winner as their one owner: the loser is refused each, the winner may claim both again
            // over the other protocol (over `oauth` a further connection is a duplicate).
            for (const domain of ["x.example", "y.example"]) {
              assert.strictEqual(
                (yield* claim(`org-${loser}`, "probe", [domain]).pipe(Effect.flip))._tag,
                "DomainClaimTaken",
              );
            }
            yield* claim(`org-${winner}`, "probe", ["x.example", "y.example"], "saml");
          }),
        },

        {
          name: "releasing and claiming one connection concurrently leaves one of the two sequential end states",
          run: Effect.gen(function* () {
            const claims = yield* DomainClaims.DomainClaims;
            yield* claim("org-1", "c1", ["a.example"]);
            const outcomes = yield* Effect.all(
              Array.from({ length: RecordsContract.CONCURRENCY }, (_, n) =>
                tagOf(
                  n % 2 === 0 ? claims.release("org-1", "c1") : claim("org-1", "c1", ["b.example"]),
                ),
              ),
              { concurrency: "unbounded" },
            );
            assert.deepStrictEqual(
              outcomes.filter((tag) => tag !== "ok"),
              [],
            );
            // The first set was replaced or released in every order: a.example is free.
            yield* claim("org-2", "x", ["a.example"]);
            // b.example is held by the claim the last claim left, or free if the last word was a release; a final
            // release leaves nothing behind either way (no owner row without its claim).
            yield* claims.release("org-1", "c1");
            yield* claim("org-2", "y", ["b.example"]);
          }),
        },
      ],
    },
    release: {
      write: [
        {
          name: "a domain is released only when its last claiming connection lets go",
          run: Effect.gen(function* () {
            const claims = yield* DomainClaims.DomainClaims;
            yield* claim("org-1", "c1", ["acme.example"], "oauth");
            yield* claim("org-1", "c2", ["acme.example"], "saml");
            yield* claims.release("org-1", "c1");
            assert.strictEqual(
              (yield* claim("org-2", "x", ["acme.example"]).pipe(Effect.flip))._tag,
              "DomainClaimTaken",
            );
            yield* claims.release("org-1", "c2");
            yield* claim("org-2", "x", ["acme.example"]);
            // Releasing what is not claimed is a no-op.
            yield* claims.release("org-1", "never-existed");
          }),
        },
      ],
    },
    routes: {
      list: {
        unordered:
          "sorted in code on both adapters (Phase 10), never by SQL ORDER BY, because Postgres collation is not code-unit order (BASE-06)",
        cases: [
          {
            name: "an unclaimed domain routes nowhere",
            run: Effect.gen(function* () {
              const claims = yield* DomainClaims.DomainClaims;
              yield* claim("org-1", "c1", ["acme.example"]);
              assert.deepStrictEqual(yield* claims.routes(grant, "none.example"), []);
            }),
          },
          {
            name: "a domain routed over both protocols answers one route per protocol, oauth before saml, whatever the ambient tenant",
            run: Effect.gen(function* () {
              const claims = yield* DomainClaims.DomainClaims;
              yield* claim("org-1", "c2", ["acme.example"], "saml");
              yield* claim("org-1", "c1", ["acme.example"], "oauth");
              assert.deepStrictEqual(yield* claims.routes(grant, "acme.example"), [
                { connectionId: "c1", organizationId: "org-1", protocol: "oauth" },
                { connectionId: "c2", organizationId: "org-1", protocol: "saml" },
              ]);
            }),
          },
          {
            name: "releasing one protocol's connection leaves the other's route",
            run: Effect.gen(function* () {
              const claims = yield* DomainClaims.DomainClaims;
              yield* claim("org-1", "c1", ["acme.example"], "oauth");
              yield* claim("org-1", "c2", ["acme.example"], "saml");
              yield* claims.release("org-1", "c2");
              assert.deepStrictEqual(yield* claims.routes(grant, "acme.example"), [
                { connectionId: "c1", organizationId: "org-1", protocol: "oauth" },
              ]);
            }),
          },
        ],
      },
    },
    domainsOf: {
      list: {
        unordered:
          "sorted in code on both adapters (Phase 10), never by SQL ORDER BY, because Postgres collation is not code-unit order (BASE-06)",
        cases: [
          {
            name: "a connection's domains, ascending in code-unit order on every adapter",
            run: Effect.gen(function* () {
              const claims = yield* DomainClaims.DomainClaims;
              yield* claim("org-1", "c1", ["acme2.example", "acme-corp.example", "b.example"]);
              // Postgres `en_US.utf8` collation would put `acme2` before `acme-corp` (BASE-06): the answer is sorted in JS.
              assert.deepStrictEqual(yield* claims.domainsOf(grant, "c1"), [
                "acme-corp.example",
                "acme2.example",
                "b.example",
              ]);
            }),
          },
          {
            name: "an unknown connection and a released one have none",
            run: Effect.gen(function* () {
              const claims = yield* DomainClaims.DomainClaims;
              yield* claim("org-1", "c1", ["a.example"]);
              assert.deepStrictEqual(yield* claims.domainsOf(grant, "unknown"), []);
              yield* claims.release("org-1", "c1");
              assert.deepStrictEqual(yield* claims.domainsOf(grant, "c1"), []);
            }),
          },
        ],
      },
    },
    releaseAllForOrganization: {
      write: [
        {
          name: "releasing an organization frees every domain it owned, and no other's",
          run: Effect.gen(function* () {
            const claims = yield* DomainClaims.DomainClaims;
            yield* claim("org-1", "c1", ["a.example"], "oauth");
            yield* claim("org-1", "c2", ["b.example"], "saml");
            yield* claim("org-2", "c3", ["c.example"], "oauth");
            yield* claims.releaseAllForOrganization("org-1");
            yield* claim("org-3", "x", ["a.example", "b.example"]);
            assert.strictEqual(
              (yield* claim("org-3", "y", ["c.example"]).pipe(Effect.flip))._tag,
              "DomainClaimTaken",
            );
          }),
        },
      ],
    },
  },
  sql: [
    {
      name: "a claim insert refused by a constraint that is not unique is a store failure, not a taken domain",
      run: Effect.gen(function* () {
        yield* TestSql.injectFailure({
          name: "domain_claim_refused",
          table: "organization_domain_claim",
          event: "INSERT",
        });
        const refused = yield* claim("org-1", "c1", ["acme.example"]).pipe(Effect.flip);
        assert.strictEqual(refused._tag, "StoreUnavailable");
        assert.strictEqual(
          refused._tag === "StoreUnavailable" ? refused.operation : "",
          "DomainClaims.claim",
        );
      }),
    },
  ],
  tenancy: {
    covers: ["organization_domain_owner", "organization_domain_claim"],
    cases: [
      { table: "organization_domain_owner", insert: isolationInsert, methods: isolationMethods },
      { table: "organization_domain_claim", insert: isolationInsert, methods: isolationMethods },
    ],
  },
});
