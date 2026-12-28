/**
 * Phase 7.5 (§3E) — `sekuhara.ts` pure helpers (the セクハラ族 shared skeleton).
 *
 * Pins the hand-verified primitives `COMF310 尻を撫でる` (and its 317/318/332
 * 換皮 siblings) reuse:
 *   - `getSuccessRate`  — `@GET_SUCCESS_RATE` non-DLC core (COMMON_J.ERB:1).
 *   - `kojoForcedFailure` — `@KOJO_FORCED_FAILURE` CASE 0 (COMF310.ERB:156).
 *   - `hitoke`          — `@HITOKE(1)` 同室 arm (押し倒され.ERB:566).
 *   - `applySekuharaTier` — the `TFLAG:193` ×table (COMF310.ERB:85-107).
 *
 * Every expected number is hand-computed from the ERB.
 */

import { describe, it, expect } from "vitest";
import {
  getSuccessRate,
  kojoForcedFailure,
  hitoke,
  applySekuharaTier,
} from "../../../runtime/state/sekuhara.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import {
  ABL_ID,
  CFLAG_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";

/** Build a CharaSlot with the given ABL/TALENT/CFLAG/PALAM overrides. */
function slot(
  overrides: {
    abl?: Partial<Record<number, number>>;
    talent?: Partial<Record<number, number>>;
    cflag?: Partial<Record<number, number>>;
    palam?: Partial<Record<number, number>>;
  } = {},
) {
  const state = emptyCharaSlotState();
  for (const [k, v] of Object.entries(overrides.abl ?? {}))
    state.ABL[Number(k)] = v!;
  for (const [k, v] of Object.entries(overrides.talent ?? {}))
    state.TALENT[Number(k)] = v!;
  for (const [k, v] of Object.entries(overrides.cflag ?? {}))
    state.CFLAG[Number(k)] = v!;
  for (const [k, v] of Object.entries(overrides.palam ?? {}))
    state.PALAM[Number(k)] = v!;
  return { charaNum: 1, location: "神社:境内", state };
}

const masterSlot = slot();

describe("state/sekuhara — getSuccessRate (@GET_SUCCESS_RATE core)", () => {
  it("base = MIN(親密,10)*5 (line 11)", () => {
    expect(getSuccessRate(slot({ abl: { [ABL_ID.親密]: 3 } }), masterSlot)).toBe(15);
  });

  it("caps 親密 contribution at 10 (MIN(親密,10)*5)", () => {
    expect(getSuccessRate(slot({ abl: { [ABL_ID.親密]: 20 } }), masterSlot)).toBe(50);
  });

  it("恋慕 +40 (line 80)", () => {
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, talent: { [TALENT_ID.恋慕]: 1 } }),
        masterSlot,
      ),
    ).toBe(55);
  });

  it("思慕 +20 (line 77; 愛欲 deferred)", () => {
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, talent: { [TALENT_ID.思慕]: 1 } }),
        masterSlot,
      ),
    ).toBe(35);
  });

  it("好感度 term = MIN(好感度/200, 50) (line 72)", () => {
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, cflag: { [CFLAG_ID.好感度]: 1000 } }),
        masterSlot,
      ),
    ).toBe(20); // 15 + 5
  });

  it("信頼度 term = MIN(信頼度/20, 50) (line 74)", () => {
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, cflag: { [CFLAG_ID.信頼度]: 400 } }),
        masterSlot,
      ),
    ).toBe(35); // 15 + 20
  });

  it("恭順 PALAM level *3 (line 13; PALAMLV=[0,100,500,3000,…])", () => {
    // 600 ≥ 500 (lv2) < 3000 (lv3) → level 2 → +6.
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, palam: { [PALAM_ID.恭順]: 600 } }),
        masterSlot,
      ),
    ).toBe(21); // 15 + 6
  });

  it("胆量>0 → -5 (line 18)", () => {
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, talent: { [TALENT_ID.胆量]: 1 } }),
        masterSlot,
      ),
    ).toBe(10);
  });

  it("自尊心>0 → -15; <0 → +5 (lines 22-26)", () => {
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, talent: { [TALENT_ID.自尊心]: 1 } }),
        masterSlot,
      ),
    ).toBe(0); // 15 - 15 = 0 (floor)
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, talent: { [TALENT_ID.自尊心]: -1 } }),
        masterSlot,
      ),
    ).toBe(20); // 15 + 5
  });

  it("心情 *15 (line 43)", () => {
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, talent: { [TALENT_ID.心情]: 2 } }),
        masterSlot,
      ),
    ).toBe(45); // 15 + 30
  });

  it("地位差 (master - chara)/500 (line 82)", () => {
    const t = slot({ abl: { [ABL_ID.親密]: 3 }, cflag: { [CFLAG_ID.地位]: 0 } });
    const m = { ...masterSlot, state: { ...masterSlot.state, CFLAG: { [CFLAG_ID.地位]: 3000 } } };
    expect(getSuccessRate(t, m)).toBe(21); // 15 + trunc(3000/500)=6
  });

  it("抵抗 → -10 (line 34)", () => {
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 3 }, talent: { [TALENT_ID.抵抗]: 1 } }),
        masterSlot,
      ),
    ).toBe(5);
  });

  it("floors at 0 (line 84-85)", () => {
    expect(
      getSuccessRate(
        slot({ abl: { [ABL_ID.親密]: 0 }, talent: { [TALENT_ID.胆量]: 1, [TALENT_ID.自尊心]: 1, [TALENT_ID.抵抗]: 1 } }),
        masterSlot,
      ),
    ).toBe(0);
  });
});

