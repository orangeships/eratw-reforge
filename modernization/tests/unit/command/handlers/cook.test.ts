/**
 * `COMF413 料理を作る` — P1 real-menu tests.
 *
 * Pins the pure cook formulas (basepoint incl. rank/tool/bonus, 料理経験
 * RAND), the flattened cook picker (cookable-dish filtering + first-owned
 * ingredient), the execCheck gates, and the RESULT==9 settlement (ingredient
 * consume, DOWNBASE 体力/気力, TIME, TFLAG:194, seeded Dish). Then the
 * 413 → 414 chain (cook seeds → eat reads).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { CommandCatalog, resolveCommand, type CommandContext, type Rng } from "../../../../runtime/command/index.js";
import { readFileSync } from "node:fs";
import { createTrainMessageRouter, type TrainMessageBundle } from "../../../../runtime/command/train-message.js";
import type { DialogueRouter } from "../../../../runtime/kojo/types.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
} from "../../../../runtime/state/settlement.js";
import { getDish } from "../../../../runtime/state/dish.js";
import { ensureShopStock, shopBuy } from "../../../../runtime/state/shop.js";
import { setCharaDataTable } from "../../../../runtime/state/chara-data.js";
import { TFLAG_ID, getTflag } from "../../../../runtime/state/tflag.js";
import {
  setDishMenu,
  setLearnedMenu,
  learnedMenuOf,
  isSpDishLearned,
  type DishEntry,
} from "../../../../runtime/state/dish-menu.js";
import {
  cookHandlerEntry,
  cookTechnique,
  computeBasepoint,
  computeCookExp,
} from "../../../../runtime/command/handlers/cook.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";

/** 3-dish fixture menu: 飯団(軽食,汎用) / 盛飯(主食,汎用) / 小蛋糕(甜点,草莓). */
const FIXTURE: Record<string, DishEntry> = {
  "101": {
    no: 101, name: "飯団", type: "軽食", skillLv: 0, time: 10, maxLimit: 120,
    taste: "和食/米/咸/", comment: "",
    ingredientCategory: "汎用",
    ingredients: [
      { id: 83, name: "高级食材", rank: 5 },
      { id: 82, name: "优质食材", rank: 3 },
      { id: 81, name: "平价食材", rank: 1 },
    ],
    uncookable: false,
  },
  "201": {
    no: 201, name: "盛飯", type: "主食", skillLv: 0, time: 40, maxLimit: 120,
    taste: "和食/米/", comment: "",
    ingredientCategory: "汎用",
    ingredients: [{ id: 81, name: "平价食材", rank: 1 }],
    uncookable: false,
  },
  "301": {
    no: 301, name: "小蛋糕", type: "甜点", skillLv: 0, time: 10, maxLimit: 120,
    taste: "洋食/蛋糕/", comment: "",
    ingredientCategory: "草莓",
    ingredients: [{ id: 352, name: "草莓", rank: 3 }],
    uncookable: false,
  },
  // 灵梦(#1) 固有料理 — hidden until learned; practiced via helper #1.
  "401": {
    no: 401, name: "红白馒头", type: "甜点", skillLv: 0, time: 10, maxLimit: 120,
    taste: "和食/饅頭/甜/", comment: "",
    ingredientCategory: "甜味料",
    ingredients: [{ id: 84, name: "甜味料", rank: 3 }],
    uncookable: false, spChara: 1,
  },
};

beforeEach(() => {
  setDishMenu({ dishes: FIXTURE });
  setCharaDataTable(null); // reset chara flavor between tests
});

function zeroRng(): Rng {
  return { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };
}

/** Master in the kitchen, a cooking skill, and owned ingredients. */
function kitchenState(cooking = 0, items: Record<number, number> = { 81: 3 }) {
  const state = buildSeededGameState();
  state.master.location = "神社:厨房";
  state.master.state.ABL[ABL_ID.料理技能] = cooking;
  state.items = { ...items };
  return state;
}

function ctx(
  state: ReturnType<typeof buildSeededGameState>,
  opts: { rng?: Rng; promptAnswer?: CommandContext["promptAnswer"]; target?: number } = {},
): CommandContext {
  return {
    state,
    actor: 0,
    target: opts.target ?? 0,
    commandNo: 413,
    rng: opts.rng ?? zeroRng(),
    now: () => 0,
    promptAnswer: opts.promptAnswer,
  };
}

