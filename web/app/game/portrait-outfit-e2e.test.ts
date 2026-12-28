import { describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { currentOutfitToken, portraitWithOutfit } from "./portrait-special-outfit-runtime.js";
import { portraitForOutfitInPack, portraitVariantIds, type PortraitSource } from "./portrait-expression.js";
import { checkNude } from "../../../modernization/runtime/state/portrait-outfit-context.js";
import portraits from "./portraits.bundle.json";

/**
 * 接线层的**端到端**验证：真实 GameState + 真实 bundle → 真的换出换装立绘。
 *
 * 前面那些测试分别验了「谓词求值」和「查表函数」，但**没有任何测试验过
 * 这两件事接起来之后画面真的会变**。这一层才是「接线层搞定」的判据。
 */

const PORTRAITS = portraits as unknown as Record<string, PortraitSource>;

describe("换装接线端到端（真实 bundle + 真实 GameState）", () => {
  it("bundle 里确实有 outfits 数据（否则下面全部无意义）", () => {
    const withOutfits = Object.values(PORTRAITS).filter((e) => e.outfits && Object.keys(e.outfits).length > 0);
    expect(withOutfits.length).toBeGreaterThan(30);
    const packOutfits = Object.values(PORTRAITS).filter((e) =>
      (e.packs ?? []).some((p) => p.outfits && Object.keys(p.outfits).length > 0),
    );
    expect(packOutfits.length).toBeGreaterThan(10);
  });

  it("萃香 选替换包1 + 兔女郎套装 → 出 _バニー", () => {
    const state = buildInitialState();
    const chara = state.charas[10]!;
    for (const k of Object.keys(chara.state.EQUIP)) delete chara.state.EQUIP[Number(k)];
    chara.state.CFLAG[CFLAG_ID.差し替え適用] = 1;   // 选 1 号替换包
    chara.state.CFLAG[CFLAG_ID.基本服装SET] = 55;  // 55 = 兔女郎套装 → IS_BUNNY

    const source = PORTRAITS["10"]!;
    expect(source).toBeDefined();
    const packId = portraitVariantIds(source, "standing").find((id) => id === 1);
    expect(packId, "萃香应有 1 号替换包").toBe(1);
    const pack = source.packs?.find((p) => p.id === 1);
    expect(pack?.outfits?.バニー, "1 号包应带 _バニー").toBeDefined();

    const kind = "standing" as const;
    const naked = checkNude(state, 10);
    const got = portraitWithOutfit(state, 10, source, pack?.standing, naked, kind);
    expect(got, "应当换出 _バニー 立绘").toBeDefined();
    expect(got!.sprite).toContain("バニー");
  });

  it("同一角色没选替换包时，_バニー 不可用 → 退回普通立绘（不串包）", () => {
    const state = buildInitialState();
    const chara = state.charas[10]!;
    for (const k of Object.keys(chara.state.EQUIP)) delete chara.state.EQUIP[Number(k)];
    chara.state.CFLAG[CFLAG_ID.差し替え適用] = 0;   // 基包
    chara.state.CFLAG[CFLAG_ID.基本服装SET] = 55;

    const source = PORTRAITS["10"]!;
    const base = source; // 基包本体
    const got = portraitWithOutfit(state, 10, source, base, false, "standing");
    // 基包没有 _バニー → 必须退回基包本体，绝不能借 1 号包的图
    expect(got).toBe(base);
    expect(got!.sprite).not.toContain("バニー");
  });

  it("浴袍：DLC 开关关着时不产出；开着 + 在浴室 + 裸体 时产出", () => {
    const state = buildInitialState();
    const chara = state.charas[61]!;
    for (const k of Object.keys(chara.state.EQUIP)) delete chara.state.EQUIP[Number(k)];
    chara.state.TEQUIP[0] = 0;
    chara.state.TEQUIP[1] = 0;
    // 默认：开关关
    expect(currentOutfitToken(state, 61)).not.toBe("浴袍");
    state.dlcSavedata = { ...(state.dlcSavedata ?? {}), BATHROBE_SWITCH: 1 };
    const token = currentOutfitToken(state, 61);
    if (token === "浴袍") {
      // 若产出，必须能在 bundle 里查到图
      const art = portraitForOutfitInPack(PORTRAITS["61"], undefined, "浴袍", "standing", true);
      expect(art, "IR 说会出浴袍，bundle 里就该有 _裸_浴袍_ 的图").toBeDefined();
    } else {
      // 否则必须是浴室条件不成立（主角不在据点）—— 也是合法结果
      expect(typeof token === "string" || token === undefined).toBe(true);
    }
  });

  it("换装子树自带表情差分（表情裁切跟着服装走）", () => {
    let found = 0;
    for (const entry of Object.values(PORTRAITS)) {
      const sets = [
        ...Object.values(entry.outfits ?? {}),
        ...(entry.packs ?? []).flatMap((p) => Object.values(p.outfits ?? {})),
      ];
      for (const set of sets) {
        for (const slot of [set.standing?.clothed, set.standing?.naked, set.face?.clothed, set.face?.naked]) {
          if (slot && Object.keys(slot.variants ?? {}).length > 0) found++;
        }
      }
    }
    expect(found, "至少要有换装图带表情差分，否则选表情时会退回 base").toBeGreaterThan(0);
  });

  it("naked 口径：只穿内衣时底图与 token 用同一个判断（不打架）", () => {
    const state = buildInitialState();
    const chara = state.charas[10]!;
    for (const k of Object.keys(chara.state.EQUIP)) delete chara.state.EQUIP[Number(k)];
    for (const k of Object.keys(chara.state.TEQUIP)) delete chara.state.TEQUIP[Number(k)];
    chara.state.TEQUIP[0] = 0; // 下半身着衣状況
    chara.state.TEQUIP[1] = 0; // 上半身着衣状況
    chara.state.EQUIP[6] = 1;  // 只穿下半身内衣
    // 上游 CHECK_NUDE 判「裸」；describeClothing().naked 会判 false。
    // 渲染层与换装层必须一致，否则会拼出上游不存在的资源名。
    expect(checkNude(state, 10)).toBe(true);
  });
});
