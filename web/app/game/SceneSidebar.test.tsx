import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SceneAmbientPanel, SceneHistoryPanel, SceneMemoPanel } from "./SceneSidebar.js";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/index.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { addItem, ITEM_ID, itemCount } from "../../../modernization/runtime/state/items.js";
import { acceptCommission, COMMISSION_PROGRESS, findCommissionDef, setNewCommission } from "../../../modernization/runtime/state/commission.js";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { scheduleBanquet } from "../../../modernization/runtime/world/banquet.js";
import { advanceDateAppointments } from "../../../modernization/runtime/world/date-appointments.js";
import { buildSeededGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { reprojectSchedules } from "../../../modernization/runtime/world/scheduler.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { respondToPersonalMeeting } from "../../../modernization/runtime/world/personal-plans.js";
import { configureLifePlay, decideLivePlayOffer, discoverSharedBreak, livePlayView } from "../../../modernization/runtime/play/live-play.js";

afterEach(cleanup);
const history = (count: number): ObservationEvent[] => Array.from({ length: count }, (_, index) => ({
  kind: "NARRATION", timestamp: index, text: `历史第${index}条。`,
}));

it("keeps the route estimate and marks a waiting date only after the appointment becomes public", () => {
  const state = buildSeededGameState();
  state.master.location = "神社:参道";
  state.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社:居間", state: emptyCharaSlotState() };
  state.worldEvents = [{ kind: "date-plan", id: "meeting", partner: 1, seed: 1, phase: "offered",
    createdAtTick: 0, scheduledStartTick: 600, location: "神社:境内", arrivalTick: 570, waitUntilTick: 660 }];
  const onAction = vi.fn();
  const panel = (s: GameState) => <SceneMemoPanel state={s} present={[]} pursuit={null}
    onStory={vi.fn()} onAction={onAction} />;
  const { rerender } = render(panel(state));
  const memo = screen.getByTestId("scene-memo");
  expect(memo).not.toHaveTextContent("约会");
  const scheduled = structuredClone(state);
  const event = scheduled.worldEvents![0]!;
  if (event.kind !== "date-plan") throw new Error("missing appointment");
  event.phase = "scheduled";
  rerender(panel(scheduled));
  expect(memo).toHaveTextContent("今天 10:00 · 灵梦");
  expect(memo).toHaveTextContent("约 4 分钟");
  expect(memo).not.toHaveTextContent("正在等你");
  const waiting = structuredClone(scheduled);
  waiting.time.tickValue = 570;
  advanceDateAppointments(waiting);
  rerender(panel(waiting));
  expect(memo).toHaveTextContent("灵梦 · 正在等你");
  fireEvent.click(screen.getByRole("button", { name: /前往境内/ }));
  expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ kind: "walk", rooms: ["神社:鳥居", "神社:境内"] }));
  const missed = structuredClone(waiting);
  missed.time.tickValue = 661;
  advanceDateAppointments(missed);
  rerender(panel(missed));
  expect(memo).not.toHaveTextContent("约会");
});

it("counts one kind of wine, offers the real delivery, then stops advertising a closed banquet", () => {
  const base = buildSeededGameState();
  base.master.location = "神社:居間";
  base.charas[1] = { charaNum: 1, callName: "灵梦", location: base.master.location,
    homeLocation: base.master.location, state: emptyCharaSlotState() };
  Object.assign(base.time, { dayIndex: 5, season: 1, date: 1, tickValue: 5 * 1440 + 480 });
  const { state } = scheduleBanquet(base, createRng(1));
  setNewCommission(state, 1, findCommissionDef("unique", 103, 1)!, COMMISSION_PROGRESS.Offered);
  const slot = acceptCommission(state, 1)!;
  addItem(state, ITEM_ID.清酒, 7);
  addItem(state, ITEM_ID.红酒, 4);
  const onAction = vi.fn();
  const panel = (s: GameState) => <SceneMemoPanel state={s} present={[1]} pursuit={null}
    onStory={vi.fn()} onAction={onAction} />;
  const { rerender } = render(panel(state));
  expect(screen.getByText("备齐同一种酒 · 清酒 7 / 10 瓶")).toBeVisible();
  expect(screen.queryByRole("button", { name: /送出酒水/ })).toBeNull();
  const supplied = structuredClone(state);
  addItem(supplied, ITEM_ID.清酒, 3);
  rerender(panel(supplied));
  fireEvent.click(screen.getByRole("button", { name: /送出酒水/ }));
  expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ kind: "command", command: 367, target: 1 }));
  expect(itemCount(supplied, ITEM_ID.清酒)).toBe(10);
  const closed = structuredClone(supplied);
  closed.time.tickValue = slot.sub!;
  rerender(panel(closed));
  expect(screen.getByText("已停收")).toBeVisible();
  expect(screen.queryByText("开宴前")).toBeNull();
  expect(screen.queryByRole("button", { name: /送出酒水/ })).toBeNull();
  expect(onAction).toHaveBeenCalledTimes(1);
});

