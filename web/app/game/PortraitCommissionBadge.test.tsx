// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import PortraitCommissionBadge from "./PortraitCommissionBadge.js";
import {
  COMMISSION_PROGRESS,
  commissionStatus,
  setNewCommission,
} from "../../../modernization/runtime/state/commission.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import {
  emptyCharaSlotState,
} from "../../../modernization/runtime/state/game-state.js";
import { COMMISSION_DEFS } from "../../../modernization/runtime/state/commission.js";
import { buildSeededGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";

function addChara(state: GameState, charaNum: number): void {
  state.charas[charaNum] = {
    charaNum,
    callName: `角色${charaNum}`,
    location: "神社:居間",
    homeLocation: "神社:居間",
    state: emptyCharaSlotState(),
  };
}

afterEach(cleanup);

describe("PortraitCommissionBadge", () => {
  it("renders null when the chara has no commission state", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const { container } = render(
      <PortraitCommissionBadge state={state} charaNum={1} onClick={() => {}} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders green badge when status is Offered", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    render(<PortraitCommissionBadge state={state} charaNum={1} onClick={() => {}} />);
    const badge = screen.getByTestId("portrait-commission-badge");
    expect(badge.getAttribute("data-tone")).toBe("green");
  });

  it("renders blue badge when status is Active", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    expect(commissionStatus(state, 1)).toBe(0);
    state.charas[1]!.state.CFLAG[403] = COMMISSION_PROGRESS.Active;
    render(<PortraitCommissionBadge state={state} charaNum={1} onClick={() => {}} />);
    expect(screen.getByTestId("portrait-commission-badge").getAttribute("data-tone")).toBe("blue");
  });

  it("renders yellow badge for Completed / Failed / Expired / MissedReport", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    for (const progress of [
      COMMISSION_PROGRESS.Completed,
      COMMISSION_PROGRESS.Failed,
      COMMISSION_PROGRESS.Expired,
      COMMISSION_PROGRESS.MissedReport,
    ]) {
      state.charas[1]!.state.CFLAG[403] = progress;
      const { unmount } = render(
        <PortraitCommissionBadge state={state} charaNum={1} onClick={() => {}} />,
      );
      expect(screen.getByTestId("portrait-commission-badge").getAttribute("data-tone")).toBe(
        "yellow",
      );
      unmount();
    }
  });

  it("does not render when status is an Ended* state (waiting for next-day cleanup)", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    state.charas[1]!.state.CFLAG[403] = COMMISSION_PROGRESS.EndedSuccess;
    const { container } = render(
      <PortraitCommissionBadge state={state} charaNum={1} onClick={() => {}} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("click invokes onClick with the charaNum", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    state.charas[1]!.state.CFLAG[403] = COMMISSION_PROGRESS.Offered;
    const onClick = vi.fn();
    render(<PortraitCommissionBadge state={state} charaNum={1} onClick={onClick} />);
    fireEvent.click(screen.getByTestId("portrait-commission-badge"));
    expect(onClick).toHaveBeenCalledWith(1);
  });
});