import { banquetView } from "../../../runtime/world/banquet-view.js";
import { buildOutfitContext } from "../../../runtime/state/portrait-outfit-context.js";
import { applyNaturalDrift } from "../../../runtime/state/base-natural-drift.js";
import { describe, expect, it, vi } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { chooseBanquetTemplate, scheduleBanquet, advanceBanquets, advanceBanquetsInPlace, buildBanquetProgram, BANQUET_TEMPLATES } from "../../../runtime/world/banquet.js";
import { createRng } from "../../../runtime/command/rng.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { getWeatherState } from "../../../runtime/state/weather-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { runDayEnd } from "../../../runtime/state/day-end.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";

describe("banquet templates", () => {
  it("does not clone a save when the clock has no live banquet to advance", () => {
    const state = buildSeededGameState();
    const before = structuredClone(state);
    const clone = vi.spyOn(globalThis, "structuredClone");
    try {
      expect(advanceBanquetsInPlace(state, 10)).toEqual({ state, events: [], diagnostics: [] });
      expect(clone).not.toHaveBeenCalled();
      expect(state).toEqual(before);
    } finally {
      clone.mockRestore();
    }
  });
  function addNamed(state: ReturnType<typeof buildSeededGameState>, names: string[]) {
    names.forEach((name, index) => { const st = emptyCharaSlotState(); st.ABL[ABL_ID.親密] = 10; state.charas[index + 1] = { charaNum: index + 1, callName: name, location: "畜生界:广场", state: st }; });
  }
  it.each([
    [7, 1, 4, ["八千慧", "早鬼", "尤魔", "血枪", "美天", "慧之子"], "剑拔弩张"],
    [8, 1, 10, ["菫子", "魅魔", "梦月", "幻月", "幽香", "莲子", "梅莉", "米斯蒂娅"], "没有固定住处"],
    [10, 2, 3, ["蕾米莉亚", "露娜萨", "觉", "静叶", "丰姬", "白莲", "幻月", "紫苑", "咲夜", "阿燐", "阿空", "レイセン"], "长女大人万岁"],
    [11, 1, 8, ["正邪"], "正邪的信"],
  ])("ENKAI %i selects with gates and resumes authored prose", (id, season, date, names, prose) => {
    const state = buildSeededGameState(); state.time.season = season; state.time.date = date; addNamed(state, names);
    const selected = chooseBanquetTemplate(state, createRng(0)); expect(selected?.id).toBe(id);
    const program = buildBanquetProgram(selected!, Object.keys(state.charas).map(Number), [1], [], 1200);
    const copy = JSON.parse(JSON.stringify(program)); expect(copy.cursor).toBe(0);
    const scheduled = scheduleBanquet(state, createRng(0)); expect(scheduled.diagnostics).toEqual([]);
    const offsets = new Map([[7, 4], [8, 3], [10, 3], [11, 2]]);
    expect(Math.floor(scheduled.instance!.scheduledStartTick / 1440)).toBe(Math.floor(state.time.tickValue / 1440) + offsets.get(id)!);
    const rooms = new Map([[7, 653], [8, 708], [10, 218], [11, 703]]);
    expect(scheduled.state.flagStore[FLAG_ID.宴会会場]).toBe(rooms.get(id));
    if (id === 7) {
      expect(scheduled.instance!.hosts).toEqual([4, 5, 6]);
      expect(scheduled.instance!.scheduledStartTick % 1440).toBeGreaterThanOrEqual(1100);
      expect(scheduled.instance!.scheduledStartTick % 1440).toBeLessThanOrEqual(1140);
    }
    scheduled.state.time.tickValue = scheduled.instance!.scheduledStartTick;
    scheduled.state.master.location = scheduled.instance!.venue;
    const started = advanceBanquetsInPlace(scheduled.state);
    expect(started.events.some((e) => e.kind === "NARRATION" && e.text.includes(prose))).toBe(true);
  });
  it("fails closed when ENKAI 11 intimacy gate is not met", () => { const state = buildSeededGameState(); state.time.season = 1; state.time.date = 8; addNamed(state, ["正邪"]); state.charas[1]!.state.ABL[ABL_ID.親密] = 7; expect(chooseBanquetTemplate(state, createRng(0))).toBeUndefined(); });
  it("fails closed when ENKAI 7 is missing an authored participant", () => { const state = buildSeededGameState(); state.time.season = 1; state.time.date = 4; addNamed(state, ["八千慧", "早鬼", "尤魔", "血枪", "美天"]); expect(chooseBanquetTemplate(state, createRng(0))).toBeUndefined(); });
  it("fails closed when ENKAI 8 has fewer than eight homeless participants", () => { const state = buildSeededGameState(); state.time.season = 1; state.time.date = 10; addNamed(state, ["一", "二", "三", "四", "五", "六", "七"]); expect(chooseBanquetTemplate(state, createRng(0))).toBeUndefined(); });
  it.each([
    [2, 4, 25, 9, [1, 2, 11], [10]],
    [3, 3, 10, 409, [52, 53, 72, 75], [62]],
    [9, 2, 20, 11, [1, 11], [26, 14, 15, 16, 17, 23, 66, 29, 31, 42]],
  ] as const)("ENKAI %i distinguishes venue numbers from characters", (id, season, date, room, hosts, guests) => {
    const state = buildSeededGameState();
    Object.assign(state.time, { dayIndex: 0, tickValue: 0, season, date });
    for (const charaNum of [...hosts, ...guests]) {
      state.charas[charaNum] = { charaNum, location: "神社:境内", state: emptyCharaSlotState() };
    }
    const scheduled = scheduleBanquet(state, createRng(1));
    expect(scheduled.diagnostics).toEqual([]);
    expect(scheduled.instance).toMatchObject({ templateId: id, hosts, guests });
    expect(scheduled.state.flagStore[FLAG_ID.宴会会場]).toBe(room);
    if (id === 9) {
      expect(scheduled.instance!.scheduledStartTick).toBe(3 * 1440 + 1140);
      state.charas[11]!.state.CFLAG[CFLAG_ID.出禁] = 1;
      expect(chooseBanquetTemplate(state, createRng(1))).toBeUndefined();
    }
  });

  it("uses the player base and eligible weights on Saturday, and restores the balcony on load", () => {
    const state = buildSeededGameState();
    Object.assign(state.time, { dayIndex: 5, date: 1, season: 1 });
    for (const charaNum of [1, 15, 16, 50, 58, 59]) {
      state.charas[charaNum] = { charaNum, location: "神社:庭", state: emptyCharaSlotState() };
    }
    const last = { ...createRng(1), int: (max: number) => max - 1 };
    state.homeLocation = "神社:居間";
    state.master.location = "紅魔館:大露台";
    expect(chooseBanquetTemplate(state, last)?.id).toBe(1);
    state.homeLocation = "紅魔館:大露台";
    expect(chooseBanquetTemplate(state, { ...last, int: () => 99 })?.id).toBe(1);
    const scheduled = scheduleBanquet(state, last);
    expect(scheduled.instance).toMatchObject({ templateId: 6, hosts: [15, 58, 59], guests: [16, 50], venue: "紅魔館:大露台" });
    expect(scheduled.instance!.scheduledStartTick % 1440).toBe(1140);
    const loaded = migrateGameState(scheduled.state, state).state;
    expect(loaded.flagStore[FLAG_ID.宴会会場]).toBe(324);
    loaded.time.tickValue = scheduled.instance!.scheduledStartTick;
    advanceBanquetsInPlace(loaded);
    expect(loaded.charas[15]!.state.CFLAG[CFLAG_ID.現在位置]).toBe(324);
    state.charas[16]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    expect(chooseBanquetTemplate(state, last)?.id).toBe(1);
  });

  it("keeps the indoor Seija venue open and tests the canonical intimacy gate", () => {
    const state = buildSeededGameState();
    Object.assign(state.time, { dayIndex: 0, season: 1, date: 8 });
    addNamed(state, ["正邪"]);
    state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(scheduleBanquet(state, createRng(1)).state.flagStore[FLAG_ID.宴会会場]).toBe(733);
    state.charas[1]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    expect(chooseBanquetTemplate(state, createRng(1))).toBeUndefined();
  });

  it("cancels a rainy outdoor party even after a clock jump and leaves unrelated jobs intact", () => {
    const state = buildSeededGameState();
    Object.assign(state.time, { dayIndex: 5, season: 1, date: 1 });
    addNamed(state, ["灵梦"]);
    state.charas[1]!.state.CFLAG[CFLAG_ID.职种] = 12;
    getWeatherState(state).gensokyoWeatherSystem.fill(5);
    const scheduled = scheduleBanquet(state, createRng(1));
    scheduled.state.time.tickValue = scheduled.instance!.scheduledStartTick;
    scheduled.state.flagStore[FLAG_ID.宴会差し入れ] = 51;
    advanceBanquetsInPlace(scheduled.state);
    expect(scheduled.state.worldEvents![0]!.phase).toBe("cancelled");
    expect(scheduled.state.flagStore[FLAG_ID.宴会差し入れ]).toBe(0);
    expect(scheduled.state.charas[1]!.state.CFLAG[CFLAG_ID.职种]).toBe(12);
  });

  it("gives forced templates priority over weighted Saturday template", () => {
    const state = buildSeededGameState();
    state.time.season = 3;
    state.time.date = 16;
    expect(chooseBanquetTemplate(state, createRng(0))?.id).toBe(4);
  });
  it("keeps sleepers pending and admits them after they wake", () => {
    const state = buildSeededGameState();
    state.time.season = 3; state.time.date = 16;
    state.charas[67] = { charaNum: 67, callName: "静叶", location: "人間之里:中央広場", homeLocation: "人間之里:中央広場", state: emptyCharaSlotState() };
    state.charas[70] = { charaNum: 70, callName: "穰子", location: "人間之里:中央広場", homeLocation: "人間之里:中央広場", state: emptyCharaSlotState() };
    state.charas[16] = {
      charaNum: 16, callName: "蕾米", location: "人間之里:鈴奈庵", homeLocation: "紅魔館:蕾米莉亜私室",
      state: emptyCharaSlotState(),
    };
    state.charas[16]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const scheduled = scheduleBanquet(state, createRng(0));
    expect(scheduled.instance?.venue).toBe("人間之里:中央広場");
    expect(scheduled.instance?.participants).not.toContain(16);
    const event = scheduled.state.worldEvents?.[0];
    if (!event || event.kind !== "banquet") throw new Error("banquet was not scheduled");
    event.participants = [16]; event.hosts = []; event.guests = [16]; event.workRemaining = { 16: 100 };
    scheduled.state.time.tickValue = event.scheduledStartTick;
    advanceBanquetsInPlace(scheduled.state);
    const active = scheduled.state.worldEvents?.[0];
    expect(active?.kind === "banquet" ? active.participants : null).toEqual([16]);
    expect(active?.kind === "banquet" ? active.workRemaining : null).toEqual({ 16: 100 });
    expect(active?.kind === "banquet" ? active.program : null).toBeDefined();
    expect(scheduled.state.charas[16]!.state.CFLAG[CFLAG_ID.宴会参加] ?? 0).toBe(0);
    expect(scheduled.state.charas[16]!.location).not.toBe(event.venue);
    // Waking is a scheduler transition, not a banquet teleport. Once sleep
    // clears, the pending JOB_49 projection moves the invitee to the venue.
    scheduled.state.charas[16]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    advanceBanquetsInPlace(scheduled.state);
    expect(scheduled.state.worldEvents?.[0]?.kind === "banquet" ? scheduled.state.worldEvents[0].workRemaining : null).toEqual({ 16: 100 });
    reprojectSchedules(scheduled.state, event.scheduledStartTick, event.scheduledStartTick + 1);
    expect(scheduled.state.charas[16]!.location).toBe(event.venue);
    expect(scheduled.state.charas[16]!.state.CFLAG[CFLAG_ID.宴会参加]).toBe(1);
    expect(scheduled.state.charas[16]!.state.CFLAG[CFLAG_ID.职种]).toBe(49);
  });
  it("keeps a sleeping host at home during cleanup and moves them after wake", () => {
    const state = buildSeededGameState();
    state.time.dayIndex = 5;
    state.time.season = 1;
    state.time.date = 1;
    const home = "神社:本殿";
    state.charas[1] = { charaNum: 1, callName: "客人", location: home, homeLocation: home, state: emptyCharaSlotState() };
    state.charas[1]!.state.CFLAG[313] = 1;
    const scheduled = scheduleBanquet(state, createRng(1));
    const event = scheduled.state.worldEvents?.[0];
    if (!event || event.kind !== "banquet") throw new Error("banquet was not scheduled");
    event.participants = [1];
    event.hosts = [1];
    event.guests = [];
    event.workRemaining = { 1: 0 };
    event.cleanupRemaining = { 1: 100 };
    event.phase = "cleanup";
    scheduled.state.time.tickValue = event.scheduledStartTick + 1;
    advanceBanquetsInPlace(scheduled.state);
    const cleanup = scheduled.state.worldEvents?.[0];
    if (!cleanup || cleanup.kind !== "banquet") throw new Error("banquet cleanup state missing");
    expect(scheduled.state.charas[1]!.location).toBe(home);
    expect(scheduled.state.charas[1]!.state.CFLAG[350]).toBe(50);
    expect(cleanup.cleanupRemaining).toEqual({ 1: 100 });

    scheduled.state.charas[1]!.state.CFLAG[313] = 0;
    reprojectSchedules(scheduled.state, cleanup.scheduledStartTick, cleanup.scheduledStartTick + 1);
    expect(scheduled.state.charas[1]!.location).toBe(cleanup.venue);
  });

  it("persists a scheduled instance and progresses phases deterministically", () => {
    const state = buildSeededGameState();
    state.time.dayIndex = 5;
    state.time.season = 1;
    state.time.date = 1;
    state.charas[1] = { charaNum: 1, callName: "客人", location: "神社:本殿", state: emptyCharaSlotState() };
    const scheduled = scheduleBanquet(state, createRng(1));
    expect(scheduled.instance?.phase).toBe("scheduled");
    expect(scheduled.state.worldEvents).toHaveLength(1);
    scheduled.state.worldEvents![0]!.participants = [1];
    scheduled.state.worldEvents![0]!.workRemaining = { 1: 100 };
    scheduled.state.time.tickValue = scheduled.instance!.scheduledStartTick;
    const active = advanceBanquets(scheduled.state);
    expect(active.state.worldEvents?.[0]?.phase).toBe("active");
  });
  it("anchors the scheduled start day to canonical tick time", () => {
    const state = buildSeededGameState();
    // Simulate an imported save whose legacy dayIndex still says Saturday 5,
    // while the monotonic time authority is already day 2.
    state.time.dayIndex = 5;
    state.time.tickValue = 2 * 1440;
    state.time.season = 1;
    state.time.date = 1;
    state.charas[1] = { charaNum: 1, callName: "客人", location: "神社:本殿", state: emptyCharaSlotState() };
    const scheduled = scheduleBanquet(state, createRng(1));
    expect(scheduled.instance).toBeDefined();
    expect(Math.floor(scheduled.instance!.scheduledStartTick / 1440)).toBe(3);
  });
  it("stores a seven-beat program and upstream-compatible banquet mirrors", () => {
    const state = buildSeededGameState();
    state.time.dayIndex = 5;
    state.time.season = 1;
    state.time.date = 1;
    state.flagStore[FLAG_ID.宴会差し入れ] = 77;
    state.charas[1] = { charaNum: 1, callName: "客人", location: "神社:本殿", state: emptyCharaSlotState() };
    const scheduled = scheduleBanquet(state, createRng(1));
    const instance = scheduled.state.worldEvents?.[0];
    expect(instance?.kind).toBe("banquet");
    if (!instance || instance.kind !== "banquet") throw new Error("banquet was not scheduled");
    expect(instance.program?.beats.map((beat) => beat.kind)).toEqual([
      "arrival", "toast", "social", "performance", "incident", "feature", "closing",
    ]);
    expect(scheduled.state.flagStore[FLAG_ID.banquetTemplate]).toBe(instance.templateId);
    expect(scheduled.state.flagStore[FLAG_ID.banquetScale]).toBe(instance.initialScale);
    expect(scheduled.state.flagStore[FLAG_ID.banquetParticipantCount]).toBe(instance.participants.length);
    expect(scheduled.state.flagStore[FLAG_ID.宴会差し入れ]).toBe(0);
  });
  it("does not replace an already scheduled long event at the next day-end hook", () => {
    const state = buildSeededGameState();
    state.time.dayIndex = 5;
    state.time.season = 1;
    state.time.date = 1;
    state.charas[1] = { charaNum: 1, callName: "客人", location: "神社:本殿", state: emptyCharaSlotState() };
    const first = scheduleBanquet(state, createRng(1));
    const second = scheduleBanquet(first.state, createRng(2));
    expect(second.state.worldEvents).toHaveLength(1);
    expect(second.state.worldEvents?.[0]?.id).toBe(first.state.worldEvents?.[0]?.id);
    expect(second.events).toHaveLength(0);
  });
  it("commits the scheduled event and all banquet mirrors through the day-end boundary", () => {
    const state = buildSeededGameState();
    state.time.dayIndex = 5;
    state.time.season = 1;
    state.time.date = 1;
    state.flagStore[FLAG_ID.banquetEnabled] = 1;
    state.flagStore[FLAG_ID.宴会差し入れ] = 91;
    runDayEnd(state);
    const event = state.worldEvents?.find((candidate) => candidate.kind === "banquet");
    expect(event?.kind).toBe("banquet");
    if (!event || event.kind !== "banquet") throw new Error("banquet was not scheduled at day end");
    expect(state.flagStore[FLAG_ID.banquetTemplate]).toBe(event.templateId);
    expect(state.flagStore[FLAG_ID.banquetScale]).toBe(event.initialScale);
    expect(state.flagStore[FLAG_ID.banquetParticipantCount]).toBe(event.participants.length);
    expect(state.flagStore[FLAG_ID.宴会差し入れ]).toBe(0);
  });
  it("settles beats once and projects location, relationship, dirt, and flags in place", () => {
    const state = buildSeededGameState();
    state.time.dayIndex = 5;
    state.time.season = 1;
    state.time.date = 1;
    state.flagStore[FLAG_ID.宴会差し入れ] = 77;
    state.charas[1] = { charaNum: 1, callName: "客人", location: "神社:本殿", state: emptyCharaSlotState() };
    state.charas[1]!.state.CFLAG[300] = 2;
    const initialFavor = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    const scheduled = scheduleBanquet(state, createRng(1));
    const event = scheduled.state.worldEvents?.[0];
    expect(event?.kind).toBe("banquet");
    if (!event || event.kind !== "banquet") throw new Error("banquet was not scheduled");
    event.participants = [1];
    event.hosts = [];
    event.guests = [1];
    event.workRemaining = { 1: 999999 };
    event.program = buildBanquetProgram(BANQUET_TEMPLATES[0]!, [1], [], [1], event.initialScale);
    scheduled.state.time.tickValue = event.scheduledStartTick;
    scheduled.state.master.location = event.venue;
    const start = advanceBanquetsInPlace(scheduled.state);
    expect(start.state).toBe(scheduled.state);
    expect(start.state.worldEvents?.[0]?.phase).toBe("active");
    expect(start.state.charas[1]!.location).toBe(event.venue);
    expect(start.state.charas[1]!.state.CFLAG[CFLAG_ID.宴会参加]).toBe(1);
    expect(start.state.worldEvents?.[0]?.program?.cursor).toBeGreaterThanOrEqual(2);
    scheduled.state.time.tickValue = event.scheduledStartTick + (event.program?.beats[2]?.offsetMinutes ?? 1);
    advanceBanquetsInPlace(scheduled.state);
    expect(scheduled.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBeGreaterThan(initialFavor);

    scheduled.state.time.tickValue = event.forcedEndTick;
    const end = advanceBanquetsInPlace(scheduled.state);
    expect(end.state.worldEvents?.[0]?.phase).toBe("resolved");
    expect(end.state.worldEvents?.[0]?.program?.beats.every((beat) => beat.status === "completed")).toBe(true);
    expect(end.state.yogore?.[event.venue]).toBe(1000);
    expect(end.state.charas[1]!.location).toBe("神社:本殿");
    expect(end.state.charas[1]!.state.CFLAG[CFLAG_ID.宴会参加]).toBe(0);
    expect(end.state.charas[1]!.state.CFLAG[300]).toBe(2);
    expect(end.state.flagStore[FLAG_ID.banquetTemplate]).toBe(0);
    expect(end.state.flagStore[FLAG_ID.宴会差し入れ]).toBe(0);
  });
});


describe("banquet attendance and work", () => {
  function party() {
    const state = buildSeededGameState();
    Object.assign(state.time, { dayIndex: 5, season: 1, date: 1 });
    for (const id of [1, 10, 11, 15]) {
      state.charas[id] = { charaNum: id, callName: `客人${id}`, location: "神社:本殿", state: emptyCharaSlotState() };
      state.charas[id]!.state.MAXBASE[BASE_ID.酒気] = 1000;
    }
    const scheduled = scheduleBanquet(state, createRng(1));
    const event = scheduled.instance!;
    event.participants = [1, 10, 11, 15];
    event.hosts = [1];
    event.guests = [10, 11, 15];
    event.workRemaining = Object.fromEntries(event.participants.map(id => [id, event.initialScale]));
    event.cleanupRemaining = { 1: Math.floor(event.initialScale / 6) };
    event.program = buildBanquetProgram(BANQUET_TEMPLATES[0]!, event.participants, event.hosts, event.guests, event.initialScale);
    scheduled.state.master.location = event.venue;
    scheduled.state.time.tickValue = event.scheduledStartTick;
    return { state: scheduled.state, event };
  }

  it("uses individual capacity, does not pull companions away, and keeps early departures across load", () => {
    const { state, event } = party();
    state.charas[10]!.state.TALENT[TALENT_ID.酒耐性] = 3;
    state.charas[11]!.state.TALENT[TALENT_ID.酒耐性] = -1;
    state.charas[15]!.state.CFLAG[CFLAG_ID.同行] = 1;
    advanceBanquetsInPlace(state);
    expect(state.charas[10]!.state.BASE[BASE_ID.仕事量]).toBeGreaterThanOrEqual(event.initialScale * 2);
    expect(state.charas[11]!.state.MAXBASE[BASE_ID.仕事量]).toBeLessThan((event.initialScale + 500) * .75);
    expect(state.charas[15]!.location).toBe("神社:本殿");
    const live = state.worldEvents![0]!;
    if (live.kind !== "banquet") throw new Error("missing banquet");
    live.workRemaining[11] = 10;
    state.time.tickValue++;
    advanceBanquetsInPlace(state);
    const loaded = migrateGameState(state, state).state;
    expect(loaded.charas[11]!.location).toBe("神社:本殿");
    expect(loaded.charas[11]!.state.CFLAG[CFLAG_ID.职种]).toBe(0);
    expect(loaded.charas[10]!.state.MAXBASE[BASE_ID.仕事量]).toBe(state.charas[10]!.state.MAXBASE[BASE_ID.仕事量]);
  });

  it("does not replay missed lines or award remote favour on late arrival", () => {
    const { state, event } = party();
    state.master.location = "人間之里:中央広場";
    state.time.tickValue += event.program!.beats[2]!.offsetMinutes;
    expect(advanceBanquetsInPlace(state).events).toEqual([]);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(0);
    expect(banquetView(state)?.seats.size).toBe(0);
    state.master.location = event.venue;
    expect(advanceBanquetsInPlace(state, 0).events).toEqual([]);
    expect(banquetView(state)?.current).toBe(2);
    expect(banquetView(state)?.seats.get(15)?.outfit).toBe("晚宴礼服套装");
    expect(buildOutfitContext(state, 15).clothesSet).toBe(67);
  });

  it("drinks with elapsed time, exempts abstainers, preserves a collapsed guest and skips double work decay", () => {
    const { state } = party();
    state.charas[11]!.state.TALENT[TALENT_ID.酒耐性] = -2;
    state.charas[15]!.state.CFLAG[CFLAG_ID.妊娠自覚状態] = 1;
    advanceBanquetsInPlace(state);
    for (const id of [10, 11, 15]) {
      const slot = state.charas[id]!;
      const before = slot.state.BASE[BASE_ID.仕事量];
      applyNaturalDrift(slot, slot.location, 10, { banquetWorker: true, randomInt: () => 2 });
      expect(slot.state.BASE[BASE_ID.仕事量]).toBe(before);
      expect(slot.state.BASE[BASE_ID.酒気]).toBe(id === 10 ? 70 : 0);
    }
    state.charas[10]!.state.BASE[BASE_ID.酒気] = 900;
    reprojectSchedules(state, state.time.tickValue, state.time.tickValue + 1, () => 0);
    const loaded = migrateGameState(state, state).state;
    expect(loaded.charas[10]!.state.TCVAR[TCVAR_ID.泥酔]).toBe(1);
    expect(loaded.charas[10]!.state.CFLAG[CFLAG_ID.职种]).toBe(51);
    expect(banquetView(loaded)?.seats.get(10)?.status).toBe("醉倒");
    expect(banquetView(loaded)?.seats.get(15)?.status).toBe("不饮酒");
    loaded.charas[10]!.state.BASE[BASE_ID.酒気] = 100;
    reprojectSchedules(loaded, loaded.time.tickValue, loaded.time.tickValue + 1, () => 0);
    expect(loaded.charas[10]!.state.CFLAG[CFLAG_ID.职种]).not.toBe(51);
    expect(banquetView(loaded)?.seats.has(10)).toBe(false);
  });

  it("retains help through setup, saves, and a separate cleanup interval", () => {
    const { state, event } = party();
    state.time.tickValue -= 20;
    advanceBanquetsInPlace(state);
    state.charas[1]!.state.BASE[BASE_ID.仕事量] = 140;
    state.time.tickValue += 5;
    advanceBanquetsInPlace(state, 5);
    const loaded = migrateGameState(state, state).state;
    expect(loaded.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(90);
    loaded.time.tickValue = event.scheduledStartTick + event.program!.activeDurationMinutes;
    advanceBanquetsInPlace(loaded, event.program!.activeDurationMinutes + 15);
    expect(loaded.worldEvents![0]!.phase).toBe("cleanup");
    expect(loaded.charas[1]!.state.CFLAG[CFLAG_ID.职种]).toBe(50);
    expect(loaded.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(event.cleanupRemaining[1]);
    loaded.charas[1]!.state.BASE[BASE_ID.仕事量] = 10;
    loaded.time.tickValue++;
    advanceBanquetsInPlace(loaded);
    expect(loaded.worldEvents![0]!.phase).toBe("resolved");
    expect(banquetView(loaded)).toBeUndefined();
    expect(buildOutfitContext(loaded, 15).clothesSet).not.toBe(67);
  });
});