it("lists the announced meeting in the memo, without showing private plans", () => {
  const state: GameState = {
    time: { tickValue: 600, dayIndex: 0, hourOfDay: 10 },
    master: { charaNum: 0, location: "神社:境内", state: emptyCharaSlotState() },
    charas: { 1: { charaNum:1, callName:"灵梦", location:"神社:境内", state:emptyCharaSlotState() } },
    flagStore:{}, money:0, eventLog:[], readOnlyMetadata:mockEmptyWorldSnapshot(),
    personalPlans: { recent:[], pending:{
      1: { actor:1, id:"a", kind:"meet", destination:"神社:鳥居", start:840, depart:840, end:900,
        work:"keep", disclosed:true, status:"planned" },
      2: { actor:2, id:"b", kind:"go", destination:"神社:厨房", start:840, depart:840, end:900,
        work:"keep", disclosed:false, status:"planned" },
    } },
  };
  render(<SceneMemoPanel state={state} present={[1]} pursuit={null} onStory={() => {}} />);
  const text = screen.getByTestId("scene-memo").textContent;
  expect(text).toContain("灵梦");
  expect(text).toContain("今天14:00");
  expect(text).toContain("神社:鳥居");
  expect(text).not.toContain("厨房");
});

it("shows a natural in-person answer, reflects acceptance, and withholds replies when the proposer is absent", () => {
  const starting: GameState = {
    time: { tickValue: 600, dayIndex: 0, hourOfDay: 10 },
    master: { charaNum: 0, location: "神社:境内", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, callName: "灵梦", location: "神社:境内", state: emptyCharaSlotState() } },
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    personalPlans: { recent: [], pending: { 1: {
      actor: 1, id: "local-visit", kind: "meet", start: 840, depart: 840, end: 900, destination: "神社:鳥居",
      status: "planned", work: "keep", disclosed: true,
    } } },
  };
  const onMeetingReply = vi.fn();
  const view = (state: GameState, present: number[], locked = false) => <SceneMemoPanel
    state={state} present={present} pursuit={null} onStory={() => {}} onMeetingReply={onMeetingReply} locked={locked} />;
  const { rerender } = render(view(starting, [1]));
  expect(screen.getByText("邀约")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "好，我会过去。" }));
  expect(onMeetingReply).toHaveBeenCalledWith(1, "local-visit", "accept");
  rerender(view(starting, [1], true));
  expect(screen.getByRole("button", { name: "好，我会过去。" })).toBeDisabled();
  const accepted = respondToPersonalMeeting(starting, 1, "local-visit", "accept")!;
  rerender(view(accepted, [1]));
  expect(screen.getByText("已约好")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "好，我会过去。" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "抱歉，这次我去不了了。" }));
  expect(onMeetingReply).toHaveBeenLastCalledWith(1, "local-visit", "withdraw");
  const away = structuredClone(starting);
  away.charas[1]!.location = "神社:鳥居";
  rerender(view(away, []));
  expect(screen.queryByRole("button", { name: "好，我会过去。" })).toBeNull();
  expect(screen.getByText("还未答复，见面时再说。")).toBeInTheDocument();
});

