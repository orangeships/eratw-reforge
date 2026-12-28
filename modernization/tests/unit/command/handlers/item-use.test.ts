import { afterEach, describe, expect, it } from "vitest";
import { applyMasterConsumable, itemUse490HandlerEntry } from "../../../../runtime/command/handlers/item-use.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import {
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { setItemExplanations } from "../../../../runtime/state/item-explanation.js";
import { getTflag, setTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { situationTags } from "../../../../runtime/state/situation.js";
import { clearTflagsByLifecycle, beginTurnContext } from "../../../../runtime/state/tflag.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  promptAnswer?: ReturnType<typeof pickOneAnswer>,
  target = 0,
) {
  return { state, actor: 0, target, commandNo: 490, rng, now: () => 0, promptAnswer };
}

describe("COMF490 アイテム", () => {
  it("uses a bandage only once while a visible mark exists and keeps the cover between commands until day-end", () => {
    const state = buildEmptyGameState();
    state.items = { 520: 2 };
    expect(applyMasterConsumable(state, 520).ok).toBe(false);
    expect(state.items[520]).toBe(2);
    setTflag(state, TFLAG_ID.接吻マーク, 1);
    expect(situationTags(state).some(tag => tag.text === "颈部有吻痕")).toBe(true);
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:520")));
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[520]).toBe(1);
    const next = beginTurnContext(result.state, 300);
    expect(situationTags(next).some(tag => tag.text === "已用绷带遮盖")).toBe(true);
    expect(applyMasterConsumable(next, 520).ok).toBe(false);
    clearTflagsByLifecycle(next, "day");
    expect(getTflag(next, TFLAG_ID.接吻マーク)).toBe(0);
    expect(getTflag(next, TFLAG_ID.绷帯)).toBe(0);
  });
  it("drinks one milk bottle, returns its container and applies the original bath recovery bonus", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 600;
    state.time.hourOfDay = 10;
    state.items = { 991: 2 };
    state.master.state.EX[EX_ID.上次的入浴時间] = 575;
    for (const stat of [BASE_ID.体力, BASE_ID.気力, BASE_ID.精力]) {
      state.master.state.MAXBASE[stat] = 3000;
      state.master.state.BASE[stat] = 100;
    }
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:991")));
    expect(result.outcome).toBe("ok");
    expect(result.state.items).toMatchObject({ 990: 1, 991: 1 });
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(1540);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(1900);
    expect(result.state.master.state.BASE[BASE_ID.精力]).toBe(600);
    const blocked = itemUse490HandlerEntry.handler(ctx(result.state, pickOneAnswer("use:991")));
    expect(blocked.state.items).toEqual(result.state.items);
  });
  it("returns no prompt when no modeled consumable is held", () => {
    const state = buildEmptyGameState();
    state.items = { 81: 10 };
    expect(itemUse490HandlerEntry.prompt!(ctx(state))).toBeNull();
  });

  it("offers held modelled consumables rather than remaining a disabled stub", () => {
    const state = buildEmptyGameState();
    state.items = { 121: 2, 81: 10 };
    const prompt = itemUse490HandlerEntry.prompt!(ctx(state));
    expect(itemUse490HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
    expect(prompt.options).toEqual([expect.objectContaining({ id: "use:121", label: "巧克力 ×2" })]);
  });

  it("consumes chocolate, restores stats, and starts the dessert fullness clock", () => {
    const state = buildEmptyGameState();
    state.items = { 121: 1 };
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.MAXBASE[BASE_ID.気力] = 1000;
    state.master.state.BASE[BASE_ID.体力] = 100;
    state.master.state.BASE[BASE_ID.気力] = 100;
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:121")));
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[121]).toBeUndefined();
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(400);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(400);
    expect(result.state.master.state.TCVAR[313]).toBe(180);
    expect(result.state.time.tickValue).toBe(5);
    expect(result.state.time.hourOfDay).toBe(0);
  });

  it("does not consume a forged or unsupported picker answer", () => {
    const state = buildEmptyGameState();
    state.items = { 81: 1 };
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:81")));
    expect(result.outcome).toBe("noop");
    expect(result.state.items?.[81]).toBe(1);
  });

  it("offers target-capable consumables to a focused character and hides master-only sweets", () => {
    const state = buildEmptyGameState();
    state.items = { 501: 1, 121: 1, 500: 1, 510: 1, 721: 1 };
    state.charas[1] = { charaNum: 1, callName: "角色", location: "", state: emptyCharaSlotState() };
    const chooser = itemUse490HandlerEntry.prompt!(ctx(state, undefined, 1));
    expect(chooser?.options.map(o => o.label)).toEqual(["给自己使用", "给角色使用", "交给角色收下"]);
    const prompt = itemUse490HandlerEntry.prompt!({ ...ctx(state, undefined, 1), promptAnswer: { kind: "pick_sequence", values: ["target"] } });
    expect(prompt?.question).toContain("给角色");
    expect(prompt?.options.map((option) => option.id)).toContain("use:501");
    expect(prompt?.options.map((option) => option.id)).toContain("use:721");
    expect(prompt?.options.map((option) => option.id)).not.toContain("use:121");
    expect(prompt?.options.map((option) => option.id)).not.toContain("use:500");
    expect(prompt?.options.map((option) => option.id)).not.toContain("use:510");
  });

  it("applies a recovery consumable to the focused character instead of the player", () => {
    const state = buildEmptyGameState();
    state.items = { 501: 1 };
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.MAXBASE[BASE_ID.気力] = 1000;
    state.master.state.BASE[BASE_ID.体力] = 100;
    state.master.state.BASE[BASE_ID.気力] = 100;
    const target = emptyCharaSlotState();
    target.MAXBASE[BASE_ID.体力] = 1000;
    target.MAXBASE[BASE_ID.気力] = 1000;
    target.BASE[BASE_ID.体力] = 100;
    target.BASE[BASE_ID.気力] = 100;
    state.charas[1] = { charaNum: 1, callName: "角色", location: "", state: target };

    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:501"), 1));
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[501]).toBeUndefined();
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(100);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(300);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(200);
  });

  it("uses the player's drug knowledge when treating a target", () => {
    const state = buildEmptyGameState();
    state.items = { 501: 1 };
    state.master.state.TALENT[TALENT_ID.禁断的知識] = 1;
    const target = emptyCharaSlotState();
    target.MAXBASE[BASE_ID.体力] = 1000;
    target.MAXBASE[BASE_ID.気力] = 1000;
    target.BASE[BASE_ID.体力] = 100;
    target.BASE[BASE_ID.気力] = 100;
    state.charas[1] = { charaNum: 1, callName: "角色", location: "", state: target };
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:501"), 1));
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(320);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(210);
  });

  it("国士無双の薬 applies three buffs then the fourth-dose adverse effect without retaining an item", () => {
    const state = buildEmptyGameState();
    state.items = { 515: 4 };
    for (const stat of [BASE_ID.体力, BASE_ID.精力]) {
      state.master.state.BASE[stat] = 1000;
      state.master.state.MAXBASE[stat] = 1000;
    }
    for (let i = 0; i < 3; i++) expect(applyMasterConsumable(state, 515).ok).toBe(true);
    expect(state.master.state.MAXBASE[BASE_ID.体力]).toBe(1450);
    expect(state.master.state.TCVAR[TCVAR_ID.国士無双の薬]).toBe(3);
    expect(applyMasterConsumable(state, 515).ok).toBe(true);
    expect(state.items?.[515]).toBeUndefined();
    expect(state.master.state.TCVAR[TCVAR_ID.国士無双の薬]).toBe(0);
    expect(state.master.state.MAXBASE[BASE_ID.体力]).toBe(1000);
  });
});

