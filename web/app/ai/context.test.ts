// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { ABL_ID, BASE_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, MARK_ID, PALAM_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID } from "../../../modernization/runtime/state/settlement.js";
import { showTop, showBottom } from "../../../modernization/runtime/state/clothing.js";
import { clothingContext } from "./clothing-context.js";
import { setTalentCatalog } from "../../../modernization/runtime/state/talent-categories.js";
import { ensureCognitiveState } from "../../../modernization/runtime/agent/index.js";
import {
  ACCEPTED_EXPERIENCE_SCHEMA_VERSION,
  type AcceptedExperience,
} from "../../../modernization/runtime/experience.js";
import { buildInitialState } from "../state/game-state-store.js";
import { enterHMode } from "../../../modernization/runtime/command/h-mode.js";
import { syncHInsertionState } from "../../../modernization/runtime/command/training-session.js";
import { setEquipped } from "../../../modernization/runtime/state/tequip.js";
import { PLAYER_TALENT, PLAYER_TALENT_DISPLAY_IDS, playerTalentSummaryForL1, playerTraitNotesForL1 } from "../game/pre/newgame-talent.js";
import { buildAiKojoCompletion, commandLabel } from "./context.js";
import { formatCompletionPrompt } from "./completion-messages.js";
import commandsBundle from "../game/commands.bundle.json";
import { familyRequiresHMode } from "../game/command-families.js";
import { buildAiCharacterCard } from "./character-card.js";
import { KOJO_RHYTHMS, PASSIVE_KOJO_RHYTHMS } from "./kojo-writing.js";
import { AI_PROMPT_DEFAULTS } from "./prompt-defaults.js";
import { AI_PROMPT_SLOTS } from "./prompt-catalog.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import { setCharaDataTable } from "../../../modernization/runtime/state/chara-data.js";
import { createAgentRuntimeState } from "../../../modernization/runtime/agent/init.js";
import { prepareMemoryRecords, preparePendingWorldMemory } from "./memory-archive.js";
import { recordPublicActionResult } from "../../../modernization/runtime/agent/social-knowledge.js";

function privateTargetExperience(
  location: string,
  overrides: Partial<AcceptedExperience> = {},
): AcceptedExperience {
  return {
    id: "lazy:1:reading",
    schemaVersion: ACCEPTED_EXPERIENCE_SCHEMA_VERSION,
    factClass: "character-soft",
    kind: "reading",
    startTick: 300,
    endTick: 360,
    actorIds: [1],
    participantIds: [1],
    locationIds: [location],
    visibility: { participantIds: [1], witnessIds: [], public: false },
    sourceIds: ["lazy-source:private"],
    contextHash: "private-context-hash",
    payload: { summary: "灵梦独自翻看了几页旧书。" },
    ...overrides,
  };
}

/** The L1 user prompt is a framing line pair followed by one JSON document
 * (modernization/docs/PROMPT-STRUCTURE-PLAN.md). Tests parse it back. */
function promptDocument(user: string): Record<string, any> {
  const start = user.indexOf("{");
  expect(start).toBeGreaterThan(0);
  return JSON.parse(user.slice(start)) as Record<string, any>;
}

function runtimeOf(user: string): Record<string, any> {
  return promptDocument(user).runtime as Record<string, any>;
}

function build(input: Partial<Parameters<typeof buildAiKojoCompletion>[0]> & {
  beforeState: Readonly<Parameters<typeof buildAiKojoCompletion>[0]["beforeState"]>;
  afterState: Readonly<Parameters<typeof buildAiKojoCompletion>[0]["afterState"]>;
}) {
  return buildAiKojoCompletion({
    requestId: "request:test",
    historyEntryId: "history:test",
    target: 1,
    commandNo: 300,
    events: [],
    settings: DEFAULT_AI_SETTINGS,
    routeStatus: "not-authored",
    ...input,
  });
}

