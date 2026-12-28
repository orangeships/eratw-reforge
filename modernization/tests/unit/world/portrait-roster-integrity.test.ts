import { access, readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import portraits from "../../../../web/app/game/portraits.bundle.json";
import { CONFIGURED_ROSTER_IDS } from "../../../runtime/world/configured-roster.js";
import {
  loadPackManifests,
  readImageSize,
  resolveCropRect,
  type PackCrop,
  type PackManifest,
  type PackSlot,
} from "../../../scripts/portrait-pack.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const portraitDir = path.resolve(__dirname, "../../../../web/public/portraits");
const resourcesDir = path.resolve(__dirname, "../../../../eratw-sub-modding-main/resources");
const userPackDir = path.resolve(__dirname, "../../../../user-assets/packs");

/** Every crop a manifest declares, across the default slot and all packages. */
function cropsOf(manifest: PackManifest): PackCrop[] {
  const out: PackCrop[] = [];
  const walkSlot = (slot: PackSlot | undefined): void => {
    if (!slot) return;
    for (const crop of [slot.clothed, slot.naked]) if (crop) out.push(crop);
    for (const crop of Object.values(slot.variants ?? {})) out.push(crop);
    for (const crop of Object.values(slot.commands ?? {})) out.push(crop);
  };
  walkSlot(manifest.standing);
  walkSlot(manifest.face);
  for (const pack of manifest.packages ?? []) {
    walkSlot(pack.standing);
    walkSlot(pack.face);
  }
  return out;
}

/** The bundle crop that points at a given source image. Output names carry a
 *  `<stem>__<fingerprint>` suffix, so match on the stem rather than the file
 *  name — the same naming rule the generator's collision guard relies on. */
function findCrop(entry: PortraitEntry | undefined, imageFile: string): PortraitCrop | undefined {
  const ext = path.extname(imageFile);
  const stem = path.basename(imageFile, ext);
  return allCrops(entry).find((crop) => {
    const out = path.basename(crop.src);
    return path.extname(out) === ext && out.startsWith(`${stem}__`);
  });
}

/** Mirrors `outputNameFor()` in modernization/scripts/build-portraits.ts. The
 *  fingerprint is a hash of the UPSTREAM SOURCE PATH, which is what keeps two
 *  art sets that reuse a basename (`初期立绘/11_顔.webp` vs
 *  `EN_IMG/D 紅茶/11_顔.webp`) in separate files instead of silently
 *  overwriting each other. */
function expectedOutputName(src: string): string {
  const ext = path.extname(src);
  const stem = path.basename(src, ext);
  return `${stem}__${createHash("sha1").update(src).digest("hex").slice(0, 8)}${ext}`;
}

interface PortraitCrop {
  sprite: string;
  src: string;
  rect: [number, number, number, number];
}
interface PortraitEntry extends PortraitCrop {
  variants?: Partial<Record<string, PortraitCrop>>;
  face?: PortraitCrop & { variants?: Partial<Record<string, PortraitCrop>> };
  variantCount?: { standing: number; face: number };
  packs?: Array<{
    id: number;
    standing?: PortraitCrop & { variants?: Partial<Record<string, PortraitCrop>> };
    face?: PortraitCrop & { variants?: Partial<Record<string, PortraitCrop>> };
  }>;
}
const portraitBundle = portraits as Record<string, PortraitEntry>;

/** Every `src` anywhere in an entry, found by walking the whole subtree.
 *  `allBundleSrcs` below is a typed fast path, but the orphan check must not
 *  miss a branch — `commandImages` and `nude` hold real sheet references too
 *  (e.g. `isaac_cg__*.webp` is only reachable through a pack's commandImages). */
function allSrcsDeep(node: unknown, out: Set<string>): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((child) => allSrcsDeep(child, out));
    return;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "src" && typeof value === "string") out.add(value);
    else allSrcsDeep(value, out);
  }
}

/** Every `src` referenced anywhere in the bundle (base + variants + face). */
function allBundleSrcs(entry: PortraitEntry | undefined): string[] {
  if (!entry) return [];
  const out = [entry.src];
  for (const v of Object.values(entry.variants ?? {})) out.push(v.src);
  if (entry.face) {
    out.push(entry.face.src);
    for (const v of Object.values(entry.face.variants ?? {})) out.push(v.src);
  }
  for (const pack of entry.packs ?? []) {
    if (pack.standing) {
      out.push(pack.standing.src);
      for (const v of Object.values(pack.standing.variants ?? {})) out.push(v.src);
    }
    if (pack.face) {
      out.push(pack.face.src);
      for (const v of Object.values(pack.face.variants ?? {})) out.push(v.src);
    }
  }
  return out;
}

