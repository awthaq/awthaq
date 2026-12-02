// BEH-EA-354 (ADR-EA-054): every AuthEvents capture in a test goes through TestEvents.record.
// The rule counts real captures per file, from a token scan that ignores comments, string literals and template text
// (code inside `${}` still counts). A capture is: a `.`/`?.` member access named stream, subscribe, on, onBatch or
// fromPubSub; a bracket access with one of those names as a literal key; a bare fromPubSub; a destructuring
// declaration (`const { stream } = ...`) that takes one of the names. A file outside EXEMPT with a capture, an EXEMPT
// file whose count moved either way, or a stale entry fails the guard.
// Scope: every test tree (packages/*/test, features, examples) and packages/test/src, the shared test helpers.
// Limits of a token scan, deliberately not chased with weaker rules: a name held in a variable (`events[key]`),
// destructuring in a parameter list or an assignment expression, a capture reached through a helper in a file the scan
// does not cover, and a swap inside an EXEMPT file that leaves its count unchanged. JSX text is lexed as code (a quote
// there ends at the line end), and a `/` after `}` is read as a division.
// The sample sources below sit in string literals, which the scan ignores, so this file has no hit of its own.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

const NAMES: ReadonlySet<string> = new Set(["stream", "subscribe", "on", "onBatch", "fromPubSub"]);
const DECLARATIONS: ReadonlySet<string> = new Set(["const", "let", "var"]);
// After one of these a `/` starts a regular expression, not a division.
const KEYWORDS: ReadonlySet<string> = new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "do",
  "else",
  "yield",
  "await",
]);

interface Token {
  readonly kind: "id" | "str" | "punct" | "regex";
  readonly text: string;
}

const isSpace = (c: string): boolean => c === " " || c === "\t" || c === "\n" || c === "\r";
const isIdPart = (c: string): boolean => /[\w$]/.test(c);

/** Code tokens of `text`. Comments are dropped, string and template text become `str` tokens carrying their content. */
const tokenize = (text: string): ReadonlyArray<Token> => {
  const out: Array<Token> = [];
  // One entry per open `{`: "${" is a template substitution, whose `}` resumes the template text.
  const braces: Array<"{" | "${"> = [];
  const n = text.length;
  let i = 0;

  // Template text from `i` up to the closing backtick or the next `${`.
  const template = (): void => {
    let piece = "";
    while (i < n) {
      const c = text.charAt(i);
      if (c === "\\") {
        piece += text.slice(i, i + 2);
        i += 2;
      } else if (c === "`") {
        i += 1;
        break;
      } else if (c === "$" && text.charAt(i + 1) === "{") {
        i += 2;
        braces.push("${");
        break;
      } else {
        piece += c;
        i += 1;
      }
    }
    out.push({ kind: "str", text: piece });
  };

  while (i < n) {
    const c = text.charAt(i);
    const d = text.charAt(i + 1);
    if (isSpace(c)) {
      i += 1;
    } else if (c === "/" && d === "/") {
      while (i < n && text.charAt(i) !== "\n") i += 1;
    } else if (c === "/" && d === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? n : end + 2;
    } else if (c === "/" && regexAllowed(out[out.length - 1])) {
      // A regular expression literal, closed by an unescaped `/` outside a class; a line end stops a bad guess.
      let inClass = false;
      let j = i + 1;
      while (j < n && text.charAt(j) !== "\n") {
        const e = text.charAt(j);
        if (e === "\\") j += 1;
        else if (e === "[") inClass = true;
        else if (e === "]") inClass = false;
        else if (e === "/" && !inClass) break;
        j += 1;
      }
      out.push({ kind: "regex", text: text.slice(i, j + 1) });
      i = j + 1;
    } else if (c === '"' || c === "'") {
      // A quote ends its string at the matching quote or the line end, so a stray apostrophe cannot swallow the file.
      let piece = "";
      i += 1;
      while (i < n && text.charAt(i) !== c && text.charAt(i) !== "\n") {
        if (text.charAt(i) === "\\") {
          piece += text.slice(i, i + 2);
          i += 2;
        } else {
          piece += text.charAt(i);
          i += 1;
        }
      }
      i += 1;
      out.push({ kind: "str", text: piece });
    } else if (c === "`") {
      i += 1;
      template();
    } else if (isIdPart(c)) {
      let j = i;
      while (j < n && isIdPart(text.charAt(j))) j += 1;
      out.push({ kind: "id", text: text.slice(i, j) });
      i = j;
    } else if (c === "}" && braces.pop() === "${") {
      i += 1;
      template();
    } else {
      const punct = text.startsWith("...", i) ? "..." : c === "?" && d === "." ? "?." : c;
      if (punct === "{") braces.push("{");
      out.push({ kind: "punct", text: punct });
      i += punct.length;
    }
  }
  return out;
};

