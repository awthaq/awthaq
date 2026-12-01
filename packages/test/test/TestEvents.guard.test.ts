// BEH-EA-354 (ADR-EA-054): every AuthEvents capture in a test goes through TestEvents.record.
// The rule is the BASE-05 M1 line rule: a non-comment line with a dot followed by the word stream or subscribe. A file
// outside EXEMPT with such a line, an EXEMPT file whose count moved either way, or a stale entry fails the guard.
// The sample lines below are built from fragments, so this file has no hit of its own.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

// The dot is a one-character class so this line has no hit under its own rule.
const CAPTURE = /[.](?:stream|subscribe)\b/;

const captureLines = (text: string): number =>
  text.split("\n").filter((line) => {
    const trimmed = line.trim();
    return !/^(?:\/\/|\/\*|\*)/.test(trimmed) && CAPTURE.test(line);
  }).length;

const walk = (dir: string, out: Array<string>): void => {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "lib") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
};

/** Repo-relative POSIX path to its capture-line count, for every scanned file with at least one. */
const scan = (): ReadonlyMap<string, number> => {
  const packages = path.join(ROOT, "packages");
  const roots = [
    ...fs.readdirSync(packages).map((name) => path.join(packages, name, "test")),
    path.join(ROOT, "features"),
    path.join(ROOT, "examples"),
  ];
  const files: Array<string> = [];
  for (const root of roots) walk(root, files);
  const counts = new Map<string, number>();
  for (const file of files) {
    const n = captureLines(fs.readFileSync(file, "utf8"));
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
    if (!exempt.has(file)) found.push([file, `${file}: ${n} capture line(s), not in EXEMPT`]);
  for (const [file, m] of exempt) {
    const n = counts.get(file) ?? 0;
    if (n !== m) found.push([file, `${file}: ${n} capture line(s), EXEMPT says ${m}`]);
  }
  return found.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, message]) => message);
};

// Each entry: the file's exact count and why a hand-written capture stays there (BASE-05, 08-CAPTURE-SITES).
const EXEMPT: ReadonlyMap<string, number> = new Map([
  // The bus's own oracle tests (EVT-core-3..11).
  ["packages/core/test/AuthEvents.test.ts", 9],
  // Type-level tests of the raw stream (EVT-core-12, -13).
  ["packages/core/test/AuthEvents.types.test.ts", 2],
  // Bus behaviour under a unit of work (EVT-core-14, -15).
  ["packages/core/test/AuthEventsUnitOfWork.test.ts", 2],
  // BEH-EA-102 raw-stream scenarios (EVT-features-3, -4) and their two excluded hits.
  ["features/step-definitions/EventsSteps.ts", 4],
  // The deliberately stalled subscriber (EVT-features-5) and one excluded hit.
  ["features/step-definitions/EventsWorld.ts", 2],
  // An atom-registry subscription, not AuthEvents.
  ["features/step-definitions/ReactSteps.ts", 1],
  // A message template that names the pattern.
  ["features/features/_guard/world-table.steps.test.ts", 1],
  // The template teaches the typed-subscriber idiom (EVT-examples-1).
  ["examples/plugin-template/test/Template.test.ts", 1],
  // The recorder's own dropped-events test needs a stuck subscriber.
  ["packages/test/test/TestEvents.test.ts", 1],
]);

describe("TestEvents guard (BEH-EA-354)", () => {
  it("captureLines counts code lines and skips comments", () => {
    const code = `  const all = yield* ${["events", "stream"].join(".")};`;
    const sample = [code, `// ${code}`, `/* ${code}`, ` * ${code}`].join("\n");
    assert.strictEqual(captureLines(sample), 1);
  });

  it("an exempt file at its exact count passes, one more or one fewer fails", () => {
    const exempt = new Map([["a.ts", 2]]);
    assert.deepStrictEqual(offenders(new Map([["a.ts", 2]]), exempt), []);
    assert.deepStrictEqual(offenders(new Map([["a.ts", 3]]), exempt), [
      "a.ts: 3 capture line(s), EXEMPT says 2",
    ]);
    assert.deepStrictEqual(offenders(new Map([["a.ts", 1]]), exempt), [
      "a.ts: 1 capture line(s), EXEMPT says 2",
    ]);
  });

  it("a zero-hit unlisted file is not an offender, a stale entry is", () => {
    assert.deepStrictEqual(offenders(new Map(), new Map()), []);
    assert.deepStrictEqual(offenders(new Map(), new Map([["a.ts", 1]])), [
      "a.ts: 0 capture line(s), EXEMPT says 1",
    ]);
  });

  it("offenders are sorted", () => {
    const counts = new Map([
      ["b.ts", 1],
      ["a.ts", 1],
    ]);
    assert.deepStrictEqual(offenders(counts, new Map()), [
      "a.ts: 1 capture line(s), not in EXEMPT",
      "b.ts: 1 capture line(s), not in EXEMPT",
    ]);
  });

  it("no test outside EXEMPT captures the bus by hand", () => {
    assert.deepStrictEqual(offenders(scan(), EXEMPT), []);
  });
});
