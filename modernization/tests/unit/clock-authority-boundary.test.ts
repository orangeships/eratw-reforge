/**
 * DAY-CYCLE-PLAN §S4 — clock-authority boundary guard.
 *
 * `advanceClock` (`runtime/world/clock.ts`) is the single in-game time
 * authority: it advances `tickValue`, recomputes `hourOfDay` / `dayIndex`,
 * fires the weather-band hooks, and settles day-end on a midnight cross.
 * `pinClockToMinute` / `advanceTimeTicks` / `tickClock` / `openEyes` all
 * funnel through it.
 *
 * The web layer (`web/app`) must NEVER write the clock directly — a raw
 * `state.time.tickValue = …` / `state.time = { … }` bypasses every one of
 * those hooks. That is exactly the class of bug S2 fixed: the old
 * `openEyesAction` hand-wrote `next.time = { tickValue: wake … }`, which
 * silently rewound the clock (08:00 → 07:00) and skipped weather/day-end.
 * This guard reads the web sources and fails if any such assignment
 * reappears — so a future edit can't quietly reintroduce a clock that
 * dodges the authority.
 *
 * Reads are fine (`state.time.tickValue` in a comparison / seed math); only
 * ASSIGNMENTS to the live `time` object or its fields are forbidden.
 * Constructing the initial `TimeSlot` literal (`{ tickValue: 480, … }` in
 * `buildInitialState`) is a property literal, not a `.time` assignment, so
 * it is allowed. Mirrors the read-source pattern of `forbidden-names.test.ts`.
 */

import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const scanRoot = path.join(repoRoot, "web", "app");
const codeExts = new Set([".ts", ".tsx"]);

// Assignment to a `.time` field: `.time.tickValue =`, `.time.hourOfDay +=`,
// `.time.dayIndex =` — but NOT `==` / `===` comparisons.
const fieldAssignRe = /\.time\.(?:tickValue|hourOfDay|dayIndex)\s*[+\-*/]?=(?!=)/;
// Reassigning the whole `.time` object: `next.time = { … }` / `state.time = x`
// — again excluding `==` / `===`.
const objectAssignRe = /\.time\s*=(?!=)/;

async function listCodeFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (
        entry.isFile() &&
        codeExts.has(path.extname(entry.name)) &&
        !/\.test\.[tj]sx?$/.test(entry.name)
      ) {
        out.push(full);
      }
    }
  }
  await walk(root);
  out.sort();
  return out;
}

describe("DAY-CYCLE §S4 — web layer never writes the clock directly", () => {
  it("web/app has no direct assignment to state.time / its fields", async () => {
    const files = await listCodeFiles(scanRoot);
    const findings: string[] = [];
    for (const file of files) {
      const text = await fs.readFile(file, "utf8");
      const lines = text.split(/\r?\n/);
      lines.forEach((line, i) => {
        if (fieldAssignRe.test(line) || objectAssignRe.test(line)) {
          const rel = path.relative(repoRoot, file).replace(/\\/g, "/");
          findings.push(`${rel}:${i + 1}: ${line.trim()}`);
        }
      });
    }
    expect(
      findings,
      `Web layer must route ALL clock changes through the runtime authority ` +
        `(advanceClock / pinClockToMinute / openEyes / applyIntent), never a raw ` +
        `state.time assignment. Offending lines:\n${findings.join("\n")}`,
    ).toEqual([]);
  });
});
