import { describe, expect, it } from "vitest";
import type { CommandContext, Rng } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { moriyaOmikujiHandlerEntry } from "../../../../runtime/command/handlers/moriya-omikuji.js";
import { BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, advanceTimeTicks } from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { endDate } from "../../../../runtime/world/date-session.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { getTflag, setTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const ROOM = "守矢神社:社務所";

function context(state: ReturnType<typeof buildEmptyGameState>, values: string[], forced = 0): CommandContext {
  const rng: Rng = { next: () => 0, int: () => forced, pick: <T>(items: readonly T[]) => items[0]! };
  return {
    state,
    actor: 0,
    target: 0,
    commandNo: 435,
    rng,
    now: () => 0,
    promptAnswer: { kind: "pick_sequence", values },
  };
}

function seed() {
  const state = buildEmptyGameState();
  state.master.location = ROOM;
  state.time.tickValue = 600;
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.money = 99999;
  return state;
}

describe("COMF435 守矢神签", () => {
  it("uses the optional fortune charm only on a valid single draw and discards up to five lower slips", () => {
    const state = seed();
    state.items = { [ITEM_ID.開運大紋]: 1 };
    state.moriyaOmikujiBox = [200, 190, 130, 90, 60, 180, 15];
    const prompt = moriyaOmikujiHandlerEntry.prompt!(context(state, ["pay:yen:1"]));
    expect(prompt?.options.map(option => option.id)).toEqual(["charm:use", "charm:keep"]);
    const bad = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:10", "charm:use"]));
    expect(bad.state).toEqual(state);
    const result = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:1", "charm:use"]));
    expect(result.state.items?.[ITEM_ID.開運大紋]).toBeUndefined();
    expect(result.state.moriyaOmikujiBox).toEqual([15]);
    expect(result.events.filter(event => event.kind === "NARRATION" && event.text.includes("开运大纹」发动"))).toHaveLength(5);
    expect(result.state.money).toBe(state.money - 3000);
  });

  it("applies a Hakurei fortune to the same persistent box, spending luck only on skipped slips", () => {
    const state = seed();
    state.moriyaOmikujiBox = [200, 80, 15];
    setTflag(state, TFLAG_ID.幸運補正, 2);
    const result = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:1"]));
    expect(result.state.moriyaOmikujiBox).toEqual([15]);
    expect(getTflag(result.state, TFLAG_ID.幸運補正)).toBe(1);
  });
  it("presents each ten-pull in handover, suspense, reveal order without extra gameplay RNG", () => {
    const state = seed();
    state.moriyaOmikujiBox = [90, 200, 201, 130, 202, 25, 60, 61, 131, 203];
    const ctx = context(state, ["pay:yen:10"]);
    let calls = 0;
    ctx.rng.int = () => { calls += 1; return 0; };
    const result = moriyaOmikujiHandlerEntry.handler(ctx);
    const lines = result.events.filter((e) => e.kind === "NARRATION");
    expect(calls).toBe(10);
    expect(lines[0]!.text).toContain("布施箱");
    for (let draw = 0; draw < 10; draw += 1) {
      expect(lines[1 + draw * 3]!.text).toContain(`第 ${draw + 1} / 10 抽`);
      expect(lines[2 + draw * 3]!.text).toContain("端详");
      expect(lines[3 + draw * 3]!.surface).toBe("omikuji");
    }
    expect(lines[3]!.text).toContain("一整盒黑雷神巧克力");
    expect(lines[6]!.text).toContain("积攒五枚");
    expect(lines[12]!.text).toContain("1/10");
    expect(lines[27]!.text).toContain("2/10");
    expect(lines.at(-1)!.text).toContain("非常感谢");
    expect(state.moriyaOmikujiBox).toHaveLength(10);
    expect(result.state.money).toBe(state.money - 27000);
  });

  it.each([0, 1, 4, 9, 15, 25, 40, 60, 90, 130, 200])("provides the prize scene for slip %i", (value) => {
    const state = seed();
    state.moriyaOmikujiBox = [value];
    const result = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:1"]));
    const reveal = result.events.find((e) => e.kind === "NARRATION" && e.surface === "omikuji");
    expect(reveal?.kind === "NARRATION" && reveal.text.split("\n").length).toBeGreaterThanOrEqual(3);
    expect(reveal?.kind === "NARRATION" && reveal.text).toContain("等奖");
  });

  it("refills an exhausted box midway through ten pulls without awarding an undefined slip", () => {
    const state = seed();
    state.moriyaOmikujiBox = [200];
    const result = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:10", ...Array(8).fill("box:continue")]));
    expect(result.state.moriyaOmikujiBox).toHaveLength(291);
    expect(result.events.filter((e) => e.kind === "NARRATION" && e.surface === "omikuji")).toHaveLength(10);
    expect(result.events.some((e) => e.kind === "NARRATION" && e.text.includes("新的签箱"))).toBe(true);
  });

  it("does not charge, draw or show prize scenes on cancellation or insufficient funds", () => {
    const state = seed();
    const cancel = moriyaOmikujiHandlerEntry.handler(context(state, ["cancel"]));
    expect(cancel.state).toEqual(state);
    expect(cancel.events).toEqual([]);
    state.money = 0;
    const insufficient = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:10"]));
    expect(insufficient.state).toEqual(state);
    expect(insufficient.events).toEqual([]);
  });

  it("registers as a real command", () => {
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    expect(catalog.has(435)).toBe(true);
  });

  it("requires the Moriya shrine office and opening hours", () => {
    const state = seed();
    expect(moriyaOmikujiHandlerEntry.execCheck!(context(state, ["pay:yen:1"])).ok).toBe(true);
    state.master.location = "守矢神社:境内";
    expect(moriyaOmikujiHandlerEntry.execCheck!(context(state, ["pay:yen:1"])).ok).toBe(false);
  });

  it("draws from a persistent 300-slip box and applies the special prize", () => {
    const state = seed();
    const result = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:1"], 0));
    expect(result.outcome).toBe("ok");
    expect(result.state.moriyaOmikujiBox).toHaveLength(299);
    expect(result.state.moriyaOmikujiBox).not.toContain(0);
    expect(result.state.flagStore[FLAG_ID.おみくじ]! & (1 << 3)).toBe(1 << 3);
    expect(result.state.master.state.MAXBASE[BASE_ID.体力]).toBe(50);
  });

  it("charges ten-pulls with the selected currency", () => {
    const state = seed();
    state.money = 27000;
    expect(moriyaOmikujiHandlerEntry.prompt!(context(state, ["pay:yen:10"]))?.question).toContain("第 2 抽");
    expect(moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:10"])).state).toEqual(state);
    const result = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:10", ...Array(9).fill("box:continue")], 0));
    expect(result.outcome).toBe("ok");
    expect(result.state.money).toBe(0);
    expect(result.state.moriyaOmikujiBox).toHaveLength(290);
  });

  it("supports the seal currency", () => {
    const state = seed();
    state.money = 0;
    state.items = { [ITEM_ID.守矢之守札]: 5 };
    const result = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:seals:1"], 1));
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[ITEM_ID.守矢之守札]).toBeUndefined();
  });

  it("issues a ticket first and only starts a date on redemption, even with no money", () => {
    const state = seed();
    state.homeLocation = "神社:自室";
    state.charas[31] = { charaNum: 31, callName: "早苗", location: "守矢神社:本殿", state: emptyCharaSlotState() };
    state.moriyaOmikujiBox = [1, 90];
    const won = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:1"])).state;
    expect(won.flagStore[FLAG_ID.守矢约会権]).toBe(31);
    expect(won.flagStore[FLAG_ID.守矢神簽約会的対象] ?? 0).toBe(0);
    won.money = 0;
    expect(moriyaOmikujiHandlerEntry.prompt!(context(won, []))?.options[0]?.label).toContain("早苗");
    const after = moriyaOmikujiHandlerEntry.handler(context(won, ["redeem"])).state;
    expect(after.dateSession?.partner).toBe(31);
    expect(after.money).toBe(0);
    expect(after.time.tickValue).toBe(605);
    expect(after.moriyaOmikujiBox).toEqual([90]);
    expect(moriyaOmikujiHandlerEntry.execCheck!(context(after, [])).ok).toBe(false);
    endDate(after);
    expect(after.flagStore[FLAG_ID.守矢神簽約会的対象]).toBe(0);
    expect(moriyaOmikujiHandlerEntry.handler(context(after, ["redeem"])).outcome).toBe("noop");
  });

  it("redeems legacy home tickets once and expires the ordinary companion lease", () => {
    const state = seed();
    state.homeLocation = "守矢神社:本殿";
    state.charas[32] = { charaNum: 32, location: ROOM, state: emptyCharaSlotState() };
    state.flagStore[FLAG_ID.守矢神簽約会的対象] = 32;
    const after = moriyaOmikujiHandlerEntry.handler(context(state, ["redeem"])).state;
    expect(after.charas[32]!.state.CFLAG[CFLAG_ID.同行]).toBe(177);
    advanceTimeTicks(after, 177);
    expect(after.flagStore[FLAG_ID.守矢神簽約会的対象]).toBe(0);
    expect(moriyaOmikujiHandlerEntry.handler(context(after, ["redeem"])).outcome).toBe("noop");
  });

  it("replays the box before charging and offers substitutes for a banned winner", () => {
    const state = seed();
    state.charas[31] = { charaNum: 31, location: ROOM, state: emptyCharaSlotState() };
    state.charas[31]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    state.moriyaOmikujiBox = [1];
    const run = (choice: string) => moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:1", choice])).state;
    expect(moriyaOmikujiHandlerEntry.prompt!(context(state, ["pay:yen:1"]))?.question).toContain("一等奖");
    expect(run("31")).toEqual(state);
    expect(run("seals").items?.[ITEM_ID.守矢之守札]).toBe(50);
    expect(run("refund").money).toBe(state.money);
    expect(state.moriyaOmikujiBox).toEqual([1]);
  });

  it("awards a permanent cap and trains only the chosen teacher, breaking ties as in the ERB", () => {
    const state = seed();
    for (const id of [31, 32, 33]) state.charas[id] = { charaNum: id, location: ROOM, state: emptyCharaSlotState() };
    state.moriyaOmikujiBox = [0, 9, 200];
    const after = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:1"])).state;
    expect(after.master.state.BUFF[BASE_ID.体力]).toBeUndefined();
    const trained = moriyaOmikujiHandlerEntry.handler(context(after, ["pay:yen:1", "box:continue"])).state;
    expect(trained.master.state.EXP[EXP_ID.学習経験]).toBe(10);
    expect(trained.charas[33]!.state.EXP[EXP_ID.学習経験]).toBe(5);
    expect(trained.charas[31]!.state.EXP[EXP_ID.会話経験]).toBeUndefined();
  });

  it("awards the second brush completion to cleaning experience", () => {
    const state = seed();
    state.flagStore[FLAG_ID.おみくじ] = (9 << 5) | (1 << 9);
    state.moriyaOmikujiBox = [130];
    const result = moriyaOmikujiHandlerEntry.handler(context(state, ["pay:yen:1"], 0));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.EXP[EXP_ID.清掃経験]).toBe(1);
    expect(result.state.master.state.EXP[0]).toBeUndefined();
  });
});
