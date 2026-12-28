/**
 * Phase 7.5 (§3E follow-up) — `serve-drink` handler (`COMF332 お酒をふるまう`),
 * parallel to `serve-meal.test.ts`. Faithful to `COMF332 お酒をふるまう.ERB`
 * (non-DLC, non-说服 path).
 *
 * Pins: execCheck (@COM_ABLE332 gates), the serve path (EFFECT + DOWNBASE
 * master + consume + DRUNKEN master/target + COM332_1 + TIME/同行), the
 * three refusal arms (烂酔奸 / 酒気>2/3 / 酒耐性==-2 说服-deferred), and
 * the 酒一覧表示 auto-pick (first drinkable alcohol).
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { serveDrinkHandlerEntry } from "../../../../runtime/command/handlers/serve-drink.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag } from "../../../../runtime/state/tflag.js";
import type { PromptAnswer } from "../../../../runtime/command/prompt.js";
import { addItem, itemCount } from "../../../../runtime/state/items.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const zeroRng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T,>(a: readonly T[]) => a[0]!,
};

function seedNpc(
  state: ReturnType<typeof buildEmptyGameState>,
  charaNum: number,
  opts: {
    酒耐性?: number;
    睡眠?: boolean;
    陪睡中?: boolean;
    妊娠?: boolean;
    烂酔奸?: number;
    不會喝酒?: number;
    恋慕?: boolean;
  } = {},
) {
  const loc = "神社:居間";
  state.master.location = loc;
  const st = emptyCharaSlotState();
  if (opts.酒耐性 !== undefined) st.TALENT[TALENT_ID.酒耐性] = opts.酒耐性;
  if (opts.睡眠) st.CFLAG[CFLAG_ID.睡眠] = 1;
  if (opts.陪睡中) st.CFLAG[CFLAG_ID.陪睡中] = 1;
  if (opts.妊娠) st.CFLAG[CFLAG_ID.妊娠自覚状態] = 1;
  if (opts.烂酔奸 !== undefined) st.CFLAG[CFLAG_ID.烂酔奸] = opts.烂酔奸;
  if (opts.不會喝酒 !== undefined) st.CFLAG[CFLAG_ID.不會喝酒] = opts.不會喝酒;
  if (opts.恋慕) st.TALENT[TALENT_ID.恋慕] = 1;
  st.MAXBASE[BASE_ID.酒気] = 1000;
  state.charas[charaNum] = { charaNum, location: loc, state: st };
  return state;
}

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  opts: { target?: number; rng?: Rng; promptAnswer?: PromptAnswer } = {},
): CommandContext {
  return {
    state,
    actor: 0,
    target: opts.target ?? 1,
    commandNo: 332,
    rng: opts.rng ?? zeroRng,
    now: () => 0,
    promptAnswer: opts.promptAnswer,
  };
}

/** A state with an awake 酒耐性=0 TARGET + 1 浊酒 in inventory + master 気力. */
function readyState() {
  const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: 0 });
  addItem(s, 51, 1); // 浊酒
  s.master.state.MAXBASE[BASE_ID.酒気] = 1000;
  s.master.state.MAXBASE[BASE_ID.気力] = 1000;
  s.master.state.MAXBASE[BASE_ID.体力] = 1000;
  s.master.state.BASE[BASE_ID.気力] = 100;
  s.master.state.BASE[BASE_ID.体力] = 100;
  return s;
}

