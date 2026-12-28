import { describe, expect, it } from "vitest";
import {
  activateReadyNarrativeEvent,
  addWeatherArcFixture,
  advanceStoryProgram,
  buildTanabataFixture,
  buildWeatherArcPhaseFixture,
  compileNarrativeSnapshot,
  compileRuntimeCapabilityOptions,
  compileStoryGraphProposalV2,
  compileStoryGraphContinuation,
  normalizeExplicitLinks,
  compileNarrativeDirectorRequest,
  classifyRelation,
  selectNarrativeParticipants,
  projectCalendarAgenda,
  refreshNarrativeEvents,
  scheduleTanabataFixture,
  scheduleWeatherArcPhaseFixture,
  selectNarrativeSituation,
  setRelationTable,
  validateStoryGraphProposalV2,
  type NarrativeSituationOptionV1,
} from "../../../runtime/index.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";

import { submitOpenStoryReply } from "../../../runtime/story/executor-v2.js";
import { createAgentRuntimeState } from "../../../runtime/agent/init.js";
import { commitHookReceipt, issueHookGrant } from "../../../runtime/story/dialogue-hook.js";
import { acceptNarrativeContinuation, compileNarrativeContinuationRequest } from "../../../runtime/story/director.js";
import { MAX_TABLE_SCENE, MAX_TABLE_TURNS, tableBeatOwner, tableRoll, type TableTurn } from "../../../runtime/story/table-turn.js";
import { createFreeStoryArcFixture } from "../../../runtime/story/fixtures-v2.js";
import { validateStoryProgramV2 } from "../../../runtime/story/validator-v2.js";

const ACTOR_ID = 900;

