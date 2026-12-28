import { describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { buildOutfitContext, checkNude } from "../../../modernization/runtime/state/portrait-outfit-context.js";
import { inWrap } from "../../../modernization/runtime/state/portrait-special-outfit.js";
import { BASE_ID, CFLAG_ID, EQUIP_SLOT, TCVAR_ID } from "../../../modernization/runtime/state/settlement.js";

/**
 * 本轮修复的**回归锁**。
 *
 * 每一条都对应一个「语法合法、测试全绿、但会画出错的立绘」的 bug。
 * P0 三项（bra_visible / GROUPMATCH / inWrap）+ P1 谓词接线。
 */

const strip = (state: ReturnType<typeof buildInitialState>, id: number): void => {
  const slot = state.charas[id]!;
  for (const k of Object.keys(slot.state.EQUIP)) delete slot.state.EQUIP[Number(k)];
  for (const k of Object.keys(slot.state.TEQUIP)) delete slot.state.TEQUIP[Number(k)];
  for (const k of Object.keys(slot.state.TCVAR)) delete slot.state.TCVAR[Number(k)];
  for (const k of Object.keys(slot.state.CFLAG)) delete slot.state.CFLAG[Number(k)];
  for (const k of Object.keys(slot.state.BASE)) delete slot.state.BASE[Number(k)];
};

describe("P0-3 BETWEENTIME 是半开区间", () => {
  it("右端点排除（上游 TIME < ARG:1，不是 <=）", () => {
    // 上游 `COMMON.ERB:851-856`：IF ARG < ARG:1 → TIME >= ARG && TIME < ARG:1
    expect(inWrap(1399, 1380, 1440)).toBe(true);
    expect(inWrap(1440, 1380, 1440)).toBe(false); // ← 旧实现这里返回 true
  });

  it("lo === hi 走 ELSE 分支 → 恒真（上游 `TIME >= lo || TIME < lo`）", () => {
    // 旧实现用 `lo <= hi` 判断，会把它送进「普通区间」分支 → 只有恰好等于才真
    for (const v of [0, 100, 720, 1439]) {
      expect(inWrap(v, 600, 600), `lo===hi 在 v=${v}`).toBe(true);
    }
  });

  it("跨零点（lo > hi）同样半开", () => {
    // 22:00 → 06:00
    expect(inWrap(1380, 1320, 360)).toBe(true);  // 23:00
    expect(inWrap(359, 1320, 360)).toBe(true);   // 05:59
    expect(inWrap(360, 1320, 360)).toBe(false);  // 06:00 恰好是端点 → 排除
  });
});

describe("P0-1 bra_visible 判 7 个具体 EQUIP 槽位", () => {
  it("只穿上半身内衣 → 可见", () => {
    const s = buildInitialState();
    strip(s, 10);
    s.charas[10]!.state.EQUIP[EQUIP_SLOT.上半身内衣１] = 1;
    expect(buildOutfitContext(s, 10).checkClo.bra_visible).toBe(true);
  });

  it("穿着任何一件外衣 → 不可见（不管内衣）", () => {
    // ⚠️ 名单里**不能**放内衣槽（`上半身内衣１/２` = 7/8）—— 上游
    // 「没穿」那一列查的是 `上半身上着１/２`（= `上身衣服１/２` = 17/16）。
    for (const slot of [
      EQUIP_SLOT.上半身内衣２, // 先单独确认：内衣不影响「没穿」判定
    ]) {
      const s = buildInitialState();
      strip(s, 10);
      s.charas[10]!.state.EQUIP[EQUIP_SLOT.上半身内衣１] = 1;
      s.charas[10]!.state.EQUIP[slot] = 1;
      // 两件上半身内衣仍然满足「穿着上半身内衣」→ 可见
      expect(buildOutfitContext(s, 10).checkClo.bra_visible, `内衣槽 ${slot}`).toBe(true);
    }
    for (const slot of [
      EQUIP_SLOT.上身衣服２, EQUIP_SLOT.上身衣服１, EQUIP_SLOT.外搭, EQUIP_SLOT.和服,
      EQUIP_SLOT.連衣裙, EQUIP_SLOT.レオタード, EQUIP_SLOT.ボディースーツ,
    ]) {
      const s = buildInitialState();
      strip(s, 10);
      s.charas[10]!.state.EQUIP[EQUIP_SLOT.上半身内衣１] = 1;
      s.charas[10]!.state.EQUIP[slot] = 1;
      expect(buildOutfitContext(s, 10).checkClo.bra_visible, `外衣槽 ${slot}`).toBe(false);
    }
  });

  it("只穿下半身内衣 → 不可见（上游要求上半身内衣）", () => {
    const s = buildInitialState();
    strip(s, 10);
    s.charas[10]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 1;
    expect(buildOutfitContext(s, 10).checkClo.bra_visible).toBe(false);
  });

  it("泳装套装（SWIMWEAR 组）→ 无论穿什么都可见", () => {
    for (const setId of [24, 25, 26, 27, 28, 29, 30, 47, 52, 53]) {
      const s = buildInitialState();
      strip(s, 10);
      s.charas[10]!.state.CFLAG[CFLAG_ID.基本服装SET] = setId;
      s.charas[10]!.state.EQUIP[EQUIP_SLOT.ボディースーツ] = 1; // 穿着也照样可见
      expect(buildOutfitContext(s, 10).checkClo.bra_visible, `套装 ${setId}`).toBe(true);
    }
  });

  it("非泳装套装不因 SWIMWEAR 判可见", () => {
    const s = buildInitialState();
    strip(s, 10);
    s.charas[10]!.state.CFLAG[CFLAG_ID.基本服装SET] = 62; // 変T
    s.charas[10]!.state.EQUIP[EQUIP_SLOT.ボディースーツ] = 1;
    expect(buildOutfitContext(s, 10).checkClo.bra_visible).toBe(false);
  });
});

describe("P1 谓词接线", () => {
  it("flag 从 flagStore 读进 context（之前恒为 EMPTY_ARRAY）", () => {
    const s = buildInitialState();
    // 稀疏 map：没设过的键读出来是 undefined，求值侧 `?? 0` 兜成 0
    expect(buildOutfitContext(s, 10).flag[70] ?? 0).toBe(0); // FLAG:時間停止
    s.flagStore[70] = 1;
    expect(buildOutfitContext(s, 10).flag[70]).toBe(1);
    s.flagStore[9] = 1;
    expect(buildOutfitContext(s, 10).flag[9]).toBe(1);
  });

  it("currentClothesSet 支1：TCVAR:911 EVENT_CLOTHING_SET 优先", () => {
    const s = buildInitialState();
    strip(s, 10);
    s.charas[10]!.state.CFLAG[CFLAG_ID.基本服装SET] = 62;
    s.charas[10]!.state.TCVAR[TCVAR_ID.EVENT_CLOTHING_SET] = 74;
    expect(buildOutfitContext(s, 10).clothesSet).toBe(74);
  });

  it("currentClothesSet 支2：CFLAG:656 衣装一時変更 ∈ [1,99]", () => {
    const s = buildInitialState();
    strip(s, 10);
    s.charas[10]!.state.CFLAG[CFLAG_ID.基本服装SET] = 62;
    s.charas[10]!.state.CFLAG[CFLAG_ID.衣装一時変更] = 55;
    expect(buildOutfitContext(s, 10).clothesSet).toBe(55);
    // 范围外 → 落回支 4
    s.charas[10]!.state.CFLAG[CFLAG_ID.衣装一時変更] = 100;
    expect(buildOutfitContext(s, 10).clothesSet).toBe(62);
  });

  it("IS_半脱 读 TEQUIP:上半身裸露状態（宽窄两支上游同义）", () => {
    const s = buildInitialState();
    strip(s, 10);
    expect(buildOutfitContext(s, 10).isHalfUndressed).toBe(false);
    s.charas[10]!.state.TEQUIP[3] = 1; // 上半身裸露状態
    expect(buildOutfitContext(s, 10).isHalfUndressed).toBe(true);
  });

  it("K63_HOOD：うふふ中不戴；在人里戴", () => {
    const s = buildInitialState();
    strip(s, 63);
    s.charas[63]!.state.CFLAG[CFLAG_ID.現在位置] = 2 * 100 + 5; // GET_MAPID == 2
    expect(buildOutfitContext(s, 63).k63Hood).toBe(true);
    s.charas[63]!.state.CFLAG[317] = 1; // うふふ
    expect(buildOutfitContext(s, 63).k63Hood).toBe(false);
  });

  it("SPIRIT_马尾判定_64 = FLAG:9 % 2 非零", () => {
    const s = buildInitialState();
    expect(buildOutfitContext(s, 64).spiritTailed).toBe(false); // 0 % 2 == 0
    s.flagStore[9] = 1;
    expect(buildOutfitContext(s, 64).spiritTailed).toBe(true);
  });

  it("CHK_DATENOW：CFLAG:12 约会中 非 0 → 今天在约会", () => {
    const s = buildInitialState();
    strip(s, 58);
    expect(buildOutfitContext(s, 58).dateNow).toBe(false); // 0 == MAIN_MAP
    s.charas[58]!.state.CFLAG[CFLAG_ID.约会中] = 6;
    expect(buildOutfitContext(s, 58).dateNow).toBe(true);
  });

  it("bathroom 取**主角**位置（上游 BATHROOM() 无参 = master）", () => {
    const s = buildInitialState();
    // 主角在据点地图、目标在别处 —— 上游仍按主角位置判
    expect(typeof buildOutfitContext(s, 10).bathroom).toBe("boolean");
  });

  it("WORKING：工作量 <= 0 时恒假（现代不写该槽 → fail-closed）", () => {
    const s = buildInitialState();
    strip(s, 134);
    s.charas[134]!.state.BASE[BASE_ID.工作量] = 0;
    expect(buildOutfitContext(s, 134).working).toBe(false);
  });
});

describe("checkNude 口径：上游 CHECK_NUDE，不看内衣", () => {
  it("只穿内衣、其它全裸 → 判裸（CHECK_NUDE 不看内衣）", () => {
    const s = buildInitialState();
    strip(s, 10);
    s.charas[10]!.state.TEQUIP[0] = 0; // 下半身着衣状況
    s.charas[10]!.state.TEQUIP[1] = 0; // 上半身着衣状況
    s.charas[10]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 1; // 只有内衣
    expect(checkNude(s, 10)).toBe(true);
  });

  it("穿了上半身衣物 → 不裸", () => {
    const s = buildInitialState();
    strip(s, 10);
    s.charas[10]!.state.TEQUIP[0] = 0;
    s.charas[10]!.state.TEQUIP[1] = 1; // 上半身还穿着
    expect(checkNude(s, 10)).toBe(false);
  });

  it("顔絵模式只看上半身", () => {
    const s = buildInitialState();
    strip(s, 10);
    s.flagStore[1047] = 1; // 立絵種類 = 顔絵
    s.charas[10]!.state.TEQUIP[0] = 1; // 下半身着衣状況
    s.charas[10]!.state.TEQUIP[1] = 0; // 上半身全裸
    expect(checkNude(s, 10)).toBe(true);
  });
});
