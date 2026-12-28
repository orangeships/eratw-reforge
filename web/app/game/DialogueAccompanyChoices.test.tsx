// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import DialogueAccompanyChoices from "./DialogueAccompanyChoices.js";
import GameClient from "./GameClient.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { useSceneStore } from "../state/scene-store.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "../ai/store.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { acceptDialogueActionProposal, prepareDialogueActionInput } from "../../../modernization/runtime/ai-state/dialogue-action.js";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); useGameStateStore.getState().reset(); useAiStore.getState().updateSettings({ ...DEFAULT_AI_SETTINGS }); });
function fixture(action: "invite-accompany" | "allow-accompany" = "invite-accompany") {
  const s = buildInitialState(1); s.time.tickValue = 600; s.time.hourOfDay = 10;
  s.sleepSession = null;
  s.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  s.charas[1]!.location = s.master.location; s.charas[1]!.state.CFLAG = {}; s.master.state.CFLAG[CFLAG_ID.约会中] = 0;
  const i = prepareDialogueActionInput(s, 1, "invite", "", "和我一起出门吧")!;
  expect(acceptDialogueActionProposal(s, i, { action, evidence: i.characterText })).toBe("accepted");
  return s;
}
describe("dialogue accompaniment choices", () => {
  it("shows only natural player responses and sends the exact invitation identity", () => {
    const onRespond = vi.fn(() => true);
    render(<DialogueAccompanyChoices state={fixture()} target={1} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole("button", { name: "[一起走吧]" }));
    expect(onRespond).toHaveBeenCalledWith(1, "invite", "accept");
    fireEvent.click(screen.getByRole("button", { name: "[这次不了]" }));
    expect(onRespond).toHaveBeenLastCalledWith(1, "invite", "reject");
    expect(document.body.textContent).not.toMatch(/AI|Jev|许可|判断|30/);
  });
  it.each(["pending", "expired", "other-target"])("does not offer an unsafe response when %s", mode => {
    const state = fixture(); if (mode === "expired") state.time.tickValue += 30;
    render(<DialogueAccompanyChoices state={state} target={mode === "other-target" ? 2 : 1} pending={mode === "pending"} onRespond={() => true} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("offers cancellation of an accepted promise without a permission notification", () => {
    const onRespond = vi.fn(() => true);
    render(<DialogueAccompanyChoices state={fixture("allow-accompany")} target={1} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole("button", { name: "[取消同行约定]" }));
    expect(onRespond).toHaveBeenCalledWith(1, "invite", "cancel");
    expect(document.body.textContent).not.toMatch(/已授予|分钟|AI|Jev/);
  });
  it("integrates a native invitation and player acceptance", () => {
    vi.useFakeTimers();
    vi.stubGlobal("scrollTo", vi.fn());
    const state = fixture();
    useAiStore.getState().updateSettings({ ...DEFAULT_AI_SETTINGS, enabled: true, dialogueActionsEnabled: true });
    useGameStateStore.setState({ state });
    useSceneStore.setState({ screen: "mainGame", interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
    render(<GameClient state={state} onIntent={() => {}} />);
    const choices = screen.getByTestId("dialogue-accompany-choices");
    expect(choices.textContent).not.toMatch(/AI|Jev|许可|判断/);
    fireEvent.click(screen.getByRole("button", { name: "[一起走吧]" }));
    expect(useGameStateStore.getState().state!.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBeGreaterThan(0);
  });
});
