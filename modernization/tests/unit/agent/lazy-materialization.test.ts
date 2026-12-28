import { describe, expect, it } from "vitest";
import {
  buildCharacterSoftExperiences,
  buildLazyMaterializationContext,
  getAgentAttentionLevel,
  parseLazyMaterializationResponse,
} from "../../../runtime/agent/index.js";
import { createAgentRuntimeState, ensureCognitiveState } from "../../../runtime/agent/init.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function state(): GameState {
  const agentRuntime = createAgentRuntimeState();
  agentRuntime.activeRoster = [1, 2];
  return {
    time: { tickValue: 600, dayIndex: 2, hourOfDay: 10 },
    master: { charaNum: 0, location: "神社:仓库", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: "神社:居间", state: emptyCharaSlotState() },
      2: { charaNum: 2, callName: "魔理沙", location: "森林:入口", state: emptyCharaSlotState() },
    },
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    acceptedExperiences: [], agentRuntime,
  };
}

function context(s = state()) {
  return buildLazyMaterializationContext({
    state: s,
    characterId: 1,
    windowStartTick: 200,
    windowEndTick: 600,
    lore: "untrusted lore",
    styleGuide: "untrusted style",
    activeCharacters: [
      { characterId: 1, name: "灵梦", stateLines: ["当前倾向：想休息"], relationToSubject: 0, relationFromSubject: 0 },
      { characterId: 2, name: "魔理沙", stateLines: ["性格：直率"], relationToSubject: 120, relationFromSubject: 100 },
    ],
  });
}

describe("Lazy Character free-form contract", () => {
  it("accepts bounded free-form interaction among active characters", () => {
    const s = state();
    const built = context(s);
    const response = parseLazyMaterializationResponse(JSON.stringify({
      experiences: [{ summary: "灵梦和魔理沙为一件小事争了几句，最后一起喝茶和好。", participantIds: [1, 2] }],
    }), built);
    const accepted = buildCharacterSoftExperiences(s, built, response);
    expect(accepted).toHaveLength(1);
    expect(accepted[0]).toMatchObject({
      factClass: "character-soft",
      kind: "freeform-interaction",
      actorIds: [1],
      participantIds: [1, 2],
      visibility: { participantIds: [1, 2], witnessIds: [], public: false },
      payload: { summary: "灵梦和魔理沙为一件小事争了几句，最后一起喝茶和好。" },
    });
  });

  it("accepts fenced JSON but rejects inactive participants and state-effect fields", () => {
    const built = context();
    expect(parseLazyMaterializationResponse(
      "```json\n{\"experiences\":[{\"summary\":\"灵梦独自发了一会儿呆。\",\"participantIds\":[1]}]}\n```",
      built,
    ).experiences).toHaveLength(1);
    expect(() => parseLazyMaterializationResponse(JSON.stringify({
      experiences: [{ summary: "遇见了名单外角色", participantIds: [1, 99] }],
    }), built)).toThrow(/inactive/);
    expect(() => parseLazyMaterializationResponse(JSON.stringify({
      experiences: [{ summary: "改变状态", participantIds: [1], stateDiff: { favor: 100 } }],
    }), built)).toThrow(/fields/);
    expect(() => parseLazyMaterializationResponse(JSON.stringify({
      experiences: [{ summary: "遗漏主体", participantIds: [2] }],
    }), built)).toThrow(/participants/);
  });

  it("provides active-character L1 state and relationship context without an envelope echo", () => {
    const built = context();
    const prompt = JSON.parse(built.user) as Record<string, unknown>;
    expect(prompt.schema).toEqual({
      experiences: [{ summary: "自由经历正文，1-300字", participantIds: [1] }],
    });
    expect(JSON.stringify(prompt.activeCharacters)).toContain("当前倾向：想休息");
    expect(JSON.stringify(prompt.activeCharacters)).toContain("relationToSubject");
    expect(built.user).not.toContain(built.contextHash);
  });

  it("derives Foreground, Warm, and Cold without persisting the result", () => {
    const s = state();
    const runtime = s.agentRuntime!;
    expect(getAgentAttentionLevel(s, 1, 1)).toBe("Foreground");
    runtime.settings.pinnedCharaNums = [1];
    expect(getAgentAttentionLevel(s, 1)).toBe("Warm");
    runtime.settings.pinnedCharaNums = [];
    ensureCognitiveState(runtime, 1).goals.push({
      id: "goal", createdDay: 2, createdTick: 500, text: "goal", status: "active",
    });
    expect(getAgentAttentionLevel(s, 1)).toBe("Warm");
    ensureCognitiveState(runtime, 1).goals = [];
    expect(getAgentAttentionLevel(s, 1)).toBe("Cold");
    expect((s as unknown as Record<string, unknown>).attentionLevel).toBeUndefined();
  });
});
