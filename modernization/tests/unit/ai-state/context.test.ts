import { afterEach, describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { BASE_ID, ABL_ID } from "../../../runtime/state/settlement.js";
import { configureStateTopics, getStateTopics, resetStateTopics, resolveStateContext } from "../../../runtime/ai-state/context.js";
import { setCharaDataTable } from "../../../runtime/state/chara-data.js";

function fixture() {
  const s = buildEmptyGameState();
  s.charas[1] = { charaNum: 1, location: s.master.location, state: emptyCharaSlotState() };
  s.charas[2] = { charaNum: 2, location: s.master.location, state: emptyCharaSlotState() };
  s.charas[1].state.ABL[ABL_ID.料理技能] = 3;
  s.money = 12345;
  return s;
}
afterEach(() => { resetStateTopics(); setCharaDataTable(null); });
describe("semantic state context", () => {
  it.each(["礼物", "喜欢", "做饭"])("retains persistent body state alongside the keyword %s", cue => {
    const state = fixture();
    const slot = state.charas[1]!.state;
    for (const id of [BASE_ID.体力, BASE_ID.気力, BASE_ID.酒気]) {
      slot.MAXBASE[id] = 100;
      slot.BASE[id] = 100;
    }
    slot.BASE[BASE_ID.気力] = 10;
    slot.BASE[BASE_ID.酒気] = 40;
    const before = JSON.stringify(state);
    const r = resolveStateContext({ state, beforeState: state, observer: 1, route: "l1", cue });
    expect(r.facts.find(f => f.id === "1:energy")?.value).toEqual({ value: 10, max: 100 });
    expect(r.facts.find(f => f.id === "1:drunkenness")?.value).toBe("微醺");
    expect(r.facts.map(f => f.id)).toEqual(expect.arrayContaining([
      "1:stamina", "1:energy", "1:alcohol", "1:drunkenness", "1:sleep", "1:overnight",
    ]));
    const directField = cue === "礼物" ? "gifts" : cue === "喜欢" ? "favor" : "cookingSkill";
    expect(r.facts.some(f => f.id === `1:${directField}`)).toBe(true);
    expect(new Set(r.facts.map(f => f.id)).size).toBe(r.facts.length);
    expect(JSON.stringify(state)).toBe(before);
  });
  it("reserves the baseline ahead of optional topics within the output budget", () => {
    const r = resolveStateContext({ state: fixture(), observer: 1, route: "l1",
      cue: "喜欢礼物，工作做饭，衣服天气", maxFacts: 6, maxChars: 1600 });
    expect(r.facts.map(f => f.id).sort()).toEqual([
      "1:alcohol", "1:drunkenness", "1:energy", "1:overnight", "1:sleep", "1:stamina",
    ]);
    expect(r.trace.some(f => f.field === "1:cookingSkill" && f.status === "budget")).toBe(true);
    expect(JSON.stringify(r.facts).length).toBeLessThanOrEqual(1600);
  });
  it("keeps direct keyword hits ahead of high-priority linked topics", () => {
    configureStateTopics([
      { id: "direct", label: "当前问题", aliases: ["拿手"], related: ["linked"], priority: 1, fields: ["cookingSkill"] },
      { id: "linked", label: "关联信息", aliases: [], related: ["direct"], priority: 100, fields: ["calendar"] },
    ]);
    const r = resolveStateContext({ state: fixture(), observer: 1, route: "l1", cue: "拿手", maxFacts: 1 });
    expect(r.facts.map(f => f.id)).toEqual(["1:cookingSkill"]);
  });
  it("does not expand baseline links or override scene suppression and exclusions", () => {
    const common = { state: fixture(), observer: 1, route: "l1" as const, cue: "礼物", excludeFields: ["alcohol"] };
    const r = resolveStateContext(common);
    expect(r.facts.some(f => f.id === "1:energy")).toBe(true);
    expect(r.facts.some(f => f.id === "1:alcohol" || f.id === "1:work")).toBe(false);
    const suppressed = resolveStateContext({ ...common, includeBaseline: false });
    expect(suppressed.facts.some(f => f.id === "1:energy")).toBe(false);
    expect(suppressed.facts.some(f => f.id === "1:gifts")).toBe(true);
    expect(resolveStateContext({ ...common, maxFacts: 0 }).facts).toEqual([]);
  });
  it("does not expose another subject's private body state through the L1 baseline", () => {
    const r = resolveStateContext({ state: fixture(), observer: 1, subjects: [2], route: "l1", cue: "礼物" });
    expect(r.facts).toEqual([]);
  });
  it.each(["l2", "l3"] as const)("retains the existing %s baseline selection", route => {
    const r = resolveStateContext({ state: fixture(), observer: 1, route, cue: "礼物" });
    expect(r.facts.some(f => f.id === "1:gifts")).toBe(true);
    expect(r.facts.some(f => f.id === "1:energy")).toBe(false);
  });
  it("lets creators add canonical named parameters without changing prompts", () => {
    configureStateTopics([{ id: "custom", label: "我的主题", aliases: ["拿手"], related: [], priority: 50, fields: ["ABL.料理技能"] }]);
    expect(resolveStateContext({ state: fixture(), observer: 1, route: "l1", cue: "拿手" }).facts[0]).toMatchObject({ id: "1:ABL.料理技能", value: 3 });
    expect(() => configureStateTopics([{ id: "custom", label: "越权", aliases: [], related: [], priority: 50, fields: ["CFLAG.態度"] }])).toThrow();
  });
  it("uses aliases and bounded cyclic links, with one read per field", () => {
    const result = resolveStateContext({ state: fixture(), observer: 1, route: "l1", cue: "工作很累，做饭如何" });
    expect(result.facts.find(f => f.id === "1:cookingSkill")?.value).toBe(3);
    expect(new Set(result.facts.map(f => f.id)).size).toBe(result.facts.length);
    expect(result.trace.length).toBeLessThan(40);
  });
  it("filters secrets before expansion and never exposes player resources to NPCs", () => {
    configureStateTopics([{ id: "secret", label: "秘密", aliases: ["钱"], related: ["public"], priority: 100, fields: ["money"] },
      { id: "public", label: "时间", aliases: [], related: [], priority: 1, fields: ["calendar"] }]);
    const result = resolveStateContext({ state: fixture(), observer: 1, route: "l1", cue: "钱" });
    expect(result.facts).toEqual([]);
    expect(result.topics.map(t => t.id)).not.toContain("secret");
  });
  it("cannot inspect another character's private stats even in same room", () => {
    const r = resolveStateContext({ state: fixture(), observer: 1, subjects: [2], route: "l2", cue: "身体" });
    expect(r.facts).toEqual([]);
  });
  it("allows explicit director resources with role labels", () => {
    const r = resolveStateContext({ state: fixture(), observer: 0, route: "l3", cue: "钱" });
    expect(r.facts.find(f => f.id === "0:money")).toMatchObject({ value: 12345, visibility: "director" });
  });
  it("reads live same-tick changes and does not mutate state", () => {
    const s = fixture();
    const before = JSON.stringify(s);
    const input = { state: s, observer: 1, route: "l1" as const, cue: "身体" };
    expect(resolveStateContext(input).facts.find(f => f.id === "1:stamina")?.status).toBe("unknown");
    expect(JSON.stringify(s)).toBe(before);
    s.charas[1]!.state.BASE[BASE_ID.体力] = 0;
    expect(resolveStateContext(input).facts.find(f => f.id === "1:stamina")).toMatchObject({ status: "known", value: { value: 0 } });
  });
  it("honors strict output budgets and exclusions", () => {
    const r = resolveStateContext({ state: fixture(), observer: 1, route: "l1", cue: "做饭", maxChars: 240, maxFacts: 1, excludeFields: ["cookingSkill"] });
    expect(r.facts.length).toBeLessThanOrEqual(1);
    expect(JSON.stringify(r.facts).length).toBeLessThanOrEqual(240);
    expect(r.facts.some(f => f.id === "1:cookingSkill")).toBe(false);
  });
  it("hot-reloads aliases without changing resolvers or granting permissions", () => {
    const custom = JSON.parse(JSON.stringify(getStateTopics()));
    custom.find((t: {id: string}) => t.id === "cooking").aliases.push("独门暗号");
    configureStateTopics(custom);
    expect(resolveStateContext({ state: fixture(), observer: 1, route: "l1", cue: "独门暗号" }).facts.some(f => f.id === "1:cookingSkill")).toBe(true);
    expect(() => configureStateTopics([{ ...custom[0], fields: ["arbitrary-field"] }])).toThrow();
    expect(() => configureStateTopics([{ ...custom[0], visibility: "director" }])).toThrow();
  });
  it("rejects missing links and duplicate IDs without replacing active rules", () => {
    const original = getStateTopics();
    expect(() => configureStateTopics([{ ...original[0], related: ["missing"] }])).toThrow();
    expect(getStateTopics()).toBe(original);
    expect(() => configureStateTopics([original[0], original[0]])).toThrow();
  });
  it("exposes the character's own 料理/感性 taste, folded and capped", () => {
    setCharaDataTable({
      1: { foodLike: "甜/甜/洋食/", foodDislike: "辣/", senseLike: "人形/人形/人形/人形/人形/かわいい/", senseDislike: "虫/" },
    });
    const r = resolveStateContext({ state: fixture(), observer: 1, route: "l1", cue: "你喜欢吃什么？" });
    // 别名「吃」把 taste 主题拉进来（cooking 的 related 也指向它）。
    expect(r.topics.map(t => t.id)).toContain("taste");
    expect(r.facts.find(f => f.id === "1:foodTaste")).toMatchObject({
      status: "known",
      value: { likes: [{ tag: "甜", weight: 2 }, { tag: "洋食", weight: 1 }], dislikes: [{ tag: "辣", weight: 1 }] },
    });
    expect(r.facts.find(f => f.id === "1:senseTaste")?.status).toBe("known");
    // 每侧最多 6 条，且截断保留的是**偏向最强**的 6 条（权重降序）。
    const many = Array.from({ length: 9 }, (_, i) =>
      Array.from({ length: i + 1 }, () => `t${i + 1}`).join("/")).join("/");
    setCharaDataTable({ 1: { foodLike: many } });
    const capped = resolveStateContext({ state: fixture(), observer: 1, route: "l1", cue: "吃" });
    const likes = (capped.facts.find(f => f.id === "1:foodTaste")?.value as { likes: Array<{ tag: string; weight: number }> }).likes;
    expect(likes.map(entry => entry.tag)).toEqual(["t9", "t8", "t7", "t6", "t5", "t4"]);
    expect(likes.map(entry => entry.weight)).toEqual([9, 8, 7, 6, 5, 4]);
  });
  it("does not apply the character sheet's 親密 mask to taste", () => {
    // 面板（buildCharaPreference）在 親密 < 3 时把料理口味遮成 [？？？？]；prompt
    // 侧刻意不遮 —— 遮罩约束的是玩家 UI 能看什么，而角色本来就知道自己的口味。
    setCharaDataTable({ 1: { foodLike: "甜/" } });
    const state = fixture();
    expect(state.charas[1]!.state.ABL[ABL_ID.親密] ?? 0).toBeLessThan(3);
    const r = resolveStateContext({ state, observer: 1, route: "l1", cue: "吃" });
    expect(r.facts.find(f => f.id === "1:foodTaste")?.status).toBe("known");
  });
  it("reports no taste for an unseeded charset rather than inventing one", () => {
    const r = resolveStateContext({ state: fixture(), observer: 1, route: "l1", cue: "吃" });
    expect(r.facts.find(f => f.id === "1:foodTaste")).toMatchObject({ status: "unknown", value: null });
  });
});