/** Add a present, awake chara #1 (a valid cook helper) with given skill/state. */
function withHelper(
  state: ReturnType<typeof buildSeededGameState>,
  opts: { skill?: number; juujun?: number; favor?: number; learnSpeed?: number; shinmitsu?: number; asleep?: boolean } = {},
) {
  state.charas[1] = {
    charaNum: 1,
    location: "神社:厨房",
    callName: "灵梦",
    state: {
      ...emptyCharaSlotState(),
      ABL: {
        [ABL_ID.料理技能]: opts.skill ?? 0,
        [ABL_ID.従順]: opts.juujun ?? 5,
        [ABL_ID.親密]: opts.shinmitsu ?? 5,
      },
      CFLAG: { [CFLAG_ID.好感度]: opts.favor ?? 5000, ...(opts.asleep ? { [CFLAG_ID.睡眠]: 1 } : {}) },
      TALENT: { [50]: opts.learnSpeed ?? 0 }, // 習得速度
      BASE: { [BASE_ID.体力]: 1000, [BASE_ID.気力]: 1000 },
    },
  };
  return state.charas[1]!;
}

// ===========================================================================
// pure formulas
// ===========================================================================

describe("COMF413 — computeBasepoint (master, non-DLC)", () => {
  it("1-arg (no ingredient) form unchanged", () => {
    expect(computeBasepoint(0)).toBe(300);
    expect(computeBasepoint(5)).toBe(500); // 300 + (5*2)*20
    expect(computeBasepoint(10)).toBe(700);
    expect(computeBasepoint(99)).toBe(1200); // cap
  });
  it("full form: 料理技能*2 + rank + 道具力 + BONUS − 減点, ×20 +300", () => {
    // skill 3, rank 5, tool 1, bonus 2 → 6+5+1+2 = 14 → 300+280 = 580
    expect(computeBasepoint(3, 5, 1, 2, 0)).toBe(580);
    expect(computeBasepoint(3, 5, 1, 2, 4)).toBe(500); // penalty
  });
});

describe("COMF413 — computeCookExp", () => {
  it("1 + RAND:(MAX((bp-300)/80, 1))", () => {
    expect(computeCookExp(300, { int: () => 0 })).toBe(1);
    expect(computeCookExp(700, { int: () => 4 })).toBe(5);
    expect(computeCookExp(700, { int: () => 0 })).toBe(1);
  });
});

// ===========================================================================
// prompt (COOKING_UI staged picker)
// ===========================================================================

function stagedCtx(
  state: ReturnType<typeof buildSeededGameState>,
  selections: string[],
  target = 0,
): CommandContext {
  return ctx(state, { target, promptAnswer: { kind: "pick_sequence", values: selections } });
}

describe("COMF413 — prompt (COOKING_UI staged menu)", () => {
  it("moves through category, dish, and ingredient without auto-selecting one", () => {
    const state = kitchenState(0, { 81: 2 }); // owns 平价食材 only
    const spec = cookHandlerEntry.prompt!(ctx(state));
    expect(spec).not.toBeNull();
    expect(spec!.options.map((o) => o.id)).toEqual(["type:1", "type:2", "type:3"]);
    const dishes = cookHandlerEntry.prompt!(stagedCtx(state, ["type:1"]));
    expect(dishes!.options.map((o) => o.id)).toEqual(["dish:101"]);
    expect(dishes!.options[0]!.label).toBe("飯団");
    const ingredients = cookHandlerEntry.prompt!(stagedCtx(state, ["type:1", "dish:101"]));
    expect(ingredients!.options.map((o) => o.id)).toEqual(["ingredient:83", "ingredient:82", "ingredient:81"]);
    expect(ingredients!.options[2]!.disabled).toBe(false);
  });
  it("keeps every owned ingredient selectable instead of silently taking the first one", () => {
    const state = kitchenState(0, { 83: 1, 81: 1 }); // owns 高级 + 平价
    const spec = cookHandlerEntry.prompt!(stagedCtx(state, ["type:1", "dish:101"]));
    expect(spec!.options.filter((option) => !option.disabled).map((option) => option.id))
      .toEqual(["ingredient:83", "ingredient:81"]);
  });
  it("shows too-hard dishes disabled", () => {
    const state = kitchenState(0, { 352: 1 });
    expect(cookHandlerEntry.prompt!(stagedCtx(state, ["type:3"]))!.options.map((o) => o.id)).toEqual(["dish:301"]);
    setDishMenu({ dishes: { ...FIXTURE, "301": { ...FIXTURE["301"]!, skillLv: 5 } } });
    expect(cookHandlerEntry.prompt!(stagedCtx(state, ["type:3"]))!.options[0]!.disabled).toBe(true);
  });
  it("no prompt when a dish is already cooked", () => {
    const state = kitchenState();
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
    expect(cookHandlerEntry.prompt!(ctx(res.state))).toBeNull();
  });
});

// ===========================================================================
// execCheck
// ===========================================================================

