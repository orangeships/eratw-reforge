import { describe, it, expect } from "vitest";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseKojos } from "../../importer/kojo/kojos.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const kojoDir = path.resolve(
  __dirname,
  "../../fixtures/inputs/erb-project/ERB/口上・メッセージ関連",
);

describe("kojo/kojos (K1)", () => {
  it("returns one chara entry for the fixture (Reimu)", async () => {
    const m = await parseKojos(kojoDir);
    // Fixture has 2 chara dirs: "001 Reimu [霊夢]" + "159 先代".
    expect(m.charaCount).toBe(2);
    // Charas sorted by charaNum: 1 first, then null-or-159 next.
    expect(m.charas[0].chara.charaNum).toBe(1);
    expect(m.charas[0].chara.charaName).toBe("Reimu");
    expect(m.charas[0].chara.charaJpName).toBe("霊夢");
    expect(m.charas[0].chara.charaDirName).toBe("001 Reimu [霊夢]");
  });

  it("groups Reimu's M_KOJO files under 2 variants", async () => {
    const m = await parseKojos(kojoDir);
    const reimu = m.charas.find((c) => c.chara.charaName === "Reimu")!;
    expect(reimu.variants.length).toBe(2);
    const variantNames = reimu.variants.map((v) => v.name).sort();
    expect(variantNames).toEqual(["霊夢", "霊夢無個性版【別人修正】"]);
    // The alt variant has a variant code of "1" (from M_KOJO_K1_1_*.ERB).
    const alt = reimu.variants.find((v) => v.name === "霊夢無個性版【別人修正】")!;
    expect(alt.variantCode).toBe("1");
    expect(alt.fileCount).toBe(1);
    // The default variant has empty variant code.
    const def = reimu.variants.find((v) => v.name === "霊夢")!;
    expect(def.variantCode).toBe("");
    expect(def.fileCount).toBe(2);
  });

  it("parses 159 先代 as the K-prefix-broken orphan (charaNum null)", async () => {
    const m = await parseKojos(kojoDir);
    const sendai = m.charas.find((c) => c.chara.charaDirName === "159 先代")!;
    expect(sendai).toBeDefined();
    // 159 先代 dir name has no `[...]`, so charaJpName is null but the
    // dir name itself is well-formed and charaNum is parsed.
    expect(sendai.chara.charaNum).toBe(159);
    expect(sendai.chara.charaJpName).toBeNull();
    expect(sendai.chara.charaName).toBe("先代");
    // The single variant has no parsed variantCode (default for a no-variant dir).
    expect(sendai.variants.length).toBe(1);
    // The KX file is canonical, with charaNum + variantCode both null.
    const kx = sendai.files.find((f) => f.fileName === "M_KOJO_KX_自慰系(あなた)コマンド.ERB");
    expect(kx).toBeDefined();
    expect(kx!.charaNum).toBeNull();
    expect(kx!.variantCode).toBeNull();
    expect(kx!.isCanonical).toBe(true);
    expect(kx!.topic).toBe("自慰系(あなた)コマンド");
  });

  it("flags M_KOJO_K1[]_* (typo variant) as a regex-miss failure", async () => {
    const m = await parseKojos(kojoDir);
    const failure = m.failures.find((f) => f.relPath.includes("M_KOJO_K1[]_"));
    expect(failure).toBeDefined();
    expect(failure!.reason).toBe("regex-miss");
    // The file is still indexed (so the user can find it) but isCanonical=false.
    const allFiles = m.charas.flatMap((c) => c.files);
    const typo = allFiles.find((f) => f.fileName === "M_KOJO_K1[]_道具系コマンド.ERB");
    expect(typo).toBeDefined();
    expect(typo!.isCanonical).toBe(false);
  });

  it("counts @-funcs per file (line-by-line ^@ scan)", async () => {
    const m = await parseKojos(kojoDir);
    const reimu = m.charas.find((c) => c.chara.charaName === "Reimu")!;
    const eventFile = reimu.files.find((f) => f.fileName === "M_KOJO_K1_イベント.ERB")!;
    expect(eventFile.atFuncCount).toBe(2);
    const cmdFile = reimu.files.find((f) => f.fileName === "M_KOJO_K1_コマンド.ERB")!;
    expect(cmdFile.atFuncCount).toBe(3);
    const nestedTotal = m.charas.reduce(
      (manifestTotal, chara) =>
        manifestTotal + chara.files.reduce((charaTotal, file) => charaTotal + file.atFuncCount, 0),
      0,
    );
    expect(nestedTotal).toBe(7);
    expect(m.atLineTotal).toBe(nestedTotal);
    for (const chara of m.charas) {
      expect(chara.atFuncCountTotal).toBe(
        chara.files.reduce((total, file) => total + file.atFuncCount, 0),
      );
    }
  });

  it("includes free-form personal-kojo files in every @-func aggregate", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "eratw-kojo-manifest-"));
    const personalDir = path.join(root, "個人口上", "009 Test [Test]", "default");
    await fs.mkdir(personalDir, { recursive: true });
    await fs.writeFile(
      path.join(personalDir, "free-form-events.ERB"),
      "@M_KOJO_K9(ARG)\nRETURN 1\n@M_KOJO_EVENT_K9_1()\nRETURN 1\n",
      "utf-8",
    );

    try {
      const manifest = await parseKojos(root);
      const chara = manifest.charas[0];
      expect(chara.files).toHaveLength(1);
      expect(chara.files[0]).toMatchObject({ isCanonical: false, atFuncCount: 2 });
      expect(chara.atFuncCountTotal).toBe(2);
      expect(manifest.atLineTotal).toBe(2);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it("the kojoDir path is recorded verbatim in the manifest", async () => {
    const m = await parseKojos(kojoDir);
    expect(m.kojoDir).toBe(kojoDir);
    // projectRoot is filled in by loadAllKojo, not parseKojos.
    expect(m.projectRoot).toBe("");
  });
});
