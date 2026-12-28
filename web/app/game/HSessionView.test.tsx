// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import HSessionView, { type HSessionViewProps } from "./HSessionView.js";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, PALAM_ID, TCVAR_ID, TEQUIP_ID } from "../../../modernization/runtime/state/settlement.js";

afterEach(cleanup);

function props(): HSessionViewProps {
  const state = buildEmptyGameState();
  state.master.callName = "玩家";
  state.master.state.BASE[BASE_ID.体力] = 123;
  state.master.state.MAXBASE[BASE_ID.体力] = 1000;
  state.charas[1] = { charaNum: 1, callName: "对象", location: state.master.location, state: emptyCharaSlotState() };
  state.charas[1].state.BASE[BASE_ID.体力] = 456;
  state.charas[1].state.MAXBASE[BASE_ID.体力] = 1000;
  state.charas[1].state.PALAM[PALAM_ID.快Ｖ] = 200;
  state.charas[1].state.CFLAG[CFLAG_ID.好感度] = 678;
  return { state, session: { target: 1, mode: "h", startedAtTick: 0 }, closing: false,
    actions: [], filters: [], exitControls: [], onAction: vi.fn(), events: [], commandNo: null, reading: false };
}

describe("HSessionView player HUD", () => {
  it("styles the live speaker but keeps the review plain and fully visible", () => {
    render(<HSessionView {...props()} events={[{ kind: "DIALOGUE_LINE", charaNum: 1, timestamp: 0,
      text: "你真的决定了？", performance: { emotion: "紧张", beats: [["真的", "重读"]] } }]} />);
    const panel = screen.getByTestId("h-session-narrative");
    expect(panel.querySelector(".kojo-stress")?.textContent).toBe("真的");
    const text = panel.textContent;
    fireEvent.click(screen.getByTestId("h-review-toggle"));
    expect(panel.querySelector(".kojo-text")).toBeNull();
    expect(panel.textContent).toBe(text);
  });
  it("refreshes body prose separately from the transcript and removes it on exit", () => {
    const input = props();
    input.state.training = { ...input.session, startedDay: 0, lastTick: 0, lastCommandNo: 60, commandCount: 0, participants: [0, 1], recentCommands: [] };
    const event = { kind: "NARRATION" as const, timestamp: 1, text: "当前指令结果。" };
    const view = render(<HSessionView {...input} events={[event]} />);
    const body = screen.getByTestId("h-session-body-prose");
    expect(body.textContent).toContain("【上半身】");
    expect(body.textContent).toContain("【下半身】");
    expect(body.parentElement).toBe(screen.getByTestId("h-session-state-panel"));
    expect(within(body).queryByTestId("h-scene-v")).toBeNull();
    input.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理] = 0;
    input.state.charas[1]!.state.TEQUIP[TEQUIP_ID.体位] = 1;
    view.rerender(<HSessionView {...input} events={[event]} />);
    expect(screen.getByTestId("h-scene-v").textContent).toContain("正常位");
    expect(screen.getByTestId("h-scene-belly")).toBeDefined();
    expect(screen.getByTestId("h-session-narrative").textContent).toBe("当前指令结果。");
    view.rerender(<HSessionView {...input} closing events={[event]} />);
    expect(screen.queryByTestId("h-session-body-prose")).toBeNull();
    expect(screen.getByTestId("h-session-narrative").textContent).toBe("当前指令结果。");
  });
  it("keeps both participants' resources, relation and PALAM beside the scene", () => {
    const input = props();
    const view = render(<HSessionView {...input} />);
    const master = screen.getByTestId("h-master-stats");
    const target = screen.getByTestId("h-target-stats");
    expect(master.textContent).toContain("123/1000");
    expect(target.textContent).toContain("456/1000");
    expect(target.textContent).toContain("好感度 678");
    expect(target.textContent).toContain("情緒");
    for (const label of ["快C", "快V", "快A", "快B", "快M"]) expect(screen.getByLabelText("对象积攒与身体状态").textContent).toContain(label);
    expect(screen.getByTestId("h-session-scene")).toContainElement(screen.getByTestId("h-session-portrait"));
    expect(screen.getByTestId("h-session-scene")).not.toContainElement(target);
    input.state.charas[1]!.state.BASE[BASE_ID.体力] = 400;
    input.state.charas[1]!.state.TCVAR[TCVAR_ID.口服避孕薬] = 1;
    view.rerender(<HSessionView {...input} />);
    expect(target.textContent).toContain("400/1000");
    expect(target.textContent).toContain("避孕药：已服用");
  });

  it("updates the live stream tail without copying earlier partial text", () => {
    const input = props();
    const old = { kind: "NARRATION" as const, timestamp: 1, text: "先前结果。" };
    const partial = { kind: "DIALOGUE_LINE" as const, timestamp: 2, charaNum: 1, text: "新的" };
    const view = render(<HSessionView {...input} reading events={[old, partial]} />);
    view.rerender(<HSessionView {...input} events={[old, { ...partial, text: "新的完整回应。" }]} />);
    const panel = screen.getByTestId("h-session-narrative");
    expect(within(panel).getAllByTestId("h-session-event")).toHaveLength(2);
    expect(panel.textContent).toBe("先前结果。对象「新的完整回应。」");
    expect(panel.querySelector(".scene-dialogue__name")).toHaveTextContent("对象");
  });

  it("keeps choices accessible outside the transcript and resumes the scene on selection", () => {
    const input = props();
    const pick = vi.fn();
    const events = Array.from({ length: 50 }, (_, timestamp) => ({
      kind: "NARRATION" as const, text: `片段${timestamp}`, timestamp,
    }));
    render(<HSessionView {...input} events={events} choices={[{ label: "坐下" }, { label: "离开" }]}
      onPickChoice={pick} actions={[{ commandNo: 300, label: "会话", usable: true }]}
      exitControls={[{ commandNo: 999, label: "结束", detail: "返回" }]} />);
    fireEvent.click(screen.getByTestId("h-review-toggle"));
    const transcript = screen.getByTestId("h-session-narrative");
    expect(within(transcript).getAllByTestId("h-session-event")).toHaveLength(50);
    expect(screen.getByTestId("h-session-scene")).toHaveAttribute("data-review", "true");
    const choices = screen.getByRole("group", { name: "口上选项" });
    expect(transcript).not.toContainElement(choices);
    expect(screen.getByTestId("h-exit-999")).toBeDisabled();
    expect(screen.getByTestId("action-button")).toBeDisabled();
    fireEvent.click(within(choices).getByText("[离开]"));
    expect(pick).toHaveBeenCalledWith(1);
    expect(screen.getByTestId("h-session-scene")).toHaveAttribute("data-review", "false");
  });

  it("keeps disabled kojo answers visible and preserves the index of the next enabled answer", () => {
    const pick = vi.fn();
    render(<HSessionView {...props()} choices={[{ label: "坐下", disabled: true }, { label: "离开" }]} onPickChoice={pick} />);
    const blocked = screen.getByText("[坐下]");
    expect(blocked).toBeDisabled();
    fireEvent.click(blocked);
    expect(pick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("[离开]"));
    expect(pick).toHaveBeenCalledTimes(1);
    expect(pick).toHaveBeenCalledWith(1);
  });

  it("brings a new decision into view without preventing a look at stats before answering", () => {
    const input = props();
    const view = render(<HSessionView {...input} />);
    const tabs = within(screen.getByRole("group", { name: "会话面板" }));
    fireEvent.click(tabs.getByText("人物"));
    const root = screen.getByTestId("h-session-view");
    expect(root).toHaveAttribute("data-panel", "stats");
    view.rerender(<HSessionView {...input} choices={[{ label: "继续" }]} />);
    expect(root).toHaveAttribute("data-panel", "scene");
    fireEvent.click(tabs.getByText("状态"));
    expect(root).toHaveAttribute("data-panel", "status");
    fireEvent.click(tabs.getByText("场景 · 待选"));
    expect(root).toHaveAttribute("data-panel", "scene");
  });

  it("shows explicit command failures but hides numeric settlement bookkeeping", () => {
    const input = props();
    render(<HSessionView {...input} events={[
      { kind: "STATUS_MESSAGE", timestamp: 1, source: "system", text: "好感度 +5" },
      { kind: "STATUS_MESSAGE", timestamp: 2, source: "system", text: "体力不足。", presentation: "command-feedback" },
    ]} />);
    const panel = screen.getByTestId("h-session-narrative");
    expect(panel.textContent).toContain("体力不足。");
    expect(panel.textContent).not.toContain("好感度 +5");
  });

  it("keeps AI settings accessible during streaming and after session exit", () => {
    const input = props();
    const onOpenAiSettings = vi.fn();
    const onClose = vi.fn();
    const view = render(<HSessionView {...input} reading onOpenAiSettings={onOpenAiSettings} />);
    fireEvent.click(screen.getByTestId("h-ai-settings"));
    expect(onOpenAiSettings).toHaveBeenCalledOnce();
    view.rerender(<HSessionView {...input} closing onOpenAiSettings={onOpenAiSettings} onClose={onClose} />);
    fireEvent.click(screen.getByTestId("h-session-close"));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