it("keeps eligible errands out of the memo until explicitly accepted", () => {
  const state: GameState = {
    time: { tickValue: 600, dayIndex: 0, hourOfDay: 10 },
    master: { charaNum: 0, location: "紅魔館:食堂", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, callName: "灵梦", location: "紅魔館:食堂", state: emptyCharaSlotState() } },
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
  configureLifePlay(state, true);
  const offer = discoverSharedBreak(state, () => true)!;
  const view = () => <SceneMemoPanel state={state} present={[1]} pursuit={null} onStory={() => {}}
    play={livePlayView(state, () => true)} />;
  const { rerender } = render(view());
  expect(screen.getByText("尚无待办")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  expect(decideLivePlayOffer(state, offer.binding.cause, true, () => true)).toBe(true);
  rerender(view());
  expect(screen.getByRole("status")).toHaveTextContent("正在安排");
  expect(screen.getByRole("button", { name: "和灵梦聊聊" })).toBeVisible();
  expect(screen.queryByText(offer.title)).toBeNull();
  expect(screen.queryByText(offer.text)).toBeNull();
});

describe("complete scrollable history", () => {
  it("shows a runtime bedtime departure in the current scene even with ambient AI disabled", () => {
    const npc = emptyCharaSlotState();
    npc.CFLAG[CFLAG_ID.就寝時間] = 1380;
    const state: GameState = {
      time: { tickValue: 1380, dayIndex: 0, hourOfDay: 23 },
      master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
      charas: { 2: { charaNum: 2, callName: "留琴", location: "神社:居間", homeLocation: "神社:小的倉庫", state: npc } },
      flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
    const events = reprojectSchedules(state, 1379, 1380, () => 1);
    render(<SceneAmbientPanel state={state} sceneEvents={[...events, { kind: "DIALOGUE_LINE", charaNum: 2,
      timestamp: 2, text: "正在忙呢。", presentation: "ambient" }]} enabled={false} />);
    expect(screen.getByTestId("text-game-scene-events").textContent).toContain("留琴困倦地离开了，回小的倉庫休息去了。");
    expect(screen.getByTestId("text-game-scene-events").textContent).toContain("留琴：「正在忙呢。」");
  });
  it("bounds mounted rows in a large save and keeps its first and last records reachable", () => {
    const events = history(20_000);
    render(<SceneHistoryPanel events={events} max={events.length} />);
    const panel = screen.getByTestId("text-game-history");
    expect(panel.querySelectorAll("[data-history-index]").length).toBeLessThan(80);
    expect(panel.textContent).toContain("历史第19999条。");
    Object.defineProperties(panel, { clientHeight: { value: 600 }, scrollHeight: { value: 560_000 } });
    fireEvent.scroll(panel, { target: { scrollTop: 0 } });
    expect(panel.textContent).toContain("历史第0条。");
    expect(panel.textContent).not.toContain("历史第19999条。");
    fireEvent.scroll(panel, { target: { scrollTop: 280_000 } });
    expect(panel.textContent).toContain("历史第10000条。");
    expect(panel.querySelectorAll("[data-history-index]").length).toBeLessThan(80);
  });

  it("follows newly appended output after browsing old history and handles a shorter loaded save", () => {
    const events = history(1000);
    const { rerender } = render(<SceneHistoryPanel events={events} max={10_000} />);
    const panel = screen.getByTestId("text-game-history");
    Object.defineProperties(panel, { clientHeight: { value: 600 }, scrollHeight: { value: 28_000 } });
    fireEvent.scroll(panel, { target: { scrollTop: 0 } });
    expect(panel.textContent).toContain("历史第0条。");
    const next = [...structuredClone(events), { kind: "NARRATION" as const, timestamp: 1000, text: "本次休憩完成。" }];
    rerender(<SceneHistoryPanel events={next} max={10_000} />);
    expect(panel.textContent).toContain("本次休憩完成。");
    rerender(<SceneHistoryPanel events={history(300)} max={10_000} />);
    expect(panel.textContent).toContain("历史第299条。");
    expect(panel.textContent).not.toContain("本次休憩完成。");
  });

  it("preserves repeated authored lines and filters hidden bookkeeping before windowing", () => {
    const events = history(300);
    events.push({ kind: "NARRATION", timestamp: 301, text: "相同口上。" }, { kind: "NARRATION", timestamp: 301, text: "相同口上。" });
    events.push({ kind: "STATUS_MESSAGE", timestamp: 302, source: "system", text: "内部结算。" });
    render(<SceneHistoryPanel events={events} max={events.length} />);
    expect(screen.getAllByText("相同口上。")).toHaveLength(2);
    expect(screen.queryByText("内部结算。")).toBeNull();
  });

  it("keeps the existing bounded history behavior", () => {
    render(<SceneHistoryPanel events={history(30)} max={20} />);
    expect(screen.getByTestId("text-game-history").querySelectorAll("p")).toHaveLength(20);
    expect(screen.queryByText("历史第9条。")).toBeNull();
    expect(screen.getByText("历史第10条。")).toBeTruthy();
  });
});
