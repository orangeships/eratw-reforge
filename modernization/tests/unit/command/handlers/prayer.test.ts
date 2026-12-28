/**
 * Phase 7 — `prayer` handler (`COMF421 願掛け`, option 2 心の平安).
 *
 * Pins:
 *   1. execCheck: 時間停止 / 今日已祈願 / 赛銭箱位置 / 気力>0 / 诶嘿嘿!=2 gates.
 *   2. handler option 2: MONEY −3000, MAXBASE:気力 +500, BASE:気力 net +400
 *      (+500 buff, −100 DOWNBASE), FLAG:祈願内容=201, FLAG:オナ禁=0, TIME+10.
 *   3. 金钱不足 → noop (ERB 73-76 re-prompt modeled as a no-op command).
 *
 * Numbers hand-computed from `COMF421 願掛け.ERB` 72-80, 155-156.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { prayerHandlerEntry } from "../../../../runtime/command/handlers/prayer.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, MARK_ID, TALENT_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { runDayEnd } from "../../../../runtime/state/day-end.js";
import { PANTS_MGMT_OFFSET } from "../../../../runtime/state/panty-collection.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const ROOM = "神社:賽銭箱";

/** Master at the shrine 赛銭箱, 気力 1000, money 99999. */
function seed(state: ReturnType<typeof buildEmptyGameState>) {
  state.master.location = ROOM;
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.master.state.MAXBASE[BASE_ID.気力] = 1000;
  state.money = 99999;
}

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  commandNo = 421,
): CommandContext {
  return {
    state,
    actor: 0,
    target: 0,
    commandNo,
    rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
    now: () => 0,
  };
}

function prayerFixture() {
  const state = buildEmptyGameState();
  seed(state);
  for (const id of [1, 2, 3, 53])
    state.charas[id] = { charaNum: id, location: ROOM, callName: "测试" + id, state: emptyCharaSlotState() };
  return state;
}