describe("COMF490 — 恢复药 500-512 族", () => {
  it("503 大回復薬: 体力+500 気力+300, 清醒剂 60, 今日服薬", () => {
    const state = buildEmptyGameState();
    state.items = { 503: 1 };
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.MAXBASE[BASE_ID.気力] = 1000;
    state.master.state.BASE[BASE_ID.体力] = 100;
    state.master.state.BASE[BASE_ID.気力] = 100;
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:503")));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(600);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(400);
    expect(result.state.master.state.CFLAG[CFLAG_ID.清醒劑]).toBe(60);
    expect(result.state.master.state.TCVAR[TCVAR_ID.薬]).toBe(1);
    expect(result.state.items?.[503]).toBeUndefined();
  });

  it("511 万能药: 体力/気力/精力/TSP 满恢复 + 清醒剂 300", () => {
    const state = buildEmptyGameState();
    state.items = { 511: 1 };
    for (const stat of [BASE_ID.体力, BASE_ID.気力, BASE_ID.精力, BASE_ID.TSP]) {
      state.master.state.MAXBASE[stat] = 1000;
      state.master.state.BASE[stat] = 100;
    }
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:511")));
    expect(result.outcome).toBe("ok");
    for (const stat of [BASE_ID.体力, BASE_ID.気力, BASE_ID.精力, BASE_ID.TSP]) {
      expect(result.state.master.state.BASE[stat]).toBe(1000);
    }
    expect(result.state.master.state.CFLAG[CFLAG_ID.清醒劑]).toBe(300);
  });

  it("505 流星群Ｘ: 恢复 + 徹夜 标记", () => {
    const state = buildEmptyGameState();
    state.items = { 505: 1 };
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.MAXBASE[BASE_ID.気力] = 1000;
    state.master.state.BASE[BASE_ID.体力] = 100;
    state.master.state.BASE[BASE_ID.気力] = 100;
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:505")));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(900);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(700);
    expect(result.state.master.state.CFLAG[CFLAG_ID.徹夜]).toBe(1);
  });

  it("510 姜黄飲料: TFLAG 醒酒药 = 1", () => {
    const state = buildEmptyGameState();
    state.items = { 510: 1 };
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:510")));
    expect(result.outcome).toBe("ok");
    expect(getTflag(result.state, TFLAG_ID.醒酒药)).toBe(1);
  });

  it("512 仙丹: 体力/気力/精力 BUFF = MAX(MAXBASE/5, 500)", () => {
    const state = buildEmptyGameState();
    state.items = { 512: 1 };
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:512")));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BUFF[BASE_ID.体力]).toBe(500);
    expect(result.state.master.state.MAXBASE[BASE_ID.体力]).toBe(1500);
  });

  it("502 精力剤 without a penis: noop, not consumed", () => {
    const state = buildEmptyGameState();
    state.items = { 502: 1 };
    // 无阴茎（TALENT 性别 0）
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:502")));
    expect(result.outcome).toBe("noop");
    expect(result.state.items?.[502]).toBe(1);
  });
});

