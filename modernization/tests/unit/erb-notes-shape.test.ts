/**
 * Phase 3.3 — ERB logic notes shape test.
 *
 * Pins the structural invariant for `modernization/docs/notes/*.md`:
 * each note must exist, be non-empty, and contain all 6 required
 * sections. Content quality is reviewed by humans; this test
 * enforces that the file is at least structurally complete.
 *
 * Phase 3 audit P3 addition: also assert that every `L<n>` and
 * `L<a>-<b>` line-anchor reference in a note is within the bounds
 * of its source ERB file. This catches the most common drift:
 * someone adds 50 lines to `ERB/SYSTEM.ERB` but the note still
 * cites the old line number. The bound check is cheap and
 * deterministic.
 */

import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";
import { resolveProjectPaths } from "./_helpers/manifest-coverage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { projectRoot } = resolveProjectPaths(__dirname);

const NOTES_DIR = path.resolve(__dirname, "..", "..", "docs", "notes");

const REQUIRED_SECTIONS = [
  "## Purpose",
  "## Entry points",
  "## Control flow",
  "## State mutations",
  "## Dialogue triggers",
  "## Mod touchpoints",
] as const;

const NOTE_FILES = [
  "SYSTEM.ERB.md",
  "USERCOM.ERB.md",
  "SOURCE.ERB.md",
  "KOJO_MESSAGE.ERB.md",
  "MOVEMENT.ERB.md",
] as const;

/**
 * Map a note filename to its source ERB file. All 5 notes correspond
 * to top-level ERB/<name>.ERB files; if a future note covers a file
 * in a subdirectory, extend this map.
 */
const NOTE_TO_SOURCE: Record<(typeof NOTE_FILES)[number], string> = {
  "SYSTEM.ERB.md": "ERB/SYSTEM.ERB",
  "USERCOM.ERB.md": "ERB/コマンド関連/USERCOM.ERB",
  "SOURCE.ERB.md": "ERB/ステータス計算関連/SOURCE/SOURCE.ERB",
  "KOJO_MESSAGE.ERB.md": "ERB/口上・メッセージ関連/KOJO_MESSAGE.ERB",
  "MOVEMENT.ERB.md": "ERB/MOVEMENTS/MOVEMENT.ERB",
};

/**
 * Extract all line numbers cited in a note. Matches `L8`, `L42`, `L42-48`,
 * and the parenthetical `(L8)` form. The leading L must NOT be preceded by
 * an ASCII letter (so `CALL FOO` doesn't accidentally match).
 */
function extractLineNumbers(text: string): number[] {
  const re = /(?<![A-Za-z])L(\d+)(?:-(\d+))?/g;
  const out: number[] = [];
  for (const m of text.matchAll(re)) {
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    out.push(start, end);
  }
  return out;
}

describe("ERB logic notes shape (Phase 3.3)", () => {
  for (const fileName of NOTE_FILES) {
    it(`${fileName} exists, non-empty, and has all 6 required sections`, async () => {
      const filePath = path.join(NOTES_DIR, fileName);
      const text = await fs.readFile(filePath, "utf-8");
      const lines = text.split(/\r?\n/);
      expect(lines.length).toBeGreaterThan(10);
      for (const section of REQUIRED_SECTIONS) {
        expect(text).toContain(section);
      }
    });
  }
});

describe("ERB logic notes — line-anchor consistency (Phase 3 audit P3)", () => {
  for (const fileName of NOTE_FILES) {
    it(`every L<n> in ${fileName} is within the bounds of its source ERB file`, async () => {
      const noteText = await fs.readFile(
        path.join(NOTES_DIR, fileName),
        "utf-8",
      );
      const citedLines = extractLineNumbers(noteText);
      expect(citedLines.length).toBeGreaterThan(0);

      const sourceRel = NOTE_TO_SOURCE[fileName];
      const sourceAbs = path.join(projectRoot, sourceRel);
      const sourceText = await fs.readFile(sourceAbs, "utf-8");
      const sourceLineCount = sourceText.split(/\r?\n/).length;

      const maxCited = Math.max(...citedLines);
      expect(
        maxCited,
        `${fileName} cites L${maxCited} but ${sourceRel} only has ${sourceLineCount} lines`,
      ).toBeLessThanOrEqual(sourceLineCount);

      // Also assert no cited line is 0 or negative (catches the
      // "note says L0 because regex ate something weird" case).
      for (const n of citedLines) {
        expect(n).toBeGreaterThan(0);
      }
    });
  }
});
