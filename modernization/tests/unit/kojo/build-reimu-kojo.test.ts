/**
 * Phase 6.2 / 神社闭环 v2 (刀一) — build-reimu-kojo.test.ts.
 *
 * Verifies the committed `kojo-reimu-bundle.json` was generated from
 * the real 霊夢 ERB file and carries the expected 10 commands, each as
 * a parsed TREE (`body.body` is a `seq`) with real, substituted lines.
 * Uses the small checked-in fixture so CI runs without a local eraTW tree.
 */

import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";

const here = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(here, "../../../../web/app/game/kojo-reimu.bundle.json");

type KojoNode =
  | { type: "lines"; lines: { form: string; text: string; line: number }[] }
  | { type: "seq"; children: KojoNode[] }
  | { type: "if"; arms: { predicate: { kind: string }; body: KojoNode }[] }
  | { type: "rand"; cases: KojoNode[] };

interface Bundle {
  generatedAt: string;
  sourceFile: string;
  charaNum: number;
  variantCode: string;
  display: { callerName: string; calleeName: string; calleeCharaNum: number };
  byCommand: Record<string, {
    body: { name: string; declLine: number; body: KojoNode } | null;
    found: boolean;
  }>;
  stats: { targetCommandNos: number[]; parsed: number; hit: number; unparseable: string[] };
}

/** All line texts reachable anywhere in the tree (ignores branching). */
function allTexts(node: KojoNode): string[] {
  switch (node.type) {
    case "lines": return node.lines.map((l) => l.text);
    case "seq": return node.children.flatMap(allTexts);
    case "if": return node.arms.flatMap((a) => allTexts(a.body));
    case "rand": return node.cases.flatMap(allTexts);
    case "for": return allTexts(node.body);
    case "repeat": return allTexts(node.body);
    case "while": return allTexts(node.body);
    case "choice": return node.options.flatMap((option) => allTexts(option.body));
    case "input": return node.options.flatMap((option) => allTexts(option.body));
    case "result-set":
    case "return":
    case "effect":
    case "unsupported-effect":
      return [];
  }
}

describe("kojo-reimu-bundle.json (tree fixture)", () => {
  let bundle: Bundle;
  it("loads and pins the chara/variant metadata", async () => {
    bundle = JSON.parse(await readFile(bundlePath, "utf-8"));
    expect(bundle.charaNum).toBe(1);
    expect(bundle.variantCode).toBe("");
    expect(bundle.display.calleeName).toBe("灵梦");
  });

  it("bundles all 10 target commands (300/301/305/306/309/311/312/334/350/402)", async () => {
    bundle ??= JSON.parse(await readFile(bundlePath, "utf-8"));
    expect(bundle.stats.targetCommandNos).toEqual([300, 301, 305, 306, 309, 311, 312, 334, 350, 402]);
    expect(bundle.stats.hit).toBe(10);
    for (const cmd of bundle.stats.targetCommandNos) {
      expect(bundle.byCommand[String(cmd)]!.found).toBe(true);
    }
  });

  it("each command body is a seq tree with >= 3 reachable lines", async () => {
    bundle ??= JSON.parse(await readFile(bundlePath, "utf-8"));
    for (const cmd of bundle.stats.targetCommandNos) {
      const body = bundle.byCommand[String(cmd)]!.body;
      expect(body, `cmd ${cmd} has a body`).not.toBeNull();
      expect(body!.body.type).toBe("seq");
      expect(allTexts(body!.body).length, `cmd ${cmd} reachable lines`).toBeGreaterThanOrEqual(3);
    }
  });

  it("caller tokens survive as raw tokens (resolved at runtime against state.master.callName)", async () => {
    bundle ??= JSON.parse(await readFile(bundlePath, "utf-8"));
    const all = Object.values(bundle.byCommand)
      .flatMap((e) => (e.body ? allTexts(e.body.body) : []))
      .join(" ");
    // The three caller tokens MUST survive verbatim — the runtime
    // `resolveKojoNode` substitutes them against live state.
    expect(all).toContain("%CALLNAME:MASTER%");
    // The callee tokens (TARGET / NN for N≠0) are still resolved at parse
    // time and must not leak as raw tokens.
    expect(all).not.toContain("%CALLNAME:TARGET%");
    expect(all).not.toContain("%CALLNAME:1%");
  });
});
