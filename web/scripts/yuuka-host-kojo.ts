// Compile only the original routes used in the isolated player checks.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildCharaIndex } from "../../modernization/scripts/build-kojo-index.js";
import { parseKojoSource } from "../../modernization/runtime/kojo/source-parser.js";
import { decodeKojoFile } from "../../modernization/runtime/kojo/source-file.js";
import type { FuncLocation } from "../../modernization/runtime/kojo/types.js";

export async function yuukaHostKojo() {
  const root = resolve("../eratw-sub-modding-main");
  const manifest = JSON.parse(readFileSync(resolve("../modernization/out/kojos.json"), "utf8")) as {
    charas: Parameters<typeof buildCharaIndex>[1][];
  };
  const variants = await buildCharaIndex(root, manifest.charas.find(entry => entry.chara.charaNum === 68)!);
  const selected = variants.find(entry => entry.variantCode === "1")!;
  const source = (path: string) => decodeKojoFile(readFileSync(join(root, "ERB", "口上・メッセージ関連", path)));
  const parse = (loc: FuncLocation) => parseKojoSource(loc, 68, source(loc.filePath), {
    linkedSources: Object.fromEntries(Object.keys(loc.callLinks ?? {}).map(path => [path, source(path)])),
  });
  return {
    byCommand: {}, defaultVariantId: "0", variants: { "1": {
      byCommand: {
        300: parse(selected.commands["COM:300"]!),
        301: parse(selected.commands["COM:301"]!),
        302: parse(selected.commands["COM:302"]!),
      },
      bySpEvent: { 2: parse(selected.spEvents!["SP_EVENT:2"]!) },
      byMinigame: { DANMAKU: parse(selected.minigames!.DANMAKU!) },
      byEventArm: {
        1: parse(selected.events!["EVENT:1"]!),
        31: parse(selected.events!["EVENT:31"]!),
      },
    } },
  };
}
