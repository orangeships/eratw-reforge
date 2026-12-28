/**
 * Phase 7 (Wave 1) — COMF364 豆まき (Setsubun bean-throwing). Multi-target
 * bespoke (loops all present NPCs; can't be a ComfDef).
 *
 * Three layers:
 *   1. **Pure plan** (`computeMamemakiPlan`): pins the per-chara
 *      `歓楽 = 1500 + 300*施虐属性` / `征服 = 500 + 200*施虐属性` formulas,
 *      the `count = 1 + N` aggregate, the master DOWNBASE drains, and the
 *      `苦痛` PALAM-level scaling branch — all hand-computed from
 *      `COMF364 豆まき.ERB` (utf-8-sig).
 *   2. **execCheck** (`@COM_ABLE364`): 時間停止 / no-target / sleeping-target
 *      gates, plus the double-deferred 節分+鬼族 block (live-unreachable).
 *   3. **handler**: pins master DOWNBASE / TIME / 信頼度管理 + that EACH
 *      eligible NPC is settled (its own 好感度 written by `applySourceCheck`),
 *      exercising the `presentNpcs` multi-target helper.
 */
import { describe, it, expect } from "vitest";
import {
  comf364HandlerEntry,
  computeMamemakiPlan,
} from "../../../../runtime/command/handlers/mamemaki.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag } from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

const TERAKOYA = "人間之里:寺子屋";
const KEINE = 67;
const AKYUU = 80;

function ctx(state: ReturnType<typeof buildEmptyGameState>, target: number): CommandContext {
  return { state, actor: 0, target, commandNo: 364, rng: zeroRng, now: () => 0 };
}

/** Master at 寺子屋 with known BASE; one awake NPC (the target) co-located. */
function buildOneNpcState(sade = 0, palamKutsuu = 0): ReturnType<typeof buildEmptyGameState> {
  const state = buildEmptyGameState();
  state.master.location = TERAKOYA;
  state.master.state.BASE[BASE_ID.体力] = 1000;
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.charas[KEINE] = {
    charaNum: KEINE,
    location: TERAKOYA,
    state: {
      ...emptyCharaSlotState(),
      ABL: { [ABL_ID.施虐属性]: sade },
      PALAM: { [PALAM_ID.苦痛]: palamKutsuu },
      TALENT: { [TALENT_ID.妖怪]: 2 },
    },
  };
  return state;
}

describe("COMF364 豆まき — computeMamemakiPlan (pure arithmetic)", () => {
  it("1 eligible chara, sade 0, 苦痛 lvl 0 → count 2, 歓楽 1500 / 征服 500, drains 400/500", () => {
    const plan = computeMamemakiPlan([{ charaNum: KEINE, sade: 0 }], 0);
    expect(plan.count).toBe(2); // 1 + 1 eligible
    expect(plan.perChara.get(KEINE)).toEqual({
      [SOURCE_ID.歓楽]: 1500,
      [SOURCE_ID.征服]: 500,
    });
    expect(plan.masterTairyokuDrain).toBe(400); // count*200
    expect(plan.masterKiryokuDrain).toBe(500); // n*50 + count*200 + 50 = 50+400+50
    // 苦痛 lvl 0 → mult 10 → count*1000*10/10 = 2000.
    expect(plan.kutsuu).toBe(2000);
    expect(plan.terror).toBe(4000); // count*2000
    expect(plan.hanken).toBe(1000); // count*500
  });

  it("施虐属性 2 → 歓楽 2100 / 征服 900 (1500+600 / 500+400)", () => {
    const plan = computeMamemakiPlan([{ charaNum: KEINE, sade: 2 }], 0);
    expect(plan.perChara.get(KEINE)).toEqual({
      [SOURCE_ID.歓楽]: 2100,
      [SOURCE_ID.征服]: 900,
    });
  });

  it("2 eligible charas → per-chara map keeps each one's own formula; count 3", () => {
    const plan = computeMamemakiPlan(
      [
        { charaNum: KEINE, sade: 2 },
        { charaNum: AKYUU, sade: 0 },
      ],
      0,
    );
    expect(plan.count).toBe(3);
    expect(plan.perChara.get(KEINE)).toEqual({ [SOURCE_ID.歓楽]: 2100, [SOURCE_ID.征服]: 900 });
    expect(plan.perChara.get(AKYUU)).toEqual({ [SOURCE_ID.歓楽]: 1500, [SOURCE_ID.征服]: 500 });
    expect(plan.masterTairyokuDrain).toBe(600); // 3*200
    expect(plan.masterKiryokuDrain).toBe(750); // 2*50 + 3*200 + 50
    expect(plan.kutsuu).toBe(3000); // 3*1000
    expect(plan.terror).toBe(6000);
    expect(plan.hanken).toBe(1500);
  });

  it("苦痛 PALAM lvl 2 (PALAM苦痛=500) → mult 15 → kutsuu = count*1000*15/10", () => {
    // PALAMLV = [0,100,500,3000,...] → 500 maps to lvl 2. mult=10+5*(2-1)=15.
    const plan = computeMamemakiPlan([{ charaNum: KEINE, sade: 0 }], 500);
    expect(plan.kutsuu).toBe(3000); // 2*1000*15/10 = 3000
  });

  it("苦痛 PALAM lvl 3 (PALAM苦痛=3000) → mult 20 → kutsuu = count*1000*20/10", () => {
    const plan = computeMamemakiPlan([{ charaNum: KEINE, sade: 0 }], 3000);
    expect(plan.kutsuu).toBe(4000); // 2*1000*20/10 = 4000
  });

  it("0 eligible charas → count 1, empty per-chara map, drains 200/250", () => {
    const plan = computeMamemakiPlan([], 0);
    expect(plan.count).toBe(1);
    expect(plan.perChara.size).toBe(0);
    expect(plan.masterTairyokuDrain).toBe(200); // 1*200
    expect(plan.masterKiryokuDrain).toBe(250); // 0*50 + 1*200 + 50
    expect(plan.kutsuu).toBe(1000);
  });
});

