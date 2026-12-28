// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FishCatchResult, FishingSettlement } from "../../../modernization/runtime/state/index.js";
import FishingGameScreen, { FishingCatchIdentity, fishingCatchPresentation } from "./FishingGameScreen.js";

afterEach(cleanup);

// Store bindings the fishing screen reads. `finishFishing`/`commit` are
// no-ops here; we only exercise the render path.
vi.mock("../state/game-state-store.js", () => ({
  useGameStateStore: () => ({
    finishFishingAction: () => {},
    commitFishingSettlementAction: () => {},
  }),
}));
vi.mock("../state/scene-store.js", () => ({
  useSceneStore: () => ({ setScreen: () => {} }),
}));

function settledGameState(overrides: { settlementKojo: { charaNum: number; text: string }[] }) {
  const settlement: FishingSettlement = {
    outcome: "landed",
    spotName: "霧之湖",
    catch: { itemId: 707, name: "鲫鱼", isLegendary: false, rank: 30, sizeCm: 22 },
    settlementKojo: overrides.settlementKojo,
    finishedAtTick: 0,
  };
  return {
    time: { tickValue: 0 },
    master: { location: "霧之湖", state: { CFLAG: {}, BASE: {}, EXP: {}, ABL: {}, TALENT: {} } },
    charas: { 1: { callName: "琪露诺" } },
    fishingSettlement: settlement,
    fishingGame: null,
  };
}

describe("FishingGameScreen settlement card", () => {
  beforeEach(() => {
    // Fake timers so the kojo reveal animation effect does not loop forever.
    vi.useFakeTimers();
  });

  it("renders the settled kojo branch on the in-scene result card, not the background", () => {
    const state = settledGameState({
      settlementKojo: [{ charaNum: 1, text: "「今天的水温正好，一定能钓到大的！」" }],
    });
    render(<FishingGameScreen state={state as never} />);

    // The screen still renders because `fishingSettlement` is present even
    // though `fishingGame` is null (the store settled it on dismiss).
    expect(screen.getByTestId("fishing-game")).toBeTruthy();
    // Catch identity comes from the retained session.
    expect(screen.getByText("鲫鱼")).toBeTruthy();
    // First terminal click reveals the kojo branch (click-to-reveal pacing).
    fireEvent.click(screen.getByTestId("fishing-game"));
    // Kojo branch is shown on the terminal card (speaker name + line).
    expect(screen.getByText(/琪露诺/)).toBeTruthy();
    expect(screen.getByText(/今天的水温正好/)).toBeTruthy();
  });
});

function catchResult(overrides: Partial<FishCatchResult>): FishCatchResult {
  return { itemId: 610, name: "木材", isLegendary: false, rank: 0, ...overrides };
}

describe("fishing catch presentation", () => {
  it("renders a wood catch as debris instead of a fish", () => {
    render(<FishingCatchIdentity result={catchResult({})} />);

    expect(screen.getByText("◇漂流杂物◇")).toBeTruthy();
    expect(screen.getByRole("img", { name: "木材" })).toHaveAttribute("data-catch-kind", "wood");
    expect(screen.queryByText("◇普通的鱼◇")).toBeNull();
  });

  it.each([
    [706, "青蛙", "creature", "◇水边生物◇"],
    [131, "守矢之守札", "talisman", "◇意外钓获◇"],
    [609, "冰之鳞", "material", "◆珍稀素材◆"],
    [643, "龙涎香", "material", "◆珍稀素材◆"],
    [606, "龙之爪", "material", "◆珍稀素材◆"],
    [21, "跳蛋", "curio", "◇奇怪的道具◇"],
  ])("classifies item %i (%s) as %s", (itemId, name, kind, label) => {
    const presentation = fishingCatchPresentation(catchResult({ itemId, name }));
    expect(presentation.kind).toBe(kind);
    expect(presentation.label).toBe(label);
  });

  it("keeps legacy fish sessions recognizable from their inventory item id", () => {
    render(<FishingCatchIdentity result={catchResult({ itemId: 708, name: "鲑鱼", rank: 70, sizeCm: 82 })} />);

    expect(screen.getByText("☆好吃的鱼☆")).toBeTruthy();
    expect(screen.getByRole("img", { name: "鱼" })).toHaveAttribute("data-catch-kind", "fish");
  });
});

it.each(["escaped", "snapped"] as const)("retains the partner response on %s without a catch award", outcome => {
  const state = settledGameState({ settlementKojo: [{ charaNum: 1, text: "下一竿试试看。" }] });
  state.fishingSettlement.outcome = outcome;
  render(<FishingGameScreen state={state as never} />);
  fireEvent.click(screen.getByTestId("fishing-game"));
  expect(screen.getByText(/下一竿试试看/)).toBeTruthy();
  expect(screen.queryByTestId("fishing-catch-visual")).toBeNull();
});