describe("COMF413 — execCheck gates", () => {
  it("blocks outside a kitchen", () => {
    const state = kitchenState();
    state.master.location = "神社:居間";
    expect(cookHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });
  it("ok in the kitchen", () => {
    expect(cookHandlerEntry.execCheck!(ctx(kitchenState())).ok).toBe(true);
  });
  it("blocks in the kitchen when no owned ingredient can make an eligible dish", () => {
    expect(cookHandlerEntry.execCheck!(ctx(kitchenState(0, {}))).ok).toBe(false);
  });
  it("blocks under time-stop", () => {
    const state = kitchenState();
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(cookHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });
  it("blocks when 気力 <= 0", () => {
    const state = kitchenState();
    state.master.state.BASE[BASE_ID.気力] = 0;
    expect(cookHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });
  it("blocks when 陪睡中", () => {
    const state = kitchenState();
    state.master.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    expect(cookHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });
  it("blocks when already cooking", () => {
    const state = kitchenState();
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
    expect(cookHandlerEntry.execCheck!(ctx(res.state)).ok).toBe(false);
  });
});

// ===========================================================================
// handler settlement
// ===========================================================================

describe("COMF413 — handler settlement", () => {
  it("staged choices do not settle until the final confirmation", () => {
    const state = kitchenState(0, { 81: 1 });
    const partial = cookHandlerEntry.handler(ctx(state, {
      promptAnswer: { kind: "pick_sequence", values: ["type:1", "dish:101", "ingredient:81", "drug:0", "additive:0"] },
    }));
    expect(partial.outcome).toBe("noop");
    expect(partial.state.items![81]).toBe(1);
    expect(partial.state.time.tickValue).toBe(state.time.tickValue);

    const committed = cookHandlerEntry.handler(ctx(state, {
      promptAnswer: {
        kind: "pick_sequence",
        values: ["type:1", "dish:101", "ingredient:81", "drug:0", "additive:0", "commit:yes"],
      },
    }));
    expect(committed.outcome).toBe("ok");
    expect(committed.state.items![81] ?? 0).toBe(0);
    expect(committed.state.time.tickValue).toBe(state.time.tickValue + 10);
  });

  it("軽食: seeds dish, consumes ingredient, 体力/気力 -50, TIME +10, TFLAG:194=1", () => {
    const state = kitchenState(5, { 81: 3 }); // skill 5, 平价食材(rank1) ×3
    const before体力 = state.master.state.BASE[BASE_ID.体力];
    const before気力 = state.master.state.BASE[BASE_ID.気力];
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
    const dish = getDish(res.state);
    expect(dish!.name).toBe("飯団");
    expect(dish!.type).toBe("軽食");
    // basepoint: skill5*2=10 + rank1 + tool0 + bonus0 = 11 → 300+220 = 520
    expect(dish!.basepoint).toBe(520);
    expect(dish!.taste).toContain("できたて/");
    expect(dish!.taste).toContain("飯団/");
    expect(res.state.items![81]).toBe(2); // consumed 3 → 2
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(before体力 - 50);
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(before気力 - 50);
    expect(res.state.time.tickValue).toBe(10);
    expect(getTflag(res.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(1);
    expect(res.outcome).toBe("ok");
  });

  it("主食: 体力/気力 -100, TIME +40, TFLAG:194=2", () => {
    const state = kitchenState(0, { 81: 2 });
    const before体力 = state.master.state.BASE[BASE_ID.体力];
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:201:81") }));
    expect(getDish(res.state)!.type).toBe("主食");
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(before体力 - 100);
    expect(res.state.time.tickValue).toBe(40);
    expect(getTflag(res.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(2);
  });

  it("uses the thermal jar to extend cooked freshness without consuming it", () => {
    const state = kitchenState(0, { 81: 1, 35: 1 });
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
    expect(res.outcome).toBe("ok");
    expect(getDish(res.state)!.maxLimit).toBe(180);
    expect(getDish(res.state)!.limit).toBe(180);
    expect(res.state.items?.[35]).toBe(1);
  });

  it("甜点: TFLAG:194=3, rank-3 ingredient → basepoint 360", () => {
    const state = kitchenState(0, { 352: 1 }); // 草莓 rank 3
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:301:352") }));
    expect(getDish(res.state)!.type).toBe("甜点");
    expect(getDish(res.state)!.basepoint).toBe(360); // 0 + rank3 = 3 → 300+60
    expect(getTflag(res.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(3);
  });

  it("料理経験 gains (basepoint 520 → span 2 → 1 + RAND:2 zeroRng)", () => {
    const state = kitchenState(5, { 81: 1 });
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
    expect(res.state.master.state.EXP[EXP_ID.料理経験]).toBe(1);
  });

  it("調理指南書 + RAND:2==0 → +1 EXP", () => {
    const state = kitchenState(5, { 81: 1, 102: 1 });
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
    expect(res.state.master.state.EXP[EXP_ID.料理経験]).toBe(2); // 1 + 1
  });

  it("銀杏案板 道具力 lifts basepoint (+20)", () => {
    const state = kitchenState(0, { 81: 1, 904: 1 });
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
    expect(getDish(res.state)!.basepoint).toBe(340); // 0 + rank1 + tool1 = 2 → 300+40
  });

  it("adds the mixer utensil bonus only to applicable recipes and retains it", () => {
    const recipe: DishEntry = { ...FIXTURE["301"]!, no: 312, name: "果凍" };
    setDishMenu({ dishes: { ...FIXTURE, 312: recipe } });
    const base = kitchenState(0, { 352: 1 });
    const equipped = kitchenState(0, { 352: 1, 39: 1 });
    const first = cookHandlerEntry.handler(ctx(base, { promptAnswer: pickOneAnswer("cook:312:352") }));
    const second = cookHandlerEntry.handler(ctx(equipped, { promptAnswer: pickOneAnswer("cook:312:352") }));
    expect(getDish(second.state)!.basepoint).toBe(getDish(first.state)!.basepoint + 20);
    expect(second.state.items?.[39]).toBe(1);
    const unrelated = cookHandlerEntry.handler(ctx(equipped, { promptAnswer: pickOneAnswer("cook:301:352") }));
    expect(getDish(unrelated.state)!.basepoint).toBe(getDish(first.state)!.basepoint);
  });

  it("no answer → noop", () => {
    const res = cookHandlerEntry.handler(ctx(kitchenState()));
    expect(res.outcome).toBe("noop");
    expect(getDish(res.state)).toBeNull();
  });

  it("invalid pick (unowned ingredient) → noop", () => {
    const state = kitchenState(0, { 81: 1 }); // does NOT own 草莓 352
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:301:352") }));
    expect(res.outcome).toBe("noop");
    expect(getDish(res.state)).toBeNull();
  });
});

// ===========================================================================
// seasonal (旬 BONUS) end-to-end
// ===========================================================================

describe("COMF413 — seasonal 旬 BONUS", () => {
  it("夏物 dish in summer gains 旬 → +2 BONUS → basepoint 360", () => {
    setDishMenu({ dishes: { "201": { ...FIXTURE["201"]!, taste: "和食/米/夏物/" } } });
    const state = kitchenState(0, { 81: 1 });
    state.time.season = 2; // 夏之月
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:201:81") }));
    const dish = getDish(res.state);
    expect(dish!.taste).toContain("旬/");
    expect(dish!.basepoint).toBe(360); // 0 + rank1 + bonus2 = 3 → 300+60
  });
});

// ===========================================================================
// 413 → 414 chain
// ===========================================================================

describe("COMF413 → 414 chain", () => {
  it("the cooked dish is non-null and master-eatable shape", () => {
    const state = kitchenState(0, { 81: 1 });
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
    const dish = getDish(res.state);
    expect(dish!.name).toBe("飯団");
    expect(dish!.basepoint).toBeGreaterThan(0);
  });
});

// ===========================================================================
// P2 — 助手做饭 (helper cooking, ERB 313-392)
// ===========================================================================

describe("COMF413 — 助手做饭 (helper)", () => {
  it("does not use a remote target as a helper or practice teacher", () => {
    const state = kitchenState(2, { 81: 1, 84: 1 });
    const helper = withHelper(state, { skill: 6 });
    helper.location = "神社:居間";
    const result = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("cook:101:81") }));
    expect(getDish(result.state)).toMatchObject({ assi: 0, basepoint: 400 });
    expect(result.state.charas[1]!.state.EXP[EXP_ID.料理経験] ?? 0).toBe(0);
    expect(cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("practice:1") })).outcome).toBe("noop");
  });
  it("prompt hints the helper when a present target is set", () => {
    const state = kitchenState(0, { 81: 1 });
    withHelper(state, { skill: 4 });
    const spec = cookHandlerEntry.prompt!(ctx(state, { target: 1 }));
    expect(spec!.question).toBe("选择料理类别");
  });

  it("basepoint uses master+helper skill (ERB 619), not master*2", () => {
    const state = kitchenState(2, { 81: 1 }); // master skill 2
    withHelper(state, { skill: 6 }); // helper skill 6
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("cook:101:81") }));
    // skillSum = 2 + 6 = 8, + rank1 = 9 → 300 + 180 = 480 (solo would be 2*2+1=5 → 400)
    expect(getDish(res.state)!.basepoint).toBe(480);
    expect(getDish(res.state)!.assi).toBe(1);
  });

  it("helper gains 歓楽 好感度 + 信頼度 + 料理経験 + DOWNBASE", () => {
    const state = kitchenState(0, { 81: 1 });
    withHelper(state, { skill: 4, juujun: 5, favor: 5000, learnSpeed: 1 });
    const beforeFavor = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]!;
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("cook:101:81") }));
    const helper = res.state.charas[1]!;
    // 歓楽 SOURCE → 好感度 rose
    expect(helper.state.CFLAG[CFLAG_ID.好感度]!).toBeGreaterThan(beforeFavor);
    // 信頼度 gained (trustSeed = 2 + 4/2 = 4)
    expect(helper.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBeGreaterThan(0);
    // 料理経験: helperCookExp(bp, learnSpeed1, zeroRng) + cross-skill (master0<=helper4 → master+1)
    expect(helper.state.EXP[EXP_ID.料理経験] ?? 0).toBeGreaterThan(0);
    // DOWNBASE 体力/気力 -50 (軽食): 1000 → 950
    expect(helper.state.BASE[BASE_ID.体力]).toBe(950);
    expect(helper.state.BASE[BASE_ID.気力]).toBe(950);
  });

  it("cross-skill: master ≤ helper → master 料理経験 +1 (on top of base gain)", () => {
    const state = kitchenState(0, { 81: 1 }); // master skill 0
    withHelper(state, { skill: 5 }); // helper more skilled
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("cook:101:81") }));
    // master base EXP (computeCookExp zeroRng = 1) + cross-skill +1 = 2
    expect(res.state.master.state.EXP[EXP_ID.料理経験]).toBe(2);
  });

  it("no helper effects when target is asleep (SHIRAHU false) → solo basepoint", () => {
    const state = kitchenState(2, { 81: 1 });
    withHelper(state, { skill: 6, asleep: true });
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("cook:101:81") }));
    // solo: master*2 = 4 + rank1 = 5 → 400 (not the 480 helper path)
    expect(getDish(res.state)!.basepoint).toBe(400);
    // helper untouched
    expect(res.state.charas[1]!.state.EXP[EXP_ID.料理経験] ?? 0).toBe(0);
  });

  it("no target → solo (no helper effects)", () => {
    const state = kitchenState(2, { 81: 1 });
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
    expect(getDish(res.state)!.basepoint).toBe(400); // master*2 path
  });
});

