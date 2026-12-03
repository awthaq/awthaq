// DOM-04 (phase 10): the one email parse. The domain is the text after the last `@`, trimmed and lower-cased with JS
// `toLowerCase` (no IDNA mapping), and nothing routes without one.
import { assert, describe, it } from "@effect/vitest";
import * as Option from "effect/Option";
import { emailDomainOf } from "../src/OrganizationConnectionLifecycle.ts";

describe("emailDomainOf", () => {
  it("reads the text after the last @, trimmed and lower-cased", () => {
    assert.deepStrictEqual(emailDomainOf("ada@acme.example"), Option.some("acme.example"));
    assert.deepStrictEqual(emailDomainOf(" Ada@Acme.Example "), Option.some("acme.example"));
    assert.deepStrictEqual(emailDomainOf("a@b@c.example"), Option.some("c.example"));
    assert.deepStrictEqual(emailDomainOf("@acme.example"), Option.some("acme.example"));
  });

  it("routes nowhere without a domain: nothing after the last @, no @, no hint", () => {
    for (const email of ["ada@", "ada@  ", "not-an-email", undefined]) {
      assert.deepStrictEqual(emailDomainOf(email), Option.none(), String(email));
    }
  });

  it("lower-cases with JS toLowerCase and does no IDNA mapping", () => {
    assert.deepStrictEqual(emailDomainOf("ada@ÄCME.example"), Option.some("äcme.example"));
  });
});
