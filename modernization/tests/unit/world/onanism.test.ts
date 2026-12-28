/**
 * `@ONANISM` (AFTERTRA.ERB:853-1139) — nightly masturbation settlement.
 * All expected numbers hand-computed from the ERB (see per-test notes).
 */

import { describe, it, expect } from "vitest";
import {
  runOnanism,
  onanismThreshold,
  accrueNightlyFrustration,
} from "../../../runtime/world/onanism.js";
import { juelUpSpecial, juelOf } from "../../../runtime/state/juel.js";
import {
  ABL_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  PALAM_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import type { Rng } from "../../../runtime/command/rng.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { finishPlayerSleep } from "../../../runtime/command/handlers/sleep.js";
import { createRng } from "../../../runtime/command/rng.js";

function makeChara(charaNum: number, name = `角色${charaNum}`): CharaSlot {
  return {
    charaNum,
    callName: name,
    location: "人間之里:長屋前",
    homeLocation: "人間之里:長屋前",
    state: emptyCharaSlotState(),
  };
}

function makeState(npcs: CharaSlot[]): GameState {
  const charas: Record<number, CharaSlot> = {};
  for (const c of npcs) charas[c.charaNum] = c;
  return {
    time: { tickValue: 1440 + 480, dayIndex: 1, hourOfDay: 8, date: 2, season: 1 },
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:居間",
      homeLocation: "神社:居間",
      state: emptyCharaSlotState(),
    },
    charas,
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

/** Scripted rng — pops `values` per int() call (missing → 0). */
function scriptedRng(values: number[]): Rng {
  const queue = [...values];
  return {
    int: (max: number) => {
      const v = queue.shift() ?? 0;
      return v % max;
    },
    pick: <T,>(arr: readonly T[]): T => arr[0]!,
    shuffle: <T,>(arr: readonly T[]): T[] => [...arr],
  } as unknown as Rng;
}

const NOW = () => 1_700_000_000_000;

describe("onanismThreshold (AFTERTRA.ERB:878-879)", () => {
  it("clean chara → 750", () => {
    expect(onanismThreshold(emptyCharaSlotState())).toBe(750);
  });
  it("trait term clamps to 500 BEFORE the 自慰狂 −300", () => {
    const st = emptyCharaSlotState();
    st.TALENT[TALENT_ID.自慰しやすい] = 1; // -200
    st.TALENT[TALENT_ID.快感応答] = 1; // -100
    st.TALENT[TALENT_ID.自己愛] = 1; // -100 → 350 → clamp 500
    st.TALENT[TALENT_ID.自慰狂] = 1; // -300 after clamp
    expect(onanismThreshold(st)).toBe(200);
  });
  it("自制心 raises it (750+200=950); negative 自己愛 adds +100", () => {
    const st = emptyCharaSlotState();
    st.TALENT[TALENT_ID.自制心] = 1;
    expect(onanismThreshold(st)).toBe(950);
    st.TALENT[TALENT_ID.自己愛] = -1; // -100*(-1) = +100 → 1050 → clamp 999
    expect(onanismThreshold(st)).toBe(999);
  });
});

describe("runOnanism — basic branch (type 1) settlement", () => {
  it("clean chara at 900 积攒度: text, EXP+1, 快Ｃ+5 / 恥情+10 / 欲情+5, 积攒度/4", () => {
    const c = makeChara(1, "霊夢");
    c.state.CFLAG[CFLAG_ID.溜まってる度] = 900; // > 750 threshold
    const state = makeState([c]);
    // Branch chain: no 既成事實 bit → no fantasy roll; master not at her
    // home → no overheard; 精液中毒 0 → skip; 無知 0 → skip; 自慰中毒 0 →
    // t5/t6 conditions false WITHOUT consuming rng. Basic branch rolls
    // int(5) → scripted 3 → the "躁动的…" line.
    const events = runOnanism(state, { now: NOW, rng: scriptedRng([3]) });
    const texts = events.map((e) => (e.kind === "NARRATION" ? e.text : ""));
    expect(texts[0]).toBe("躁动的霊夢温柔的用手指爱抚着私处、爱液缓缓流出…♡");
    // EXP:自慰経験 += 自慰中毒*2+1 = 1 (AFTERTRA.ERB:1072).
    expect(c.state.EXP[EXP_ID.自慰経験]).toBe(1);
    expect(texts).toContain("自慰经验＋1（霊夢）");
    // 快Ｃ: demand lvl0=1 → ×10/(5+0)=2 → ×(1+0)/(1+0)=2 → 感度 mult
    // ×(2+0)/2=2 → rise = max(trunc(2*5/100), 5) = 5.
    expect(juelOf(c.state, PALAM_ID.快Ｃ)).toBe(5);
    expect(texts).toContain("快Ｃ之珠 ＋5（霊夢）");
    // 恥情 via 自慰中毒 demand: Ｃ感覚(0) ≤ 自慰中毒+1 gate → -2 →
    // rise = max(trunc(-2*10/100), 10) = 10 (PERCENTAGE floor, ×2 倍率).
    expect(juelOf(c.state, PALAM_ID.恥情)).toBe(10);
    // 欲情 via 欲望 demand lvl0 = 1 → rise = max(0, 5) = 5.
    expect(juelOf(c.state, PALAM_ID.欲情)).toBe(5);
    // 快Ｖ/Ａ/Ｂ not granted (no 追加 flags on the basic branch).
    expect(juelOf(c.state, PALAM_ID.快Ｖ)).toBe(0);
    // 积攒度 /= 4 → 225; nightly accrual is zeroed by 自慰タイプ.
    expect(c.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(225);
  });
});

describe("runOnanism — オナバレ / fantasy / 無知 branches", () => {
  it("オナバレ: embarrassed line, no settlement, quartered accrual", () => {
    const c = makeChara(2, "魔理沙");
    c.state.CFLAG[CFLAG_ID.溜まってる度] = 900;
    c.state.CFLAG[CFLAG_ID.オナバレ] = 1;
    const state = makeState([c]);
    const events = runOnanism(state, { now: NOW, rng: scriptedRng([]) });
    expect(events.some((e) => e.kind === "NARRATION" && e.text.includes("把脸埋在了枕头里面"))).toBe(true);
    expect(c.state.EXP[EXP_ID.自慰経験]).toBeUndefined();
    // Accrual: 欲望0 → base 10 → オナバレ /4 (trait chain) → 2 → 902.
    expect(c.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(902);
  });

  it("type-7 fantasy: +100 积攒度, 翌日来訪 set, no EXP/jewels, accrual skipped", () => {
    const c = makeChara(3, "阿求");
    c.state.CFLAG[CFLAG_ID.溜まってる度] = 800;
    c.state.CFLAG[CFLAG_ID.既成事實] = 2; // 合意_诶嘿嘿 bit
    c.state.TALENT[TALENT_ID.思慕] = 1; // tier 1 → int(7)
    const state = makeState([c]);
    const events = runOnanism(state, { now: NOW, rng: scriptedRng([0]) }); // roll 0 → hits
    expect(events.some((e) => e.kind === "NARRATION" && e.text.includes("吮吸着手指睡着了"))).toBe(true);
    expect(c.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(900); // 800+100, accrual skipped
    expect(c.state.CFLAG[CFLAG_ID.翌日来訪]).toBe(1); // not 神社在住
    expect(c.state.EXP[EXP_ID.自慰経験]).toBeUndefined();
    expect(juelOf(c.state, PALAM_ID.快Ｃ)).toBe(0);
  });

  it("無知 top rung loses 無知 unless FLAG:無知自動喪失禁止", () => {
    const c = makeChara(4, "小鈴");
    c.state.CFLAG[CFLAG_ID.溜まってる度] = 900;
    c.state.TALENT[TALENT_ID.無知] = 1;
    c.state.EXP[EXP_ID.自慰経験] = 130; // progress 130 ≥ 120-0
    const state = makeState([c]);
    runOnanism(state, { now: NOW, rng: scriptedRng([]) });
    expect(c.state.TALENT[TALENT_ID.無知]).toBe(0);

    const c2 = makeChara(5, "慧音");
    c2.state.CFLAG[CFLAG_ID.溜まってる度] = 900;
    c2.state.TALENT[TALENT_ID.無知] = 1;
    c2.state.EXP[EXP_ID.自慰経験] = 130;
    const state2 = makeState([c2]);
    state2.flagStore[FLAG_ID.無知自動喪失禁止] = 1;
    const events2 = runOnanism(state2, { now: NOW, rng: scriptedRng([]) });
    expect(c2.state.TALENT[TALENT_ID.無知]).toBe(1); // kept
    // Falls through to the 80-rung line instead.
    expect(events2.some((e) => e.kind === "NARRATION" && e.text.includes("埋头自慰中"))).toBe(true);
  });

  it("overheard branch (type 2) when master sleeps in the chara's home room", () => {
    const c = makeChara(6, "留琴");
    c.homeLocation = "神社:居間";
    c.state.CFLAG[CFLAG_ID.溜まってる度] = 900;
    const state = makeState([c]); // master.location = 神社:居間
    const events = runOnanism(state, { now: NOW, rng: scriptedRng([]) });
    expect(
      events.some((e) => e.kind === "NARRATION" && e.text.includes("听到了一些动静而睁开了眼睛")),
    ).toBe(true);
    // Type 2 still settles EXP/jewels (only type 7 skips).
    expect(c.state.EXP[EXP_ID.自慰経験]).toBe(1);
  });

  it("出禁 chara is skipped entirely", () => {
    const c = makeChara(7);
    c.state.CFLAG[CFLAG_ID.溜まってる度] = 900;
    c.state.CFLAG[CFLAG_ID.出禁] = 2;
    const state = makeState([c]);
    const events = runOnanism(state, { now: NOW, rng: scriptedRng([]) });
    expect(events).toHaveLength(0);
    expect(c.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(900); // no accrual either
  });
});

describe("accrueNightlyFrustration (AFTERTRA.ERB:1104-1138)", () => {
  it("欲望 4 → base 20; no diminish under 100", () => {
    const c = makeChara(1);
    c.state.ABL[ABL_ID.欲望] = 4;
    c.state.CFLAG[CFLAG_ID.溜まってる度] = 100;
    expect(accrueNightlyFrustration(c, false)).toBe(20);
    expect(c.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(120);
  });

  it("中毒 terms + >100 diminishing bracket: 80+70+30=180 → 140", () => {
    const c = makeChara(1);
    c.state.ABL[ABL_ID.欲望] = 20; // >15 → 80
    c.state.ABL[ABL_ID.自慰中毒] = 10; // +70
    c.state.ABL[ABL_ID.膣射中毒] = 5; // +15
    c.state.ABL[ABL_ID.肛射中毒] = 5; // +15
    expect(accrueNightlyFrustration(c, false)).toBe(140); // (180-100)/2+100
  });

  it("今天有否见面 halves; 妊娠 /5; masturbated zeroes", () => {
    const c = makeChara(1);
    c.state.ABL[ABL_ID.欲望] = 4;
    c.state.TCVAR[182] = 1; // 今天有否见面
    expect(accrueNightlyFrustration(c, false)).toBe(10);
    const c2 = makeChara(2);
    c2.state.ABL[ABL_ID.欲望] = 4;
    c2.state.TALENT[TALENT_ID.妊娠] = 1;
    // trait chain: 妊娠 /4 → 5; then tail 妊娠 /5 → 1.
    expect(accrueNightlyFrustration(c2, false)).toBe(1);
    const c3 = makeChara(3);
    c3.state.ABL[ABL_ID.欲望] = 4;
    expect(accrueNightlyFrustration(c3, true)).toBe(0);
  });

  it("clamps at MAX_积攒度 = 1000", () => {
    const c = makeChara(1);
    c.state.ABL[ABL_ID.欲望] = 20;
    c.state.CFLAG[CFLAG_ID.溜まってる度] = 990;
    accrueNightlyFrustration(c, false);
    expect(c.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(1000);
  });
});

describe("juelUpSpecial demand corrections", () => {
  it("Ｃ感度=1 sense multiplier ×3/2 on the demand", () => {
    const st = emptyCharaSlotState();
    st.ABL[ABL_ID.Ｃ感覚] = 3; // base 5000
    st.EXP[EXP_ID.Ｃ経験] = 200; // GETEXPLV(200,8): thresholds 1,4,20,50,200 → level 5
    st.EXP[EXP_ID.Ｃ絶頂経験] = 4; // level 2
    st.TALENT[TALENT_ID.Ｃ感度] = 1;
    // demand = 5000 → ×10/(5+5) = 5000 → ×(1+3)/(1+2) = trunc(20000/3)=6666
    // sense ×(2+1)/2 → trunc(6666*3/2) = 9999
    // rise at 5% = max(trunc(9999*5/100), 5) = 499.
    const { rise } = juelUpSpecial(st, false, PALAM_ID.快Ｃ, ABL_ID.Ｃ感覚, 5);
    expect(rise).toBe(499);
    expect(juelOf(st, PALAM_ID.快Ｃ)).toBe(499);
  });

  it("自慰中毒 demand: gates pass → 恥情 row × discounts", () => {
    const st = emptyCharaSlotState();
    st.ABL[ABL_ID.自慰中毒] = 2;
    st.ABL[ABL_ID.Ｃ感覚] = 5; // > 2+1 gate ok
    st.ABL[ABL_ID.露出癖] = 5; // > 2+1 gate ok
    st.TALENT[TALENT_ID.容易中毒] = 1; // ×0.5
    // 恥情 row lvl2 = 5000 → ×0.5 = 2500 → rise 10% = 250.
    const { rise } = juelUpSpecial(st, false, PALAM_ID.恥情, ABL_ID.自慰中毒, 10);
    expect(rise).toBe(250);
  });
});

describe("finishPlayerSleep integration — nightReport stream includes ONANISM", () => {
  it("stores the returned stream on state.nightReport with the 自慰 narration", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.time.tickValue = 1300;
    state.time.dayIndex = 0;
    state.sleepSession = { startedAtTick: 1300, requestedWakeMinute: 480, forced: false };
    const c = makeChara(1, "霊夢");
    c.state.CFLAG[CFLAG_ID.溜まってる度] = 900;
    state.charas[1] = c;

    const events = finishPlayerSleep(state, NOW, undefined, createRng(42));
    const report = state.nightReport ?? [];
    const onanismLines = report.filter(
      (e) => e.kind === "NARRATION" && /自慰|私处|蜜裂/.test(e.text),
    );
    expect(onanismLines.length).toBeGreaterThan(0);
    expect(events.some((e) => e.kind === "NARRATION" && e.text.startsWith("睡了 "))).toBe(true);
    // Settlement really ran: EXP granted + 积攒度 collapsed to ≤ 250.
    expect(c.state.EXP[EXP_ID.自慰経験]).toBe(1);
    expect(c.state.CFLAG[CFLAG_ID.溜まってる度]).toBeLessThanOrEqual(250);
  });
});