// ===========================================================================
// P2.5 — 練習モード + 固有料理 (SP dishes)
// ===========================================================================

describe("COMF413 — 固有料理 visibility (LEARNED_MENU gate)", () => {
  it("unlearned SP dish (401) is hidden from the normal menu", () => {
    const state = kitchenState(0, { 84: 1 }); // owns 甜味料 for 红白馒头
    const ids = cookHandlerEntry.prompt!(stagedCtx(state, ["type:3"])).options.map((o) => o.id);
    expect(ids).not.toContain("dish:401");
  });
  it("learned SP dish (401) appears in the normal menu", () => {
    const state = kitchenState(0, { 84: 1 });
    setLearnedMenu(state, 1, 105); // learned (≥100)
    const ids = cookHandlerEntry.prompt!(stagedCtx(state, ["type:3"])).options.map((o) => o.id);
    expect(ids).toContain("dish:401");
  });
});

describe("COMF413 — 練習モード", () => {
  it("offers a practice option for a present helper (練習可)", () => {
    const state = kitchenState(0, { 84: 1 }); // owns SP ingredient 甜味料
    withHelper(state, { shinmitsu: 5 });
    const spec = cookHandlerEntry.prompt!(ctx(state, { target: 1 }));
    expect(spec!.options.map((option) => option.id)).toContain("type:4");
    const practice = cookHandlerEntry.prompt!(stagedCtx(state, ["type:4"], 1));
    expect(practice!.options[0]!.label).toContain("红白馒头");
    expect(practice!.options[0]!.detail).toContain("熟练度 0/100");
  });
  it("no practice option when 親密 < 5", () => {
    const state = kitchenState(0, { 84: 1 });
    withHelper(state, { shinmitsu: 4 });
    const spec = cookHandlerEntry.prompt!(ctx(state, { target: 1 }));
    expect(spec!.options.find((o) => o.id === "type:4")).toBeUndefined();
  });
  it("no practice option once already learned", () => {
    const state = kitchenState(0, { 84: 1 });
    withHelper(state, { shinmitsu: 5 });
    setLearnedMenu(state, 1, 100);
    const spec = cookHandlerEntry.prompt!(ctx(state, { target: 1 }));
    expect(spec!.options.find((o) => o.id === "type:4")).toBeUndefined();
  });
  it("practice raises LEARNED_MENU + cooks the SP dish + master EXP +1", () => {
    const state = kitchenState(2, { 84: 1 }); // master skill 2
    state.master.state.TALENT[50] = 1; // master 習得速度 (used by practiceGain)
    withHelper(state, { shinmitsu: 5, skill: 3 });
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("practice:1") }));
    // LEARNED_MENU: 20 + master習得速度1*5 + RAND(MAX(masterSkill2*25,1)=50)=0 (zeroRng) = 25
    expect(learnedMenuOf(res.state, 1)).toBe(25);
    expect(getDish(res.state)!.name).toBe("红白馒头"); // cooked the SP dish
    expect(res.state.items![84] ?? 0).toBe(0); // consumed 甜味料
    // master 料理経験: base (computeCookExp zeroRng=1) + cross-skill (2<=3 → +1) + practice +1 = 3
    expect(res.state.master.state.EXP[EXP_ID.料理経験]).toBe(3);
    expect(res.events.some((e) => e.text?.includes("练习制作"))).toBe(true);
  });
  it("crossing 100 → learns the dish (LEARNED_MENU = 100+DAY, 「学会了」)", () => {
    const state = kitchenState(0, { 84: 1 });
    withHelper(state, { shinmitsu: 5 });
    setLearnedMenu(state, 1, 90); // one practice away
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("practice:1") }));
    // 90 + practiceGain(0,0,zeroRng=20) = 110 ≥ 100 → set to 100 + DAY (@LEARNING_SP_DISH)
    expect(learnedMenuOf(res.state, 1)).toBe(100 + res.state.time.dayIndex);
    expect(isSpDishLearned(res.state, 1)).toBe(true);
    expect(res.events.some((e) => e.text?.includes("学会了"))).toBe(true);
  });
  it("practice needs the SP ingredient owned", () => {
    const state = kitchenState(0, {}); // owns nothing
    withHelper(state, { shinmitsu: 5 });
    const spec = cookHandlerEntry.prompt!(ctx(state, { target: 1 }));
    expect(spec!.options.find((o) => o.id === "practice:1")).toBeUndefined();
  });
});

