---
phase: "14"
slug: "credentials-one-call-resolution-droppable"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-03"
---

# Phase 14 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

The phase makes `@awthaq/web` `getSession` reject a `Users` outage instead of answering "signed out" (RES-01), delivers a rotated session secret by one rule after the session settles on the carrier it resolved through (RES-02), lets `credentials.resolve(..., { user: true })` return the user from one shared lazy read that `PrincipalResolver.resolve(session, facts?)` can reuse (RES-03), and guards Path A and the `CredentialsSurface` pins (RES-04). It adds no endpoint, migration or dependency. The threats are fail-open session answers, a rotated secret written under the wrong carrier or for a refused session, a lost rotation, a second user read, and type escapes around the new option.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Request carriers → Credentials | Impersonation cookie, session cookie, bearer and claim carriers presented to `resolve` | Session secrets, bearer tokens |
| Credentials → `Users` / `Sessions` stores | The user read (`readUser`) and session verify, either of which can fail `StoreUnavailable` | User records, session rows |
| Credentials → response cookies | `settle` hands a rotated secret to `scope.deliver` for the resolving carrier | Rotated session secret |
| `@awthaq/web` → host app | `getSession` answers a session, `undefined`, or rejects | Session and user |
| Test harness → shared Postgres | Per-suite schemas on a throwaway `postgres:16` container | Test schemas only |
| Working tree → git history | Commits from a tree holding untracked tool directories | Source, tests, spec, planning documents |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Evidence | Status |
|-----------|----------|-----------|----------|-------------|----------|--------|
| T-14-01 | Spoofing | `getSession` under a `Users` outage | high | mitigate | `readUser` (`packages/server/src/internal/PrincipalResolver.ts:46-50`) catches exactly `"UserNotFound"`; web reads the user through it (one call); BASE-03 case flipped to a plain `it` and green | closed |
| T-14-02 | Tampering | baseline numbers and kept-case oracle | medium | mitigate | `14-BASELINE.md` from commands at `48b284ba`; `14-cases-kept.sh` exit 0 at HEAD (re-run at validate) with mutation runs in 14-01 | closed |
| T-14-03 | Information disclosure | git staging | medium | mitigate | `git diff --name-only 48b284ba HEAD` has no excluded path or `*.iter*.md`; stash list holds only the one foreign entry | closed |
| T-14-04 | Denial of service | Postgres runs on the developer machine | low | mitigate | Only `pnpm test:pg` on 55435 with `env -u AWTHAQ_POSTGRES_URL`; `docker ps -a` shows no `awthaq-test-pg-*` container | closed |
| T-14-05 | Information disclosure | rotated secret under the wrong carrier or for a refused session | high | mitigate | `settle` runs in `step` after the `actingAs` `filterOrFail` (`Resolution.ts:246`) and the admission check (`:301`), with `resolved.carrier` (`:304`); P1, P2, P4, W2 pins green; review traced no double or wrong-carrier delivery | closed |
| T-14-06 | Denial of service | rotation lost when the principal stage fails | high | mitigate | `Effect.tapError(() => settle(...))` on the principal stage (`Resolution.ts:254`); P5, E4, U9 and review-fix W1 green; W1 red under the narrowed-tap mutation | closed |
| T-14-07 | Elevation of privilege | impersonation rule or tier admission weakened by moving delivery | high | mitigate | `filterOrFail` on `actingAs` and `admission.admits` stay ahead of `settle`; impersonation, group A and M5 cases green unedited (`14-cases-kept.sh`) | closed |
| T-14-08 | Tampering | rotation pins edited to fit the new timing | medium | mitigate | `14-cases-kept.sh` exit 0; new cases only in appended describes; `CredentialsSurface.test.ts` changed only in declared `Pin change:` commits | closed |
| T-14-09 | Denial of service | fiber interrupted between verify and settle loses a rotation | low | accept | See AR-14-01 | closed |
| T-14-10 | Spoofing | user field or user-read outage read as "signed out" | high | mitigate | `user` exists only on `ResolvedWithUser`; `readUser` narrows to `UserNotFound`; U5/U6/U9 assert `StoreUnavailable` | closed |
| T-14-11 | Tampering | type escape in the overloads | medium | mitigate | No `as`/`any`/non-null assertion added in `packages/*/src` since `48b284ba` (only `as const`); `npx oxlint packages/server/src packages/web/src` exit 0; runtime branch tests `options?.user === true` | closed |
| T-14-12 | Denial of service | a second user read per request on web | low | mitigate | `userMemo` single-flight per (scope, user id) via `once`; R1 green at one `findById` | closed |
| T-14-13 | Repudiation | pin change hidden in a feature commit, or behaviour change in a `Pin change:` commit | medium | mitigate | 98f82f53, 69bb0ff4, 8ac81c79 each carry `Pin-declares:` and passed `14-pin-neutral.sh` (`neutral`, `declared`) | closed |
| T-14-14 | Denial of service | deadlock between resolver and user read | medium | mitigate | Lazy facts with `Effect.all` unbounded; RSC-007 concurrency case green unedited; W1 bounds the failing-resolver race with a real timer | closed |
| T-14-15 | Tampering | read counts asserted loosely | medium | mitigate | Counts use `assert.strictEqual`; the WithUserFacts-ignores-facts mutation turned U3 red (14-06) | closed |
| T-14-16 | Denial of service | rotation lost on a user-read outage | high | mitigate | U9 asserts one delivery before `StoreUnavailable`; the narrowed-tap mutation turned it red (14-06) | closed |
| T-14-17 | Spoofing | a widened option yields runtime-boolean `user` presence | medium | mitigate | `@ts-expect-error` on `{ user: boolean }` and `{ user: false }` in `Credentials.types.test.ts`; `tsc -p tsconfig.test.json` 0 errors; `{ user: 1 }` takes the plain path | closed |
| T-14-18 | Elevation of privilege | Path A switched to the whole-chain `resolve` | medium | mitigate | Structural guard `describe("Path A: one step per declared scheme (RES-04)")` (`Authentication.test.ts:1139`); two mutations recorded red (14-07) | closed |
| T-14-19 | Repudiation | ADR-EA-042 reopened | medium | mitigate | ADR diff since `48b284ba` deletes only the Document Control rows (Revision, Effective Date, Change History); decision 10 appended | closed |
| T-14-20 | Information disclosure | changeset understates the delivery-timing change | low | mitigate | `.changeset/credentials-one-call-resolution.md` names the settled-session rule, refused sessions, outage behaviour and `Migration: none required` | closed |
| T-14-21 | Tampering | a gate, baseline or test edited during the close | medium | mitigate | 14-08 touched only its summary and the validation map; `14-cases-kept.sh` and `14-pin-neutral.sh` ran at close | closed |
| T-14-22 | Denial of service | Postgres run at close | low | mitigate | Same as T-14-04; full `pnpm test:pg` exit 0, no container left | closed |
| T-14-23 | Repudiation | held pin red for the wrong reason | medium | mitigate | Each held pin ran unwrapped with its assertion diff recorded (14-02, 14-04) before the flipping commit | closed |
| T-14-24 | Repudiation | stale comments describing verify-time delivery | low | mitigate | Comments in `SessionDelivery.ts`, `internal/SessionCookie.ts`, `Scopes.ts` and the facade reworded (5f577b47); review found specs and comments consistent | closed |
| T-14-25 | Repudiation | one-read pin red for the wrong reason | medium | mitigate | The case resolves the counted `Users` instance; R1 held at 2 in 14-04, green at 1 in 14-05 | closed |
| T-14-26 | Repudiation | facade type list or new shapes changed without a pin | medium | mitigate | 8ac81c79 `Pin change:` (12 → 14 type names) with `Pin-declares:`; `CredentialsSurface.test.ts` green | closed |
| T-14-SC | Tampering | npm/pip/cargo installs | low | accept | See AR-14-02 | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-14-01 | T-14-09 | The window is one synchronous step after the resolver returns; the old secret stays valid through the rotation grace window, so the next request rotates again. Recorded in ADR-EA-042 decision 10 | plan-time register (14-03), user decision in 14-CONTEXT.md | 2026-12-03 |
| AR-14-02 | T-14-SC | No `package.json` or lockfile change in `48b284ba..HEAD` | plan-time register (all plans) | 2026-12-03 |

*Accepted risks do not resurface in future audit runs.*

Noted, not threats closed here: on the HTTP path nobody asks for the user, so `PrincipalResolverWithUserFactsLive` still reads it itself (ADR-EA-042 decision 10's known limit); the read is not shared across separate middlewares. Code review IN-01 (`Credentials.collecting`'s unused `rotations`) is a deferred necessity finding, not a security issue.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-03 | 27 | 27 | 0 | secure-phase (L1 short-circuit, orchestrator) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-03