describe("command/handlers/serve-drink (COMF332)", () => {
  it("registerDailyHandlers includes the お酒をふるまう handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(332)).toBe(true);
  });

  // -- execCheck (@COM_ABLE332) --

  it("rejects 時間停止 (FLAG:70, ERB 242)", () => {
    const s = readyState();
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(serveDrinkHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects TARGET < 1 (ERB 244)", () => {
    const s = readyState();
    expect(serveDrinkHandlerEntry.execCheck!(ctx(s, { target: 0 })).ok).toBe(false);
  });
  it("rejects a sleeping TARGET (ERB 221)", () => {
    const s = readyState();
    seedNpc(s, 1, { 酒耐性: 0, 睡眠: true });
    expect(serveDrinkHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects 陪睡中 (ERB 224)", () => {
    const s = readyState();
    seedNpc(s, 1, { 酒耐性: 0, 陪睡中: true });
    expect(serveDrinkHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects 妊娠自覚状態==1 (ERB 227)", () => {
    const s = readyState();
    seedNpc(s, 1, { 酒耐性: 0, 妊娠: true });
    expect(serveDrinkHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects master 気力<=0 (ERB 239)", () => {
    const s = readyState();
    s.master.state.BASE[BASE_ID.気力] = 0;
    expect(serveDrinkHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects when no drinkable alcohol in inventory", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: 0 });
    s.master.state.BASE[BASE_ID.気力] = 100;
    expect(serveDrinkHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("accepts a ready state", () => {
    expect(serveDrinkHandlerEntry.execCheck!(ctx(readyState())).ok).toBe(true);
  });

  it("opens a picker containing every drinkable inventory item", () => {
    const s = readyState();
    addItem(s, 513, 1);
    addItem(s, 592, 2);
    const prompt = serveDrinkHandlerEntry.prompt!(ctx(s));
    expect(prompt?.question).toBe("要敬什么酒？");
    expect(prompt?.options.map((option) => option.id)).toEqual([51, 513, 592, "cancel"]);
  });

  it("settles the selected alcohol instead of silently taking the first one", () => {
    const s = readyState();
    addItem(s, 592, 1);
    const res = serveDrinkHandlerEntry.handler(ctx(s, {
      promptAnswer: { kind: "pick_sequence", values: [592] },
    }));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 51)).toBe(1);
    expect(itemCount(res.state, 592)).toBe(0);
    expect(res.events[0]?.text).toContain("苦艾酒");
  });

  // -- refusal arms (说服 INPUT + item NOT consumed on refusal) --

  it("refuses 烂酔奸==2 && !恋慕 (ERB 26) — item not consumed", () => {
    const s = readyState();
    seedNpc(s, 1, { 酒耐性: 0, 烂酔奸: 2 });
    const res = serveDrinkHandlerEntry.handler(ctx(s));
    expect(res.outcome).toBe("noop");
    expect(itemCount(res.state, 51)).toBe(1); // not consumed
    expect(res.events[0]?.text).toContain("不想再和你喝酒");
  });
  it("refuses 酒気 > MAXBASE*2/3 (ERB 34) — item not consumed", () => {
    const s = readyState();
    s.charas[1]!.state.BASE[BASE_ID.酒気] = 700; // 700 > 666
    const res = serveDrinkHandlerEntry.handler(ctx(s));
    expect(res.outcome).toBe("noop");
    expect(itemCount(res.state, 51)).toBe(1);
  });
  it("refuses 酒耐性==-2 && 不會喝酒<5 (ERB 38, 说服 deferred) — TFLAG:193=-5", () => {
    const s = readyState();
    seedNpc(s, 1, { 酒耐性: -2, 不會喝酒: 0 });
    const res = serveDrinkHandlerEntry.handler(ctx(s));
    expect(res.outcome).toBe("noop");
    expect(itemCount(res.state, 51)).toBe(1);
    expect(getTflag(res.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-5);
  });
  it("allows the upstream persuasion arm to succeed and doubles COM332 sources", () => {
    const s = readyState();
    seedNpc(s, 1, { 酒耐性: -2, 不會喝酒: 0 });
    const target = s.charas[1]!.state;
    target.MAXBASE[BASE_ID.情緒] = 1000;
    target.BASE[BASE_ID.情緒] = 1000;
    target.ABL[ABL_ID.親密] = 5;
    s.master.state.ABL[ABL_ID.話術技能] = 5;
    const res = serveDrinkHandlerEntry.handler(ctx(s, {
      promptAnswer: { kind: "pick_sequence", values: [51, 1] },
    }));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 51)).toBe(0);
    expect(getTflag(res.state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
    expect(res.events.some((event) => event.text.includes("劝说"))).toBe(true);
  });
  it("a 酒耐性==-2 chara with 不會喝酒>=5 is served (the 说服 gate passes)", () => {
    const s = readyState();
    seedNpc(s, 1, { 酒耐性: -2, 不會喝酒: 5 });
    const res = serveDrinkHandlerEntry.handler(ctx(s));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 51)).toBe(0); // consumed
  });

  // -- serve path (浊酒, 酒耐性=0, zeroRng) --

  it("serves 浊酒: master DOWNBASE 気力-50/体力-10, both drink 酒気=300, item consumed", () => {
    const s = readyState();
    const res = serveDrinkHandlerEntry.handler(ctx(s));
    expect(res.outcome).toBe("ok");
    // master DOWNBASE (ERB 88-89).
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(50); // 100-50
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(90); // 100-10
    // master + target both drank 浊酒 (酒耐性=0 → 300 each).
    expect(res.state.master.state.BASE[BASE_ID.酒気]).toBe(300);
    expect(res.state.charas[1]!.state.BASE[BASE_ID.酒気]).toBe(300);
    // item consumed.
    expect(itemCount(res.state, 51)).toBe(0);
  });
  it("TIME += 30 + master 同行 += 30", () => {
    const s = readyState();
    s.master.state.CFLAG[CFLAG_ID.同行] = 5;
    s.time.tickValue = 0;
    const res = serveDrinkHandlerEntry.handler(ctx(s));
    expect(res.state.time.tickValue).toBe(30);
    expect(res.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(35);
  });
  it("narration mentions the drink + 30 分钟", () => {
    const s = readyState();
    const res = serveDrinkHandlerEntry.handler(ctx(s));
    expect(res.events[0]?.text).toContain("浊酒");
    expect(res.events[0]?.text).toContain("30 分钟");
  });

  // -- 甜酒 EFFECT arm (flat RECOVER master+target) --

  it("serves 甜酒 (56): 酒気=1 + flat RECOVER master+target 体力50/気力80", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: 0 });
    addItem(s, 56, 1);
    // master: needs 気力>0 for execCheck; starts 体力0/気力80.
    s.master.state.MAXBASE[BASE_ID.酒気] = 1000;
    s.master.state.MAXBASE[BASE_ID.体力] = 1000;
    s.master.state.MAXBASE[BASE_ID.気力] = 1000;
    s.master.state.BASE[BASE_ID.体力] = 0;
    s.master.state.BASE[BASE_ID.気力] = 80;
    // target: starts 体力0/気力0 (execCheck does not gate on target 気力).
    s.charas[1]!.state.MAXBASE[BASE_ID.体力] = 1000;
    s.charas[1]!.state.MAXBASE[BASE_ID.気力] = 1000;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 0;
    s.charas[1]!.state.BASE[BASE_ID.気力] = 0;
    const res = serveDrinkHandlerEntry.handler(ctx(s));
    expect(res.outcome).toBe("ok");
    // 甜酒 sake=1 (酒耐性=0).
    expect(res.state.master.state.BASE[BASE_ID.酒気]).toBe(1);
    expect(res.state.charas[1]!.state.BASE[BASE_ID.酒気]).toBe(1);
    // EFFECT (ERB 87) runs BEFORE DOWNBASE (88) / COM332_1 (95). Order:
    //   master 体力: 0 +50(EFFECT) -10(DOWNBASE) = 40
    //   master 気力: 80 +80(EFFECT) -50(DOWNBASE) = 110
    //   target 体力: 0 +50(EFFECT) = 50 (no target 体力 DOWNBASE)
    //   target 気力: 0 +80(EFFECT) -10(COM332_1 DOWNBASE) = 70
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(40);
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(110);
    expect(res.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(50);
    expect(res.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(70);
  });

  it.each([false, true])("projects the K70 pre-drink value once without saving it (AI=%s)", ai => {
    const s = seedNpc(readyState(), 70, { 酒耐性: 0 });
    s.aiPresentationActive = ai;
    s.charas[70]!.state.BASE[BASE_ID.酒気] = 12;
    const seen: number[] = [];
    const result = serveDrinkHandlerEntry.handler({
      ...ctx(s, { target: 70 }),
      dialogueRouter: {
        collect(id, _cmd, state) {
          seen.push(state.charas[id]!.state.TCVAR[TCVAR_ID.K70_饮酒前酒气] ?? -1);
          return [];
        },
        resolveEventKojo() { return []; },
        resolveSpEventKojo() { return []; },
      },
    });
    expect(seen).toEqual([12]);
    expect(result.state.charas[70]!.state.TCVAR[TCVAR_ID.K70_饮酒前酒气]).toBeUndefined();
    expect(s.charas[70]!.state.TCVAR[TCVAR_ID.K70_饮酒前酒气]).toBeUndefined();
  });

  it("collects COM332 kojo after a successful serve and exposes TFLAG:194", () => {
    const s = readyState();
    const c: CommandContext = {
      ...ctx(s),
      dialogueRouter: {
        collect(charaNum, commandNo, state) {
          expect(charaNum).toBe(1);
          expect(commandNo).toBe(332);
          expect(getTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(51);
          return [{ text: "drink kojo" }];
        },
        resolveEventKojo() { return []; },
        resolveSpEventKojo() { return []; },
      },
    };
    const res = serveDrinkHandlerEntry.handler(c);
    expect(res.events.some((event) => event.kind === "DIALOGUE_LINE" && event.text === "drink kojo")).toBe(true);
  });

  // -- purity --

  it("does not mutate input state", () => {
    const s = readyState();
    const snap = JSON.stringify(s);
    serveDrinkHandlerEntry.handler(ctx(s));
    expect(JSON.stringify(s)).toBe(snap);
  });
});