// ===========================================================================
// P3a — 角色 taste flavor (DISH_TASTE_FROM_CHARA + EX_DISH_NAME)
// ===========================================================================

describe("COMF413 — 角色 taste flavor", () => {
  it("helper's 助手効果 flavors the dish taste (冥界風/得意料理)", () => {
    setCharaDataTable({ 1: { assistEffect: "冥界風/得意料理＊甜点＊/" } });
    const state = kitchenState(0, { 81: 1 }); // 飯団 is 軽食
    withHelper(state);
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("cook:101:81") }));
    // 冥界風 tag reaches the dish; 得意料理＊甜点＊ dropped (飯団 isn't 甜点)
    expect(getDish(res.state)!.taste).toContain("冥界風/");
    expect(getDish(res.state)!.taste).not.toContain("得意料理");
  });
  it("流派 BONUS + EX_DISH_NAME prefix from helper flavor", () => {
    // 得意料理＊和食＊ matches 飯団(base taste 和食/) → BONUS +2 → basepoint +40
    setCharaDataTable({ 1: { assistEffect: "得意料理＊和食＊/女僕流/" } });
    const state = kitchenState(0, { 81: 1 });
    withHelper(state);
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("cook:101:81") }));
    // basepoint: skillSum 0 + rank1 + BONUS(得意料理+2) = 3 → 300 + 60 = 360
    expect(getDish(res.state)!.basepoint).toBe(360);
    // 女僕流 → EX prefix "女仆流" in narration
    expect(res.events[0]!.text).toContain("女仆流飯団");
  });
  it("ingredient DISH_TASTE_ADD reaches the dish (草莓 → 果物)", () => {
    const state = kitchenState(0, { 352: 1 }); // 小蛋糕 uses 草莓
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:301:352") }));
    expect(getDish(res.state)!.taste).toContain("草莓/果物/");
  });
  it("練習 skips FROM_CHARA flavor (ERB 453)", () => {
    setCharaDataTable({ 1: { assistEffect: "冥界風/" } });
    const state = kitchenState(0, { 84: 1 });
    withHelper(state, { shinmitsu: 5 });
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("practice:1") }));
    expect(getDish(res.state)!.taste).not.toContain("冥界風/");
  });
  it("種族 flavor: a 天狗 helper (妖怪=5) gives 妖力/天狗流 + EX prefix", () => {
    const state = kitchenState(0, { 81: 1 });
    const helper = withHelper(state);
    helper.state.TALENT[191] = 5; // 妖怪 = 天狗
    const res = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("cook:101:81") }));
    expect(getDish(res.state)!.taste).toContain("妖力/");
    expect(getDish(res.state)!.taste).toContain("天狗流/");
    expect(res.events[0]!.text).toContain("天狗流飯団");
  });
});

