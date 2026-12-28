import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import ts from "../../../web/node_modules/typescript/lib/typescript.js";

// Guard production source dependencies, including barrel re-exports. A type
// reference has no initialization order. Dynamic imports run at a later point.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const projects = ["modernization/runtime", "modernization/importer", "modernization/schemas", "web/app"];

function importsOf(file: string, code: string) {
  const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest);
  const imports = new Set<string>();
  for (const node of tree.statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
    const spec = node.moduleSpecifier;
    if (!spec || !ts.isStringLiteral(spec)) continue;
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const names = clause?.namedBindings;
      if (clause?.isTypeOnly || (!clause?.name && names && ts.isNamedImports(names)
        && names.elements.length && names.elements.every(e => e.isTypeOnly))) continue;
    } else {
      const names = node.exportClause;
      if (node.isTypeOnly || (names && ts.isNamedExports(names)
        && names.elements.length && names.elements.every(e => e.isTypeOnly))) continue;
    }
    const target = spec.text;
    if (target === "#kojo-source") imports.add("modernization/importer/kojo-source/index");
    if (target.startsWith(".")) {
      imports.add(path.posix.join(path.posix.dirname(file), target).replace(/\.[jt]sx?$/, ""));
    }
  }
  return imports;
}

function cyclesIn(graph: ReadonlyMap<string, readonly string[]>) {
  const visited = new Set<string>();
  const active = new Map<string, number>();
  const stack: string[] = [];
  const cycles: string[] = [];
  function visit(name: string) {
    const start = active.get(name);
    if (start !== undefined) {
      cycles.push([...stack.slice(start), name].join(" -> "));
      return;
    }
    if (visited.has(name)) return;
    active.set(name, stack.length);
    stack.push(name);
    for (const to of graph.get(name) ?? []) visit(to);
    stack.pop();
    active.delete(name);
    visited.add(name);
  }
  for (const key of graph.keys()) visit(key);
  return cycles;
}

describe("production module boundaries", () => {
  it("checks exports and side effects but ignores type-only imports", () => {
    const imports = importsOf("a/entry.ts", `
      import type { State } from "./state.js";
      import { type Marker } from "./marker.js";
      export { type Extra } from "./extra.js";
      import "./setup.js";
      export * from "./shared.js";
      import { type Action, run } from "../command/index.js";
    `);
    expect([...imports]).toEqual(["a/setup", "a/shared", "command/index"]);
    expect(cyclesIn(new Map([["a", ["b"]], ["b", ["c"]], ["c", ["b"]]]))).toEqual(["b -> c -> b"]);
  });

  it("keeps the core independent of the UI and prevents static initialization cycles", () => {
    const files = new Set(projects.flatMap(folder =>
      ts.sys.readDirectory(path.join(root, folder), [".ts", ".tsx"],
        ["**/node_modules/**", "**/kojo-vm/**", "**/__tests__/**", "**/__fixtures__/**"])
        .map(f => path.relative(root, f).split(path.sep).join("/"))
        .filter(f => !/\.(test|spec|generated|d)\.tsx?$/.test(f))));
    const graph = new Map<string, string[]>();
    const reverse: string[] = [];
    for (const file of files) {
      const deps = [];
      for (const base of importsOf(file, readFileSync(path.join(root, file), "utf8"))) {
        if (file.startsWith("modernization/") && base.startsWith("web/app/")) {
          reverse.push(`${file} -> ${base}`);
        }
        const to = [base + ".ts", base + ".tsx", base + "/index.ts", base + "/index.tsx"]
          .find(f => files.has(f));
        if (to) deps.push(to);
      }
      graph.set(file, deps);
    }
    // Do not let an empty source list or a broken .js -> .ts lookup pass.
    expect(graph.get("modernization/runtime/state/settlement.ts"))
      .toContain("modernization/runtime/world/clock.ts");
    expect(graph.has("web/app/game/GameClient.tsx")).toBe(true);
    expect(reverse).toEqual([]);
    expect(cyclesIn(graph)).toEqual([]);
  }, 90_000);
});
