// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { bugMatchInput, previewBugDuel } from "../../../modernization/runtime/command/handlers/mushi-battle-483.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { ITEM_ID } from "../../../modernization/runtime/state/items.js";
import { BASE_ID } from "../../../modernization/runtime/state/settlement.js";
import { buildSeededGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { BugDuel } from "./BugDuel.js";

function ready() {
  const state = buildSeededGameState();
  state.time.season = 1;
  state.time.tickValue = 1;
  state.master.callName = "阿求";
  state.master.location = "神社:境内";
  state.items = { [ITEM_ID.昆虫採集套装]: 1 };
  state.bugCage = [{ id: "caught", bugNum: 88, rank: 20, gType: false, xType: false, caughtDay: 0,
    location: state.master.location }];
  for (const id of [1, 2, 3, 4]) {
    state.charas[id] = { charaNum: id, callName: id === 1 ? "灵梦" : "来客" + id,
      location: state.master.location, state: emptyCharaSlotState() };
  }
  for (const slot of [state.master, ...Object.values(state.charas)]) {
    slot.state.BASE[BASE_ID.体力] = slot.state.BASE[BASE_ID.気力] = 500;
  }
  return state;
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });

it("keeps the team slots visible and requires an explicit removal before replacing a rival", () => {
  const state = ready();
  const partner = "非常长的角色名称".repeat(8);
  state.charas[1]!.callName = partner;
  const onPick = vi.fn();
  render(<BugDuel state={state} target={1} onPick={onPick} />);
  fireEvent.click(button("团队战"));
  expect(screen.getByText((_, node) => node?.tagName === "SMALL" &&
    !!node.textContent?.startsWith("P3 同伴 · " + partner))).toBeVisible();
  expect(button(/P2 来客2/)).toHaveAttribute("aria-pressed", "true");
  expect(button(/P4 来客3/)).toHaveAttribute("aria-pressed", "true");
  expect(button("来客4")).toBeDisabled();
  fireEvent.click(button("来客4"));
  fireEvent.click(button(/P2 来客2/));
  expect(screen.getByText("还需选择 1 位对手")).toBeVisible();
  expect(button("出战")).toBeDisabled();
  expect(button(/快速斗虫/)).toBeDisabled();
  fireEvent.click(button("来客4"));
  fireEvent.click(button("团队战"));
  expect(button(/P2 来客3/)).toHaveAttribute("aria-pressed", "true");
  expect(button(/P4 来客4/)).toHaveAttribute("aria-pressed", "true");
  const quick = button(/快速斗虫/);
  fireEvent.click(quick);
  fireEvent.click(quick);
  expect(onPick).toHaveBeenCalledTimes(1);
  expect(onPick).toHaveBeenCalledWith(bugMatchInput({ mode: "team", guests: [3, 4] }));
});

it("changes the role of the initial NPC when switching from teams to a free-for-all", () => {
  const onPick = vi.fn();
  render(<BugDuel state={ready()} target={1} onPick={onPick} />);
  fireEvent.click(button("团队战"));
  fireEvent.click(button(/P2 来客2/));
  fireEvent.click(button("大乱斗"));
  expect(screen.getByText(/P2 对手 · 灵梦/)).toBeVisible();
  expect(button(/P3 来客3/)).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText(/P3 同伴/)).toBeNull();
  fireEvent.click(button("出战"));
  fireEvent.click(button("快速结算"));
  expect(onPick).toHaveBeenCalledWith(bugMatchInput({ mode: "royale", guests: [3] }, ["caught"]));
});

it("supports keyboard cancellation in training without submitting a selection or leaking focus", () => {
  const state = ready();
  const before = structuredClone(state);
  const onPick = vi.fn(), onCancel = vi.fn();
  const opener = document.body.appendChild(document.createElement("button"));
  opener.focus();
  try {
    const { unmount } = render(<BugDuel state={state} target={0} training onPick={onPick} onCancel={onCancel} />);
    const dialog = screen.getByRole("dialog", { name: "斗虫擂台" });
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(button(/快速斗虫/)).toHaveFocus();
    fireEvent.keyDown(button(/快速斗虫/), { key: "Tab" });
    expect(button("取消")).toHaveFocus();
    fireEvent.click(button(/天野川流星/));
    fireEvent.keyDown(button(/天野川流星/), { key: "Escape" });
    fireEvent.click(button("取消"));
    fireEvent.click(button(/快速斗虫/));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
    expect(state).toEqual(before);
    unmount();
    expect(opener).toHaveFocus();
  } finally {
    opener.remove();
  }
});