function state(): GameState {
  const dayIndex = 8;
  const minute = 18 * 60;
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: dayIndex * 1440 + minute, dayIndex, hourOfDay: 18, season: 2, date: 7 },
    master: { charaNum: 0, callName: "主人公", location: "神社:境内", state: emptyCharaSlotState() },
    charas: {
      [ACTOR_ID]: { charaNum: ACTOR_ID, callName: "调查者", location: "神社:境内", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    acceptedExperiences: [],
    narrativeEvents: [],
    storyArcs: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function moveClock(source: GameState, dayOffset: number, minute: number): GameState {
  const next = structuredClone(source);
  next.time.dayIndex += dayOffset;
  next.time.tickValue = next.time.dayIndex * 1440 + minute;
  next.time.hourOfDay = Math.floor(minute / 60);
  next.time.date = (next.time.date ?? 1) + dayOffset;
  return next;
}

describe("L3 StoryGraphProposal V2", () => {
  it("rejects a group move atomically if a cast member falls asleep during the story", () => {
    const s = state();
    const fixture = buildTanabataFixture(s)!;
    const capability = fixture.context.capabilities.find(entry => entry.kind === "move")!;
    const compiled = compileStoryGraphProposalV2({
      ...fixture.proposal,
      startNodeId: "move",
      nodes: [
        { id: "move", kind: "capability", capabilityId: capability.id, nextNodeId: "end" },
        { id: "end", kind: "end", outcomeId: "done", summary: "结束" },
      ],
    }, fixture.context, { createdAtTick: s.time.tickValue });
    expect(compiled.accepted, compiled.diagnostics.join("; ")).toBe(true);
    if (!compiled.accepted) return;
    s.storyProgram = compiled.program;
    s.master.location = "神社:倉庫";
    s.charas[ACTOR_ID]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const result = advanceStoryProgram(s);
    expect(result.diagnostics.join()).toContain("睡眠");
    expect(result.state.master.location).toBe("神社:倉庫");
    expect(result.state.charas[ACTOR_ID]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
    expect(result.state.storyProgram!.executedCapabilityIds).not.toContain(capability.idempotencyKey);
  });

  it("requires an active-roster NPC and limits its snapshot to selected characters", () => {
    const solo = state();
    solo.time.date = 8;
    delete solo.charas[ACTOR_ID];
    expect(compileNarrativeDirectorRequest(solo, { generation: 1, allowFree: true })).toBeNull();

    const social = state();
    social.time.date = 8;
    social.weather = {
      gensokyoWeatherSystem: new Array(10).fill(0),
      gensokyoWindVeSystem: new Array(10).fill(0),
      gensokyoRainbowSystem: new Array(10).fill(0),
    } as unknown as GameState["weather"];
    social.agentRuntime = { activeRoster: [ACTOR_ID], cognitions: {} } as NonNullable<GameState["agentRuntime"]>;
    const request = compileNarrativeDirectorRequest(social, { generation: 1, allowFree: true });
    expect(request).not.toBeNull();
    expect(request!.context.snapshot.characters.some((entry) => entry.id > 0 && entry.locationId === social.master.location)).toBe(true);
    expect(request!.context.snapshot.characters.map((entry) => entry.id)).toEqual([0, ACTOR_ID]);
  });

  it("classifies compatibility without reading a missing record as hostility", () => {
    setRelationTable({
      901: { 902: 180, 903: 20, 904: 180 },   // close / friction / one-sided
      902: { 901: 140 },                        // 901↔902 warm both ways
      903: { 901: 30 },                         // 901↔903 cold both ways
      904: { 901: 20 },                         // 901 warm, 904 cold
    });
    try {
      // 0 means "no record" and must never be reported as friction.
      expect(classifyRelation(901, 902)).toBe("close");
      expect(classifyRelation(901, 903)).toBe("friction");
      expect(classifyRelation(901, 904)).toBe("asymmetric");
      expect(classifyRelation(901, 999)).toBe("unrecorded");
      expect(classifyRelation(999, 901)).toBe("unrecorded");
      expect(classifyRelation(901, 902)).not.toBe("friction");
    } finally {
      setRelationTable({});
    }
  });

  it("draws a core character from the active roster and follows a relationship outward", () => {
    const s = state();
    for (const id of [901, 902, 903, 904]) {
      s.charas[id] = { charaNum: id, callName: `candidate-${id}`, location: "人間の里:中央広場", state: emptyCharaSlotState() };
    }
    s.agentRuntime = { activeRoster: [ACTOR_ID, 901, 902, 903], cognitions: {} } as NonNullable<GameState["agentRuntime"]>;
    setRelationTable({ 901: { 902: 180 }, 902: { 901: 140 }, 904: { [ACTOR_ID]: 999 } });
    try {
      const selected = selectNarrativeParticipants(s);
      // The protagonist leads and never consumes an NPC slot.
      expect(selected[0]).toBe(0);
      // Everyone else comes from the active roster, and 904 is not on it.
      expect(selected.slice(1).every((id) => [ACTOR_ID, 901, 902, 903].includes(id))).toBe(true);
      expect(selected).not.toContain(904);
      // Same tick + same roster replays to the same cast.
      expect(selectNarrativeParticipants(s)).toEqual(selected);

      const named = selectNarrativeParticipants(s, "让 candidate-903 卷入正在发生的事件");
      expect(named).toContain(903);
    } finally {
      setRelationTable({});
    }
  });

  it("de-prioritises a character that just led a narrative event", () => {
    const s = state();
    for (const id of [901, 902, 903]) {
      s.charas[id] = { charaNum: id, callName: `candidate-${id}`, location: "人間の里:中央広場", state: emptyCharaSlotState() };
    }
    s.agentRuntime = { activeRoster: [901, 902, 903], cognitions: {} } as NonNullable<GameState["agentRuntime"]>;
    // 901 just led an event; 902 and 903 are fresh, so the cast should
    // prefer them over cycling the same face back in.
    s.narrativeEvents = [{
      version: 1, id: "recent", title: "刚刚的小事件", status: "resolved",
      participantIds: [901], locationIds: ["人間の里:中央広場"],
      windowStartTick: s.time.tickValue, windowEndTick: s.time.tickValue + 60,
      deferCount: 0, createdAtTick: s.time.tickValue - 60, contextHash: "hash",
      program: { version: 2 } as never,
    }];
    const selected = selectNarrativeParticipants(s);
    expect(selected[0]).toBe(0);
    expect(selected).not.toContain(901);
    // The stale character is still reachable when nobody else is left.
    const onlyStale = state();
    onlyStale.charas[901] = { charaNum: 901, callName: "candidate-901", location: "神社:境内", state: emptyCharaSlotState() };
    onlyStale.agentRuntime = { activeRoster: [901], cognitions: {} } as NonNullable<GameState["agentRuntime"]>;
    onlyStale.narrativeEvents = s.narrativeEvents;
    expect(selectNarrativeParticipants(onlyStale)).toEqual([0, 901]);
  });

  it("carries shell-injected persona and keeps subjective material attributable", () => {
    const s = state();
    s.charas[901] = { charaNum: 901, callName: "candidate-901", location: "神社:境内", state: emptyCharaSlotState() };
    s.agentRuntime = {
      activeRoster: [ACTOR_ID, 901],
      engagements: {},
      cognitions: {
        901: {
          observations: [{ id: "obs-1", tick: s.time.tickValue, dayIndex: 8, kind: "command", text: "主角打了招呼", participants: [0, 901], location: "神社:境内", witnessCharaNums: [901], factTags: [], sourceEventIds: [], baseImportance: 1 }],
          memories: [], reflections: [], goals: [], diaries: [], lastUpdatedTick: 0,
          mind: {
            version: 1, revision: 1, updatedTick: 0,
            relationshipToPlayer: "还不太熟", currentTendency: "保持礼貌",
            beliefs: [{ id: "b1", topic: "player", text: "她觉得自己被主角讨厌了", createdTick: 0, updatedTick: 0, evidenceIds: [], status: "active" }],
            goals: [{ id: "g1", topic: "self", text: "想弄清楚主角的来意", createdTick: 0, updatedTick: 0, evidenceIds: [], status: "active" }],
            threads: [{ id: "t1", kind: "conflict", text: "和主角有过一次口角", createdTick: 0, updatedTick: 0, evidenceIds: [], status: "open" }],
          },
        },
      },
    } as unknown as NonNullable<GameState["agentRuntime"]>;
    const request = compileNarrativeDirectorRequest(s, {
      generation: 1, allowFree: true,
      personaFor: (id) => (id === 901 ? ["口吻：直率", "边界：不提旧事"] : []),
    });
    expect(request).not.toBeNull();
    const character = request!.context.snapshot.characters.find((entry) => entry.id === 901)!;
    expect(character.persona).toEqual(["口吻：直率", "边界：不提旧事"]);
    expect(character.threads).toHaveLength(1);
    // The subjective line names its holder and never becomes a world fact.
    const line = request!.context.snapshot.subjective.find((entry) => entry.text.includes("被主角讨厌"));
    expect(line).toMatchObject({ subject: 901, kind: "belief" });
    // The protagonist carries no persona or subjective material of their own.
    expect(request!.context.snapshot.characters.find((entry) => entry.id === 0)!.persona).toEqual([]);
    // Without the callback, persona stays empty and behaviour is unchanged.
    const withoutPersona = compileNarrativeDirectorRequest(s, { generation: 2, allowFree: true });
    expect(withoutPersona!.context.snapshot.characters.find((entry) => entry.id === 901)!.persona).toEqual([]);
  });

  it("compiles an immutable snapshot and rejects stale/forged/cyclic graph data", () => {
    const s = state();
    const fixture = buildTanabataFixture(s)!;
    expect(Object.isFrozen(fixture.context.snapshot)).toBe(true);
    expect(Object.isFrozen(fixture.context.snapshot.characters)).toBe(true);
    expect(fixture.context.snapshot.rooms.length).toBeGreaterThan(500);
    expect(validateStoryGraphProposalV2(fixture.proposal, {
      snapshot: fixture.context.snapshot,
      capabilities: fixture.context.capabilities,
    })).toEqual([]);

    const cases: Array<[string, (proposal: typeof fixture.proposal) => void, RegExp]> = [
      ["extra", (proposal) => { (proposal as unknown as Record<string, unknown>).script = "write FLAG"; }, /unknown or missing fields/],
      ["stale", (proposal) => { proposal.contextHash = "stale"; }, /context hash is stale/],
      ["actor", (proposal) => { proposal.participantIds = [0, 99999]; }, /unknown character/],
      ["room", (proposal) => { proposal.locationIds = ["不存在:房间"]; }, /RoomCatalog/],
      ["fact", (proposal) => { proposal.factIds = ["future-fact"]; }, /outside participant knowledge/],
      ["capability", (proposal) => {
        const node = proposal.nodes.find((entry) => entry.kind === "capability")!;
        if (node.kind === "capability") node.capabilityId = "write-state";
      }, /not in the runtime catalog/],
      ["cycle", (proposal) => {
        const choice = proposal.nodes.find((entry) => entry.kind === "player-choice")!;
        if (choice.kind === "player-choice") choice.options[0]!.nextNodeId = proposal.startNodeId;
      }, /acyclic/],
    ];
    for (const [, mutate, expected] of cases) {
      const invalid = structuredClone(fixture.proposal);
      mutate(invalid);
      expect(validateStoryGraphProposalV2(invalid, {
        snapshot: fixture.context.snapshot,
        capabilities: fixture.context.capabilities,
      }).join("; ")).toMatch(expected);
    }
  });

  it("rejects an accepted-schedule collision at compile time", () => {
    const s = state();
    const capabilities = compileRuntimeCapabilityOptions(s, [0, ACTOR_ID]);
    const base = compileNarrativeSnapshot(s, capabilities);
    const snapshot = structuredClone(base.snapshot);
    snapshot.futureAgenda[0]!.items.push({
      id: "work:test",
      kind: "work",
      label: "工作",
      participantIds: [ACTOR_ID],
      startMinute: 18 * 60,
      endMinute: 20 * 60,
      location: "神社:境内",
    });
    const fixture = buildTanabataFixture(s)!;
    const context = { snapshot, capabilities };
    const compiled = compileStoryGraphProposalV2(
      { ...fixture.proposal, contextHash: snapshot.contextHash },
      context,
      { createdAtTick: s.time.tickValue, windowStartTick: s.time.tickValue, windowEndTick: s.time.tickValue + 60 },
    );
    expect(compiled.accepted).toBe(false);
    expect(compiled.diagnostics).toContain("story event window conflicts with an accepted schedule");
  });
});

describe("L3 calendar vertical slices", () => {
  it("keeps the base Tanabata festival, schedules the validated vignette, and settles once", () => {
    const s = state();
    const scheduled = scheduleTanabataFixture(s);
    expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
    const items = projectCalendarAgenda(scheduled.state, 1)[0]!.items;
    expect(items.some((item) => item.kind === "festival" && item.label.includes("七夕"))).toBe(true);
    expect(items.some((item) => item.kind === "narrative" && item.narrativeStatus === "scheduled")).toBe(true);

    const ready = refreshNarrativeEvents(scheduled.state, "clock-window");
    const activated = activateReadyNarrativeEvent(ready);
    expect(activated.accepted).toBe(true);
    const opening = advanceStoryProgram(activated.state);
    expect(opening.pendingChoice?.options).toHaveLength(2);
    const completed = advanceStoryProgram(opening.state, "write");
    expect(completed.diagnostics).toEqual([]);
    expect(completed.state.storyProgram?.status).toBe("completed");
    expect(completed.state.narrativeEvents?.[0]?.status).toBe("resolved");
    expect(completed.state.time.tickValue).toBe(s.time.tickValue + 10);
    expect(completed.state.acceptedExperiences).toHaveLength(2);

    const replay = advanceStoryProgram(completed.state);
    expect(replay.state.time.tickValue).toBe(s.time.tickValue + 10);
    expect(replay.state.acceptedExperiences).toHaveLength(2);

    const raw = structuredClone(completed.state);
    raw.schemaVersion = 24;
    const migrated = migrateGameState(raw, state());
    expect(migrated.state.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(migrated.state.storyProgram?.version).toBe(2);
    expect(migrated.state.narrativeEvents).toHaveLength(1);
  });

  it("defers once behind a deterministic foreground owner and then keeps the Arc alive", () => {
    const scheduled = scheduleTanabataFixture(state());
    scheduled.state.dateSession = {
      partner: ACTOR_ID,
      source: "appointment",
      initialFavor: 0,
      startedAtTick: scheduled.state.time.tickValue,
      mapId: 0,
      phase: "active",
    };
    const deferred = refreshNarrativeEvents(scheduled.state, "clock-window");
    expect(deferred.narrativeEvents?.[0]).toMatchObject({ status: "scheduled", deferCount: 1 });
    deferred.time.tickValue = deferred.narrativeEvents![0]!.windowStartTick;
    deferred.time.hourOfDay = Math.floor((deferred.time.tickValue % 1440) / 60);
    const missed = refreshNarrativeEvents(deferred, "command-settled");
    expect(missed.narrativeEvents?.[0]?.status).toBe("scheduled");
    // Refreshing twice is not a second missed time window. The event remains
    // available if the date ends before the actual deadline.
    const cleared = structuredClone(missed);
    delete cleared.dateSession;
    expect(refreshNarrativeEvents(cleared, "arrival").narrativeEvents?.[0]?.status).toBe("ready");
    missed.time.tickValue = missed.narrativeEvents![0]!.windowEndTick + 1;
    const expired = refreshNarrativeEvents(missed, "clock-window");
    expect(expired.narrativeEvents?.[0]?.status).toBe("missed");
    expect(expired.narrativeEvents?.[0]?.nextAttemptTick).toBeGreaterThan(expired.time.tickValue);
    expect(activateReadyNarrativeEvent(expired).accepted).toBe(false);
  });

  it("does not let unrelated NPC work reserve the player's narrative foreground", () => {
    const scheduled = scheduleTanabataFixture(state());
    scheduled.state.workRuntime = { dayIndex: scheduled.state.time.dayIndex, entries: [{
      charaNum: 70, status: "active", location: "人間之里:鈴奈庵", entryKey: "70:540:1020",
      jobType: 47, startMin: 540, endMin: 1020, workRoomId: 213, workload: 4800, wage: 2, noHelp: 2, giftId: 0,
    }] };
    let refreshed = refreshNarrativeEvents(scheduled.state, "arrival");
    expect(refreshed.narrativeEvents![0]!.status).toBe("ready");
    expect(refreshed.workRuntime).toEqual(scheduled.state.workRuntime);
    refreshed.master.location = "神社:庭";
    refreshed.charas[ACTOR_ID]!.location = "神社:倉庫";
    refreshed = refreshNarrativeEvents(refreshed, "arrival");
    expect(refreshed.narrativeEvents![0]!.status).toBe("scheduled");
    expect(activateReadyNarrativeEvent(refreshed).accepted).toBe(false);
  });

  it("advances the three-phase weather arc across days and does not duplicate effects after save/load", () => {
    let s = addWeatherArcFixture(state(), true);
    const arcId = s.storyArcs?.[0]?.id;
    expect(arcId).toBeTruthy();

    const phase1Fixture = buildWeatherArcPhaseFixture(s, arcId!)!;
    expect(phase1Fixture.proposal.nodes.some((node) => node.kind === "capability")).toBe(true);
    let scheduled = scheduleWeatherArcPhaseFixture(s, arcId!);
    expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
    let activated = activateReadyNarrativeEvent(refreshNarrativeEvents(scheduled.state, "clock-window"));
    expect(activated.accepted).toBe(true);
    let result = advanceStoryProgram(activated.state);
    expect(result.diagnostics).toEqual([]);
    expect(result.state.scheduledWeatherIncidents?.[0]).toMatchObject({ status: "active" });
    expect(result.state.weather?.gensokyoWeatherSystem.some((weather) => weather !== 0)).toBe(true);
    expect(result.state.activeEventContext).toMatchObject({ arcId, beatId: "weather-investigation:phase:1" });
    expect(result.state.storyArcs?.[0]?.phase).toBe(2);
    expect(result.state.storyArcs?.[0]?.nextOpportunities).toHaveLength(1);

    s = moveClock(result.state, 1, 10 * 60);
    scheduled = scheduleWeatherArcPhaseFixture(s, arcId!);
    expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
    activated = activateReadyNarrativeEvent(refreshNarrativeEvents(scheduled.state, "arrival"));
    result = advanceStoryProgram(activated.state);
    expect(result.pendingChoice?.beatId).toBe("route");
    result = advanceStoryProgram(result.state, "shrine");
    expect(result.pendingAutonomousChoice).toMatchObject({ owner: "agent", fallbackOptionId: "careful" });
    result = advanceStoryProgram(result.state, result.pendingAutonomousChoice!.fallbackOptionId);
    expect(result.diagnostics).toEqual([]);
    expect(result.state.storyArcs?.[0]?.phase).toBe(3);
    expect(result.state.storyArcs?.[0]?.acceptedFactIds).toContain("clue:shrine-trace");
    expect(result.state.storyArcs?.[0]?.variables.approach).toBe("careful");

    s = moveClock(result.state, 1, 10 * 60);
    scheduled = scheduleWeatherArcPhaseFixture(s, arcId!);
    expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
    activated = activateReadyNarrativeEvent(refreshNarrativeEvents(scheduled.state, "morning"));
    result = advanceStoryProgram(activated.state);
    expect(result.pendingAutonomousChoice).toMatchObject({ owner: "director", fallbackOptionId: "teamwork" });
    result = advanceStoryProgram(result.state, result.pendingAutonomousChoice!.fallbackOptionId);
    expect(result.diagnostics).toEqual([]);
    expect(result.state.storyArcs?.[0]?.status).toBe("completed");
    expect(result.state.storyArcs?.[0]?.beatHistory).toHaveLength(3);
    expect(result.state.acceptedExperiences?.some((experience) => experience.kind === "relationship-event")).toBe(true);
    expect(result.state.time.dayIndex - state().time.dayIndex).toBe(2);

    const saved = JSON.parse(JSON.stringify(result.state)) as GameState;
    const restored = migrateGameState(saved, state()).state;
    const beforeMoney = restored.money;
    const beforeExperiences = restored.acceptedExperiences?.length;
    const replay = advanceStoryProgram(restored);
    expect(replay.state.money).toBe(beforeMoney);
    expect(replay.state.acceptedExperiences).toHaveLength(beforeExperiences);
    expect(replay.state.storyArcs?.[0]?.beatHistory).toHaveLength(3);
  });

  it("normalises implicit next-index links so a pruned round cannot re-point them", () => {
    // A linear chain with no explicit links relies on array order.
    const nodes = [
      { id: "a", kind: "narration", text: "一" },
      { id: "b", kind: "narration", text: "二" },
      { id: "c", kind: "end", outcomeId: "done", summary: "结束" },
    ] as never[];
    const normalised = normalizeExplicitLinks(nodes);
    expect(normalised[0]).toMatchObject({ nextNodeId: "b" });
    expect(normalised[1]).toMatchObject({ nextNodeId: "c" });
    // The end node never gains a link.
    expect((normalised[2] as { nextNodeId?: string }).nextNodeId).toBeUndefined();
    // Choice nodes route through their options, not a linear link.
    const withChoice = normalizeExplicitLinks([
      { id: "a", kind: "narration", text: "一" },
      { id: "q", kind: "player-choice", question: "?", options: [{ id: "x", label: "X", nextNodeId: "c" }] },
      { id: "c", kind: "end", outcomeId: "done", summary: "结束" },
    ] as never[]);
    expect((withChoice[1] as { nextNodeId?: string }).nextNodeId).toBeUndefined();
  });

  it("archives a finished round, keeps the frontier bounded, and continues", () => {
    const s = state();
    const fixture = buildTanabataFixture(s)!;
    // A one-round graph that explicitly continues rather than resolving.
    const proposal = {
      ...fixture.proposal,
      startNodeId: "only",
      nodes: [
        { id: "only", kind: "narration", text: "第一轮开始。", nextNodeId: "finish" },
        { id: "finish", kind: "end", outcomeId: "round-1", summary: "第一轮结束。", continues: true },
      ],
    };
    const compiled = compileStoryGraphProposalV2(proposal, fixture.context, { createdAtTick: s.time.tickValue });
    expect(compiled.accepted, compiled.diagnostics.join("; ")).toBe(true);
    if (!compiled.accepted) return;
    const program = compiled.program;
    const stateWithProgram: GameState = { ...structuredClone(s), storyProgram: program };

    const advanced = advanceStoryProgram(stateWithProgram);
    expect(advanced.diagnostics).toEqual([]);
    const next = advanced.state.storyProgram!;
    // The round is archived, not resolved: the story stays open for the player.
    expect(next.status).toBe("awaiting-player");
    expect(next.roundIndex).toBe(1);
    expect(next.rounds).toHaveLength(1);
    expect(next.rounds![0]).toMatchObject({ index: 1, outcomeId: "round-1", summary: "第一轮结束。" });
    // The finished nodes are gone from the live frontier.
    expect(next.nodes).toEqual([]);
    expect(next.cursorNodeId).toBeNull();
    // The event is still active, so no other story can slip in beside it.
    expect((advanced.state.narrativeEvents ?? []).length).toBe(0);
  });

  it("appends a validated continuation without disturbing the archived rounds", () => {
    const s = state();
    const fixture = buildTanabataFixture(s)!;
    const first = compileStoryGraphProposalV2({
      ...fixture.proposal,
      startNodeId: "only",
      nodes: [
        { id: "only", kind: "narration", text: "第一轮。", nextNodeId: "finish" },
        { id: "finish", kind: "end", outcomeId: "round-1", summary: "第一轮结束。", continues: true },
      ],
    }, fixture.context, { createdAtTick: s.time.tickValue });
    expect(first.accepted).toBe(true);
    if (!first.accepted) return;
    const advanced = advanceStoryProgram({ ...structuredClone(s), storyProgram: first.program });
    const parked = advanced.state.storyProgram!;
    expect(parked.status).toBe("awaiting-player");

    // A continuation is validated against the fresh snapshot and keeps the id.
    const continuation = compileStoryGraphContinuation(parked, {
      version: 2,
      proposalId: "cont-1",
      title: "第二轮",
      contextHash: fixture.context.snapshot.contextHash,
      participantIds: fixture.proposal.participantIds,
      locationIds: fixture.proposal.locationIds,
      factIds: [],
      startNodeId: "open",
      nodes: [
        { id: "open", kind: "narration", text: "第二轮开始。", nextNodeId: "bye" },
        { id: "bye", kind: "end", outcomeId: "round-2", summary: "第二轮结束。" },
      ],
    }, fixture.context, { createdAtTick: s.time.tickValue + 100 });
    expect(continuation.accepted, continuation.diagnostics.join("; ")).toBe(true);
    if (!continuation.accepted) return;
    const resumed = continuation.program;
    expect(resumed.id).toBe(parked.id);
    expect(resumed.status).toBe("active");
    expect(resumed.rounds).toHaveLength(1);
    // The new segment's ids are namespaced so they cannot collide with history.
    expect(resumed.startNodeId).toBe("r2:open");
    expect(resumed.nodes.map((node) => node.id)).toEqual(["r2:open", "r2:bye"]);

    // The continuation's end has no `continues`, so this round closes the
    // story rather than chaining another: the archive keeps only round one.
    const done = advanceStoryProgram({ ...structuredClone(s), storyProgram: resumed });
    expect(done.state.storyProgram!.status).toBe("completed");
    expect(done.state.storyProgram!.rounds?.map((round) => round.outcomeId)).toEqual(["round-1"]);
  });

  it("chains several rounds without letting the live frontier grow", () => {
    const s = state();
    const fixture = buildTanabataFixture(s)!;
    let program = (() => {
      const compiled = compileStoryGraphProposalV2({ ...fixture.proposal, startNodeId: "n", nodes: [
        { id: "n", kind: "narration", text: "轮次。", nextNodeId: "e" },
        { id: "e", kind: "end", outcomeId: "round-1", summary: "一轮结束。", continues: true },
      ] }, fixture.context, { createdAtTick: s.time.tickValue });
      if (!compiled.accepted) throw new Error(compiled.diagnostics.join("; "));
      return compileAdvanced(compiled.program);
    })();
    function compileAdvanced(previous: typeof program) {
      return advanceStoryProgram({ ...structuredClone(s), storyProgram: previous }).state.storyProgram!;
    }
    const sizes = [program.nodes.length];
    for (let round = 2; round <= 12; round += 1) {
      const continuation = compileStoryGraphContinuation(program, {
        version: 2, proposalId: `cont-${round}`, title: `第${round}轮`,
        contextHash: fixture.context.snapshot.contextHash,
        participantIds: fixture.proposal.participantIds,
        locationIds: fixture.proposal.locationIds,
        factIds: [],
        startNodeId: "n",
        nodes: [
          { id: "n", kind: "narration", text: `${round}。`, nextNodeId: "e" },
          { id: "e", kind: "end", outcomeId: `round-${round}`, summary: `${round} 结束。`, continues: true },
        ],
      }, fixture.context, { createdAtTick: s.time.tickValue + round });
      expect(continuation.accepted, (continuation as { diagnostics: string[] }).diagnostics.join("; ")).toBe(true);
      if (!continuation.accepted) return;
      program = compileAdvanced(continuation.program);
      sizes.push(program.nodes.length);
      expect(program.status).toBe("awaiting-player");
    }
    // Twelve rounds later the frontier is still empty and the archive is
    // bounded and ordered — the program does not grow with the round count.
    expect(sizes.every((size) => size === 0)).toBe(true);
    expect(program.roundIndex).toBe(12);
    expect(program.rounds).toHaveLength(12);
    expect(program.rounds!.map((round) => round.index)).toEqual([...Array(12)].map((_, index) => index + 1));
  });

  it("refuses a continuation while the story is still running", () => {
    const s = state();
    const fixture = buildTanabataFixture(s)!;
    const compiled = compileStoryGraphProposalV2(fixture.proposal, fixture.context, { createdAtTick: s.time.tickValue });
    expect(compiled.accepted).toBe(true);
    if (!compiled.accepted) return;
    expect(compileStoryGraphContinuation(compiled.program, fixture.proposal, fixture.context, {
      createdAtTick: s.time.tickValue,
    })).toMatchObject({ accepted: false });
  });
});

describe("L3 Arc cross-day maintenance record", () => {
  it("records what an Arc spent, what it waits for, and how it ended", () => {
    let s = addWeatherArcFixture(state(), true);
    const arcId = s.storyArcs?.[0]?.id;
    expect(arcId).toBeTruthy();
    // A freshly opened Arc records nothing it has not actually done.
    expect(s.storyArcs?.[0]?.maintenance).toMatchObject({
      conflict: null, confirmedChanges: [], disposition: "continue",
      waitOn: null, nextChance: null, lastFailure: null,
      recentScenes: [], consumedEvidenceIds: [], plannedBeats: [],
    });

    let scheduled = scheduleWeatherArcPhaseFixture(s, arcId!);
    expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
    let activated = activateReadyNarrativeEvent(refreshNarrativeEvents(scheduled.state, "clock-window"));
    let result = advanceStoryProgram(activated.state);
    expect(result.diagnostics).toEqual([]);

    // Phase 1 scheduled the next window, so the Arc now says what it is waiting for.
    const afterPhase1 = result.state.storyArcs?.[0]?.maintenance;
    expect(afterPhase1?.disposition).toBe("wait");
    expect(afterPhase1?.waitOn).toMatchObject({ kind: "time" });
    expect(afterPhase1?.nextChance).toMatchObject({ onMiss: "defer", locationIds: ["人間之里:中央広場"] });
    expect(afterPhase1?.recentScenes.map((scene) => scene.outcomeId)).toContain("weather-omen-noticed");
    expect(afterPhase1?.recentScenes[0]?.summary.length).toBeGreaterThan(0);

    s = moveClock(result.state, 1, 10 * 60);
    scheduled = scheduleWeatherArcPhaseFixture(s, arcId!);
    activated = activateReadyNarrativeEvent(refreshNarrativeEvents(scheduled.state, "arrival"));
    result = advanceStoryProgram(activated.state);
    result = advanceStoryProgram(result.state, "shrine");
    result = advanceStoryProgram(result.state, result.pendingAutonomousChoice!.fallbackOptionId);
    expect(result.diagnostics).toEqual([]);

    // The clue this phase actually took is now spent, so it is not offered again.
    const afterPhase2 = result.state.storyArcs?.[0]?.maintenance;
    expect(result.state.storyArcs?.[0]?.acceptedFactIds).toContain("clue:shrine-trace");
    expect(afterPhase2?.consumedEvidenceIds).toContain("shrine-trace");
    // Phase 2 also arranged a future window, so the Arc is waiting on it.
    expect(afterPhase2?.nextChance).not.toBeNull();
    expect(afterPhase2?.disposition).toBe("wait");
  });

  it("clears wait state when the Arc concludes and keeps the record bounded", () => {
    let s = addWeatherArcFixture(state(), true);
    const arcId = s.storyArcs?.[0]?.id;
    for (const [dayOffset, trigger] of [[0, "clock-window"], [1, "arrival"], [2, "morning"]] as const) {
      if (dayOffset > 0) s = moveClock(s, 1, 10 * 60);
      else s = moveClock(s, 0, 10 * 60);
      const scheduled = scheduleWeatherArcPhaseFixture(s, arcId!);
      expect(scheduled.accepted, scheduled.diagnostics.join("; ")).toBe(true);
      let activated = activateReadyNarrativeEvent(refreshNarrativeEvents(scheduled.state, trigger));
      let result = advanceStoryProgram(activated.state);
      if (result.pendingChoice) result = advanceStoryProgram(result.state, "shrine");
      if (result.pendingAutonomousChoice) result = advanceStoryProgram(result.state, result.pendingAutonomousChoice.fallbackOptionId);
      expect(result.diagnostics).toEqual([]);
      s = result.state;
    }
    const arc = s.storyArcs?.[0];
    expect(arc?.status).toBe("completed");
    expect(arc?.maintenance?.disposition).toBe("conclude");
    expect(arc?.maintenance?.waitOn).toBeNull();
    expect(arc?.maintenance?.nextChance).toBeNull();
    // `unresolvedThreads` is the one authority for open questions; the record
    // does not carry a second copy of it.
    expect(arc?.unresolvedThreads).toEqual([]);
    expect(arc?.maintenance).not.toHaveProperty("openQuestions");
    expect(arc?.maintenance).not.toHaveProperty("beliefs");
    expect(arc?.maintenance).not.toHaveProperty("factRefs");
  });
});

describe("free-story table handoff", () => {
  const lastSpeaker = ACTOR_ID + 1;

  function atChoice() {
    const s = state();
    s.charas[lastSpeaker] = { ...structuredClone(s.charas[ACTOR_ID]!), charaNum: lastSpeaker, callName: "记录员" };
    s.agentRuntime = createAgentRuntimeState();
    s.agentRuntime.settings.masterEnabled = true;
    s.agentRuntime.activeRoster = [ACTOR_ID, lastSpeaker];
    const cast = [0, ACTOR_ID, lastSpeaker];
    const arc = createFreeStoryArcFixture(s, cast)!;
    s.storyArcs = [arc];
    const context = compileNarrativeSnapshot(s, compileRuntimeCapabilityOptions(s, cast), cast);
    const hash = context.snapshot.contextHash;
    const compiled = compileStoryGraphProposalV2({ version: 2, proposalId: "recap", title: "纸上的墨迹",
      contextHash: hash, participantIds: cast, locationIds: [s.master.location], factIds: [],
      startNodeId: "open", nodes: [
        { id: "open", kind: "narration", text: "纸角的墨还没干。", nextNodeId: "ask" },
        { id: "ask", kind: "dialogue-hook", actorId: lastSpeaker, objective: "请玩家拿主意", nextNodeId: "method" },
        { id: "method", kind: "player-choice", question: "怎么处理？", options: [
          { id: "wait", label: "等墨干", nextNodeId: "delay" }, { id: "stop", label: "先放下", nextNodeId: "end" },
        ] },
        { id: "delay", kind: "capability", capabilityId: "time:5", nextNodeId: "end" },
        { id: "end", kind: "end", outcomeId: "set-aside", summary: "纸张留在原地。" },
      ] }, context, { createdAtTick: s.time.tickValue, arcId: arc.id, eventId: "table" });
    if (!compiled.accepted) throw new Error(compiled.diagnostics.join());
    s.storyProgram = compiled.program;
    s.narrativeEvents = [{ version: 1, id: "table", title: compiled.program.title, status: "active",
      participantIds: cast, locationIds: [s.master.location], windowStartTick: s.time.tickValue,
      windowEndTick: s.time.tickValue + 300, deferCount: 0, createdAtTick: s.time.tickValue,
      contextHash: hash, program: structuredClone(compiled.program), arcId: arc.id }];
    const first = advanceStoryProgram(s);
    const grant = issueHookGrant(first.state, lastSpeaker, 300, "table-talk")!;
    expect(commitHookReceipt(first.state, grant, { hookId: grant.hookId, revision: grant.revision, disposition: "raise",
      lineIds: ["reply:0"] }, [{ id: "reply:0", text: "写坏了。怎么办？" }])).toBe(true);
    const choice = advanceStoryProgram(first.state);
    expect(choice.pendingChoice?.beatId).toBe("method");
    const owner = tableBeatOwner(compiled.program, "method", s.time.tickValue);
    return { input: choice.state, id: compiled.program.id, owner, cast };
  }

  it("rejects stale ownership, unselected actions, malformed turns and attempted world or die writes atomically", () => {
    const { input, id, owner } = atChoice();
    const before = structuredClone(input);
    const turn: TableTurn = { action: "翻到背面", scene: "背面的墨迹透了出来。", die: "普通" };
    const submit = (turns: TableTurn[], key = owner, reply = turn.action) =>
      submitOpenStoryReply(input, id, "method", reply, { owner: key, turns });
    expect(submit([turn], tableBeatOwner({ id: "other" }, "method", input.time.tickValue))).toBeNull();
    expect(submit([turn], tableBeatOwner({ id }, "other", input.time.tickValue))).toBeNull();
    expect(submit([turn], tableBeatOwner({ id }, "method", input.time.tickValue + 1))).toBeNull();
    expect(submit([turn], tableBeatOwner({ id, roundIndex: 1 }, "method", input.time.tickValue))).toBeNull();
    expect(submit([turn], owner, "另一个行动")).toBeNull();
    expect(submit([turn], owner, "")).toBeNull();
    expect(submit([])).toBeNull();
    expect(submit(Array(MAX_TABLE_TURNS + 1).fill(turn))).toBeNull();
    for (const extra of [{ scene: "墨".repeat(MAX_TABLE_SCENE + 1) }, { scene: "断行\n夹带" }, { action: "翻".repeat(201) },
      { roll: 20 }, { event: "未知事件" }, { die: "必胜" }, { capabilityId: "time:5" }, { money: 500 }, { draft: "未选稿" }]) {
      expect(submit([{ ...turn, ...extra } as TableTurn, turn])).toBeNull();
    }
    expect(input).toEqual(before);
    input.agentRuntime!.settings.masterEnabled = false;
    expect(submit([turn])).toBeNull();
  });

  it("attributes the reply to the last speaker still present and requires an available participant", () => {
    const { input, id, owner } = atChoice();
    const turn = { action: "举到光下", scene: "墨迹像一只飞鸟。" };
    const submit = () => submitOpenStoryReply(input, id, "method", turn.action, { owner, turns: [turn] });
    expect(submit()?.storyProgram).toMatchObject({ continuationEvidence: { targetId: lastSpeaker } });
    input.charas[lastSpeaker]!.location = "神社:厨房";
    expect(submit()?.storyProgram).toMatchObject({ continuationEvidence: { targetId: ACTOR_ID } });
    input.charas[ACTOR_ID]!.location = "神社:厨房";
    expect(submit()).toBeNull();
  });

  it("retains the final three committed turns at maximum length through save, reload and a fresh continuation", () => {
    const { input, id, owner, cast } = atChoice();
    const turns = Array.from({ length: MAX_TABLE_TURNS }, (_, index): TableTurn => ({
      action: ("翻看第" + index + "页").padEnd(200, "！"), scene: ("墨迹" + index).padEnd(MAX_TABLE_SCENE, "。"),
      die: "优势", event: "悬疑",
    }));
    const action = turns.at(-1)!.action;
    const table = { owner, turns };
    const next = submitOpenStoryReply(input, id, "method", action, table)!;
    const program = next.storyProgram!;
    if (program.version !== 2) throw new Error("expected V2");
    const expected = turns.slice(-3).flatMap((turn, i) => [
      "你尝试「" + turn.action + "」 · " + tableRoll(owner, turns.length - 3 + i, "优势"), "主持叙述（仅本幕） " + turn.scene,
    ]);
    expect(program.rounds![0]).toMatchObject({ outcomeId: "open-reply", selectedChoices: {}, nodeIds: ["open", "ask"],
      narration: ["纸角的墨还没干。", "写坏了。怎么办？", ...expected] });
    expect(program.continuationEvidence?.summary).toBe("玩家另作回应：" + action);
    expect(next.narrativeEvents![0]!.program).toEqual(program);
    expect(validateStoryProgramV2(program)).toEqual([]);
    for (const key of ["time", "money", "master", "charas", "items", "acceptedExperiences", "storyArcs"] as const)
      expect(next[key]).toEqual(input[key]);
    expect(submitOpenStoryReply(next, id, "method", action, table)).toBeNull();
    const restored = migrateGameState(JSON.parse(JSON.stringify(next)), state()).state!;
    expect(restored.storyProgram).toMatchObject({ id, status: "awaiting-player", rounds: program.rounds });
    expect(submitOpenStoryReply(restored, id, "method", action, table)).toBeNull();
    const request = compileNarrativeContinuationRequest(restored, { generation: 2 })!;
    expect(request.context.snapshot.storyContinuation?.recentRounds).toEqual(program.rounds);
    const continued = acceptNarrativeContinuation(request, { version: 2, proposalId: "after-table", title: "看清墨迹",
      contextHash: request.context.snapshot.contextHash, participantIds: cast, locationIds: [restored.master.location],
      factIds: [], startNodeId: "read", nodes: [
        { id: "read", kind: "narration", text: "背后还透着一行小字。", nextNodeId: "end" },
        { id: "end", kind: "end", outcomeId: "read", summary: "原来是页码。" },
      ] }, restored);
    expect(continued.accepted, continued.diagnostics.join()).toBe(true);
    expect(continued.state.storyProgram).toMatchObject({ id, status: "active", rounds: program.rounds });
    expect(continued.state.narrativeEvents![0]!.program).toEqual(continued.state.storyProgram);
    expect(advanceStoryProgram(continued.state).state.time).toEqual(restored.time);
  });
});

describe("L3 runtime-side situation selection", () => {
  function option(id: string, locationIds: string[], participantIds: number[]): NarrativeSituationOptionV1 {
    return {
      id,
      premise: `${id} 正在发生。`,
      characters: participantIds.filter((entry) => entry > 0).map((characterId) => ({ characterId, wants: "想做点什么" })),
      tension: "两个人想要的不一样。",
      meetingPoint: "去现场就能遇上。",
      participantIds,
      locationIds,
    };
  }

  it("breaks a recent sequence of disputes without rejecting the sole offer", () => {
    const s = scheduleTanabataFixture(state()).state;
    s.narrativeEvents![0]!.title = "面具蒸糕的争执";
    s.storyArcs = [];
    const debate = { ...option("a", ["神社:境内"], [0, ACTOR_ID]), premise: "为了扫帚争吵" };
    const share = { ...option("b", ["神社:厨房"], [0, ACTOR_ID]), premise: "给朋友准备点心" };
    expect(selectNarrativeSituation(s, [debate, share]).selected?.id).toBe("b");
    expect(selectNarrativeSituation(s, [debate]).selected?.id).toBe("a");
  });

  it("prefers a shared activity to another solo encounter in the current room", () => {
    const s = state();
    s.charas[901] = { ...s.charas[ACTOR_ID]!, charaNum: 901 };
    const solo = option("a", ["神社:境内"], [0, ACTOR_ID]);
    const pair = option("b", ["神社:厨房"], [0, ACTOR_ID, 901]);
    expect(selectNarrativeSituation(s, [solo, pair]).selected).toEqual(pair);
  });

  it("archives a free reply without executing either suggested branch, including across save validation", () => {
    const s = state();
    const arc = createFreeStoryArcFixture(s, [0, ACTOR_ID])!;
    s.storyArcs = [arc];
    const context = compileNarrativeSnapshot(s, [], [0, ACTOR_ID]);
    const compiled = compileStoryGraphProposalV2({ version: 2, proposalId: "input", title: "散步",
      contextHash: context.snapshot.contextHash, participantIds: [0, ACTOR_ID], locationIds: [s.master.location], factIds: [],
      startNodeId: "where", nodes: [
        { id: "where", kind: "player-choice", question: "去哪里？", options: [
          { id: "east", label: "东边", nextNodeId: "a" }, { id: "west", label: "西边", nextNodeId: "b" }] },
        { id: "a", kind: "end", outcomeId: "east", summary: "往东走。" },
        { id: "b", kind: "end", outcomeId: "west", summary: "往西走。" }] }, context, { createdAtTick: s.time.tickValue, arcId: arc.id });
    if (!compiled.accepted) throw Error(compiled.diagnostics.join());
    s.storyProgram = compiled.program;
    const id = compiled.program.id;
    expect(submitOpenStoryReply(s, id, "stale", "留下")).toBeNull();
    expect(submitOpenStoryReply(s, id, "where", " ")).toBeNull();
    const next = submitOpenStoryReply(s, id, "where", "我想先坐一会儿。")!;
    const program = next.storyProgram!;
    expect(validateStoryProgramV2(program)).toEqual([]);
    expect(program).toMatchObject({ status: "awaiting-player", rounds: [{ outcomeId: "open-reply", selectedChoices: {} }],
      continuationEvidence: { summary: "玩家另作回应：我想先坐一会儿。" } });
    expect(next.time).toEqual(s.time);
    expect(submitOpenStoryReply(next, id, "where", "重复")).toBeNull();
  });

  it("prefers continuing an open line the player can walk into, and is deterministic", () => {
    // The weather Arc is active with cast {0, 900} at the master's location.
    const s = addWeatherArcFixture(state(), true);
    const options = [
      option("open-elsewhere", ["神社:本堂"], [0, ACTOR_ID]),
      option("fresh-here", ["神社:境内"], [0]),
      option("open-here", ["神社:境内"], [0, ACTOR_ID]),
    ];
    const first = selectNarrativeSituation(s, options);
    // Continuing the open line (8) and reachable right now (1) beats either alone.
    expect(first.selected?.id).toBe("open-here");
    expect(first.diagnostics).toEqual([]);
    // Same world + same proposal ⇒ same pick, every time.
    expect(selectNarrativeSituation(s, options).selected?.id).toBe("open-here");
    expect(selectNarrativeSituation(s, [...options].reverse()).selected?.id).toBe("open-here");
  });

  it("drops situations whose cast or location no longer exists, and breaks ties by id", () => {
    const s = state();
    const legal = [option("bbb", ["神社:境内"], [0, ACTOR_ID]), option("aaa", ["神社:境内"], [0, ACTOR_ID])];
    // No active Arc, so both score only on reachability: the id breaks the tie.
    expect(selectNarrativeSituation(s, legal).selected?.id).toBe("aaa");

    const withGhosts = [...legal, option("ghost-place", ["不存在的房间"], [0]), option("ghost-cast", ["神社:境内"], [0, 4242])];
    const dropped = selectNarrativeSituation(s, withGhosts);
    expect(dropped.selected?.id).toBe("aaa");
    expect(dropped.diagnostics).toHaveLength(2);

    // Nothing legal survives, so the runtime declines rather than forcing one.
    const none = selectNarrativeSituation(s, [option("ghost-place", ["不存在的房间"], [0])]);
    expect(none.selected).toBeNull();
    expect(none.diagnostics).toHaveLength(1);
  });
});
