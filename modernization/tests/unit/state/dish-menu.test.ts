/**
 * dish-menu.ts — the DISHDATA 料理 menu for COMF413 (P1 cook slice).
 *
 * Pins the injection seam, the `@DISHDATA` RESULT ladder (0/1/2/10),
 * `食材レベル`-driven ingredient ranks (baked in the bundle), BONUS点, and
 * the DISH_TASTE assembly (seasonal 旬/过季 + できたて/name/type + 中立温度).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { ABL_ID } from "../../../runtime/state/settlement.js";
import {
  setDishMenu,
  allDishes,
  dishByNo,
  dishesOfType,
  ownedIngredientsFor,
  dishCookStatus,
  computeBonusPoints,
  assembleDishTaste,
  currentMonth,
  masterCookingSkill,
  obedienceCoef,
  favorCoef,
  helperKanrakuSource,
  helperTrustSeed,
  helperCookExp,
  spDishFor,
  learnedMenuOf,
  setLearnedMenu,
  isSpDishLearned,
  practiceGain,
  ingredientTasteAdd,
  cleanCharaTaste,
  loveAndMotherTags,
  exDishNamePrefix,
  raceTasteTags,
  applyCharaTasteEngine,
  additiveBonus,
  type DishEntry,
} from "../../../runtime/state/dish-menu.js";
import { TALENT_ID } from "../../../runtime/state/settlement.js";

/** A minimal 3-dish fixture menu (軽食/主食/甜点). */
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
    no: 201, name: "盛飯", type: "主食", skillLv: 2, time: 40, maxLimit: 120,
    taste: "和食/米/夏物/", comment: "",
    ingredientCategory: "汎用",
    ingredients: [{ id: 81, name: "平价食材", rank: 1 }],
    uncookable: false,
  },
  "301": {
    no: 301, name: "小蛋糕", type: "甜点", skillLv: 3, time: 40, maxLimit: 120,
    taste: "洋食/蛋糕/中立温度/", comment: "",
    ingredientCategory: "草莓",
    ingredients: [{ id: 352, name: "草莓", rank: 3 }],
    uncookable: false,
  },
  "401": {
    no: 401, name: "红白馒头", type: "甜点", skillLv: 3, time: 40, maxLimit: 120,
    taste: "和食/饅頭/甜/", comment: "",
    ingredientCategory: "甜味料",
    ingredients: [{ id: 84, name: "甜味料", rank: 3 }],
    uncookable: false, spChara: 1,
  },
};

beforeEach(() => setDishMenu({ dishes: FIXTURE }));

describe("dish-menu — injection seam", () => {
  it("allDishes returns dishes ascending by no", () => {
    expect(allDishes().map((d) => d.no)).toEqual([101, 201, 301, 401]);
  });
  it("dishByNo / dishesOfType", () => {
    expect(dishByNo(101)!.name).toBe("飯団");
    expect(dishesOfType("主食").map((d) => d.no)).toEqual([201]);
    expect(dishesOfType("軽食").map((d) => d.no)).toEqual([101]);
  });
  it("empty injection ⇒ empty menu (graceful)", () => {
    setDishMenu(null);
    expect(allDishes()).toEqual([]);
    setDishMenu({ dishes: FIXTURE }); // restore for other tests
  });
});

describe("dish-menu — ownedIngredientsFor (DISH_ING order preserved)", () => {
  it("filters to owned, keeping bundle order (高级 first for 汎用)", () => {
    const s = buildSeededGameState();
    s.items = { 82: 2, 81: 5 }; // owns 优质 + 平价, not 高级
    const owned = ownedIngredientsFor(s, dishByNo(101)!);
    expect(owned.map((i) => i.name)).toEqual(["优质食材", "平价食材"]);
  });
  it("owns none ⇒ empty", () => {
    const s = buildSeededGameState();
    s.items = {};
    expect(ownedIngredientsFor(s, dishByNo(101)!)).toEqual([]);
  });
});