// ===========================================================================
// P4 — 仕込み(下药) + 添加物 + 減点
// ===========================================================================

describe("COMF413 — 仕込み(下药) + 添加物", () => {
  it("offers 下药做饭 when a 仕込み drug is owned (no helper)", () => {
    const state = kitchenState(0, { 81: 1, 41: 1 }); // owns 平价食材 + 媚薬(41)
    const ids = cookHandlerEntry.prompt!(stagedCtx(state, ["type:1", "dish:101", "ingredient:81"])).options.map((o) => o.id);
    expect(ids).toContain("drug:41");
  });
  it("no 下药 option when a helper cooks (ERB 64)", () => {
    const state = kitchenState(0, { 81: 1, 41: 1 });
    withHelper(state);
    const ids = cookHandlerEntry.prompt!(stagedCtx(state, ["type:1", "dish:101", "ingredient:81"], 1)).options.map((o) => o.id);
    expect(ids).toEqual(["drug:0"]);
  });
  it("wine additive is dessert-only (auto-picks a 甜点)", () => {
    // owns 白兰地XO(573) + 甜点 ingredient 草莓(352) + 軽食 ingredient
    const state = kitchenState(0, { 81: 1, 352: 1, 573: 1 });
    const dessert = cookHandlerEntry.prompt!(stagedCtx(state, ["type:3", "dish:301", "ingredient:352", "drug:0"]));
    expect(dessert!.options.map((o) => o.id)).toContain("additive:573");
    expect(dessert!.options.find((o) => o.id === "additive:573")!.disabled).toBe(false);
    const light = cookHandlerEntry.prompt!(stagedCtx(state, ["type:1", "dish:101", "ingredient:81", "drug:0"]));
    expect(light!.options.find((o) => o.id === "additive:573")!.disabled).toBe(true);
  });

  it("仕込み: sets dish.drg, consumes drug, 減点 +1 lowers basepoint", () => {
    const state = kitchenState(5, { 81: 1, 41: 1 }); // skill 5, 媚薬
    const res = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81:d41") }));
    expect(getDish(res.state)!.drg).toBe(41);
    expect(res.state.items![41] ?? 0).toBe(0); // consumed
    // basepoint: skill5*2=10 + rank1 − 減点1 = 10 → 300 + 200 = 500 (was 520 w/o drug)
    expect(getDish(res.state)!.basepoint).toBe(500);
  });
  it("添加物 栄養強化剤: 減点 -1; 白兰地XO: BONUS +4", () => {
    const nutri = kitchenState(5, { 81: 1, 518: 1 }); // 栄養強化剤(518)
    const r1 = cookHandlerEntry.handler(ctx(nutri, { promptAnswer: pickOneAnswer("cook:101:81:a518") }));
    expect(getDish(r1.state)!.drg2).toBe(518);
    expect(getDish(r1.state)!.basepoint).toBe(500); // 10+1−1 = 10 → 500

    const xo = kitchenState(5, { 352: 1, 573: 1 }); // 白兰地XO(573) on 小蛋糕(rank3)
    const r2 = cookHandlerEntry.handler(ctx(xo, { promptAnswer: pickOneAnswer("cook:301:352:a573") }));
    // basepoint: 10 + rank3 + BONUS4 = 17 → 300 + 340 = 640
    expect(getDish(r2.state)!.basepoint).toBe(640);
  });
});

