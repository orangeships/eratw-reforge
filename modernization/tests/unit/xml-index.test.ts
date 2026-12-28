import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAllXml } from "../../importer/xml/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const xmlProjectRoot = path.resolve(
  __dirname,
  "../../fixtures/inputs/xml-project",
);

describe("xml/index loadAllXml", () => {
  it("returns a bundle with resources and pluginDicts", async () => {
    const bundle = await loadAllXml(xmlProjectRoot);
    expect(bundle.resources.fileCount).toBe(1);
    expect(bundle.pluginDicts.dicts.length).toBe(2); // bbas_dataset + tw_taste_chs
  });

  it("stamps projectRoot on both manifests", async () => {
    const bundle = await loadAllXml(xmlProjectRoot);
    expect(bundle.resources.projectRoot).toBe(xmlProjectRoot);
    expect(bundle.pluginDicts.projectRoot).toBe(xmlProjectRoot);
  });

  it("resources.resourcesDir points to the project's resources/ dir", async () => {
    const bundle = await loadAllXml(xmlProjectRoot);
    expect(bundle.resources.resourcesDir).toBe(
      path.join(xmlProjectRoot, "resources"),
    );
  });
});
