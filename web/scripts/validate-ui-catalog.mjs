import { readFileSync, statSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const catalogPath = "modernization/docs/UI-COMPONENT-CATALOG.json";
const kinds = new Set(["primitive", "component", "pattern", "resource", "tokens"]);
const modes = new Set(["immersive"]);
const errors = [];
const ids = new Set();

function check(condition, message) {
  if (!condition) errors.push(message);
}

function file(path, owner) {
  if (typeof path !== "string" || !path || path !== relative(root, resolve(root, path)).replaceAll("\\", "/")
    || path.split("/").includes("..")) {
    errors.push(`${owner}: invalid repository-relative path ${String(path)}`);
    return null;
  }
  const absolute = resolve(root, path);
  if (!statSync(absolute, { throwIfNoEntry: false })?.isFile()) {
    errors.push(`${owner}: missing file ${path}`);
    return null;
  }
  return absolute;
}

function exportedNames(path) {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, false);
  const names = new Set();
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement) && !statement.isExportEquals) names.add("default");
    if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const item of statement.exportClause.elements) names.add(item.name.text);
    }
    const flags = ts.getCombinedModifierFlags(statement);
    if (flags & ts.ModifierFlags.Default) names.add("default");
    if (!(flags & ts.ModifierFlags.Export)) continue;
    if (statement.name && ts.isIdentifier(statement.name)) names.add(statement.name.text);
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
      }
    }
  }
  return names;
}

const catalog = JSON.parse(readFileSync(resolve(root, catalogPath), "utf8"));
const entries = Array.isArray(catalog.entries) ? catalog.entries : [];
check(catalog.version === 1 && catalog.root === "repository", "Catalog version/root mismatch");
check(typeof catalog.policy === "string" && catalog.policy.trim(), "Catalog must state its reuse policy");
check(entries.length > 0, "Catalog must contain entries");
file(catalog.designSpec, "designSpec");

for (const entry of entries) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    errors.push("Entry must be an object");
    continue;
  }
  const { id } = entry;
  check(typeof id === "string" && /^[a-z][a-z0-9-]+$/.test(id), `Invalid ID ${id}`);
  check(!ids.has(id), `Duplicate ID ${id}`);
  ids.add(id);
  check(kinds.has(entry.kind), `${id}: unknown kind`);
  check(Array.isArray(entry.appliesTo) && entry.appliesTo.length &&
    entry.appliesTo.every(mode => modes.has(mode)), `${id}: unknown or missing mode`);
  for (const field of ["summary", "use"]) {
    check(typeof entry[field] === "string" && entry[field].trim(), `${id}: missing ${field}`);
  }
  for (const field of ["exports", "related", "tokens"]) {
    const values = entry[field];
    if (values !== undefined) {
      check(Array.isArray(values) && values.every(value => typeof value === "string"), `${id}: invalid ${field}`);
    }
  }
  const source = file(entry.source, id);
  if (Array.isArray(entry.related)) entry.related.forEach(path => file(path, id));
  if (source && Array.isArray(entry.exports) && entry.exports.length) {
    const names = exportedNames(source);
    for (const name of entry.exports) check(names.has(name), `${id}: ${entry.source} does not export ${name}`);
  }
  if (entry.kind === "tokens") {
    check(Array.isArray(entry.tokens) && entry.tokens.length > 0, `${id}: missing CSS tokens`);
    if (source && extname(source) === ".css") {
      const declarations = new Set([...readFileSync(source, "utf8").matchAll(/(--[\w-]+)\s*:/g)].map(match => match[1]));
      if (Array.isArray(entry.tokens)) {
        for (const token of entry.tokens) check(declarations.has(token), `${id}: missing CSS declaration ${token}`);
      }
    } else {
      errors.push(`${id}: token source must be CSS`);
    }
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`validate-ui-catalog: ${ids.size} entries verified`);
}