describe("COMF490 — 食品 / 果物 / 其他", () => {
  it("212 槲葉糕: 体力+100, 甜点満腹度 clock", () => {
    const state = buildEmptyGameState();
    state.items = { 212: 1 };
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.体力] = 100;
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:212")));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(200);
    expect(result.state.master.state.TCVAR[TCVAR_ID.甜点空腹時刻]).toBe(180);
  });

  it("550 八目鰻烤串: PERMIL 恢复 + 軽食満腹度 clock", () => {
    const state = buildEmptyGameState();
    state.items = { 550: 1 };
    for (const stat of [BASE_ID.体力, BASE_ID.気力, BASE_ID.精力]) {
      state.master.state.MAXBASE[stat] = 1000;
      state.master.state.BASE[stat] = 100;
    }
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:550")));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(140); // +4%
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(180); // +8%
    expect(result.state.master.state.BASE[BASE_ID.精力]).toBe(150); // +5%
    expect(result.state.master.state.TCVAR[TCVAR_ID.空腹時刻]).toBe(180);
  });

  it("514 仙香玉兎: starts a 240 minute effect, which ages through item use", () => {
    const state = buildEmptyGameState();
    state.items = { 514: 1 };
    const first = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:514")));
    expect(first.outcome).toBe("ok");
    expect(getTflag(first.state, TFLAG_ID.仙香玉兎)).toBe(235);
    expect(first.state.items?.[514]).toBeUndefined();

    // 效果仍生效期间再次使用 → 拒绝且不消耗.
    const again = buildEmptyGameState();
    again.items = { 514: 2 };
    setTflag(again, TFLAG_ID.仙香玉兎, 240);
    const second = itemUse490HandlerEntry.handler(ctx(again, pickOneAnswer("use:514")));
    expect(second.outcome).toBe("noop");
    expect(second.state.items?.[514]).toBe(2);
  });

  it("216 糖: sets 20 then the common five-minute tail leaves 15", () => {
    const state = buildEmptyGameState();
    state.items = { 216: 1 };
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:216")));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.TCVAR[TCVAR_ID.糖]).toBe(15);
  });
});