const regexAllowed = (last: Token | undefined): boolean =>
  last === undefined ||
  (last.kind === "punct" && ![")", "]", "}"].includes(last.text)) ||
  (last.kind === "id" && KEYWORDS.has(last.text));

/** The number of real AuthEvents-capture shapes in one source text (see the header for the shapes). */
const captures = (text: string): number => {
  const t = tokenize(text);
  const punct = (k: number, ...texts: ReadonlyArray<string>): boolean => {
    const token = t[k];
    return token !== undefined && token.kind === "punct" && texts.includes(token.text);
  };
  const named = (k: number): boolean => {
    const token = t[k];
    return token !== undefined && token.kind === "id" && NAMES.has(token.text);
  };
  let count = 0;
  for (let k = 0; k < t.length; k += 1) {
    const token = t[k]!;
    if (punct(k, ".", "?.") && named(k + 1)) {
      count += 1;
    } else if (token.kind === "id" && token.text === "fromPubSub" && !punct(k - 1, ".", "?.")) {
      count += 1;
    } else if (punct(k, "[") && punct(k + 2, "]")) {
      const key = t[k + 1];
      const before = t[k - 1];
      const access =
        before !== undefined &&
        (before.kind === "id" ? !KEYWORDS.has(before.text) : punct(k - 1, ")", "]"));
      if (access && key !== undefined && key.kind === "str" && NAMES.has(key.text)) count += 1;
    } else if (token.kind === "id" && DECLARATIONS.has(token.text) && punct(k + 1, "{")) {
      // A destructuring pattern: a name taken as a key (`{ stream }`, `{ stream: alias }`), at any depth.
      let depth = 0;
      for (let j = k + 1; j < t.length; j += 1) {
        if (punct(j, "{")) depth += 1;
        else if (punct(j, "}")) depth -= 1;
        if (depth === 0) break;
        if (named(j) && punct(j - 1, "{", ",") && punct(j + 1, ",", "}", ":", "=")) count += 1;
      }
    }
  }
  return count;
};

const SOURCE = /\.[cm]?[jt]sx?$/;

const walk = (dir: string, out: Array<string>): void => {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "lib") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SOURCE.test(entry.name)) out.push(full);
  }
};

/** Repo-relative POSIX path to its capture count, for every scanned file with at least one. */
const scan = (): ReadonlyMap<string, number> => {
  const packages = path.join(ROOT, "packages");
  const roots = [
    ...fs.readdirSync(packages).map((name) => path.join(packages, name, "test")),
    path.join(packages, "test", "src"),
    path.join(ROOT, "features"),
    path.join(ROOT, "examples"),
  ];
  const files: Array<string> = [];
  for (const root of roots) walk(root, files);
  const counts = new Map<string, number>();
  for (const file of files) {
    const n = captures(fs.readFileSync(file, "utf8"));
    if (n > 0) counts.set(path.relative(ROOT, file).split(path.sep).join("/"), n);
  }
  return counts;
};

const offenders = (
  counts: ReadonlyMap<string, number>,
  exempt: ReadonlyMap<string, number>,
): ReadonlyArray<string> => {
  const found: Array<[string, string]> = [];
  for (const [file, n] of counts)
    if (!exempt.has(file)) found.push([file, `${file}: ${n} capture(s), not in EXEMPT`]);
  for (const [file, m] of exempt) {
    const n = counts.get(file) ?? 0;
    if (n !== m) found.push([file, `${file}: ${n} capture(s), EXEMPT says ${m}`]);
  }
  return found.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, message]) => message);
};

// Each entry: the file's exact count and why a hand-written capture stays there (BASE-05, 08-CAPTURE-SITES).
const EXEMPT: ReadonlyMap<string, number> = new Map([
  // The bus's own oracle tests (EVT-core-3..11): raw stream and subscribe, and the `on` / `onBatch` handlers.
  ["packages/core/test/AuthEvents.test.ts", 18],
  // Type-level tests of the raw stream (EVT-core-12, -13).
  ["packages/core/test/AuthEvents.types.test.ts", 2],
  // Bus behaviour under a unit of work (EVT-core-14, -15).
  ["packages/core/test/AuthEventsUnitOfWork.test.ts", 2],
  // C6 tests the `typed(...).on` sugar itself: the handler is the unit under test, not a capture of something else.
  ["packages/core/test/EventComposition.test.ts", 1],
  // BEH-EA-102 raw-stream scenarios (EVT-features-3, -4); the other hits the line rule counted were strings.
  ["features/step-definitions/EventsSteps.ts", 2],
  // The scenario subscriber registered with the real `AuthEvents.on` (BEH-EA-103) and the deliberately stalled
  // subscriber (EVT-features-5).
  ["features/step-definitions/EventsWorld.ts", 2],
  // An atom-registry subscription, not AuthEvents.
  ["features/step-definitions/ReactSteps.ts", 1],
  // Node http request and response events (`incoming.on("data")`), not AuthEvents.
  ["features/step-definitions/HttpErrorSteps.ts", 3],
  ["packages/ports/test/PinnedHttp.test.ts", 2],
  ["packages/server/test/BodyLimit.test.ts", 1],
  // The template teaches the typed-subscriber idiom: an `on` handler and a raw subscribe (EVT-examples-1).
  ["examples/plugin-template/test/Template.test.ts", 2],
  // The recorder's own dropped-events test needs a stuck subscriber.
  ["packages/test/test/TestEvents.test.ts", 1],
  // The recorder itself: its one subscription to the bus.
  ["packages/test/src/TestEvents.ts", 1],
  // The recording engine reads its own SubscriptionRef changes, not the bus.
  ["packages/test/src/internal/recording.ts", 1],
  // A layer that feeds every published event to the redaction inspector; nothing is read back, which
  // `TestEvents.record` (a read-back API with no push hook) does not offer.
  ["packages/test/src/RedactionGuard.ts", 1],
]);