describe("COMF364 豆まき — execCheck (@COM_ABLE364 gates)", () => {
  it("blocks outside 節分", () => {
    expect(comf364HandlerEntry.execCheck!(ctx(buildOneNpcState(), KEINE))).toMatchObject({
      ok: false,
    });
  });

  it("opens on winter date 3 for a target with the 鬼 tribe", () => {
    const state = buildOneNpcState();
    state.time.season = 4;
    state.time.date = 3;
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.charas[KEINE]!.state.TALENT[TALENT_ID.妖怪] = 2;
    expect(comf364HandlerEntry.execCheck!(ctx(state, KEINE))).toEqual({ ok: true });
  });

  it("blocks a non-鬼 target even on 節分", () => {
    const state = buildOneNpcState();
    state.time.season = 4;
    state.time.date = 3;
    delete state.charas[KEINE]!.state.TALENT[TALENT_ID.妖怪];
    expect(comf364HandlerEntry.execCheck!(ctx(state, KEINE))).toMatchObject({ ok: false });
  });

  it("時間停止 (FLAG:70) → blocked", () => {
    const s = buildOneNpcState();
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf364HandlerEntry.execCheck!(ctx(s, KEINE))).toMatchObject({ ok: false });
  });

  it("no target chara → blocked", () => {
    const s = buildOneNpcState();
    delete s.charas[KEINE];
    expect(comf364HandlerEntry.execCheck!(ctx(s, KEINE))).toMatchObject({ ok: false });
  });

  it("target sleeping (CFLAG:睡眠) → blocked", () => {
    const s = buildOneNpcState();
    s.charas[KEINE]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(comf364HandlerEntry.execCheck!(ctx(s, KEINE))).toMatchObject({ ok: false });
  });
});

describe("COMF364 豆まき — handler (multi-target settlement)", () => {
  it("1 NPC (the target): master DOWNBASE 体力 400 / 気力 500, TIME+30, 信頼度管理 -1, NPC settled", () => {
    const state = buildOneNpcState(0, 0);
    const result = comf364HandlerEntry.handler(ctx(state, KEINE));

    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(600); // 1000 - 400
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(500); // 1000 - 500
    expect(result.state.time.tickValue).toBe(30); // TIME += 30
    expect(getTflag(result.state, TFLAG_ID.信頼度管理)).toBe(-1);
    // The single eligible NPC (== original target) was settled: its
    // 好感度 was written by applySourceCheck (merged 歓楽/征服/苦痛/恐怖/反感).
    expect(result.state.charas[KEINE]?.state.CFLAG[CFLAG_ID.好感度]).toEqual(expect.any(Number));
    // Input not mutated.
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(state.time.tickValue).toBe(0);
    expect(getTflag(state, TFLAG_ID.信頼度管理)).toBe(0);
  });

  it("2 NPCs: each settled independently (both 好感度 written); master DOWNBASE 600/750", () => {
    const state = buildOneNpcState(2, 0); // 慧音 sade 2, the target.
    // Add a second co-located NPC (阿求, sade 0).
    state.charas[AKYUU] = {
      charaNum: AKYUU,
      location: TERAKOYA,
      state: {
        ...emptyCharaSlotState(),
        ABL: { [ABL_ID.施虐属性]: 0 },
        TALENT: { [TALENT_ID.妖怪]: 2 },
      },
    };
    const result = comf364HandlerEntry.handler(ctx(state, KEINE));

    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(400); // 1000 - 600
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(250); // 1000 - 750
    expect(result.state.time.tickValue).toBe(30);
    // BOTH eligible NPCs were settled (each got its own 歓楽/征服 pass; the
    // original target 慧音 additionally got 苦痛/恐怖/反感 merged).
    expect(result.state.charas[KEINE]?.state.CFLAG[CFLAG_ID.好感度]).toEqual(expect.any(Number));
    expect(result.state.charas[AKYUU]?.state.CFLAG[CFLAG_ID.好感度]).toEqual(expect.any(Number));
  });

  it("asleep NPC is skipped (not eligible, not settled); eligible NPC still settled", () => {
    const state = buildOneNpcState(0, 0); // 慧音 awake, target.
    // 阿求 asleep at the same location → skipped by the 睡眠 filter.
    state.charas[AKYUU] = {
      charaNum: AKYUU,
      location: TERAKOYA,
      state: {
        ...emptyCharaSlotState(),
        CFLAG: { [CFLAG_ID.睡眠]: 1 },
        TALENT: { [TALENT_ID.妖怪]: 2 },
      },
    };
    const result = comf364HandlerEntry.handler(ctx(state, KEINE));

    expect(result.outcome).toBe("ok");
    // Only 慧音 eligible → n=1, count=2 → 体力 drain 400.
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(600);
    // 慧音 settled; 阿求 NOT settled (好感度 undefined).
    expect(result.state.charas[KEINE]?.state.CFLAG[CFLAG_ID.好感度]).toEqual(expect.any(Number));
    expect(result.state.charas[AKYUU]?.state.CFLAG[CFLAG_ID.好感度]).toBeUndefined();
  });
});
