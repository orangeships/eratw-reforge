import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSpritesDir } from "../../importer/xml/sprites.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const xmlProjectRoot = path.resolve(
  __dirname,
  "../../fixtures/inputs/xml-project",
);

describe("xml/sprites (R1)", () => {
  it("parses a single <sprites> file with <i> and <a><f/> entries", async () => {
    const manifest = await parseSpritesDir(path.join(xmlProjectRoot, "resources"));
    expect(manifest.fileCount).toBe(1);
    expect(manifest.entryCount).toBe(5);
    const file = manifest.files[0];
    expect(file.fileName).toBe("FASH绘/resources.xml");
    expect(file.folder).toBe("FASH绘");
    expect(file.kind).toBe("sprites");
    expect(file.entries).toHaveLength(5);
  });

  it("decodes a still sprite <i> into shape='i' with param as number[]", async () => {
    const manifest = await parseSpritesDir(path.join(xmlProjectRoot, "resources"));
    const still = manifest.files[0].entries[0];
    expect(still.shape).toBe("i");
    if (still.shape === "i") {
      expect(still.name).toBe("別立ち_服_通常_24");
      expect(still.src).toBe("FASH绘/24_別立ち.webp");
      expect(still.param).toEqual([0, 0, 656, 656]);
    }
  });

  it("decodes an animation <a><f/></a> into shape='a' with frames", async () => {
    const manifest = await parseSpritesDir(path.join(xmlProjectRoot, "resources"));
    const anime = manifest.files[0].entries.find((e) => e.shape === "a");
    expect(anime).toBeDefined();
    if (anime && anime.shape === "a") {
      expect(anime.name).toBe("立ち_アニメ_24");
      expect(anime.width).toBe(656);
      expect(anime.height).toBe(656);
      expect(anime.frames).toHaveLength(2);
      expect(anime.frames[0].src).toBe("FASH绘/24_別立ち.webp");
      expect(anime.frames[1].param).toEqual([656, 0, 656, 656]);
    }
  });

  it("tolerates empty param='' by producing []", async () => {
    const manifest = await parseSpritesDir(path.join(xmlProjectRoot, "resources"));
    const broken = manifest.files[0].entries.find((e) => e.name === "broken_param");
    expect(broken).toBeDefined();
    if (broken && broken.shape === "i") {
      expect(broken.param).toEqual([]);
    }
  });

  it("returns an empty manifest for a non-existent resources dir", async () => {
    const manifest = await parseSpritesDir(
      path.join(xmlProjectRoot, "no-such-dir"),
    );
    expect(manifest.fileCount).toBe(0);
    expect(manifest.entryCount).toBe(0);
    expect(manifest.files).toEqual([]);
  });
});
