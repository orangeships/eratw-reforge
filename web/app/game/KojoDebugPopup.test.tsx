// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ABL_ID } from "../../../modernization/runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import KojoDebugPopup from "./KojoDebugPopup.js";

afterEach(cleanup);

beforeEach(() => {
  const state = buildInitialState(0);
  state.charas[1] = {
    charaNum: 1,
    callName: "灵梦",
    location: state.master.location,
    state: emptyCharaSlotState(),
  };
  useGameStateStore.setState({ state });
});

describe("KojoDebugPopup", () => {
  it("edits a whitelisted master ability without changing the selected NPC", () => {
    render(<KojoDebugPopup onClose={() => {}} />);
    const input = screen.getByTestId(`kojo-debug-master-ability-${ABL_ID.教養}`) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "4" } });

    expect(useGameStateStore.getState().state?.master.state.ABL[ABL_ID.教養]).toBe(4);
    expect(useGameStateStore.getState().state?.charas[1]?.state.ABL[ABL_ID.教養] ?? 0).toBe(0);
    expect(input.value).toBe("4");
  });

  it("renders all six master-only daily abilities and gathering level", () => {
    render(<KojoDebugPopup onClose={() => {}} />);
    expect(screen.getByTestId("kojo-debug-master-abilities")).toHaveTextContent(
      "清扫技能话术技能战斗能力教养料理技能音乐技能采集Lv",
    );
  });
});