describe("AI kojo context", () => {
  it("opts only player commands into GM treatment, without rebinding world events or scripted hooks", () => {
    const state = buildInitialState(1);
    const args = { beforeState: state, afterState: state,
      settings: { ...DEFAULT_AI_SETTINGS, enabled: true, kojoEnabled: true, gmCommandsEnabled: true } };
    expect(DEFAULT_AI_SETTINGS.gmCommandsEnabled).toBe(false);
    for (const commandNo of [300, 301, 302, 310, 351, 413, 60]) {
      const turn = build({ ...args, commandNo });
      expect(turn.gm?.source, String(commandNo)).toBe("command");
      expect(turn.gm?.checks).toHaveLength(6);
      expect(turn.choiceDiagonal).toBeUndefined();
      expect(turn.system).toContain("450–850");
      expect(turn.system).not.toContain("若给 choice");
      expect(promptDocument(turn.user).generation.rhythm).toContain("1000");
    }
    expect(build({ ...args, commandNo: 19988, contextOverride: "到场" }).gm).toBeUndefined();
    expect(build({ ...args, routeStatus: "story-hook" }).gm).toBeUndefined();
    expect(build({ ...args, settings: { ...args.settings, gmCommandsEnabled: false } }).gm).toBeUndefined();
  });

  it("retrieves old actual witnesses through their own archived view even after an anonymous observer becomes acquainted", async () => {
    const before = buildInitialState(1);
    before.agentRuntime = createAgentRuntimeState();
    before.agentRuntime.settings.masterEnabled = true;
    before.time.tickValue = 600;
    before.time.dayIndex = 0;
    before.master.location = "神社:境内";
    before.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    for (const slot of Object.values(before.charas)) slot.location = "神社:庭";
    for (const id of [1, 2]) {
      before.charas[id]!.location = before.master.location;
      before.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
      before.charas[id]!.state.CFLAG[CFLAG_ID.认识] = id === 1 ? 1 : 0;
    }
    const state = structuredClone(before);
    state.time.tickValue = 610;
    recordPublicActionResult(before, state, 449, [{ kind: "NARRATION", text: "捕虫", timestamp: 610,
      commandResult: { commandNo: 449, catcherId: null } }]);
    state.agentRuntime!.memoryArchive = await preparePendingWorldMemory(state.agentRuntime!);
    state.agentRuntime!.pendingWorldEvidence = [];
    state.acceptedExperiences = [];
    state.time.tickValue = 40 * 1440 + 600;
    state.time.dayIndex = 40;
    state.charas[2]!.state.CFLAG[CFLAG_ID.认识] = 1;
    state.charas[3]!.location = state.master.location;
    const request = (target: number) => build({ beforeState: state, afterState: state, target,
      commandNo: 19986, playerSemantic: "听说我捕虫的事了吗？" });
    const direct = promptDocument(request(1).user).background.archived_memories;
    const anonymous = promptDocument(request(2).user).background.archived_memories;
    expect(direct).toMatchObject([{ dayIndex: 0, kind: "world-evidence", text: expect.stringContaining("亲历或目击") }]);
    expect(anonymous).toMatchObject([{ dayIndex: 0, kind: "world-evidence", text: "匿名目击：看见有人捕虫，没有抓到。" }]);
    expect(promptDocument(request(3).user).background?.archived_memories).toBeUndefined();
    expect(request(1).sceneSpeakers).toBeUndefined();
    state.agentRuntime!.settings.masterEnabled = false;
    expect(promptDocument(request(1).user).background?.archived_memories).toBeUndefined();
  });

  it("offers a dated reunion only for the last actual shared exchange, and only when an open topic leaves room for it", async () => {
    const state = buildInitialState(1);
    state.agentRuntime = createAgentRuntimeState();
    state.agentRuntime.settings.masterEnabled = true;
    state.time.dayIndex = 10;
    state.time.tickValue = 10 * 1440 + 600;
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.charas[1]!.location = state.master.location;
    state.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.agentRuntime.memoryArchive = await prepareMemoryRecords(state.agentRuntime, [
      { kind: "ai-dialogue", charaNum: 1, sourceId: "reunion:previous", sessionId: "reunion:session", dayIndex: 8,
        tick: 8 * 1440 + 600, location: "神社:境内", lines: [{ speaker: "player", text: "大家晚安。" }, { speaker: "character", text: "晚安。" }] },
      { kind: "nightly-reflection", charaNum: 1, sourceId: "reunion:reflection", dayIndex: 9, tick: 9 * 1440 + 600,
        location: null, lines: [{ speaker: "character", text: "自己的近况。" }] },
    ]);
    const request = (input = {}) => build({ beforeState: state, afterState: state, ...input });
    expect(promptDocument(request().user).background.last_exchange).toMatchObject({ sourceId: "reunion:previous", dayIndex: 8, location: "神社:境内" });
    expect(promptDocument(request({ commandNo: 19986, playerSemantic: "今天有鱼吗" }).user).background?.last_exchange).toBeUndefined();
    state.agentRuntime.memoryArchive = await prepareMemoryRecords(state.agentRuntime, [
      { kind: "ai-dialogue", charaNum: 1, sourceId: "reunion:today", dayIndex: 10, tick: state.time.tickValue,
        location: state.master.location, lines: [{ speaker: "player", text: "早安。" }, { speaker: "character", text: "早。" }] },
    ]);
    expect(promptDocument(request().user).background?.last_exchange).toBeUndefined();
  });
  it("recalls topic-matched owner dialogue in historical time only for conversational requests", async () => {
    const state = buildInitialState(1);
    state.agentRuntime = createAgentRuntimeState();
    state.time.dayIndex = 12;
    state.time.tickValue = 12 * 1440 + 600;
    for (const slot of Object.values(state.charas)) slot.location = "神社:庭";
    for (const id of [1, 2]) {
      state.charas[id]!.location = state.master.location;
      state.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    }
    state.agentRuntime.memoryArchive = await prepareMemoryRecords(state.agentRuntime, [
      { kind: "ai-dialogue", charaNum: 1, sourceId: "archive:past", sessionId: "past", dayIndex: 2, tick: 2 * 1440 + 600,
        location: state.master.location, lines: [{ speaker: "character", text: "那时我答应过帮你修好蓝色提灯。" }] },
      { kind: "ai-dialogue", charaNum: 1, sourceId: "archive:future", sessionId: "future", dayIndex: 13, tick: 13 * 1440 + 600,
        location: state.master.location, lines: [{ speaker: "character", text: "蓝色提灯已经修好了。" }] },
      { kind: "ai-dialogue", charaNum: 2, sourceId: "archive:foreign", sessionId: "foreign", dayIndex: 2, tick: 2 * 1440 + 600,
        location: state.master.location, lines: [{ speaker: "character", text: "蓝色提灯是我昨天藏起来的。" }] },
    ]);
    const chat = build({ beforeState: state, afterState: state, commandNo: 19986, playerSemantic: "蓝色提灯" });
    const doc = promptDocument(chat.user);
    expect(doc.background.archived_memories).toMatchObject([{ sourceId: "archive:past", dayIndex: 2 }]);
    expect(chat.user).not.toContain("已经修好了");
    expect(chat.user).not.toContain("昨天藏起来");
    expect(chat.sceneSpeakers).toBeUndefined();
    const previousHistory = useAiStore.getState().interactionHistory;
    try {
      useAiStore.setState({ interactionHistory: [{
        id: "recent-archive-turn", source: "command", target: 1, targetName: state.charas[1]!.callName ?? "角色",
        commandNo: 19986, commandLabel: "对话（AI）", outcome: "ok", visibleEvents: [],
        timestamp: 1, gameTick: state.time.tickValue - 1, sceneEpoch: 1, location: state.master.location,
        participantIds: [1], witnessIds: [], visibleLines: ["提灯的修缮还没完成。"], aiLines: ["提灯的修缮还没完成。"],
        memorySessionId: "past",
      }] });
      const repeated = build({ beforeState: state, afterState: state, commandNo: 19986, playerSemantic: "蓝色提灯" });
      expect(promptDocument(repeated.user).background?.archived_memories).toBeUndefined();
      expect(repeated.contextMessages?.some(message => message.content.includes("提灯的修缮还没完成"))).toBe(true);
    } finally { useAiStore.setState({ interactionHistory: previousHistory }); }
    const unrelated = build({ beforeState: state, afterState: state, commandNo: 19986, playerSemantic: "今天要去钓鱼吗" });
    expect(promptDocument(unrelated.user).background?.archived_memories).toBeUndefined();
    expect(unrelated.sceneSpeakers).toEqual([2]);
    expect(promptDocument(build({ beforeState: state, afterState: state, commandNo: 410 }).user).background?.archived_memories).toBeUndefined();
  });
  it("recalls a recent duel only for the participant, never a stranger or stale encounter", () => {
    const state = buildInitialState(1);
    const request = () => build({ beforeState: state, afterState: state }).user;
    state.lifeHistory = [{ outcome: "win", day: state.time.dayIndex, partner: 1 }];
    expect(request()).toContain("在廊下切磋弹幕");
    state.lifeHistory[0]!.partner = 2;
    expect(request()).not.toContain("在廊下切磋弹幕");
    state.lifeHistory[0]!.partner = 1;
    state.time.dayIndex += 4;
    expect(request()).not.toContain("在廊下切磋弹幕");
  });
  it("lets the daily card keep both intro and traits when enabled and respects field switches", () => {
    const state = buildInitialState(1);
    const card = (settings: typeof DEFAULT_AI_SETTINGS) =>
      promptDocument(build({ beforeState: state, afterState: state, settings }).user).character_card;
    const full = card({ ...DEFAULT_AI_SETTINGS, presetCardDisabledFields: { "1": [] } });
    expect(full.intro.length).toBeGreaterThan(0);
    expect(full.core_traits.length).toBeGreaterThan(0);
    const filtered = card({ ...DEFAULT_AI_SETTINGS, presetCardDisabledFields: { "1": ["intro", "voice.tone"] } });
    expect(filtered.intro).toEqual([]);
    expect(filtered.voice.tone).toBe("");
    expect(filtered.core_traits).toEqual(full.core_traits);
  });

  it("checks the rhythm emitted for realistic pairs of serial IDs", () => {
    const state = buildInitialState(1);
    for (const [commandNo, playerSemantic] of [[300, undefined], [19986, "今天去了一趟人间之里。"], [19986, "几点了？"], [301, undefined]] as const) {
      const counts = new Map<string, number>();
      const expressions = new Set<string>();
      const lengths = new Set<string>();
      for (let i = 0; i < 32; i++) {
        const stamp = 1797900000000 + i * 5020;
        const request = build({ beforeState: state, afterState: state, commandNo, playerSemantic,
          requestId: `${playerSemantic ? "ai-chat" : "ai-kojo"}:${stamp}:${2 * i + (playerSemantic ? 1 : 2)}`,
          historyEntryId: `history:${stamp}:${2 * i + (playerSemantic ? 2 : 1)}` });
        const { motive, rhythm, expression } = promptDocument(request.user).generation;
        const cue = motive ?? rhythm;
        counts.set(cue, (counts.get(cue) ?? 0) + 1);
        if (commandNo === 301) {
          expect(motive).toBeUndefined();
          expect(expression).toMatch(/现场|在场/);
        } else {
          expect(expression).toBeTruthy();
          expect(rhythm).toContain("字");
          expressions.add(expression);
          lengths.add(rhythm);
        }
      }
      if (commandNo !== 301) {
        expect(expressions.size).toBeGreaterThan(1);
        expect(lengths.size).toBeGreaterThan(1);
      }
      if (playerSemantic === "几点了？") {
        expect(counts.size).toBe(1);
        expect([...counts.keys()][0]).toContain("答案");
      } else if (commandNo === 301) {
        expect(counts.size).toBe(2);
        expect([...counts.keys()].every(text => text.includes("行动") || text.includes("现场"))).toBe(true);
      } else {
        // Low bits alone previously picked the same angle 26 times in this fixture.
        expect(counts.size).toBeGreaterThan(1);
        expect(Math.max(...counts.values())).toBeLessThanOrEqual(24);
      }
    }
  });
  it.each([false, true])("distinguishes forced player exhaustion from the duel outcome (won=%s)", playerWon => {
    const state = buildInitialState(1);
    state.master.callName = "伊川";
    state.charas[1]!.callName = "斯塔";
    state.sleepSession = { forced: true, startedAtTick: 0, requestedWakeMinute: 360, presentationEventLogIndex: 0 };
    const request = build({ beforeState: state, afterState: state, commandNo: 480,
      events: [{ kind: "NARRATION", text: "本轮结束。", timestamp: 0, commandResult: { commandNo: 480, playerWon, opponentId: 1 } }] });
    expect(runtimeOf(request.user).command.duel).toEqual({ winner: playerWon ? "伊川" : "斯塔",
      loser: playerWon ? "斯塔" : "伊川", exhausted: "伊川" });
    expect(request.system).toContain("请让斯塔先注意到伊川的异常");
  });

  it.each(["team","royale"] as const)("keeps the %s result out of the head-to-head winner prompt", mode => {
    const state = buildInitialState(1);
    const group = { mode, playerRank: 2, targetRank: mode === "team" ? 2 : 3 };
    const request = build({ beforeState: state, afterState: state, commandNo: 483,
      promptAnswer: { kind: "pick_sequence", values: [mode, 2, 3, 4, 1, "private-id"] },
      events: [{ kind: "NARRATION", text: "斗虫结束", timestamp: 0, commandResult: {
        commandNo: 483, group, playerWon: false, opponentId: 1, playerLead: "独角仙", opponentLead: "菜粉蝶", rounds: 6,
      } }] });
    expect(runtimeOf(request.user).command).not.toHaveProperty("duel");
    expect(runtimeOf(request.user).command.bugMatch).toEqual(group);
    expect(request.system).toContain(mode === "team" ? "是队友" : "你排第3");
    expect(request.user).not.toContain("private-id");
  });

  it("sends the settled bug match without replay frames or opaque input history", () => {
    const state = buildInitialState(1);
    const request = build({ beforeState: state, afterState: state, commandNo: 483,
      promptAnswer: { kind: "pick_sequence", values: [1, "private-id", "guard"] },
      events: [{ kind: "NARRATION", text: "斗虫结束", timestamp: 0, commandResult: {
        commandNo: 483, playerWon: false, opponentId: 1, playerLead: "独角仙", opponentLead: "菜粉蝶", rounds: 6,
      } }, { kind: "NARRATION", text: "frame-only", timestamp: 1, surface: "bug-report" }] });
    expect(runtimeOf(request.user).command.duel).toMatchObject({ rounds: 6, playerLead: "独角仙", opponentLead: "菜粉蝶" });
    expect(request.user).not.toMatch(/private-id|frame-only/);
  });

  it("offers two awake public speakers, prioritizing a named guest, and none in stopped time", () => {
    const state = buildInitialState(1);
    for (const slot of Object.values(state.charas)) slot.location = "神社:庭";
    for (const id of [1,2,3,4,5]) {
      state.charas[id]!.location = state.master.location;
      state.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = id === 2 ? 1 : 0;
    }
    state.charas[5]!.callName = "斯塔";
    const chat = () => build({ beforeState: state, afterState: state, commandNo: 19986, playerSemantic: "斯塔，你也看到了吗？" });
    expect(chat().sceneSpeakers).toEqual([5, 3]);
    expect(chat().system).toContain('"replies"');
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(chat().sceneSpeakers).toBeUndefined();
  });

  it("keeps private schedule details with their owner and distinguishes a disclosed invitation from confirmation", () => {
    const state = buildInitialState(1);
    for (const slot of Object.values(state.charas)) slot.location = "神社:庭";
    state.master.location = "神社:境内";
    for (const id of [1, 2]) {
      state.charas[id]!.location = state.master.location;
      state.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    }
    const now = state.time.tickValue;
    state.personalPlans = { recent: [], pending: { 1: {
      id: "private-appointment", actor: 1, kind: "meet", destination: "神社:鳥居",
      depart: now + 120, start: now + 120, end: now + 180, disclosed: false, work: "keep", status: "planned",
    } } };
    const read = (actor = 1) => build({ beforeState: state, afterState: state, target: actor,
      commandNo: 19986, playerSemantic: "下午有空吗？" });
    const request = read();
    expect(promptDocument(request.user).personal_schedule.current_plan.player_response).toBe("尚无玩家确认回执");
    expect(request.sceneSpeakers).toBeUndefined();
    expect(promptDocument(read(2).user).personal_schedule.current_plan).toBeUndefined();
    state.personalPlans.pending[1]!.disclosed = true;
    state.personalPlans.pending[1]!.acceptedAt = now;
    expect(promptDocument(read().user).personal_schedule.current_plan.player_response).toBe("玩家已当面确认");
  });

  it("keeps the origin of a visible scene trace private to its author in chat", () => {
    const state = buildInitialState(1);
    const location = state.master.location;
    state.charas[1]!.location = state.charas[2]!.location = location;
    const description = "廊下有个折歪的纸鹤。";
    const privateNote = "灵梦练习折纸时丢下的。";
    state.sceneTraces = { attemptedDay: 0, entries: [
      { characterId: 1, location, description, privateNote, createdAt: 480, days: 2 },
    ] };
    const read = (target: number) => build({ beforeState: state, afterState: state,
      target, commandNo: 19986, playerSemantic: "这是谁留下的？" }).user;
    expect(runtimeOf(read(1)).scene.scene_trace).toEqual({ description, privateNote });
    expect(formatCompletionPrompt({ system: "", user: read(1) })).not.toContain(privateNote);
    expect(runtimeOf(read(2)).scene.scene_trace).toEqual({ description });
    expect(read(2)).not.toContain(privateNote);
    state.charas[1]!.location = "别处";
    expect(read(1)).not.toContain(description);
  });

  it("makes low reserves felt only from this speaker's visible L1 snapshot", () => {
    const state = buildInitialState(1);
    const slot = state.charas[1]!.state;
    slot.MAXBASE[BASE_ID.気力] = 100;
    slot.BASE[BASE_ID.気力] = 24;
    slot.BASE[BASE_ID.体力] = slot.MAXBASE[BASE_ID.体力]!;
    const read = () => promptDocument(build({ beforeState: state, afterState: state,
      commandNo: 19986, playerSemantic: "你能陪我聊一会儿吗？" }).user);
    const tired = read();
    expect(tired.semantic_state).toContainEqual(expect.objectContaining({ subject: 1, id: "1:energy", value: { value: 24, max: 100 } }));
    expect(tired.generation.motive).toContain("余力");
    expect(tired.generation.motive).toContain("答案");
    slot.BASE[BASE_ID.気力] = 25;
    state.master.state.BASE[BASE_ID.気力] = 1;
    expect(read().generation.motive).not.toContain("余力");
  });
  it("preserves the UI identity for every bundled H command in the transmitted prompt", () => {
    const state = buildInitialState(1);
    for (const id of Object.keys(commandsBundle)) {
      const commandNo = Number(id);
      if (!familyRequiresHMode(commandNo)) continue;
      const command = runtimeOf(build({ beforeState: state, afterState: state, commandNo }).user).command;
      expect(command, `COM${id}`).toMatchObject({ id: commandNo, kind: "COM", label: commandLabel(commandNo) });
    }
    expect(runtimeOf(build({ beforeState: state, afterState: state, commandNo: 60 }).user).command.label).toBe("正常位");
    for (const [commandNo, label] of [
      [72, "插入Ｇ点玩弄"], [73, "插入子宫口玩弄"], [700, "爱抚"],
      [820, "脱衣服"], [821, "偷胖次"], [822, "解开胸罩"], [823, "脱到只剩内衣"],
      [826, "挑逗"], [830, "敞开衣服"], [999, "结束幽会"],
    ] as const) {
      expect(runtimeOf(build({ beforeState: state, afterState: state, commandNo }).user).command.label).toBe(label);
    }
  });

  it("uses the selected toggle action from before settlement, rather than its next button label", () => {
    const before = buildInitialState(1);
    before.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;
    const after = structuredClone(before);
    after.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード] = 0;
    expect(runtimeOf(build({ beforeState: before, afterState: after, commandNo: 826 }).user).command.label).toBe("结束挑逗");
  });
  it("does not infer a successful COM351 from the master following someone else or from a busy response", () => {
    const state = buildInitialState(1);
    state.master.state.CFLAG[CFLAG_ID.同行] = 45;
    state.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 0;
    const request = build({ beforeState: state, afterState: state, commandNo: 351,
      events: [{ kind: "NARRATION", timestamp: 0, text: "正在忙碌中。" }] });
    expect(runtimeOf(request.user).command).toMatchObject({
      label: "带出去", accompaniment: "未能结伴，角色没有跟随玩家。",
    });
  });
  it("keeps the writing budget bounded and preserves a settled contact's actual facts", () => {
    const state = buildInitialState(1);
    const text = "主角轻轻碰了碰她的肩膀。";
    for (const commandNo of [300, 302]) {
      const completion = build({ beforeState: state, afterState: state, commandNo,
        events: [{ kind: "NARRATION", timestamp: 1, text, origin: "train-message" }],
      });
      // Pre-edit shared system budget; task/state legends are independently appended.
      const shared = completion.system.split("\n# 本轮任务\n")[0]!;
      expect(shared.length).toBeLessThanOrEqual(4115);
      expect(shared).toContain("动作能让人多看出一层意思时再写");
      // 输出合同已移到 system 末尾（见 KOJO_OUTPUT_CONTRACT_PROMPT），
      // 不再落在 "# 本轮任务" 之前的前缀里，所以改断言整条 system。
      expect(completion.system).toContain("不展示构思或检查过程");
      if (commandNo === 302) {
        expect(runtimeOf(completion.user).visible_events).toContainEqual({ kind: "narration", text });
        expect(completion.system).toContain("不得把成功写成未遂");
        expect(completion.system).toContain("不必每轮点明部位");
      }
    }
  });

  afterEach(() => setTalentCatalog(null));

  it("builds a smaller open-chat context and removes the public sky-looking setup", () => {
    const state = buildInitialState(1);
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 0;
    state.charas[1]!.state.BASE[BASE_ID.理性] = 1000;
    state.charas[1]!.state.BASE[BASE_ID.憤怒] = 0;
    const completion = build({ beforeState: state, afterState: state, events: [
      { kind: "NARRATION", timestamp: 1, text: "伊川望着天空说着话。", origin: "train-message", presentation: "inline" },
      { kind: "NARRATION", timestamp: 2, text: "门外传来敲门声。" },
    ], routeStatus: "authored-reference", currentAuthoredReferenceLines: ["望着天空，继续聊云朵。"] });
    const document = promptDocument(completion.user);
    expect(document.runtime.interaction).toBe("open-conversation");
    expect(completion.user).not.toContain("望着天空");
    expect(document.runtime.visible_events).toEqual([{ kind: "narration", text: "门外传来敲门声。" }]);
    expect(document.runtime).not.toHaveProperty("clothing");
    expect(document.runtime.scene).not.toHaveProperty("emotion");
    expect(document.runtime.scene).not.toHaveProperty("time");
    expect(document.runtime.scene).not.toHaveProperty("present_characters");
    expect(document.runtime.scene.location).toBe(state.master.location);
    expect(document.runtime.relationship).toBeTruthy();
    expect(document.style_examples).toBeUndefined();
    expect(completion.system).toContain("【指令演绎】");
    expect(document.runtime.scene_turn).toBeUndefined();
    expect(document.runtime.command.label).toBe("交流");
    expect(completion.system).toContain("交互引子");
    expect(completion.system).not.toContain("本轮优先回应玩家明确说的话");
    expect(completion.system).not.toContain("scene.emotion 为");
    expect(completion.system).not.toContain("runtime.clothing 只列");
  });

  it("hands a character the narrative topic they know, and never one they do not", () => {
    const state = buildInitialState(1);
    const at = state.time.tickValue;
    const known: AcceptedExperience = {
      ...privateTargetExperience(state.master.location),
      id: "exp:known",
      factClass: "story-runtime",
      kind: "story-beat",
      startTick: at,
      endTick: at,
      participantIds: [1],
      actorIds: [1],
      visibility: { participantIds: [1], witnessIds: [], public: false },
      payload: { summary: "阿求的筹备方案另有隐情。", programId: "p", beatId: "b", outcomeId: "o" },
    };
    state.acceptedExperiences = [known];

    // 交流 and AI chat are the two conversational routes that carry a topic.
    for (const input of [{ commandNo: 300 }, { commandNo: 19986, playerSemantic: "今天怎么样？" }]) {
      const runtime = runtimeOf(build({ beforeState: state, afterState: state, ...input }).user);
      expect(runtime.narrative_topic).toEqual({
        source: "known-experience",
        topic: "阿求的筹备方案另有隐情。",
      });
      // The experience id stays runtime-side: it is a provenance record, not
      // something the L1 model needs (or has any contract for).
      expect(JSON.stringify(runtime.narrative_topic)).not.toContain("exp:known");
    }
    expect(build({ beforeState: state, afterState: state, commandNo: 300 }).system)
      .toContain("narrative_topic：角色当前有理由想到或主动提起的话题");

    // A settled command is not a conversation, so it carries no topic at all.
    expect(build({ beforeState: state, afterState: state, commandNo: 302 }).user).not.toContain("narrative_topic");

    // The same world without the beat: nothing to raise, nothing to leak.
    const stranger = buildInitialState(1);
    stranger.acceptedExperiences = [];
    expect(build({ beforeState: stranger, afterState: stranger, commandNo: 300 }).user).not.toContain("narrative_topic");
  });

  it("answers explicit questions with relevant clothing/time while retaining concrete-action narration", () => {
    const state = buildInitialState(1);
    const semantic = "你的帽子是什么样的？现在几点了？";
    const response = build({ beforeState: state, afterState: state, playerSemantic: semantic });
    const runtime = runtimeOf(response.user);
    expect(runtime.interaction).toBe("player-response");
    expect(runtime.player_semantic).toBe(semantic);
    expect(runtime.clothing.accents.length).toBeGreaterThan(0);
    expect(runtime.scene.time).toMatch(/^\d\d:\d\d$/);
    expect(response.system).not.toContain("本轮是玩家发起普通交谈");
    const action = build({ beforeState: state, afterState: state, commandNo: 301, events: [
      { kind: "NARRATION", timestamp: 1, text: "一起喝茶。", origin: "train-message" },
    ] });
    expect(runtimeOf(action.user).visible_events).toEqual([{ kind: "narration", text: "一起喝茶。" }]);
    expect(runtimeOf(action.user).interaction).toBe("settled-action");
  });

  it("frames counter kojo as the character's initiative after the player's completed command", () => {
    const state = buildInitialState(1);
    const events = [{ kind: "NARRATION" as const, timestamp: 1, text: "灵梦主动靠近。", origin: "counter" as const }];
    const counter = build({
      beforeState: state, afterState: state, commandNo: 300,
      counterAction: { id: 1, label: "主动靠近" }, events,
    });
    const runtime = runtimeOf(counter.user);
    expect(runtime.interaction).toBe("counter-initiative");
    expect(runtime).not.toHaveProperty("command");
    expect(runtime.preceding_player_command).toMatchObject({ id: 300, label: "交流", settlement: "success" });
    expect(runtime.preceding_player_command).not.toHaveProperty("elapsed_minutes");
    expect(runtime.counter_action).toEqual({ id: 1, label: "主动靠近", initiator: "character", settlement: "already_applied" });
    expect(runtime.visible_events).toEqual([{ kind: "narration", text: "灵梦主动靠近。" }]);
    expect(runtime.relationship).not.toHaveProperty("change_this_turn");
    expect(counter.system).toContain("以角色此刻的选择、动作、开口及现场交流为重心");
    expect(counter.system).not.toContain("command 的结果已确定");

    const settings = { ...DEFAULT_AI_SETTINGS, promptOverrides: {
      "l1.kojo.task.counter-initiative": "角色本轮主动开口并行动。",
      "l1.kojo.task.settled-action": "普通命令任务。",
    } };
    const overridden = build({ beforeState: state, afterState: state, commandNo: 300,
      counterAction: { id: 1, label: "主动靠近" }, settings,
    });
    expect(overridden.system).toContain("角色本轮主动开口并行动。");
    expect(overridden.system).not.toContain("普通命令任务。");
    expect(build({ beforeState: state, afterState: state, commandNo: 301, settings }).system)
      .toContain("普通命令任务。");
  });

  it("keeps shared prose for other settled actions even when the writing block is overridden", () => {
    const state = buildInitialState(1);
    const completion = build({
      beforeState: state,
      afterState: state,
      commandNo: 303,
      settings: {
        ...DEFAULT_AI_SETTINGS,
        promptOverrides: { "l1.kojo.writing": "自定义口上写作规则。" },
      },
    });
    expect(completion.system).toContain("自定义口上写作规则。");
    expect(completion.system).toContain("不是A，而是B");
    expect(completion.system).toContain("他不他不他只是");
    expect(completion.system).toContain("适度文学性的叙述承载情绪");
    expect(completion.system).toContain("同时遵守当前路由明确规定的长度、行数、格式和事实边界");
  });

  it("sends the character's own taste when the player asks about food", () => {
    // 实玩报障：自由对话问「你喜欢吃什么」时 prompt 里没有任何料理/口味信息，
    // 模型只能现编。根因是 foodLike/foodDislike 只被面板和料理结算消费，从没
    // 注册进语义层，且自由对话的预载被 maxFacts:0 清空。
    setCharaDataTable({ 1: { foodLike: "甜/甜/洋食/", foodDislike: "辣/", senseLike: "人形/" } });
    const state = buildInitialState(1);
    const completion = build({
      beforeState: state,
      afterState: state,
      commandNo: 19986,
      playerSemantic: "你喜欢吃什么？",
      events: [{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 0, text: "你喜欢吃什么？" }],
    });
    const facts = promptDocument(completion.user).semantic_state as Array<Record<string, unknown> & { id: string; value: unknown }>;
    // 别名「吃」命中 taste 主题 → 折叠后的口味进请求（每侧最多 6 条，权重降序）。
    expect(facts.find((fact) => fact.id === "1:foodTaste")?.value).toEqual({
      likes: [{ tag: "甜", weight: 2 }, { tag: "洋食", weight: 1 }],
      dislikes: [{ tag: "辣", weight: 1 }],
    });
    expect(facts.every((fact) => !("tick" in fact) && !("status" in fact) && !("visibility" in fact))).toBe(true);
    expect(facts.find((fact) => fact.id === "1:senseTaste")?.value)
      .toMatchObject({ likes: [{ tag: "人形", weight: 1 }] });
    setCharaDataTable(null);
  });

  it.each(["礼物", "你喜欢吃什么？"])("sends basic body state with the free-chat topic %s", playerSemantic => {
    const state = buildInitialState(1);
    const slot = state.charas[1]!.state;
    for (const id of [BASE_ID.体力, BASE_ID.気力, BASE_ID.酒気]) {
      slot.MAXBASE[id] = 100;
      slot.BASE[id] = 100;
    }
    slot.BASE[BASE_ID.気力] = 10;
    slot.BASE[BASE_ID.酒気] = 40;
    setCharaDataTable({ 1: { foodLike: "甜/" } });
    const completion = build({ beforeState: state, afterState: state, commandNo: 19986, playerSemantic });
    const facts = promptDocument(completion.user).semantic_state as Array<{ id: string; value: unknown }>;
    expect(facts.find(f => f.id === "1:energy")?.value).toEqual({ value: 10, max: 100 });
    expect(facts.find(f => f.id === "1:drunkenness")?.value).toBe("微醺");
    expect(facts.some(f => f.id === (playerSemantic === "礼物" ? "1:gifts" : "1:foodTaste"))).toBe(true);
    expect(facts.some(f => f.id === "1:favor" || f.id === "1:trust")).toBe(false);
    expect(new Set(facts.map(f => f.id)).size).toBe(facts.length);
    expect(completion.stateContext?.canQuery).toBe(false);
  });
  it("keeps free-chat action menus compact and preloads deterministic state", () => {
    const state = buildInitialState(1);
    const completion = build({
      beforeState: state,
      afterState: state,
      commandNo: 19986,
      playerSemantic: "需要我帮你吗",
      events: [{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 0, text: "需要我帮你吗" }],
      settings: { ...DEFAULT_AI_SETTINGS, stateQueryEnabled: true },
      actionOffers: [{
        version: 1,
        id: "agent-action:1:move-self",
        kind: "move-self",
        actorId: 1,
        label: "前往一个可到达地点",
        contextHash: "internal-stale-guard",
        idempotencyKey: "internal-once-key",
        parameters: [{ id: "destination", label: "目的地", required: true, options: [{ id: "神社:庭", label: "庭" }] }],
      }],
    });
    const document = promptDocument(completion.user);
    const runtime = document.runtime;
    expect(runtime).not.toHaveProperty("command");
    expect(runtime.visible_events).toEqual([]);
    expect(document.protagonist).not.toHaveProperty("condition");
    // 自由对话曾经把 maxFacts 清零（改用「模型按需补查」），现改为确定性预载；
    // 补查在 L1 已撤下（2026-09-11 用户拍板）。预载只走别名命中的主题，且受
    // 24 条 / 2400 字预算约束。
    const facts = (document as { semantic_state?: Array<{ id: string }> }).semantic_state ?? [];
    expect(facts.length).toBeGreaterThan(0);
    expect(facts.length).toBeLessThanOrEqual(24);
    expect(JSON.stringify(facts).length).toBeLessThanOrEqual(2400);
    expect(facts.every((fact) => fact.id.startsWith("1:"))).toBe(true);
    // relationship 的数值由 relationship 块负责，不在 semantic_state 里重复。
    expect(facts.map((fact) => fact.id)).not.toContain("1:favor");
    expect(facts.map((fact) => fact.id)).not.toContain("1:trust");
    expect(runtime).not.toHaveProperty("special");
    expect(runtime.action_offers).toEqual([{
      id: "agent-action:1:move-self",
      kind: "move-self",
      label: "前往一个可到达地点",
      parameters: [{ id: "destination", label: "目的地", options: [{ id: "神社:庭", label: "庭" }] }],
    }]);
    expect(completion.user).not.toContain("internal-stale-guard");
    expect(completion.user).not.toContain("internal-once-key");
    expect(completion.system).toContain("没有合适项就完全省略 action");
    expect(completion.system).toContain('"offerId":"原样复制"');
    expect(completion.system).not.toContain('"contextHash":"原样复制"');
  });

  it("keeps only live participant-scoped event constraints and omits expired directives", () => {
    const state = buildInitialState(1);
    state.activeEventContext = {
      version: 1, eventId: "event-private-id", beatId: "beat-private-id", participantIds: [1],
      objective: "交流线索", actorRole: "见证者", visibleFactIds: ["看见门口脚印"],
      revealableFactIds: ["脚印通往走廊"], forbiddenClaims: ["尚不知道来者身份"], allowedIntentIds: [],
      completionFactIds: [], openedAtTick: state.time.tickValue, expiresAtTick: state.time.tickValue + 60,
    };
    const live = build({ beforeState: state, afterState: state });
    expect(runtimeOf(live.user).event_context).toMatchObject({ objective: "交流线索", forbiddenClaims: ["尚不知道来者身份"] });
    expect(live.user).not.toContain("event-private-id");
    state.activeEventContext.participantIds = [2];
    expect(runtimeOf(build({ beforeState: state, afterState: state }).user)).not.toHaveProperty("event_context");
    state.activeEventContext.participantIds = [1];
    state.activeEventContext.expiresAtTick = state.time.tickValue - 1;
    expect(runtimeOf(build({ beforeState: state, afterState: state }).user)).not.toHaveProperty("event_context");
  });

  it("supplies regional weather on request without initializing the weather state", () => {
    const state = buildInitialState(1);
    state.master.location = "神社:境内";
    delete state.weather;
    const snapshot = structuredClone(state);
    const ordinary = build({ beforeState: state, afterState: state });
    const response = build({ beforeState: state, afterState: state, playerSemantic: "现在天气怎么样？" });
    expect(runtimeOf(ordinary.user).scene).not.toHaveProperty("weather");
    expect(runtimeOf(response.user).scene.weather.conditions).toBeTruthy();
    expect(state).toEqual(snapshot);
    expect(state.weather).toBeUndefined();
  });

  it("projects the target's live clothing without mutating state or sending the wardrobe", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    after.charas[1]!.state.EQUIP[EQUIP_SLOT.外搭] = 1;
    after.charas[1]!.state.TEQUIP[TEQUIP_ID.上半身裸露状態] = 1;
    const snapshot = structuredClone(after);
    const completion = build({ beforeState: before, afterState: after });
    const clothing = runtimeOf(completion.user).clothing;
    expect(clothing).toMatchObject({ upper: showTop(after.charas[1]!), lower: showBottom(after.charas[1]!), upper_open: true });
    expect(clothing.upper).not.toBe(showTop(before.charas[1]!));
    expect(clothing.accents.length).toBeLessThanOrEqual(3);
    expect(clothing).not.toHaveProperty("EQUIP");
    expect(clothing).not.toHaveProperty("underwear");
    expect(after).toEqual(snapshot);
    expect(completion.system).toContain("不用旁白翻译台词");
    expect(completion.system).toContain("名称没有提供的颜色、材质");
    expect(completion.system).toContain("当前 user 文档之前的消息是该角色可见的近期真实互动");
  });

  it("does not restore stripped garments from a default costume or invent clothing for a missing target", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    // A dynamic character has no authored unique underwear fallback.
    after.charas[1]!.charaNum = 9000;
    for (const slot of Object.values(EQUIP_SLOT)) after.charas[1]!.state.EQUIP[slot] = 0;
    expect(runtimeOf(build({ beforeState: before, afterState: after }).user).clothing)
      .toEqual({ upper: null, lower: null, accents: [] });
    expect(clothingContext(undefined)).toBeUndefined();
    delete after.charas[1];
    expect(runtimeOf(build({ beforeState: before, afterState: after }).user)).not.toHaveProperty("clothing");
  });

  it("does not treat unpublished authored dialogue as either a scene fact or an imitation sample", () => {
    const before = buildInitialState(1);
    const lines = ["她抬起头。", "你刚才说什么？", "她没有立刻移开视线。"];
    const input = { commandNo: 301, beforeState: before, afterState: before, currentAuthoredReferenceLines: lines, voiceSamples: ["当前适用的完整互动。"] };
    const document = promptDocument(build({ ...input, routeStatus: "authored-reference" }).user);
    expect(document.style_examples).toBeUndefined();
    expect(JSON.stringify(document)).not.toContain(lines[1]);
    expect(document.runtime.visible_events).toEqual([]);
    const fallback = promptDocument(build(input).user);
    expect(fallback.style_examples).toBeUndefined();
  });

  it("uses the selected kojo variant in the cached character card", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    after.selectedKojoVariants = { 1: "1" };
    const completion = build({ beforeState: before, afterState: after });

    expect(completion.system).not.toContain("1-600");
    expect(completion.system).not.toContain("600 个字符");
    const card = promptDocument(completion.user).character_card as Record<string, any>;
    expect(card.variant).toBe("1");
    expect(card.identity.group).toContain("博丽神社巫女（幻想乡的管理者与妖怪退治者）");
    expect(card.identity.group).not.toContain("博丽神社巫女（幻想乡的城管 / 管理者）");
    // The source card retains all gradients; L1 only receives the active one.
    expect(Object.keys(card.relationship_gradients)).toEqual([runtimeOf(completion.user).relationship.gradient]);
  });

  it("explains every active opening trait without inventing a note for an unset field", () => {
    const state = buildInitialState(1);
    const labels = new Set<string>();
    for (const field of PLAYER_TALENT) {
      for (const [index, value] of field.values.entries()) {
        state.master.state.TALENT[field.id] = value;
        const traits = playerTalentSummaryForL1(state);
        const notes = playerTraitNotesForL1(traits, state);
        const label = field.labels[index]!;
        if (!label || (field.kind === "toggle" && !value)) {
          expect(traits).not.toHaveProperty(field.name);
          continue;
        }
        labels.add(label);
        expect(notes[label], label).toMatch(/^[^。]+。$/u);
      }
    }
    expect(labels.size).toBe(35);
  });

  it("projects all seven heights in centimetres without triggering measurements", () => {
    const state = buildInitialState(1);
    const master = state.master.state;
    const sizes = PLAYER_TALENT.find(field => field.id === TALENT_ID.体型)!;
    const readHeight = (label: string) => promptDocument(build({ beforeState: state, afterState: state }).user)
      .protagonist.trait_notes[label];
    master.CFLAG[CFLAG_ID.身体測定] = 0;
    master.BASE[BASE_ID.身長] = 1582;
    for (const gender of [1, 2, 3]) {
      master.TALENT[TALENT_ID.性別] = gender;
      const cm = gender === 2 ? [17, 136, 153, 170, 187, 204, 255] : [15, 120, 135, 150, 165, 180, 225];
      for (const [i, value] of sizes.values.entries()) {
        master.TALENT[TALENT_ID.体型] = value;
        expect(readHeight(sizes.labels[i]!)).toBe(`身高约 ${cm[i]} 厘米。`);
      }
    }
    expect(master.CFLAG[CFLAG_ID.身体測定]).toBe(0);
    expect(master.BASE[BASE_ID.身長]).toBe(1582);
    master.CFLAG[CFLAG_ID.身体測定] = 1;
    master.TALENT[TALENT_ID.体型] = 0;
    expect(readHeight("普通体型")).toBe("身高约 158.2 厘米。");
    master.TALENT[TALENT_ID.体型] = -5;
    expect(readHeight("小人")).toBe("身高约 15.8 厘米。");
    master.TALENT[TALENT_ID.性別] = 2;
    expect(readHeight("小人")).toBe("身高约 17 厘米。");
  });

  it("keeps tiny stature independent of age and the player's disposition separate from the speaker", () => {
    const state = buildInitialState(1);
    for (const field of PLAYER_TALENT) {
      state.master.state.TALENT[field.id] = field.labels.includes("小人") ? -5 : field.labels.includes("老人") ? 2 : field.name === "傲娇" ? 1 : 0;
    }
    const result = build({ beforeState: state, afterState: state, commandNo: 19986, playerSemantic: "把那个递给我。" });
    const doc = promptDocument(result.user);
    expect(doc.protagonist.trait_notes).toEqual({
      小人: expect.stringMatching(/^身高约 1[57] 厘米。$/u), 老人: expect.stringContaining("辈分"), 傲娇: expect.stringContaining("拒绝"),
    });
    expect(doc.character_card).not.toHaveProperty("trait_notes");
    expect(result.system).toContain("以玩家这次的原话为准");
    expect(result.system).not.toContain("我可没打算听");
    expect(doc.generation.motive).not.toContain("地文只取");
  });

  it("adds only the opening-screen player traits as structured protagonist information", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    after.master.callName = "阿莲";
    for (const id of PLAYER_TALENT_DISPLAY_IDS) after.master.state.TALENT[id] = 0;
    after.master.state.TALENT[10] = 1;
    after.master.state.TALENT[23] = 1;
    after.master.state.TALENT[26] = 1;
    // Hidden traits may still exist in canonical state, but must not reach L1.
    after.master.state.TALENT[13] = 1;
    after.master.state.TALENT[101] = 1;
    // Only unusual live condition remains; configured home is unrelated to
    // writing this exchange and stays out of the prompt.
    after.master.state.MAXBASE[BASE_ID.体力] = 1000;
    after.master.state.BASE[BASE_ID.体力] = 250;
    after.master.state.MAXBASE[BASE_ID.気力] = 1000;
    after.master.state.BASE[BASE_ID.気力] = 500;
    after.master.state.MAXBASE[BASE_ID.酒気] = 1000;
    // 600/1000 = 醉酒档（>500）。微醺档不写进语义，见下一条用例。
    after.master.state.BASE[BASE_ID.酒気] = 600;
    after.homeLocation = "神社:居間";

    const completion = build({ beforeState: before, afterState: after });
    const document = promptDocument(completion.user);
    const protagonist = document.protagonist as Record<string, any>;
    const runtime = document.runtime as Record<string, any>;

    expect(completion.system).toContain("protagonist：主角信息");
    expect(completion.system).toContain("condition 是当前状态");
    expect(Object.keys(document).slice(0, 3)).toEqual(["protagonist", "character_card", "runtime"]);
    expect(runtime).not.toHaveProperty("request_id");
    expect(runtime).not.toHaveProperty("mode");
    expect(runtime).not.toHaveProperty("route_status");
    expect(protagonist).toEqual({
      name: "阿莲",
      traits: {
        胆量: "坚强",
        年龄: "青年",
        性的兴趣: "开放的",
        爱出风头: true,
        体型: "普通体型",
      },
      trait_notes: {
        坚强: expect.any(String), 青年: expect.any(String), 开放的: expect.any(String),
        爱出风头: expect.any(String), 普通体型: expect.any(String),
      },
      condition: {
        vitality: { stamina: 25, energy: 50 },
        drunk: "醉酒",
      },
    });
    expect(protagonist.traits).not.toHaveProperty("态度");
    expect(protagonist.traits).not.toHaveProperty("无知");
    expect(protagonist.traits).not.toHaveProperty("自尊心");
    expect(protagonist.traits).not.toHaveProperty("Ｃ感度");
    expect(protagonist.traits).not.toHaveProperty("快感応答");
  });

  it("only sends the protagonist's drunk state once it is plainly drunk", () => {
    const conditionAt = (drunkLevel: number): Record<string, any> => {
      const state = buildInitialState(1);
      // 让 condition 一定存在（体力低于阈值），这样断言的是 drunk 缺省而不是
      // 整个 condition 缺省。
      state.master.state.MAXBASE[BASE_ID.体力] = 1000;
      state.master.state.BASE[BASE_ID.体力] = 100;
      state.master.state.MAXBASE[BASE_ID.酒気] = 1000;
      state.master.state.BASE[BASE_ID.酒気] = drunkLevel;
      return (promptDocument(build({ beforeState: state, afterState: state }).user).protagonist as Record<string, any>)
        .condition as Record<string, any>;
    };

    // 微醺（酒気 300/1000）不足以上报：角色不该为了一口酒就围着主角写一段。
    expect(conditionAt(300)).toHaveProperty("vitality");
    expect(conditionAt(300)).not.toHaveProperty("drunk");
    expect(conditionAt(0)).not.toHaveProperty("drunk");
    // 醉酒（>500）与不省人事（>800）照常上报。
    expect(conditionAt(600).drunk).toBe("醉酒");
    expect(conditionAt(900).drunk).toBe("不省人事");
  });

  it("caps the COM496 radio reaction to a brief kojo budget", () => {
    const state = buildInitialState(1);
    const completion = build({ beforeState: state, afterState: state, commandNo: 496 });
    expect(completion.maxTokens).toBe(Math.min(DEFAULT_AI_SETTINGS.maxTokens, 320));
    expect(KOJO_RHYTHMS.filter((entry) => entry.minTokens === 0).map((entry) => entry.text))
      .toContain(promptDocument(completion.user).generation.rhythm);
    expect(completion.system).toContain("收音机场景");
    expect(completion.system).toContain("合计约 30-120 字");
    const modest = build({
      beforeState: state, afterState: state, commandNo: 496,
      settings: { ...DEFAULT_AI_SETTINGS, maxTokens: 200 },
    });
    expect(modest.maxTokens).toBe(200);
    const other = build({ beforeState: state, afterState: state, commandNo: 301 });
    expect(other.maxTokens).toBe(DEFAULT_AI_SETTINGS.maxTokens);
    expect(other.system).not.toContain("收音机场景");
  });

  it("builds a byte-stable character card for unchanged inputs", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    const first = buildAiCharacterCard({ state: after, target: 1, visibility: "player" });
    const second = buildAiCharacterCard({ state: structuredClone(after), target: 1, visibility: "player" });
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    // Same-state rebuild returns the memoized instance.
    expect(buildAiCharacterCard({ state: after, target: 1, visibility: "player" })).toBe(first);
  });

  it("selects a relevant memory or accepted experience without dumping both backgrounds", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    after.agentRuntime!.settings.masterEnabled = true;
    after.agentRuntime!.activeRoster = [1];
    after.time.tickValue = 600;
    ensureCognitiveState(after.agentRuntime!, 1).memories.push({
      id: "memory:subjective",
      createdDay: 0,
      createdTick: 400,
      sourceObservationIds: [],
      text: "她主观觉得旧书的气味令人安心。",
      importance: 5,
    });
    after.acceptedExperiences = [privateTargetExperience(after.master.location)];

    const completion = build({ beforeState: before, afterState: after, playerSemantic: "旧书的气味为什么让你安心？" });
    const runtime = runtimeOf(completion.user);

    expect(runtime).not.toHaveProperty("recent_experiences");
    expect(runtime).not.toHaveProperty("inner_world");
    expect(promptDocument(completion.user).background.inner_world.lines.join("\n")).toContain("最近记忆：她主观觉得旧书的气味令人安心。");
    expect(completion.user).not.toContain("lazy-source:private");
    expect(completion.user).not.toContain("private-context-hash");
    expect(completion.system).toContain("inner_world：角色当前的主观倾向");
    const experience = build({ beforeState: before, afterState: after, playerSemantic: "你独自翻看了几页旧书吗？" });
    expect(promptDocument(experience.user).background.recent_experiences).toContain("第1日 05:00 至 第1日 06:00；reading：灵梦独自翻看了几页旧书。");
    expect(runtimeOf(experience.user)).not.toHaveProperty("inner_world");
  });

  it("omits the experience block entirely when no eligible Experience exists", () => {
    const before = buildInitialState(1);
    const withoutExperience = structuredClone(before);
    withoutExperience.agentRuntime!.settings.masterEnabled = true;
    const withExpiredExperience = structuredClone(withoutExperience);
    withExpiredExperience.acceptedExperiences = [privateTargetExperience(withExpiredExperience.master.location, {
      startTick: 0,
      endTick: 0,
    })];
    withExpiredExperience.time.tickValue = 8 * 1440;
    withoutExperience.time.tickValue = 8 * 1440;

    const baseline = build({ beforeState: before, afterState: withoutExperience });
    const expired = build({ beforeState: before, afterState: withExpiredExperience });
    const stripRequest = (user: string) => user.replace(/request:test/g, "request");
    expect(stripRequest(expired.user)).toBe(stripRequest(baseline.user));
    expect(expired.system).toBe(baseline.system);
    expect(runtimeOf(baseline.user).recent_experiences).toBeUndefined();
  });

  it("sends the editable voice and task defaults without mixing a click, a player line and a settled action", () => {
    const state = buildInitialState(1);
    const args = { beforeState: state, afterState: state };
    const cases = [
      ["l1.kojo.task.open-conversation", build(args)],
      ["l1.kojo.task.player-response", build({ ...args, commandNo: 19986, playerSemantic: "我没带来。" })],
      ["l1.kojo.task.settled-action", build({ ...args, commandNo: 301 })],
    ] as const;
    for (const [task, request] of cases) {
      expect(request.system).toContain(AI_PROMPT_DEFAULTS["l1.kojo.writing"]);
      expect(request.system).toContain("不用旁白翻译台词");
      expect(request.system).toContain(AI_PROMPT_DEFAULTS[task]);
      for (const [other] of cases) if (other !== task) expect(request.system).not.toContain(AI_PROMPT_DEFAULTS[other]);
    }
    expect(cases[0][1].system).toContain("别替玩家接上");
    expect(cases[1][1].system).toContain("东西在不在跟前");
    expect(cases[2][1].system).toContain("别替它评出好坏");
  });

  it("keeps ordinary scenes free of voice samples and keeps dedicated story routing separate", () => {
    const state = buildInitialState(1);
    const long = "这是一整段很长的独白。".repeat(10);
    const short = "知道了。";
    const args = { beforeState: state, afterState: state,
      voiceSamples: [...Array.from({ length: 5 }, (_, i) => long + i), short] };
    const selected = build({ ...args, commandNo: 301, promptAnswer: { kind: "pick_one", value: "ordinary" } });
    expect(selected.system).toContain("别从选项推断事情办得好不好");
    for (const request of [
      build({ ...args, commandNo: 19986, playerSemantic: "谢谢啦。", sceneTurn: { source: "input" } }),
      selected,
      build({ ...args, commandNo: 449, events: [{ kind: "NARRATION", timestamp: 0, text: "没有抓到。",
        commandResult: { commandNo: 449, catcherId: null } }] }),
    ]) {
      const doc = promptDocument(request.user);
      expect(request.system).not.toContain("适度文学性的叙述承载情绪");
      if (request.gm) {
        expect(doc.generation.rhythm).toContain("1000");
        expect(Object.keys(doc.runtime.gm_checks)).toEqual(["战斗", "感知", "潜行", "社交", "移动", "知识"]);
        expect(request.system).not.toContain("若给 choice");
      } else expect(doc.generation.rhythm).not.toMatch(/\d/);
      expect(doc.style_examples).toBeUndefined();
      expect(request.user).not.toContain(long);
    }
    const tea = build({ ...args, commandNo: 301, routeStatus: "authored-reference", currentAuthoredReferenceLines: [long] });
    expect(promptDocument(tea.user).style_examples).toBeUndefined();
    const detailed = build({ ...args, commandNo: 19986, playerSemantic: "能详细讲讲吗？", sceneTurn: { source: "input" } });
    expect(promptDocument(detailed.user).style_examples).toBeUndefined();
    expect(detailed.system).toContain("【主持续写】");
    const story = build({ ...args, commandNo: 301, routeStatus: "story-hook" });
    expect(KOJO_RHYTHMS.map(entry => entry.text)).toContain(promptDocument(story.user).generation.rhythm);
  });

  it("keeps a previous reply available without automatically turning a fresh click into a long scene", () => {
    const state = buildInitialState(1);
    const previousHistory = useAiStore.getState().interactionHistory;
    try {
      useAiStore.setState({ interactionHistory: [{
        id: "previous-reply", source: "command", target: 1, targetName: state.charas[1]!.callName ?? "角色",
        commandNo: 300, commandLabel: "交流", outcome: "ok", visibleEvents: [],
        timestamp: 1, gameTick: state.time.tickValue, sceneEpoch: 1, location: state.master.location,
        participantIds: [1], witnessIds: [], visibleLines: ["这就够了。"], aiLines: ["这就够了。"],
      }] });
      for (let i = 0; i < 12; i++) {
        const request = build({ beforeState: state, afterState: state, historyEntryId: `fresh-click-${i}` });
        expect(request.contextMessages?.some(message => message.content.includes("这就够了"))).toBe(true);
        expect(promptDocument(request.user).generation.rhythm).not.toMatch(/200|360/);
      }
    } finally { useAiStore.setState({ interactionHistory: previousHistory }); }
  });

  it("sets a soft length apart from the daily motive and retains player overrides", () => {
    const state = buildInitialState(1);
    const args = { beforeState: state, afterState: state };
    const settings = { ...DEFAULT_AI_SETTINGS, promptOverrides: {
      "l1.kojo.writing": "自定义写法", "l1.kojo.task.open-conversation": "自定义交流",
    } };
    const open = build({ ...args, settings });
    const chat = build({ ...args, commandNo: 19986, playerSemantic: "先拆哪边？线头要留吗？" });
    expect(open.system).toContain("自定义写法");
    expect(open.system).toContain("自定义交流");
    expect(open.system).not.toContain(AI_PROMPT_DEFAULTS["l1.kojo.writing"]);
    expect(open.system).not.toContain(AI_PROMPT_DEFAULTS["l1.kojo.task.open-conversation"]);
    expect(promptDocument(open.user).generation.motive).toContain("平常的碰面");
    expect(promptDocument(chat.user).generation.motive).toContain("分别顾及");
    expect(chat.system).not.toContain("没说新台词");
    for (const request of [open, chat]) {
      expect(request.system).toContain("双方已知的前因");
      expect(request.system).toContain("PRINTFORMDL 单独放第三人称动作与场景");
      expect(request.system).toContain("台词与地文切换时另起一项");
      expect(request.system).toContain("不要把普通的生活交流写成有寓意的小故事");
      expect(request.system).toContain("个性与通用写法冲突时，按她的个性写");
      expect(request.system).not.toContain("三种常见重心");
      expect(request.system).not.toContain("写清人物当下的真实意思");
      expect(request.system).toContain("只输出最终 JSON");
      const { motive, rhythm, expression } = promptDocument(request.user).generation;
      expect(rhythm).toContain("字");
      expect(motive + expression).not.toMatch(/\d+.*字/);
      expect(request.system).toContain("材料不够就早停");
      expect(request.maxTokens).toBe(DEFAULT_AI_SETTINGS.maxTokens);
    }
    expect(build({ ...args, settings }).user).toBe(open.user);
    for (const other of [
      build({ ...args, routeStatus: "story-hook" }),
      build({ ...args, contextOverride: "门外有人" }),
      build({ ...args, counterAction: { id: 1, label: "主动靠近" } }),
      build({ ...args, commandNo: 496 }),
    ]) {
      expect(other.system).not.toContain("双方已知的前因");
      expect(other.system).toContain("PRINTFORMDL = 能直接观察到的动作或地文");
      expect(other.system).toContain("适度文学性的叙述承载情绪");
    }
  });

  it("rotates non-prescriptive settled action rhythms without changing the JSON contract", () => {
    const before = buildInitialState(1);
    const expectedHints = KOJO_RHYTHMS.map((entry) => entry.text);
    const prompts = Array.from({ length: 64 }, (_, index) => build({
      requestId: `request:shape-${index}`,
      historyEntryId: `history:shape-${index}`,
      commandNo: 303,
      beforeState: before,
      afterState: structuredClone(before),
    }));
    const hints = new Set(prompts.map((prompt) => promptDocument(prompt.user).generation.rhythm));

    expect([...hints].sort()).toEqual([...expectedHints].sort());
    for (const hint of hints) {
      expect(expectedHints).toContain(hint);
    }
    for (const prompt of prompts) {
      // `presentation_scope` joins the rhythm hint: it carries the same
      // H-scene authorization the system block states, so the data and the
      // instructions cannot disagree. Still no change to the JSON contract.
      expect(Object.keys(promptDocument(prompt.user).generation).sort()).toEqual(["presentation_scope", "rhythm"]);
      expect(promptDocument(prompt.user).generation.presentation_scope).toBe("restrained");
      const rhythm = promptDocument(prompt.user).generation.rhythm;
      expect(typeof rhythm).toBe("string");
      for (const other of expectedHints.filter((entry) => entry !== rhythm)) expect(prompt.user).not.toContain(other);
      expect(prompt.system).not.toContain("rhythm_hint");
      expect(expectedHints).toContain(rhythm);
      expect(prompt.system).toContain("篇幅只是软目标");
      expect(prompt.system).toContain('{"lines":[{"text":"台词或动作","form":"PRINTFORML 或 PRINTFORMDL"}]}');
      expect(prompt.system).toContain("PRINTFORML = 角色真正说出口的话；PRINTFORMDL = 能直接观察到的动作或地文");
      expect(prompt.system).toContain("可以添加顶层 choice");
      expect(prompt.system).not.toContain("每行 text 为");
      expect(prompt.system).not.toContain("行数 1-24");
      expect(prompt.system).not.toContain("12000 个字符");
      expect(prompt.system).toContain("不规定怎么起手、怎么收尾，也不规定台词和动作怎么排列");
      expect(prompt.system).not.toContain("先用 1 行");
      expect(prompt.system).not.toContain("控制在 2-4 行");
      expect(prompt.user).not.toContain("previous_ai_lines");
      expect(prompt.user).not.toContain("previous_opening");
      expect(prompt.user).not.toContain("open_ending");
    }
  });

  it("limits time-stop rhythm signals to compatible moods with action-only output", () => {
    const before = buildInitialState(1);
    const expectedHints = PASSIVE_KOJO_RHYTHMS.map((entry) => entry.text);
    const prompts = Array.from({ length: 32 }, (_, index) => {
      const after = structuredClone(before);
      after.flagStore[FLAG_ID.時間停止] = 1;
      return build({
        requestId: `request:time-stop-${index}`,
        historyEntryId: `history:time-stop-${index}`,
        beforeState: before,
        afterState: after,
      });
    });
    const hints = new Set(prompts.map((prompt) => promptDocument(prompt.user).generation.rhythm));

    expect([...hints].sort()).toEqual([...expectedHints].sort());
    for (const hint of hints) {
      expect(expectedHints).toContain(hint);
    }
    for (const prompt of prompts) {
      const runtime = runtimeOf(prompt.user);
      expect(expectedHints).toContain(promptDocument(prompt.user).generation.rhythm);
      expect(runtime.special.time_stopped).toBe(true);
      expect(prompt.system).toContain("special.time_stopped=true 时只描写可观察的时停画面，所有行 form=PRINTFORMDL");
      expect(prompt.system).toContain("时停中目标不能说话、思考、选择或主动行动，不得推进关系、选择或后续事件");
    }
  });

  it("uses the character-sheet mental traits and enum-keyed relationship/emotion data without raw desire numbers", () => {
    setTalentCatalog({ names: { "10": "胆量" }, categories: { MENTAL: [10] } });
    const before = buildInitialState(1);
    const after = structuredClone(before);
    after.charas[1]!.state.TALENT[10] = 1;
    after.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 1234;
    after.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 125;
    after.charas[1]!.state.ABL[ABL_ID.親密] = 4;
    after.charas[1]!.state.ABL[ABL_ID.欲望] = 8;
    after.charas[1]!.state.TCVAR[TCVAR_ID.欲求不満度管理] = 3;
    after.charas[1]!.state.BASE[BASE_ID.情緒] = 650;
    after.charas[1]!.state.MAXBASE[BASE_ID.情緒] = 1000;
    after.charas[1]!.state.BASE[BASE_ID.理性] = 300;
    after.charas[1]!.state.MAXBASE[BASE_ID.理性] = 1000;
    after.charas[1]!.state.BASE[BASE_ID.憤怒] = 500;
    after.charas[1]!.state.MAXBASE[BASE_ID.憤怒] = 500;
    const completion = build({ beforeState: before, afterState: after });
    const document = promptDocument(completion.user);
    const runtime = document.runtime as Record<string, any>;
    const card = document.character_card as Record<string, any>;

    expect(card.mental_traits_weak).toContain("坚强");
    expect(runtime.relationship).toMatchObject({
      stage: "ordinary",
      warmth: "important",
      openness: "trusting",
      ease: "familiar",
      tension: "none",
      gradient: "friendly",
      angry_overlay: false,
    });
    // @INFO_EMOTION absolute /200 tiers: 情緒 650→3, 理性 300→1 (floor 1), 憤怒 500→2.
    expect(runtime.scene.emotion).toEqual({ stirred: 3, composure: 1, anger: 2 });
    expect(runtime.relationship.change_this_turn).toContain("情感温度由无明显偏爱变为非常重视");
    expect(runtime.relationship.change_this_turn).toContain("信任开放度由仍有戒心变为愿意信任");
    expect(completion.user).not.toContain("好感/信赖/欲求/欲求不满");
    expect(completion.user).not.toContain("欲求不满");
    expect(completion.user).not.toContain("82.3%");
    expect(completion.user).not.toContain("650/1000");
    expect(completion.user).not.toContain("理性：300");
    expect(completion.system).toContain("stirred（情緒）：心绪被撩动的程度，不是心情好坏，低值≠沮丧");
    expect(completion.system).toContain("composure（理性）：自制与冷静");
    expect(completion.system).toContain("不要求直接把关系状态写进台词");
    expect(completion.system).toContain("character_card：角色长期人格、知识、习惯、能力和说话风格");
    expect(completion.system).toContain("亲疏写在措辞里");
    expect(completion.system).toContain("主体使用中文；角色名、专有名词、拟声词和少量日文字符可以保留，但不要整段写成日文。");
    expect(completion.user).not.toContain("食物偏好");
    expect(completion.user).not.toContain("态度档");
  });

  it("keeps affection and trust as separate performance dimensions", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    after.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
    after.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 900;
    after.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 10;
    after.charas[1]!.state.ABL[ABL_ID.親密] = 2;
    const completion = build({ beforeState: before, afterState: after });
    const relationship = runtimeOf(completion.user).relationship;

    expect(relationship).toMatchObject({ stage: "affection", openness: "guarded", gradient: "crush" });
    expect(relationship.meaning.join("\n")).toContain("确定关系阶段：思慕");
    expect(relationship.meaning.join("\n")).toContain("信任开放度：仍有戒心");
    expect(completion.system).not.toContain("# relationship 枚举表");
  });

  it("uses anger as a current modifier without erasing an established relationship", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    after.charas[1]!.state.TALENT[TALENT_ID.恋人] = 1;
    after.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 1400;
    after.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 240;
    after.charas[1]!.state.CFLAG[CFLAG_ID.不機嫌] = 2;
    after.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    after.charas[1]!.state.ABL[ABL_ID.親密] = 9;
    const completion = build({ beforeState: before, afterState: after });

    expect(runtimeOf(completion.user).relationship).toMatchObject({
      stage: "lover",
      openness: "open",
      ease: "very-close",
      tension: "angry",
      gradient: "love",
      angry_overlay: true,
    });
    expect(runtimeOf(completion.user).relationship.meaning.join("\n")).toContain("当前摩擦：她正处于明确愤怒中");
  });

  it("lets a level-three rebellion brand override contradictory warm relationship data", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    after.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 1400;
    after.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 240;
    after.charas[1]!.state.ABL[ABL_ID.親密] = 9;
    after.charas[1]!.state.MARK[MARK_ID.反発刻印] = 3;
    const completion = build({ beforeState: before, afterState: after });

    expect(runtimeOf(completion.user).relationship).toMatchObject({
      warmth: "uninvested",
      openness: "guarded",
      ease: "formal",
      tension: "repulsed",
      gradient: "stranger",
    });
    expect(runtimeOf(completion.user).relationship.meaning.join("\n")).toContain("强烈且持续的反感");
  });

  it("uses the deterministic schedule only to classify working without exposing the job as a topic", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    // dayIndex 0 = Monday. The upstream schedule gives Suika #10 the
    // 16:00–21:00 `お酒` job in 神社:走廊; her CSTR summary only lists her
    // alternate Wednesday training branch.
    after.time.dayIndex = 0;
    after.time.tickValue = 16 * 60 + 30;
    after.time.hourOfDay = 16;
    const completion = build({
      target: 10,
      beforeState: before,
      afterState: after,
    });

    expect(runtimeOf(completion.user).scene.target_activity).toBe("工作中");
    expect(promptDocument(completion.user).generation.motive).toContain("手头还有事");
    expect(completion.user).not.toContain("当前工作：お酒");
    expect(completion.user).not.toContain("训练　周三　16时～19时");
    // 2026-09-11 的 prompt 重写删掉了 target_activity 的说明（「在工作也不代表
    // 一定不耐烦」），此处不再断言；上面两条仍钉住「日程只用于判别在工作、
    // 不把职种当话题暴露」。
  });

  it("keeps witnessed departures as facts while omitting ambient scenery", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    const completion = build({
      beforeState: before,
      afterState: after,
      events: [
        { kind: "NARRATION", timestamp: 1, text: "雨势渐渐变大了。", presentation: "ambient" },
        { kind: "NARRATION", timestamp: 1, text: "留琴为了料理，往厨房去了。", presentation: "ambient", origin: "world-movement", charaNum: 2 },
        { kind: "NARRATION", timestamp: 2, text: "你试着和灵梦聊了几句。", presentation: "inline" },
      ],
    });
    const events = runtimeOf(completion.user).visible_events as { kind: string; text: string }[];

    expect(completion.user).not.toContain("雨势渐渐变大了");
    expect(events).toEqual([
      { kind: "narration", text: "留琴为了料理，往厨房去了。" },
      { kind: "narration", text: "你试着和灵梦聊了几句。" },
    ]);
  });
});

