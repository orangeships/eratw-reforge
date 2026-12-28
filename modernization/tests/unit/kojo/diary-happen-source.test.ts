import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc } from "../../../importer/kojo/parser.js";
import type {
  KojoNode,
  KojoValue,
} from "../../../importer/kojo/parser-types.js";
import type {
  FuncLocation,
  KojoCommandIndex,
} from "../../../runtime/kojo/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");
const indexPath = path.join(repoRoot, "web/app/game/kojo-index.json");
const projectRoot = path.join(repoRoot, "eratw-sub-modding-main");
const kojoRoot = path.join(projectRoot, "ERB", "口上・メッセージ関連");
const hasSources = existsSync(indexPath) && existsSync(kojoRoot);

function nodesOf(node: KojoNode): KojoNode[] {
  switch (node.type) {
    case "seq":
      return [node, ...node.children.flatMap(nodesOf)];
    case "if":
      return [node, ...node.arms.flatMap((arm) => nodesOf(arm.body))];
    case "rand":
      return [node, ...node.cases.flatMap(nodesOf)];
    case "for":
      return [node, ...nodesOf(node.body)];
    case "repeat":
      return [node, ...nodesOf(node.body)];
    case "while":
      return [node, ...nodesOf(node.body)];
    case "choice":
      return [node, ...node.options.flatMap((option) => nodesOf(option.body))];
    case "input":
      return [node, ...node.options.flatMap((option) => nodesOf(option.body))];
    default:
      return [node];
  }
}

function literal(value: KojoValue): number | null {
  return value.kind === "number" ? value.value : null;
}

function parseLocation(loc: FuncLocation): KojoNode {
  const text = readFileSync(path.join(kojoRoot, loc.filePath), "utf8");
  const lines = text.split(/\r?\n/);
  const slice = lines
    .slice(loc.lineStart - 1, Math.min(loc.lineEnd, lines.length))
    .join("\n");
  const funcs = extractFuncs(slice);
  const name = loc.funcName.startsWith("@")
    ? loc.funcName.slice(1)
    : loc.funcName;
  const fn = funcs.find((candidate) => candidate.name === name) ?? funcs[0];
  if (!fn) throw new Error(`missing ${loc.funcName} in ${loc.filePath}`);
  return parseFunc(fn, undefined, { captureFunctionResults: true }).body;
}

describe.skipIf(!hasSources)("DIARY HAPPEN source contract", () => {
  it("captures the complete indexed RESULT/RETURN inventory", () => {
    const index = JSON.parse(
      readFileSync(indexPath, "utf8"),
    ) as KojoCommandIndex;
    const locations = Object.values(index.variants)
      .flat()
      .flatMap((variant) => Object.values(variant.diaryHappens ?? {}));

    let autoRead = 0;
    let playerOnly = 0;
    let nonRepeating = 0;
    let returning = 0;

    for (const loc of locations) {
      const nodes = nodesOf(parseLocation(loc));
      const slot1 = nodes.find(
        (node) => node.type === "result-set" && node.index === 1,
      );
      const slot2 = nodes.find(
        (node) => node.type === "result-set" && node.index === 2,
      );
      const returned = nodes.find((node) => node.type === "return");

      expect(slot1?.type).toBe("result-set");
      expect(slot2?.type).toBe("result-set");
      expect(returned?.type).toBe("return");
      if (slot1?.type === "result-set") {
        if (literal(slot1.value) === 2) autoRead += 1;
        if (literal(slot1.value) === 3) playerOnly += 1;
      }
      if (slot2?.type === "result-set" && literal(slot2.value) === 0) {
        nonRepeating += 1;
      }
      if (returned?.type === "return" && literal(returned.value) === 1) {
        returning += 1;
      }
    }

    expect(locations).toHaveLength(176);
    expect({ autoRead, playerOnly, nonRepeating, returning }).toEqual({
      autoRead: 36,
      playerOnly: 140,
      nonRepeating: 176,
      returning: 176,
    });
  });
});