it("locks cancellation once play starts and submits only the accepted training order", () => {
  const state = ready();
  const onPick = vi.fn(), onCancel = vi.fn();
  render(<BugDuel state={state} target={0} training onPick={onPick} onCancel={onCancel} />);
  fireEvent.click(button(/训练师2号/));
  fireEvent.click(button("出战"));
  expect(screen.getByRole("region", { name: "回合指挥" })).toHaveFocus();
  expect(screen.getByText("30 分钟")).toBeVisible();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onCancel).not.toHaveBeenCalled();
  const guard = button(/蓄力 ×/);
  fireEvent.click(guard);
  fireEvent.click(guard);
  expect(screen.getByRole("status")).toHaveTextContent("蓄力防守");
  const finish = button("快速结算");
  fireEvent.click(finish);
  fireEvent.click(finish);
  expect(onPick).toHaveBeenCalledTimes(1);
  expect(onPick).toHaveBeenCalledWith(bugMatchInput({ mode: "trainer", trainer: 1 }, ["caught"], ["guard"]));
});

it("does not queue an automatic attack after the player stops automatic control", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  const onPick = vi.fn();
  render(<BugDuel state={ready()} target={1} onPick={onPick} />);
  fireEvent.click(button("出战"));
  fireEvent.click(button("自动"));
  expect(button(/普通攻击/)).toBeDisabled();
  fireEvent.click(button("停止自动"));
  act(() => { vi.advanceTimersByTime(400); });
  expect(button(/普通攻击/)).toBeEnabled();
  expect(button("跳过演出")).toBeDisabled();
  fireEvent.click(button("快速结算"));
  expect(onPick).toHaveBeenCalledWith(bugMatchInput({ mode: "duel" }, ["caught"]));
});

it("allows exit without an invalid submission if a selected opponent disappears", () => {
  const state = ready();
  const onCancel = vi.fn(), onPick = vi.fn();
  const props = { target: 1, onPick, onCancel };
  const { rerender } = render(<BugDuel {...props} state={state} />);
  fireEvent.click(button("团队战"));
  fireEvent.click(button("出战"));
  const updated = structuredClone(state);
  delete updated.charas[2];
  rerender(<BugDuel {...props} state={updated} />);
  expect(screen.queryByRole("button", { name: "快速结算" })).toBeNull();
  fireEvent.click(button("退出对战"));
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onPick).not.toHaveBeenCalled();
});

it("follows the surviving teammate's rounds without inventing orders after P1 drops out", () => {
  vi.useFakeTimers({ toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  const state = ready();
  const onPick = vi.fn();
  render(<BugDuel state={state} target={1} onPick={onPick} />);
  const match = { mode: "team", guests: [2, 3] } as const;
  const orders: string[] = [];
  fireEvent.click(button("团队战"));
  fireEvent.click(button("出战"));
  let expected = previewBugDuel(state, 1, ["caught"], orders, false, match)!;
  while (!expected.result.winner && orders.length < 499) {
    fireEvent.click(button(/普通攻击/));
    orders.push("attack");
    expected = previewBugDuel(state, 1, ["caught"], orders, false, match)!;
    if (!expected.result.winner) fireEvent.click(button("跳过演出"));
  }
  const rounds = expected.result.rounds.length - 2;
  expect(expected.result.winner).toBe(3);
  expect(rounds).toBeGreaterThan(orders.length);
  for (let i = 0; i < expected.control.beats.length && !screen.queryByText(/观战中/); i++) {
    act(() => { vi.advanceTimersByTime(750); });
  }
  expect(screen.getByText(/已出局 · 观战中/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /普通攻击/ })).toBeNull();
  fireEvent.click(button("跳过演出"));
  expect(screen.getByText(`斗虫擂台 / 第 ${rounds} 回合`)).toBeVisible();
  const result = within(screen.getByRole("region", { name: "比赛结果" }));
  expect(result.getByText(`胜利 · ${rounds} 回合`)).toBeVisible();
  expect(result.getByText(/P3 同伴 · 灵梦.*胜利/)).toBeVisible();
  expect(onPick).not.toHaveBeenCalled();
  fireEvent.click(button("结束对战"));
  expect(onPick).toHaveBeenCalledWith(bugMatchInput(match, ["caught"], orders));
});