describe("dish-menu — dishCookStatus RESULT ladder", () => {
  it("10 cookable: owns ingredient + skill met + type matches", () => {
    const s = buildSeededGameState();
    s.items = { 81: 1 };
    s.master.state.ABL[ABL_ID.料理技能] = 0;
    expect(dishCookStatus(s, dishByNo(101)!, "軽食")).toBe(10);
  });
  it("1 material-short: skill met, type matches, owns nothing", () => {
    const s = buildSeededGameState();
    s.items = {};
    expect(dishCookStatus(s, dishByNo(101)!, "軽食")).toBe(1);
  });
  it("2 skill-short overrides material (has ingredient but 料理技能 < LV)", () => {
    const s = buildSeededGameState();
    s.items = { 352: 1 }; // owns 草莓 for 小蛋糕 (skillLv 3)
    s.master.state.ABL[ABL_ID.料理技能] = 2; // < 3
    expect(dishCookStatus(s, dishByNo(301)!, "甜点")).toBe(2);
  });
  it("0 not-shown: TYPECHECK mismatch overrides everything", () => {
    const s = buildSeededGameState();
    s.items = { 81: 1 };
    s.master.state.ABL[ABL_ID.料理技能] = 9;
    // 飯団 is 軽食 but the player picked 主食 → not shown.
    expect(dishCookStatus(s, dishByNo(101)!, "主食")).toBe(0);
  });
});

describe("dish-menu — computeBonusPoints (DISH_COOKING 578-592)", () => {
  it("旬 → +2", () => {
    expect(computeBonusPoints("和食/旬/")).toBe(2);
  });
  it("玉兎流 + 胡萝卜 → +2 (both required)", () => {
    expect(computeBonusPoints("玉兎流/胡萝卜/")).toBe(2);
    expect(computeBonusPoints("玉兎流/")).toBe(0);
  });
  it("得意料理 (no slash) → +2, 切れ味 → +1, stacks", () => {
    expect(computeBonusPoints("得意料理/切れ味/")).toBe(3);
  });
  it("no bonus tags → 0", () => {
    expect(computeBonusPoints("和食/米/咸/")).toBe(0);
  });
});

describe("dish-menu — assembleDishTaste", () => {
  it("appends できたて/name/type", () => {
    const t = assembleDishTaste(dishByNo(101)!, "春之月");
    expect(t).toContain("できたて/");
    expect(t).toContain("飯団/");
    expect(t).toContain("軽食/");
  });
  it("夏物 in summer → 旬/ (BONUS-eligible)", () => {
    const t = assembleDishTaste(dishByNo(201)!, "夏之月");
    expect(t).toContain("旬/");
    expect(computeBonusPoints(t)).toBe(2);
  });
  it("夏物 in winter → 过季/", () => {
    const t = assembleDishTaste(dishByNo(201)!, "冬之月");
    expect(t).toContain("过季/");
    expect(t).not.toContain("旬/");
  });
  it("中立温度 → 冷/ in summer, 温暖/ otherwise", () => {
    expect(assembleDishTaste(dishByNo(301)!, "夏之月")).toContain("冷/");
    expect(assembleDishTaste(dishByNo(301)!, "夏之月")).not.toContain("中立温度/");
    expect(assembleDishTaste(dishByNo(301)!, "春之月")).toContain("温暖/");
  });
});

describe("dish-menu — 助手做饭 pure formulas (COMF413 313-392)", () => {
  it("obedienceCoef ladder (0..6)", () => {
    expect([0, 1, 2, 4, 6, 9, 12, 15].map(obedienceCoef)).toEqual([0, 0, 1, 2, 3, 4, 5, 6]);
  });
  it("favorCoef ladder (0/1/2/4/6/8/10)", () => {
    expect([0, 100, 500, 1000, 5000, 10000, 30000].map(favorCoef)).toEqual([0, 1, 2, 4, 6, 8, 10]);
  });
  it("helperKanrakuSource = 300 + 30*(ob+fav)*time", () => {
    expect(helperKanrakuSource(0, 0, 10)).toBe(300);
    expect(helperKanrakuSource(3, 2, 10)).toBe(300 + 30 * 5 * 10); // 1800
  });
  it("helperTrustSeed = 2 + skill/2 (int div)", () => {
    expect(helperTrustSeed(0)).toBe(2);
    expect(helperTrustSeed(5)).toBe(4); // 2 + trunc(5/2)=2
    expect(helperTrustSeed(10)).toBe(7);
  });
  it("helperCookExp = MAX(1 + RAND:span + 習得速度, 1)", () => {
    // bp 700 → span 5; rng 0, learnSpeed 1 → 1 + 0 + 1 = 2
    expect(helperCookExp(700, 1, { int: () => 0 })).toBe(2);
    // learnSpeed -1, rng 0, span floored min 1 → 1 + 0 - 1 = 0 → MAX(…,1) = 1
    expect(helperCookExp(300, -1, { int: () => 0 })).toBe(1);
  });
});

