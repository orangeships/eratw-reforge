import { describe, expect, it } from "vitest";
import {
  buildAgentL1Context,
  createAgentRuntimeState,
  ensureCognitiveState,
  getCharacterCognition,
} from "../../../runtime/agent/index.js";
import type { GameState } from "../../../runtime/state/game-state.js";

function stateWithAgentRuntime(): GameState {
  return { agentRuntime: createAgentRuntimeState() } as GameState;
}

describe("getCharacterCognition", () => {
  it("preserves the Agent master gate while allowing persisted cognition off the active roster", () => {
    const state = stateWithAgentRuntime();
    const cognition = ensureCognitiveState(state.agentRuntime!, 1);

    expect(getCharacterCognition(state, 1)).toBeUndefined();
    state.agentRuntime!.settings.masterEnabled = true;
    expect(getCharacterCognition(state, 1)).toBe(cognition);
    expect(getCharacterCognition(state, 2)).toBeUndefined();
  });

  it("renders audited V2 parts as subjective context and keeps legacy text readable", () => {
    const state = stateWithAgentRuntime();
    state.agentRuntime!.settings.masterEnabled = true;
    state.agentRuntime!.activeRoster = [1];
    const cognition = ensureCognitiveState(state.agentRuntime!, 1);
    cognition.reflections.push({
      id: "legacy",
      createdDay: 0,
      createdTick: 100,
      text: "旧式心境仍然可读。",
    });
    expect(buildAgentL1Context(state, 1)).toContain("心情：旧式心境仍然可读。");

    cognition.reflections.push({
      id: "v2",
      createdDay: 1,
      createdTick: 1540,
      text: "兼容摘要",
      parts: {
        attitudeToPlayer: "我更愿意相信主人公。",
        interestingEvent: "我记得在神社境内一起扫落叶。",
        nextTendency: "明天想留意神社周围。",
      },
      auditStatus: "accepted",
    });
    expect(buildAgentL1Context(state, 1)).toEqual(expect.arrayContaining([
      "主观态度：我更愿意相信主人公。",
      "经核查的主观记忆：我记得在神社境内一起扫落叶。",
      "主观倾向：明天想留意神社周围。",
    ]));
  });
});
