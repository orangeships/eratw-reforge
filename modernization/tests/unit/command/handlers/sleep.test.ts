/**
 * Phase 5B / Phase 8 — `sleep` handler (`COMF402 就寝`) settlement tests.
 *
 * Pins the canonical single-master path:
 *   - `CFLAG:MASTER:睡眠 (313) = 1`
 *   - `CFLAG:MASTER:就寝時間 (354) = dayIndex * 1440 + tickValue` (pre-fast-forward)
 *   - Phase 8: fast-forwards the clock to the configured wake time via `advanceClock`
 *     (crossing midnight fires `runDayEnd` → wage cashout + gate reset),
 *     then `recoverFromSleep` restores BASE toward MAXBASE.
 *   - One wake `NARRATION` (+ wage NARRATION when credit > 0).
 *   - State clone not input mutation.
 *
 * The TARGET branch is tested by **invoking the handler directly**
 * with a fabricated `CommandContext` (target=1). This is the single
 * 5B escape from the 5A resolver's `target = actor` default. 5F's
 * `apply_intent` switchover is when real TARGET propagation arrives.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
  type CommandContext,
  type ResolverDeps,
} from "../../../../runtime/command/index.js";
import { TFLAG_ID, setTflag, setTflagBit } from "../../../../runtime/state/tflag.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { dailyEventOpportunitySet } from "../../../../runtime/world/daily-event.js";
import { forceSleepFromExhaustion, finishPlayerSleep } from "../../../../runtime/command/handlers/sleep.js";
import { CFLAG_ID, BASE_ID, EX_ID, EXP_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { setGiftCatalog, createGift, recordGiftPurchase } from "../../../../runtime/state/gifts.js";
import { buildCharaSlot } from "../../../../runtime/state/load-chara.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState, type GameState } from "../../../../runtime/state/game-state.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";
import { getFarm } from "../../../../runtime/state/farm.js";
import { getWeatherState } from "../../../../runtime/state/weather-state.js";
import { masterRegionId } from "../../../../runtime/weather/region-system.js";
import { setSlotLocation } from "../../../../runtime/world/room-id-location.js";
import { scheduleBanquet } from "../../../../runtime/world/banquet.js";

describe("command/handlers/sleep (COMF402)", () => {
  it("checks conception before the nightly semen cleanup", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 1200;
    state.sleepSession = { startedAtTick: 1200, requestedWakeMinute: 480, forced: false };
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    const st = emptyCharaSlotState();
    st.TALENT[TALENT_ID.性別] = 1; st.TALENT[TALENT_ID.初潮] = 1;
    st.CFLAG[CFLAG_ID.生理周期] = 7; st.CFLAG[2000] = 1000; st.EX[EX_ID.膣内精液] = 1000;
    state.charas[1] = { charaNum: 1, callName: "灵梦", location: "", state: st };
    finishPlayerSleep(state, () => 0, undefined, { int: () => 0, bool: () => false, pick: <T>(xs: readonly T[]) => xs[0]! });
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.妊娠経過日数]).toBe(1);
    expect(state.charas[1]!.state.EX[EX_ID.膣内精液]).toBe(0);
    expect(state.charas[1]!.state.CFLAG[2000]).toBe(0);
  });
  it("master-only path: sets 睡眠 flag + 就寝時間, emits one Narration", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室"; // L2: bed required for sleep
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311; // at home
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    // Wave 7: 402 gates NEMUKE()>=720; buildEmptyGameState leaves 你起床
    // unset (0) so NEMUKE == tickValue. 1200 (20:00) clears the gate.
    state.time.tickValue = 1200;
    state.time.dayIndex = 0;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, now: () => 1700000000000 };
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      deps,
    );

    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
    expect(result.state.sleepSession).toMatchObject({ forced: false, presentationEventLogIndex: state.eventLog.length });
    // 0 * 1440 + 1200 = 1200
    expect(result.state.master.state.CFLAG[CFLAG_ID.就寝時間]).toBe(1200);
    // No wages accrued (TCVAR:315 unset) → only the wake-up narration.
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
    if (result.events[0]?.kind === "NARRATION") {
      expect(result.events[0].timestamp).toBe(1700000000000);
      expect(result.events[0].text).toMatch(/入睡/);
    }
    // Input not mutated.
    expect(state.master.state.CFLAG[CFLAG_ID.睡眠]).toBeUndefined();
    expect(state.master.state.CFLAG[CFLAG_ID.就寝時間]).toBeUndefined();
    // result.state is a fresh clone.
    expect(result.state).not.toBe(state);
  });

  it("就寝時間 = tickValue (absolute minute = 1440*DAY + TIME)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室"; // L2 COMABLE
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    // day 3, 21:40 → tickValue = 3*1440 + 1300 = 5620 (consistent absolute
    // minute). The old test set tickValue=1300 with dayIndex=3 — inconsistent —
    // and expected `dayIndex*1440 + tickValue`, which double-counted the day
    // (oracle 9912 caught this class of bug). 就寝時間 = tickValue directly.
    state.time.tickValue = 5620;
    state.time.dayIndex = 3;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    expect(result.state.master.state.CFLAG[CFLAG_ID.就寝時間]).toBe(5620);
  });

  it("separates the night display from its heading, wake recovery and morning output", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 1200;
    state.time.dayIndex = 0;
    state.sleepSession = { startedAtTick: 1200, requestedWakeMinute: 480, forced: false };
    const events = finishPlayerSleep(state, () => 0);

    expect(events.some((event) => event.kind === "NARRATION" && event.text === "一天结束了。")).toBe(true);
    expect(events.some((event) => event.kind === "NARRATION" && /睡了/.test(event.text))).toBe(true);
    expect(state.nightReport.some((event) => event.kind === "NARRATION" && event.text === "一天结束了。")).toBe(false);
    expect(state.nightReport.some((event) => event.kind === "NARRATION" && /睡了/.test(event.text))).toBe(false);
    expect(state.nightReport.some((event) => event.kind === "NARRATION" && /来到了这里|往.+去了|天边|晨光/.test(event.text))).toBe(false);
    const nightReportOnly = events.nightReportOnly ?? [];
    const persistentHistory = events.persistentHistory ?? [];
    const morningDialogue = events.morningDialogue ?? [];
    expect(nightReportOnly).toEqual(state.nightReport);
    expect(persistentHistory.some((event) => nightReportOnly.includes(event))).toBe(false);
    expect(morningDialogue.every((event) => event.kind === "DIALOGUE_LINE")).toBe(true);
  });

  it("fast-forwards to next 08:00 and crosses midnight (dayIndex++ via the clock authority)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室"; // L2 COMABLE
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.time.tickValue = 1200; // 20:00 — Wave 7: NEMUKE>=720 gate
    state.time.dayIndex = 0; // consistent with tickValue (floor(1200/1440)=0)
    state.master.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    state.master.state.BASE[BASE_ID.絶頂余韻] = 300;
    state.master.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER] = 1200;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    finishPlayerSleep(result.state, () => 0);
    // Sleep fast-forwards to next-day 08:00 (= 1920), crossing one
    // midnight → advanceClock bumps dayIndex to 1 (the clock authority
    // owns dayIndex; the old advanceDay bump is gone).
    expect(result.state.time.tickValue).toBe(1920);
    expect(result.state.time.dayIndex).toBe(1);
    expect(result.state.time.hourOfDay).toBe(8);
    expect({
      channel: result.state.master.state.BASE[BASE_ID.Ｃ絶頂余韻],
      scalar: result.state.master.state.BASE[BASE_ID.絶頂余韻],
      buffer: result.state.master.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER],
    }).toEqual({ channel: 0, scalar: 0, buffer: 0 });
  });

  it("settles an offscreen banquet without putting its program prose in the night report", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 5 * 1440 + 1200;
    state.time.dayIndex = 5;
    state.time.hourOfDay = 20;
    state.time.date = 1;
    state.master.location = "神社:霊夢私室";
    const scheduled = scheduleBanquet(state, { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! });
    const banquet = scheduled.state.worldEvents?.find((event) => event.kind === "banquet");
    expect(banquet?.kind).toBe("banquet");
    if (!banquet || banquet.kind !== "banquet") return;
    banquet.scheduledStartTick = 5 * 1440 + 1260;
    banquet.forcedEndTick = 6 * 1440 + 10;
    scheduled.state.sleepSession = { startedAtTick: 5 * 1440 + 1200, requestedWakeMinute: 480, forced: false };
    const events = finishPlayerSleep(scheduled.state, () => 0);
    expect(scheduled.state.worldEvents?.find((event) => event.kind === "banquet")?.phase).not.toBe("scheduled");
    expect(events.nightReportOnly?.some((event) => event.kind === "NARRATION" && event.origin === "banquet")).toBe(false);
  });

  it("clears the previous day's encounter marker after night settlement", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 1200;
    state.sleepSession = { startedAtTick: 1200, requestedWakeMinute: 480, forced: false };
    state.charas[68] = { charaNum: 68, location: "太阳花田:花田", state: emptyCharaSlotState() };
    state.charas[68]!.state.TCVAR[TCVAR_ID.今天有否见面] = 1;
    finishPlayerSleep(state, () => 0);
    expect(state.charas[68]!.state.TCVAR[TCVAR_ID.今天有否见面]).toBe(0);
  });

  it("uses the configured MASTER wake minute from residence settings", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.masterWakeMinute = 420; // 07:00
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.time.tickValue = 1200; // 20:00
    state.time.dayIndex = 0;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    });

    expect(result.state.sleepSession).toMatchObject({ requestedWakeMinute: 420 });
    finishPlayerSleep(result.state, () => 0);
    expect(result.state.time.tickValue).toBe(1860); // next-day 07:00
    expect(result.state.time.hourOfDay).toBe(7);
  });

  it("after-midnight sleep wakes at the same day's configured wake, not the following day", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.time.tickValue = 1500; // day 1, 01:00
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    });

    finishPlayerSleep(result.state, () => 0);
    expect(result.state.time.tickValue).toBe(1920); // same day 08:00
  });

  it("cashes out 304 wage credit on wake + resets 1/day gates", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室"; // L2 COMABLE
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    // 304 仕事を手伝う accrued a wage credit; 421/434 already used today.
    state.master.state.TCVAR[315] = 500; // 帮忙工作量
    state.money = 1000;
    state.flagStore[560] = 201; // FLAG:祈願内容 (today wished)
    state.flagStore[999] = 0b10; // FLAG:おみくじ bit1 (today drawn)
    state.time.tickValue = 2640; // day 2 20:00; Wave 7 NEMUKE>=720 gate
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    const wakeEvents = finishPlayerSleep(result.state, () => 0);
    // Wage credit cashed out → MONEY, and the credit cleared.
    expect(result.state.money).toBe(1500);
    expect(result.state.master.state.TCVAR[315]).toBe(0);
    // 1/day gates reset — 421/434 usable again next day.
    expect(result.state.flagStore[560]).toBe(0);
    expect(result.state.flagStore[999] & 0b10).toBe(0);
    // Two narrations: wake-up + wage reward.
    expect(JSON.stringify(wakeEvents)).toMatch(/500|帮忙/);
  });

  it("TARGET branch: clears 陪睡中 + 同行 + 衰弱 on master and target", () => {
    // Bypass the resolver — fabricate a CommandContext with target=1.
    // This is the single 5B escape from the 5A default-target contract.
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室"; // L2 COMABLE
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 312; // not at home (else branch)
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    state.master.state.CFLAG[CFLAG_ID.同行] = 1;
    state.time.tickValue = 700;

    // Set up chara 1 (TARGET) with the relevant flags pre-set.
    state.charas[1] = {
      charaNum: 1,
      location: "312",
      state: {
        ...emptyCharaSlotState(),
        CFLAG: {
          [CFLAG_ID.陪睡中]: 1,
          [CFLAG_ID.同行]: 1,
          [CFLAG_ID.衰弱]: 1,
        },
      },
    };

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const entry = cat.get(402)!;

    // Fabricate the context directly. Bypasses the 5A resolver default.
    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 402,
      rng: {
        next: () => 0,
        int: () => 0,
        pick: <T>(a: readonly T[]) => a[0]!,
      },
      now: () => 0,
    };
    const result = entry.handler(ctx);

    expect(result.outcome).toBe("ok");
    // Master flags cleared.
    expect(result.state.master.state.CFLAG[CFLAG_ID.陪睡中]).toBe(0);
    expect(result.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(0);
    expect(result.state.master.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
    // TARGET flags cleared.
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.陪睡中]).toBe(0);
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.同行]).toBe(0);
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.衰弱]).toBe(0);
    // Input not mutated.
    expect(state.master.state.CFLAG[CFLAG_ID.陪睡中]).toBe(1);
    expect(state.charas[1]?.state.CFLAG[CFLAG_ID.衰弱]).toBe(1);
  });

  it("registerDailyHandlers includes the sleep handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(402)).toBe(true);
  });

  it("blocks sleep in an indoor room that is not the master's home room", () => {
    const state = buildEmptyGameState();
    state.homeLocation = "神社:自室";
    state.master.location = "神社:居間";
    state.time.tickValue = 1200;
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);

    const result = resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    });

    expect(result.outcome).toBe("blocked");
    expect(JSON.stringify(result.events)).toContain("自己的房间");
  });

  it("allows sleep in a cohabited private room when the legacy top-level home lags behind", () => {
    const state = buildEmptyGameState();
    // This is the save shape seen after moving in with a resident: the master
    // slot has already returned to the shared room, while an older top-level
    // home string still points at the former room.
    state.homeLocation = "神社:倉庫";
    state.master.homeLocation = "神社:霊夢私室";
    setSlotLocation(state.master, "神社:霊夢私室");
    state.time.tickValue = 1200;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    });

    expect(result.outcome).toBe("ok");
  });

  it("restores BASE on wake after day 1 (体力 halved, 気力/精力 full — faithful BEFORETRAIN formula)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室"; // L2 COMABLE
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.BASE[BASE_ID.体力] = 0;
    state.master.state.BASE[BASE_ID.気力] = 0;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.MAXBASE[BASE_ID.気力] = 800;
    state.time.tickValue = 2640; // day 2 20:00; Wave 7 NEMUKE>=720 gate
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    const wakeEvents = finishPlayerSleep(result.state, () => 0);
    // Fast-forward to next-day 08:00 (3360): 睡眠時間 = 3360-2640 = 720min.
    // 快眠係数 = 480 (回復速度=0). 体力 += MAXBASE*720/(2*480) = 1000*0.75 = 750;
    // 気力 += MAXBASE*720/480 = 1200 → capped 800. Faithful 「睡了 12 个小时」.
    expect(result.state.time.tickValue).toBe(3360);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(750);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(800);
    expect(wakeEvents.some((e) => e.kind === "NARRATION" && /睡了 12 个小时/.test(e.text))).toBe(true);
  });

  it("first sleep uses DAY==1 special recovery time of 480 minutes", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.BASE[BASE_ID.体力] = 0;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.time.tickValue = 1200; // first day 20:00 → next-day 08:00, but recovery minutes = 480
    state.time.dayIndex = 0;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    });

    const events = finishPlayerSleep(result.state, () => 0);
    expect(result.state.time.tickValue).toBe(1920);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(500);
    expect(events.some((e) => e.kind === "NARRATION" && /睡了 8 个小时/.test(e.text))).toBe(true);
  });

  it("回復速度 talent shrinks 快眠係数 (more recovery)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.BASE[BASE_ID.体力] = 0;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    // TALENT:回復速度 = +1 → 快眠係数 = 480-60 = 420.
    state.master.state.TALENT[130] = 1;
    state.time.tickValue = 2640;
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    finishPlayerSleep(result.state, () => 0);
    // 体力 += MAXBASE*720/(2*420) = 1000*720/840 = 857 (trunc).
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(857);
  });

  it("clears 徹夜 + recomputes 勃起 on wake", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.徹夜] = 1;
    state.master.state.BASE[BASE_ID.体力] = 0;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.勃起] = 0;
    state.time.tickValue = 2640;
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    const events = finishPlayerSleep(result.state, () => 0);
    // 徹夜 halves recovery minutes: 720/2 = 360, 体力 += 1000*360/960 = 375.
    expect(result.state.master.state.CFLAG[CFLAG_ID.徹夜]).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(375);
    expect(result.state.master.state.BASE[BASE_ID.勃起]).toBe(375);
    expect(events.some((e) => e.kind === "NARRATION" && /没有好好睡觉/.test(e.text))).toBe(true);
  });

  it("recovers NPC 体力/気力 overnight (toward MAXBASE)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.time.tickValue = 1200;
    state.charas[1] = {
      charaNum: 1,
      location: "神社:居間",
      state: {
        ...emptyCharaSlotState(),
        BASE: { [BASE_ID.体力]: 100, [BASE_ID.気力]: 100 },
        MAXBASE: { [BASE_ID.体力]: 1000, [BASE_ID.気力]: 1000 },
      },
    };

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    finishPlayerSleep(result.state, () => 0);
    // NPC uses kaimin=480 (回復速度=0), sleepMinutes=720: 体力 += 1000*720/960
    // = 750 → 100+750=850; 気力 += 1000*720/480 = 1500 → capped 1000.
    const npc = result.state.charas[1]!.state;
    expect(npc.BASE[BASE_ID.体力]).toBe(850);
    expect(npc.BASE[BASE_ID.気力]).toBe(1000);
  });

  it("recovers configured NPCs only for their own sleep-window overlap", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.time.tickValue = 1200; // 20:00 → 08:00
    state.charas[1] = {
      charaNum: 1,
      location: "神社:居間",
      state: {
        ...emptyCharaSlotState(),
        CFLAG: {
          [CFLAG_ID.就寝時間]: 1380, // 23:00
          [CFLAG_ID.起床時間]: 360,  // 06:00
        },
        BASE: { [BASE_ID.体力]: 100, [BASE_ID.気力]: 100 },
        MAXBASE: { [BASE_ID.体力]: 1000, [BASE_ID.気力]: 1000 },
      },
    };

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    });

    finishPlayerSleep(result.state, () => 0);
    // Overlap with 20:00→08:00 is 23:00→06:00 = 420min.
    const npc = result.state.charas[1]!.state;
    expect(npc.BASE[BASE_ID.体力]).toBe(537); // 100 + trunc(1000*420/960)
    expect(npc.BASE[BASE_ID.気力]).toBe(975); // 100 + trunc(1000*420/480)
  });

  it("気絶中断 divides recovery by 5, clears the flag, and disables SleepSoundly", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.BASE[BASE_ID.体力] = 0;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.items = { 903: 3 };
    state.flagStore[FLAG_ID.気絶中断] = 1;
    state.time.tickValue = 2640;
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    });

    const events = finishPlayerSleep(result.state, () => 0, undefined, {
      next: () => 0,
      int: (max) => max - 1,
      pick: <T>(a: readonly T[]) => a[0]!,
    });
    expect(result.state.flagStore[FLAG_ID.気絶中断]).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(150); // 720/5=144, no bed bonus
    expect(events.some((e) => e.kind === "NARRATION" && /腰酸背痛/.test(e.text))).toBe(true);
  });

  it("SleepSoundly 桐木床 bonus improves wake recovery", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.BASE[BASE_ID.体力] = 0;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.items = { 903: 1 };
    state.time.tickValue = 2640;
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    });

    finishPlayerSleep(result.state, () => 0, undefined, {
      next: () => 0,
      int: (max) => max - 1,
      pick: <T>(a: readonly T[]) => a[0]!,
    });
    // 桐木床 tier1 bonus = 10 + RAND:11(10) + RAND:21(20) = 40.
    // 快眠係数 = 440; 体力 += 1000*720/(2*440) = 818.
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(818);
  });

  it("wake settlement resets sleep TCVAR fatigue/depth", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.TCVAR[TCVAR_ID.疲労度] = 999;
    state.master.state.TCVAR[TCVAR_ID.睡眠深度] = 1200;
    state.time.tickValue = 2640;
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    });

    finishPlayerSleep(result.state, () => 0);
    expect(result.state.master.state.TCVAR[TCVAR_ID.疲労度]).toBe(0);
    expect(result.state.master.state.TCVAR[TCVAR_ID.睡眠深度]).toBe(0);
  });

  it("Tier 1: wake greets EVERY awake NPC present in the master's room (おはよう)", () => {
    // Faithful BEFORETRAIN.ERB:580-655 — the morning loop fires EVENT 2 for
    // each present chara, not just the 陪睡 companion. Place an awake NPC in
    // the master's (non-神社) room so neither roam nor the CSV sleep overlay
    // moves them, then assert their おはよう line surfaces.
    const state = buildEmptyGameState();
    state.master.location = "人間之里:長屋街";
    state.homeLocation = "人間之里:長屋街";
    state.charas[7] = {
      charaNum: 7,
      callName: "魔理沙",
      location: "人間之里:長屋街",
      homeLocation: "人間之里:長屋街",
      state: emptyCharaSlotState(),
    };
    state.sleepSession = { startedAtTick: 2640, requestedWakeMinute: 420, forced: false };
    state.time.tickValue = 2640;
    state.time.dayIndex = 1;

    const router = {
      collect: () => [],
      resolveEventKojo: (_c: number, arm: number) =>
        arm === 2 ? [{ text: "早上好。" }] : [],
      resolveSpEventKojo: () => [],
    };
    const events = finishPlayerSleep(state, () => 0, router, {
      next: () => 0,
      int: () => 0,
      pick: <T>(a: readonly T[]) => a[0]!,
    });
    const greet = events.find(
      (e) => e.kind === "DIALOGUE_LINE" && e.text.includes("早上好"),
    );
    expect(greet).toBeDefined();
    if (greet?.kind === "DIALOGUE_LINE") expect(greet.charaNum).toBe(7);
  });

  it("does not greet an NPC that schedule projection moved into the room overnight", () => {
    const state = buildEmptyGameState();
    state.master.location = "人間之里:長屋街";
    state.homeLocation = "人間之里:長屋街";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 211;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 211;
    const npcState = emptyCharaSlotState();
    npcState.CFLAG[CFLAG_ID.現在位置] = 311;
    npcState.CFLAG[CFLAG_ID.初期位置] = 211;
    npcState.CFLAG[CFLAG_ID.就寝時間] = 1320;
    npcState.CFLAG[CFLAG_ID.起床時間] = 360;
    state.charas[7] = {
      charaNum: 7,
      callName: "魔理沙",
      location: "神社:境内",
      homeLocation: "人間之里:長屋街",
      state: npcState,
    };
    state.sleepSession = { startedAtTick: 1200, requestedWakeMinute: 420, forced: false };
    state.time.tickValue = 1200;
    state.time.dayIndex = 0;

    const router = {
      collect: () => [],
      resolveEventKojo: (_c: number, arm: number) =>
        arm === 2 ? [{ text: "并不在场的早安。" }] : [],
      resolveSpEventKojo: () => [],
    };
    const events = finishPlayerSleep(state, () => 0, router, {
      next: () => 0,
      int: () => 0,
      pick: <T>(a: readonly T[]) => a[0]!,
    });

    expect(state.charas[7]!.location).toBe("人間之里:長屋街");
    expect(events.some((event) => event.kind === "DIALOGUE_LINE" && event.charaNum === 7)).toBe(false);
  });

  it("new-game seed: NEMUKE=0 blocks 402 until ~12h awake (faithful gate)", () => {
    // Real new-game seeds FLAG:あなた起床 (216)=480 at tickValue 480 → NEMUKE=0.
    const state = buildEmptyGameState();
    state.homeLocation = "神社:自室";
    state.master.location = "神社:自室"; // at home — only the NEMUKE gate is in play
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    setTflag(state, TFLAG_ID.あなた起床, 480);

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);

    // 08:00, just woke → NEMUKE=0 → blocked ("还不困").
    state.time.tickValue = 480;
    let result = resolveCommand(mockIssueCommandIntent(0, 402), state, { catalog: cat, now: () => 0 });
    expect(result.outcome).toBe("blocked");
    expect(JSON.stringify(result.events)).toContain("还不困");

    // 20:00 → NEMUKE=720 → allowed.
    state.time.tickValue = 1200;
    result = resolveCommand(mockIssueCommandIntent(0, 402), state, { catalog: cat, now: () => 0 });
    expect(result.outcome).toBe("ok");
  });

  // -- recoverFromSleep edge cases (moved from day-end.test.ts in Phase 8) --

  it("caps wake recovery at MAXBASE (never overfills)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.BASE[BASE_ID.体力] = 800;
    state.master.state.BASE[BASE_ID.気力] = 500;
    state.master.state.BASE[BASE_ID.精力] = 400;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.MAXBASE[BASE_ID.気力] = 800;
    state.master.state.MAXBASE[BASE_ID.精力] = 600;
    state.time.tickValue = 2640; // day 2 20:00; Wave 7 NEMUKE>=720 gate
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    finishPlayerSleep(result.state, () => 0);
    // 睡眠時間=720, kaimin=480: 体力 800+750=1550 → capped 1000; 気力 500+1200 → 800; 精力 400+900 → 600.
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(800);
    expect(result.state.master.state.BASE[BASE_ID.精力]).toBe(600);
  });

  it("does not touch a stat with no MAXBASE ceiling (no-op, not zero)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.master.state.BASE[BASE_ID.体力] = 300; // MAXBASE all unset (0)
    state.master.state.BASE[BASE_ID.気力] = 0;
    state.master.state.BASE[BASE_ID.精力] = 0;
    state.time.tickValue = 2640; // day 2 20:00; Wave 7 NEMUKE>=720 gate
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    finishPlayerSleep(result.state, () => 0);
    // 体力 unchanged (no ceiling known); 気力/精力 stay 0.
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(300);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.精力]).toBe(0);
  });

  it("truncates fractional recovery (ERA integer division)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    // MAXBASE 体力 = 1001 → 睡眠時間 720, kaimin 480: 1001*720/960 = 750.75 → trunc 750.
    state.master.state.MAXBASE[BASE_ID.体力] = 1001;
    state.time.tickValue = 2640; // day 2 20:00; Wave 7 NEMUKE>=720 gate
    state.time.dayIndex = 1;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 402),
      state,
      { catalog: cat, now: () => 0 },
    );

    finishPlayerSleep(result.state, () => 0);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(750);
  });
});

describe("forceSleepFromExhaustion (EVENTCOMEND collapse hook)", () => {
  function exhaustedState(tairyoku: number, maxTairyoku = 2000) {
    const state = buildEmptyGameState();
    state.master.state.MAXBASE[BASE_ID.体力] = maxTairyoku;
    state.master.state.BASE[BASE_ID.体力] = tairyoku;
    state.master.state.MAXBASE[BASE_ID.気力] = 2000;
    state.time.tickValue = 600; // 10:00 — daytime, far from any voluntary 就寝
    return state;
  }

  it("collapses to next morning when 体力 hits 0", () => {
    const state = exhaustedState(0);
    const events = forceSleepFromExhaustion(state, () => 0);
    expect(state.sleepSession).toMatchObject({ forced: true, presentationEventLogIndex: state.eventLog.length });
    // The faint narration was emitted.
    expect(events.some((e) => e.kind === "NARRATION" && /体力不支/.test(e.text))).toBe(true);
    finishPlayerSleep(state, () => 0);
    // 10:00→08:00 = 1320min over-recovers 体力 and caps at MAXBASE 2000.
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(2000);
  });

  it("uses exactly one revival feather before forcing sleep at the stamina threshold", () => {
    const state = exhaustedState(500);
    state.master.state.BASE[BASE_ID.気力] = 100;
    state.items = { 531: 2 };
    const events = forceSleepFromExhaustion(state, () => 0);
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(1100);
    expect(state.master.state.BASE[BASE_ID.気力]).toBe(500);
    expect(state.items[531]).toBe(1);
    expect(state.sleepSession).toBeFalsy();
    expect(events.some(event => event.kind === "NARRATION" && event.text.includes("不死鸟之羽"))).toBe(true);
    expect(forceSleepFromExhaustion(state, () => 0)).toEqual([]);
    expect(state.items[531]).toBe(1);
  });

  it("forced collapse sleeps past the configured wake time when stamina would not be full yet", () => {
    const state = exhaustedState(0, 1000);
    state.time.tickValue = 1800; // day 2 06:00; configured 08:00 is only 120min away
    state.time.dayIndex = 1;
    state.masterWakeMinute = 480;

    forceSleepFromExhaustion(state, () => 0);
    finishPlayerSleep(state, () => 0);

    // Full 体力 from 0 with kaimin=480 needs 960min; wake-time floor (120min)
    // is too short, so forced sleep ends at 22:00 instead of 08:00.
    expect(state.time.tickValue).toBe(2760);
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(1000);
  });

  it("forces sleep once 体力 is at the original low-stamina threshold (<=500)", () => {
    const state = exhaustedState(500);
    const events = forceSleepFromExhaustion(state, () => 0);
    expect(state.time.tickValue).toBe(600);
    expect(state.sleepSession).toMatchObject({ forced: true });
    expect(events.some((e) => e.kind === "NARRATION" && /体力濒临极限/.test(e.text))).toBe(true);
    expect(events.some((e) => e.kind === "NARRATION" && /体力不支/.test(e.text))).toBe(false);
  });

  it("does NOT force sleep while 体力 remains above the low-stamina threshold", () => {
    const state = exhaustedState(501);
    const events = forceSleepFromExhaustion(state, () => 0);
    expect(events).toEqual([]);
    expect(state.time.tickValue).toBe(600); // unchanged
  });

  it("does NOT collapse on a bare fixture with no 体力 cap (unset, not fainted)", () => {
    const state = buildEmptyGameState(); // MAXBASE:体力 unset
    state.master.state.BASE[BASE_ID.体力] = 0;
    expect(forceSleepFromExhaustion(state, () => 0)).toEqual([]);
  });

  it("is suspended while 時間停止 is active", () => {
    const state = exhaustedState(0);
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(forceSleepFromExhaustion(state, () => 0)).toEqual([]);
    expect(state.time.tickValue).toBe(600); // frozen
  });
});

describe("DAILYEVENT in the sleep settlement", () => {
  function identityRng(tail: number[] = []) {
    let calls = 0;
    return {
      next: () => 0.5,
      int: (max: number) => {
        calls += 1;
        if (calls <= 39) return max - 1;
        return Math.max(0, Math.min(max - 1, tail.shift() ?? max - 1));
      },
      pick: <T,>(values: readonly T[]) => values[0]!,
    };
  }

  function ev0SleepState() {
    const state = buildEmptyGameState();
    state.time.tickValue = 30 * 1440 + 1200;
    state.time.dayIndex = 30;
    state.master.location = "神社:霊夢私室";
    state.master.homeLocation = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.masterWakeMinute = 480;
    state.sleepSession = { startedAtTick: state.time.tickValue, requestedWakeMinute: 480, forced: false };
    state.master.state.ABL[42] = 10;
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.master.state.TALENT[TALENT_ID.キス未経験] = 1;
    state.master.state.BASE[BASE_ID.体力] = 2000;
    state.master.state.BASE[BASE_ID.気力] = 2000;
    state.master.state.BASE[BASE_ID.精力] = 2000;
    return state;
  }

  it("pauses the whole night for a garden offer, then displays the result and settles once", () => {
    const s = ev0SleepState();
    s.flagStore[FLAG_ID.田地工作的成果] = 62;
    const opportunity = dailyEventOpportunitySet({ ...s, time: { ...s.time, dayIndex: 31 } });
    s.acceptedEventRankings = [{ setId: opportunity.setId, contextHash: opportunity.contextHash,
      channel: "daily", dayIndex: 31, candidateIds: [8], acceptedAtTick: s.time.tickValue }];
    const pending = finishPlayerSleep(s, () => 0, undefined, identityRng([0]), { sleepSeed: 19 });
    expect(pending.pendingDailyEvent?.eventId).toBe(8);
    expect(s.time.dayIndex).toBe(30);
    expect(s.lifeHistory).toBeUndefined();
    s.dailyEventSession = pending.pendingDailyEvent!.session;
    const settled = finishPlayerSleep(s, () => 0, undefined, identityRng([0]),
      { sleepSeed: 19, answer: { kind: "pick_one", value: "market" } });
    expect(s.time.dayIndex).toBe(31);
    expect(s.flagStore[FLAG_ID.田地工作的成果]).toBe(2);
    expect(s.lifeHistory).toHaveLength(1);
    expect(settled.nightReportOnly?.some(e => e.kind === "NARRATION" && e.text.includes("1,200"))).toBe(true);
  });

  it("pauses before YASAI/brewing and replays the same DAILY_EV0 with an answer", () => {
    const pausedState = ev0SleepState();
    const pausedTick = pausedState.time.tickValue;
    const paused = finishPlayerSleep(pausedState, () => 0, undefined, identityRng([0, 0]), { sleepSeed: 968 });
    expect(paused.pendingDailyEvent?.eventId).toBe(0);
    expect(pausedState.time.tickValue).toBe(pausedTick);
    expect(pausedState.sleepSession).not.toBeNull();
    expect(pausedState.brewDays).toBeUndefined();

    const resolvedState = ev0SleepState();
    resolvedState.dailyEventSession = paused.pendingDailyEvent!.session;
    const resolved = finishPlayerSleep(
      resolvedState,
      () => 0,
      undefined,
      identityRng([0, 0, 1, 2, 3, 4]),
      { sleepSeed: 968, answer: { kind: "ask_yn", value: true } },
    );
    expect(resolved.pendingDailyEvent).toBeUndefined();
    expect(resolvedState.dailyEventLastRunDay).toBe(31);
    expect(resolvedState.dailyEventSession).toBeUndefined();
    expect(resolvedState.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(resolvedState.brewDays).toBe(1);
    expect(resolvedState.sleepSession).toBeNull();
  });
});

describe("YASAI nightly garden tick (FARM-BREW A2, AFTERTRA.ERB:366)", () => {
  function sleepingState() {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.time.tickValue = 2640; // day 1, 20:00
    state.time.dayIndex = 1;
    const farm = getFarm(state);
    Object.assign(farm[0], { type: 162, days: 0, grow: 3, dry: 0, food: 0, name: "番茄" });
    return state;
  }

  function putToSleep(state: ReturnType<typeof buildEmptyGameState>) {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    return resolveCommand(mockIssueCommandIntent(0, 402), state, {
      catalog: cat,
      now: () => 0,
    }).state;
  }

  it("clear-weather night advances the planted plot (days/dry/grow)", () => {
    const state = sleepingState();
    // Pin the REAL regional weather to 快晴 (0) — the YASAI TIME:5 source.
    const w = getWeatherState(state);
    w.gensokyoWeatherSystem[masterRegionId(state)] = 0;
    const slept = putToSleep(state);
    finishPlayerSleep(slept, () => 0, undefined, {
      next: () => 0,
      int: () => 0,
      pick: <T,>(a: readonly T[]) => a[0]!,
    });
    // Crossing the weather term applies one forecast crop step, then the
    // nightly YASAI pass applies the clear-weather growth step.
    expect(slept.farm![0]).toMatchObject({ days: 1, dry: 1, grow: 5 });
  });

  it("without an rng the tick is skipped (test-skip policy, same as DAYEVENT)", () => {
    const state = sleepingState();
    const slept = putToSleep(state);
    finishPlayerSleep(slept, () => 0);
    // The RNG-gated YASAI pass is skipped; the deterministic weather-term
    // crop projection still runs while the clock advances overnight.
    expect(slept.farm![0]).toMatchObject({ days: 0, grow: 4 });
  });
});

describe("GIFT_FAVORITE nightly flow (AFTERTRA.ERB:647)", () => {
  // A minimal gift catalog large enough that `createGift` reliably draws.
  function giftCatalog() {
    const mains: Record<string, { id: number; name: string; price: number; sense: string; sellArea: number }> = {};
    for (let c = 1; c <= 52; c++) {
      for (let r = 0; r < 10; r++) {
        const id = c * 10 + r;
        mains[String(id)] = { id, name: `本体${id}`, price: 600, sense: "握住/布製/装飾/", sellArea: 4095 };
      }
    }
    const adjects: Record<string, { id: number; name: string; sense: string; sellArea: number }> = {};
    for (let c = 1; c <= 21; c++) {
      for (let r = 0; r < 100; r++) {
        const id = c * 100 + r;
        adjects[String(id)] = { id, name: `饰${id}`, sense: "握住/", sellArea: 4095 };
      }
    }
    return { mains, adjects };
  }

  function sleepingStateWithGift() {
    setGiftCatalog(giftCatalog());
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    state.time.tickValue = 2640; // day 1, 20:00
    state.time.dayIndex = 1;
    // A gifted chara — the 626 土产屋 latch is set by purchase.
    state.charas[1] = buildCharaSlot(
      { id: 1, callName: "灵梦", BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {}, relations: {} },
      "神社:境内",
    );
    const g = createGift(() => 0.5, null)!;
    recordGiftPurchase(state, 1, g, 700, 0);
    state.sleepSession = { startedAtTick: 2640, requestedWakeMinute: 480, forced: false };
    return state;
  }

  it("finishPlayerSleep clears the 每日礼物 latch and emits the favorite narration into the night stream", () => {
    const state = sleepingStateWithGift();
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.每日礼物]).toBe(1);
    const events = finishPlayerSleep(state, () => 0);
    // 每日礼物 latch cleared by the wired GIFT_FAVORITE run.
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.每日礼物]).toBe(0);
    // The favorite narration is in the returned event stream (珍藏 prose).
    expect(events.some((e) => e.kind === "NARRATION" && /灵梦/.test(e.text))).toBe(true);
  });
});

describe("浓厚精液 禁欲机制 (AFTERTRA.ERB)", () => {
  /** 男性主角 + 精力满 + 就寝,无随机(禁欲块的 rng 分支跳过,烦躁分支不触发)。 */
  function abstainingState(): GameState {
    const state = buildEmptyGameState();
    state.master.state.TALENT[TALENT_ID.性別] = 2; // 男性(有阴茎)
    state.master.state.MAXBASE[BASE_ID.精力] = 1000;
    state.master.state.BASE[BASE_ID.精力] = 1000;
    state.time.tickValue = 1200;
    state.sleepSession = { startedAtTick: 1200, requestedWakeMinute: 480, forced: false };
    return state;
  }

  it("禁欲3日获得浓厚精液:精力满且每天不射精 → 禁自慰++ 到 3 → TALENT=1", () => {
    const state = abstainingState();
    // 第 1、2 夜:禁欲计数递增,但未到 3,不获得。
    finishPlayerSleep(state, () => 0);
    expect(state.flagStore[FLAG_ID.オナ禁]).toBe(1);
    expect(state.master.state.TALENT[TALENT_ID.濃厚精液]).toBeUndefined();
    state.sleepSession = { startedAtTick: state.time.tickValue, requestedWakeMinute: 480, forced: false };
    finishPlayerSleep(state, () => 0);
    expect(state.flagStore[FLAG_ID.オナ禁]).toBe(2);
    expect(state.master.state.TALENT[TALENT_ID.濃厚精液]).toBeUndefined();
    // 第 3 夜:获得【浓厚精液】。
    state.sleepSession = { startedAtTick: state.time.tickValue, requestedWakeMinute: 480, forced: false };
    const events = finishPlayerSleep(state, () => 0);
    expect(state.flagStore[FLAG_ID.オナ禁]).toBe(3);
    expect(state.master.state.TALENT[TALENT_ID.濃厚精液]).toBe(1);
    expect(state.master.state.MAXBASE[BASE_ID.精力]).toBe(1005); // MAXBASE 精力 +5
    expect(events.some((e) => e.kind === "NARRATION" && /获得.*浓厚精液/.test(e.text))).toBe(true);
  });

  it("射精次日消失:今日射精(TFLAG 一日一回 bit 8)→ 禁自慰归零 + 浓厚精液清零", () => {
    const state = abstainingState();
    state.master.state.TALENT[TALENT_ID.濃厚精液] = 1;
    state.flagStore[FLAG_ID.オナ禁] = 2; // 已禁欲 2 天,今天射了
    setTflagBit(state, TFLAG_ID.一日一回, 8);
    const events = finishPlayerSleep(state, () => 0);
    expect(state.flagStore[FLAG_ID.オナ禁]).toBe(0);
    expect(state.master.state.TALENT[TALENT_ID.濃厚精液]).toBe(0);
    expect(events.some((e) => e.kind === "NARRATION" && /浓厚精液.*消失/.test(e.text))).toBe(true);
  });

  it("精力不满也视为做过:体力消耗导致精力不满 → 禁欲归零", () => {
    const state = abstainingState();
    state.master.state.BASE[BASE_ID.精力] = 300; // 精力不满
    state.flagStore[FLAG_ID.オナ禁] = 2;
    finishPlayerSleep(state, () => 0);
    expect(state.flagStore[FLAG_ID.オナ禁]).toBe(0);
    // 上游 else 分支无条件 `TALENT:濃厚精液 = 0`。
    expect(state.master.state.TALENT[TALENT_ID.濃厚精液]).toBe(0);
  });

  it("女性主角不触发禁欲逻辑", () => {
    const state = abstainingState();
    state.master.state.TALENT[TALENT_ID.性別] = 1; // 女性(无阴茎)
    finishPlayerSleep(state, () => 0);
    expect(state.flagStore[FLAG_ID.オナ禁]).toBeUndefined();
    expect(state.master.state.TALENT[TALENT_ID.濃厚精液]).toBeUndefined();
  });
});
