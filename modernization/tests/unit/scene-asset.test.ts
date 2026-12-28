import { beforeAll, describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import {
  parseSceneAsset,
  loadAllScenes,
  indexScenesByLocation,
  extractUpstreamMapIntroduction,
  SCENE_INTRO_DIAGNOSTIC_PREFIX,
  type SceneAsset,
} from "../../runtime/scene/index.js";

const SCENES_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../scenes",
);

/** Minimal valid scene.json object for the pure-parse tests. */
function rawScene(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "shrine",
    location: "神社",
    displayName: "博麗神社",
    intro: "晨雾未散。",
    exits: [{ commandNo: 702, toLocation: "人間之里", label: "前往 人間之里" }],
    ...overrides,
  };
}

describe("parseSceneAsset (pure)", () => {
  it("turns location-echo placeholders into an explicit not-authored diagnostic", () => {
    const asset = parseSceneAsset(rawScene({ location: "地灵殿:恋私室", intro: "地灵殿:恋私室。" }));
    // The marker is deliberately Chinese now so a raw scene can never leak an
    // English placeholder into the UI (`runtime/scene/types.ts`); the legacy
    // English prefix is still recognised on read for old bundles.
    expect(asset.intro).toBe(`${SCENE_INTRO_DIAGNOSTIC_PREFIX}地灵殿:恋私室】`);
  });
  it("validates scene.json into a SceneAsset", () => {
    const asset = parseSceneAsset(rawScene());
    expect(asset.id).toBe("shrine");
    expect(asset.location).toBe("神社");
    expect(asset.displayName).toBe("博麗神社");
    expect(asset.intro).toBe("晨雾未散。");
    expect(asset.exits).toHaveLength(1);
  });

  it("keeps an explicit variant when present", () => {
    const asset = parseSceneAsset(rawScene({ variant: "night" }));
    expect(asset.variant).toBe("night");
  });

  it("carries an optional backgroundImage through unchanged", () => {
    const asset = parseSceneAsset(rawScene({ backgroundImage: "scenes/shrine-keidai.png" }));
    expect(asset.backgroundImage).toBe("scenes/shrine-keidai.png");
  });

  it("throws on an empty backgroundImage string", () => {
    expect(() => parseSceneAsset(rawScene({ backgroundImage: "" }))).toThrow(/backgroundImage/);
  });

  it("throws on a missing id", () => {
    const r = rawScene();
    delete r.id;
    expect(() => parseSceneAsset(r)).toThrow(/id/);
  });
  it("throws when exits is not an array", () => {
    expect(() => parseSceneAsset(rawScene({ exits: {} }))).toThrow(/exits.*array/);
  });

  it("throws on a non-integer exit commandNo", () => {
    expect(() =>
      parseSceneAsset(rawScene({ exits: [{ commandNo: 1.5, toLocation: "x", label: "y" }] })),
    ).toThrow(/commandNo must be an integer/);
  });

  it("throws when scene.json is not an object", () => {
    expect(() => parseSceneAsset([])).toThrow(/must be a JSON object/);
  });
});

describe("extractUpstreamMapIntroduction", () => {
  it("extracts enabled PRINTFORML lines and excludes comments, drafts, and dynamic arms", () => {
    const source = `@Map紹介_5\n; comment\nPRINTFORML first\n[SKIPSTART]\nPRINTFORML draft\n[SKIPEND]\nPRINTFORML \\@FLAG:x?dynamic#other\\@\nPRINTFORML second\n@NEXT`;
    expect(extractUpstreamMapIntroduction(source, 5)).toBe("first\nsecond");
  });
});

it("skips art-only directories but rejects an invalid scene manifest", async () => {
  const root = await fs.mkdtemp(path.join(tmpdir(), "scene-assets-"));
  const dir = path.join(root, "art");
  const file = path.join(dir, "scene.json");
  try {
    await fs.mkdir(dir);
    expect(await loadAllScenes(root)).toEqual([]);
    await fs.writeFile(file, "{", "utf8");
    await expect(loadAllScenes(root)).rejects.toThrow(/scene.json is not valid JSON/);
  } finally {
    await fs.rm(file, { force: true });
    await fs.rmdir(dir);
    await fs.rmdir(root);
  }
});

