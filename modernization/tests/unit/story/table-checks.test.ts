import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { ABL_ID, BASE_ID } from "../../../runtime/state/settlement.js";
import { previewTableAttempt, sceneChecks, tableCategories, tableGrade } from "../../../runtime/story/table-checks.js";
import { tableCheck, tableRoll, tableRecap, type TableTurn } from "../../../runtime/story/table-turn.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function fixture(hour = 11, location = "神社:境内"): GameState {
  const master = { charaNum: 0, location, callName: "我", state: emptyCharaSlotState() };
  master.state.BASE[BASE_ID.体力] = 200;
  return { time: { tickValue: hour * 60, dayIndex: 0, hourOfDay: hour, season: 1, date: 1 },
    master, charas: {}, flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot() };
}

describe("table action checks", () => {
  it("reserves six independent checks for a whole scene without advancing the world", () => {
    const state = fixture();
    const before = structuredClone(state);
    const pool = sceneChecks(state, "scene:1", "去村子里看看");
    expect(pool.map(check => check.label)).toEqual(["战斗", "感知", "潜行", "社交", "移动", "知识"]);
    expect(pool).toEqual(sceneChecks(state, "scene:1", "去村子里看看"));
    expect(pool).not.toEqual(sceneChecks(state, "scene:2", "去村子里看看"));
    expect(pool.find(check => check.method === "perception")).toEqual(tableCheck(state, "scene:1", 0, { action: "比对脚印" }));
    expect(state).toEqual(before);
  });

  it("leaves speech and safe moves alone, preserving explicit rolls", () => {
    const state = fixture();
    for (const action of ["点点头", "端起茶杯", "敲门", "我不撞门", "我不会再撞门", "她在撬门", "「有人在跟踪我」",
      "听说有人撬锁", "让她偷看", "我问她：谁在偷听？", "如果去偷看，会怎么样？", "我不想冒充她", "轻声说：“别偷看。”", "劝她别追上去"]) {
      expect(tableCheck(state, "test", 0, { action }), action).toBeUndefined();
    }
    expect(tableCheck(state, "test", 0, { action: "敲门", die: "优势" })?.text).toBe(tableRoll("test", 0, "优势"));
  });

  it("uses six independent categories without turning a character ability into a universal bonus", () => {
    const state = fixture();
    const { ABL } = state.master.state;
    ABL[ABL_ID.戦闘能力] = 3;
    ABL[ABL_ID.教養] = 2;
    ABL[ABL_ID.話術技能] = 4;
    const before = structuredClone(state);
    const read = (action: string) => tableCheck(state, "test", 0, { action })!;
    const force = read("硬推门");
    expect(Object.values(tableCategories).map(c => c.name)).toEqual(["战斗", "感知", "潜行", "社交", "移动", "知识"]);
    expect(force.method).toBe("combat");
    expect(read("先贴着门听听里面的动静再撞门").method).toBe("perception");
    expect(read("谎称自己是送信的").method).toBe("social");
    expect(read("劝说她别追上去").method).toBe("social");
    expect(read("辨别笔迹").method).toBe("perception");
    expect(read("悄悄跟过去，回头再说").method).toBe("stealth");
    expect(read("辨认信上的字迹").method).toBe("perception");
    expect(read("撬开门锁").method).toBe("knowledge");
    expect(read("翻墙逃走").method).toBe("movement");
    expect(read("观察脚印").receipt).toEqual(read("辨认信上的字迹").receipt);
    expect(force.receipt.total).toBe(force.receipt.roll);
    expect(read("强推大门").receipt.roll).toBe(force.receipt.roll);
    expect(state).toEqual(before);
    state.master.state.BASE[BASE_ID.体力] = 80;
    expect(read("撞门").text).toContain("疲劳-2");
  });

  it("opposes hiding and studying outdoors at night without penalizing an indoor scene", () => {
    const outside = fixture(21);
    const inside = fixture(21, "神社:居間");
    expect(tableCheck(outside, "night", 0, { action: "潜入院子" })?.text).toContain("夜色+2");
    expect(tableCheck(outside, "night", 0, { action: "辨认信上字迹" })?.text).toContain("昏暗-2");
    expect(tableCheck(inside, "night", 0, { action: "辨认信上字迹" })?.receipt.situation).toBe(0);
  });

  it("applies an observation to the same everyday object but not to a different topic", () => {
    const state = fixture();
    const check = (action: string) => tableCheck(state, "tea", 0, { action }, [], "对着光辨认杯口的痕迹");
    expect(check("趁她不注意换掉茶盏")?.text).toContain("线索+2");
    expect(check("偷看账本")?.receipt.situation).toBe(0);
  });

  it("has the five Narrative Engine D20 bands and a roll-free preview", () => {
    expect([1,2,3,6,7,15,16,19,20].map(tableGrade)).toEqual([
      "catastrophe","catastrophe","failure","failure","success","success","triumph","triumph","boon",
    ]);
    const state = fixture();
    const action = "我来挑掉茶梗";
    expect(previewTableAttempt(action)).toEqual({ name: "知识", difficulty: 7 });
    expect(previewTableAttempt("你能解开死结吗？")).toBeUndefined();
    expect(tableCheck(state, "tea", 0, { action }, [], "辨认茶梗卡在哪儿"))
      .toMatchObject({ method: "knowledge", receipt: { situation: 2, difficulty: 7 } });
  });

  it("only rewards a successful related setup, carries the same die into the recap and never archives rendering data", () => {
    const state = fixture();
    const turns: TableTurn[] = [{ action: "侧耳听门后的动静", scene: "脚步声往远处去了。" },
      { action: "撬开门锁", scene: "铜片发出轻响。", lines: [{ speakerId: 999, text: "不能进入回顾" }] }];
    const keys = Array.from({ length: 64 }, (_, i) => "scene" + i);
    const get = (owner: string) => tableCheck(state, owner, 1, turns[1]!, turns)!;
    const good = keys.find(key => get(key).receipt.situation === 2)!;
    const bad = keys.find(key => get(key).receipt.situation === 0)!;
    expect(tableCheck(state, good, 0, turns[0]!)!.receipt.total).toBeGreaterThanOrEqual(7);
    expect(tableCheck(state, bad, 0, turns[0]!)!.receipt.total).toBeLessThan(7);
    expect(get(good).text).toContain("线索+2");
    const recap = tableRecap(turns, good, state)!;
    expect(recap[2]).toBe("你尝试「撬开门锁」 · " + get(good).text);
    expect(recap.join(" ")).not.toContain("不能进入回顾");
    expect(tableCheck(state, good, 1, { action: "偷看那封信" }, turns)?.receipt.situation).toBe(0);
    expect(tableCheck(state, good, 1, turns[1]!, [{ action: "我知道门后没动静", scene: "门没有变化。" }])?.receipt.situation).toBe(0);
  });
});