describe("state/sekuhara — kojoForcedFailure (CASE 0)", () => {
  it("roll <= 9 → 大成功 (3)", () => {
    expect(kojoForcedFailure(0, 93)).toBe(3);
    expect(kojoForcedFailure(9, 93)).toBe(3);
  });

  it("roll >= failThreshold → 失敗 (1)", () => {
    expect(kojoForcedFailure(93, 93)).toBe(1);
    expect(kojoForcedFailure(109, 109)).toBe(1);
  });

  it("else → 成功 (2)", () => {
    expect(kojoForcedFailure(10, 93)).toBe(2);
    expect(kojoForcedFailure(92, 93)).toBe(2);
  });
});

describe("state/sekuhara — hitoke (同室 multi-target arm)", () => {
  it("false with only master + 1 NPC co-present (trial slice)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:境内";
    state.charas[1] = { charaNum: 1, location: "神社:境内", state: emptyCharaSlotState() };
    expect(hitoke(state)).toBe(false);
  });

  it("true when >= 2 NPCs co-present with master", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:境内";
    state.charas[1] = { charaNum: 1, location: "神社:境内", state: emptyCharaSlotState() };
    state.charas[2] = { charaNum: 2, location: "神社:境内", state: emptyCharaSlotState() };
    expect(hitoke(state)).toBe(true);
  });

  it("false when NPCs are elsewhere", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:境内";
    state.charas[1] = { charaNum: 1, location: "人間之里:中央広場", state: emptyCharaSlotState() };
    state.charas[2] = { charaNum: 2, location: "人間之里:中央広場", state: emptyCharaSlotState() };
    expect(hitoke(state)).toBe(false);
  });
});

describe("state/sekuhara — applySekuharaTier (TFLAG:193 ×table, ERB 85-107)", () => {
  const IDS = {
    歓楽: SOURCE_ID.歓楽,
    情愛: SOURCE_ID.情愛,
    受動: SOURCE_ID.受動,
    欲情: SOURCE_ID.欲情,
    反感: SOURCE_ID.反感,
  };

  function baseSources() {
    return {
      [SOURCE_ID.歓楽]: 100,
      [SOURCE_ID.情愛]: 100,
      [SOURCE_ID.露出]: 200,
      [SOURCE_ID.反感]: 500,
      [SOURCE_ID.欲情]: 100,
      [SOURCE_ID.受動]: 100,
    };
  }

  it("tier 1 (失敗): 歓楽×.10 / 情愛×.50 / 受動×.50 / 欲情×.50 / 反感×1.50", () => {
    const s = baseSources();
    applySekuharaTier(s, 1, IDS);
    expect(s[SOURCE_ID.歓楽]).toBe(10);
    expect(s[SOURCE_ID.情愛]).toBe(50);
    expect(s[SOURCE_ID.受動]).toBe(50);
    expect(s[SOURCE_ID.欲情]).toBe(50);
    expect(s[SOURCE_ID.反感]).toBe(750);
    expect(s[SOURCE_ID.露出]).toBe(200); // not tier-scaled
  });

  it("tier 2 (成功): good sources ×1.0, 反感 UNCHANGED (no line)", () => {
    const s = baseSources();
    applySekuharaTier(s, 2, IDS);
    expect(s[SOURCE_ID.歓楽]).toBe(100);
    expect(s[SOURCE_ID.情愛]).toBe(100);
    expect(s[SOURCE_ID.受動]).toBe(100);
    expect(s[SOURCE_ID.欲情]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(500);
  });

  it("tier 3 (大成功): good sources ×1.5, 反感 UNCHANGED", () => {
    const s = baseSources();
    applySekuharaTier(s, 3, IDS);
    expect(s[SOURCE_ID.歓楽]).toBe(150);
    expect(s[SOURCE_ID.情愛]).toBe(150);
    expect(s[SOURCE_ID.受動]).toBe(150);
    expect(s[SOURCE_ID.欲情]).toBe(150);
    expect(s[SOURCE_ID.反感]).toBe(500);
  });

  it("tier 4 (恋慕 override else-arm): good sources ×2.0, 反感×0.75", () => {
    const s = baseSources();
    applySekuharaTier(s, 4, IDS);
    expect(s[SOURCE_ID.歓楽]).toBe(200);
    expect(s[SOURCE_ID.情愛]).toBe(200);
    expect(s[SOURCE_ID.受動]).toBe(200);
    expect(s[SOURCE_ID.欲情]).toBe(200);
    expect(s[SOURCE_ID.反感]).toBe(375); // trunc(500*0.75)
  });
});
