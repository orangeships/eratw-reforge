import { describe, it, expect, vi } from "vitest";
import {
  availableCommands,
  CommandCatalog,
  resolveCommand,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { createAgentRuntimeState } from "../../../../runtime/agent/init.js";
import { resolveCommandDisplayName } from "../../../../runtime/command/display-name.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { tennokoe422HandlerEntry } from "../../../../runtime/command/handlers/tennokoe-422.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { COMMISSION_PROGRESS, ITEM_WOOD, makeIraiId } from "../../../../runtime/state/commission.js";
import { migrateGameState } from "../../../../runtime/state/game-state-migration.js";
import { gatheringLocations } from "../../../../runtime/state/gathering.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, SAVEDATA_KEY, TALENT_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { beginTurnContext, setTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { getCharaMoveSpotTable, setCharaMoveSpotTable } from "../../../../runtime/world/chara-move-spots.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 422, rng, now: () => 0, promptAnswer };
}

/** A 場所_天之声 (PLACE_SKY) location — 賽銭箱 (P3). */
function skyState() {
  const s = buildEmptyGameState();
  s.master.location = "神社:賽銭箱";
  return s;
}

function seedChara(
  s: ReturnType<typeof buildEmptyGameState>,
  charaNum: number,
  callName: string,
  location: string,
) {
  s.charas[charaNum] = { charaNum, callName, location, state: emptyCharaSlotState() };
}

function narration(r: ReturnType<typeof tennokoe422HandlerEntry.handler>): string {
  return r.events.map((e) => (e.kind === "NARRATION" ? e.text : "")).join("\n");
}

const entry = tennokoe422HandlerEntry;
type SkyState = ReturnType<typeof skyState>;
const stage = (state: SkyState, ...values: (number | string)[]) =>
  entry.prompt!(ctx(state, { kind: "pick_sequence", values }));
const run = (state: SkyState, ...values: (number | string)[]) =>
  entry.handler(ctx(state, { kind: "pick_sequence", values }));
const catalog = new CommandCatalog();
catalog.register(entry);
const resolve = (state: SkyState, ...values: (number | string)[]) =>
  resolveCommand({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 422, target: 0, promptAnswer: { kind: "pick_sequence", values } },
    state, { catalog, now: () => 0, rng });