// ---------------------------------------------------------------------------
// H 场景接线
// ---------------------------------------------------------------------------

describe("H 场景接线", () => {
  function hScene(
    commandNo = 60,
    options: { sleeping?: boolean; timeStopped?: boolean; receipt?: boolean } = {},
  ) {
    const before = buildInitialState(1);
    before.master.location = "神社:自室";
    before.charas[1]!.location = "神社:自室";
    before.training = {
      target: 1,
      startedAtTick: 0,
      startedDay: 0,
      lastTick: 0,
      lastCommandNo: commandNo,
      commandCount: 1,
      mode: "h",
      participants: [0, 1],
      recentCommands: [],
    };
    enterHMode(before, 1);
    if (options.sleeping) before.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    if (options.timeStopped) before.flagStore[FLAG_ID.時間停止] = 1;

    const after = structuredClone(before);
    if (options.receipt !== false) {
      after.lastHSettlement = {
        version: 1,
        tick: after.time.tickValue,
        day: after.time.dayIndex,
        commandNo,
        actor: 0,
        session: {
          target: 1, mode: "h", participants: [0, 1],
          exited: false, exitReason: null, started: false,
        },
        events: [],
        edging: { gained: 0, cleared: 0 },
        marks: [],
        insertion: { v: false, a: false },
        insertionBefore: { v: false, a: false },
        vitality: [],
      };
    }
    return { before, after };
  }

  it("carries a compact semantic scene_context on an H turn", () => {
    const { before, after } = hScene();
    const completion = build({ beforeState: before, afterState: after, commandNo: 60, target: 1 });
    const runtime = runtimeOf(completion.user);

    expect(runtime.scene_mode).toBe("h");
    expect(Object.keys(runtime.scene_context).sort()).toEqual([
      "action_state", "body_profile", "current_body_state", "event_phase", "interaction_memory",
      "mental_state", "palam_state", "physical_state",
    ]);
    expect(runtime.scene_context.palam_state[1].changes_this_turn).toEqual([]);
    expect(completion.user).not.toContain('"consumedFieldIds"');
    expect(completion.user).not.toContain('"diagnostics"');
    expect(completion.user).not.toContain('"evidence"');
    expect(completion.system).toContain("runtime.scene_context 说明这个场景已经确定的事实");
  });

  it("passes both subjects' settlement changes without PALAM raw values", () => {
    const { before, after } = hScene();
    before.master.state.PALAM[PALAM_ID.快Ｃ] = 1000;
    after.master.state.PALAM[PALAM_ID.快Ｃ] = 2000;
    before.charas[1]!.state.PALAM[PALAM_ID.恥情] = 0;
    after.charas[1]!.state.PALAM[PALAM_ID.恥情] = 500;
    const completion = build({ beforeState: before, afterState: after, commandNo: 60 });
    const [player, character] = runtimeOf(completion.user).scene_context.palam_state;
    expect(player.changes_this_turn).toContainEqual({
      name: "快感Ｃ", direction: "上升", current_level: 2, same_tier: true,
    });
    expect(character.changes_this_turn).toContainEqual({
      name: "羞耻", direction: "上升", previous_level: 0, current_level: 2,
    });
    expect(completion.system).toContain("PALAM 好意只是当下积攒");
  });

  it("includes maintained target body state in the actual L1 request", () => {
    const { before, after } = hScene(60, { receipt: false });
    syncHInsertionState(after, 1, "v", 0, { transferStain: false });
    setEquipped(after.charas[1]!, TEQUIP_ID.肛用振動棒, true);
    const completion = build({ beforeState: before, afterState: after, commandNo: 60, target: 1 });
    const scene = runtimeOf(completion.user).scene_context;
    expect(scene.current_body_state).toMatchObject({ subject_id: 1,
      insertions: { v: { status: "active", actor_id: 0, receiver_id: 1 }, a: { status: "none" } },
      devices: [{ kind: "anal-vibrator", site: "a" }],
    });
    expect(scene.event_phase.events_this_turn).toBe("unknown");
    expect(completion.system).toContain("不得从 command 或 interaction_memory 的历史推断仍在持续的状态");
    expect(completion.user).not.toContain('"bilateral"');
  });

  it("leaves an ordinary turn untouched", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    const completion = build({ beforeState: before, afterState: after, commandNo: 300, target: 1 });
    const runtime = runtimeOf(completion.user);

    expect(runtime.scene_mode).toBe("ordinary");
    expect(runtime).not.toHaveProperty("scene_context");
    expect(completion.system).not.toContain("情色场景");
    expect(completion.system).not.toContain("# H 场景写法");
    expect(promptDocument(completion.user).generation.presentation_scope).toBe("restrained");
  });

  it("replaces the per-kind task block with the H task", () => {
    const { before, after } = hScene();
    const completion = build({ beforeState: before, afterState: after, commandNo: 60, target: 1 });

    expect(completion.system).toContain("本轮是一次调教行为的即时回应");
    // The settled-action text it replaced must be gone, not stacked.
    expect(completion.system).not.toContain("command 的结果已确定。可写行为过程");
  });

  it("keeps the daily creative direction and its edits out of the H prompt", () => {
    const { before, after } = hScene();
    const h = build({ beforeState: before, afterState: after, commandNo: 60 });
    expect(h.system).toContain("为 character_card 指定角色写这一轮 H 场景");
    expect(h.system).not.toContain("# 创作方向");

    const settings = { ...DEFAULT_AI_SETTINGS, promptOverrides: {
      "l1.kojo.contract": "日常身份。",
      "l1.kojo.writing": "日常写法。",
      "l1.kojo.context": "日常上下文。",
      "l1.kojo.scene.h.contract": "H 身份。",
      "l1.kojo.scene.h.base-writing": "H 通用写法。",
      "l1.kojo.scene.h.base-context": "H 通用上下文。",
    } };
    const editedH = build({ beforeState: before, afterState: after, commandNo: 60, settings });
    for (const text of ["H 身份。", "H 通用写法。", "H 通用上下文。"]) {
      expect(editedH.system).toContain(text);
    }
    for (const text of ["日常身份。", "日常写法。", "日常上下文。"]) {
      expect(editedH.system).not.toContain(text);
    }
    expect(editedH.system).toContain("输出格式：");

    const ordinaryState = buildInitialState(1);
    const editedOrdinary = build({ beforeState: ordinaryState, afterState: ordinaryState, commandNo: 300, settings });
    for (const text of ["日常身份。", "日常写法。", "日常上下文。"]) {
      expect(editedOrdinary.system).toContain(text);
    }
    for (const text of ["H 身份。", "H 通用写法。", "H 通用上下文。"]) {
      expect(editedOrdinary.system).not.toContain(text);
    }
  });

  it("grants explicit description only while the target is awake and unfrozen", () => {
    const awake = hScene();
    const explicit = build({ beforeState: awake.before, afterState: awake.after, commandNo: 60, target: 1 });
    expect(explicit.system).toContain("允许直接描写身体反应");
    expect(explicit.system).toContain("# H 场景写法");
    expect(promptDocument(explicit.user).generation.presentation_scope).toBe("explicit");
  });

  it("keeps H length, selected guidance and voice examples in the same tier", () => {
    const { before, after } = hScene();
    const prompts = Array.from({ length: 24 }, (_, index) => build({
      requestId: `request:h-length-${index}`,
      historyEntryId: `history:h-length-${index}`,
      beforeState: before, afterState: after, commandNo: 60, target: 1,
      voiceSamples: ["甲".repeat(180), "乙".repeat(310), "丙".repeat(520)],
    }));
    const lengths = new Set<string>();
    for (const prompt of prompts) {
      const doc = promptDocument(prompt.user);
      const rhythm = doc.generation.rhythm as string;
      const tier = rhythm.startsWith("短篇") ? "short" : rhythm.startsWith("中篇") ? "medium" : "long";
      lengths.add(tier);
      expect(prompt.system).toContain("# H 场景写法");
      if (tier === "short") {
        expect(prompt.system).not.toContain("每个动作都要产生一个可观察的后果");
        expect(doc.style_examples?.every((entry: { text: string }) => entry.text.length <= 230) ?? true).toBe(true);
      } else if (tier === "medium") {
        expect(doc.style_examples?.every((entry: { text: string }) => entry.text.length <= 430) ?? true).toBe(true);
      } else {
        expect(doc.style_examples?.every((entry: { text: string }) => entry.text.length >= 180) ?? true).toBe(true);
      }
    }
    expect([...lengths].sort()).toEqual(["long", "medium", "short"]);
  });

  it("retains three complete style examples when all match the H length tier", () => {
    const { before, after } = hScene();
    const samples = ["甲".repeat(180), "乙".repeat(190), "丙".repeat(200)];
    const prompts = Array.from({ length: 24 }, (_, index) => build({
      requestId: `request:three-styles-${index}`,
      historyEntryId: `history:three-styles-${index}`,
      beforeState: before, afterState: after, commandNo: 60,
      voiceSamples: samples,
    }));
    const short = prompts.map((prompt) => promptDocument(prompt.user))
      .find((document) => (document.generation.rhythm as string).startsWith("短篇"));
    expect(short).toBeDefined();
    expect(short!.style_examples.map((entry: { text: string }) => entry.text)).toEqual(samples);
  });

  it("keeps the H writing block code-owned and confined to an authorized H scene", () => {
    const awake = hScene();
    const completion = build({ beforeState: awake.before, afterState: awake.after, commandNo: 60 });
    expect(completion.system).toContain("# H 场景写法");
    expect(completion.system).toContain("允许直接描写身体反应");
    // 轮换块与授权块同级：归代码所有，不再是可编辑 slot，所以 promptOverrides
    // 没有键可以覆盖或取消它。
    expect(AI_PROMPT_SLOTS.some((slot) => (slot.id as string) === "l1.kojo.scene.h.writing")).toBe(false);

    const ordinary = build({ beforeState: buildInitialState(1), afterState: buildInitialState(1), commandNo: 300 });
    expect(ordinary.system).not.toContain("# H 场景写法");
  });

  it("keeps the time-stop task and withholds the authorization under time-stop", () => {
    const { before, after } = hScene(60, { timeStopped: true });
    const completion = build({ beforeState: before, afterState: after, commandNo: 60, target: 1 });

    expect(completion.system).toContain("只描写可观察的时停画面");
    expect(completion.system).not.toContain("允许直接描写身体反应");
    expect(completion.system).not.toContain("# H 场景写法");
    expect(promptDocument(completion.user).generation.presentation_scope).toBe("restrained");

    const settings = { ...DEFAULT_AI_SETTINGS, promptOverrides: {
      "l1.kojo.task.time-stopped": "日常时停任务。",
      "l1.kojo.scene.h.task.time-stopped": "H 时停任务。",
    } };
    const edited = build({ beforeState: before, afterState: after, commandNo: 60, target: 1, settings });
    expect(edited.system).toContain("H 时停任务。");
    expect(edited.system).not.toContain("日常时停任务。");

    const ordinary = buildInitialState(1);
    ordinary.flagStore[FLAG_ID.時間停止] = 1;
    const daily = build({ beforeState: ordinary, afterState: ordinary, commandNo: 300, target: 1, settings });
    expect(daily.system).toContain("日常时停任务。");
    expect(daily.system).not.toContain("H 时停任务。");
  });

  it("keeps the sleeping-target constraint and withholds the authorization", () => {
    const { before, after } = hScene(60, { sleeping: true });
    const completion = build({ beforeState: before, afterState: after, commandNo: 60, target: 1 });

    expect(completion.system).toContain("目标角色当前处于睡眠/无意识状态");
    expect(completion.system).not.toContain("允许直接描写身体反应");
    expect(completion.system).not.toContain("# H 场景写法");
    expect(promptDocument(completion.user).generation.presentation_scope).toBe("restrained");
  });

  it("still treats the exit turn as H, reading the receipt once training is null", () => {
    const { before, after } = hScene(850);
    after.training = null;
    after.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    after.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    after.lastHSettlement!.commandNo = 850;
    after.lastHSettlement!.session = {
      target: 1, mode: "h", participants: [0, 1],
      exited: true, exitReason: "exit-command", started: false,
    };

    const completion = build({ beforeState: before, afterState: after, commandNo: 850, target: 1 });
    expect(runtimeOf(completion.user).scene_mode).toBe("h");
    expect(completion.system).toContain("runtime.scene_context.event_phase.progress=ended");
  });

  it("keeps the output contract after the scene blocks", () => {
    const { before, after } = hScene();
    const completion = build({ beforeState: before, afterState: after, commandNo: 60, target: 1 });

    // The contract is the model's final word on response shape, so it must not
    // be buried between the scene legend and the per-turn task.
    // (`attachStateContext` appends its own guidance afterwards — that is
    // pre-existing and not part of the L1 system array.)
    expect(completion.system.indexOf("输出格式："))
      .toBeGreaterThan(completion.system.indexOf("允许直接描写身体反应"));
    expect(completion.system.indexOf("输出格式："))
      .toBeGreaterThan(completion.system.indexOf("本轮是一次调教行为的即时回应"));
    expect(completion.system.indexOf("输出格式："))
      .toBeGreaterThan(completion.system.indexOf("# H 场景写法"));
  });

  it("drops the raw counters the profile already turned into tiers", () => {
    const { before, after } = hScene();
    // Give the profile a real tier so the field is genuinely consumed.
    after.charas[1]!.state.EXP[6] = 30; // EXP:Ｖ経験
    const completion = build({ beforeState: before, afterState: after, commandNo: 60, target: 1 });
    const semantic = promptDocument(completion.user).semantic_state as
      | { facts?: { id: string }[] } | undefined;

    const ids = (semantic?.facts ?? []).map((fact) => fact.id);
    expect(ids).not.toContain("EXP.Ｖ経験");
  });
});