// ===========================================================================
// registration
// ===========================================================================

describe("cooking loop integrity", () => {
  it.each([
    ["unlearned special dish", "cook:401:84"],
    ["unlearned staged special dish", ["type:3", "dish:401", "ingredient:84", "drug:0", "additive:0", "commit:yes"]],
    ["invalid type", ["type:9", "dish:301", "ingredient:352", "drug:0", "additive:0", "commit:yes"]],
    ["invalid confirmation", ["type:1", "dish:101", "ingredient:81", "drug:0", "additive:0", "commit:no"]],
    ["non-drug item", "cook:101:81:d904"],
    ["dessert-only additive", "cook:101:81:a573"],
    ["missing staged additive", ["type:1", "dish:101", "ingredient:81", "drug:0", "additive:518", "commit:yes"]],
  ] as const)("rejects %s without consuming inventory or time", (_label, selection) => {
    const state = kitchenState(2, { 81: 2, 84: 1, 352: 1, 904: 1, 573: 1 });
    const before = JSON.stringify(state);
    const promptAnswer = typeof selection === "string" ? pickOneAnswer(selection)
      : { kind: "pick_sequence" as const, values: [...selection] };
    const result = cookHandlerEntry.handler(ctx(state, { promptAnswer }));
    expect(result.outcome).toBe("noop");
    expect(JSON.stringify(result.state)).toBe(before);
    expect(JSON.stringify(state)).toBe(before);
  });

  it("rechecks skill and uncookable flags even for legacy menu answers", () => {
    for (const entry of [{ ...FIXTURE[101]!, skillLv: 10 }, { ...FIXTURE[101]!, uncookable: true }]) {
      setDishMenu({ dishes: { ...FIXTURE, "101": entry } });
      const state = kitchenState(0, { 81: 1 });
      const result = cookHandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer("cook:101:81") }));
      expect(result.outcome).toBe("noop");
      expect(result.state.items?.[81]).toBe(1);
    }
  });

  it("marks practice dishes and removes the out-of-season penalty", () => {
    setDishMenu({ dishes: { ...FIXTURE, "401": { ...FIXTURE[401]!, taste: "过季/和食/" } } });
    const state = kitchenState(0, { 84: 1 });
    withHelper(state);
    const result = cookHandlerEntry.handler(ctx(state, { target: 1, promptAnswer: pickOneAnswer("practice:1") }));
    expect(result.outcome).toBe("ok");
    expect(getDish(result.state)!.taste).toContain("練習/");
    expect(getDish(result.state)!.taste).not.toContain("过季/");
    expect(getDish(result.state)!.assi).toBe(1);
  });

  it.each([414, 415])("cooks then resolves COM%s with the consumed dish available to personal dialogue, but not restored", (commandNo) => {
    const state = kitchenState(2, {});
    ensureShopStock(state, [81]);
    const money = state.money;
    expect(shopBuy(state, 81, 1).ok).toBe(true);
    expect(state.money).toBe(money - 300);
    withHelper(state, { skill: 6 });
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    const cooked = resolveCommand({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 413,
      promptAnswer: { kind: "pick_sequence", values: ["type:1", "dish:101", "ingredient:81", "drug:0", "additive:0", "commit:yes"] } },
      state, { catalog, rng: zeroRng(), now: () => 1 });
    expect(cooked.outcome).toBe("ok");
    expect(cooked.state.items?.[81] ?? 0).toBe(0);
    expect(cooked.state.dish).toMatchObject({ name: "飯団", assi: 1 });
    const before = JSON.stringify(cooked.state);
    const router: DialogueRouter = {
      collect: () => [],
      collectDetailed: (_target, _commandNo, context) => ({
        status: "resolved", lines: [{ text: `这份${context.dish?.name ?? "丢失菜名"}很好吃。`, form: "PRINTFORMW", line: 1 }],
        effects: [{ kind: "set", target: { ns: "FLAG", scope: "GLOBAL", id: 777 }, value: 9, line: 2 }],
        unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      }),
    };
    const trainMessageRouter = createTrainMessageRouter(JSON.parse(readFileSync(
      new URL("../../../../../web/app/game/train-message.bundle.json", import.meta.url), "utf8")) as TrainMessageBundle);
    const eaten = resolveCommand({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo,
      ...(commandNo === 415 ? { promptAnswer: { kind: "ask_yn" as const, value: true } } : {}) }, cooked.state,
      { catalog, rng: zeroRng(), now: () => 2, dialogueRouter: router, trainMessageRouter });
    expect(eaten.outcome).toBe("ok");
    expect(eaten.state.dish).toBeNull();
    expect(eaten.state.flagStore[777]).toBe(9);
    expect(eaten.commandKojoResolution?.status).toBe("resolved");
    expect(eaten.events).toContainEqual(expect.objectContaining({ kind: "DIALOGUE_LINE", text: "这份飯団很好吃。" }));
    const prose = eaten.events.filter(event => event.kind === "NARRATION").map(event => event.text).join("\n");
    expect(prose).toContain("飯団");
    expect(prose).not.toMatch(/＜\s*＞|丢失菜名|EX_DISH_NAME/);
    expect(JSON.stringify(cooked.state)).toBe(before);
    const again = resolveCommand({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo }, eaten.state,
      { catalog, rng: zeroRng(), now: () => 3 });
    expect(again.outcome).toBe("blocked");
  });
});

