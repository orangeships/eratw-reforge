import { describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { loadKojoVmProject } from "../../../importer/kojo-vm/project-loader.js";
import { executeKojoVm } from "../../../runtime/kojo-vm/vm.js";
import { executeKojoVmInteractive } from "../../../runtime/kojo-vm/interactive.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const fixtureErbRoot = path.resolve(testDir, "../../../fixtures/inputs/erb-project/ERB");
const upstreamErbRoot = path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB");

describe("KojoVM project loader", () => {
  it("loads all ERB-family files with their source-relative function locations", async () => {
    const project = await loadKojoVmProject(fixtureErbRoot);
    expect(project.files).toContain("COMMON.ERB");
    expect(project.files).toContain("DIM.ERH");
    expect(project.program.functions.USERCOM_テスト?.location).toEqual({
      file: "コマンド関連/USERCOM_テスト.ERB",
      line: 4,
    });
  });

  it("keeps a globally conflicted numeric constant unresolved after later matching definitions", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "kojo-vm-constants-"));
    try {
      await Promise.all([
        writeFile(path.join(root, "A.ERH"), "#DIM CONST SHARED_ID = 1\n"),
        writeFile(path.join(root, "B.ERH"), "#DIM CONST SHARED_ID = 2\n"),
        writeFile(path.join(root, "C.ERH"), "#DIM CONST SHARED_ID = 1\n"),
        writeFile(path.join(root, "ROUTE.ERB"), "@ROUTE\nIF SHARED_ID == 1\n  PRINTFORMW must not resolve\nENDIF\n"),
      ]);
      const project = await loadKojoVmProject(root);
      expect(executeKojoVm(project.program, "ROUTE")).toMatchObject({
        status: "unsupported",
        lines: [],
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("expands tab-aligned Emuera bit constants across project files", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "kojo-vm-bit-constants-"));
    try {
      await Promise.all([
        writeFile(path.join(root, "CONST.ERH"), "#DIM CONST FLAG_MASK\t\t=\t1p9\n"),
        writeFile(path.join(root, "ROUTE.ERB"), "@ROUTE\nIF FLAG_MASK == 512\n  PRINTFORMW expanded\nENDIF\n"),
      ]);
      const project = await loadKojoVmProject(root);
      expect(executeKojoVm(project.program, "ROUTE")).toMatchObject({
        status: "resolved",
        lines: ["expanded"],
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("loads brace-initialized numeric constant arrays with dynamic local indexes", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "kojo-vm-number-arrays-"));
    try {
      await Promise.all([
        writeFile(path.join(root, "CONST.ERH"), [
          "#DIM CONST FIRST = 1p0",
          "{",
          "#DIM CONST VALUES = FIRST,",
          "1p1, 1p2",
          "}",
          "",
        ].join("\n")),
        writeFile(path.join(root, "ROUTE.ERB"), "@ROUTE\n#DIM i = 2\nIF (VALUES:i - (VALUES:i & 3)) == 4\n  PRINTFORMW array expanded\nENDIF\n"),
      ]);
      const project = await loadKojoVmProject(root);
      expect(project.program.globalNumberArrays?.VALUES).toEqual([1, 2, 4]);
      expect(executeKojoVm(project.program, "ROUTE")).toMatchObject({
        status: "resolved",
        lines: ["array expanded"],
      });
      expect(executeKojoVmInteractive(project.program, "ROUTE")).toMatchObject({
        status: "resolved",
        lines: ["array expanded"],
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("compiles the full upstream ERB project without crashing on malformed control nesting", async () => {
    const project = await loadKojoVmProject(upstreamErbRoot);
    expect(project.files.length).toBeGreaterThan(3_000);
    expect(Object.keys(project.program.functions).length).toBeGreaterThan(100_000);
    expect(project.program.functions.KOJO_MESSAGE_SEND).toBeDefined();
    // Duplicate symbols are reported data, never silently selected by a
    // browser bundle generator.
    expect(project.duplicateFunctions.length).toBeGreaterThan(0);
  }, 60_000);
});