describe("COMF490 — 使用反馈演出（TFLAG:193/194 + 说明文）", () => {
  afterEach(() => setItemExplanations(null));

  it("self use writes TFLAG:193=itemId / 194=0 (upstream COMF490 アイテム.ERB:106-107)", () => {
    const state = buildEmptyGameState();
    state.items = { 121: 1 };
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:121")));
    expect(result.outcome).toBe("ok");
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(121);
    expect(getTflag(result.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(0);
    const narrations = result.events.filter((event) => event.kind === "NARRATION");
    expect(narrations.at(-1)).toMatchObject({ surface: "item-use", text: expect.stringContaining("巧克力") });
    expect(narrations.some((event) => "text" in event && event.text.startsWith("给"))).toBe(false);
  });

  it("target use writes TFLAG:194=1 and prefixes the receiver line", () => {
    const state = buildEmptyGameState();
    state.items = { 501: 1 };
    state.charas[1] = { charaNum: 1, callName: "角色", location: "", state: emptyCharaSlotState() };
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:501"), 1));
    expect(result.outcome).toBe("ok");
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(501);
    expect(getTflag(result.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(1);
    const texts = result.events
      .filter((event) => event.kind === "NARRATION" && "text" in event)
      .map((event) => (event as { text: string }).text);
    expect(texts.some((text) => text === "给角色使用了营养饮料。")).toBe(true);
  });

  it("appends the item explanation line when the table has one", () => {
    setItemExplanations({ byId: { "121": { id: 121, text: "又甜又有劲的巧克力" } } });
    const state = buildEmptyGameState();
    state.items = { 121: 1 };
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:121")));
    const texts = result.events
      .filter((event) => event.kind === "NARRATION" && "text" in event)
      .map((event) => (event as { text: string }).text);
    expect(texts).toContain("巧克力：又甜又有劲的巧克力");
  });

  it("omits the explanation line when the item has none (no ?????? fallback)", () => {
    setItemExplanations({ byId: {} });
    const state = buildEmptyGameState();
    state.items = { 121: 1 };
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:121")));
    const texts = result.events
      .filter((event) => event.kind === "NARRATION" && "text" in event)
      .map((event) => (event as { text: string }).text);
    expect(texts.some((text) => text.includes("??????"))).toBe(false);
    expect(texts.filter((text) => text.startsWith("巧克力："))).toEqual([]);
  });

  it("a noop (unsupported item) writes no TFLAG and no item-use surfaces", () => {
    const state = buildEmptyGameState();
    state.items = { 81: 1 };
    const result = itemUse490HandlerEntry.handler(ctx(state, pickOneAnswer("use:81")));
    expect(result.outcome).toBe("noop");
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(0);
    expect(result.events.some((event) => "surface" in event && event.surface === "item-use")).toBe(false);
  });
});
