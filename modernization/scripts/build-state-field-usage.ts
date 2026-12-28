import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "../../web/node_modules/typescript/lib/typescript.js";
import {
  STATE_FIELD_REGISTRY,
  type StateFieldLifecycle,
  type StateFieldNamespace,
} from "../runtime/state/state-field-registry.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(here, "../..");
const DEFAULT_OUTPUT = path.resolve(
  here,
  "../runtime/state/state-field-usage.generated.ts",
);

const ID_OBJECT_TO_NAMESPACE = {
  ABL_ID: "ABL",
  BASE_ID: "BASE",
  CFLAG_ID: "CFLAG",
  FLAG_ID: "FLAG",
  MARK_ID: "MARK",
  PALAM_ID: "PALAM",
  TALENT_ID: "TALENT",
  TCVAR_ID: "TCVAR",
  TFLAG_ID: "TFLAG",
} as const satisfies Readonly<Record<string, StateFieldNamespace>>;

const EXCLUDED_FILES = new Set([
  "modernization/runtime/state/settlement.ts",
  "modernization/runtime/state/tflag.ts",
  "modernization/runtime/state/state-field-registry.ts",
  "modernization/runtime/state/state-field-usage.generated.ts",
]);

export interface GeneratedStateFieldUsage {
  readonly key: string;
  readonly namespace: StateFieldNamespace;
  readonly name: string;
  readonly id: number;
  readonly lifecycle: StateFieldLifecycle;
  readonly authority: string;
  readonly resetOwner: string;
  readonly producers: readonly string[];
  readonly consumers: readonly string[];
  readonly references: readonly string[];
  readonly directAccesses: readonly string[];
}

interface MutableUsage {
  definition: (typeof STATE_FIELD_REGISTRY)[number];
  producers: Set<string>;
  consumers: Set<string>;
  references: Set<string>;
  directAccesses: Set<string>;
}

async function sourceFilesUnder(root: string): Promise<string[]> {
  const files: string[] = [];
  async function visit(dir: string): Promise<void> {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await visit(absolute);
        continue;
      }
      if (!entry.isFile() || !/\.(?:ts|tsx)$/u.test(entry.name)) continue;
      if (/\.test\.(?:ts|tsx)$/u.test(entry.name)) continue;
      files.push(absolute);
    }
  }
  await visit(root);
  return files;
}

function normalizeRepoPath(repoRoot: string, filePath: string): string {
  return path.relative(repoRoot, filePath).replaceAll("\\", "/");
}

function calleeName(call: ts.CallExpression): string {
  const expression = call.expression;
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return expression.getText();
}

function containsNode(parent: ts.Node, target: ts.Node): boolean {
  if (parent === target) return true;
  let found = false;
  parent.forEachChild((child) => {
    if (!found && containsNode(child, target)) found = true;
  });
  return found;
}

function hasAncestorProperty(node: ts.Node, name: string): boolean {
  let current: ts.Node | undefined = node.parent;
  while (current && !ts.isStatement(current)) {
    if (
      ts.isPropertyAssignment(current) &&
      ts.isIdentifier(current.name) &&
      current.name.text === name
    ) return true;
    current = current.parent;
  }
  return false;
}

function nearestCall(node: ts.Node): ts.CallExpression | undefined {
  let current: ts.Node | undefined = node.parent;
  while (current && !ts.isStatement(current)) {
    if (
      ts.isCallExpression(current) &&
      current.arguments.some((argument) => containsNode(argument, node))
    ) {
      return current;
    }
    current = current.parent;
  }
  return undefined;
}

function callAccessKind(
  call: ts.CallExpression,
): readonly ("producer" | "consumer")[] {
  const name = calleeName(call);
  if (/^(?:add|increment|decrement|recover|toggle)/u.test(name)) {
    return ["producer", "consumer"];
  }
  if (/^(?:set|clear|seed|reset)/u.test(name)) return ["producer"];
  return ["consumer"];
}