describe("TestEvents guard (BEH-EA-354)", () => {
  it("captures counts each capture shape once", () => {
    const shapes: ReadonlyArray<readonly [string, number]> = [
      ["const all = yield* events.stream;", 1],
      ["const s = events?.subscribe;", 1],
      ["AuthEvents.on('auth.user.created', (e) => Ref.update(seen, (xs) => [...xs, e]));", 1],
      ["typed\n  .onBatch(tags, opts, h);", 1],
      ["const s = Stream.fromPubSub(pubsub);", 1],
      ["import { fromPubSub } from 'effect/Stream'; fromPubSub(pubsub);", 2],
      ["const s = events['stream'];", 1],
      ["const s = events[`subscribe`];", 1],
      ["const { stream } = yield* AuthEvents.AuthEvents;", 1],
      ["const {\n  a,\n  subscribe: sub,\n  nested: { on = noop },\n} = bus;", 2],
      ["let { stream, subscribe } = bus;", 2],
      ["a.stream; b.subscribe;", 2],
      ["/* c */ events.stream;", 1],
      ["events.stream; // events.stream", 1],
      ["const s = `x ${events.stream} y`;", 1],
      ["const re = /\"/; events.stream;", 1],
    ];
    for (const [source, expected] of shapes) assert.strictEqual(captures(source), expected, source);
  });

  it("captures ignores comments, strings, template text and look-alikes", () => {
    const quiet: ReadonlyArray<string> = [
      "// events.stream",
      "/* events.stream */",
      "/*\n events.subscribe\n wrapped without a leading star events.on\n*/",
      "const m = 'a note: events.stream';",
      'const m = "events.subscribe";',
      "const m = `events.on ${1} events.onBatch`;",
      "const m = { stream: 1, subscribe: 2 };",
      "const s = yield* stream.pipe(Stream.take(1));",
      "const [first] = items; const second = items['other'];",
      "const t = ['stream', 'on'];",
      "const { other } = bus; const { a: stream } = bus;",
      "const all = [...stream];",
      "const x = this.#stream;",
      "export const probe = (events: { stream: unknown }) => events;",
      "const note = `it's ${1} events.stream`; // don't",
    ];
    for (const source of quiet) assert.strictEqual(captures(source), 0, source);
  });

  it("an exempt file at its exact count passes, one more or one fewer fails", () => {
    const exempt = new Map([["a.ts", 2]]);
    assert.deepStrictEqual(offenders(new Map([["a.ts", 2]]), exempt), []);
    assert.deepStrictEqual(offenders(new Map([["a.ts", 3]]), exempt), [
      "a.ts: 3 capture(s), EXEMPT says 2",
    ]);
    assert.deepStrictEqual(offenders(new Map([["a.ts", 1]]), exempt), [
      "a.ts: 1 capture(s), EXEMPT says 2",
    ]);
  });

  it("a zero-hit unlisted file is not an offender, a stale entry is", () => {
    assert.deepStrictEqual(offenders(new Map(), new Map()), []);
    assert.deepStrictEqual(offenders(new Map(), new Map([["a.ts", 1]])), [
      "a.ts: 0 capture(s), EXEMPT says 1",
    ]);
  });

  it("offenders are sorted", () => {
    const counts = new Map([
      ["b.ts", 1],
      ["a.ts", 1],
    ]);
    assert.deepStrictEqual(offenders(counts, new Map()), [
      "a.ts: 1 capture(s), not in EXEMPT",
      "b.ts: 1 capture(s), not in EXEMPT",
    ]);
  });

  it("no test outside EXEMPT captures the bus by hand", () => {
    assert.deepStrictEqual(offenders(scan(), EXEMPT), []);
  });
});