describe("COM421 staged wishes", () => {
  const choose = (state: ReturnType<typeof prayerFixture>, values: (number | string)[], target = 0): CommandContext =>
    ({ ...ctx(state), target, promptAnswer: { kind: "pick_sequence", values } });
  const pray = (state: ReturnType<typeof prayerFixture>, values: (number | string)[], target = 0) =>
    prayerHandlerEntry.handler(choose(state, values, target));
  const stock = PANTS_MGMT_OFFSET + 1;

  it("shows a menu and does not spend money or time for incomplete, cancelled or unavailable wishes", () => {
    const s = prayerFixture();
    expect(prayerHandlerEntry.prompt!(ctx(s))?.options.map(o => o.id)).toEqual([0, 2, 3, 10, 15, 30, 35, 66, 999]);
    for (const seq of [[], [0], [999], [0, 999], [1], [2, 0], [66, "cancel"], [66, "snow"]]) {
      expect(pray(s, seq)).toMatchObject({ outcome: "noop", state: { money: s.money, time: s.time } });
    }
    s.money = 999;
    expect(pray(s, [0, 1]).outcome).toBe("noop");
  });

  it("excludes banned visitors, replaces tomorrow's invitation and treats residents separately", () => {
    const s = prayerFixture();
    s.charas[2]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    s.charas[3]!.state.CFLAG[CFLAG_ID.翌日来訪] = 1;
    expect(pray(s, [0, 2]).outcome).toBe("noop");
    const next = pray(s, [0, 1]).state;
    expect(next.money).toBe(s.money - 1000);
    expect(next.charas[1]!.state.CFLAG[CFLAG_ID.翌日来訪]).toBe(1);
    expect(next.charas[3]!.state.CFLAG[CFLAG_ID.翌日来訪]).toBe(0);
    s.charas[1]!.state.CFLAG[CFLAG_ID.神社在住] = 1;
    const resident = pray(s, [0, 1]).state;
    expect(resident.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(10);
    expect(resident.charas[3]!.state.CFLAG[CFLAG_ID.翌日来訪]).toBe(1);
  });

  it("charges only after the final history choice and permits a separate history offering", () => {
    const s = prayerFixture();
    const npc = s.charas[1]!.state;
    npc.MARK[MARK_ID.反発刻印] = 1;
    npc.MARK[MARK_ID.反発取得履歴] = 2;
    npc.CFLAG[stock] = 11;
    expect(pray(s, [30, 1, "offer"]).state.charas[1]!.state.CFLAG[stock]).toBe(11);
    expect(pray(s, [35, 1, "offer"]).outcome).toBe("noop");
    const next = pray(s, [30, 1, "offer", "clear"]).state;
    expect(next.charas[1]!.state.CFLAG[stock]).toBe(1);
    expect(next.charas[1]!.state.MARK[MARK_ID.反発取得履歴]).toBe(1);
    const cleared = pray(next, [35, 1, "offer"]).state;
    expect(cleared.charas[1]!.state.MARK[MARK_ID.反発取得履歴]).toBe(0);
    expect(cleared.flagStore[FLAG_ID.篤信]).toBe(11);
  });

  it("requires enough offerings and reverts only the granted temporary rank at midnight", () => {
    const s = prayerFixture();
    const npc = s.charas[1]!.state;
    npc.CFLAG[stock] = 2;
    expect(pray(s, [20, "offer"], 1).outcome).toBe("noop");
    npc.CFLAG[stock] = 3;
    npc.TALENT[TALENT_ID.Ｃ感度] = -1;
    const next = pray(s, [20, "offer"], 1).state;
    const guest = next.charas[1]!.state;
    expect(guest.TCVAR[TCVAR_ID.祈願補正]).toBe(TALENT_ID.Ｃ感度);
    expect(guest.TALENT[TALENT_ID.Ｃ感度]).toBe(0);
    runDayEnd(next);
    expect(guest.TALENT[TALENT_ID.Ｃ感度]).toBe(-1);
    expect(guest.TCVAR[TCVAR_ID.祈願補正]).toBeUndefined();
    expect(next.flagStore[FLAG_ID.祈願内容] ?? 0).toBe(0);
  });

  it("shares the weather lock with COM443, and supports the cleaning and energy wishes", () => {
    const s = prayerFixture();
    const next = pray(s, [66, "rain"]).state;
    expect(next.weather?.forbiddenChangeWeather).toBe(1);
    expect(next.master.state.BASE[BASE_ID.気力]).toBe(600);
    expect(pray(next, [66, "fine"]).outcome).toBe("noop");
    expect(pray(s, [10]).state.flagStore[FLAG_ID.祈願内容]).toBe(202);
    s.master.state.TALENT[TALENT_ID.性別] = 2;
    expect(pray(s, [1]).state.flagStore[FLAG_ID.祈願内容]).toBe(200);
  });
});

describe("command/handlers/prayer (COMF421 option 2)", () => {
  it("registerDailyHandlers includes the 願掛け handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(421)).toBe(true);
  });

  // -- execCheck (COM_ABLE421) --

  it("rejects 時間停止 (ERB 165)", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects 今日已祈願 (FLAG:祈願内容 > 0, ERB 171)", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.flagStore[FLAG_ID.祈願内容] = 201;
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects shrine rooms without 天之声/赛銭箱 flags (ERB 177)", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.master.location = "神社:居間";
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);

    state.master.location = "神社:本堂";
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects non-shrine location (ERB 177 赛銭箱)", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.master.location = "人間之里:大通り";
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects 気力 ≤ 0 (ERB 180)", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.master.state.BASE[BASE_ID.気力] = 0;
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects 诶嘿嘿 == 2 (ERB 182)", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("accepts 诶嘿嘿 == 1 (only == 2 blocks)", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  it("accepts a clean eligible state", () => {
    const state = buildEmptyGameState();
    seed(state);
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  it("accepts the player's home room after the panty altar reward", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.homeLocation = "神社:自室";
    state.master.homeLocation = state.homeLocation;
    state.master.location = state.homeLocation;
    state.items = { [ITEM_ID.祭壇]: 1 };
    expect(prayerHandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  // -- handler option 2 (心の平安) --

  it("spends 3000 円 (ERB 77)", () => {
    const state = buildEmptyGameState();
    seed(state);
    const before = state.money;
    const res = prayerHandlerEntry.handler({ ...ctx(state), promptAnswer: { kind: "pick_sequence", values: [2] } });
    expect(res.outcome).toBe("ok");
    expect(res.state.money).toBe(before - 3000);
  });

  it("raises MAXBASE:気力 +500 AND BASE:気力 net +400 (BUFF_BASE ERB 78 + DOWNBASE 155)", () => {
    const state = buildEmptyGameState();
    seed(state);
    const baseBefore = state.master.state.BASE[BASE_ID.気力]!;
    const maxBefore = state.master.state.MAXBASE[BASE_ID.気力]!;
    const res = prayerHandlerEntry.handler({ ...ctx(state), promptAnswer: { kind: "pick_sequence", values: [2] } });
    // BUFF_BASE +500 to both, then DOWNBASE −100 to BASE only.
    expect(res.state.master.state.MAXBASE[BASE_ID.気力]).toBe(maxBefore + 500);
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(baseBefore + 500 - 100);
  });

  it("sets FLAG:祈願内容 = 201 (ERB 79)", () => {
    const state = buildEmptyGameState();
    seed(state);
    const res = prayerHandlerEntry.handler({ ...ctx(state), promptAnswer: { kind: "pick_sequence", values: [2] } });
    expect(res.state.flagStore[FLAG_ID.祈願内容]).toBe(201);
  });

  it("resets FLAG:オナ禁 = 0 (ERB 80)", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.flagStore[FLAG_ID.オナ禁] = 7;
    const res = prayerHandlerEntry.handler({ ...ctx(state), promptAnswer: { kind: "pick_sequence", values: [2] } });
    expect(res.state.flagStore[FLAG_ID.オナ禁]).toBe(0);
  });

  it("advances TIME by 10 (ERB 156)", () => {
    const state = buildEmptyGameState();
    seed(state);
    const before = state.time.tickValue;
    const res = prayerHandlerEntry.handler({ ...ctx(state), promptAnswer: { kind: "pick_sequence", values: [2] } });
    expect(res.state.time.tickValue).toBe(before + 10);
  });

  it("gates same-day re-prayer: after wishing, execCheck rejects", () => {
    const state = buildEmptyGameState();
    seed(state);
    const res = prayerHandlerEntry.handler({ ...ctx(state), promptAnswer: { kind: "pick_sequence", values: [2] } });
    expect(res.outcome).toBe("ok");
    expect(prayerHandlerEntry.execCheck!(ctx(res.state)).ok).toBe(false);
  });

  // -- 金钱不足 (ERB 73-76) --

  it("returns noop when MONEY < 3000 (ERB 73-76)", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.money = 2999;
    const res = prayerHandlerEntry.handler({ ...ctx(state), promptAnswer: { kind: "pick_sequence", values: [2] } });
    expect(res.outcome).toBe("noop");
    expect(res.state.money).toBe(2999); // unchanged
    expect(res.state.flagStore[FLAG_ID.祈願内容]).toBeUndefined(); // wish didn't fire
  });

  it("does not mutate the input state (pure clone)", () => {
    const state = buildEmptyGameState();
    seed(state);
    const moneyBefore = state.money;
    const baseBefore = state.master.state.BASE[BASE_ID.気力]!;
    prayerHandlerEntry.handler({ ...ctx(state), promptAnswer: { kind: "pick_sequence", values: [2] } });
    expect(state.money).toBe(moneyBefore);
    expect(state.master.state.BASE[BASE_ID.気力]).toBe(baseBefore);
  });
});