describe("loadAllScenes (real modernization/scenes)", () => {
  let scenes: SceneAsset[];

  beforeAll(async () => {
    scenes = await loadAllScenes(SCENES_ROOT);
  });

  it("loads exactly the player locations without turning drawing modules into map nodes", async () => {
    const bundle = JSON.parse(await fs.readFile(path.resolve(SCENES_ROOT, "../../web/app/game/scenes.bundle.json"), "utf8")) as SceneAsset[];
    const ids = scenes.map((s) => s.id);
    expect(ids).toEqual(bundle.map(s => s.id).sort());
    expect(ids.filter(id => id === "moon" || id.startsWith("moon-"))).toHaveLength(55);
    expect(ids).toContain("shrine");
    expect(ids).toContain("village");
    expect(ids).toContain("home");
    expect(ids).toContain("bamboo");
    expect(ids).toContain("lake");
    // Shrine rooms
    expect(ids).toContain("shrine-sando");
    expect(ids).toContain("shrine-keidai");
    expect(ids).toContain("shrine-kitchen");
  });

  it("every scene has a CJK displayName and intro", () => {
    for (const s of scenes) {
      expect(s.displayName.length).toBeGreaterThan(0);
      expect(s.intro.length).toBeGreaterThan(0);
      expect(s.intro).not.toBe(`${s.location}。`);
    }
  });

  it("the generated player bundle keeps missing room prose explicit instead of fabricating map prose", async () => {
    const repoRoot = path.resolve(SCENES_ROOT, "../..");
    const bundle = JSON.parse(await fs.readFile(path.join(repoRoot, "web/app/game/scenes.bundle.json"), "utf-8")) as SceneAsset[];
    expect(bundle).toHaveLength(552);
    expect(bundle.filter((scene) => scene.intro.includes("[not-authored:"))).toHaveLength(304);
    expect(bundle.filter((scene) => scene.intro === `${scene.location}。`)).toHaveLength(0);
    expect(bundle.find((scene) => scene.id === "forest-502-room")?.intro).toMatch(/\[not-authored:/);
    expect(bundle.find((scene) => scene.id === "sanchou-803-room")?.intro).toMatch(/\[not-authored:/);

  });

  it("keeps map-management introductions exact in their dedicated generated bundle", async () => {
    const repoRoot = path.resolve(SCENES_ROOT, "../..");
    const mapBundle = JSON.parse(
      await fs.readFile(path.join(repoRoot, "web/app/game/pre/map-introductions.bundle.json"), "utf-8"),
    ) as Record<string, string[]>;
    const mapParent = path.join(repoRoot, "eratw-sub-modding-main/ERB/MOVEMENTS/物件関連");
    const mapDirs = await fs.readdir(mapParent);
    expect(Object.keys(mapBundle).sort((a, b) => Number(a) - Number(b))).toEqual(
      Array.from({ length: 11 }, (_, mapId) => String(mapId)),
    );
    for (let mapId = 0; mapId <= 10; mapId++) {
      const prefix = String(mapId).padStart(2, "0");
      const mapDir = mapDirs.find((name) => name.startsWith(prefix));
      expect(mapDir).toBeDefined();
      const source = await fs.readFile(path.join(mapParent, mapDir!, `MAP_COMM_${prefix}.ERB`), "utf-8");
      expect(mapBundle[String(mapId)]).toEqual(extractUpstreamMapIntroduction(source, mapId).split("\n"));
    }
  });

  it("locations are unique and every exit points to a real location", () => {
    const byLocation = indexScenesByLocation(scenes); // throws on dup
    const knownLocations = new Set(Object.keys(byLocation));
    for (const s of scenes) {
      for (const exit of s.exits) {
        expect(knownLocations.has(exit.toLocation)).toBe(true);
        expect(exit.toLocation).not.toBe(s.location); // no self-exit
      }
    }
  });

  it("indexes the shrine scene by its 神社 location", () => {
    const byLocation = indexScenesByLocation(scenes);
    expect(byLocation["神社"].id).toBe("shrine");
  });
});

describe("indexScenesByLocation", () => {
  it("throws on a duplicate location", () => {
    const a = parseSceneAsset(rawScene({ id: "a" }));
    const b = parseSceneAsset(rawScene({ id: "b" }));
    expect(() => indexScenesByLocation([a, b])).toThrow(/duplicate scene location/);
  });
});