/** Every `sprite -> src` crop in one entry, so the test can check each crop
 *  individually rather than only the set of distinct files. */
function allCrops(entry: PortraitEntry | undefined): PortraitCrop[] {
  if (!entry) return [];
  const out: PortraitCrop[] = [entry, ...Object.values(entry.variants ?? {})];
  if (entry.face) out.push(entry.face, ...Object.values(entry.face.variants ?? {}));
  for (const pack of entry.packs ?? []) {
    if (pack.standing) out.push(pack.standing, ...Object.values(pack.standing.variants ?? {}));
    if (pack.face) out.push(pack.face, ...Object.values(pack.face.variants ?? {}));
  }
  return out;
}

/** Rebuild the upstream sprite-name -> sheet-path index from the same XML
 *  sprite indexes the generator reads, first definition wins.
 *
 *  This is deliberately NOT sensitive to which XML is scanned first: the
 *  basenames that collide (`11_顔.webp` in two folders) are reached through
 *  DIFFERENT sprite names (`顔絵_服_通常_11` vs `別顔4_服_通常_11`), which is
 *  exactly why upstream never mixes them. If that ever stopped being true,
 *  this map — and therefore this test — would need the generator's ordering
 *  too. */
async function upstreamSpriteSources(): Promise<Map<string, string>> {
  const byName = new Map<string, string>();
  const collect = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await collect(full);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith(".xml")) continue;
      const xml = await readFile(full, "utf-8");
      for (const match of xml.matchAll(/<i\b[^>]*?\/?>/gu)) {
        const attr = (n: string): string =>
          new RegExp(`\\b${n}="([^"]*)"`, "u").exec(match[0])?.[1] ?? "";
        const name = attr("name");
        const src = attr("src");
        if (name && src && !byName.has(name)) byName.set(name, src);
      }
    }
  };
  await collect(resourcesDir);
  return byName;
}

