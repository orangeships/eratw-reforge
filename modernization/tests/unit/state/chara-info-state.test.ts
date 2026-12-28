/**
 * 角色情报数据层（切片 1）— pure function 单测。
 *
 * 覆盖：
 *   1. `buildCharaInfoSnapshot` BASIC_STATE 头部 MASTER vs NPC 分支
 *   2. `hModeChipOf` 4 档（允许无套 / 既成事實）
 *   3. `evaluateNarrativeParagraphs` 面識 / 恋慕 / 妊娠願望 / 風騷 解锁
 *   4. `computePersonalHistory` 38 类 lockHolds 过滤
 *   5. `recordPersonalHistory` + `runPersonalHistoryReconciliation` 写点语义
 *   6. `evaluateFallRequirements` 5 阶段 status 判定
 *   7. `evaluateSkillTrack` 14 类阈值 + 性别门控
 *   8. `probeKojoOption` kojoMap 命中
 *   9. `buildCharaPreference` 门控（ABL ≥ 5 / ≥ 3）
 */

import { describe, expect, it, beforeAll, afterAll } from "vitest";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type CharaSlotState,
  type GameState,
} from "../../../runtime/state/game-state.js";
import {
  CFLAG_ID,
  TALENT_ID,
  ABL_ID,
  EXP_ID,
  BASE_ID,
} from "../../../runtime/state/settlement.js";
import {
  buildCharaInfoSnapshot,
  buildCharaPreference,
  buildJuelBoard,
  computePersonalHistory,
  evaluateFallRequirements,
  evaluateNarrativeParagraphs,
  evaluateSkillTrack,
  probeKojoOption,
  recordPersonalHistory,
  runPersonalHistoryReconciliation,
} from "../../../runtime/state/chara-info-state.js";
import { Qol_Dates } from "../../../runtime/state/personal-history.js";
import { setCharaDataTable } from "../../../runtime/state/chara-data.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { createAgentRuntimeState, ensureCognitiveState } from "../../../runtime/agent/index.js";

function makeSlot(charaNum: number, callName: string): CharaSlot {
  return { charaNum, callName, location: "神社:境内", homeLocation: "神社:自室", state: emptyCharaSlotState() };
}

/**
 * `Partial<CharaSlotState>` 测试 fixture 的正确形态 — 用 `CFLAG: {...}` 这种嵌套对象，
 * 不能用 `{ [CFLAG_ID.X]: 1 }` 这种 computed key（后者 key 是数字，不是 "CFLAG"）。
 */