function accessKinds(
  node: ts.PropertyAccessExpression,
): {
  kinds: readonly ("producer" | "consumer" | "reference")[];
  direct: boolean;
} {
  const parent = node.parent;
  const elementAccess =
    ts.isElementAccessExpression(parent) && parent.argumentExpression === node
      ? parent
      : undefined;

  if (elementAccess) {
    const container = elementAccess.parent;
    if (
      ts.isBinaryExpression(container) &&
      container.left === elementAccess &&
      container.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      container.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      return {
        kinds:
          container.operatorToken.kind === ts.SyntaxKind.EqualsToken
            ? ["producer"]
            : ["producer", "consumer"],
        direct: true,
      };
    }
    if (
      (ts.isPrefixUnaryExpression(container) ||
        ts.isPostfixUnaryExpression(container)) &&
      (container.operator === ts.SyntaxKind.PlusPlusToken ||
        container.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      return { kinds: ["producer", "consumer"], direct: true };
    }
    if (
      ts.isDeleteExpression(container) &&
      container.expression === elementAccess
    ) {
      return { kinds: ["producer"], direct: true };
    }
    const call = nearestCall(elementAccess);
    return {
      kinds: call ? callAccessKind(call) : ["consumer"],
      direct: true,
    };
  }

  let current: ts.Node | undefined = parent;
  while (current && !ts.isStatement(current)) {
    if (
      ts.isPropertyAssignment(current) &&
      containsNode(current.name, node)
    ) {
      return { kinds: ["producer"], direct: false };
    }
    current = current.parent;
  }

  const call = nearestCall(node);
  return {
    kinds: call ? callAccessKind(call) : ["reference"],
    direct: false,
  };
}

export async function collectStateFieldUsage(
  repoRoot = DEFAULT_REPO_ROOT,
): Promise<GeneratedStateFieldUsage[]> {
  const usageByKey = new Map<string, MutableUsage>(
    STATE_FIELD_REGISTRY.map((definition) => [
      definition.key,
      {
        definition,
        producers: new Set<string>(),
        consumers: new Set<string>(),
        references: new Set<string>(),
        directAccesses: new Set<string>(),
      },
    ]),
  );

  const roots = [
    path.join(repoRoot, "modernization", "runtime"),
    path.join(repoRoot, "web", "app"),
  ];
  const files = (
    await Promise.all(roots.map((root) => sourceFilesUnder(root)))
  ).flat();
  const gateCooldownTflags = new Set<string>();

  for (const filePath of files) {
    const relative = normalizeRepoPath(repoRoot, filePath);
    if (EXCLUDED_FILES.has(relative)) continue;
    const source = await fs.readFile(filePath, "utf8");
    const sourceFile = ts.createSourceFile(
      filePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    function visit(node: ts.Node): void {
      if (
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression)
      ) {
        const namespace =
          ID_OBJECT_TO_NAMESPACE[
            node.expression.text as keyof typeof ID_OBJECT_TO_NAMESPACE
          ];
        if (namespace) {
          const key = `${namespace}:${node.name.text}`;
          const usage = usageByKey.get(key);
          if (usage) {
            usage.references.add(relative);
            if (namespace === "TFLAG" && hasAncestorProperty(node, "tflagCooldown")) {
              gateCooldownTflags.add(key);
            }
            const access = accessKinds(node);
            if (access.direct) usage.directAccesses.add(relative);
            for (const kind of access.kinds) {
              if (kind === "producer") usage.producers.add(relative);
              if (kind === "consumer") usage.consumers.add(relative);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sourceFile);
  }

  // A declarative `tflagCooldown` names the field at its producer definition,
  // but the actual dynamic getTflag read is centralized in compile-gate.ts.
  // Preserve that cross-file edge so this audit does not mistake the gate ID
  // for a write-only TFLAG.
  const gateRuntime = "modernization/runtime/command/comf/compile-gate.ts";
  for (const key of gateCooldownTflags) {
    const usage = usageByKey.get(key);
    if (!usage) continue;
    usage.consumers.add(gateRuntime);
    usage.references.add(gateRuntime);
  }

  return [...usageByKey.values()]
    .map((usage) => ({
      ...usage.definition,
      producers: [...usage.producers].sort(),
      consumers: [...usage.consumers].sort(),
      references: [...usage.references].sort(),
      directAccesses: [...usage.directAccesses].sort(),
    }))
    .sort(
      (left, right) =>
        left.namespace.localeCompare(right.namespace) ||
        left.id - right.id ||
        left.name.localeCompare(right.name),
    );
}

export function renderStateFieldUsage(
  usage: readonly GeneratedStateFieldUsage[],
): string {
  return `/**
 * GENERATED by \`scripts/build-state-field-usage.ts\` - do not edit by hand.
 *
 * Production TypeScript references for the P1 state-machine field registry.
 */

import type {
  StateFieldLifecycle,
  StateFieldNamespace,
} from "./state-field-registry.js";

export interface GeneratedStateFieldUsage {
  readonly key: string;
  readonly namespace: StateFieldNamespace;
  readonly name: string;
  readonly id: number;
  readonly lifecycle: StateFieldLifecycle;
  readonly authority: string;
  readonly resetOwner: string;
  readonly producers: readonly string[];
  readonly consumers: readonly string[];
  readonly references: readonly string[];
  readonly directAccesses: readonly string[];
}

export const GENERATED_STATE_FIELD_USAGE = ${JSON.stringify(usage, null, 2)} as const satisfies readonly GeneratedStateFieldUsage[];
`;
}

async function main(): Promise<void> {
  const usage = await collectStateFieldUsage();
  const rendered = renderStateFieldUsage(usage);
  if (process.argv.includes("--check")) {
    const current = await fs.readFile(DEFAULT_OUTPUT, "utf8").catch(() => "");
    if (current !== rendered) {
      throw new Error(
        "state field usage artifact is stale; run build-state-field-usage",
      );
    }
    console.log(`validate-state-field-usage: ${usage.length} fields`);
    return;
  }
  await fs.writeFile(DEFAULT_OUTPUT, rendered, "utf8");
  console.log(
    `build-state-field-usage: ${usage.length} fields -> ${path.relative(process.cwd(), DEFAULT_OUTPUT)}`,
  );
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
