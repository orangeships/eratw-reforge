import { afterEach, describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { enterHMode } from "../../../modernization/runtime/command/h-mode.js";
import { ensureCognitiveState } from "../../../modernization/runtime/agent/index.js";
import {
  ACCEPTED_EXPERIENCE_SCHEMA_VERSION,
  type AcceptedExperience,
} from "../../../modernization/runtime/experience.js";
import { buildSceneAmbientCompletion } from "./ambient-context.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import type { AiInteractionHistoryEntry } from "./types.js";

function acceptedExperience(overrides: Partial<AcceptedExperience>): AcceptedExperience {
  return {
    id: "ambient-experience",
    schemaVersion: ACCEPTED_EXPERIENCE_SCHEMA_VERSION,
    factClass: "runtime-hard",
    kind: "character-interaction",
    startTick: 300,
    endTick: 360,
    actorIds: [1],
    participantIds: [1, 2],
    locationIds: ["神社"],
    visibility: { participantIds: [1, 2], witnessIds: [], public: false },
    sourceIds: ["ambient-experience-source"],
    contextHash: "ambient-experience-context",
    payload: { summary: "灵梦与魔理沙一起听见了风铃。" },
    ...overrides,
  };
}

afterEach(() => useAiStore.getState().resetEphemeral());

describe("ambient prompt privacy", () => {
  it("carries the active H scene into ambient writing without a topic filter", () => {
    const state = buildInitialState(1);
    state.charas[1]!.location = state.master.location;
    enterHMode(state, 1);
    const completion = buildSceneAmbientCompletion({
      requestId: "ambient:h-mode",
      sceneEpoch: 1,
      state,
      settings: { ...DEFAULT_AI_SETTINGS, enabled: true, ambientEnabled: true },
      opportunity: {
        trigger: "interaction-ended",
        mode: "character-dialogue",
        kind: "address-player",
        location: state.master.location,
        participantIds: [1],
        initiatorId: 1,
        probability: 0.07,
      },
    });

    expect(completion.system).toContain("当前是 H/亲密会话场景");
    expect(completion.user).toContain("当前互动阶段：H/亲密会话");
    expect(completion.system).not.toContain("不得宣告或造成离场、物品转移、工作、约会、战斗、关系变化、承诺、时间推进、状态变化或后续事件。");
  });

  it("gives an NPC exchange public voices and bidirectional tone without private player relationship or agent memory", () => {
    const state = buildInitialState(1);
    state.master.location = "神社";
    state.charas[1]!.location = "神社";
    state.charas[2]!.location = "神社";
    state.sceneTraces = { attemptedDay: 0, entries: [
      { characterId: 1, location: "神社", description: "木板上洒了墨汁。",
        privateNote: "灵梦摔了砚台。", createdAt: 480, days: 1 },
    ] };
    state.agentRuntime!.settings.masterEnabled = true;
    state.agentRuntime!.activeRoster = [1];
    ensureCognitiveState(state.agentRuntime!, 1).memories.push({
      id: "private-memory",
      createdDay: 0,
      createdTick: 400,
      sourceObservationIds: [],
      text: "灵梦私下觉得今天很安静。",
      importance: 5,
    });
    state.acceptedExperiences = [
      acceptedExperience({ id: "shared", sourceIds: ["shared"] }),
      acceptedExperience({
        id: "one-sided-private",
        factClass: "character-soft",
        kind: "reading",
        actorIds: [1],
        participantIds: [1],
        visibility: { participantIds: [1], witnessIds: [], public: false },
        sourceIds: ["one-sided-private"],
        payload: { summary: "灵梦独自整理了赛钱箱旁的旧纸条。" },
      }),
      acceptedExperience({
        id: "player-private",
        actorIds: [1],
        participantIds: [0, 1],
        visibility: { participantIds: [0, 1], witnessIds: [], public: false },
        sourceIds: ["player-private"],
        payload: { summary: "灵梦只向主角提起了一件私事。" },
      }),
    ];
    const history: AiInteractionHistoryEntry[] = [
      {
        id: "relevant",
        source: "ambient",
        timestamp: 1,
        location: "神社",
        sceneEpoch: 1,
        gameTick: 1,
        participantIds: [1],
        witnessIds: [2],
        visibleLines: ["双方都看见的风铃声。"],
        mode: "scene-interaction",
        trigger: "location-idle",
        initiativeKind: "event-echo",
      },
      {
        id: "private",
        source: "ambient",
        timestamp: 2,
        location: "神社",
        sceneEpoch: 1,
        gameTick: 2,
        participantIds: [3],
        witnessIds: [],
        visibleLines: ["无关角色的秘密。"],
        mode: "scene-interaction",
        trigger: "location-idle",
        initiativeKind: "event-echo",
      },
    ];
    useAiStore.setState({ interactionHistory: history });
    const completion = buildSceneAmbientCompletion({
      requestId: "ambient:test",
      sceneEpoch: 1,
      state,
      settings: { ...DEFAULT_AI_SETTINGS, enabled: true, ambientEnabled: true },
      opportunity: {
        trigger: "location-idle",
        mode: "scene-interaction",
        kind: "npc-exchange",
        location: "神社",
        participantIds: [1, 2],
        initiatorId: 1,
        partnerId: 2,
        probability: 0.07,
        forwardRelation: 150,
        reverseRelation: 50,
        exchangeTone: "one-sided",
      },
    });
    expect(completion.user).toContain("双方都看见的风铃声");
    expect(completion.user).toContain("木板上洒了墨汁");
    expect(completion.user).not.toContain("灵梦摔了砚台");
    expect(completion.user).not.toContain("无关角色的秘密");
    expect(completion.user).not.toContain("【与主角的当前关系上限】");
    expect(completion.user).not.toContain("【角色内心背景");
    expect(completion.user).not.toContain("用户维护的补充设定");
    expect(completion.user).not.toContain("当前关系阶段的表达");
    expect(completion.user).toContain("灵梦与魔理沙一起听见了风铃");
    expect(completion.user).not.toContain("灵梦独自整理了赛钱箱旁的旧纸条");
    expect(completion.user).not.toContain("灵梦只向主角提起了一件私事");
    expect(completion.user.indexOf("【公开场景】")).toBeLessThan(completion.user.indexOf("【近期已接受经历】"));
    expect(completion.user.indexOf("【近期已接受经历】")).toBeLessThan(completion.user.indexOf("【参与者声音】"));
    expect(completion.user).toContain("模式：scene-interaction");
    expect(completion.user).toContain("显示目标：场景右侧互动框");
    expect(completion.user).toContain("最多 120 字");
    expect(completion.user).toContain("不得生成动作描写");
    expect(completion.user).toContain('"form":"speech"');
    expect(completion.user).not.toContain('"form":"speech"或"action"');
    expect(completion.system).toContain("内容强度跟随当前会话与可见事实");
    expect(completion.system).toContain("主体使用中文输出；角色名、专有名词、拟声词和少量日文字符可以保留，但不要把整段回复写成日文。");

    const characterDialogue = buildSceneAmbientCompletion({
      requestId: "ambient:character",
      sceneEpoch: 1,
      state,
      settings: { ...DEFAULT_AI_SETTINGS, enabled: true, ambientEnabled: true },
      opportunity: {
        trigger: "interaction-ended",
        mode: "character-dialogue",
        kind: "question-player",
        location: "神社",
        participantIds: [1],
        initiatorId: 1,
        probability: 0.07,
      },
    });
    expect(characterDialogue.user).toContain("模式：character-dialogue");
    expect(characterDialogue.user).toContain("显示目标：参与者对应的立绘上方主动对话区");
    expect(characterDialogue.user).toContain("最多 50 字");
    expect(characterDialogue.user).toContain("所有行都是发起者的 speech");
    expect(characterDialogue.user).toContain("不得生成 action、NPC 互聊");
    expect(characterDialogue.user).toContain("灵梦独自整理了赛钱箱旁的旧纸条");
    expect(characterDialogue.user).toContain("灵梦只向主角提起了一件私事");
    expect(characterDialogue.user.indexOf("【与主角的当前关系上限】"))
      .toBeLessThan(characterDialogue.user.indexOf("【近期已接受经历】"));
    expect(characterDialogue.user.indexOf("【近期已接受经历】"))
      .toBeLessThan(characterDialogue.user.indexOf("【角色内心背景"));
  });
});