describe("dish-menu — P2.5 練習/固有料理", () => {
  it("spDishFor returns the chara's 400+N dish", () => {
    expect(spDishFor(1)!.name).toBe("红白馒头");
    expect(spDishFor(1)!.spChara).toBe(1);
    expect(spDishFor(99)).toBeUndefined();
  });
  it("learnedMenuOf / setLearnedMenu / isSpDishLearned (≥100 gate)", () => {
    const s = buildSeededGameState();
    expect(learnedMenuOf(s, 1)).toBe(0);
    expect(isSpDishLearned(s, 1)).toBe(false);
    setLearnedMenu(s, 1, 60);
    expect(learnedMenuOf(s, 1)).toBe(60);
    expect(isSpDishLearned(s, 1)).toBe(false);
    setLearnedMenu(s, 1, 100);
    expect(isSpDishLearned(s, 1)).toBe(true);
  });
  it("practiceGain = 20 + 習得速度*5 + RAND:(MAX(料理技能*25,1))", () => {
    // learnSpeed 1, skill 2 → 20 + 5 + RAND:50; rng 0 → 25
    expect(practiceGain(1, 2, { int: () => 0 })).toBe(25);
    // rng returns max-1 (49) → 20 + 5 + 49 = 74
    expect(practiceGain(1, 2, { int: (m) => m - 1 })).toBe(74);
    // skill 0 → RAND:(MAX(0,1)) = RAND:1
    expect(practiceGain(0, 0, { int: () => 0 })).toBe(20);
  });
});

describe("dish-menu — P3a 角色 taste (DISH_TASTE_ADD / FROM_CHARA subset)", () => {
  it("ingredientTasteAdd: mushrooms → 蘑菇/", () => {
    expect(ingredientTasteAdd("和食/", "魔法菌菇")).toBe("和食/蘑菇/");
  });
  it("ingredientTasteAdd: 草莓 → 草莓/果物/", () => {
    expect(ingredientTasteAdd("洋食/", "草莓")).toBe("洋食/草莓/果物/");
  });
  it("ingredientTasteAdd: 奇妙な卵 → 卵/怪诞/ (卵 only if absent)", () => {
    expect(ingredientTasteAdd("洋食/", "奇妙な卵")).toBe("洋食/卵/怪诞/");
    expect(ingredientTasteAdd("洋食/卵/", "奇妙な卵")).toBe("洋食/卵/怪诞/");
  });
  it("ingredientTasteAdd: 獣肉/冰淇淋 add nothing; else adds the name", () => {
    expect(ingredientTasteAdd("洋食/", "獣肉")).toBe("洋食/");
    expect(ingredientTasteAdd("洋食/", "高级食材")).toBe("洋食/高级食材/");
  });
  it("cleanCharaTaste: 得意料理＊X＊ kept only if dish has X/", () => {
    expect(cleanCharaTaste("得意料理＊洋食＊/絢爛/", "洋食/甜/")).toBe("得意料理＊洋食＊/絢爛/");
    expect(cleanCharaTaste("得意料理＊洋食＊/絢爛/", "和食/甜/")).toBe("絢爛/");
  });
  it("cleanCharaTaste: 切れ味 dropped without 野菜/肉/魚", () => {
    expect(cleanCharaTaste("切れ味/", "洋食/甜/")).toBe("");
    expect(cleanCharaTaste("切れ味/", "野菜/")).toBe("切れ味/");
  });
  it("loveAndMotherTags: 恋人×5 / 恋慕×3 / 思慕×1 + 母亲", () => {
    expect(loveAndMotherTags({ koibito: true })).toBe("愛情/愛情/愛情/愛情/愛情/");
    expect(loveAndMotherTags({ renbo: true })).toBe("愛情/愛情/愛情/");
    expect(loveAndMotherTags({ shibo: true, motherly: true })).toBe("母亲的味道/愛情/");
    expect(loveAndMotherTags({})).toBe("");
  });
  it("exDishNamePrefix: first 流派 tag wins, else empty", () => {
    expect(exDishNamePrefix("和食/冥界風/甜/")).toBe("冥界风");
    expect(exDishNamePrefix("洋食/女僕流/")).toBe("女仆流");
    expect(exDishNamePrefix("和食/甜/")).toBe("");
  });
  it("assembleDishTaste folds ingredient + chara tags before できたて", () => {
    const t = assembleDishTaste(dishByNo(101)!, "春之月", {
      ingredientName: "草莓",
      charaTags: "女僕流/",
    });
    expect(t).toContain("草莓/果物/");
    expect(t).toContain("女僕流/");
    expect(t).toContain("できたて/");
  });
});

