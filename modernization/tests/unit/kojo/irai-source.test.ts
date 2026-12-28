import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  IraiSceneLocation,
  KojoCommandIndex,
} from "../../../runtime/kojo/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");
const indexPath = path.join(repoRoot, "web/app/game/kojo-index.json");
const kojoRoot = path.join(repoRoot, "eratw-sub-modding-main", "ERB", "口上・メッセージ関連");
const hasSources = existsSync(indexPath) && existsSync(kojoRoot);

describe.skipIf(!hasSources)("IRAI source contract", () => {
  it("indexes every selected role/scene leaf with exact source bounds", () => {
    const index = JSON.parse(readFileSync(indexPath, "utf8")) as KojoCommandIndex;
    let leaves = 0;
    let numericSelectors = 0;
    let namedSelectors = 0;
    let variants = 0;

    for (const entries of Object.values(index.variants)) {
      for (const variant of entries) {
        if (!variant.irai) continue;
        variants += 1;
        for (const [selector, byRole] of Object.entries(variant.irai)) {
          if (selector.startsWith("id:")) numericSelectors += 1;
          if (selector.startsWith("name:")) namedSelectors += 1;
          for (const [role, byScene] of Object.entries(byRole)) {
            expect(role.length).toBeGreaterThan(0);
            for (const [scene, loc] of Object.entries(byScene)) {
              leaves += 1;
              const typed = loc as IraiSceneLocation;
              const lines = readFileSync(path.join(kojoRoot, typed.filePath), "utf8")
                .split(/\r?\n/);
              expect(lines[typed.lineStart - 1]?.trim()).toMatch(/^@/);
              expect(lines[typed.sceneLineStart - 2]?.trim()).toBe(`CASE "${scene}"`);
              expect(lines[typed.sceneLineEnd - 1]?.trim()).toMatch(/^(CASE\b|ENDSELECT\b)/);
              expect(typed.sceneLineStart).toBeLessThan(typed.sceneLineEnd);
            }
          }
        }
      }
    }

    expect({ leaves, numericSelectors, namedSelectors, variants }).toEqual({
      leaves: 6391,
      numericSelectors: 602,
      namedSelectors: 86,
      variants: 44,
    });
  });
});
