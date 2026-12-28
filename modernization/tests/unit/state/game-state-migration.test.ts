import { describe, expect, it } from "vitest";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import {
  GAME_STATE_SCHEMA_VERSION,
  migrateGameState,
} from "../../../runtime/state/game-state-migration.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { TFLAG_ID } from "../../../runtime/state/tflag.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import {
  createAgentRuntimeState,
  ensureCognitiveState,
  getAgentDailyCharacterRecord,
  recordAgentDailyLocationVisit,
} from "../../../runtime/agent/index.js";
import { RINNOSUKE_HOME, RINNOSUKE_ROLE } from "../../../runtime/world/dynamic-characters.js";

function baseline(): GameState {
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
    homeLocation: "神社:自室",
    masterWakeMinute: 420,
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:自室",
      state: emptyCharaSlotState(),
    },
    charas: {
      1: {
        charaNum: 1,
        callName: "霊夢",
        location: "神社:居間",
        homeLocation: "神社:自室",
        state: emptyCharaSlotState(),
      },
      2: {
        charaNum: 2,
        callName: "留琴",
        location: "神社:小的倉庫",
        homeLocation: "神社:小的倉庫",
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    tflagStore: {},
    money: 99999,
    items: {},
    itemSales: {},
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("migrateGameState", () => {
  it("normalizes and round-trips temporary festival outfit snapshots", () => {
    const old = {
      ...baseline(),
      festivalOutfitSnapshots: {
        1: { 16: 4, bad: "discard" },
        invalid: { 2: 3 },
      },
    } as unknown as GameState;

    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.festivalOutfitSnapshots).toEqual({ 1: { 16: 4 } });

    const roundTrip = migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state;
    expect(roundTrip.festivalOutfitSnapshots).toEqual(migrated.festivalOutfitSnapshots);
  });

  it("migrates named savedata separately from numeric FLAG slots", () => {
    const legacy = migrateGameState(baseline(), baseline()).state;
    expect(legacy.dlcSavedata).toEqual({});

    const raw = {
      ...baseline(),
      dlcSavedata: { One_Minute_Man: 1, malformed: "discard" },
    } as unknown as GameState;
    const migrated = migrateGameState(raw, baseline()).state;
    expect(migrated.dlcSavedata).toEqual({ One_Minute_Man: 1 });

    const roundTrip = migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state;
    expect(roundTrip.dlcSavedata).toEqual(migrated.dlcSavedata);
    expect(roundTrip.flagStore).not.toHaveProperty("One_Minute_Man");
  });

  it("preserves a resumable New Year prompt and 大晦日 schedule snapshot", () => {
    const old = baseline() as GameState & { festivalEventSession: unknown };
    old.schemaVersion = 23;
    old.festivalEventSession = {
      kind: "new-year",
      dayIndex: 124,
      prompt: {
        kind: "pick_one",
        question: "那么、主人公今年的抱负是…",
        options: [1, 2, 3, 4, 5, 6].map((id) => ({ id, label: `选项${id}` })),
      },
    };
    old.festivalScheduleSnapshots = {
      1: { returnTime: 1000.9, sleepTime: 900.2 },
      invalid: { returnTime: "bad", sleepTime: 120 },
    } as unknown as GameState["festivalScheduleSnapshots"];

    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline()).state;
    expect(migrated.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(migrated.festivalEventSession?.dayIndex).toBe(124);
    expect(migrated.festivalEventSession?.prompt.options).toHaveLength(6);
    expect(migrated.festivalScheduleSnapshots).toEqual({
      1: { returnTime: 1000, sleepTime: 900 },
    });

    const roundTrip = migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state;
    expect(roundTrip.festivalEventSession).toEqual(migrated.festivalEventSession);
    expect(roundTrip.festivalScheduleSnapshots).toEqual(migrated.festivalScheduleSnapshots);
  });

  it("migrates schema 21 Experience and materialization state with strict bounded cleanup", () => {
    const old = baseline() as GameState & { acceptedExperiences: unknown[] };
    old.schemaVersion = 21;
    old.agentRuntime = createAgentRuntimeState();
    old.agentRuntime.materialization.lastSeenTicks = Object.fromEntries(
      Array.from({ length: 300 }, (_, index) => [index + 1, index]),
    );
    const valid = Array.from({ length: 260 }, (_, index) => ({
      id: `experience-${index}`,
      schemaVersion: 1,
      factClass: "character-soft",
      kind: "reading",
      startTick: index,
      endTick: index,
      actorIds: [1],
      participantIds: [1],
      locationIds: [],
      visibility: { participantIds: [1], witnessIds: [], public: false },
      sourceIds: [`source-${index}`],
      contextHash: `hash-${index}`,
      payload: { summary: `entry ${index}` },
    }));
    old.acceptedExperiences = [
      { ...valid[0], payload: { summary: "bad", stateDiff: { flag: 1 } } },
      ...valid,
      { ...valid[10] },
      { ...valid[11], id: "duplicate-source" },
    ];

    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(migrated.acceptedExperiences).toHaveLength(256);
    expect(migrated.acceptedExperiences?.[0].id).toBe("experience-4");
    expect(new Set(migrated.acceptedExperiences?.map((entry) => entry.id)).size).toBe(256);
    expect(migrated.acceptedExperiences?.some((entry) => entry.id === "duplicate-source")).toBe(false);
    expect(Object.keys(migrated.agentRuntime!.materialization.lastSeenTicks)).toHaveLength(256);
    expect(migrated.agentRuntime!.materialization).toMatchObject({
      budgetDay: -1,
      requestCount: 0,
      requestedCharaNums: [],
      requestKeys: [],
    });
    const roundTrip = migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state;
    expect(roundTrip.acceptedExperiences).toEqual(migrated.acceptedExperiences);
    expect(roundTrip.agentRuntime?.materialization).toEqual(migrated.agentRuntime?.materialization);
  });

  it("backfills empty S2 state when schema 21 fields are absent", () => {
    const old = baseline();
    old.schemaVersion = 21;
    old.agentRuntime = createAgentRuntimeState();
    delete (old as Partial<GameState>).acceptedExperiences;
    delete (old.agentRuntime as Partial<typeof old.agentRuntime>).materialization;
    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.acceptedExperiences).toEqual([]);
    expect(migrated.agentRuntime?.materialization).toMatchObject({
      lastSeenTicks: {}, materializedThroughTicks: {}, budgetDay: -1, requestCount: 0,
    });
  });

  it("backfills one stable Rinnosuke resident into saves that predate authored shopkeepers", () => {
    const old = baseline();
    const migrated = migrateGameState(old, baseline()).state;
    const entries = Object.entries(migrated.dynamicCharacters ?? {}).filter(([, meta]) =>
      meta.origin === "authored" && meta.role === RINNOSUKE_ROLE,
    );

    expect(entries).toHaveLength(1);
    const [id, meta] = entries[0]!;
    expect(meta).toMatchObject({ homeLocation: RINNOSUKE_HOME, species: "半人半妖" });
    expect(migrated.charas[Number(id)]).toMatchObject({
      callName: "霖之助",
      location: RINNOSUKE_HOME,
      homeLocation: RINNOSUKE_HOME,
    });
    expect(migrated.nextDynamicCharaNum).toBe(Number(id) + 1);

    const roundTrip = migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state;
    expect(Object.values(roundTrip.dynamicCharacters ?? {}).filter((meta) =>
      meta.origin === "authored" && meta.role === RINNOSUKE_ROLE,
    )).toHaveLength(1);
  });

  it("repairs a persisted Rinnosuke zero alcohol ceiling and clears stale drunkenness", () => {
    const seeded = migrateGameState(baseline(), baseline()).state;
    const rinnosukeEntry = Object.entries(seeded.dynamicCharacters ?? {}).find(([, meta]) =>
      meta.origin === "authored" && meta.role === RINNOSUKE_ROLE,
    );
    expect(rinnosukeEntry).toBeDefined();
    const rinnosukeId = Number(rinnosukeEntry![0]);
    const legacy = JSON.parse(JSON.stringify(seeded)) as GameState;
    const rinnosuke = legacy.charas[rinnosukeId]!;
    rinnosuke.state.BASE[BASE_ID.酒気] = 240;
    rinnosuke.state.MAXBASE[BASE_ID.酒気] = 0;
    rinnosuke.state.TCVAR[TCVAR_ID.泥酔] = 1;

    const repaired = migrateGameState(legacy, baseline()).state.charas[rinnosukeId]!;

    expect(repaired.state.BASE[BASE_ID.酒気]).toBe(0);
    expect(repaired.state.MAXBASE[BASE_ID.酒気]).toBe(1_000);
    expect(repaired.state.TCVAR[TCVAR_ID.泥酔]).toBe(0);
  });

  it("keeps a persisted banquet program and origin snapshots across save migration", () => {
    const old = baseline();
    old.worldEvents = [{
      kind: "banquet",
      id: "banquet-8-1",
      templateId: 1,
      seed: 42,
      venue: "神社:境内",
      scheduledStartTick: 1200,
      forcedEndTick: 1400,
      phase: "active",
      participants: [1],
      hosts: [],
      guests: [1],
      excluded: [],
      workRemaining: { 1: 300 },
      cleanupRemaining: {},
      initialScale: 1000,
      finalScale: 1000,
      originLocations: { 1: "神社:居間" },
      originRoomIds: { 1: 2 },
      program: {
        version: 1,
        activeDurationMinutes: 100,
        cursor: 2,
        momentum: 13,
        beats: [
          { id: "b1", kind: "arrival", title: "到场", offsetMinutes: -15, participants: [1], status: "completed", outcome: "warmth" },
          { id: "b2", kind: "toast", title: "开场与祝酒", offsetMinutes: 0, participants: [1], status: "completed", outcome: "warmth" },
        ],
      },
    }];

    const migrated = migrateGameState(old, baseline());
    const banquet = migrated.state.worldEvents?.[0];
    expect(banquet?.kind).toBe("banquet");
    if (!banquet || banquet.kind !== "banquet") throw new Error("banquet was not migrated");
    expect(banquet.program?.cursor).toBe(2);
    expect(banquet.program?.beats[1]?.outcome).toBe("warmth");
    expect(banquet.originLocations?.[1]).toBe("神社:居間");
    expect(banquet.originRoomIds?.[1]).toBe(2);
    expect(migrated.state.flagStore[30]).toBe(1);
    expect(migrated.state.flagStore[31]).toBe(1000);
    expect(migrated.state.flagStore[35]).toBe(1);
  });

  it("does not project a scheduled banquet into rooms before its preparation window", () => {
    const old = baseline();
    old.worldEvents = [{
      kind: "banquet",
      id: "scheduled-banquet",
      templateId: 1,
      seed: 1,
      venue: "神社:境内",
      scheduledStartTick: 1200,
      forcedEndTick: 1400,
      phase: "scheduled",
      participants: [1],
      hosts: [1],
      guests: [],
      excluded: [],
      workRemaining: { 1: 300 },
      cleanupRemaining: { 1: 100 },
      initialScale: 1000,
      finalScale: 1000,
    }];

    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.charas[1]!.location).toBe("神社:居間");
    expect(migrated.charas[1]!.state.CFLAG[CFLAG_ID.职种] ?? 0).toBe(0);
    expect(migrated.charas[1]!.state.CFLAG[CFLAG_ID.行动] ?? 0).toBe(0);
  });

  it("keeps a sleeping active-banquet participant at home during save migration", () => {
    const old = baseline();
    old.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    old.worldEvents = [{
      kind: "banquet",
      id: "active-banquet",
      templateId: 1,
      seed: 1,
      venue: "神社:境内",
      scheduledStartTick: 420,
      forcedEndTick: 1400,
      phase: "active",
      participants: [1],
      hosts: [],
      guests: [1],
      excluded: [],
      workRemaining: { 1: 300 },
      cleanupRemaining: {},
      initialScale: 1000,
      finalScale: 1000,
    }];

    const migrated = migrateGameState(old, baseline()).state;
    const target = migrated.charas[1]!;
    expect(target.location).toBe("神社:居間");
    expect(target.state.CFLAG[CFLAG_ID.宴会参加] ?? 0).toBe(0);
    expect(target.state.CFLAG[CFLAG_ID.职种]).toBe(49);
    expect(target.state.CFLAG[CFLAG_ID.行动]).toBe(5);
    expect(target.state.BASE[BASE_ID.仕事量]).toBe(300);
    expect(migrated.worldEvents?.[0]?.kind === "banquet" ? migrated.worldEvents[0].originLocations?.[1] : undefined).toBe("神社:居間");
  });

  it("repairs a legacy forced-venue sleeper while retaining pending banquet work", () => {
    const old = baseline();
    const target = old.charas[1]!;
    target.location = "神社:境内";
    target.state.CFLAG[CFLAG_ID.睡眠] = 1;
    target.state.CFLAG[CFLAG_ID.宴会参加] = 1;
    target.state.CFLAG[CFLAG_ID.职种] = 49;
    target.state.CFLAG[CFLAG_ID.职场] = 2;
    target.state.CFLAG[CFLAG_ID.行动] = 5;
    target.state.BASE[BASE_ID.仕事量] = 300;
    target.state.MAXBASE[BASE_ID.仕事量] = 300;
    old.worldEvents = [{
      kind: "banquet",
      id: "legacy-forced-sleeper",
      templateId: 1,
      seed: 1,
      venue: "神社:境内",
      scheduledStartTick: 420,
      forcedEndTick: 1400,
      phase: "active",
      participants: [1],
      hosts: [],
      guests: [1],
      excluded: [],
      workRemaining: { 1: 300 },
      cleanupRemaining: {},
      initialScale: 1000,
      finalScale: 1000,
    }];

    const migrated = migrateGameState(old, baseline()).state;
    const repaired = migrated.charas[1]!;
    expect(repaired.location).toBe(repaired.homeLocation);
    expect(repaired.state.CFLAG[CFLAG_ID.宴会参加] ?? 0).toBe(0);
    expect(repaired.state.CFLAG[CFLAG_ID.职种]).toBe(49);
    expect(repaired.state.CFLAG[CFLAG_ID.行动]).toBe(5);
    expect(repaired.state.BASE[BASE_ID.仕事量]).toBe(300);
  });

  it("projects only hosts during a scheduled banquet's preparation window", () => {
    const old = baseline();
    old.time.tickValue = 60;
    old.worldEvents = [{
      kind: "banquet",
      id: "preparation-window-banquet",
      templateId: 1,
      seed: 1,
      venue: "神社:境内",
      scheduledStartTick: 100,
      forcedEndTick: 1400,
      phase: "scheduled",
      participants: [1, 2],
      hosts: [1],
      guests: [2],
      excluded: [],
      workRemaining: { 1: 300, 2: 300 },
      cleanupRemaining: { 1: 100 },
      initialScale: 1000,
      finalScale: 1000,
    }];

    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.charas[1]!.location).toBe("神社:境内");
    expect(migrated.charas[1]!.state.CFLAG[CFLAG_ID.职种]).toBe(48);
    expect(migrated.charas[2]!.location).toBe("神社:小的倉庫");
    expect(migrated.charas[2]!.state.CFLAG[CFLAG_ID.职种] ?? 0).toBe(0);
  });

  it("keeps the master's lover partner id but normalizes NPC lover talents to boolean 1", () => {
    const old = baseline();
    old.master.state.TALENT[TALENT_ID.恋人] = 140;
    old.charas[1]!.state.TALENT[TALENT_ID.恋人] = 140;

    const migrated = migrateGameState(old, baseline());

    expect(migrated.state.master.state.TALENT[TALENT_ID.恋人]).toBe(140);
    expect(migrated.state.charas[1]!.state.TALENT[TALENT_ID.恋人]).toBe(1);
    expect(migrated.warnings).toContain("normalized NPC 1 TALENT:恋人 from 140 to 1");
  });

  it("adds explicit casino and child compatibility fields to legacy saves", () => {
    const old = baseline();
    old.schemaVersion = 11;
    delete old.casinoChips;
    delete old.childSexPreg;
    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.casinoChips).toBe(0);
    expect(migrated.childSexPreg).toEqual({});

    migrated.casinoChips = 42;
    migrated.childSexPreg = { 17: { 2: 1 } };
    const roundTrip = migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state;
    expect(roundTrip.casinoChips).toBe(42);
    expect(roundTrip.childSexPreg).toEqual({ 17: { 2: 1 } });
  });
  it("normalizes and round-trips authoritative child records", () => {
    const old = baseline();
    old.schemaVersion = 18;
    old.children = { 1: [{ id: 1, mother: 1, father: 0, sex: 1, name: "灵", birthdayDay: 4, love: 120, independent: false }] };
    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline()).state;
    expect(migrated.children?.[1]?.[0]).toEqual(old.children[1]![0]);
    expect(migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state.children).toEqual(migrated.children);
  });
  it("preserves valid DAILY_EV continuations and discards legacy markers", () => {
    const old = baseline() as GameState & { dailyearnEventDay?: number };
    old.schemaVersion = 2;
    old.dailyearnEventDay = 12;
    old.dailyEventLastRunDay = 30;
    old.dailyEventSession = {
      kind: "ev0-fairy-punishment",
      eventId: 0,
      eventDay: 31,
      sleepSeed: 999,
      phase: "punishment-choice",
    };
    old.firstKissHistory = {
      0: {
        dayIndex: 31,
        location: "神社:自室",
        partner: { kind: "anonymous", label: "妖精" },
        situation: "penis",
      },
    };

    const migrated = migrateGameState(old, baseline());
    expect(migrated.state.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(migrated.state.dailyEventSession?.sleepSeed).toBe(999);
    expect(migrated.state.dailyEventLastRunDay).toBe(30);
    expect(migrated.state.firstKissHistory?.[0]?.partner).toEqual({ kind: "anonymous", label: "妖精" });
    expect((migrated.state as GameState & { dailyearnEventDay?: number }).dailyearnEventDay).toBeUndefined();
  });

  it("drops a malformed DAILY_EV continuation with an observable warning", () => {
    const old = { ...baseline(), dailyEventSession: { kind: "ev0-fairy-punishment", eventId: 99 } };
    const migrated = migrateGameState(old, baseline());
    expect(migrated.state.dailyEventSession).toBeNull();
    expect(migrated.warnings).toContain("discarded invalid daily-event session");
  });

  it("discards the retired outing EV1 session without inventing a result", () => {
    const old = baseline();
    old.outingEventSession = {
      kind: "outing-ev1",
      eventId: 1,
      channel: "outing-departure",
      enemyRace: "妖精",
      startedAtTick: old.time.tickValue,
      stage: "attack",
    };

    const migrated = migrateGameState(old, baseline());

    expect(migrated.state.outingEventSession).toBeNull();
    expect(migrated.warnings).toContain("discarded retired outing-event session");
  });

  it("preserves an authored outing opening through save migration", () => {
    const old = baseline();
    old.outingEventSession = {
      kind: "outing-choice",
      eventId: 7,
      channel: "outing-departure",
      startedAtTick: old.time.tickValue,
      prompt: {
        kind: "pick_one",
        question: "因幡的流动商贩在叫卖。要看看她带来的商品吗？",
        opening: [
          { kind: "narration", text: "中途，突然被因幡拦了下来……！？" },
          { kind: "dialogue", speaker: "因幡", text: "「客人，对商品有兴趣吗？」" },
        ],
        options: [
          { id: "decline", label: "无视并离开" },
          { id: 514, label: "仙香玉兎", detail: "45000 円" },
        ],
      },
    };

    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline());
    expect(migrated.state.outingEventSession).toMatchObject({
      kind: "outing-choice",
      prompt: {
        opening: [
          { kind: "narration", text: "中途，突然被因幡拦了下来……！？" },
          { kind: "dialogue", speaker: "因幡", text: "「客人，对商品有兴趣吗？」" },
        ],
      },
    });
  });

  it("normalizes carried panties and rebuilds collection counters at the save boundary", () => {
    const old = baseline();
    old.charas[1]!.state.CFLAG[100] = 2;
    old.charas[1]!.state.CFLAG[101] = 1;
    old.flagStore[700] = 999;
    old.flagStore[853] = 0;
    (old as GameState & { pantsTemp?: unknown }).pantsTemp = {
      1: { 0: 1, 2: 0, bad: "discard" },
      2: { 4: 2 },
    };

    const migrated = migrateGameState(old, baseline()).state;

    expect(migrated.pantsTemp).toEqual({ 1: { 0: 1, 2: 0 }, 2: { 4: 2 } });
    expect(migrated.flagStore[700]).toBe(2);
    expect(migrated.flagStore[853]).toBe(1);
  });

  it("preserves an answered outing result frame through save migration", () => {
    const old = baseline();
    old.outingEventSession = {
      kind: "outing-choice-result",
      eventId: 6,
      channel: "outing-return",
      startedAtTick: old.time.tickValue,
      rngSeed: 12345,
      answer: "rescue",
      prompt: {
        kind: "ask_yn",
        question: "要救助吗？",
        options: [
          { id: "rescue", label: "救助" },
          { id: "decline", label: "不要妨碍" },
        ],
      },
      resultEvents: [
        { kind: "NARRATION", timestamp: 1, text: "解开了陷阱。" },
        { kind: "DIALOGUE_LINE", timestamp: 2, charaNum: 0, text: "谢谢你。" },
      ],
    };

    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline()).state;
    expect(migrated.outingEventSession).toMatchObject({
      kind: "outing-choice-result",
      answer: "rescue",
      rngSeed: 12345,
      resultEvents: expect.arrayContaining([
        expect.objectContaining({ kind: "DIALOGUE_LINE", text: "谢谢你。" }),
      ]),
    });
  });

  it("preserves a valid @MAKANAI continuation and rejects malformed quality rolls", () => {
    const old = baseline();
    old.schemaVersion = 6;
    old.mobMealSession = {
      kind: "mob-meal",
      offeredAtTick: 720,
      location: "紅魔館:厨房",
      participants: [0, 1],
      qualityRoll: 4,
    };
    expect(migrateGameState(old, baseline()).state.mobMealSession).toEqual(old.mobMealSession);

    const malformed = { ...baseline(), mobMealSession: { ...old.mobMealSession, qualityRoll: 9 } };
    const migrated = migrateGameState(malformed, baseline());
    expect(migrated.state.mobMealSession).toBeNull();
    expect(migrated.warnings).toContain("discarded invalid mob-meal session");
  });

  it("preserves generated CharaSlots and their pending remember choice", () => {
    const old = baseline();
    old.schemaVersion = 7;
    old.charas[10_000] = {
      charaNum: 10_000,
      callName: "小春",
      location: "人間之里:中央広場",
      state: emptyCharaSlotState(),
    };
    old.dynamicCharacters = {
      10_000: {
        origin: "generated", lifecycle: "transient", active: true, seed: 12,
        species: "村姑", encounterRegion: "人間之里",
        encounterSummary: "小春：相遇的村姑", createdDay: 0,
      },
    };
    old.nextDynamicCharaNum = 10_001;
    old.mobGirlMemorySession = { kind: "mob-girl-memory", charaNum: 10_000, dayIndex: 0 };
    const migrated = migrateGameState(old, baseline());
    expect(migrated.state.charas[10_000]?.callName).toBe("小春");
    expect(migrated.state.dynamicCharacters?.[10_000]?.species).toBe("村姑");
    expect(migrated.state.mobGirlMemorySession?.charaNum).toBe(10_000);
    expect(migrated.state.dynamicCharacters?.[10_001]).toMatchObject({
      origin: "authored",
      role: RINNOSUKE_ROLE,
    });
    expect(migrated.state.nextDynamicCharaNum).toBe(10_002);
  });

  it("upgrades a legacy rod into safe tackle state and preserves a valid fishing session", () => {
    const old = baseline();
    old.items = { 37: 1 };
    old.fishingGame = {
      id: "fishing-save", seed: 3, spotId: 1, spotName: "霧之湖", partner: 0, startedAtTick: 480,
      rodId: "bamboo", lineId: "cotton", rodControl: 1, lineTension: 1, lineDurability: 100,
      catch: { itemId: 707, name: "鲫鱼", isLegendary: false, rank: 30, sizeCm: 24 },
      biteDelayMs: 1900, hookWindowMs: 900, difficulty: 30,
    };
    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.fishingGear?.ownedRods.bamboo).toBe(true);
    expect(migrated.fishingGear?.lineSpools.cotton).toBe(100);
    expect(migrated.fishingGame?.catch.name).toBe("鲫鱼");
    expect(migrated.fishingGame?.fishDensity).toBe(20);
  });
  it("preserves a valid compact danmaku session and drops malformed battle input", () => {
    const old = {
      ...baseline(),
      danmakuBattle: {
        id: "battle-1",
        commandNo: 480,
        config: { mode: "duel", target: 120, targetName: "阿吽", pattern: "aunn", seed: 99 },
        startedAtTick: 480,
        inputFrames: [
          { up: true, down: false, left: false, right: false, focus: true },
          { up: "bad" },
        ],
        kojoLines: [{ text: "「开始训练吧！」" }, { text: 1 }, { nope: true }],
      },
    };
    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.danmakuBattle?.config.target).toBe(120);
    expect(migrated.danmakuBattle?.inputFrames).toHaveLength(1);
    expect(migrated.danmakuBattle?.kojoLines).toEqual([{ text: "「开始训练吧！」" }]);
  });

  it("restores per-opponent checkpoints and the exact training snapshot, rejecting incompatible sessions", () => {
    const config = { mode: "training", target: 1, targetName: "灵梦", pattern: "reimu", seed: 99, attackPower: 9, trainingPhase: 3 };
    const saved = {
      ...baseline(), danmakuBestPhase: { 1: 3, 2: 4, 3: 0, 4: 5, 5: 1.5, 67: 2 },
      danmakuBattle: { commandNo: 411, config, startedAtTick: 480, inputFrames: [] },
    };
    const restored = migrateGameState(saved, baseline()).state;
    expect(restored.danmakuBestPhase).toEqual({ 1: 3, 2: 4 });
    expect(restored.danmakuBattle?.config).toEqual(config);
    for (const invalid of [{ pattern: "suika" }, { trainingPhase: 9 }, { attackPower: 99 }, { mode: "duel" }]) {
      const bad = { ...saved, danmakuBattle: { ...saved.danmakuBattle, config: { ...config, ...invalid } } };
      expect(migrateGameState(bad, baseline()).state.danmakuBattle).toBeNull();
    }
    const legacy = { ...saved, danmakuBattle: { ...saved.danmakuBattle, config: {
      mode: "training", target: 1, targetName: "灵梦", pattern: "training", seed: 99,
    } } };
    expect(migrateGameState(legacy, baseline()).state.danmakuBattle?.config).toEqual(legacy.danmakuBattle.config);
  });

  it("restores a consumed battle item and selected gear in the duel snapshot without restoring inventory", () => {
    const config = { mode: "duel", target: 1, targetName: "灵梦", pattern: "reimu", seed: 99, attackPower: 9, loadout: { gipsLevel: 5, assistItem: 856 } };
    const saved = { ...baseline(), items: { 28: 1 }, danmakuBattle: { commandNo: 480, config, startedAtTick: 480, inputFrames: [] } };
    const restored = migrateGameState(saved, baseline()).state;
    expect(restored.danmakuBattle?.config).toEqual(config);
    expect(restored.items?.[856] ?? 0).toBe(0);
    const bad = { ...saved, danmakuBattle: { ...saved.danmakuBattle, config: { ...config, loadout: { gipsLevel: -5, assistItem: 856 } } } };
    expect(migrateGameState(bad, baseline()).state.danmakuBattle).toBeNull();
    const timeConfig = { ...config, loadout: { gipsLevel: 0, assistItem: 871 }, assistTsp: 2000, assistOpponentAbility: 5 };
    const timed = { ...saved, danmakuBattle: { ...saved.danmakuBattle, config: timeConfig } };
    expect(migrateGameState(timed, baseline()).state.danmakuBattle?.config).toEqual(timeConfig);
    const missingBudget = { ...timed, danmakuBattle: { ...timed.danmakuBattle, config: { ...timeConfig, assistTsp: undefined } } };
    expect(migrateGameState(missingBudget, baseline()).state.danmakuBattle).toBeNull();
  });

  it("fills every current chara namespace and retains sparse values", () => {
    const old = {
      time: { tickValue: 900, dayIndex: 2, hourOfDay: 15 },
      master: {
        charaNum: 0,
        location: "神社",
        state: { CFLAG: { 18: 1 }, BASE: { 0: 1234 } },
      },
      charas: {
        1: {
          charaNum: 1,
          location: "神社:居間",
          state: { CFLAG: { 2: 77 } },
        },
      },
      flagStore: { 193: 9 },
      money: 321,
      eventLog: [],
    };

    const migrated = migrateGameState(old, baseline());

    expect(migrated.valid).toBe(true);
    expect(migrated.state.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(migrated.state.master.location).toBe("神社:倉庫");
    expect(migrated.state.master.state.CFLAG[18]).toBe(1);
    expect(migrated.state.master.state.BASE[0]).toBe(1234);
    expect(migrated.state.master.state.MARK).toEqual({});
    expect(migrated.state.charas[1]!.state.CFLAG[2]).toBe(77);
    expect(migrated.state.charas[1]!.state.TCVAR).toEqual({});
    expect(migrated.state.charas[2]).toBeDefined();
  });

  it("initializes TFLAG independently and never guesses from FLAG", () => {
    const old = baseline();
    delete old.schemaVersion;
    delete old.tflagStore;
    old.flagStore[193] = 1;

    const migrated = migrateGameState(old, baseline());

    expect(migrated.state.flagStore[193]).toBe(1);
    expect(migrated.state.tflagStore).toEqual({});
  });

  it("repairs an orphan global stealth bit but preserves a coherent stealth session", () => {
    const orphan = baseline();
    orphan.flagStore[FLAG_ID.潜伏] = 0b101;

    const repaired = migrateGameState(orphan, baseline());

    expect(repaired.state.flagStore[FLAG_ID.潜伏]).toBe(0b100);
    expect(repaired.warnings).toContain("cleared orphan global stealth bit");

    const active = baseline();
    active.flagStore[FLAG_ID.潜伏] = 1;
    active.charas[1]!.state.CFLAG[CFLAG_ID.潜伏状態] = 1;

    const preserved = migrateGameState(active, baseline());

    expect(preserved.state.flagStore[FLAG_ID.潜伏]).toBe(1);
    expect(preserved.warnings).not.toContain("cleared orphan global stealth bit");
  });

  it("preserves the authored daily-event SAVEDATA bitfield", () => {
    const old = { ...baseline(), dailyEventFlags: { 23: 1, bad: "x" }, dailyEventValues: { 23: 2, bad: "x" } } as unknown;
    const state = migrateGameState(old, baseline()).state;
    expect(state.dailyEventFlags).toEqual({ 23: 1 });
    expect(state.dailyEventValues).toEqual({ 23: 2 });
  });

  it("preserves EV5/EV23 staged continuations and primitive continuation data", () => {
    const ev5 = baseline();
    ev5.dailyEventSession = {
      kind: "ev5-oppai", eventId: 5, eventDay: 31, sleepSeed: 5,
      phase: "oppai-target", data: { godType: 5, direction: 1, stage: "cup-target", ignored: {} as never },
    };
    const migratedEv5 = migrateGameState(ev5, baseline()).state.dailyEventSession;
    expect(migratedEv5).toMatchObject({ kind: "ev5-oppai", phase: "oppai-target", data: { godType: 5, direction: 1, stage: "cup-target" } });
    expect(migratedEv5?.data).not.toHaveProperty("ignored");

    const ev23 = baseline();
    ev23.dailyEventSession = {
      kind: "ev23-visit-sales", eventId: 23, eventDay: 31, sleepSeed: 23,
      phase: "sales-use", data: { flags: 13, cost: 29800, stones: 1 },
    };
    expect(migrateGameState(ev23, baseline()).state.dailyEventSession).toMatchObject({
      kind: "ev23-visit-sales", eventId: 23, phase: "sales-use", data: { flags: 13, cost: 29800, stones: 1 },
    });
  });

  it("migrates only valid authored display-name relations", () => {
    const old = {
      ...baseline(),
      displayNames: { 42: { 0: "Aya", broken: 1 }, no: { 0: "invalid" } },
    };
    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.displayNames).toEqual({ 42: { 0: "Aya" } });
  });

  it("makes old slots safe for authored MARK effects", () => {
    const old = baseline();
    old.charas[1]!.state = {
      CFLAG: {},
      TALENT: {},
      ABL: {},
      EXP: {},
      PALAM: {},
      BASE: {},
      MAXBASE: {},
      TCVAR: {},
    } as typeof old.charas[1]["state"];

    const migrated = migrateGameState(old, baseline()).state;
    const committed = applyKojoEffects(migrated, [
      {
        kind: "set",
        target: { ns: "MARK", scope: 1, id: 3 },
        value: 2,
        line: 1,
      },
    ]);

    expect(committed.charas[1]!.state.MARK[3]).toBe(2);
  });

  it("backfills TEQUIP for legacy slots without changing existing equipment bits", () => {
    const old = baseline();
    const masterState = old.master.state as unknown as { TEQUIP?: Record<number, number> };
    const targetState = old.charas[1]!.state as unknown as { TEQUIP?: Record<number, number> };
    delete masterState.TEQUIP;
    delete targetState.TEQUIP;
    old.charas[2]!.state.TEQUIP[35] = 1;

    const migrated = migrateGameState(old, baseline()).state;

    expect(migrated.master.state.TEQUIP).toEqual({});
    expect(migrated.charas[1]!.state.TEQUIP).toEqual({});
    expect(migrated.charas[2]!.state.TEQUIP[35]).toBe(1);
  });

  it("repairs only unambiguous legacy TEQUIP writes and preserves ambiguous clothing slots", () => {
    const old = baseline();
    old.schemaVersion = 32;
    old.master.state.EQUIP[TEQUIP_ID.拘束] = 1;
    old.master.state.EQUIP[EQUIP_SLOT.裤子] = 1;

    const migrated = migrateGameState(old, baseline());

    expect(migrated.state.master.state.TEQUIP[TEQUIP_ID.拘束]).toBe(1);
    expect(migrated.state.master.state.EQUIP[TEQUIP_ID.拘束]).toBeUndefined();
    expect(migrated.state.master.state.EQUIP[EQUIP_SLOT.裤子]).toBe(1);
    expect(migrated.warnings).toContain("migrated legacy TEQUIP writes for chara 0: 25");
  });

    it("migrates persisted insect cage and collection without accepting malformed entries", () => {
    const old = baseline() as GameState & { bugCage: unknown[]; bugCollection: Record<string, unknown>; bugCaptureCount: number };
    old.bugCage = [
      { id: "1-0-1-7-00", bugNum: 1, rank: 7, gType: false, xType: false, caughtDay: 0, location: "神社:妖精的大樹" },
      { id: 99 },
    ];
    old.bugCollection = { 1: true, nope: true, 2: false };
    old.bugCaptureCount = 1;

    const migrated = migrateGameState(old, baseline()).state;
    expect(migrated.bugCage).toHaveLength(1);
    expect(migrated.bugCollection).toEqual({ 1: true });
    expect(migrated.bugCaptureCount).toBe(1);
    });

  it("keeps a structurally valid insect trap and drops malformed trap data", () => {
      const old = baseline() as GameState & { bugTrap: unknown };
      old.bugTrap = { location: "神社:妖精的大樹", baitItemId: 41, baitName: "媚薬", baitTypes: "蜜/", baitQuality: 5, placedTick: 20, caughtBugNum: 1, caughtPower: 10 };
      expect(migrateGameState(old, baseline()).state.bugTrap?.baitName).toBe("媚薬");
      old.bugTrap = { location: 1 };
    expect(migrateGameState(old, baseline()).state.bugTrap).toBeUndefined();
  });

  it("normalizes world-session fields instead of trusting malformed save shapes", () => {
    const old = {
      ...baseline(),
      sleepSession: { startedAtTick: "bad", forced: "yes" },
      freeActions: {
        1: { type: 2, remainingMinutes: "bad" },
        2: { type: 4, remainingMinutes: 30 },
        3: { type: 99, remainingMinutes: 10 },
      },
      freeActionMeta: {
        sermon: { preacher: 30, location: "神社:境内" },
        pitfall: {
          dayIndex: 2,
          initiator: 5,
          location: "神社:境内",
          avoidedAtTick: 11,
          fallenAtTick: 14,
          masterFell: true,
          records: { 5: 2, 6: 9 },
        },
        snow: {
          dayIndex: 2,
          objects: {
            "神社:境内": {
              creator: 2,
              completed: true,
              visibilityUnits: 20,
              name: "雪人",
              suffix: "站立着",
            },
            bad: { creator: "x" },
          },
        },
      },
      commissions: {
        lastMorningDay: "bad",
        slots: [
          { iraiId: 1001, clientId: 1, localId: 1, kind: "common", task: "work", deadlineDay: 0, acceptedDay: 0 },
          { iraiId: "bad", clientId: 2, localId: 1, kind: "common", task: "work", deadlineDay: 0, acceptedDay: 0 },
        ],
      },
      dayEventsEnabled: 99,
    } as unknown;

    const state = migrateGameState(old, baseline()).state;
    expect(state.sleepSession).toBeNull();
    expect(state.dayEventsEnabled).toBe(1);
    expect(state.freeActions).toEqual({ 2: { type: 4, remainingMinutes: 30 } });
    expect(state.freeActionMeta).toEqual({
      sermon: { preacher: 30, location: "神社:境内" },
      pitfall: {
        dayIndex: 2,
        initiator: 5,
        location: "神社:境内",
        avoidedAtTick: 11,
        fallenAtTick: 14,
        masterFell: true,
        records: { 5: 2 },
      },
      snow: {
        dayIndex: 2,
        objects: {
          "神社:境内": {
            creator: 2,
            completed: true,
            visibilityUnits: 20,
            name: "雪人",
            suffix: "站立着",
          },
        },
      },
    });
    expect(state.commissions).toEqual({
      slots: [{ iraiId: 1001, clientId: 1, localId: 1, kind: "common", task: "work", deadlineDay: 0, acceptedDay: 0 }],
      offers: {},
      lastMorningDay: undefined,
    });
  });

  it("preserves a valid Wriggle collection contract and drops invalid regions", () => {
    const old = baseline() as GameState & { insectForaging?: unknown };
    old.insectForaging = {
      region: 4,
      fee: 15000,
      startedDay: 8,
      expiresDay: 38,
      nextCollectionDay: 9,
      lastCollection: { day: 9, itemId: 607, quantity: 2, failed: false },
    };

    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline()).state;
    expect(migrated.insectForaging).toEqual(old.insectForaging);
    expect(migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state.insectForaging)
      .toEqual(old.insectForaging);

    old.insectForaging = { region: 2, fee: 15000, startedDay: 8, nextCollectionDay: 9 };
    expect(migrateGameState(old, baseline()).state.insectForaging).toBeUndefined();
  });

  it("preserves the sleep presentation boundary for save/load resume", () => {
    const old = baseline();
    old.sleepSession = { startedAtTick: 900, requestedWakeMinute: 420, forced: true, presentationEventLogIndex: 17 };
    expect(migrateGameState(old, baseline()).state.sleepSession?.presentationEventLogIndex).toBe(17);
  });

  it("does NOT inherit the baseline new-game sleepSession into an awake save (regression)", () => {
    // `buildInitialState` seeds `sleepSession` for the new-game first morning;
    // a save taken at the morning-menu (post-settlement) has sleepSession null.
    // The migration must respect the saved (awake) value instead of inheriting
    // the baseline's phantom "still asleep" session, or every load re-enters
    // night settlement on boot / 读档 / dev-tools return.
    const old = baseline();
    old.sleepSession = null;
    const baseWithSleep = baseline();
    baseWithSleep.sleepSession = { startedAtTick: 480, requestedWakeMinute: 420, forced: false };
    expect(migrateGameState(old, baseWithSleep).state.sleepSession).toBeNull();
  });

  it("drops a pre-sleep H session in an old forced-sleep or morning save, but not at midnight alone", () => {
    const old = baseline();
    old.time = { ...old.time, tickValue: 1920, dayIndex: 1 };
    old.master.location = old.charas[1]!.location;
    old.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    old.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    old.training = {
      target: 1, startedAtTick: 1400, startedDay: 0, lastTick: 1460, lastCommandNo: 0,
      commandCount: 2, mode: "h", participants: [0, 1], recentCommands: [],
    };
    old.tflagStore = { [TFLAG_ID.あなた起床]: 480, [TFLAG_ID.抱住模式]: 1 };
    expect(migrateGameState(old, baseline()).state.training?.target).toBe(1);
    const sleeping = migrateGameState({
      ...old, sleepSession: { startedAtTick: 1460, requestedWakeMinute: 480, forced: true },
    }, baseline()).state;
    expect(sleeping.sleepSession?.forced).toBe(true);
    expect(sleeping.training).toBeNull();
    old.tflagStore[TFLAG_ID.あなた起床] = 1920;
    const awake = migrateGameState(old, baseline()).state;
    expect(awake.training).toBeNull();
    expect(awake.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(awake.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(awake.tflagStore?.[TFLAG_ID.抱住模式]).toBeUndefined();
    old.training.startedAtTick = old.training.lastTick = 1920;
    old.training.startedDay = 1;
    expect(migrateGameState(old, baseline()).state.training?.target).toBe(1);
  });

  it("normalizes valid walk and training continuations for save/load resume", () => {
    const old = baseline();
    old.walkSession = {
      remaining: ["神社:走廊"],
      dest: "神社:居間",
      stepsTaken: 1,
      prevLocation: "神社:本堂",
      encounter: { location: "神社:土間", charaNum: 1, name: "霊夢", kehai: 1, canGreet: true },
    };
    old.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    old.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    // A persisted H continuation is only valid while the target remains in
    // the master's room. The baseline starts the master in 私室, so move the
    // fixture to the target's room before asserting a successful migration.
    old.master.location = old.charas[1]!.location;
    old.training = {
      target: 1,
      startedAtTick: 400,
      startedDay: 0,
      lastTick: 480,
      lastCommandNo: 0,
      commandCount: 2,
      mode: "h",
      participants: [0, 1],
      recentCommands: [
        { commandNo: 350, target: 1, tick: 400, day: 0, outcome: "ok" },
        { commandNo: 0, target: 1, tick: 480, day: 0, outcome: "ok" },
      ],
    };
    old.lastTrainingSummary = {
      target: 2,
      startedAtTick: 100,
      endedAtTick: 300,
      startedDay: 0,
      endedDay: 0,
      commandCount: 3,
      mode: "h",
      lastCommandNo: 127,
      reason: "exit-command",
    };

    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline());

    expect(migrated.state.walkSession).toEqual(old.walkSession);
    expect(migrated.state.training).toEqual({ ...old.training, vInserted: false, aInserted: false });
    expect(migrated.state.lastTrainingSummary).toEqual(old.lastTrainingSummary);
  });

  it.each([undefined, [], [{ subject: 1, site: "v" as const, amount: 123 }, { subject: 1, site: "a" as const, amount: 45 }]])("round-trips a valid H settlement receipt with deposits %j", (deposits) => {
    const receipt = {
      version: 1 as const,
      tick: 480,
      day: 0,
      commandNo: 60,
      actor: 0,
      session: {
        target: 1,
        mode: "h" as const,
        participants: [0, 1],
        exited: false,
        exitReason: null,
        started: true,
      },
      events: [
        { subject: 1, kind: "orgasm" as const, channel: "Ｖ" as const, amount: 400 },
        {
          subject: 0,
          kind: "ejaculation" as const,
          amount: 1,
          site: { code: 1, kind: "ejaculation-site" as const, label: "膣内" },
          markerLabels: ["中出し"],
        },
      ],
      edging: { gained: 300, cleared: 0 },
      marks: ["苦痛刻印Lv2"],
      insertion: { v: true, a: false },
      insertionBefore: { v: false, a: false },
      vitality: [{ subject: 0, stamina: -120, will: -10 }],
      ...(deposits === undefined ? {} : { deposits }),
    };
    const old = { ...baseline(), lastHSettlement: receipt } as unknown as GameState;

    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline()).state;

    expect(migrated.lastHSettlement).toEqual(receipt);
    const roundTrip = migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state;
    expect(roundTrip.lastHSettlement).toEqual(receipt);
    for (const invalid of [{ subject: -1, site: "v", amount: 100 }, { subject: 1, site: "other", amount: 100 }, { subject: 1, site: "v", amount: 0 }, { subject: 1, site: "v", amount: "100" }]) {
      const rejected = migrateGameState({ ...old, lastHSettlement: { ...receipt, deposits: [invalid] } }, baseline());
      expect(rejected.state.lastHSettlement).toBeUndefined();
      expect(rejected.warnings).toContain("discarded invalid H settlement receipt");
    }
  });

  it("leaves the receipt absent on a save that predates it", () => {
    const migrated = migrateGameState(baseline(), baseline());

    // Absent means "unknown" — never seed it with an empty receipt, which the
    // L1 projection would read as the positive claim "no events happened".
    expect(Object.hasOwn(migrated.state, "lastHSettlement")).toBe(false);
    expect(migrated.warnings).not.toContain("discarded invalid H settlement receipt");
  });

  it("drops a malformed H settlement receipt whole, rather than half-trusting it", () => {
    const old = baseline() as GameState & { lastHSettlement: unknown };
    old.lastHSettlement = {
      version: 1,
      tick: 480,
      day: 0,
      commandNo: 60,
      actor: 0,
      session: null,
      // One bad event poisons the whole receipt: a partially valid one would
      // present invented events as settled facts.
      events: [{ subject: 1, kind: "orgasm", channel: "Ｚ", amount: 400 }],
      edging: { gained: 0, cleared: 0 },
      marks: [],
      insertion: { v: false, a: false },
      vitality: [],
    };

    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline());

    expect(migrated.state.lastHSettlement).toBeUndefined();
    expect(migrated.warnings).toContain("discarded invalid H settlement receipt");
  });

  it("rejects a receipt from an unknown version", () => {
    const old = baseline() as GameState & { lastHSettlement: unknown };
    old.lastHSettlement = { version: 99, tick: 480, day: 0, commandNo: 60, actor: 0 };

    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline());

    expect(migrated.state.lastHSettlement).toBeUndefined();
  });

  it("fails malformed walk and training continuations closed", () => {
    const old = baseline() as GameState & { walkSession: unknown; training: unknown; lastTrainingSummary: unknown };
    old.walkSession = {
      remaining: "神社:走廊",
      dest: "神社:居間",
      stepsTaken: 1,
      prevLocation: "神社:本堂",
      encounter: { location: "神社:土間", charaNum: 1, name: "霊夢", kehai: 1, canGreet: true },
    };
    old.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    old.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    old.training = {
      target: 1,
      startedAtTick: 400,
      startedDay: 0,
      lastTick: 480,
      lastCommandNo: 0,
      commandCount: 2,
      mode: "h",
      participants: [0, 1, 1],
      recentCommands: [],
    };
    old.lastTrainingSummary = { target: 1, endedAtTick: "tomorrow" };
    old.tflagStore = {
      [TFLAG_ID.抱住模式]: 1,
      [TFLAG_ID.套套内]: 300,
      [TFLAG_ID.妄想中]: 1,
    };

    const migrated = migrateGameState(old, baseline());

    expect(migrated.state.walkSession).toBeNull();
    expect(migrated.state.training).toBeNull();
    expect(migrated.state.lastTrainingSummary).toBeNull();
    expect(migrated.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(migrated.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(migrated.state.tflagStore?.[TFLAG_ID.抱住模式]).toBeUndefined();
    expect(migrated.state.tflagStore?.[TFLAG_ID.套套内]).toBeUndefined();
    expect(migrated.state.tflagStore?.[TFLAG_ID.妄想中]).toBeUndefined();
    expect(migrated.warnings).toContain("discarded invalid walk session");
    expect(migrated.warnings).toContain("discarded invalid training session");
    expect(migrated.warnings).toContain("discarded invalid training summary");
  });

  it("clears insertion links when no resumable H session exists", () => {
    const old = baseline();
    old.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    old.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    old.master.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
    old.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 0;
    old.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理] = 0;
    old.charas[2]!.state.TEQUIP[TEQUIP_ID.Ａ性交] = 0;
    old.charas[2]!.state.TCVAR[TCVAR_ID.A挿入管理] = 0;

    const migrated = migrateGameState(old, baseline());

    for (const slot of [migrated.state.master, ...Object.values(migrated.state.charas)]) {
      expect(slot.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
      expect(slot.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBeUndefined();
      expect(slot.state.TCVAR[TCVAR_ID.V挿入管理] ?? -1).toBe(-1);
      expect(slot.state.TCVAR[TCVAR_ID.A挿入管理] ?? -1).toBe(-1);
    }
    expect(migrated.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(migrated.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(migrated.warnings).toContain("cleared 5 unresumable H insertion links");
  });

  it("accepts a locked-door walk pause but rejects two simultaneous pause kinds", () => {
    const old = baseline();
    old.walkSession = {
      remaining: [],
      dest: "神社:霊夢的房間",
      stepsTaken: 2,
      prevLocation: "神社:走廊",
      lockedDoor: { location: "神社:霊夢的房間", ownerCharaNum: 1, ownerName: "霊夢" },
    };
    expect(migrateGameState(old, baseline()).state.walkSession).toEqual(old.walkSession);

    old.walkSession.encounter = {
      location: "神社:走廊",
      charaNum: 2,
      name: "留琴",
      kehai: 1,
      canGreet: true,
    };
    const migrated = migrateGameState(old, baseline());
    expect(migrated.state.walkSession).toBeNull();
    expect(migrated.warnings).toContain("discarded invalid walk session");
  });

  it("loads at a command boundary, rebuilds date-session TFLAG mirrors, and retires the road phase", () => {
    const old = baseline();
    // A legacy v34 save still carrying the retired `traveling` phase and its
    // road counter.
    old.dateSession = {
      partner: 1,
      source: "player-405",
      initialFavor: 321,
      startedAtTick: 450,
      mapId: 2,
      phase: "traveling" as never,
      destination: "人間之里",
      travelRemainingMinutes: 12,
    } as never;
    old.turnContext = {
      selectCom: 300,
      prevCom: 301,
      tflags: { [TFLAG_ID.SELECTCOM的分岐]: 7 },
      result: [99],
      locals: [88],
    };
    old.tflagStore = {
      [TFLAG_ID.SELECTCOM的分岐]: 9,
      [TFLAG_ID.昼寝]: 30,
      [TFLAG_ID.约会前好感度]: 999,
      [TFLAG_ID.约会道中]: 999,
      [TFLAG_ID.あなた起床]: 420,
    };

    const migrated = migrateGameState(old, baseline());

    expect(migrated.state.turnContext).toBeUndefined();
    expect(migrated.state.tflagStore?.[TFLAG_ID.SELECTCOM的分岐]).toBeUndefined();
    expect(migrated.state.tflagStore?.[TFLAG_ID.昼寝]).toBe(30);
    expect(migrated.state.tflagStore?.[TFLAG_ID.约会前好感度]).toBe(321);
    // The road stage is retired, so the road marker always rebuilds to 0 and
    // the session resumes as `active`.
    expect(migrated.state.tflagStore?.[TFLAG_ID.约会道中]).toBe(0);
    expect(migrated.state.dateSession?.phase).toBe("active");
    expect(migrated.state.dateSession).not.toHaveProperty("travelRemainingMinutes");
    expect(migrated.state.tflagStore?.[TFLAG_ID.あなた起床]).toBe(420);
    expect(migrated.warnings).toContain("discarded transient turn context at load boundary");
    expect(migrated.warnings).toContain("normalized retired date phase (traveling/returning) to active");
  });

  it("preserves the current Agent Runtime v2 plan and commission decision", () => {
    const old = baseline();
    old.agentRuntime = createAgentRuntimeState();
    old.agentRuntime.settings.masterEnabled = true;
    const cognition = ensureCognitiveState(old.agentRuntime, 1);
    cognition.currentPlan = {
      dayIndex: 1,
      acceptedAtTick: 900,
      contextHash: "h-plan",
      selections: [{
        candidateId: "room:神社:境内",
        kind: "room",
        location: "神社:境内",
        windowStart: 600,
        windowEnd: 720,
      }],
    };
    cognition.commissionDecision = {
      action: "propose",
      candidateId: "commission:1:1",
      decidedAtTick: 900,
      decidedAtDay: 0,
    };

    const migrated = migrateGameState(old, baseline()).state.agentRuntime!;
    expect(migrated.version).toBe(2);
    expect(migrated.cognitions[1].currentPlan).toEqual(cognition.currentPlan);
    expect(migrated.cognitions[1].commissionDecision).toEqual(cognition.commissionDecision);
  });

  it("backfills schema 26 cognitions into a bounded mind and cleans pending episodes", () => {
    const old = baseline() as GameState & { agentRuntime: unknown };
    old.schemaVersion = 26;
    old.agentRuntime = {
      ...createAgentRuntimeState(),
      settings: { ...createAgentRuntimeState().settings, masterEnabled: true },
      cognitions: {
        1: {
          observations: [], memories: [], diaries: [],
          reflections: [{
            id: "r1", createdDay: 0, createdTick: 1, text: "旧",
            parts: { attitudeToPlayer: "我开始信任主人公。", interestingEvent: null, nextTendency: "明天再聊。" },
          }],
          goals: [{ id: "g1", createdDay: 0, createdTick: 2, text: "记得喝茶", status: "active" }],
          pendingEpisodes: [
            { id: "episode-good", charaNum: 1, sessionId: "s1", dayIndex: 0, createdTick: 3, updatedTick: 3,
              lines: [{ speaker: "player", text: "你好" }, { speaker: "character", text: "你好" }], choices: [], heat: 3 },
            { id: "episode-bad", charaNum: 1, sessionId: "s2", dayIndex: 0, createdTick: 4, updatedTick: 4,
              lines: [{ speaker: "character", text: "没有玩家锚点" }], choices: [], heat: 3 },
          ],
          lastUpdatedTick: 4,
        },
      },
    };
    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline()).state;
    const cognition = migrated.agentRuntime!.cognitions[1]!;
    expect(migrated.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(cognition.mind).toMatchObject({
      relationshipToPlayer: "我开始信任主人公。",
      currentTendency: "明天再聊。",
    });
    expect(cognition.mind?.goals[0]).toMatchObject({ id: "legacy-goal:g1", text: "记得喝茶" });
    expect(cognition.pendingEpisodes?.map((episode) => episode.id)).toEqual(["episode-good"]);
  });

  it("migrates schema 25 with an empty ledger starting at the load tick and continues after round-trip", () => {
    const old = baseline();
    old.schemaVersion = 25;
    old.time = { ...old.time, tickValue: 780, hourOfDay: 13 };
    old.agentRuntime = createAgentRuntimeState();
    old.agentRuntime.settings.masterEnabled = true;
    delete (old.agentRuntime as Partial<typeof old.agentRuntime>).dailyLedger;

    const migrated = migrateGameState(JSON.parse(JSON.stringify(old)), baseline()).state;
    const initial = getAgentDailyCharacterRecord(migrated, 0, 1)!;
    expect(initial.startedAtTick).toBe(780);
    expect(initial.activities).toEqual([]);
    expect(initial.visitedLocations).toEqual([]);
    expect(initial.encounters).toEqual([]);

    recordAgentDailyLocationVisit(migrated, 1, "神社:境内", 810);
    const roundTrip = migrateGameState(JSON.parse(JSON.stringify(migrated)), baseline()).state;
    recordAgentDailyLocationVisit(roundTrip, 1, "神社:居間", 840);
    expect(getAgentDailyCharacterRecord(roundTrip, 0, 1)!.visitedLocations.map((entry) => entry.location)).toEqual([
      "神社:境内",
      "神社:居間",
    ]);
  });

  it("resets legacy Agent Runtime payloads instead of migrating them", () => {
    const old = baseline() as GameState & { agentRuntime: unknown };
    old.agentRuntime = { version: 1, cognitions: { 1: { memories: [{ id: "legacy" }] } } };
    const runtime = migrateGameState(old, baseline()).state.agentRuntime!;
    expect(runtime.version).toBe(2);
    expect(runtime.cognitions).toEqual({});
    expect(runtime.settings.masterEnabled).toBe(false);
  });

  it("rejects structurally invalid payloads and returns the baseline", () => {
    const migrated = migrateGameState({ nope: true }, baseline());
    expect(migrated.valid).toBe(false);
    expect(migrated.state.master.location).toBe("神社:自室");
  });
});
