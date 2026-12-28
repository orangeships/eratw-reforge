import { describe, expect, it } from "vitest";
import { acceptStorySelection, advanceStoryProgram, buildStoryProgram } from "../../../modernization/runtime/story/index.js";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/game-state.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import { requestStoryExpression, requestStorySelection } from "./story-runtime.js";

const runLive = process.env.RUN_LIVE_LLM_SMOKE === "1" && Boolean(process.env.MINIMAX_API_KEY?.trim());
const reportLive = process.env.LIVE_LLM_SMOKE_REPORT === "1";

function state(): GameState {
  return {
    time: { tickValue: 720, dayIndex: 3, hourOfDay: 12 },
    master: { charaNum: 0, callName: "主人公", location: "神社:居间", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: "神社:居间", state: emptyCharaSlotState() },
      2: { charaNum: 2, callName: "魔理沙", location: "神社:居间", state: emptyCharaSlotState() },
    },
    flagStore: {}, money: 0, eventLog: [], acceptedExperiences: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe.runIf(runLive)("live StoryProgram provider smoke", () => {
  it("selects only a legal template/actor/location and renders one accepted beat", async () => {
    const initial = state();
    const settings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      storyEnabled: true,
      baseUrl: "https://api.minimaxi.com/v1",
      model: "MiniMax-M3",
      apiKey: process.env.MINIMAX_API_KEY!.trim(),
      timeoutMs: 20_000,
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      const selection = await requestStorySelection(initial, settings, controller.signal);
      const selected = structuredClone(initial);
      const accepted = acceptStorySelection(selected, selection.opportunity, selection.proposal);
      expect(accepted.accepted, accepted.diagnostics.join("; ")).toBe(true);
      expect([1, 2]).toContain(accepted.program?.templateId);
      expect([1, 2]).toContain(accepted.program?.actorIds[0]);
      expect(accepted.program?.locationId).toBe(initial.master.location);

      const opening = advanceStoryProgram(selected);
      expect(opening.pendingChoice?.options).toHaveLength(2);
      expect(opening.expressionRequests).toHaveLength(1);
      const lines = await requestStoryExpression(
        opening.state,
        opening.expressionRequests[0]!,
        settings,
        controller.signal,
        { lore: "博丽神社的巫女，语气自然克制。", styleGuide: "简短中文。" },
      );
      expect(lines.length).toBeGreaterThanOrEqual(1);
      expect(lines.length).toBeLessThanOrEqual(2);
      expect(lines.every((line) => !line.aiChoice && line.text.length <= 180)).toBe(true);
      if (reportLive) console.info(JSON.stringify({ selectedTemplateId: accepted.program?.templateId, actorIds: accepted.program?.actorIds, lines: lines.map((line) => line.text) }));
    } finally {
      clearTimeout(timer);
    }
  }, 30_000);

  it.each([1, 2] as const)("renders authored template %i through the story-expression route", async (templateId) => {
    const initial = state();
    initial.storyProgram = buildStoryProgram(initial, templateId, [1], initial.master.location, `h-live-${templateId}`);
    const opening = advanceStoryProgram(initial);
    const settings = {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      storyEnabled: true,
      baseUrl: "https://api.minimaxi.com/v1",
      model: "MiniMax-M3",
      apiKey: process.env.MINIMAX_API_KEY!.trim(),
      timeoutMs: 20_000,
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      const lines = await requestStoryExpression(opening.state, opening.expressionRequests[0]!, settings, controller.signal);
      expect(lines.length).toBeGreaterThanOrEqual(1);
      expect(lines.length).toBeLessThanOrEqual(2);
      if (reportLive) console.info(JSON.stringify({ templateId, lines: lines.map((line) => line.text) }));
      const completed = advanceStoryProgram(opening.state, opening.pendingChoice!.options[0]!.id);
      expect(completed.state.storyProgram?.status).toBe("completed");
      expect(completed.state.acceptedExperiences?.at(-1)?.factClass).toBe("story-runtime");
    } finally {
      clearTimeout(timer);
    }
  }, 30_000);
});
