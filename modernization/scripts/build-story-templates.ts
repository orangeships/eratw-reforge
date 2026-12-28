import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import {
  storyTemplateDocumentFromFavorite,
  validateStoryTemplateDocumentV2,
} from "../runtime/story/template-document.js";
import type { StoryTemplateFavoriteRequest } from "../runtime/story/types.js";

const repoRoot = resolve(process.cwd(), "..");
const sourceRoot = resolve(repoRoot, "modernization/scenes/story-templates");
const bundlePath = resolve(repoRoot, "web/app/game/story-templates.bundle.json");

function safeChild(root: string, child: string): string {
  const target = resolve(root, child);
  if (target !== root && !target.startsWith(`${root}${sep}`)) throw new Error("story template path escapes the source root");
  return target;
}

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function exportFavorite(inputPath: string, slug: string, title: string): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("story template slug must use lowercase letters, digits, and single hyphens");
  const favorite = JSON.parse(readFileSync(resolve(inputPath), "utf8")) as StoryTemplateFavoriteRequest;
  const document = storyTemplateDocumentFromFavorite(favorite, slug, title, new Date().toISOString());
  const diagnostics = validateStoryTemplateDocumentV2(document);
  if (diagnostics.length > 0) throw new Error(`favorite cannot be exported: ${diagnostics.join("; ")}`);
  const target = safeChild(sourceRoot, `${slug}/story.json`);
  if (existsSync(target)) throw new Error(`story template already exists: ${target}`);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`, "utf8");
  process.stdout.write(`exported ${target}\n`);
}

function readDocuments(): unknown[] {
  if (!existsSync(sourceRoot)) return [];
  return readdirSync(sourceRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((entry) => {
      const source = safeChild(sourceRoot, `${entry.name}/story.json`);
      if (!existsSync(source)) throw new Error(`story template directory is missing story.json: ${entry.name}`);
      const document = JSON.parse(readFileSync(source, "utf8")) as unknown;
      const diagnostics = validateStoryTemplateDocumentV2(document);
      if (diagnostics.length > 0) throw new Error(`${source}: ${diagnostics.join("; ")}`);
      return document;
    });
}

function buildBundle(check: boolean): void {
  const documents = readDocuments();
  const body = `${JSON.stringify({ version: 2, templates: documents }, null, 2)}\n`;
  if (check) {
    if (!existsSync(bundlePath) || readFileSync(bundlePath, "utf8") !== body) throw new Error("story template bundle is stale; run build-story-templates");
    process.stdout.write(`story template bundle valid (${documents.length} templates)\n`);
    return;
  }
  mkdirSync(dirname(bundlePath), { recursive: true });
  writeFileSync(bundlePath, body, "utf8");
  process.stdout.write(`built ${bundlePath} (${documents.length} templates)\n`);
}

const exportPath = argument("--export");
if (exportPath) {
  const slug = argument("--slug");
  const title = argument("--title");
  if (!slug || !title) throw new Error("--export requires --slug and --title");
  exportFavorite(exportPath, slug, title);
} else {
  buildBundle(process.argv.includes("--check"));
}
