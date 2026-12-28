// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import CommissionPopup from "./CommissionPopup.js";
import {
  COMMISSION_PROGRESS,
  COMMISSION_DEFS,
  setNewCommission,
  acceptCommission,
  setCommissionProgress,
} from "../../../modernization/runtime/state/commission.js";
import { applyIntent } from "../../../modernization/runtime/intent/apply-intent.js";
import type {
  GameState,
} from "../../../modernization/runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { buildSeededGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import type { AgentIntent, IssueCommandIntent } from "../../../modernization/schemas/types.js";
import { LETTER_MATERIAL_POOL } from "../../../modernization/runtime/state/commission-materials.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { scheduleBanquet } from "../../../modernization/runtime/world/banquet.js";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { pickOneAnswer } from "../../../modernization/runtime/command/prompt.js";
import { addItem, itemCount } from "../../../modernization/runtime/state/items.js";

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

describe("CommissionPopup", () => {
  it("renders an empty popup when the chara has no commission state", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const onClose = vi.fn();
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={() => {}} onClose={onClose} />,
    );
    expect(screen.getByTestId("commission-popup")).toBeTruthy();
    expect(screen.queryByTestId("commission-popup-primary-accept")).toBeNull();
  });

  it("Offered: shows 接受 + 拒绝 buttons", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={() => {}} onClose={() => {}} />,
    );
    expect(screen.getByTestId("commission-popup-primary-accept").textContent).toContain("接受");
    expect(screen.getByTestId("commission-popup-secondary-decline").textContent).toContain("拒绝");
  });

  it("Active (no active slot): shows 确认 + 破弃", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 1);
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={() => {}} onClose={() => {}} />,
    );
    expect(screen.getByTestId("commission-popup-primary-confirm").textContent).toContain("确认");
    expect(screen.getByTestId("commission-popup-secondary-abandon").textContent).toContain("破弃");
  });

  it("offers 带出去 for an accepted cooking commission before reaching a kitchen", () => {
    const state = buildSeededGameState();
    state.master.location = "神社:居间";
    addChara(state, 1);
    state.charas[1]!.location = state.master.location;
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 400;
    const def = COMMISSION_DEFS.find((d) => d.localId === 4 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 1);
    const onIntent = vi.fn();
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={onIntent} onClose={() => {}} />,
    );
    fireEvent.click(screen.getByTestId("commission-popup-primary-take-along"));
    expect((onIntent.mock.calls[0]![0] as IssueCommandIntent).commandNo).toBe(351);
  });

  it("offers 带出去 for the 特训 commission even with zero 態度 (问题4)", () => {
    const state = buildSeededGameState();
    state.master.location = "神社:居间";
    addChara(state, 1);
    state.charas[1]!.location = state.master.location;
    // No 好感度/態度 seeding: upstream COMF351:298 lets the commission branch
    // pass independently of 態度 (CAN_IRAI_CHARA_GO_TOGATHER).
    const def = COMMISSION_DEFS.find((d) => d.localId === 5 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 1);
    const onIntent = vi.fn();
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={onIntent} onClose={() => {}} />,
    );
    expect(screen.getByTestId("commission-popup-primary-take-along").textContent).toContain("带出去");
    fireEvent.click(screen.getByTestId("commission-popup-primary-take-along"));
    expect((onIntent.mock.calls[0]![0] as IssueCommandIntent).commandNo).toBe(351);
  });

  it("does not offer 带出去 for commissions without the 依頼人連れ出し可能 slot (问题4)", () => {
    const state = buildSeededGameState();
    state.master.location = "神社:居间";
    addChara(state, 1);
    state.charas[1]!.location = state.master.location;
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 1);
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={() => {}} onClose={() => {}} />,
    );
    expect(screen.queryByTestId("commission-popup-primary-take-along")).toBeNull();
    expect(screen.getByTestId("commission-popup-primary-confirm").textContent).toContain("确认");
  });

  it("Active with active executable slot: shows 执行委托 + 破弃", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    // Use a 'work' task type that resolves cleanly without item/location deps.
    const def = COMMISSION_DEFS.find((d) => d.localId === 3 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 1);
    // Seed ABILITY: 親密 and TALENT: 幼稚 so this chara can play.
    state.charas[1]!.state.TALENT[100] = 1; // TALENT_ID.幼稚
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={() => {}} onClose={() => {}} />,
    );
    expect(screen.getByTestId("commission-popup-primary-execute").textContent).toContain("执行");
  });

  it("Completed: shows 报告 only", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    state.charas[1]!.state.CFLAG[CFLAG_ID.依頼状況] = COMMISSION_PROGRESS.Completed;
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={() => {}} onClose={() => {}} />,
    );
    expect(screen.getByTestId("commission-popup-primary-report").textContent).toContain("报告");
    expect((screen.getByTestId("commission-popup-primary-report") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("没有可以报告的委托。")).toBeTruthy();
    expect(screen.queryByTestId(/commission-popup-secondary/)).toBeNull();
  });

  it("does not offer an actionable report when the client cannot respond", () => {
    const state = buildSeededGameState();
    state.master.location = "神社:居間";
    addChara(state, 1);
    addChara(state, 2);
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const def = COMMISSION_DEFS.find((entry) => entry.localId === 8 && entry.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 1)!;
    setCommissionProgress(state, 1, COMMISSION_PROGRESS.Completed, slot.iraiId);
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const onIntent = vi.fn();
    render(<CommissionPopup state={state} charaNum={1} onIntent={onIntent} onClose={() => {}} />);
    const button = screen.getByTestId("commission-popup-primary-report") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onIntent).not.toHaveBeenCalled();
  });

  it("reports a delivered letter once and hands presentation to the committed dialogue", () => {
    const state = buildSeededGameState();
    state.master.location = "神社:居間";
    addChara(state, 1);
    addChara(state, 2);
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const def = COMMISSION_DEFS.find((entry) => entry.localId === 8 && entry.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 1)!;
    setCommissionProgress(state, 1, COMMISSION_PROGRESS.Completed, slot.iraiId);
    let committed: ReturnType<typeof applyIntent> | null = null;
    const onIntent = vi.fn((intent: AgentIntent) => { committed = applyIntent(state, intent); });
    const onClose = vi.fn();
    render(<CommissionPopup state={state} charaNum={1} onIntent={onIntent} onClose={onClose} />);
    fireEvent.click(screen.getByTestId("commission-popup-primary-report"));
    expect(onIntent).toHaveBeenCalledTimes(1);
    expect((onIntent.mock.calls[0]![0] as IssueCommandIntent).commandNo).toBe(366);
    const committedMaterials = committed!.appended
      .map((event) => event.kind === "NARRATION" && event.text.startsWith("获得了") ? event.text : null)
      .filter((text): text is string => text !== null);
    expect(committedMaterials).toHaveLength(4);
    expect(LETTER_MATERIAL_POOL.reduce((sum, { id }) => sum + itemCount(committed!.state, id), 0)).toBe(4);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("commission-popup-done")).toBeNull();
  });

  it("clicking 接受 forwards the command to its authoritative dialogue session", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const onIntent = vi.fn();
    const onClose = vi.fn();
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={onIntent} onClose={onClose} />,
    );
    fireEvent.click(screen.getByTestId("commission-popup-primary-accept"));
    expect(onIntent).toHaveBeenCalledTimes(1);
    const intent = onIntent.mock.calls[0]![0] as IssueCommandIntent;
    expect(intent.kind).toBe("ISSUE_COMMAND");
    expect(intent.commandNo).toBe(366);
    expect(intent.target).toBe(1);
    expect(intent.promptAnswer?.kind).toBe("pick_one");
    expect((intent.promptAnswer as { value?: string }).value).toBe("accept");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("commission-popup-done")).toBeNull();
  });

  it("reopens as an active commission after accepting, never as a second accept", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.localId === 3 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    state.charas[1]!.state.TALENT[100] = 1;
    let acceptedIntent: IssueCommandIntent | null = null;
    const view = render(
      <CommissionPopup
        state={state}
        charaNum={1}
        onIntent={(intent) => { acceptedIntent = intent as IssueCommandIntent; }}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByTestId("commission-popup-primary-accept"));
    expect(acceptedIntent).not.toBeNull();
    const accepted = applyIntent(state, acceptedIntent!);
    expect(accepted.state.charas[1]!.state.CFLAG[CFLAG_ID.依頼状況]).toBe(COMMISSION_PROGRESS.Active);
    expect(accepted.state.commissions?.slots).toHaveLength(1);

    view.unmount();
    render(
      <CommissionPopup state={accepted.state} charaNum={1} onIntent={() => {}} onClose={() => {}} />,
    );
    expect(screen.queryByTestId("commission-popup-primary-accept")).toBeNull();
    expect(screen.getByTestId("commission-popup-primary-execute").textContent).toContain("执行");
  });

  it("a successful action closes the popup immediately", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const onClose = vi.fn();
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={() => {}} onClose={onClose} />,
    );
    fireEvent.click(screen.getByTestId("commission-popup-primary-accept"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("clicking the backdrop closes the popup", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const onClose = vi.fn();
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={() => {}} onClose={onClose} />,
    );
    const scrim = screen.getByTestId("commission-popup");
    fireEvent.click(scrim, { target: scrim });
    expect(onClose).toHaveBeenCalled();
  });

  it("shows detail lines from describeCommission", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={() => {}} onClose={() => {}} />,
    );
    const detail = screen.getByTestId("commission-popup-detail");
    expect(detail.textContent).toContain("缺柴火了");
  });

  it("routes the banquet delivery through the store picker and settles only after confirmation", () => {
    const base = buildSeededGameState();
    addChara(base, 1);
    Object.assign(base.time, { dayIndex: 5, season: 1, date: 1, tickValue: 5 * 1440 + 480 });
    const { state } = scheduleBanquet(base, createRng(1));
    const def = COMMISSION_DEFS.find((d) => d.clientId === 1 && d.localId === 103)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 1);
    addItem(state, 561, 12);
    const previous = useGameStateStore.getState();
    try {
      useGameStateStore.setState({ state, pendingPrompt: null });
      const issue = useGameStateStore.getState().applyIntentAction;
      render(<CommissionPopup state={state} charaNum={1} onIntent={issue} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId("commission-popup-primary-execute"));
      expect(useGameStateStore.getState().pendingPrompt?.spec.options[0]?.label).toContain("蜂蜜酒");
      useGameStateStore.getState().cancelPrompt();
      expect(itemCount(useGameStateStore.getState().state!, 561)).toBe(12);
      fireEvent.click(screen.getByTestId("commission-popup-primary-execute"));
      useGameStateStore.getState().resolvePromptAnswer(pickOneAnswer(561));
      expect(useGameStateStore.getState().pendingPrompt).toBeNull();
      expect(itemCount(useGameStateStore.getState().state!, 561)).toBe(2);
      expect(useGameStateStore.getState().state!.commissions?.slots).toHaveLength(0);
    } finally {
      useGameStateStore.setState(previous, true);
    }
  });

  it("Active + execute issues a 367 intent (no promptAnswer needed)", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.localId === 3 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 1);
    state.charas[1]!.state.TALENT[100] = 1;
    const onIntent = vi.fn();
    const onClose = vi.fn();
    render(
      <CommissionPopup state={state} charaNum={1} onIntent={onIntent} onClose={onClose} />,
    );
    fireEvent.click(screen.getByTestId("commission-popup-primary-execute"));
    const intent = onIntent.mock.calls[0]![0] as IssueCommandIntent;
    expect(intent.commandNo).toBe(367);
    expect(intent.promptAnswer).toBeUndefined();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("commission-popup-done")).toBeNull();
  });
});
