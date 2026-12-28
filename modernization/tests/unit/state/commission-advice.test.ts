import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createAgentRuntimeState } from "../../../runtime/agent/init.js";
import { comf367HandlerEntry } from "../../../runtime/command/handlers/commission.js";
import { pickOneAnswer } from "../../../runtime/command/prompt.js";
import { createRng } from "../../../runtime/command/rng.js";
import type { CommandContext } from "../../../runtime/command/types.js";
import { KojoCache } from "../../../runtime/kojo/kojo-cache.js";
import { readNodeKojoTextSync } from "../../../runtime/kojo/node-index.js";
import type { DialogueRouter } from "../../../runtime/kojo/types.js";
import { setCharaDataTable } from "../../../runtime/state/chara-data.js";
import {
  acceptCommission, commissionStatus, COMMISSION_DEFS, COMMISSION_PROGRESS, findSlotByClient, setNewCommission,
} from "../../../runtime/state/commission.js";
import { adviceCombatBand, canAskAboutPrayer, drawGiftAdvice } from "../../../runtime/state/commission-advice.js";
import { adviceFor, adviceProduce } from "../../../runtime/state/commission-challenges.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { reviewGift, setGiftCatalog, type GiftCatalog } from "../../../runtime/state/gifts.js";
import { ABL_ID, advanceTimeTicks, CFLAG_ID, EXP_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { getTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { setRelationTable } from "../../../runtime/world/relation.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

const root = new URL("../../../../", import.meta.url);
const upstream = new URL("eratw-sub-modding-main/", root);
const game = new URL("web/app/game/", root);
const json = (name: string) => JSON.parse(readFileSync(new URL(name, game), "utf8"));

afterEach(() => {
  setGiftCatalog(null);
  setCharaDataTable(null);
  setRelationTable(null);
});

function setup(id = 1) {
  const state = buildSeededGameState();
  state.master.location = "神社:境内";
  state.master.callName = "主角";
  for (const charaNum of [id, 11]) {
    state.charas[charaNum] = {
      charaNum, callName: charaNum === 11 ? "魔理沙" : `角色${id}`,
      location: state.master.location, state: emptyCharaSlotState(),
    };
  }
  const def = COMMISSION_DEFS.find(d => d.kind === "common" && d.localId === 16)!;
  expect(setNewCommission(state, id, def, COMMISSION_PROGRESS.Offered, createRng(2))).toBe(true);
  const slot = acceptCommission(state, id)!;
  const context = (s: GameState, key?: string, router?: DialogueRouter): CommandContext => ({
    state: s, commandNo: 367, actor: 0, target: id, rng: createRng(1), now: () => 1,
    ...(key && { promptAnswer: pickOneAnswer(key) }), ...(router && { dialogueRouter: router }),
  });
  return { state, slot, context };
}

function only(...ids: number[]): Pick<DialogueRouter, "resolveIraiKojoDetailed"> {
  const excluded = Array.from({ length: 26 }, (_, i) => i).filter(n => !ids.includes(n));
  return {
    resolveIraiKojoDetailed: () => ({
      status: "resolved", effects: [], lines: [], diagnostics: [], unsupportedEffects: [], unsupportedPredicates: [],
      advice: { kind: "rate", percent: 0, excluded },
    }),
  };
}

function catalog(suitable = true): GiftCatalog {
  const mains: GiftCatalog["mains"] = {}, adjects: GiftCatalog["adjects"] = {};
  for (let id = 10; id < 530; id++) {
    mains[id] = { id, name: "礼品" + id, price: 2000, sellArea: 0, sense: suitable && id % 2 ? "星/" : "" };
  }
  for (let id = 100; id < 2200; id++) {
    adjects[id] = { id, name: "精致的", price: 100, sellArea: 0, sense: "" };
  }
  return { mains, adjects };
}

describe("一般依頼16 gift recommendations", () => {
  it("asks about a compatible friend, including exactly 700 points, without buying a gift", () => {
    const { state, slot, context } = setup();
    setRelationTable({ 1: { 11: 101 } });
    setCharaDataTable({ 11: { senseLike: "星/星/星/星/" } });
    setGiftCatalog(catalog());
    state.charas[1]!.state.CFLAG[CFLAG_ID.性格傾向] = 2;
    state.charas[11]!.location = "魔法之森:魔理沙自室";
    let topic = adviceFor(state, slot);
    for (let seed = 0; seed < 100 && !topic.key.includes("-gift-"); seed++) {
      slot.sub = seed;
      topic = adviceFor(state, slot);
    }
    expect(topic.question).toBe("送给魔理沙的礼物哪个更好啊？");
    expect(topic.fixed).toBe(false);
    expect(new Set(topic.options).size).toBe(3);
    for (const [i, name] of topic.options.entries()) {
      const main = Number(name.replace("精致的礼品", ""));
      expect(reviewGift(state, 11, 100, main).score).toBe(i === topic.preferred - 1 ? 700 : 500);
    }
    const loaded = migrateGameState(state, state).state;
    const before = structuredClone(loaded);
    const prompt = comf367HandlerEntry.prompt!(context(loaded))!;
    expect(prompt.options.map(option => option.label)).toEqual(topic.options);
    expect(loaded).toEqual(before);
    const key = `${topic.key}-${topic.preferred - 1}`;
    const bad = structuredClone(loaded);
    bad.kojoAffinities = { 1: { 11: 100 } };
    for (const test of [context(loaded), context(bad, key), context({ ...loaded, aiPresentationActive: true }, key)]) {
      const result = comf367HandlerEntry.handler(test);
      expect(result.outcome).toBe("blocked");
      expect(result.state).toEqual(test.state);
    }
    const done = comf367HandlerEntry.handler(context(loaded, key));
    expect(done.outcome).toBe("ok");
    expect(done.state.time.tickValue - loaded.time.tickValue).toBe(15);
    expect(done.state.master.state.EXP[EXP_ID.会話経験]).toBe(5);
    expect(done.state.gifts).toEqual(loaded.gifts);
    expect(done.state.money).toBe(loaded.money);
    const elapsedOnly = structuredClone(loaded);
    advanceTimeTicks(elapsedOnly, 10);
    advanceTimeTicks(elapsedOnly, 5);
    expect(done.state.charas[11]).toEqual(elapsedOnly.charas[11]);
    expect(adviceProduce.reduce((n, item) => n + (done.state.items?.[item.cropId] ?? 0), 0)).toBe(1);
    expect(done.events.filter(e => e.kind === "NARRATION" && e.origin === "commission-reward")).toHaveLength(1);
    expect(commissionStatus(done.state, 1)).toBe(COMMISSION_PROGRESS.EndedSuccess);
    expect(findSlotByClient(done.state, 1)).toBeFalsy();
    expect(comf367HandlerEntry.handler(context(done.state, key)).outcome).toBe("blocked");
  });

  it("uses directional per-save affinities and falls back for an impossible, missing or excluded gift", () => {
    const { state, slot } = setup();
    setRelationTable({ 11: { 1: 200 }, 1: { 11: 100, 1: 195 } });
    setCharaDataTable({ 11: { senseLike: "星/星/星/星/" } });
    setGiftCatalog(catalog());
    const gift = () => drawGiftAdvice(state, 1, createRng(9), 0, []);
    expect(gift()).toBeUndefined();
    state.kojoAffinities = { 1: { 11: 150 } };
    expect(gift()?.friend).toBe(11);
    expect(adviceFor(state, slot, only(23)).question).toContain("送给魔理沙");
    expect(adviceFor(state, slot, only(21)).question).toContain("最初的伙伴");
    setGiftCatalog(catalog(false));
    expect(gift()).toBeUndefined();
    expect(adviceFor(state, slot, only(23)).options.every(Boolean)).toBe(true);
    setGiftCatalog(null);
    expect(gift()).toBeUndefined();
  });

  it("keeps the previous question bank, answer and random sequence with either AI switch", () => {
    const { state, slot } = setup();
    state.aiPresentationActive = true;
    const baseline = Array.from({ length: 40 }, (_, sub) => adviceFor(state, { ...slot, sub }));
    state.kojoAffinities = { 1: { 11: 190 } };
    setCharaDataTable({ 1: { senseLike: "火/知的/" }, 11: { senseLike: "星/星/星/星/" } });
    setGiftCatalog(catalog());
    const rerun = () => baseline.map((_, sub) => adviceFor(state, { ...slot, sub }, only(23)));
    expect(rerun()).toEqual(baseline);
    delete state.aiPresentationActive;
    state.agentRuntime = createAgentRuntimeState();
    state.agentRuntime.settings.masterEnabled = true;
    expect(rerun()).toEqual(baseline);
  });

  it("can draw a real gift for a real friend using the installed catalogs", () => {
    const { state, slot } = setup();
    setRelationTable(json("relation.bundle.json"));
    setGiftCatalog(json("gift-catalog.bundle.json"));
    setCharaDataTable(json("chara-data.bundle.json"));
    const topic = adviceFor(state, slot, only(0, 23, 24, 25));
    expect(topic.question).toContain("送给魔理沙");
    expect(new Set(topic.options).size).toBe(3);
    expect(topic.options.every(name => name && !/[%{}]/.test(name))).toBe(true);
  });
});

describe.skipIf(!existsSync(upstream) || !existsSync(new URL("kojo-index.json", game)))("IRAI16 personal questions", () => {
  let cache: KojoCache;
  it.each([
    [30, "", "神明", 2], [59, "1", "图书馆", 0], [105, "", "魔界人", 4], [111, "", "新的符卡叫什么", 0],
  ] as const)("validates the source question and plays the result for K%i", (id, variant, phrase, branch) => {
    const { state, slot, context } = setup(id);
    cache ??= new KojoCache(json("kojo-index.json"), fileURLToPath(upstream), {
      readText: readNodeKojoTextSync, nameResolver: n => `角色${n}`,
    });
    state.selectedKojoVariants = { [id]: variant };
    state.charas[id]!.state.TALENT[TALENT_ID.思慕] = 1;
    state.charas[id]!.state.TALENT[TALENT_ID.恋人] = 1;
    if (id === 105) {
      for (const charaNum of [48, 102, 103]) {
        state.charas[charaNum] = { charaNum, callName: `角色${charaNum}`, location: "", state: emptyCharaSlotState() };
        state.charas[charaNum]!.state.CFLAG[CFLAG_ID.认识] = 1;
      }
    }
    let topic = adviceFor(state, slot, cache);
    for (let i = 0; i < 240 && !topic.question.includes(phrase); i++) {
      slot.sub = i;
      topic = adviceFor(state, slot, cache);
    }
    expect(topic.question).toContain(phrase);
    expect(topic.key).toContain("-personal-");
    expect(topic.question).not.toMatch(/\\n|[%{}]/);
    expect(topic.branch ?? 0).toBe(branch);
    const tflag = TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐;
    expect(getTflag(state, tflag)).toBe(0);
    const pick = topic.preferred <= 3 ? topic.preferred - 1 : topic.preferred === 4 ? 1 : 0;
    const answer = context(state, `${topic.key}-${pick}`, cache);
    const done = comf367HandlerEntry.handler(answer);
    expect(done.outcome).toBe("ok");
    expect(getTflag(done.state, tflag)).toBe(branch);
    expect(commissionStatus(done.state, id)).toBe(COMMISSION_PROGRESS.EndedSuccess);
    const lines = done.events.filter(event => event.kind === "DIALOGUE_LINE" && event.charaNum === id);
    // K59's author supplied the questions but returned 0 for every reaction.
    if (id === 59) expect(lines).toHaveLength(0);
    else expect(lines.length).toBeGreaterThan(0);
  });

  it.each([[105, "魔界人"], [111, "冬天干什么"]] as const)(
    "restarts the ineligible personal branch for K%i before the final RETURN 1", (id, phrase) => {
      const { state, slot } = setup(id);
      cache ??= new KojoCache(json("kojo-index.json"), fileURLToPath(upstream), {
        readText: readNodeKojoTextSync, nameResolver: n => `角色${n}`,
      });
      state.selectedKojoVariants = { [id]: "" };
      state.charas[id]!.state.TALENT[TALENT_ID.恋人] = 1;
      state.time.season = 1;
      for (let seed = 0; seed < 35; seed++) {
        const result = cache.resolveIraiKojoDetailed(id, "TARGET", "口上専用", slot.iraiId, state, createRng(seed));
        expect(result.advice?.kind).toBe("topic");
        if (result.advice?.kind === "topic") expect(result.advice.question).not.toContain(phrase);
      }
    },
  );
});

describe("IRAI16 individual preferences", () => {
  it("honors ordered preferences, tribe, appearance, and response before random answers", () => {
    const { state, slot } = setup(51);
    const { ABL, TALENT, CFLAG } = state.charas[51]!.state;
    CFLAG[CFLAG_ID.性格傾向] = 4;
    TALENT[TALENT_ID.酒耐性] = 1;
    TALENT[TALENT_ID.妖怪] = 6;
    TALENT[TALENT_ID.応答] = 1;
    ABL[ABL_ID.教養] = 3;
    setCharaDataTable({ 51: { senseLike: "かわいい/知的/妖術/派手/緑/青/雷/", foodLike: "洋食/和食/" } });
    const question = (id: number) => adviceFor(state, slot, only(id));
    expect([4, 5, 6, 7, 8, 10, 11, 12, 13, 21, 22].map(id => question(id).preferred))
      .toEqual([3, 3, 2, 3, 2, 2, 1, 1, 2, 1, 1]);
    expect(question(4).question).toContain("你怎么看？");
    expect(question(13).options).toEqual(["喜欢现在的发型", "单马尾", "长发"]);
    TALENT[TALENT_ID.汚臭耐性] = -1;
    TALENT[TALENT_ID.胆量] = -1;
    expect(question(7).preferred).toBe(1);
    expect(question(13).preferred).toBe(1);
  });

  it("uses the client's original combat group and music affiliation even after training", () => {
    const { state, slot } = setup(70);
    state.charas[70]!.state.ABL[ABL_ID.战斗能力] = 6;
    expect(adviceFor(state, slot, only(1, 2, 9))).toMatchObject({ preferred: 3, question: "哪种东方曲最好呐？" });
    expect(canAskAboutPrayer(1)).toBe(false);
    expect(canAskAboutPrayer(55)).toBe(false);
    expect(canAskAboutPrayer(33)).toBe(false);
    expect(canAskAboutPrayer(110)).toBe(false);
    expect(canAskAboutPrayer(70)).toBe(true);
    const reimu = setup(1);
    expect(adviceFor(reimu.state, reimu.slot, only(2, 14)).options).toEqual(["分散弹幕", "封位弹幕", "诱导弹幕"]);
  });

  it("draws autumn's decoys from winter and summer and never shows a blank winter flower", () => {
    const { state, slot } = setup(70);
    state.time.season = 3;
    const crops = adviceFor(state, slot, only(16));
    expect(crops.options[crops.preferred - 1]).toMatch(/^(茄子|马铃薯|南瓜)$/);
    expect(crops.options.filter((_, i) => i !== crops.preferred - 1)).toEqual([
      expect.stringMatching(/^(白菜|胡萝卜|葱)$/), expect.stringMatching(/^(黄瓜|番茄|洋葱)$/),
    ]);
    state.time.season = 4;
    const flowers = adviceFor(state, slot, only(16, 17));
    expect(flowers.question).toContain("花盆");
    expect(flowers.options.every(Boolean)).toBe(true);
  });

  const csv = new URL("CSV/Chara/", upstream);
  it.skipIf(!existsSync(csv))("matches the CSVABL combat band of every upstream character", () => {
    const names = readdirSync(csv).filter(name => /^Chara\d+.*\.csv$/i.test(name));
    expect(names.length).toBeGreaterThan(160);
    for (const name of names) {
      const id = Number(/^Chara(\d+)/i.exec(name)![1]);
      const text = readFileSync(new URL(name, csv), "utf8");
      const value = Number(/^能力,戦闘能力,(\d+)/m.exec(text)?.[1] ?? 0);
      expect(adviceCombatBand(id), name).toBe(value >= 5 ? 5 : value > 0 ? 1 : 0);
    }
  });
});