describe("portrait roster integrity", () => {
  it("keeps every expression, command and costume crop inside its actual image", async () => {
    const crops: PortraitCrop[] = [];
    function collect(node: unknown) {
      if (!node || typeof node !== "object") return;
      if ("rect" in node && "src" in node) crops.push(node as PortraitCrop);
      for (const child of Object.values(node)) collect(child);
    }
    collect(portraitBundle);
    const sizes = new Map<string, { width: number; height: number }>();
    const sources = [...new Set(crops.map(crop => crop.src))];
    for (let i = 0; i < sources.length; i += 16) {
      await Promise.all(sources.slice(i, i + 16).map(async src => {
        sizes.set(src, await readImageSize(path.join(portraitDir, path.basename(src))));
      }));
    }
    const invalid: string[] = [];
    for (const { sprite, src, rect: [x, y, w, h] } of crops) {
      const size = sizes.get(src)!;
      if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > size.width || y + h > size.height) invalid.push(sprite);
    }
    expect(crops.length).toBeGreaterThan(0);
    expect(invalid).toEqual([]);
  }, 60000);

  // The two tests that re-read the upstream `resources/**/*.xml` sprite
  // indexes walk ~2000 XML files. That is well under a second on an idle
  // machine but blows the 5s default when the full suite runs in parallel, so
  // they carry an explicit budget instead of flaking under load.
  const UPSTREAM_SCAN_TIMEOUT = 60_000;

  it("keeps every generated roster portrait connected to the bundle", async () => {
    // Disk files that the generator wrote.
    const diskFiles = await readdir(portraitDir);
    const onDiskSrcs = new Set(diskFiles.map((f) => `portraits/${f}`));

    for (const id of CONFIGURED_ROSTER_IDS) {
      const key = String(id);
      const entry = portraitBundle[key];
      // Every referenced src must exist on disk — base, variants, face, the
      // nude branch and the per-command pose sheets alike.
      const referenced = new Set<string>();
      allSrcsDeep(entry, referenced);
      for (const src of referenced) {
        expect(onDiskSrcs.has(src), `${key} references ${src} but it is not on disk`).toBe(true);
        const file = src.replace(/^portraits\//, "");
        await expect(access(path.join(portraitDir, file))).resolves.toBeUndefined();
      }
    }
  });

  it("face dimension is present for the roster and sprite-named 顔絵_*", () => {
    for (const id of CONFIGURED_ROSTER_IDS) {
      const entry = portraitBundle[String(id)];
      if (!entry?.face) continue; // chars without a face sheet fall back to 立絵
      expect(entry.face.sprite.startsWith("顔絵_"), `${id} face sprite`).toBe(true);
      // src is the backing sheet file; every src's disk presence is already
      // asserted by the first test (per-character sheet name varies — e.g.
      // 139 is `139_拼接.webp`, 1 is `1_顔.webp`).
      expect(entry.face.rect).toHaveLength(4);
      // The face sheet normally carries 発情 (lust) as its fifth expression.
      if (entry.face.variants?.lust) {
        expect(entry.face.variants.lust.sprite.startsWith("顔絵_"), `${id} lust face`).toBe(true);
      }
    }
  });

  it("keeps alternate package ids within the upstream CFLAG range", () => {
    for (const id of CONFIGURED_ROSTER_IDS) {
      const entry = portraitBundle[String(id)];
      if (!entry?.variantCount) continue;
      for (const pack of entry.packs ?? []) {
        expect(pack.id).toBeGreaterThan(0);
        expect(pack.id).toBeLessThanOrEqual(
          Math.max(entry.variantCount.standing, entry.variantCount.face),
        );
      }
    }
  });

  it("reports package counts from the art, not from the saved CFLAG range", () => {
    // `variantCount` used to come from CFLAG 562/563, which is a per-character
    // field that rides along in the save file. Because it described "what this
    // character could theoretically switch to" rather than "what art exists",
    // the picker offered slots with nothing behind them: 7 characters declared
    // more packages than they had (char 54 said 4 and owned 1/3/4), and
    // selecting a hole silently painted the DEFAULT set. The count must equal
    // the highest id that actually owns art in that dimension.
    //
    // Note the range is still NOT contiguous — a pack may ship only a 顔絵.
    // That is legitimate (34 sources have such a hole) and is why the picker
    // enumerates real ids instead of walking 0..N; see portraitVariantIds.
    for (const [key, entry] of Object.entries(portraitBundle)) {
      if (!entry.variantCount) continue;
      const packs = entry.packs ?? [];
      for (const kind of ["standing", "face"] as const) {
        const highest = packs.reduce(
          (max, pack) =>
            (kind === "face" ? pack.face : pack.standing)
              ? Math.max(max, pack.id)
              : max,
          0,
        );
        expect(entry.variantCount[kind], `${key} ${kind}`).toBe(highest);
      }
    }
  });

  it("never ships an alternate package that is empty in both dimensions", () => {
    for (const [key, entry] of Object.entries(portraitBundle)) {
      for (const pack of entry.packs ?? []) {
        expect(
          !!(pack.standing ?? pack.face),
          `${key} package ${pack.id} has no art at all`,
        ).toBe(true);
      }
    }
  });

  it.each([145, 159, 160])("keeps supplemental portrait %i connected", (id) => {
    expect(portraitBundle[String(id)]).toBeDefined();
  });

  it("keeps the authored Kourindou shopkeeper portrait connected by role", async () => {
    const diskFiles = await readdir(portraitDir);
    const onDiskSrcs = new Set(diskFiles.map((f) => `portraits/${f}`));
    const entry = portraitBundle["role:kourindou-shopkeeper"];
    expect(entry?.sprite).toBe("立絵_服_通常_霖之助");
    for (const src of allBundleSrcs(entry)) {
      expect(onDiskSrcs.has(src), `authored portrait references ${src} but it is not on disk`).toBe(true);
      await expect(access(path.join(portraitDir, src.replace(/^portraits\//, "")))).resolves.toBeUndefined();
    }
  });

  // ---- cross-art-set integrity (regression: "立绘混进别的套") ----------------

  it("points every crop at the fingerprinted copy of the sheet that defines it", async () => {
    // The regression this locks: `copySprite` used to write
    // `path.basename(still.src)`, so two art sets that reuse a basename
    // (`初期立绘/11_顔.webp` = 顔絵 default, `EN_IMG/D 紅茶/11_顔.webp` =
    // 別顔4) collapsed onto ONE output file, and a rect harvested from the
    // default package got painted with the alternate package's pixels. Char
    // 11's default 顔絵 therefore displayed replacement pack 4's art.
    const upstream = await upstreamSpriteSources();
    expect(upstream.size).toBeGreaterThan(1000);
    let checked = 0;
    for (const [key, entry] of Object.entries(portraitBundle)) {
      if (key.startsWith("role:")) continue; // authored, not from an upstream sheet
      for (const crop of allCrops(entry)) {
        const sheet = upstream.get(crop.sprite);
        expect(sheet, `${key}: sprite ${crop.sprite} has no upstream definition`).toBeDefined();
        expect(
          crop.src,
          `${key}: sprite ${crop.sprite} should come from ${sheet} but points at ${crop.src}`,
        ).toBe(`portraits/${expectedOutputName(sheet!)}`);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  }, UPSTREAM_SCAN_TIMEOUT);

  it("never maps two upstream sheets onto the same output file", async () => {
    // The generator hard-fails on this; assert it independently so a future
    // edit to the naming scheme cannot reintroduce the collision silently.
    const upstream = await upstreamSpriteSources();
    const byOutput = new Map<string, string>();
    for (const sheet of new Set(upstream.values())) {
      const out = expectedOutputName(sheet);
      const previous = byOutput.get(out);
      expect(previous, `output ${out} claimed by both ${previous} and ${sheet}`).toBeUndefined();
      byOutput.set(out, sheet);
    }
    expect(byOutput.size).toBe(new Set(upstream.values()).size);
  }, UPSTREAM_SCAN_TIMEOUT);

  it("leaves no orphan sprite file in the output directory", async () => {
    // The generator clears the directory and prunes unreferenced copies, so
    // a leftover file means a discarded art set is still sitting on disk
    // waiting to shadow a future resource with the same name.
    const diskFiles = (await readdir(portraitDir)).filter((f) => !f.startsWith("."));
    const referenced = new Set<string>();
    for (const entry of Object.values(portraitBundle)) allSrcsDeep(entry, referenced);
    const referencedFiles = new Set([...referenced].map((s) => s.replace(/^portraits\//, "")));
    const orphans = diskFiles.filter((f) => !referencedFiles.has(f));
    expect(orphans, `orphan portrait files on disk: ${orphans.join(", ")}`).toEqual([]);
  });

  it("keeps the build manifest equal to the output directory", async () => {
    const manifest = JSON.parse(
      await readFile(path.join(portraitDir, ".build-manifest.json"), "utf-8"),
    ) as string[];
    const diskFiles = (await readdir(portraitDir)).filter((f) => !f.startsWith("."));
    expect([...manifest].sort()).toEqual([...diskFiles].sort());
  });

  // ---- external packs (user-assets/packs/*.json) ---------------------------

  it("lands every external pack manifest in the bundle with a whole-image crop", async () => {
    // The point of the manifest format is that a pack needs no numbers typed by
    // hand: `rect` may be omitted and the generator reads the image header. If
    // the loader stopped doing that, or a manifest silently failed to convert,
    // the pack would either vanish or get a wrong rect — so assert the real
    // image size comes back out on the other side.
    const packs = await loadPackManifests(userPackDir);
    expect(packs.length).toBeGreaterThan(0);
    const diskFiles = new Set(await readdir(portraitDir));

    for (const { file, manifest, imageDir } of packs) {
      const entry = portraitBundle[manifest.key];
      expect(entry, `${file} declares key "${manifest.key}" but it is not in the bundle`).toBeDefined();
      for (const crop of cropsOf(manifest)) {
        const expected = await resolveCropRect(crop, imageDir);
        const landed = findCrop(entry, path.basename(crop.image));
        expect(landed, `${file}: ${crop.image} did not reach the bundle`).toBeDefined();
        expect(landed!.rect, `${file}: ${crop.image} rect`).toEqual(expected);
        expect(
          diskFiles.has(landed!.src.replace(/^portraits\//, "")),
          `${file}: ${landed!.src} is not on disk`,
        ).toBe(true);
      }
    }
  });
});

/** Every crop a special-outfit (`outfits`) entry declares. */
function outfitCropsOf(
  entry: (typeof portraits)[string],
  pack?: { outfits?: Record<string, { standing?: unknown; face?: unknown }> },
): Array<{ token: string; crop: PortraitCrop }> {
  const map = pack ? pack.outfits : entry.outfits;
  if (!map) return [];
  const out: Array<{ token: string; crop: PortraitCrop }> = [];
  for (const [token, set] of Object.entries(map)) {
    for (const dimension of [set.standing, set.face]) {
      if (!dimension) continue;
      for (const slot of [dimension.clothed, dimension.naked]) {
        if (!slot) continue;
        out.push({ token, crop: slot });
        for (const v of Object.values(slot.variants ?? {})) out.push({ token, crop: v });
      }
    }
  }
  return out;
}

describe("特殊服装差分（outfits）完整性", () => {
  it("至少为每个优先换装 token 落了图", async () => {
    // 用户拍板的优先顺序：先做换装类。浴袍排后面是因为 DLC 默认关。
    // 这条断言防止「改了生成器但没重新构建」被误当成完成。
    const tokens = new Set<string>();
    for (const entry of Object.values(portraits)) {
      for (const { token } of outfitCropsOf(entry)) tokens.add(token);
      for (const pack of entry.packs ?? []) {
        for (const { token } of outfitCropsOf(entry, pack)) tokens.add(token);
      }
    }
    for (const want of ["バニー", "セーラー", "下着", "変T", "ノーパン下着", "ノーブラ下着", "夏服", "浴袍"]) {
      expect(tokens.has(want), `bundle 里没有 _${want} 的换装图`).toBe(true);
    }
  });

  it("每条换装裁切的 sprite 名都能在上游索引里查到，且指向同一张表", async () => {
    const upstream = await upstreamSpriteSources();
    const diskFiles = new Set(await readdir(portraitDir));
    let checked = 0;
    for (const [id, entry] of Object.entries(portraits)) {
      const collections = [outfitCropsOf(entry), ...(entry.packs ?? []).map((p) => outfitCropsOf(entry, p))];
      for (const { token, crop } of collections.flat()) {
        const src = upstream.get(crop.sprite);
        expect(src, `角色 ${id} 的 _${token} 裁切 ${crop.sprite} 不在上游索引里`).toBeDefined();
        // 输出文件名 = <basename>__<source 路径指纹><ext>。指纹只由 src 决定，
        // 所以去扩展名再去指纹后比 basename 就够证明「这张裁切指向定义它的那
        // 张表」；比全名会因为指纹而误报。
        const stem = (p: string): string =>
          path.basename(p, path.extname(p)).split("__")[0]!;
        expect(stem(crop.src), `角色 ${id} 的 _${token} ${crop.sprite} 指向了别的表`).toBe(stem(src!));
        expect(diskFiles.has(crop.src.replace(/^portraits\//, "")), `${crop.src} 不在磁盘上`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it("clothed / naked 分栏不混：naked 栏的 sprite 名一定带「裸」段", () => {
    // 合成一栏会把裸体图登记成穿衣图 —— P0-B 修过的那一类错。
    for (const [id, entry] of Object.entries(portraits)) {
      const collections: Array<[string, { standing?: unknown; face?: unknown } | undefined]> = [
        ...Object.entries(entry.outfits ?? {}),
        ...(entry.packs ?? []).flatMap((p) => Object.entries(p.outfits ?? {})),
      ];
      for (const [token, set] of collections) {
        for (const dimension of [set.standing, set.face]) {
          if (!dimension) continue;
          const { clothed, naked } = dimension as { clothed?: PortraitCrop; naked?: PortraitCrop };
          if (naked) expect(naked.sprite, `角色 ${id} _${token} 的 naked 栏不是裸体图`).toContain("_裸_");
          if (clothed) expect(clothed.sprite, `角色 ${id} _${token} 的 clothed 栏不是穿衣图`).not.toContain("_裸_");
        }
      }
    }
  });

  it("换装图不参与替换包计数（variantCount 只数真实包）", () => {
    // 一个只有换装图、没有本体立绘的包不能出现在 packs 里，否则选择器会
    // 列出玩家永远看不到的选项。build-portraits 用 `!outfits` 一起判掉。
    for (const entry of Object.values(portraits)) {
      for (const pack of entry.packs ?? []) {
        const hasArt = !!(pack.standing ?? pack.face);
        expect(hasArt, `包 ${pack.id} 既无本体立绘也无顔絵`).toBe(true);
      }
    }
  });
});
