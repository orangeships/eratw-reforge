import { describe, expect, it } from "vitest";
import {
  activateReadyNarrativeEvent,
  advanceStoryProgram,
  recordStoryTemplateFavorite,
  refreshNarrativeEvents,
  scheduleTanabataFixture,
  storyTemplateDocumentFromFavorite,
  validateStoryTemplateDocumentV2,
} from "../../../runtime/index.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { GAME_STATE_SCHEMA_VERSION } from "../../../runtime/state/game-state-migration.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function state(): GameState {
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: 3 * 1440 + 18 * 60, dayIndex: 3, hourOfDay: 18, season: 2, date: 7 },
    master: { charaNum: 0, callName: "主人公", location: "神社:境内", state: emptyCharaSlotState() },
    charas: { 901: { charaNum: 901, callName: "同伴者", location: "神社:境内", state: emptyCharaSlotState() } },
    flagStore: {}, money: 0, eventLog: [], acceptedExperiences: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("StoryTemplateDocument V2", () => {
  it("records a favorite request without filesystem writes and generalizes it for explicit export", () => {
    const scheduled = scheduleTanabataFixture(state());
    const activated = activateReadyNarrativeEvent(refreshNarrativeEvents(scheduled.state, "clock-window"));
    const opening = advanceStoryProgram(activated.state);
    const completed = advanceStoryProgram(opening.state, "write").state;
    const eventId = completed.narrativeEvents?.[0]?.id;
    const favorited = recordStoryTemplateFavorite(completed, eventId!);
    expect(favorited.storyTemplateFavorites).toHaveLength(1);
    expect(favorited.storyTemplateFavorites?.[0]?.status).toBe("pending-export");

    const document = storyTemplateDocumentFromFavorite(
      favorited.storyTemplateFavorites![0]!,
      "tanabata-shared-stars",
      "七夕共同星夜",
      "2026-08-24T00:00:00.000Z",
    );
    expect(validateStoryTemplateDocumentV2(document)).toEqual([]);
    expect(document.provenance).toMatchObject({ source: "ai-favorite", sourceEventId: eventId });
    expect(() => storyTemplateDocumentFromFavorite(favorited.storyTemplateFavorites![0]!, "../escape", "x", "now")).toThrow(/slug/);

    const invalid = { ...document, overwrite: true };
    expect(validateStoryTemplateDocumentV2(invalid)).toContain("story template has unknown or missing fields");
  });
});
