import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAllErb } from "../../importer/erb/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const erbProjectRoot = path.resolve(
  __dirname,
  "../../fixtures/inputs/erb-project",
);

describe("erb/index loadAllErb", () => {
  it("returns a bundle with functions and commands populated", async () => {
    const bundle = await loadAllErb(erbProjectRoot);
    // 2.3.1 added DEBUG_STYLE.ERB with 5 functions (4 comma-arg + 1 paren-arg).
    expect(bundle.functions.fileCount).toBe(23);
    expect(bundle.functions.functionCount).toBe(27);
    expect(bundle.commands.commandCount).toBe(10);
    expect(bundle.commands.helperCount).toBe(10);
  });

  it("stamps projectRoot on both manifests", async () => {
    const bundle = await loadAllErb(erbProjectRoot);
    expect(bundle.functions.projectRoot).toBe(erbProjectRoot);
    expect(bundle.commands.projectRoot).toBe(erbProjectRoot);
  });

  it("erbDir / commandDir point under projectRoot/ERB/", async () => {
    const bundle = await loadAllErb(erbProjectRoot);
    expect(bundle.functions.erbDir).toBe(path.join(erbProjectRoot, "ERB"));
    expect(bundle.commands.commandDir).toBe(
      path.join(erbProjectRoot, "ERB", "コマンド関連"),
    );
  });
});