describe("dish-menu — P3b 种族 taste + effect engine", () => {
  it("raceTasteTags: 天狗(妖怪=5) → 妖力/天狗流/", () => {
    expect(raceTasteTags({ [TALENT_ID.妖怪]: 5 })).toBe("妖力/天狗流/");
  });
  it("raceTasteTags: 仙人(人类=2) → 仙術/; 女仆(追加種族=3) → 女僕流/", () => {
    expect(raceTasteTags({ [TALENT_ID.人类]: 2 })).toBe("仙術/");
    expect(raceTasteTags({ [TALENT_ID.追加種族]: 3 })).toBe("女僕流/");
  });
  it("raceTasteTags: flag races 妖精→生命力 神霊→神力 幽霊→霊障 付喪神→道具の共鳴", () => {
    expect(raceTasteTags({ [TALENT_ID.妖精]: 1 })).toBe("生命力/");
    expect(raceTasteTags({ [TALENT_ID.神霊]: 1 })).toBe("神力/");
    expect(raceTasteTags({ [TALENT_ID.幽霊]: 1 })).toBe("霊障/");
    expect(raceTasteTags({ [TALENT_ID.付喪神]: 1 })).toBe("道具の共鳴/");
  });
  it("raceTasteTags: 恶魔(妖怪=9) → 妖力/魔力/; 小人(10) → 妖力/小人族秘伝の味/", () => {
    expect(raceTasteTags({ [TALENT_ID.妖怪]: 9 })).toBe("妖力/魔力/");
    expect(raceTasteTags({ [TALENT_ID.妖怪]: 10 })).toBe("妖力/小人族秘伝の味/");
  });
  it("raceTasteTags: no race TALENT → empty", () => {
    expect(raceTasteTags({})).toBe("");
  });
  it("applyCharaTasteEngine: 冥界風 付与 和食 + merges LOCALS", () => {
    // dish lacks 洋食/中華 → 冥界風 adds 和食; LOCALS merged at the end.
    const t = applyCharaTasteEngine("米/咸/", "冥界風/");
    expect(t).toContain("和食/");
    expect(t).toContain("冥界風/");
  });
  it("applyCharaTasteEngine: 女僕流 強化 doubles existing 家庭的", () => {
    const t = applyCharaTasteEngine("和食/家庭的/", "女僕流/");
    // 家庭的 appears twice (base + reinforce)
    expect(t.split("家庭的/").length - 1).toBe(2);
  });
  it("applyCharaTasteEngine: 得意料理＊X＊ dropped when dish lacks X (cleanup)", () => {
    expect(applyCharaTasteEngine("洋食/甜/", "得意料理＊和食＊/")).not.toContain("得意料理");
    expect(applyCharaTasteEngine("和食/甜/", "得意料理＊和食＊/")).toContain("得意料理＊和食＊/");
  });
  it("applyCharaTasteEngine: 逆転 swaps 甜→辣 and 简易→丰盛", () => {
    const t = applyCharaTasteEngine("甜/简易/", "逆転/");
    expect(t).toContain("辣/");
    expect(t).not.toContain("甜/");
    expect(t).toContain("丰盛/");
  });
  it("applyCharaTasteEngine: 未知の味 adds a random flavor (rng-gated)", () => {
    // rng.int → 0 always: r=0→n=4, which=0→酸; adds 酸/×4
    const t = applyCharaTasteEngine("和食/", "未知の味/", { rng: { int: () => 0 } });
    expect(t.split("酸/").length - 1).toBe(4);
    // no rng → 未知の味 skipped
    expect(applyCharaTasteEngine("和食/", "未知の味/")).not.toContain("酸/");
  });
});

describe("dish-menu — P4 additiveBonus (GET_ADDITIVE_BONUS)", () => {
  it("栄養強化剤 → -1; wines +2/+3/+4; else 0", () => {
    expect(additiveBonus(518)).toBe(-1); // 栄養強化剤
    expect(additiveBonus(563)).toBe(2); // 莓子酒
    expect(additiveBonus(571)).toBe(2); // 白兰地VS
    expect(additiveBonus(572)).toBe(3); // 白兰地VSOP
    expect(additiveBonus(573)).toBe(4); // 白兰地XO
    expect(additiveBonus(81)).toBe(0); // 平价食材 (not an additive)
  });
});

describe("dish-menu — currentMonth / masterCookingSkill", () => {
  it("currentMonth reads the season (default 春之月)", () => {
    const s = buildSeededGameState();
    expect(currentMonth(s)).toBe("春之月");
    s.time.season = 2;
    expect(currentMonth(s)).toBe("夏之月");
  });
  it("masterCookingSkill reads ABL:料理技能", () => {
    const s = buildSeededGameState();
    s.master.state.ABL[ABL_ID.料理技能] = 7;
    expect(masterCookingSkill(s)).toBe(7);
  });
});
