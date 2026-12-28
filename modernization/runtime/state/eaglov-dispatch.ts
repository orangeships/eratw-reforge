/**
 * EagloV 角色分派表（上游 `SPECIAL_BASE_IMAGE_{N}` / `SPECIAL_EFFECT_IMAGE_{N}`
 * 中**未被注释**的生效定义）。
 *
 * 每一项 = `CFLAG:{N}:差し替え適用 == packId` 时改用 EagloV 立绘。
 * 23/25/51/98/99/139 的 BASE 定义在 `ERB/魔改内容/GRAPH系_ImgChara.ERB`（EagloV
 * 文件里的同名定义被注释掉了），其余在 `ERB/ステータス表示関連/EagloV/EagloV_ImgChara.ERB`。
 *
 * `version: "EagloV2"` 的只有 72 八意永琳 —— 它只影响**下着体差分的合成顺序**
 * （`EagloV2_BUILD_下着体差分`），不影响 sprite 命名（`@EagloV_Version{N}` 全仓库
 * 无定义，`Version` 恒为空串）。
 *
 * 手工维护，来源：上游两文件的生效定义逐条核对（行号见各条注释）。
 */

export interface EagloVDispatchEntry {
  /** `CFLAG:{N}:差し替え適用` 的触发值。 */
  packId: number;
  version: "EagloV" | "EagloV2";
}

export const EAGLOV_DISPATCH: Readonly<Record<number, EagloVDispatchEntry>> = {
  1: { packId: 5, version: "EagloV" }, // EagloV_ImgChara.ERB:2-12
  11: { packId: 3, version: "EagloV" }, // :90-100
  17: { packId: 4, version: "EagloV" }, // :134-144
  22: { packId: 2, version: "EagloV" }, // :261-271
  23: { packId: 5, version: "EagloV" }, // BASE: GRAPH系_ImgChara.ERB:932-938；EFFECT: EagloV:305-309
  25: { packId: 3, version: "EagloV" }, // BASE: GRAPH系:177-183；EFFECT: EagloV:393-397
  26: { packId: 5, version: "EagloV" }, // :413-423
  28: { packId: 2, version: "EagloV" }, // :463-473
  30: { packId: 4, version: "EagloV" }, // :1396-1406（图在 resources/HIDENORI/）
  31: { packId: 3, version: "EagloV" }, // :568-578
  32: { packId: 2, version: "EagloV" }, // :610-620
  33: { packId: 3, version: "EagloV" }, // :636-646
  49: { packId: 3, version: "EagloV" }, // :682-692
  51: { packId: 4, version: "EagloV" }, // BASE: GRAPH系:323-329；EFFECT: EagloV:813-817
  55: { packId: 3, version: "EagloV" }, // :870-880
  61: { packId: 2, version: "EagloV" }, // :915-925
  62: { packId: 1, version: "EagloV" }, // :938-948
  72: { packId: 1, version: "EagloV2" }, // :1019-1029
  98: { packId: 3, version: "EagloV" }, // BASE: GRAPH系:20-26；EFFECT: EagloV:1097-1101
  99: { packId: 1, version: "EagloV" }, // BASE: GRAPH系:28-34；EFFECT: EagloV:1247-1251
  124: { packId: 3, version: "EagloV" }, // :1268-1278（现代版角色表暂不含 124）
  130: { packId: 2, version: "EagloV" }, // :1310-1320
  139: { packId: 1, version: "EagloV" }, // BASE: GRAPH系:1015-1023；EFFECT: EagloV:1374-1378
};

export function eaglovDispatchOf(charaNum: number): EagloVDispatchEntry | undefined {
  return EAGLOV_DISPATCH[charaNum];
}

export function isEagloVChara(charaNum: number): boolean {
  return EAGLOV_DISPATCH[charaNum] !== undefined;
}
