// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { buildAiCharacterCard, characterCardStyleExamples } from "./character-card.js";
import { buildAiKojoCompletion, compileAiCharacterSemanticContext } from "./context.js";
import { normalizeAiSettings, DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import { DEFAULT_DISABLED_PRESET_CARD_FIELDS, disabledPresetCardFields, PRESET_CARD_FIELDS, normalizePresetCardDisabledFields } from "./preset-card-fields.js";
import { PresetCardFields } from "./PresetCardFields.js";

afterEach(() => {
  cleanup();
  useAiStore.getState().updateSettings({ presetCardDisabledFields: {}, characterCardOverrides: {}, characterProfiles: {} });
});
describe("preset card field controls", () => {
  it("disables the five requested fields for every character while retaining untouched previews", () => {
    const state = buildInitialState(1);
    for (const target of Object.keys(state.charas).map(Number)) {
      const card = buildAiCharacterCard({ state, target, visibility: "player" });
      for (const field of ["core_traits", "interaction_habits", "never_say", "emphasize", "avoid"] as const) {
        expect(card[field], `${target}:${field}`).toEqual([]);
      }
    }
    expect(buildAiCharacterCard({ state, target: 1, visibility: "player", disabledPresetFields: [] }).core_traits.length).toBeGreaterThan(0);
  });
  it("migrates old settings with the requested preset fields disabled and validates persisted paths", () => {
    expect(normalizeAiSettings({}).presetCardDisabledFields).toEqual({});
    expect(disabledPresetCardFields(normalizeAiSettings({}).presetCardDisabledFields, 145)).toEqual(DEFAULT_DISABLED_PRESET_CARD_FIELDS);
    const value = { "1": ["voice.tone", "core_traits", "core_traits", "user_overrides", "unknown"], "2": "bad", "0": ["intro"] };
    expect(normalizePresetCardDisabledFields(value)).toEqual({ "1": ["core_traits", "voice.tone"] });
    const normalized = normalizeAiSettings({ presetCardDisabledFields: value as never });
    expect(normalized.presetCardDisabledFields?.["1"]).toEqual([
      "core_traits", "interaction_habits", "voice.tone", "never_say", "emphasize", "avoid",
    ]);
    const enabled = normalizeAiSettings({ ...normalized, presetCardDisabledFields: { "1": [] } });
    expect(disabledPresetCardFields(normalizeAiSettings(JSON.parse(JSON.stringify(enabled))).presetCardDisabledFields, 1)).toEqual([]);
    expect(normalizeAiSettings(JSON.parse(JSON.stringify(normalized))).presetCardDisabledFields).toEqual(normalized.presetCardDisabledFields);
  });
  it("filters transmitted L1 preset content before merging player additions and invalidates the cache", () => {
    const state = buildInitialState(1);
    const original = buildAiCharacterCard({ state, target: 1, visibility: "player" });
    expect(original.core_traits).toEqual([]);
    useAiStore.getState().updateCharacterProfile(1, { lore: "玩家追加设定", styleGuide: "玩家追加口吻" });
    useAiStore.getState().updateCharacterCardOverride(1, { voice_tone: "玩家指定语气", append: { core_traits: ["玩家追加特质"] } });
    useAiStore.getState().updateSettings({ presetCardDisabledFields: { "1": PRESET_CARD_FIELDS.map(field => field.key) } });
    const filtered = buildAiCharacterCard({ state, target: 1, visibility: "player" });
    expect(filtered).not.toBe(original);
    expect(filtered.core_traits).toEqual([]);
    expect(filtered.intro).toEqual([]);
    expect(filtered.identity).toEqual({ species: "", group: "" });
    expect(characterCardStyleExamples(filtered)).toEqual([]);
    for (const gradient of Object.values(filtered.relationship_gradients)) expect(gradient).toEqual({ attitude: "", boundaries: "", behaviors: [] });
    const completion = buildAiKojoCompletion({ requestId: "fields:test", historyEntryId: "history:fields", beforeState: state, afterState: state,
      target: 1, commandNo: 300, events: [], routeStatus: "not-authored", settings: useAiStore.getState().settings });
    const transmitted = JSON.parse(completion.user.slice(completion.user.indexOf("{"))).character_card;
    expect(transmitted.core_traits).toEqual(["玩家追加特质"]);
    expect(transmitted.voice.tone).toBe("玩家指定语气");
    expect(transmitted.user_overrides).toEqual({ lore: "玩家追加设定", style_guide: "玩家追加口吻" });
    expect(buildAiCharacterCard({ state, target: 2, visibility: "player" }).core_traits).toEqual([]);
    useAiStore.getState().updateSettings({ presetCardDisabledFields: {} });
    expect(buildAiCharacterCard({ state, target: 1, visibility: "player" }).core_traits).toEqual(original.core_traits);
  });
  it("also filters the semantic persona used by Ambient and L2, without hiding user lore", () => {
    const state = buildInitialState(1);
    useAiStore.getState().updateCharacterProfile(1, { lore: "玩家专属补充" });
    const before = compileAiCharacterSemanticContext(state, 1);
    expect(before.lines.some(line => line.startsWith("核心人格："))).toBe(false);
    useAiStore.getState().updateSettings({ presetCardDisabledFields: { "1": PRESET_CARD_FIELDS.map(field => field.key) } });
    for (const visibility of ["player", "npc-public"] as const) {
      const context = compileAiCharacterSemanticContext(state, 1, visibility);
      expect(context.lines.join("\n")).not.toMatch(/核心人格：|说话方式：|当前关系下的行为边界：|应保留：|常用句尾：/);
      expect(context.referenceLines).toEqual([]);
    }
    expect(compileAiCharacterSemanticContext(state, 1).lines.join("\n")).toContain("玩家专属补充");
  });
  it("toggles individual relationship leaves without discarding the rest of that gradient", () => {
    const state = buildInitialState(1);
    const before = buildAiCharacterCard({ state, target: 1, visibility: "player", disabledPresetFields: [] });
    const after = buildAiCharacterCard({ state, target: 1, visibility: "player", disabledPresetFields: ["relationship_gradients.friendly.boundaries"] });
    expect(after.relationship_gradients.friendly!.boundaries).toBe("");
    expect(after.relationship_gradients.friendly!.attitude).toBe(before.relationship_gradients.friendly!.attitude);
    expect(after.relationship_gradients.friendly!.behaviors).toEqual(before.relationship_gradients.friendly!.behaviors);
    expect(DEFAULT_AI_SETTINGS.presetCardDisabledFields).toEqual({});
  });
  it("can disable untouched prefilled lore while preserving a player's edited text", () => {
    const state = buildInitialState(1);
    const original = buildAiCharacterCard({ state, target: 1, visibility: "player", disabledPresetFields: [] });
    expect(original.user_overrides.lore.length).toBeGreaterThan(0);
    useAiStore.getState().updateSettings({ presetCardDisabledFields: { "1": ["preset_lore"] } });
    expect(buildAiCharacterCard({ state, target: 1, visibility: "player" }).user_overrides.lore).toBe("");
    expect(compileAiCharacterSemanticContext(state, 1).lines.join("\n")).not.toContain(original.user_overrides.lore);
    const edited = `${original.user_overrides.lore}\n玩家追加的设定`;
    useAiStore.getState().updateCharacterProfile(1, { lore: edited });
    expect(buildAiCharacterCard({ state, target: 1, visibility: "player" }).user_overrides.lore).toBe(edited);
    expect(compileAiCharacterSemanticContext(state, 1).lines.join("\n")).toContain(edited);
  });
  it("previews disabled originals, saves checkboxes per character, and offers bulk restore", () => {
    const state = buildInitialState(1);
    const { rerender } = render(<PresetCardFields state={state} charaNum={1} />);
    const tone = screen.getByTestId("preset-field-voice.tone") as HTMLInputElement;
    expect(tone.checked).toBe(true);
    for (const field of DEFAULT_DISABLED_PRESET_CARD_FIELDS) {
      expect((screen.getByTestId(`preset-field-${field}`) as HTMLInputElement).checked).toBe(false);
    }
    fireEvent.click(tone);
    expect(tone.checked).toBe(false);
    expect(useAiStore.getState().settings.presetCardDisabledFields?.["1"]).toEqual(["core_traits", "interaction_habits", "voice.tone", "never_say", "emphasize", "avoid"]);
    expect(screen.getByTestId("ai-preset-fields").textContent).toContain(buildAiCharacterCard({ state, target: 1, visibility: "player", disabledPresetFields: [] }).voice.tone);
    rerender(<PresetCardFields state={state} charaNum={2} />);
    expect((screen.getByTestId("preset-field-voice.tone") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByText("全部停用"));
    expect(useAiStore.getState().settings.presetCardDisabledFields?.["2"]?.length).toBe(PRESET_CARD_FIELDS.length);
    fireEvent.click(screen.getByText("全部启用"));
    expect(useAiStore.getState().settings.presetCardDisabledFields?.["2"]).toEqual([]);
    expect(useAiStore.getState().settings.presetCardDisabledFields?.["1"]).toEqual(["core_traits", "interaction_habits", "voice.tone", "never_say", "emphasize", "avoid"]);
  });
});