describe("COMF413 — registration", () => {
  it("registers 413", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(413)).toBe(true);
  });
});

describe("COM413 亲手制作", () => {
  const picks = ["type:1", "dish:101", "ingredient:81", "drug:0", "additive:0"];
  it("shares the normal recipe and settlement, only adjusting quality for timed steps", () => {
    const state = kitchenState(5, { 81: 2 });
    const { targets, cold } = cookTechnique(FIXTURE["101"]!);
    expect(cold).toBe(true);
    const make = (...extra: string[]) => {
      const c = stagedCtx(state, [...picks, ...extra, "commit:yes"]);
      expect(cookHandlerEntry.prompt!(c)).toBeNull();
      const r = cookHandlerEntry.handler(c);
      expect(r.outcome).toBe("ok");
      expect(r.state.items![81]).toBe(1);
      expect(r.state.time.tickValue).toBe(state.time.tickValue + 10);
      return getDish(r.state)!.basepoint;
    };
    expect(make()).toBe(520);
    expect(make("heat:" + targets.join(":"))).toBe(560);
    expect(make("heat:0:0")).toBe(480);
    expect(state.items![81]).toBe(2);
  });

  it("rejects out-of-range, incomplete and duplicated inputs without spending ingredients", () => {
    const state = kitchenState();
    for (const extra of [["heat:101:0"], ["heat:0"], ["heat:3:4", "heat:0:0"]]) {
      const r = cookHandlerEntry.handler(stagedCtx(state, [...picks, ...extra, "commit:yes"]));
      expect(r.outcome).toBe("blocked");
      expect(r.state.items).toEqual(state.items);
      expect(r.state.time.tickValue).toBe(state.time.tickValue);
      expect(getDish(r.state)).toBeFalsy();
    }
  });
});
