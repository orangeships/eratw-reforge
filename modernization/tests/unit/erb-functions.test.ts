import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseFunctions } from "../../importer/erb/functions.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const erbDir = path.resolve(
  __dirname,
  "../../fixtures/inputs/erb-project/ERB",
);

describe("erb/functions (F1)", () => {
  it("scans every ERB/ERH file under erbDir, skipping non-ERB and the kojo dir", async () => {
    const m = await parseFunctions(erbDir);
    // Fixture has 24 ERB/ERH files in the tree (23 from 2.3 + DEBUG_STYLE.ERB
    // added in 2.3.1), minus README.md (non-ERB) and TEST_KOJO.ERB (excluded
    // by default 口上・メッセージ関連 skip).
    expect(m.fileCount).toBe(23);
    // 22 original functions + 5 new in DEBUG_STYLE.ERB (DEBUG_FUNC_A/B/C,
    // 重置素质_DEBUG, DEBUG_FUNC_D). The ; comment on @DEBUG_FUNC_C is
    // stripped by trimComment and does NOT create a phantom function.
    expect(m.functionCount).toBe(27);
    expect(m.excludedDirs).toEqual(["口上・メッセージ関連", "ORACLE"]);
    // erbDir is recorded verbatim so downstream tooling can resolve relPaths.
    expect(m.erbDir).toBe(erbDir);
    // projectRoot is filled in by loadAllErb (the bundler), not parseFunctions.
    expect(m.projectRoot).toBe("");
  });

  it("does NOT include any file from the excluded kojo dir", async () => {
    const m = await parseFunctions(erbDir);
    const kojoFile = m.files.find((f) =>
      f.relPath.startsWith("口上・メッセージ関連/"),
    );
    expect(kojoFile).toBeUndefined();
    // And the @KOJO_TEST function name in the fixture must not surface.
    const allNames = m.files.flatMap((f) => f.functions.map((fn) => fn.name));
    expect(allNames).not.toContain("KOJO_TEST");
  });

  it("captures CJK function names (e.g. @催眠発動, @願掛けパッチ)", async () => {
    const m = await parseFunctions(erbDir);
    const allNames = m.files.flatMap((f) => f.functions.map((fn) => fn.name));
    expect(allNames).toContain("催眠発動");
    expect(allNames).toContain("願掛けパッチ");
    expect(allNames).toContain("USERCOM_テスト");
  });

  it("preserves the (ARG) signature on declarations with arguments", async () => {
    const m = await parseFunctions(erbDir);
    const comable = m.files.find(
      (f) => f.relPath === "コマンド関連/COMABLE/COMABLE2.ERB",
    );
    expect(comable).toBeDefined();
    expect(comable!.functions.map((fn) => fn.signature)).toEqual([
      "@GLOBAL_COMABLE(ARG)",
      "@GLOBAL_COMABLE2(ARG)",
    ]);
  });

  it("keeps 0-function files in the files array (DIM.ERH, empty COMABLE.ERB)", async () => {
    const m = await parseFunctions(erbDir);
    const dim = m.files.find((f) => f.relPath === "DIM.ERH");
    expect(dim).toBeDefined();
    expect(dim!.functions).toEqual([]);
    const empty = m.files.find(
      (f) => f.relPath === "コマンド関連/COMABLE/COMABLE.ERB",
    );
    expect(empty).toBeDefined();
    expect(empty!.functions).toEqual([]);
  });

  it("uses POSIX-style relPath and sets dir to the top-level subfolder", async () => {
    const m = await parseFunctions(erbDir);
    // Root-level file → dir is "".
    const root = m.files.find((f) => f.relPath === "COMMON.ERB");
    expect(root!.dir).toBe("");
    // Nested under コマンド関連/.
    const nested = m.files.find(
      (f) => f.relPath === "コマンド関連/COMF/COMF300 会話.ERB",
    );
    expect(nested).toBeDefined();
    expect(nested!.dir).toBe("コマンド関連");
    // No backslashes anywhere.
    for (const f of m.files) {
      expect(f.relPath.includes("\\")).toBe(false);
    }
  });

  it("returns an empty manifest for a non-existent erbDir", async () => {
    const m = await parseFunctions(path.join(erbDir, "no-such-dir"));
    expect(m.fileCount).toBe(0);
    expect(m.functionCount).toBe(0);
    expect(m.files).toEqual([]);
  });

  it("respects a custom excludeDirs option (overrides the default)", async () => {
    // Excluding nothing should pull the kojo file back in. 2.3-kojo
    // added 10 more files under 口上・メッセージ関連/ (5 M_KOJO in
    // 個人口上/, 4 generic handlers at the top level, 1 position handler
    // in EVENT_MESSAGE_挿入系COM/). Original 24 + 10 = 34.
    const m = await parseFunctions(erbDir, { excludeDirs: [] });
    expect(m.excludedDirs).toEqual([]);
    expect(m.fileCount).toBe(34);
    const kojo = m.files.find(
      (f) => f.relPath === "口上・メッセージ関連/TEST_KOJO.ERB",
    );
    expect(kojo).toBeDefined();
    expect(kojo!.functions[0].name).toBe("KOJO_TEST");
  });

  // 2.3.1 — comma-arg form (`@NAME, ARG`) must produce a clean `name`
  // with no trailing `,`. This is the bug DEBUG.ERB cross-ref surfaced.
  it("extracts clean name for `@NAME, ARG` (comma-arg) declarations", async () => {
    const m = await parseFunctions(erbDir);
    const file = m.files.find(
      (f) => f.relPath === "コマンド関連/DEBUG_STYLE.ERB",
    );
    expect(file).toBeDefined();
    const byName = new Map(file!.functions.map((fn) => [fn.name, fn]));
    // Each comma-arg function's name is the bare identifier.
    expect(byName.has("DEBUG_FUNC_A")).toBe(true);
    expect(byName.has("DEBUG_FUNC_B")).toBe(true);
    expect(byName.has("重置素质_DEBUG")).toBe(true);
    // ...and is NOT the buggy comma-suffixed form.
    expect(byName.has("DEBUG_FUNC_A,")).toBe(false);
    expect(byName.has("DEBUG_FUNC_B,")).toBe(false);
    expect(byName.has("重置素质_DEBUG,")).toBe(false);
  });

  it("preserves full signature for `@NAME, ARG` declarations", async () => {
    const m = await parseFunctions(erbDir);
    const file = m.files.find(
      (f) => f.relPath === "コマンド関連/DEBUG_STYLE.ERB",
    );
    expect(file).toBeDefined();
    const signatures = file!.functions.map((fn) => fn.signature);
    // Comma-arg style: the `, ARG` is still in the signature.
    expect(signatures).toContain("@DEBUG_FUNC_A, ARG");
    expect(signatures).toContain("@DEBUG_FUNC_B, ARG:1, ARG:2");
    expect(signatures).toContain("@重置素质_DEBUG, ARG");
    // Paren-arg style: still works (no regression).
    expect(signatures).toContain("@DEBUG_FUNC_D(ARG)");
    // The trailing-comment declaration has the comment stripped.
    expect(signatures).toContain("@DEBUG_FUNC_C");
    expect(signatures.some((s) => s.includes("comment"))).toBe(false);
  });

  it("strips a trailing `; comment` before the regex matches", async () => {
    // Belt-and-suspenders: even if the source has `@NAME ; comment`
    // the captured name should be the bare identifier, not include the
    // comment text. (trimComment runs first, then the regex — so this
    // is double-safe.)
    const m = await parseFunctions(erbDir);
    const allNames = m.files.flatMap((f) => f.functions.map((fn) => fn.name));
    expect(allNames).toContain("DEBUG_FUNC_C");
    expect(allNames.some((n) => n.includes("comment"))).toBe(false);
  });
});
