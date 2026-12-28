// @vitest-environment jsdom

import { StrictMode } from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { act, render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import NightSettlementScreen from "./NightSettlementScreen";
import { emptyCharaSlotState, type CharaSlot, type GameState } from "../../../modernization/runtime";
import { createAgentRuntimeState } from "../../../modernization/runtime/agent/init.js";
import { runDayEnd } from "../../../modernization/runtime/state/day-end.js";
import { EX_ID, FLAG_ID, TCVAR_ID } from "../../../modernization/runtime/state/settlement.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock";
import { setPortraitVariant } from "../../../modernization/runtime/state/portrait-variant.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function chara(charaNum: number, callName: string): CharaSlot {
  return { charaNum, callName, location: "神社:自室", state: emptyCharaSlotState() };
}

function makeState(): GameState {
  return {
    time: { tickValue: 1920, dayIndex: 1, hourOfDay: 8, season: 1, date: 2 },
    homeLocation: "神社:自室",
    master: { charaNum: 0, location: "神社:自室", state: emptyCharaSlotState() },
    charas: { 1: chara(1, "霊夢"), 5: chara(5, "魔理沙") },
    flagStore: {},
    money: 99999,
    // The night screen groups the runtime's `nightReport` into per-character
    // 小剧场 blocks by `charaNum` (0/undefined = the global 今夜 block), one
    // block revealed per click. Order within a chara is producer order
    // (呢喃 → 自慰 → 升级).
    nightReport: [
      { kind: "NARRATION", timestamp: 1, text: "菜园里的蔬菜长大了。" }, // 今夜 (global)
      { kind: "DIALOGUE_LINE", timestamp: 2, charaNum: 1, text: "▼霊夢的呢喃" },
      { kind: "NARRATION", timestamp: 3, charaNum: 1, text: "躁动的霊夢温柔的用手指爱抚着私处、爱液缓缓流出…♡", portrait: "onanism" },
      { kind: "NARRATION", timestamp: 4, charaNum: 1, text: "霊夢          … 親密 LVUP (G 0 → F 1)" },
      { kind: "NARRATION", timestamp: 5, charaNum: 5, text: "魔理沙        … 技巧 LVUP (F 1 → E 2)" },
    ],
    eventLog: [
      { kind: "NARRATION", timestamp: 1, text: "亲吻了霊夢。" },
      { kind: "DIALOGUE_LINE", timestamp: 2, charaNum: 1, text: "早上好。" },
    ],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}


describe("NightSettlementScreen", () => {
  it("auto-runs the sleep settlement without exposing save/settle buttons", async () => {
    const state = makeState();
    state.sleepSession = { startedAtTick: 1200, forced: false };
    const onSettleSleep = vi.fn();
    render(
      <NightSettlementScreen
        state={state}
        onSettleSleep={onSettleSleep}
        onContinue={() => {}}
      />,
    );
    expect(screen.getByTestId("screen-night-settlement")).toHaveAttribute("data-stage", "transition");
    expect(screen.getByTestId("night-pending").textContent).toContain("夜色渐渐");
    expect(screen.queryByTestId("night-save")).toBeNull();
    expect(screen.queryByTestId("night-settle")).toBeNull();
    await waitFor(() => expect(onSettleSleep).toHaveBeenCalledTimes(1));
  });

  it("explains an exhaustion collapse before starting the settlement", () => {
    const state = makeState();
    state.sleepSession = { startedAtTick: 1200, forced: true };
    render(
      <NightSettlementScreen
        state={state}
        onSettleSleep={() => {}}
        onContinue={() => {}}
      />,
    );
    expect(screen.getByTestId("night-pending").textContent).toContain("体力已经耗尽");
    expect(screen.getByTestId("night-pending").textContent).toContain("失去了意识");
  });

  it("renders a non-cancelable DAILY_EV0 prompt and forwards the answer", () => {
    const state = makeState();
    state.sleepSession = { startedAtTick: 1200, forced: false };
    state.dailyEventSession = {
      kind: "ev0-fairy-punishment",
      eventId: 0,
      eventDay: 2,
      sleepSeed: 99,
      phase: "punishment-choice",
    };
    const onSettleSleep = vi.fn();
    const onResolveDailyEvent = vi.fn();
    render(
      <NightSettlementScreen
        state={state}
        onSettleSleep={onSettleSleep}
        onResolveDailyEvent={onResolveDailyEvent}
        onContinue={() => {}}
      />,
    );
    expect(screen.getByTestId("daily-event-prompt").textContent).toContain("妖精");
    expect(screen.queryByTestId("night-settling-hint")).toBeNull();
    fireEvent.click(screen.getByTestId("daily-event-no"));
    expect(onResolveDailyEvent).toHaveBeenCalledWith(false);
    expect(onSettleSleep).not.toHaveBeenCalled();
  });

  it("offers an explicit recovery path for an unrenderable persisted event", async () => {
    vi.useFakeTimers();
    const state = makeState();
    state.sleepSession = { startedAtTick: 1200, forced: false };
    state.dailyEventSession = {
      kind: "obsolete-daily-event",
      eventId: 999,
      eventDay: 2,
      sleepSeed: 99,
      phase: "unknown-phase",
    } as never;
    const onSettleSleep = vi.fn();
    const onRecoverDailyEvent = vi.fn();
    render(
      <NightSettlementScreen
        state={state}
        onSettleSleep={onSettleSleep}
        onRecoverDailyEvent={onRecoverDailyEvent}
        onContinue={() => {}}
      />,
    );

    expect(screen.getByTestId("daily-event-recovery")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onSettleSleep).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("daily-event-recover"));
    expect(onRecoverDailyEvent).toHaveBeenCalledTimes(1);
  });

  it("renders arbitrary DAILY_EV options, prices, and disabled choices", () => {
    const state = makeState();
    state.sleepSession = { startedAtTick: 1200, forced: false };
    state.money = 30000;
    state.dailyEventSession = {
      kind: "ev23-visit-sales",
      eventId: 23,
      eventDay: 1,
      sleepSeed: 23,
      phase: "sales-return",
      data: { flags: 1 },
    };
    const onResolveDailyEvent = vi.fn();
    render(<NightSettlementScreen state={state} onSettleSleep={() => {}} onResolveDailyEvent={onResolveDailyEvent} onContinue={() => {}} />);
    expect(screen.getByTestId("daily-event-prompt").textContent).toContain("购买");
    expect(screen.getByRole("button", { name: "推倒！" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "购买" }));
    expect(onResolveDailyEvent).toHaveBeenCalledWith({ kind: "pick_one", value: "buy" });
  });

  it("labels Kagerou's visit and navigates only available answers without renumbering them", () => {
    const state = makeState();
    state.sleepSession = { startedAtTick: 1200, forced: false };
    state.dailyEventSession = {
      kind: "kagerou-visit", eventId: 28, eventDay: 2, sleepSeed: 28, phase: "visit-dialogue",
      prompt: { kind: "pick_one", question: "第 2 圈", options: [
        { id: 0, label: "转一圈" },
        { id: 1, label: "用时间停止休息一会继续转", disabled: true, detail: "体力 100 · TSP 200" },
        { id: 2, label: "累了" },
      ] },
    };
    const answer = vi.fn();
    render(<NightSettlementScreen state={state} onSettleSleep={vi.fn()} onResolveDailyEvent={answer} onContinue={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "狼来了" })).toBeInTheDocument();
    const first = screen.getByRole("button", { name: "转一圈" });
    expect(first).toHaveFocus();
    expect(screen.getByRole("button", { name: /TSP 200/ })).toBeDisabled();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    const last = screen.getByRole("button", { name: "累了" });
    expect(last).toHaveFocus();
    fireEvent.click(last);
    expect(answer).toHaveBeenCalledWith({ kind: "pick_one", value: 2 });
  });

  it("starts each Kagerou workplace step at the top and blocks held Enter on the next bill", () => {
    const state = makeState();
    state.sleepSession = { startedAtTick: 1200, forced: false };
    const answer = vi.fn();
    const showStep = (bill: boolean) => (
      <NightSettlementScreen state={{ ...state, dailyEventSession: {
        kind: "kagerou-visit", eventId: 29, eventDay: 2, sleepSeed: 29, phase: "visit-dialogue",
        data: { history: bill ? "1" : "" },
        prompt: { kind: "pick_one", question: bill ? "餐费 10,000 円" : "今天点些什么？",
          opening: [{ kind: "dialogue", speaker: "蛮奇", text: bill ? "结账" : "欢迎" }],
          options: [{ id: 0, label: bill ? "支付" : "今天的推荐" }, { id: 1, label: bill ? "赊账" : "和影狼一样的东西" }] },
      } }} onSettleSleep={vi.fn()} onResolveDailyEvent={answer} onContinue={vi.fn()} />
    );
    const view = render(showStep(false));
    expect(screen.getByRole("heading", { name: "参观职场" })).toBeInTheDocument();
    const opening = () => screen.getByTestId("daily-event-prompt").querySelector(".event-choice-panel__opening")!;
    opening().scrollTop = 80;
    const order = screen.getByRole("button", { name: "和影狼一样的东西" });
    order.focus();
    view.rerender(showStep(false));
    expect(order).toHaveFocus();
    expect(opening().scrollTop).toBe(80);
    fireEvent.click(order);
    expect(answer).toHaveBeenCalledWith({ kind: "pick_one", value: 1 });
    view.rerender(showStep(true));
    expect(opening().scrollTop).toBe(0);
    const pay = screen.getByRole("button", { name: "支付" });
    expect(pay).toHaveFocus();
    expect(fireEvent.keyDown(pay, { key: "Enter", repeat: true })).toBe(false);
    expect(answer).toHaveBeenCalledTimes(1);
    fireEvent.click(pay);
    expect(answer).toHaveBeenLastCalledWith({ kind: "pick_one", value: 0 });
  });

  it("does not restart the auto-settlement timer when its parent rerenders", () => {
    vi.useFakeTimers();
    const state = makeState();
    state.sleepSession = { startedAtTick: 1200, forced: false };
    const first = vi.fn();
    const latest = vi.fn();
    const view = render(
      <NightSettlementScreen state={state} onSettleSleep={first} onContinue={() => {}} />,
    );

    // App state and settings updates recreate callback closures. They must not
    // starve this one sleep session's countdown.
    view.rerender(
      <NightSettlementScreen state={state} onSettleSleep={latest} onContinue={() => {}} />,
    );
    act(() => {
      vi.advanceTimersByTime(160);
    });

    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it("still schedules settlement after React StrictMode cleans up the first effect pass", () => {
    vi.useFakeTimers();
    const state = makeState();
    state.sleepSession = { startedAtTick: 1200, forced: false };
    const onSettleSleep = vi.fn();
    render(
      <StrictMode>
        <NightSettlementScreen state={state} onSettleSleep={onSettleSleep} onContinue={() => {}} />
      </StrictMode>,
    );

    expect(screen.getByTestId("night-settling-hint").textContent).toContain("正在结算");
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(onSettleSleep).toHaveBeenCalledTimes(1);
  });

  it("reveals one per-character block per click (今夜 → 霊夢 → 魔理沙)", () => {
    const onContinue = vi.fn();
    render(
      <NightSettlementScreen
        state={makeState()}
        onSettleSleep={() => {}}
        onContinue={onContinue}
      />,
    );
    const stream = screen.getByTestId("night-stream");
    // First block = the global 今夜 block only; character content is hidden.
    expect(stream.textContent).toContain("蔬菜长大了");
    expect(stream.textContent).not.toContain("爱抚着私处");
    expect(stream.textContent).not.toContain("親密 LVUP");

    // Click → reveal 霊夢's whole block at once (呢喃 + 自慰 + 升级 together).
    fireEvent.click(screen.getByTestId("night-more"));
    expect(screen.getByTestId("night-block-portrait")).toBeInTheDocument();
    expect(stream.textContent).toContain("▼霊夢的呢喃");
    expect(stream.textContent).toContain("爱抚着私处");
    expect(stream.textContent).toContain("親密 LVUP");
    expect(stream.textContent).not.toContain("技巧 LVUP"); // 魔理沙 still hidden
    let shownBlocks = screen.getAllByTestId("night-block");
    expect(shownBlocks[0]?.className).not.toContain("night-settlement__block--entering");
    expect(shownBlocks[1]?.className).toContain("night-settlement__block--entering");

    // Click → reveal 魔理沙's block; now the 继续 button becomes the menu button.
    fireEvent.click(screen.getByTestId("night-more"));
    expect(stream.textContent).toContain("技巧 LVUP");
    shownBlocks = screen.getAllByTestId("night-block");
    expect(shownBlocks).toHaveLength(3);
    expect(shownBlocks[1]?.className).not.toContain("night-settlement__block--entering");
    expect(shownBlocks[2]?.className).toContain("night-settlement__block--entering");

    fireEvent.click(screen.getByTestId("night-continue-menu"));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it.each(["offline", "presentation", "L2"])("keeps the actual %s day-end payments after the character scenes", mode => {
    const state = makeState();
    if (mode === "presentation") state.aiPresentationActive = true;
    if (mode === "L2") {
      state.agentRuntime = createAgentRuntimeState();
      state.agentRuntime.settings.masterEnabled = true;
    }
    state.time.season = 4;
    state.time.date = 31;
    state.master.state.EX[EX_ID.今日的掃除回数] = 6009;
    state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 1250;
    state.flagStore[FLAG_ID.本日の累計好感度上昇量] = 1000;
    state.flagStore[FLAG_ID.会員ランク] = 1;
    state.casinoChips = 498;
    state.nightReport!.push(...runDayEnd(state).events);
    const settledMoney = state.money;
    render(<NightSettlementScreen state={state} onSettleSleep={vi.fn()} onContinue={vi.fn()} />);

    const stream = screen.getByTestId("night-stream");
    expect(stream).toHaveTextContent("菜园里的蔬菜长大了");
    expect(stream).not.toHaveTextContent("额外奖励");
    fireEvent.click(screen.getByTestId("night-more"));
    fireEvent.click(screen.getByTestId("night-more"));
    expect(stream).toHaveTextContent("技巧 LVUP");
    expect(stream).not.toHaveTextContent("额外奖励");
    fireEvent.click(screen.getByTestId("night-more"));
    const blocks = screen.getAllByTestId("night-block");
    expect(blocks.map(block => block.dataset.chara)).toEqual(["0", "1", "5", "0"]);
    const final = blocks[3]!;
    expect(final).toHaveTextContent(mode === "offline" ? "清扫得到的额外奖励 ¥1,200" : "清扫得到的额外奖励 ¥600");
    expect(final).toHaveTextContent("帮忙干活得到的额外奖励 ¥1,250");
    expect(stream.textContent?.match(/帮忙干活得到的额外奖励/g)).toHaveLength(1);
    if (mode === "offline") expect(final).toHaveTextContent("好感度上升额外奖励 ＋2 筹码");
    else expect(final.textContent).not.toMatch(/筹码|双倍奖励|平价食材/);
    expect(screen.getByTestId("night-continue-menu")).toBeInTheDocument();
    expect(state.money).toBe(settledMoney);
  });

  it("keeps repeated speakers together only within the same part of the night", () => {
    const state = makeState();
    state.nightReport = [
      { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "先睡了。" },
      { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 5, text: "晚安。" },
      { kind: "NARRATION", timestamp: 1, charaNum: 1, text: "亲密 LVUP" },
      { kind: "NARRATION", timestamp: 1, text: "钟声响起。" },
      { kind: "NARRATION", timestamp: 1, charaNum: 1, text: "夜深了。", portrait: "onanism" },
    ];
    render(<NightSettlementScreen state={state} onSettleSleep={vi.fn()} onContinue={vi.fn()} />);
    const first = screen.getByTestId("night-block");
    expect(first).toHaveTextContent("亲密 LVUP");
    expect(first).not.toHaveTextContent("夜深了");
    expect(screen.getByTestId("night-block-portrait")).not.toHaveClass("night-settlement__portrait--onanism");
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByTestId("night-more"));
    expect(screen.getAllByTestId("night-block").map(block => block.dataset.chara)).toEqual(["1", "5", "0", "1"]);
    expect(screen.getAllByTestId("night-block-portrait").at(-1)).toHaveClass("night-settlement__portrait--onanism");
  });

  it("keeps the interactive night event and the completed settlement in separate stages", () => {
    const eventState = makeState();
    eventState.sleepSession = { startedAtTick: 1200, forced: false };
    eventState.dailyEventSession = {
      kind: "ev0-fairy-punishment",
      eventId: 0,
      eventDay: 2,
      sleepSeed: 99,
      phase: "punishment-choice",
    };
    const view = render(
      <NightSettlementScreen
        state={eventState}
        onSettleSleep={() => {}}
        onContinue={() => {}}
      />,
    );

    expect(screen.getByTestId("screen-night-settlement")).toHaveAttribute("data-stage", "event");
    expect(screen.getByTestId("daily-event-prompt")).toBeInTheDocument();
    expect(screen.queryByTestId("night-stream")).toBeNull();

    view.rerender(
      <NightSettlementScreen
        state={makeState()}
        onSettleSleep={() => {}}
        onContinue={() => {}}
      />,
    );
    expect(screen.getByTestId("screen-night-settlement")).toHaveAttribute("data-stage", "settlement");
    expect(screen.getByTestId("night-stream")).toBeInTheDocument();
    expect(screen.queryByTestId("daily-event-prompt")).toBeNull();
  });

  it("falls back to a calm message when the night produced no events", () => {
    const state = makeState();
    state.nightReport = [];
    render(
      <NightSettlementScreen
        state={state}
        onSettleSleep={() => {}}
        onContinue={() => {}}
      />,
    );
    expect(screen.getByTestId("night-stream").textContent).toContain("今天平静无事");
    expect(screen.getByTestId("night-report-summary").textContent).toContain("一天结束了");
  });

  it("uses the classic pack's lust face variant for an onanism block", () => {
    const state = makeState();
    // The default is now layered EagloV. Pack 1 owns a classic face sheet.
    setPortraitVariant(state, 1, 1);
    state.nightReport = [
      { kind: "NARRATION", timestamp: 1, charaNum: 1, text: "夜里的自慰。", portrait: "onanism" },
    ];
    render(
      <NightSettlementScreen
        state={state}
        onSettleSleep={() => {}}
        onContinue={() => {}}
      />,
    );
    const portrait = screen.getByTestId("night-block-portrait");
    expect(portrait.className).toContain("night-settlement__portrait--onanism");
    expect(portrait).toHaveAttribute("data-sprite", expect.stringContaining("発情"));
  });
});
