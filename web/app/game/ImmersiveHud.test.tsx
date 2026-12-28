// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ImmersiveHud from "./ImmersiveHud.js";
import { emptyCharaSlotState, seedNamedStats, seedRelationStats, type GameState } from "../../../modernization/runtime";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock";

function makeState(): GameState {
  const master = seedNamedStats(emptyCharaSlotState(), { 体力: 80, 气力: 60 });
  const target = seedRelationStats(emptyCharaSlotState(), { 好感度: 300, 信赖度: 200 });
  return {
    time: { tickValue: 30, dayIndex: 2, hourOfDay: 9 },
    master: { charaNum: 0, location: "神社:走廊", state: master },
    charas: { 1: { charaNum: 1, callName: "灵梦", location: "神社:走廊", state: target } },
    flagStore: {},
    money: 100,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("ImmersiveHud", () => {
  afterEach(cleanup);
  it("shows only day, place, vitals and the current target", () => {
    render(<ImmersiveHud state={makeState()} target={1} onOpenCharaInfo={vi.fn()} />);
    const hud = screen.getByTestId("immersive-hud");
    expect(hud).toHaveTextContent("第 3 天");
    expect(hud).toHaveTextContent("走廊");
    expect(hud).toHaveTextContent("灵梦");
    expect(hud).not.toHaveTextContent("熟悉");
    expect(screen.queryByTestId("immersive-hud-weather")).toBeNull();
    expect(screen.queryByTestId("immersive-time-stop")).toBeNull();
    expect(hud).not.toHaveTextContent("100");
  });

  it("opens the target detail from the compact chip", () => {
    const onOpen = vi.fn();
    render(<ImmersiveHud state={makeState()} target={1} onOpenCharaInfo={onOpen} />);
    fireEvent.click(screen.getByTestId("immersive-target-info"));
    expect(onOpen).toHaveBeenCalledWith(1);
  });
});