describe("command/handlers/tennokoe-422 (COMF422 天の声を聞く)", () => {
  it("registerDailyHandlers includes the 422 handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(422)).toBe(true);
  });

  // -- execCheck (@COM_ABLE422 + @天之声可) --

  it("only available at a 天之声 room; blocked elsewhere, under time-stop, and 诶嘿嘿==2", () => {
    expect(tennokoe422HandlerEntry.execCheck!(ctx(skyState())).ok).toBe(true);

    const indoor = buildEmptyGameState();
    indoor.master.location = "神社:居間"; // no PLACE_SKY
    expect(tennokoe422HandlerEntry.execCheck!(ctx(indoor)).ok).toBe(false);

    const stopped = skyState();
    stopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(tennokoe422HandlerEntry.execCheck!(ctx(stopped)).ok).toBe(false);

    const hscene = skyState();
    hscene.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(tennokoe422HandlerEntry.execCheck!(ctx(hscene)).ok).toBe(false);
  });

  it("allows the player's home room after the panty altar reward", () => {
    const s = buildEmptyGameState();
    s.homeLocation = "神社:自室";
    s.master.homeLocation = s.homeLocation;
    s.master.location = s.homeLocation;
    s.items = { [ITEM_ID.祭壇]: 1 };
    expect(tennokoe422HandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
  });

  it("shows the upstream menu, with the specific P103 label only at the temple", () => {
    const s = skyState();
    expect(availableCommands(catalog, s, 0)[0]).toMatchObject({ commandNo: 422, usable: true, gateStatus: "complete" });
    expect(resolveCommandDisplayName(422, s, 0)).toBeUndefined();
    expect(entry.stagedPrompt).toBe(true);
    expect(entry.prompt!(ctx(s))?.options.map(o => o.id)).toEqual([0, 1, 2, 3, 4, 10, 11, 12, 13, 100]);
    s.master.location = "命蓮寺:本堂";
    expect(resolveCommandDisplayName(422, s, 0)).toBe("聆听佛声");
    expect(stage(s)?.question).toContain("佛声");
    expect(narration(run(s, 0))).toContain("佛声");
    s.master.location = "神社:本堂";
    expect(resolveCommandDisplayName(422, s, 0)).toBeUndefined();
    expect(stage(s)).toBeNull();
    expect(availableCommands(catalog, s, 0)[0]?.usable).toBe(false);
  });

  it("rechecks action phase, command mode, hiding and the focused target before settlement", () => {
    const s = beginTurnContext(skyState(), 422);
    setTflag(s, TFLAG_ID.调教中COMABLE管理, 0);
    expect(entry.execCheck!(ctx(s)).ok).toBe(false);
    setTflag(s, TFLAG_ID.调教中COMABLE管理, 1);
    setTflag(s, TFLAG_ID.COMABLE管理, 2);
    expect(entry.execCheck!(ctx(s)).ok).toBe(false);
    setTflag(s, TFLAG_ID.COMABLE管理, 3);
    expect(entry.execCheck!(ctx(s)).ok).toBe(true);
    s.flagStore[FLAG_ID.潜伏] = 1;
    expect(stage(s)).toBeNull();
    expect(run(s, 2).outcome).toBe("blocked");
    s.flagStore[FLAG_ID.潜伏] = 0;
    seedChara(s, 1, "甲", s.master.location);
    s.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(entry.execCheck!({ ...ctx(s), target: 1 }).ok).toBe(false);
    expect(entry.execCheck!(ctx(s)).ok).toBe(true);
  });

  // -- handler branches --

  it("找人 (0) reports charas in this map, excludes other maps", () => {
    const s = skyState();
    seedChara(s, 1, "灵梦", "神社:本堂");
    seedChara(s, 2, "帕秋莉", "紅魔館:图书馆");
    const text = narration(tennokoe422HandlerEntry.handler(ctx(s, pickOneAnswer(0))));
    expect(text).toContain("灵梦：神社:本堂");
    expect(text).not.toContain("帕秋莉");
  });

  it("广域找人 (2) reports charas in OTHER maps, grouped, excluding this map", () => {
    const s = skyState();
    seedChara(s, 1, "灵梦", "神社:本堂"); // same map → excluded from broad
    seedChara(s, 2, "帕秋莉", "紅魔館:图书馆"); // other map → included
    const r = tennokoe422HandlerEntry.handler(ctx(s, pickOneAnswer(2)));
    const text = narration(r);
    expect(text).toContain("帕秋莉：紅魔館:图书馆");
    expect(text).not.toContain("灵梦");
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(3);
    expect(s.time.tickValue).toBe(0);
  });

  it("扫除 (1) reports room cleanliness", () => {
    const text = narration(tennokoe422HandlerEntry.handler(ctx(skyState(), pickOneAnswer(1))));
    expect(text).toContain("清洁度");
  });

  it("prioritizes ready commissions, then work, then heat and never highlights dowsing targets", () => {
    const s = skyState();
    for (let id = 1; id <= 6; id++) seedChara(s, id, "来客" + id, "命蓮寺:本堂");
    s.commissions = { offers: {}, slots: [
      { clientId: 1, kind: "common", task: "deliver_person", localId: 8, iraiId: makeIraiId(1, 8), targetCharaNum: 2, acceptedDay: 0, deadlineDay: 3 },
      { clientId: 3, kind: "common", task: "deliver_person", localId: 9, iraiId: makeIraiId(3, 9), targetCharaNum: 4, searchReveal: "hidden", acceptedDay: 0, deadlineDay: 3 },
      { clientId: 5, kind: "common", task: "procure", localId: 14, iraiId: makeIraiId(5, 14), itemId: ITEM_WOOD, itemQty: 5, acceptedDay: 0, deadlineDay: 3 },
    ] };
    for (const slot of s.commissions.slots) {
      const flags = s.charas[slot.clientId]!.state.CFLAG;
      flags[CFLAG_ID.依頼内容] = slot.iraiId;
      flags[CFLAG_ID.依頼状況] = COMMISSION_PROGRESS.Active;
    }
    s.charas[6]!.state.CFLAG[CFLAG_ID.依頼状況] = COMMISSION_PROGRESS.Completed;
    for (const id of [2, 4]) s.charas[id]!.state.CFLAG[CFLAG_ID.行动] = 1;
    for (const id of [2, 4, 5]) s.charas[id]!.state.TCVAR[TCVAR_ID.発情] = 1;
    const text = narration(run(s, 2));
    expect(text).toContain("来客2：命蓮寺:本堂【可推进委托】");
    expect(text).toContain("来客4：命蓮寺:本堂【有工作】");
    expect(text).toContain("来客5：命蓮寺:本堂【发情】");
    expect(text).toContain("来客6：命蓮寺:本堂【可推进委托】");
    s.items = { [ITEM_WOOD]: 5 };
    expect(narration(run(s, 2))).toContain("来客5：命蓮寺:本堂【可推进委托】");
    expect(s.items[ITEM_WOOD]).toBe(5);
  });

  it("lets the ordinary command dialogue route use the focused speaker once, never the tracked character", () => {
    const s = skyState();
    seedChara(s, 1, "甲", s.master.location);
    seedChara(s, 2, "乙", "命蓮寺:本堂");
    const collect = vi.fn(() => [{ text: "听见了吗？", form: "PRINTFORMW" as const, line: 1 }]);
    const deps = { catalog, now: () => 0, rng, dialogueRouter: { collect } };
    const base = { kind: "ISSUE_COMMAND" as const, actor: 0, commandNo: 422, target: 1 };
    const selection = resolveCommand({ ...base, promptAnswer: { kind: "pick_sequence", values: [4, 2, 999] } }, s, deps);
    expect(collect).not.toHaveBeenCalled();
    const result = resolveCommand({ ...base, promptAnswer: { kind: "pick_sequence", values: [3, 8] } }, selection.state, deps);
    expect(collect).toHaveBeenCalledTimes(1);
    expect(collect).toHaveBeenCalledWith(1, 422, expect.anything(), expect.anything());
    expect(result.events.filter(e => e.kind === "DIALOGUE_LINE")).toMatchObject([{ charaNum: 1, text: "听见了吗？" }]);
    expect(narration(result)).toContain("约会经验排行榜");
  });

  it("assigns competition ranks through rank 20 and keeps original hidden-score gaps", () => {
    const s = skyState();
    s.master.state.CFLAG[CFLAG_ID.兒童人数] = 39;
    for (let id = 1; id <= 24; id++) {
      seedChara(s, id, `来客${id}号`, s.master.location);
      s.charas[id]!.state.CFLAG[CFLAG_ID.兒童人数] = 30 - id;
    }
    s.charas[2]!.state.CFLAG[CFLAG_ID.兒童人数] = 29;
    s.charas[4]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    s.charas[21]!.state.CFLAG[CFLAG_ID.兒童人数] = 10;
    const result = run(s, 3, 0);
    const text = narration(result);
    expect(text).toContain("39个孩子");
    expect(text).toContain("第1位　29人　来客1号、来客2号");
    expect(text).not.toContain("第2位");
    expect(text).toContain("第3位　27人");
    expect(text).not.toContain("来客4号");
    expect(text).toContain("第5位　25人");
    expect(text).toContain("第20位　10人　来客20号、来客21号");
    expect(text).not.toContain("来客22号");
    expect(result.state.time.tickValue).toBe(3);
  });

  it("uses the distinct CFLAG and EXP sources, suppressing zero values", () => {
    const s = skyState();
    seedChara(s, 1, "甲", s.master.location);
    seedChara(s, 2, "乙", s.master.location);
    const slot = s.charas[1]!.state;
    const fields = [
      CFLAG_ID.兒童人数, CFLAG_ID.累計膣内精液, CFLAG_ID.累計肛門精液, CFLAG_ID.累計精飲, CFLAG_ID.累計精浴,
      EXP_ID.絶頂経験, EXP_ID.噴乳経験, EXP_ID.自慰経験, EXP_ID.約會経験, EXP_ID.接吻経験,
    ];
    expect(stage(s, 3)?.options.map(o => o.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 100]);
    expect(narration(run(s, 3, 8))).toContain("暂无上榜记录");
    fields.forEach((id, i) => { (i < 5 ? slot.CFLAG : slot.EXP)[id] = i + 1; });
    fields.forEach((_, i) => {
      const text = narration(run(s, 3, i));
      expect(text).toContain(`第1位　${i + 1}${i === 0 ? "人" : i < 5 ? "" : "回"}　甲`);
      expect(text).not.toContain("乙");
    });
  });

  it("only the two upstream returning actions advance time once through the resolver", () => {
    const s = skyState();
    for (const values of [[0], [1], [100], [10, 0]]) {
      expect(resolve(s, ...values).state.time.tickValue).toBe(0);
    }
    for (const values of [[2], [3, 100], [3, 8]]) {
      const result = resolve(s, ...values);
      expect(result.outcome).toBe("ok");
      expect(result.state.time.tickValue).toBe(3);
    }
  });

  it("confirms, reloads and clears the named STALKED slot without moving or activating stealth", () => {
    const s = skyState();
    seedChara(s, 1, "甲", "神社:居間");
    seedChara(s, 2, "乙", "命蓮寺:本堂");
    seedChara(s, 3, "丙", "神社:本堂");
    seedChara(s, 4, "丁", "神社:本堂");
    s.charas[2]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    s.charas[3]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    s.charas[4]!.state.TALENT[TALENT_ID.路人] = 1;
    const before = structuredClone(s);
    expect(stage(s, 4)?.options.map(o => o.id)).toEqual([1, 2, 888, "back"]);
    expect(stage(s, 4, 2)?.question).toContain("乙");
    expect(stage(s, 4, 2, "back")).toEqual(stage(s, 4));
    expect(stage(s, 4, "back")).toEqual(stage(s));
    expect(stage(s, 4, 2, 999)).toBeNull();
    const result = resolve(s, 4, 2, 999);
    expect(s).toEqual(before);
    expect(result.state.dlcSavedata?.[SAVEDATA_KEY.STALKED]).toBe(2);
    expect(result.state.master.location).toBe(s.master.location);
    expect(result.state.time).toEqual(s.time);
    expect(result.state.flagStore[FLAG_ID.潜伏]).toBeUndefined();
    expect(narration(result)).toContain("命蓮寺:本堂");
    const restored = migrateGameState(JSON.parse(JSON.stringify(result.state)), s).state;
    expect(stage(restored)?.options.find(o => o.id === 4)?.detail).toContain("乙");
    const cleared = resolve(restored, 4, 888, 999);
    expect(cleared.state.dlcSavedata?.[SAVEDATA_KEY.STALKED]).toBe(0);
    expect(stage(cleared.state)?.options.find(o => o.id === 4)?.detail).toContain("尚未选择");
  });

  it("fails closed for incomplete, forged, extra and stale choices, including a missing or newly banned target", () => {
    const s = skyState();
    seedChara(s, 7, "林", "神社:居間");
    for (const values of [[], [3], [3, 10], [4, 7], [4, 0, 999], [4, 99, 999], [4, "7", 999],
      [4, 7, 999, 999], [10, -1], [11, -1], [12, 9], [13, 0], [0, 100], ["back"]]) {
      const result = run(s, ...values);
      expect(result.outcome).toBe("blocked");
      expect(result.state).toEqual(s);
    }
    s.dlcSavedata = { [SAVEDATA_KEY.STALKED]: 7 };
    s.charas[7]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    expect(stage(s)?.options.find(o => o.id === 4)?.detail).not.toContain("林");
    expect(run(s, 4, 7, 999).outcome).toBe("blocked");
    delete s.charas[7];
    expect(run(s, 4, 7, 999).outcome).toBe("blocked");
    expect(run(s, 4, 888, 999).state.dlcSavedata?.[SAVEDATA_KEY.STALKED]).toBe(0);
  });

  it.each(["presentation", "L2"])("keeps %s lookups read-only, including replay of a former confirmation", mode => {
    const s = skyState();
    seedChara(s, 1, "甲", "神社:居間");
    seedChara(s, 2, "乙", "神社:本堂");
    s.dlcSavedata = { [SAVEDATA_KEY.STALKED]: 1 };
    if (mode === "presentation") s.aiPresentationActive = true;
    else {
      s.agentRuntime = createAgentRuntimeState();
      s.agentRuntime.settings.masterEnabled = true;
    }
    expect(stage(s, 4)?.options.map(o => o.id)).toEqual([1, 2, "back"]);
    expect(narration(run(s, 4, 2))).toContain("乙：神社:本堂");
    for (const values of [[2], [3, 8], [3, 100], [4, 2], [10, 0], [11, 1], [12, 1], [13, 2]]) {
      const result = run(s, ...values);
      expect(result.outcome).toBe("noop");
      expect(result.state).toEqual(s);
    }
    expect(run(s, 4, 2, 999).outcome).toBe("blocked");
    expect(run(s, 4, 888, 999).outcome).toBe("blocked");
    expect(resolve(s, 3, 8).state.time).toEqual(s.time);
  });

  it("shows the ability grid for the player and existing characters and honors the 出禁 filter", () => {
    const s = skyState();
    seedChara(s, 1, "甲", "神社:本堂");
    seedChara(s, 2, "乙", "神社:本堂");
    s.charas[1]!.state.ABL[ABL_ID.教養] = 4;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 456;
    s.charas[2]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    expect(stage(s, 10)?.options.map(o => o.id)).toEqual([0, 1, "back"]);
    const text = narration(run(s, 10, 1));
    expect(text).toContain("教养 4");
    expect(text).toContain("体力 456");
    expect(run(s, 10, 2).outcome).toBe("blocked");
  });

  it("uses the existing gathering pools, price thresholds and seasonal override without harvesting", () => {
    const s = skyState();
    const groups = gatheringLocations();
    expect(stage(s, 11)?.options.map(o => o.id)).toEqual([...groups.map(g => g.spot), "back"]);
    const group = groups.find(g => g.items.some(item => item.price >= 10000))!;
    const material = group.items.find(item => item.price >= 10000)!;
    s.master.state.ABL[ABL_ID.教養] = 2;
    expect(narration(run(s, 11, group.spot))).not.toContain(material.name);
    s.master.state.ABL[ABL_ID.教養] = 3;
    s.gatheringSeason = 4;
    const result = run(s, 11, group.spot);
    expect(narration(result)).toContain(material.name);
    expect(narration(result)).toContain("冬之月");
    expect(result.state).toEqual(s);
  });

  it("displays the authored fishing guide, masked rarity, season, new moon and spot-specific materials", () => {
    const s = skyState();
    expect(stage(s, 12)?.options.map(o => o.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, "back"]);
    const masked = narration(run(s, 12, 1));
    expect(masked).toContain("拉氏鱥");
    expect(masked).toContain("？？？");
    expect(masked).not.toContain("泷太郎");
    expect(masked).not.toContain("龙涎香");
    s.master.state.ABL[ABL_ID.教養] = 4;
    s.time = { tickValue: 1200, dayIndex: 0, hourOfDay: 20, season: 4, date: 1 };
    const winter = narration(run(s, 12, 1));
    expect(winter).toContain("西太公鱼　★★★★（本季可钓）");
    expect(winter).toContain("泷太郎　Ex!（本季可钓）");
    expect(winter).not.toContain("跳蛋");
    expect(winter).toContain("冰之鳞");
    s.time.date = 15;
    s.time.season = 2;
    expect(narration(run(s, 12, 1))).toContain("泷太郎　Ex!（非当季）");
    expect(narration(run(s, 12, 8))).toContain("龙涎香、青蛙");
    expect(narration(run(s, 12, 3))).toContain("龙之爪");
  });

  it("distinguishes home, favorite, allowed and unknown regions without changing movement", () => {
    const s = skyState();
    seedChara(s, 1, "甲", "神社:本堂");
    const slot = s.charas[1]!;
    slot.homeLocation = "神社:居間";
    slot.state.CFLAG[CFLAG_ID.よく行く地域] = 2;
    slot.state.CFLAG[CFLAG_ID.移動率補正] = 6;
    slot.state.CFLAG[CFLAG_ID.移動節度] = -3;
    const previous = getCharaMoveSpotTable();
    try {
      setCharaMoveSpotTable(null);
      expect(narration(run(s, 13, 1))).toContain("暂无资料");
      setCharaMoveSpotTable({ generatedAt: "", spotNames: [], byChara: { "1": { pIds: [520], wildcard: false } } });
      const result = run(s, 13, 1);
      const text = narration(result);
      expect(text).toContain("移率 6　分寸 -3");
      expect(text).toContain("☆博麗神社");
      expect(text).toContain("◎人間之里");
      expect(text).toContain("○魔法之森");
      expect(text).not.toContain("○命蓮寺");
      expect(result.state).toEqual(s);
    } finally {
      setCharaMoveSpotTable(previous);
    }
  });
});