function makeGame(
  masterExtra: Record<string, Record<number, number>> = {},
  npcExtra: Record<string, Record<number, number>> = {},
  charaNum = 1,
): GameState {
  const master: CharaSlot = {
    charaNum: 0,
    callName: "主人公",
    location: "神社:自室",
    state: mergeState(masterExtra),
  };
  const npc = makeSlot(charaNum, `NPC${charaNum}`);
  mergeInto(npc.state, npcExtra);
  return {
    time: { tickValue: 1440 + 600, dayIndex: 1, hourOfDay: 10, season: 1, date: 1 },
    master,
    charas: { [charaNum]: npc },
    flagStore: {},
    money: 12345,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function mergeState(extra: Record<string, Record<number, number>>): CharaSlotState {
  const base = emptyCharaSlotState();
  mergeInto(base, extra);
  return base;
}

function mergeInto(target: CharaSlotState, extra: Record<string, Record<number, number>>): void {
  for (const k of Object.keys(extra)) {
    const v = extra[k];
    if (!v) continue;
    (target as Record<string, Record<number, number>>)[k] = { ...target[k as keyof CharaSlotState] as Record<number, number>, ...v };
  }
}

// ---------------------------------------------------------------------------
// 1. buildCharaInfoSnapshot — BASIC_STATE 头部
// ---------------------------------------------------------------------------

describe("buildCharaInfoSnapshot / BASIC_STATE", () => {
  it("MASTER snapshot 含 money + 全 5 个 named bars + relations + ★胜利", () => {
    const state = makeGame();
    const snap = buildCharaInfoSnapshot(state, 0);
    expect(snap).not.toBeNull();
    expect(snap!.header.isMaster).toBe(true);
    expect(snap!.header.money?.current).toBe(12345);
    expect(snap!.header.named.map((n) => n.key)).toEqual(["体力", "気力", "酒", "TSP", "精力"]);
    expect(snap!.header.relations.map((r) => r.key)).toEqual(["好感度", "信頼度", "情緒", "理性", "憤怒"]);
    expect(snap!.header.victory.map((v) => v.key)).toEqual(["弹数", "斗虫", "料理"]);
    expect(snap!.header.favor).toBeUndefined();
    expect(snap!.header.lust).toBeUndefined();
  });

  it("NPC snapshot 含 favor + 3 个 bars (无 TSP/精力) + 欲求不満度", () => {
    const state = makeGame(
      {},
      {
        CFLAG: {
          [CFLAG_ID.好感度]: 12000,
          [CFLAG_ID.信頼度]: 3000,
          [CFLAG_ID.溜まってる度]: 850,
        },
        BASE: {
          [BASE_ID.体力]: 1800,
          [BASE_ID.気力]: 1500,
          [BASE_ID.酒気]: 600,
        },
      },
    );
    const snap = buildCharaInfoSnapshot(state, 1)!;
    expect(snap.header.isMaster).toBe(false);
    expect(snap.header.favor).toEqual({ value: 12000, trust: 3000, id: 1 });
    expect(snap.header.named.map((n) => n.key)).toEqual(["体力", "気力", "酒"]);
    expect(snap.header.lust?.tier).toBe("restless"); // 850 ∈ [800, 1000)
  });

  it("uses a positive fallback cap when an old save has zero MAXBASE", () => {
    const state = makeGame({}, { BASE: { [BASE_ID.体力]: 1800 } });
    state.charas[1]!.state.MAXBASE[BASE_ID.体力] = 0;
    const body = buildCharaInfoSnapshot(state, 1)!.header.named.find((entry) => entry.key === "体力")!;
    expect(body).toEqual({ key: "体力", value: 1800, max: 2000 });
  });

  it("危险日生Ｈ解禁 在 CFLAG:允许无套=2 时触发", () => {
    const state = makeGame({}, { CFLAG: { [CFLAG_ID.允许无套]: 2 } });
    const snap = buildCharaInfoSnapshot(state, 1)!;
    expect(snap.header.hModeChip).toBe("dangerous-day-raw");
    expect(snap.header.hModeChipText).toBe("危险日生Ｈ解禁");
  });

  it("无 H 进展时 chip=none", () => {
    const snap = buildCharaInfoSnapshot(makeGame(), 1)!;
    expect(snap.header.hModeChip).toBe("none");
    expect(snap.header.hModeChipText).toBe("");
  });

  it("欲求不満度 5 档分级", () => {
    const cases: Array<[number, "calm" | "want" | "frustrated" | "restless" | "burning"]> = [
      [0, "calm"],
      [199, "calm"],
      [200, "want"],
      [500, "frustrated"],
      [800, "restless"],
      [1000, "burning"],
      [2000, "burning"],
    ];
    for (const [val, tier] of cases) {
      const state = makeGame({}, { CFLAG: { [CFLAG_ID.溜まってる度]: val } });
      const snap = buildCharaInfoSnapshot(state, 1)!;
      expect(snap.header.lust?.tier, `value=${val}`).toBe(tier);
    }
  });
});

// ---------------------------------------------------------------------------
// 2. evaluateNarrativeParagraphs — 面識 / 恋慕 / 妊娠願望 / 風騷 解锁
// ---------------------------------------------------------------------------

describe("evaluateNarrativeParagraphs", () => {
  it("面識前无任何解锁段", () => {
    const snap = buildCharaInfoSnapshot(makeGame({}, {}), 1)!;
    expect(snap.narrative).toEqual([]);
  });

  it("面識 + 恋慕 + 無知 → 新娘 prose", () => {
    const state = makeGame(
      {},
      {
        CFLAG: { [CFLAG_ID.认识]: 1 },
        TALENT: { [TALENT_ID.恋慕]: 1, [TALENT_ID.無知]: 1 },
      },
    );
    const snap = buildCharaInfoSnapshot(state, 1)!;
    const block = snap.narrative.find((p) => p.id === "npc-love-ignorant");
    expect(block?.text).toMatch(/新娘/);
  });

  it("面識 + 恋慕 + 合意_诶嘿嘿 + 贞操>0 → 贞操锁 (渴求身体)", () => {
    const state = makeGame(
      {},
      {
        CFLAG: { [CFLAG_ID.认识]: 1, [CFLAG_ID.既成事實]: 2 },
        TALENT: { [TALENT_ID.恋慕]: 1, [TALENT_ID.貞操]: 1 },
      },
    );
    const snap = buildCharaInfoSnapshot(state, 1)!;
    expect(snap.narrative.find((p) => p.id === "npc-love-virgin")).toBeDefined();
  });

  it("妊娠願望 + 未面識 → 随机谁都行 prose", () => {
    const state = makeGame({}, { TALENT: { [TALENT_ID.妊娠願望]: 1 } });
    const snap = buildCharaInfoSnapshot(state, 1)!;
    expect(snap.narrative.find((p) => p.id === "npc-preg-unmet")).toBeDefined();
  });

  it("風騷 解锁 → '搔首弄姿' prose", () => {
    const state = makeGame({}, { TALENT: { [TALENT_ID.風騷]: 1 } });
    const snap = buildCharaInfoSnapshot(state, 1)!;
    expect(snap.narrative.find((p) => p.id === "npc-frisky")?.text).toMatch(/搔首弄姿/);
  });

  it("4 档 chip 段各自独立触发", () => {
    const cases: Array<[string, number, number]> = [
      ["npc-raw-ok-danger", 2, 0],
      ["npc-raw-ok", 1, 0],
      ["npc-consent", 0, 1], // fact bit 1 → consent
    ];
    for (const [id, allow, fact] of cases) {
      const state = makeGame(
        {},
        { CFLAG: { [CFLAG_ID.允许无套]: allow, [CFLAG_ID.既成事實]: fact } },
      );
      const snap = buildCharaInfoSnapshot(state, 1)!;
      expect(snap.narrative.find((p) => p.id === id), `allow=${allow} fact=${fact}`).toBeDefined();
    }
  });
});

// ---------------------------------------------------------------------------
// 3. computePersonalHistory — 38 类 lockHolds 过滤
// ---------------------------------------------------------------------------

describe("computePersonalHistory", () => {
  it("未见过面 → 空 history", () => {
    const history = computePersonalHistory(makeGame(), 1);
    expect(history).toEqual([]);
  });

  it("面識 + 绝顶经验>0 → Meet + Orgasm (reconciliation 写入后)", () => {
    const state = makeGame(
      {},
      {
        CFLAG: { [CFLAG_ID.认识]: 1 },
        EXP: { [EXP_ID.絶頂経験]: 1 },
      },
    );
    state.time.dayIndex = 3;
    runPersonalHistoryReconciliation(state);
    const history = computePersonalHistory(state, 1);
    expect(history.map((h) => h.category)).toContain(Qol_Dates.Meet);
    expect(history.map((h) => h.category)).toContain(Qol_Dates.Orgasm);
  });

  it("DeflowerOrgasm / Quad / Quint 不会被 lockHolds 自动加", () => {
    const state = makeGame(
      {},
      {
        CFLAG: { [CFLAG_ID.认识]: 1 },
        EXP: { [EXP_ID.絶頂経験]: 9999, [EXP_ID.射精経験]: 9999 },
      },
    );
    const history = computePersonalHistory(state, 1);
    expect(history.map((h) => h.category)).not.toContain(Qol_Dates.DeflowerOrgasm);
    expect(history.map((h) => h.category)).not.toContain(Qol_Dates.Quad);
  });

  it("TALENT 触发 → 类别标记 unlocked (reconciliation 后)", () => {
    const state = makeGame(
      {},
      { CFLAG: { [CFLAG_ID.认识]: 1 }, TALENT: { [TALENT_ID.自慰狂]: 1 } },
    );
    state.time.dayIndex = 4;
    runPersonalHistoryReconciliation(state);
    const history = computePersonalHistory(state, 1);
    expect(history.map((h) => h.category)).toContain(Qol_Dates.Masturb);
  });
});

// ---------------------------------------------------------------------------
// 4. recordPersonalHistory + runPersonalHistoryReconciliation
// ---------------------------------------------------------------------------

describe("recordPersonalHistory / runPersonalHistoryReconciliation", () => {
  it("首次写入 → 数组 index = dayIndex", () => {
    const state = makeGame();
    recordPersonalHistory(state, 1, Qol_Dates.Orgasm, 7);
    expect(state.charasInfo?.[1]?.[Qol_Dates.Orgasm]).toBe(7);
  });

  it("二次写入相同类别 → 保留首次 dayIndex", () => {
    const state = makeGame();
    recordPersonalHistory(state, 1, Qol_Dates.Orgasm, 5);
    recordPersonalHistory(state, 1, Qol_Dates.Orgasm, 8);
    expect(state.charasInfo?.[1]?.[Qol_Dates.Orgasm]).toBe(5);
  });

  it("reconciliation: 满足 lock 的类别写入当前 dayIndex", () => {
    const state = makeGame(
      {},
      { CFLAG: { [CFLAG_ID.认识]: 1 }, EXP: { [EXP_ID.絶頂経験]: 1 } },
    );
    state.time.dayIndex = 12;
    runPersonalHistoryReconciliation(state);
    // Meet = 0: lock CFLAG:认识≥1 → written; Orgasm = 6: lock EXP:絶頂経験>0 → written
    expect(state.charasInfo?.[1]?.[Qol_Dates.Meet]).toBe(12);
    expect(state.charasInfo?.[1]?.[Qol_Dates.Orgasm]).toBe(12);
  });

  it("reconciliation: 不满足 lock 的类别保持 0", () => {
    const state = makeGame();
    state.time.dayIndex = 4;
    runPersonalHistoryReconciliation(state);
    expect(state.charasInfo?.[1]?.[Qol_Dates.Meet] ?? 0).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 5. evaluateFallRequirements — 5 阶段 status
// ---------------------------------------------------------------------------

describe("evaluateFallRequirements", () => {
  it("无任何 Talents → 思慕/恋慕/炮友/爱欲 全部 pending (爱欲 'infeasible' 因 !hasSexFriend)", () => {
    const reqs = evaluateFallRequirements(makeGame(), 1);
    const stages = reqs.map((r) => `${r.stage}:${r.status}`);
    expect(stages).toContain("yearning:pending");
    expect(stages).toContain("love:pending");
    expect(stages).toContain("sexFriend:pending");
    expect(stages).toContain("lust:infeasible");
  });

  it("恋慕 已有 → love:achieved + deepLove 出现", () => {
    const reqs = evaluateFallRequirements(
      makeGame({}, { TALENT: { [TALENT_ID.恋慕]: 1 } }),
      1,
    );
    const love = reqs.find((r) => r.stage === "love");
    expect(love?.status).toBe("achieved");
    const deepLove = reqs.find((r) => r.stage === "deepLove");
    expect(deepLove).toBeDefined();
  });

  it("炮友 已有 + 爱欲=0 → sexFriend:achieved, love:infeasible", () => {
    const reqs = evaluateFallRequirements(
      makeGame({}, { TALENT: { [TALENT_ID.セフレ]: 1 } }),
      1,
    );
    expect(reqs.find((r) => r.stage === "sexFriend")?.status).toBe("achieved");
    expect(reqs.find((r) => r.stage === "love")?.status).toBe("infeasible");
  });

  it("深恋 (恋慕=2) → deepLove:achieved", () => {
    const reqs = evaluateFallRequirements(
      makeGame({}, { TALENT: { [TALENT_ID.恋慕]: 2 } }),
      1,
    );
    expect(reqs.find((r) => r.stage === "deepLove")?.status).toBe("achieved");
  });
});

// ---------------------------------------------------------------------------
// 6. evaluateSkillTrack — 14 类 + 性别门控
// ---------------------------------------------------------------------------

describe("evaluateSkillTrack", () => {
  it("MASTER 无任何天赋 → 14 项 (含淫乳/淫壶/尻穴狂)", () => {
    const track = evaluateSkillTrack(
      makeGame({}, { TALENT: { [TALENT_ID.性別]: 0 } }), // MASTER 是女性
      0,
    );
    const names = track.map((t) => t.name);
    expect(names).toContain("接吻魔");
    expect(names).toContain("自慰狂");
    expect(names).toContain("子宫口性感");
    expect(names).toContain("音乐知识");
    expect(names).toContain("绝对音感");
    expect(names).toContain("器用な指");
    expect(names).toContain("舌使い");
    expect(names).toContain("淫乳");
    expect(names).toContain("淫壶");
    expect(names).toContain("尻穴狂");
    expect(names).toContain("调合知识");
  });

  it("接吻经验 > 300 → 接吻魔 condition.passed 全 true", () => {
    const track = evaluateSkillTrack(
      makeGame(
        { EXP: { [EXP_ID.接吻経験]: 400 }, ABL: { [ABL_ID.Ｍ感覚]: 6 } },
        {},
        0,
      ),
      0,
    );
    const kiss = track.find((t) => t.name === "接吻魔");
    expect(kiss?.achieved).toBe(false); // 未设置 TALENT
    expect(kiss?.conditions.every((c) => c.passed)).toBe(true);
  });

  it("TALENT 已设置 → achieved = true", () => {
    const track = evaluateSkillTrack(
      makeGame({ TALENT: { [TALENT_ID.音楽知識]: 1 } }, {}, 0),
      0,
    );
    expect(track.find((t) => t.name === "音乐知识")?.achieved).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 7. probeKojoOption — kojoMap 命中
// ---------------------------------------------------------------------------

describe("probeKojoOption", () => {
  it("无 kojoMap → hasOptionPage=false", () => {
    expect(probeKojoOption(makeGame(), 1)).toEqual({ hasOptionPage: false, declaredVariants: [] });
  });

  it("kojoMap 命中含 OPTION topic → hasOptionPage=true", () => {
    const state = makeGame();
    state.readOnlyMetadata = {
      ...mockEmptyWorldSnapshot(),
      kojoMap: [
        {
          charaNum: 1,
          variants: [
            {
              variantCode: null,
              files: [
                { topic: "EVENT_MESSAGE", relPath: "K1.ERB", atFuncCount: 1 },
                { topic: "OPTION", relPath: "K1_option.ERB", atFuncCount: 1 },
              ],
            },
          ],
        },
      ],
    };
    const probe = probeKojoOption(state, 1);
    expect(probe.hasOptionPage).toBe(true);
    expect(probe.declaredVariants).toContain("default");
  });
});

// ---------------------------------------------------------------------------
// 8. buildCharaPreference — ABL 门控
// ---------------------------------------------------------------------------

describe("buildCharaPreference", () => {
  // Seed a minimal chara-data table so the "data present + locked/unlocked"
  // branches are exercised (chara-data seam is empty by default ⇒ no data ⇒
  // every accessor nulls; the lock test asserts NULL-vs-masked, not the
  // legacy hardcoded "data exists, hidden" placeholder).
  beforeAll(() => {
    setCharaDataTable({
      "1": {
        senseLike: "秩序/和風/",
        senseDislike: "混沌/妖術/",
        foodLike: "米/洋食/",
        foodDislike: "辣/怪诞/",
        assistEffect: "",
      },
    });
  });
  afterAll(() => setCharaDataTable(null));

  it("ABL:親密=0 → 全部 mask 但 tags 仍可见（数据已注入）", () => {
    const state = makeGame({}, { ABL: { [ABL_ID.親密]: 0 } });
    const pref = buildCharaPreference(state.charas[1]!, state);
    expect(pref.likes).not.toBeNull();
    expect(pref.likes!.masked).toBe(true);
    // foldTasteTags 排序 weight desc, then tag codepoint asc — 和風 (U+548C)
    // precedes 秩序 (U+79E9).
    expect(pref.likes!.tags).toEqual([
      { tag: "和風", weight: 1, tier: 1 },
      { tag: "秩序", weight: 1, tier: 1 },
    ]);
    expect(pref.foodLikes).not.toBeNull();
    expect(pref.foodLikes!.masked).toBe(true);
  });

  it("ABL:親密=3 → 仅味道解锁; 感性仍 mask", () => {
    const state = makeGame({}, { ABL: { [ABL_ID.親密]: 3 } });
    const pref = buildCharaPreference(state.charas[1]!, state);
    expect(pref.likes!.masked).toBe(true);
    expect(pref.foodLikes!.masked).toBe(false);
  });

  it("ABL:親密=5+ → 全部解锁", () => {
    const state = makeGame({}, { ABL: { [ABL_ID.親密]: 5 } });
    const pref = buildCharaPreference(state.charas[1]!, state);
    expect(pref.likes!.masked).toBe(false);
    expect(pref.foodLikes!.masked).toBe(false);
  });

  it("chara-data bundle 未注入 → 全部 null（无数据，不是 lock）", () => {
    setCharaDataTable(null);
    const state = makeGame({}, { ABL: { [ABL_ID.親密]: 5 } });
    const pref = buildCharaPreference(state.charas[1]!, state);
    expect(pref.likes).toBeNull();
    expect(pref.foodLikes).toBeNull();
  });

  it("CFLAG:喜欢的体位 1..10 → preferredPosition 有 prose", () => {
    for (const tier of [1, 5, 10]) {
      const state = makeGame({}, { CFLAG: { [CFLAG_ID.喜欢的体位]: tier } });
      const pref = buildCharaPreference(state.charas[1]!, state);
      expect(pref.preferredPosition?.tier).toBe(tier);
      expect(pref.preferredPosition?.text.length).toBeGreaterThan(0);
    }
  });

  it("CFLAG:喜欢的体位=0 → 无体位 prose", () => {
    const state = makeGame();
    const pref = buildCharaPreference(state.charas[1]!, state);
    expect(pref.preferredPosition).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 9. snapshot 与 components 完整集成
// ---------------------------------------------------------------------------

describe("snapshot integration", () => {
  it("snapshot 包含所有 6 个核心子结构", () => {
    const state = makeGame(
      {},
      {
        CFLAG: { [CFLAG_ID.认识]: 1 },
        TALENT: { [TALENT_ID.恋慕]: 1, [TALENT_ID.風騷]: 1 },
        ABL: { [ABL_ID.親密]: 5 },
      },
    );
    const snap = buildCharaInfoSnapshot(state, 1)!;
    expect(snap.header).toBeDefined();
    expect(snap.personality).toBeDefined();
    expect(snap.narrative.length).toBeGreaterThan(0);
    expect(snap.preference).toBeDefined();
    // chara-data bundle 未注入 ⇒ likes null（无数据而非 lock）— 现路径属预期。
    expect(snap.battleAbilityDisplay).toBeDefined();
  });

  it("snapshot 含 clothing / juels / expHighlights / abilityGrid / personalHistory", () => {
    const state = makeGame();
    const snap = buildCharaInfoSnapshot(state, 1)!;
    expect(snap.clothing).toBeDefined();
    expect(snap.abilityGrid.length).toBe(7); // 7 行
    expect(snap.juels.length).toBe(16); // 固定宝珠板
    expect(Array.isArray(snap.expHighlights)).toBe(true);
    expect(Array.isArray(snap.personalHistory)).toBe(true);
  });
});

describe("buildCharaPersonality — 性格傾向文本", () => {
  it("CFLAG:性格傾向 → PERSONALITY_TYPE 文本（1弱势/2强势/…），0=空", () => {
    const s2 = makeGame({}, { CFLAG: { [CFLAG_ID.性格傾向]: 2 } });
    expect(buildCharaInfoSnapshot(s2, 1)!.personality.type).toBe("强势系");
    const s0 = makeGame({}, {});
    expect(buildCharaInfoSnapshot(s0, 1)!.personality.type).toBe("");
  });
});

describe("buildJuelBoard", () => {
  it("固定 16 项，末项为否定之珠，读 JUEL 值 + 单位缩写", () => {
    const state = makeGame(
      {},
      { JUEL: { 11: 500, 100: 2_000_000, 12: 1_500_000_000 } }, // 欲情 / 否定 / 屈服
    );
    const board = buildJuelBoard(state, 1);
    expect(board.length).toBe(16);
    expect(board[board.length - 1].label).toBe("否定之珠");
    const 欲情 = board.find((j) => j.label === "欲情之珠")!;
    expect(欲情.value).toBe(500);
    expect(欲情.display).toBe("500");
    const 否定 = board.find((j) => j.label === "否定之珠")!;
    expect(否定.display).toBe("2000k"); // >1e6 → /1000 + k
    const 屈服 = board.find((j) => j.label === "屈服之珠")!;
    expect(屈服.display).toBe("1500m"); // >1e9 → /1e6 + m
  });
});

describe("buildCharaInfoSnapshot / Agent reflection compatibility", () => {
  it("keeps legacy reflection text and exposes audited V2 parts separately", () => {
    const state = makeGame();
    state.agentRuntime = createAgentRuntimeState();
    state.agentRuntime.settings.masterEnabled = true;
    const cognition = ensureCognitiveState(state.agentRuntime, 1);
    cognition.reflections.push({
      id: "legacy",
      createdDay: 0,
      createdTick: 100,
      text: "旧式纯文本反思",
    });
    expect(buildCharaInfoSnapshot(state, 1)!.agentSnapshot).toMatchObject({
      latestReflection: "旧式纯文本反思",
      latestReflectionParts: null,
    });

    cognition.reflections.push({
      id: "v2",
      createdDay: 1,
      createdTick: 1540,
      text: "三段反思兼容摘要",
      parts: {
        attitudeToPlayer: "态度段",
        interestingEvent: "故事段",
        nextTendency: "倾向段",
      },
      auditStatus: "rewritten",
    });
    expect(buildCharaInfoSnapshot(state, 1)!.agentSnapshot).toMatchObject({
      latestReflection: "三段反思兼容摘要",
      latestReflectionParts: {
        attitudeToPlayer: "态度段",
        interestingEvent: "故事段",
        nextTendency: "倾向段",
        auditStatus: "rewritten",
      },
    });
  });
});
