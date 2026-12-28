// @vitest-environment jsdom

import { readDuel } from "../../../modernization/runtime/world/road-duel.js";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, within, act } from "@testing-library/react";
import GameClient from "./GameClient";
import { FRAME_COUNT, FRAME_MS } from "./GatheringProgress.js";
import { useSceneStore } from "../state/scene-store";
import { useGameStateStore } from "../state/game-state-store";
import { useAiStore } from "../ai/store";
import { useSceneAmbientStore } from "../ai/ambient-store";
import { useUiPreferences } from "../state/ui-preferences";
import {
  applyIntent,
  cloneGameState,
  emptyCharaSlotState,
  enterHMode,
  seedNamedStats,
  toggleComFilter,
  liveAvailableCommands,
  type CommandAvailabilityMode,
  type GameState,
  ensureRinnosuke,
  RINNOSUKE_HOME,
} from "../../../modernization/runtime";
import { ABL_ID, BASE_ID, CFLAG_ID, TALENT_ID, TEQUIP_ID } from "../../../modernization/runtime/state/settlement.js";
import { isEquipped } from "../../../modernization/runtime/state/tequip.js";
import { seedDish } from "../../../modernization/runtime/state/dish.js";
import { ensureWeatherState } from "../../../modernization/runtime/state/weather-state.js";
import { COMMON_REGION, WEATHER_ID } from "../../../modernization/runtime/weather/constants.js";
import { startSkipMove, resolveWalkEncounter } from "../../../modernization/runtime/world/skip-move.js";
import type { WalkChoice } from "../../../modernization/runtime/world/skip-move.js";
import { mobGirlCandidateProfile } from "../../../modernization/runtime/world/dynamic-characters.js";
import { GENERATED_MAP_ID_BY_PREFIX } from "../../../modernization/runtime/world/generated-map-prefixes.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock";
import type { AgentIntent, ObservationEvent } from "../../../modernization/schemas/types";
import { allDishes, setDishMenu, type DishEntry } from "../../../modernization/runtime/state/dish-menu.js";
import { ITEM_ID } from "../../../modernization/runtime/state/items.js";
import { getDish } from "../../../modernization/runtime/state/dish.js";
import { pickOne } from "../../../modernization/runtime/command/prompt.js";
import { OMANEKI_PLACE } from "../../../modernization/runtime/world/omaneki.js";
import { TIME_ZONE_NARRATION } from "../../../modernization/runtime/world/time-of-day.js";
import { configureLifePlay } from "../../../modernization/runtime/play/live-play.js";
import { configurePrivateAccess } from "../../../modernization/runtime/world/private-door-state.js";
import { resolvePrivateDoor } from "../../../modernization/runtime/world/private-door.js";
import { getYogore, setYogore } from "../../../modernization/runtime/state/yogore.js";

afterEach(() => {
  cleanup();
  useGameStateStore.setState({ pendingPrompt: null, dialogueQueue: [], replacedAuthorLineKeys: [] });
  vi.useRealTimers();
});
beforeEach(() => {
  // Phase 8: SCHEDULER_ON now starts a 1500ms autonomous-tick interval on
  // mount. Freeze timers so no NOOP/scheduler tick can fire mid-test (the
  // tests are synchronous fireEvent flows; this is a flakiness guard).
  vi.useFakeTimers();
  // Reset the UI-only scene-store between tests (module singleton).
  useSceneStore.setState({
    screen: "mainGame",
    interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 },
  });
});

function makeState(): GameState {
  // Master 気力 seeded > 0 so the faithful 気力>0 @COM_ABLE gates (now wired
  // for every ComfDef) pass — otherwise 会話/etc. all block.
  const masterState = seedNamedStats(emptyCharaSlotState(), { 気力: 88 });
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社", state: masterState },
    charas: {},
    flagStore: {},
    money: 99999,
    eventLog: [{ kind: "STATUS_MESSAGE", timestamp: 0, source: "system", text: "ready" }],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

/** A state with 霊夢 (chara 1) present at 神社 so target-directed actions
 *  have a real target (5.5). emptyCharaSlotState is fine — the UI test only
 *  needs settlement to RUN; the exact numbers are pinned in the unit tests. */
function makeStateWithNpc(): GameState {
  const s = makeState();
  s.charas = { 1: { charaNum: 1, location: "神社", state: emptyCharaSlotState() } };
  return s;
}

function makeKourindouStateWithRinnosuke(): GameState {
  const s = makeState();
  s.master.location = RINNOSUKE_HOME;
  ensureRinnosuke(s).location = RINNOSUKE_HOME;
  return s;
}

/** Phase 8.6 — a 人間の里 scene (寺子屋) with 慧音 (67) present, so the
 *  multi-map interaction loop can be exercised: village residents must be
 *  interactable in their own map, not gated on 霊夢's presence. */
function makeVillageStateWithNpc(): GameState {
  const s = makeState();
  s.master.location = "人間之里:寺子屋";
  s.charas = {
    67: { charaNum: 67, callName: "慧音", location: "人間之里:寺子屋", state: emptyCharaSlotState() },
  };
  return s;
}

/** Wires GameClient to the REAL applyIntent so the 承重 loop is exercised. */
function Harness({
  initial,
  commandMode = "diagnostic",
  onPrepareKojoForLocations,
}: {
  initial?: GameState;
  commandMode?: CommandAvailabilityMode;
  onPrepareKojoForLocations?: (locations: readonly string[]) => Promise<void>;
} = {}) {
  const [state, setState] = useState<GameState>(initial ?? makeState());
  const onIntent = (intent: AgentIntent): void => {
    setState((s) => applyIntent(s, intent).state);
  };
  const onToggleFilter = (toggleId: number, target: number): void => {
    setState((s) => {
      const next = cloneGameState(s);
      toggleComFilter(toggleId, target, next);
      return next;
    });
  };
  // Phase D (#9): mirror the store's walkPathAction / resolveWalkEncounterAction
  // — run the SKIP_MOVE engine and thread its narration into the event log.
  const onWalkPath = (rooms: string[]): void | Promise<void> => {
    const settleWalk = (): void => setState((s) => {
      const next = cloneGameState(s);
      const { events } = startSkipMove(next, rooms, () => Date.now());
      next.eventLog = [...next.eventLog, ...events];
      return next;
    });
    if (onPrepareKojoForLocations) return onPrepareKojoForLocations(rooms).then(settleWalk);
    settleWalk();
  };
  const onResolveWalkEncounter = (choice: WalkChoice): void => {
    setState((s) => {
      const next = cloneGameState(s);
      const { events } = resolveWalkEncounter(next, choice, () => Date.now());
      next.eventLog = [...next.eventLog, ...events];
      return next;
    });
  };
  return (
    <GameClient
      state={state}
      onIntent={onIntent}
      onWalkPath={onWalkPath}
      onPrepareKojoForLocations={onPrepareKojoForLocations}
      onResolveWalkEncounter={onResolveWalkEncounter}
      onToggleFilter={onToggleFilter}
      commandAvailabilityMode={commandMode}
    />
  );
}

function StoreBackedHarness() {
  const state = useGameStateStore((s) => s.state);
  if (!state) return null;
  return <GameClient state={state} onIntent={() => undefined} />;
}

/** Like Harness, but records every issued intent so the target charaNum
 *  can be asserted (Phase 8.6 target picker). Still applies each intent
 *  to keep the live state in step. */
function RecordingHarness({
  initial,
  intents,
}: {
  initial?: GameState;
  intents: AgentIntent[];
}) {
  const [state, setState] = useState<GameState>(initial ?? makeState());
  const onIntent = (intent: AgentIntent): void => {
    intents.push(intent);
    setState((s) => applyIntent(s, intent).state);
  };
  return (
    <GameClient
      state={state}
      onIntent={onIntent}
      commandAvailabilityMode="diagnostic"
    />
  );
}

describe("GameClient — default scene (神社)", () => {
  it("pins 999 and partner-led 850 exits above the H command grid", () => {
    const state = makeStateWithNpc();
    enterHMode(state, 1);
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;

    render(<Harness initial={state} />);

    expect(screen.getByTestId("h-exit-controls")).toBeTruthy();
    expect(screen.getByTestId("h-exit-999")).toBeTruthy();
    expect(screen.getByTestId("h-exit-850")).toBeTruthy();
    expect(screen.queryByTestId("h-exit-999")!.getAttribute("data-command-no")).toBe("999");
    // The exit strip reads the runtime's name (999 is 结束幽会 in H, 解除时间停止
    // otherwise) instead of a hard-coded string.
    expect(screen.getByTestId("h-exit-999").textContent).toContain("结束幽会");
    expect(screen.getByTestId("h-exit-850").textContent).toContain("退出逆推");
  });

  it("keeps the floating numeric debug button available in the immersive layout", () => {
    render(<Harness />);
    const launch = screen.getByTitle("口上调试面板");
    expect(launch).toBeTruthy();
    fireEvent.click(launch);
    expect(screen.getByRole("dialog", { name: "角色数值调试" })).toBeTruthy();
  });

  it("renders the shrine scene by default", () => {
    render(<Harness />);
    expect(screen.getByTestId("scene-view").getAttribute("data-scene-id")).toBe("shrine");
  });

  it("reveals a committed cross-region arrival and skips ordinary room changes and reduced motion", () => {
    const previous = useUiPreferences.getState().reducedMotion;
    useUiPreferences.setState({ reducedMotion: false });
    try {
      const state = makeState();
      const onIntent = vi.fn();
      const view = render(<GameClient state={state} onIntent={onIntent} />);
      const move = (location: string) => view.rerender(<GameClient state={{ ...state, master: { ...state.master, location } }} onIntent={onIntent} />);
      expect(screen.queryByTestId("map-arrival")).toBeNull();
      move("神社:鳥居");
      expect(screen.queryByTestId("map-arrival")).toBeNull();
      move("人間之里:寺子屋");
      const transition = screen.getByTestId("map-arrival");
      expect(transition).toHaveAttribute("aria-hidden", "true");
      expect(transition).toHaveTextContent("博麗神社");
      expect(transition).toHaveTextContent("人間の里");
      expect(screen.getByTestId("map-departure-artwork")).toBeInTheDocument();
      move("紅魔館");
      expect(screen.getByTestId("map-arrival")).not.toBe(transition);
      expect(screen.getByTestId("map-arrival")).toHaveTextContent("霧之湖～紅魔館");
      act(() => vi.advanceTimersByTime(1250));
      expect(screen.queryByTestId("map-arrival")).toBeNull();
      expect(screen.queryByTestId("map-departure-artwork")).toBeNull();
      move("人間之里:寺子屋");
      expect(screen.getByTestId("map-arrival")).toBeInTheDocument();
      move("人間之里:北大街");
      expect(screen.queryByTestId("map-arrival")).toBeNull();
      act(() => useUiPreferences.setState({ reducedMotion: true }));
      move("神社");
      expect(screen.queryByTestId("map-arrival")).toBeNull();
      expect(onIntent).not.toHaveBeenCalled();
    } finally { useUiPreferences.setState({ reducedMotion: previous }); }
  });

  it("removes the numbered command entry from the immersive player screen", () => {
    render(<Harness />);
    expect(screen.queryByTestId("ascii-command-line")).toBeNull();
    expect(screen.queryByLabelText("指令编号")).toBeNull();
    expect(screen.queryByText("输入编号 · Enter 执行")).toBeNull();
  });

  it("never draws the master立绘; master-only scene shows （无人）(P-30a)", () => {
    // The default harness has only the master present (charas: {}). The master
    // is never drawn on stage (P-30a), so no portrait renders.
    render(<Harness />);
    expect(screen.queryAllByTestId("scene-portrait")).toHaveLength(0);
    expect(screen.getByTestId("scene-portraits").textContent).toContain("无人");
  });

  it("draws an NPC portrait when one is present, still not the master (P-30a)", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    const portraits = screen.getAllByTestId("scene-portrait");
    expect(portraits.map((p) => p.getAttribute("data-chara"))).toEqual(["1"]);
  });

  it("opens the mallet beside the cage without a focused NPC and settles the selected wish", () => {
    const initial = makeState();
    initial.master.location = "神社:居間";
    initial.homeLocation = "神社:別屋";
    initial.charas[71] = { charaNum: 71, location: "神社:小人的虫籠", state: emptyCharaSlotState() };
    initial.charas[71]!.state.TALENT[TALENT_ID.体型] = -5;
    const prev = useGameStateStore.getState();
    try {
      useGameStateStore.setState({ state: initial });
      const issue = (intent: AgentIntent) => useGameStateStore.getState().applyIntentAction(intent);
      const view = render(<GameClient state={initial} onIntent={issue} />);
      clickCommand(428);
      expect(useGameStateStore.getState().state!.time.tickValue).toBe(initial.time.tickValue);
      const menu = within(screen.getByTestId("prompt-menu"));
      expect(menu.getByText("返回")).toBeVisible();
      expect(menu.queryByText("取消")).toBeNull();
      fireEvent.click(menu.getByText("变成小人"));
      const result = useGameStateStore.getState().state!;
      expect(result.master.state.TALENT[TALENT_ID.体型]).toBe(-5);
      expect(result.time.tickValue - initial.time.tickValue).toBe(5);
      view.rerender(<GameClient state={result} onIntent={issue} />);
      expect(screen.getByTestId("sit-tag-mallet")).toHaveTextContent("小人");
    } finally {
      useGameStateStore.setState(prev);
    }
  });

  it("the status panel reflects the 神社 location", () => {
    render(<Harness />);
    expect(screen.getByTestId("game-client").textContent).toContain("神社");
  });

  it("applies S6 weather background variables to the game shell", () => {
    const s = makeState();
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.晴;
    render(<Harness initial={s} />);
    expect(screen.getByTestId("game-client").style.getPropertyValue("--era-weather-bg-rgb")).not.toBe("");
  });

  it("the interaction box is not shown at the hub", () => {
    render(<Harness />);
    expect(screen.queryByTestId("interaction-box")).toBeNull();
  });

  it.each([
    ["arrival", 1, false], ["event", 1, false], ["command", 2, false], ["command", 1, true],
  ] as const)("only the owning command can pause for an AI reply (%s, speaker %s)", (owner, aiCharaNum, valid) => {
    const s = makeStateWithNpc();
    s.charas[2] = { charaNum: 2, callName: "卡娜", location: s.master.location, state: emptyCharaSlotState() };
    s.charas[1]!.callName = "灵梦";
    if (!valid) s.charas[1]!.location = "神社:霊夢私室";
    const line: ObservationEvent = {
      kind: "DIALOGUE_LINE", origin: "ai", charaNum: 1, timestamp: 1, text: "一早来找我？",
      aiChoice: { options: [
        { label: "打个招呼", lines: [{ text: "早啊。", form: "PRINTFORML" }] },
        { label: "问路", lines: [{ text: "往那边走。", form: "PRINTFORML" }] },
      ] },
    };
    useGameStateStore.setState({ dialogueQueue: [{
      id: "scene:morning", owner, aiCharaNum, priority: 90, interruptible: false, choice: null, transcript: [line],
    }] });
    render(<GameClient state={s} sceneDialogue onIntent={vi.fn()} />);
    expect(Boolean(screen.queryByTestId("interaction-ai-choice"))).toBe(valid);
    expect(line.aiChoice).toBeDefined();
    if (!valid) {
      for (let n = 0; n < 12; n++) act(() => { vi.advanceTimersByTime(100); });
      expect(useSceneStore.getState().interaction.open).toBe(false);
      expect(screen.getByTestId("scene-dialogue-afterimage")).toHaveTextContent("一早来找我？");
      expect(screen.getByTestId("excom-move")).toBeEnabled();
    }
  });

  it("routes an active sleepSession to the night settlement screen", () => {
    const s = makeState();
    s.sleepSession = { startedAtTick: 1200, forced: false };
    render(<Harness initial={s} />);
    expect(useSceneStore.getState().screen).toBe("nightSettlement");
  });
  useGameStateStore.setState({
    dialogueQueue: [],
    pendingArrivalEvents: null,
    pendingKojoChoice: null,
    pendingPrompt: null,
  });

  it("keeps voluntary sleep output visible until the player acknowledges it", () => {
    const s = makeState();
    const start = s.eventLog.length;
    s.eventLog = [...s.eventLog, { kind: "NARRATION", timestamp: 1, text: "主人公 入睡了……" }];
    s.sleepSession = { startedAtTick: 1200, forced: false, presentationEventLogIndex: start };
    render(<Harness initial={s} />);
    expect(useSceneStore.getState().screen).toBe("mainGame");
    expect(screen.getByTestId("interaction-box").textContent).toContain("入睡了");
    fireEvent.click(screen.getByTestId("interaction-exit-button"));
    expect(useSceneStore.getState().screen).toBe("nightSettlement");
  });

  it("shows exhaustion narration before a forced night settlement", () => {
    const s = makeState();
    const start = s.eventLog.length;
    s.eventLog = [...s.eventLog, { kind: "NARRATION", timestamp: 1, text: "主人公 体力不支，晕了过去……一天就这样过去了。" }];
    s.sleepSession = { startedAtTick: 900, forced: true, presentationEventLogIndex: start };
    render(<Harness initial={s} />);
    expect(useSceneStore.getState().screen).toBe("mainGame");
    expect(screen.getByTestId("interaction-box").textContent).toContain("体力不支");
    fireEvent.click(screen.getByTestId("interaction-exit-button"));
    expect(useSceneStore.getState().screen).toBe("nightSettlement");
  });

  it("drains every queued kojo owner before allowing sleep settlement", () => {
    const s = makeState();
    s.sleepSession = { startedAtTick: 1200, forced: false, presentationEventLogIndex: s.eventLog.length };
    const first = { kind: "DIALOGUE_LINE" as const, timestamp: 1, charaNum: 1, text: "先说晚安。" };
    const second = { kind: "DIALOGUE_LINE" as const, timestamp: 2, charaNum: 2, text: "还有最后一句。" };
    useGameStateStore.setState({
      dialogueQueue: [
        { id: "sleep-command", owner: "command", priority: 100, interruptible: false, transcript: [first], choice: null },
        { id: "sleep-event", owner: "event", priority: 90, interruptible: false, transcript: [second], choice: null },
      ],
      pendingArrivalEvents: [first],
      pendingKojoChoice: null,
    });
    render(<Harness initial={s} />);
    expect(screen.getByTestId("interaction-box").textContent).toContain("先说晚安");
    fireEvent.click(screen.getByTestId("interaction-exit-button"));
    expect(useSceneStore.getState().screen).toBe("mainGame");
    expect(screen.getByTestId("interaction-box").textContent).toContain("还有最后一句");
    fireEvent.click(screen.getByTestId("interaction-exit-button"));
    expect(useSceneStore.getState().screen).toBe("nightSettlement");
  });

  it("restores the queued COM496 root and keeps its kojo in the radio side column", () => {
    const s = makeState();
    s.master.state.ABL[ABL_ID.教養] = 2;
    s.master.location = "神社:鳥居";
    const result = applyIntent(s, { kind: "ISSUE_COMMAND", actor: 0, target: 0, commandNo: 496 });
    expect(result.state.time.tickValue).toBe(5);
    const radioNarration = result.appended.find(e => e.kind === "NARRATION" && e.radio);
    if (!radioNarration) throw new Error("Missing COM496 edition");
    // A later location must not rewrite the queued reception.
    s.master.location = "人間之里:鈴奈庵";
    const first = { kind: "DIALOGUE_LINE" as const, timestamp: 1, charaNum: 1, text: "录音机旁的角色口上。" };
    const radioCommand = {
      kind: "COMMAND_ISSUED" as const,
      timestamp: 2,
      actor: 0,
      commandNo: 496,
    };
    const radioKojo = { kind: "DIALOGUE_LINE" as const, timestamp: 2, charaNum: 1, text: "角色口上已经结束。" };
    const originalSettings = useAiStore.getState().settings;
    useAiStore.setState({
      settings: {
        ...originalSettings,
        // The formal COM496 surface must not depend on either AI switch.
        enabled: false,
        radioEnabled: false,
        baseUrl: "",
        model: "",
      },
    });
    useGameStateStore.setState({
      dialogueQueue: [
        { id: "prior-kojo", owner: "command", priority: 100, interruptible: false, transcript: [first], choice: null },
        {
          id: "radio-command",
          owner: "command",
          priority: 100,
          interruptible: false,
          transcript: [radioCommand, radioNarration, radioKojo],
          choice: null,
        },
      ],
      pendingArrivalEvents: [first],
      pendingKojoChoice: null,
    });

    try {
      render(<Harness initial={s} />);
      expect(screen.getByTestId("interaction-box").textContent).toContain("录音机旁的角色口上");

      fireEvent.click(screen.getByTestId("interaction-exit-button"));

      expect(useSceneStore.getState().interaction.rootCommandNo).toBe(496);
      expect(screen.getByRole("dialog", { name: "收音机" })).toBeTruthy();
      expect(screen.getByTestId("radio-broadcast")).toBeTruthy();
      const radio = screen.getByTestId("radio-broadcast");
      expect(radio).toHaveTextContent("岚音");
      for (const [name, host, story] of [
        [/天狗快报/, "赤羽", "下次开播 · 今天 06:00"],
        [/人里告示板/, "阿纸", "下次开播 · 今天 09:00"],
        [/回声信箱/, "灯里", "一 / 木屐"],
        [/短波气象台/, "岚音", "气象警报"],
      ] as const) {
        const button = within(radio).getByRole("button", { name });
        fireEvent.click(button);
        expect(button).toHaveAttribute("aria-pressed", "true");
        expect(radio).toHaveTextContent(host);
        expect(radio).toHaveTextContent(story);
      }
      expect(screen.getByTestId("radio-character-dialogue")).toHaveTextContent("角色口上已经结束。");
      expect(screen.queryByTestId("interaction-stream")).not.toBeInTheDocument();
    } finally {
      useAiStore.setState({ settings: originalSettings });
      useGameStateStore.setState({
        dialogueQueue: [],
        pendingArrivalEvents: null,
        pendingKojoChoice: null,
      });
    }
  });

  it("opens morning EVENT dialogue after the menu's [100] transition", () => {
    const s = makeState();
    s.morningRanDay = s.time.dayIndex;
    const morningLine: ObservationEvent = {
      kind: "DIALOGUE_LINE",
      timestamp: 1,
      charaNum: 1,
      text: "伊川睁开眼，眼前是灵梦的面庞。",
      form: "PRINTFORMDL",
    };
    useGameStateStore.setState({
      state: s,
      dialogueQueue: [{
        id: "event:morning",
        owner: "event",
        priority: 90,
        interruptible: false,
        transcript: [morningLine],
        choice: null,
      }],
      pendingArrivalEvents: [morningLine],
      pendingKojoChoice: null,
    });

    act(() => {
      useGameStateStore.getState().openEyesAction();
    });
    try {
      render(<StoreBackedHarness />);
      expect(screen.getByTestId("interaction-box").textContent).toContain("眼前是灵梦的面庞");
    } finally {
      useGameStateStore.setState({
        dialogueQueue: [],
        pendingArrivalEvents: null,
        pendingKojoChoice: null,
      });
    }
  });
});

describe("GameClient — three-column text-game presentation", () => {
  it("keeps object info first and exposes the full Act_COM/Ex_COM surfaces", () => {
    const state = makeStateWithNpc();
    state.charas[1]!.callName = "灵梦";
    render(<Harness initial={state} />);

    const middle = screen.getByTestId("text-game-info-panel").parentElement!;
    expect(middle.children[0]).toBe(screen.getByTestId("text-game-info-panel"));
    expect(middle.children[1]).toHaveClass("game-client__scene-slot");
    expect(middle.children[2]).toBe(screen.getByTestId("text-game-right-column"));
    expect(screen.getByTestId("text-game-object-info").textContent).toContain("灵梦");

    expect(screen.getByTestId("command-grid")).toBeTruthy();
    expect(screen.getByTestId("excom-row")).toBeTruthy();
    expect(screen.queryByTestId("immersive-action-dock")).toBeNull();
    expect(screen.queryByTestId("immersive-secondary-toggle")).toBeNull();
    expect(screen.queryByRole("button", { name: /更多行动/ })).toBeNull();

    // Ex_COM 折叠行默认展开（当场道具条可见）；点击后收起，工具隐藏。
    expect(screen.getByTestId("excom-tools")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-collapse"));
    expect(screen.queryByTestId("excom-tools")).toBeNull();
  });

  it("opens and closes the same character information panel from the status portrait and tools", () => {
    const state = makeStateWithNpc();
    state.charas[1]!.callName = "灵梦";
    const onIntent = vi.fn();
    render(<GameClient state={state} onIntent={onIntent} />);

    for (const entry of ["status-bar-ability-show", "excom-char-info"]) {
      fireEvent.click(screen.getByTestId(entry));
      const panel = screen.getByTestId("character-info-panel");
      expect(within(panel).getByRole("dialog", { name: "角色情报" })).toHaveTextContent("灵梦");
      fireEvent.click(within(panel).getByTestId("ci-panel-close"));
      expect(screen.queryByTestId("character-info-panel")).toBeNull();
    }
    expect(useSceneStore.getState().interaction.open).toBe(false);
    expect(onIntent).not.toHaveBeenCalled();
  });

  it("opens the story journal from EXCOM", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    fireEvent.click(screen.getByTestId("excom-l3-status"));
    expect(screen.getByTestId("l3-status-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-panel-close"));
    expect(screen.queryByTestId("l3-status-panel")).toBeNull();
  });

  it("routes the real staged kitchen through backtracking and manual completion", async () => {
    const oldMenu = Object.fromEntries(allDishes().map(d => [d.no, d]));
    const data = await import("./dishes.bundle.json");
    const s = makeState();
    s.master.location = "神社:厨房";
    s.items = { 81: 2 };
    s.master.state.BASE[BASE_ID.体力] = s.master.state.BASE[BASE_ID.気力] = 3000;
    const prev = useGameStateStore.getState();
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    try {
      setDishMenu({ dishes: data.default.dishes as unknown as Record<string, DishEntry> });
      useGameStateStore.setState({ state: s });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 0, commandNo: 413 });
      render(<Harness initial={s} />);
      const menu = within(screen.getByRole("dialog", { name: "料理工作台" }));
      fireEvent.click(menu.getByText("轻食"));
      fireEvent.click(menu.getByText("上一步"));
      fireEvent.click(menu.getByText("轻食"));
      for (let i = 0; i < 4; i++) {
        fireEvent.click(screen.getByTestId("prompt-menu").querySelector(".station-list button:enabled")!);
      }
      fireEvent.click(menu.getByText("亲手制作"));
      for (let i = 0; i < 2; i++) fireEvent.click(screen.getByTestId("prompt-menu").querySelector(".station-go")!);
      expect(useGameStateStore.getState().state!.items![81]).toBe(2);
      fireEvent.click(menu.getByText("完成制作"));
      const after = useGameStateStore.getState();
      expect(after.pendingPrompt).toBeNull();
      expect(after.state!.items![81]).toBe(1);
      expect(getDish(after.state!)).toBeTruthy();
    } finally {
      cleanup();
      canvas.mockRestore();
      setDishMenu({ dishes: oldMenu });
      useGameStateStore.setState(prev);
    }
  });

  function openOptionalMethods() {
    expect(screen.queryByTestId("life-play-offer")).toBeNull();
    fireEvent.click(screen.getByTestId("excom-l3-status"));
    const journal = screen.getByTestId("play-recipe-journal");
    expect(screen.queryByTestId("life-play-offer")).toBeNull();
    fireEvent.click(within(journal).getByText(/生活中记下的做法/));
    fireEvent(journal, new Event("toggle"));
    return within(within(journal).getByTestId("life-play-offer"));
  }

  it("keeps kitchen chores out of daily play and allows explicit journal use in a fresh save", async () => {
    const oldMenu = Object.fromEntries(allDishes().map(d => [d.no, d]));
    const prev = useGameStateStore.getState();
    const prevAi = useAiStore.getState().settings;
    const data = await import("./dishes.bundle.json");
    const s = makeState();
    s.master.location = "神社:厨房";
    s.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10 };
    s.items = { 81: 2 };
    s.master.state.BASE[BASE_ID.体力] = s.master.state.BASE[BASE_ID.気力] = 3000;
    s.master.state.ABL[ABL_ID.清扫技能] = 3;
    setYogore(s, s.master.location, 1000);
    function LiveHarness() {
      const state = useGameStateStore(store => store.state);
      return state ? <GameClient state={state} onIntent={useGameStateStore.getState().applyIntentAction} /> : null;
    }
    try {
      useAiStore.setState({ settings: { ...prevAi, enabled: false } });
      setDishMenu({ dishes: data.default.dishes as unknown as Record<string, DishEntry> });
      useGameStateStore.setState({ state: s, pendingPrompt: null, dialogueQueue: [] });
      render(<LiveHarness />);
      expect(screen.queryByText("张罗一顿饭")).toBeNull();
      const offer = openOptionalMethods();
      expect(offer.getByText(/厨房收拾妥当/)).toBeVisible();
      expect(useGameStateStore.getState().state?.lifePlay).toBeUndefined();
      fireEvent.click(offer.getByRole("button", { name: "开始" }));
      expect(screen.queryByTestId("life-play-offer")).toBeNull();
      expect(screen.queryByTestId("l3-status-panel")).toBeNull();
      const active = within(screen.getByTestId("life-play-active"));
      expect(active.queryByText(/分钟|还剩/)).toBeNull();
      expect(active.getByText("自选菜品")).toBeVisible();
      expect(active.getByRole("list", { name: "准备进展" })).toHaveTextContent("厨房收拾妥当");
      fireEvent.click(active.getByRole("button", { name: /自己先收拾厨房/ }));
      const after = useGameStateStore.getState().state!;
      expect(after.time.tickValue).toBe(620);
      expect(getYogore(after, s.master.location)).toBeLessThan(300);
      expect(after.lifePlay?.episode?.instance.values).toMatchObject({ tidy: true, cooked: false });
      expect(after.lifePlay?.episode?.instance.receipts).toHaveLength(1);
      expect(after.items?.[81]).toBe(2);
    } finally {
      cleanup();
      setDishMenu({ dishes: oldMenu });
      useAiStore.setState({ settings: prevAi });
      useGameStateStore.setState(prev);
    }
  });

  it("never pushes a shared break on a legacy auto-enabled save but resumes a deliberately accepted one", () => {
    const prev = useGameStateStore.getState();
    const prevAi = useAiStore.getState().settings;
    const s = makeStateWithNpc();
    s.master.location = s.charas[1]!.location = "紅魔館:食堂";
    s.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10 };
    s.master.state.BASE[BASE_ID.体力] = s.master.state.BASE[BASE_ID.気力] = 3000;
    s.charas[1]!.state.BASE[BASE_ID.体力] = s.charas[1]!.state.BASE[BASE_ID.気力] = 2000;
    configureLifePlay(s, true);
    function LiveHarness() {
      const state = useGameStateStore(store => store.state);
      return state ? <GameClient state={state} onIntent={useGameStateStore.getState().applyIntentAction} /> : null;
    }
    try {
      useAiStore.setState({ settings: { ...prevAi, enabled: true, narrativeEnabled: true, baseUrl: "https://example.invalid", model: "test" } });
      useGameStateStore.setState({ state: s, pendingPrompt: null, dialogueQueue: [] });
      const view = render(<LiveHarness />);
      expect(screen.queryByText(/趁空闲坐一会儿|一起喝杯茶，聊两句|还有别的安排吗/)).toBeNull();
      expect(screen.queryByTestId("life-play-active")).toBeNull();
      const offer = openOptionalMethods();
      expect(offer.getByRole("button", { name: "另拟做法" })).toBeVisible();
      expect(offer.getByText(/一起喝茶/)).toBeVisible();
      expect(useGameStateStore.getState().state?.lifePlay).toMatchObject({ considered: [] });
      fireEvent.click(offer.getByRole("button", { name: "开始" }));
      view.unmount();
      useAiStore.setState({ settings: { ...prevAi, enabled: false } });
      render(<LiveHarness />);
      expect(screen.queryByText("趁空闲坐一会儿")).toBeNull();
      const active = within(screen.getByTestId("life-play-active"));
      expect(active.getByText("正在安排")).toBeVisible();
      expect(active.getByRole("button", { name: /喝杯茶/ })).toBeVisible();
      fireEvent.click(active.getByRole("button", { name: /聊聊/ }));
      const after = useGameStateStore.getState().state!;
      expect(after.time.tickValue).toBe(610);
      expect(after.lifePlay?.episode?.instance.values.chatted).toBe(true);
      expect(after.lifePlay?.episode?.instance.receipts).toHaveLength(1);
    } finally {
      cleanup();
      useAiStore.setState({ settings: prevAi });
      useGameStateStore.setState(prev);
    }
  });

  it.each([483,497])("selects a group or trainer, cancels for free, then commits a single COM%i", commandNo => {
    const s = makeStateWithNpc();
    s.master.location = s.charas[1]!.location = "神社:境内";
    s.time.season = 1;
    s.items = { 25: 1 };
    s.bugCage = [{ id: "a", bugNum: 88, rank: 20, gType: false, xType: false, caughtDay: 0, location: s.master.location }];
    for (const i of [1, 2, 3]) s.charas[i] = { ...structuredClone(s.charas[1]!), charaNum: i, callName: "客人" + i };
    for (const slot of [s.master, ...Object.values(s.charas)]) {
      slot.state.BASE[BASE_ID.体力] = slot.state.BASE[BASE_ID.気力] = 2000;
    }
    const prev = useGameStateStore.getState();
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const prevAi = useAiStore.getState().settings;
    useAiStore.setState({ settings: { ...prevAi, enabled: false } });
    const open = () => useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND", actor: 0, target: commandNo === 497 ? 0 : 1, commandNo });
    try {
      useGameStateStore.setState({ state: s });
      open();
      render(<Harness initial={s} />);
      const menu = () => within(screen.getByRole("dialog", { name: "斗虫擂台" }));
      fireEvent.click(menu().getByText(commandNo === 497 ? /天野川流星.*★/ : "团队战"));
      fireEvent.click(menu().getByText("取消"));
      expect(useGameStateStore.getState().pendingPrompt).toBeNull();
      expect(useGameStateStore.getState().state!.time.tickValue).toBe(0);
      act(() => { open(); });
      if (commandNo === 483) {
        fireEvent.click(menu().getByText("团队战"));
        expect(menu().getByText(/P1 与 P3/)).toBeVisible();
        fireEvent.click(menu().getByRole("button", { name: /客人2/ }));
        expect(menu().getByText("出战")).toBeDisabled();
        fireEvent.click(menu().getByRole("button", { name: /客人2/ }));
      } else {
        fireEvent.click(menu().getByText(/训练师2号.*★/));
        expect(menu().getByText(/训练赛只消耗时间/)).toBeVisible();
      }
      fireEvent.click(menu().getByText("出战"));
      fireEvent.click(menu().getByText("快速结算"));
      expect(useGameStateStore.getState().pendingPrompt).toBeNull();
      const after = useGameStateStore.getState();
      expect(after.state!.time.tickValue).toBe(commandNo === 497 ? 30 : 60);
    } finally {
      cleanup();
      canvas.mockRestore();
      useAiStore.setState({ settings: prevAi });
      useGameStateStore.setState(prev);
    }
  });

  it("keeps COM483 pending through line-up edits and commits the manual duel via the store", () => {
    const s = makeStateWithNpc();
    s.master.location = s.charas[1]!.location = "神社:境内";
    s.time.season = 1;
    s.items = { 25: 1 };
    s.bugCage = [{ id: "a", bugNum: 88, rank: 20, gType: false, xType: false, caughtDay: 0, location: s.master.location }];
    for (const slot of [s.master, s.charas[1]!]) {
      slot.state.BASE[BASE_ID.体力] = slot.state.BASE[BASE_ID.気力] = 2000;
    }
    const prev = useGameStateStore.getState();
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    try {
      useGameStateStore.setState({ state: s });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 483 });
      render(<Harness initial={s} />);
      const menu = within(screen.getByRole("dialog", { name: "斗虫擂台" }));
      expect(menu.getByText(/Lv.20 · 90%/)).toBeVisible();
      expect(menu.getByText(/我方普攻/)).toBeVisible();
      expect(menu.getByText(/对方普攻/)).toBeVisible();
      fireEvent.click(menu.getByText("清空阵容"));
      expect(menu.getByText("出战")).toBeDisabled();
      fireEvent.click(menu.getByText("自动选虫"));
      fireEvent.click(menu.getByText("出战"));
      fireEvent.click(menu.getByText(/蓄力 ×/));
      expect(useGameStateStore.getState().state!.time.tickValue).toBe(0);
      fireEvent.click(menu.getByText("快速结算"));
      const after = useGameStateStore.getState();
      expect(after.pendingPrompt).toBeNull();
      expect(after.state!.time.tickValue).toBe(60);
    } finally {
      cleanup();
      canvas.mockRestore();
      useGameStateStore.setState(prev);
    }
  });

  it("keeps simple choices inline but respects shop and staged prompt owners", () => {
    const s = makeStateWithNpc();
    const spec = pickOne("选一种", [{ id: 1, label: "清酒" }, { id: 2, label: "浊酒", disabled: true }]);
    const prompt = { commandNo: 332, target: 1, spec };
    useGameStateStore.setState({ pendingPrompt: prompt });
    render(<Harness initial={s} />);
    const menu = screen.getByTestId("prompt-menu");
    expect(menu.closest(".game-client__bottom")).toBeTruthy();
    expect(within(menu).getByText("浊酒").closest("button")).toBeDisabled();
    expect(screen.getByTestId("excom-move")).toBeDisabled();
    act(() => useGameStateStore.setState({ pendingPrompt: { ...prompt, staged: true } }));
    expect(screen.getByTestId("prompt-menu")).toHaveClass("interaction-box__scrim");
    act(() => useGameStateStore.setState({ pendingPrompt: { ...prompt, spec: { ...spec, surface: "shop" } } }));
    expect(screen.getByTestId("prompt-menu")).toHaveClass("interaction-box__scrim");
  });

  it.each([false, true])("only dismisses an empty reader when cancelling a staged command (text=%s)", (hasText) => {
    const state = makeStateWithNpc();
    const onIntent = vi.fn();
    useSceneStore.getState().openInteraction(332, state.eventLog.length);
    if (hasText) state.eventLog = [...state.eventLog, { kind: "NARRATION", timestamp: 1, text: "杯里还剩一点酒。" }];
    useGameStateStore.setState({ pendingPrompt: {
      commandNo: 332, target: 1, staged: true,
      spec: pickOne("选一种", [{ id: 1, label: "清酒" }]),
    } });
    render(<GameClient state={state} onIntent={onIntent} />);

    fireEvent.click(within(screen.getByTestId("prompt-menu")).getByRole("button", { name: "取消" }));
    expect(screen.queryByTestId("prompt-menu")).toBeNull();
    expect(useSceneStore.getState().interaction.open).toBe(hasText);
    if (hasText) expect(screen.getByTestId("interaction-box")).toHaveTextContent("杯里还剩一点酒。");
    else expect(screen.queryByTestId("interaction-box")).toBeNull();
    expect(onIntent).not.toHaveBeenCalled();
  });

  it("filters a long prayer roster by name or number and keeps the original cancel choice", () => {
    const s = makeStateWithNpc();
    const spec = pickOne("你所想的人是谁呢？", [
      ...Array.from({ length: 12 }, (_, i) => ({ id: i + 1, label: "对象" + (i + 1), rosterName: "对象" + (i + 1) })),
      { id: 100, label: "来访者", rosterName: "来访者" }, { id: 999, label: "还是算了" },
    ]);
    useGameStateStore.setState({ pendingPrompt: { commandNo: 421, target: 0, spec, staged: true, selections: [0] } });
    render(<Harness initial={s} />);
    const menu = within(screen.getByTestId("prompt-menu"));
    const search = menu.getByLabelText("查找祈愿对象");
    fireEvent.change(search, { target: { value: "100" } });
    expect(menu.getByText("来访者")).toBeVisible();
    expect(menu.getByText("还是算了")).toBeVisible();
    expect(menu.getAllByRole("button")).toHaveLength(2);
    fireEvent.change(search, { target: { value: "对象12" } });
    expect(menu.getByText("对象12")).toBeVisible();
    expect(menu.queryByText("来访者")).toBeNull();
  });

  it.each([4, 10, 13])("keeps roster search after COM422 return and re-entry (%i)", selection => {
    const s = makeState();
    s.master.location = "神社:賽銭箱";
    for (let id = 1; id <= 14; id++) s.charas[id] = {
      charaNum: id, callName: "访客" + id, location: s.master.location, state: emptyCharaSlotState(),
    };
    const prev = useGameStateStore.getState();
    try {
      useGameStateStore.setState({ state: s });
      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND", actor: 0, target: 0, commandNo: 422,
        promptAnswer: { kind: "pick_sequence", values: [selection] },
      });
      render(<StoreBackedHarness />);
      const beforePicks = structuredClone(useGameStateStore.getState().state);
      const menu = within(screen.getByTestId("prompt-menu"));
      const search = menu.getByLabelText("查找角色");
      fireEvent.change(search, { target: { value: "不存在" } });
      expect(menu.getByRole("status")).toHaveTextContent("没有匹配的角色");
      expect(menu.getByText("返回")).toBeVisible();
      expect(menu.getByText("取消")).toBeVisible();
      fireEvent.click(menu.getByText("清空搜索"));
      expect(search).toHaveFocus();
      fireEvent.change(search, { target: { value: "００１" } });
      expect(menu.getByText("访客1")).toBeVisible();
      expect(menu.queryByText("访客11")).toBeNull();
      fireEvent.keyDown(search, { key: "Escape" });
      expect(search).toHaveValue("");
      fireEvent.change(search, { target: { value: "访客13" } });
      expect(menu.getByText("访客13")).toBeVisible();
      expect(menu.queryByText("访客11")).toBeNull();
      if (selection === 4) {
        expect(menu.getByText("取消追踪")).toBeVisible();
        fireEvent.click(menu.getByText("访客13"));
        fireEvent.click(menu.getByText("重新选择"));
        expect(menu.getByLabelText("查找角色")).toHaveValue("");
      }
      fireEvent.click(menu.getByText("返回"));
      expect(menu.queryByLabelText("查找角色")).toBeNull();
      fireEvent.click(menu.getByText(selection === 4 ? "改变【追踪】对象" : selection === 10 ? "能力显示菜单" : "出现场所列表"));
      expect(menu.getByLabelText("查找角色")).toHaveValue("");
      expect(menu.getByText("访客11")).toBeVisible();
      const cancel = menu.getByRole("button", { name: "取消" });
      cancel.focus();
      fireEvent.keyDown(cancel, { key: "Tab" });
      expect(menu.getByLabelText("查找角色")).toHaveFocus();
      fireEvent.keyDown(menu.getByLabelText("查找角色"), { key: "Escape" });
      expect(screen.queryByTestId("prompt-menu")).toBeNull();
      expect(useGameStateStore.getState().state).toEqual(beforePicks);
    } finally {
      useGameStateStore.setState(prev);
    }
  });

  it("keeps the COM484 filter on toggle, separates the eight hints and never settles a preview", () => {
    const s = makeState();
    s.master.location = "神社:境内";
    s.time.season = 2;
    s.items = { [ITEM_ID.西瓜]: 1, [ITEM_ID.眼罩]: 1 };
    for (let id = 1; id <= 12; id++) s.charas[id] = {
      charaNum: id, callName: "来客" + id, location: s.master.location, state: emptyCharaSlotState(),
    };
    for (const slot of [s.master, ...Object.values(s.charas)]) {
      slot.state.BASE[BASE_ID.気力] = slot.state.BASE[BASE_ID.体力] = 1000;
    }
    const prev = useGameStateStore.getState();
    try {
      useGameStateStore.setState({ state: s });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 484 });
      render(<StoreBackedHarness />);
      const beforePicks = structuredClone(useGameStateStore.getState().state);
      const menu = within(screen.getByTestId("prompt-menu"));
      const search = menu.getByLabelText("查找角色");
      fireEvent.change(search, { target: { value: "12" } });
      fireEvent.click(menu.getByText("来客12"));
      expect(search).toHaveValue("12");
      fireEvent.click(menu.getByRole("button", { pressed: true }));
      fireEvent.click(menu.getByText("邀请前八人"));
      fireEvent.click(menu.getByText("木刀"));
      const hints = menu.getByRole("region", { name: "同伴指路" });
      expect(hints.querySelectorAll(".prompt-menu__intro-speaker")).toHaveLength(8);
      expect(hints).toHaveTextContent("来客8");
      expect(hints).not.toHaveTextContent("来客12");
      fireEvent.click(menu.getByText("左转"));
      expect(menu.getByText("敲下！")).toBeEnabled();
      fireEvent.click(menu.getByText("取消"));
      expect(useGameStateStore.getState().state).toEqual(beforePicks);
    } finally {
      useGameStateStore.setState(prev);
    }
  });

  it("folds history initially without discarding it or merging it with the memo", () => {
    const s = makeStateWithNpc();
    s.eventLog = [...s.eventLog, { kind: "NARRATION", text: "之前的对话", timestamp: 1 }];
    render(<Harness initial={s} />);
    const history = screen.getByTestId("text-game-history");
    expect(history).not.toBeVisible();
    expect(screen.getByTestId("scene-memo")).toHaveTextContent("尚无待办");
    fireEvent.click(screen.getByRole("button", { name: /历史/, expanded: false }));
    expect(screen.getByTestId("text-game-history")).toBeVisible();
    expect(screen.getByTestId("text-game-history")).toHaveTextContent("之前的对话");
    fireEvent.click(screen.getByRole("button", { name: /历史/, expanded: true }));
    expect(screen.getByTestId("text-game-history")).not.toBeVisible();
  });

  it("renders history and ambient only in the right column", () => {
    const state = makeStateWithNpc();
    state.eventLog = [
      ...state.eventLog,
      { kind: "NARRATION", timestamp: 1, text: "风从参道吹过。" },
    ];
    render(<Harness initial={state} />);

    expect(screen.queryByTestId("scene-band")).toBeNull();
    expect(screen.getByTestId("text-game-history").textContent).toContain("风从参道吹过");
    expect(screen.getAllByText(/风从参道吹过/)).toHaveLength(1);
    expect(screen.getByTestId("text-game-ambient").textContent).toContain("场景");
    expect(screen.queryByTestId("scene-ambient-initiative")).toBeNull();
    expect(screen.queryByTestId("scene-portrait-dialogue")).toBeNull();
  });

  it("clears a character's overhead AI line when the player uses a command on them", () => {
    const state = makeStateWithNpc();
    useAiStore.getState().updateSettings({ enabled: true, ambientEnabled: true });
    useAiStore.getState().updateCharacterProfile(1, { enabled: true });
    render(<Harness initial={state} />);
    act(() => {
      const ambient = useSceneAmbientStore.getState();
      ambient.startRequest("overhead-command", {
        trigger: "location-idle",
        mode: "character-dialogue",
        kind: "address-player",
        location: state.master.location,
        participantIds: [1],
        initiatorId: 1,
        probability: 1,
      });
      ambient.completeRequest("overhead-command", [{ participantId: 1, form: "speech", text: "找我有事吗？" }], 1);
    });
    expect(useSceneAmbientStore.getState().session?.entry?.participantIds).toEqual([1]);
    clickCommand(300);
    expect(useSceneAmbientStore.getState().session?.entry).toBeNull();
    useAiStore.getState().updateSettings({ enabled: false, ambientEnabled: false });
  });

  it("surfaces deterministic ambient command prose in both 场景 and history panels (问题1)", () => {
    const state = makeStateWithNpc();
    state.eventLog = [
      ...state.eventLog,
      {
        kind: "NARRATION",
        timestamp: 1,
        text: "地板上还留着刚才的污渍。",
        presentation: "ambient",
      },
    ];
    render(<Harness initial={state} />);

    // The right column keeps both lanes complete: ambient event prose is
    // shown in the current 场景 block and retained in 历史 for replay.
    expect(screen.getByTestId("text-game-scene-events").textContent).toContain("地板上还留着刚才的污渍。");
    expect(screen.getByTestId("text-game-history").textContent).toContain("地板上还留着刚才的污渍。");
  });

  it("projects the current morning after loading a save with an old evening transition", () => {
    const state = makeState();
    state.master.location = "神社:倉庫";
    state.time = { dayIndex: 39, tickValue: 39 * 1440 + 420, hourOfDay: 7 };
    state.eventLog = [...state.eventLog, {
      kind: "NARRATION", timestamp: 1, presentation: "ambient", text: TIME_ZONE_NARRATION[5],
    }];

    const onIntent = () => undefined;
    const { rerender } = render(<GameClient state={state} onIntent={onIntent} />);

    expect(screen.getByText("07:00")).toBeTruthy();
    const scene = screen.getByTestId("text-game-ambient");
    expect(scene.textContent).toContain(TIME_ZONE_NARRATION[2]);
    expect(scene.textContent).not.toContain(TIME_ZONE_NARRATION[5]);
    expect(screen.getByTestId("text-game-history").textContent).toContain(TIME_ZONE_NARRATION[5]);

    const evening: GameState = {
      ...state,
      time: { ...state.time, tickValue: 39 * 1440 + 1080, hourOfDay: 18 },
      eventLog: [...state.eventLog, {
        kind: "NARRATION", timestamp: 2, presentation: "ambient", text: TIME_ZONE_NARRATION[5],
      }],
    };
    rerender(<GameClient state={evening} onIntent={onIntent} />);
    expect(screen.getByText("18:00")).toBeTruthy();
    expect(scene.textContent).not.toContain(TIME_ZONE_NARRATION[2]);
    expect(scene.textContent).not.toContain(TIME_ZONE_NARRATION[5]);
    expect(within(scene).getAllByText(TIME_ZONE_NARRATION[6])).toHaveLength(1);
  });

  it("renders dynamic scene prose in the 场景 panel and hides the central copy (问题1)", () => {
    const state = makeStateWithNpc();
    render(<Harness initial={state} />);

    // The center header no longer freezes the pitfall-style prose; whichever
    // prose the current scene carries appears exactly once, in the right panel.
    const proseBlock = screen.queryByTestId("text-game-dynamic-prose");
    if (proseBlock) {
      const right = screen.getByTestId("text-game-right-column");
      expect(right.contains(proseBlock)).toBe(true);
      expect(screen.queryByTestId("scene-ambient")).toBeNull();
    } else {
      expect(screen.queryByTestId("scene-ambient")).toBeNull();
    }
  });

  it("shows AI output in the immersive history and hides replaced author lines (问题1)", () => {
    const state = makeStateWithNpc();
    state.eventLog = [
      ...state.eventLog,
      { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "原作者口上。" },
    ];
    useGameStateStore.setState({
      dialogueQueue: [{
        id: "command:test",
        owner: "command",
        priority: 100,
        interruptible: true,
        transcript: [
          { kind: "DIALOGUE_LINE", timestamp: 2, charaNum: 1, text: "AI 替代口上。", form: "PRINTFORML", origin: "ai" },
        ],
        choice: null,
      }],
      replacedAuthorLineKeys: ["1:DIALOGUE_LINE:1:原作者口上。"],
    });
    render(<Harness initial={state} />);

    const history = screen.getByTestId("text-game-history");
    expect(history.textContent).toContain("AI 替代口上。");
    expect(history.textContent).not.toContain("原作者口上。");
  });

  it("shows explicit safe states when no target is selected", () => {
    render(<Harness initial={makeState()} />);
    expect(screen.getByTestId("text-game-object-info").textContent).toContain("未选择对象");
    expect(screen.getByTestId("text-game-param-info").textContent).toContain("属性暂无内容");
    expect(screen.queryByTestId("status-palam")).toBeNull();
  });
});

describe("GameClient — command gate audit boundary", () => {
  const renderedCommandNos = (): number[] =>
    screen.queryAllByTestId("action-button").map((button) =>
      Number(button.getAttribute("data-command-no"))
    );

  it("normal play hides unsupported gates while retaining complete commands", () => {
    render(
      <Harness
        initial={makeStateWithNpc()}
        commandMode="normal"
      />,
    );
    const commands = renderedCommandNos();
    expect(commands).toContain(300); // compound sleep/co-sleep gate is semantic
    expect(commands).toContain(302); // extracted gate has no deferred guards
    expect(commands).toContain(495); // incomplete audit, but a real runtime gate exists
  });

  it("normal play hides commands with no extracted gate", () => {
    const state = makeStateWithNpc();
    enterHMode(state, 1);
    render(<Harness initial={state} commandMode="normal" />);
    expect(renderedCommandNos()).not.toContain(820);
  });

  it("normal play restores tea when its runtime conditions pass", () => {
    const state = makeStateWithNpc();
    state.time.tickValue = 120;
    state.master.location = "神社:居間";
    state.charas[1]!.location = "神社:居間";
    render(<Harness initial={state} commandMode="normal" />);
    expect(renderedCommandNos()).toContain(301);
  });

  it("diagnostic mode can still probe unsupported commands", () => {
    render(<Harness initial={makeStateWithNpc()} commandMode="diagnostic" />);
    expect(renderedCommandNos()).toContain(300);
  });
});

describe("GameClient — exits go through the intent stream (S1)", () => {
  it("walks from a nearby exit immediately and clears its non-blocking trail", () => {
    const s = makeState();
    s.master.location = "神社:境内";
    render(<Harness initial={s} />);
    const nearby = screen.getByRole("navigation", {name: "附近出口"});
    fireEvent.click(within(nearby).getByTitle("神社:鳥居"));
    expect(screen.getByTestId("scene-view")).toHaveAttribute("data-scene-id", "shrine-torii");
    const route = screen.getByTestId("walk-trace");
    expect(route.textContent).toContain("鳥居");
    const marker = () => route.querySelector('[aria-current="location"]')?.getAttribute("title");
    expect(marker()).toBe("神社:境内");
    act(() => { vi.advanceTimersByTime(300); });
    expect(marker()).toBe("神社:鳥居");
    expect(screen.getByTestId("excom-move")).toBeEnabled();
    act(() => { vi.advanceTimersByTime(2100); });
    expect(screen.queryByTestId("walk-trace")).toBeNull();
  });

  it("waits for the destination kojo chunk before settling a map move", async () => {
    let finishPreload!: () => void;
    const onPrepareKojoForLocations = vi.fn(() => new Promise<void>((resolve) => {
      finishPreload = resolve;
    }));
    render(<Harness onPrepareKojoForLocations={onPrepareKojoForLocations} />);

    const initialSceneId = screen.getByTestId("scene-view").getAttribute("data-scene-id");
    fireEvent.click(screen.getByTestId("excom-move"));
    const destination = document.querySelector<HTMLElement>(".colored-map__cell--clickable");
    expect(destination).toBeTruthy();
    fireEvent.click(destination!);

    expect(onPrepareKojoForLocations).toHaveBeenCalledTimes(1);
    const axis = screen.getByRole("list", { name: "移动路线" });
    expect(axis.querySelector('[aria-current="location"]')).toBe(axis.firstElementChild);
    expect(screen.getByTestId("scene-view").getAttribute("data-scene-id")).toBe(initialSceneId);

    await act(async () => finishPreload());
    expect(screen.getByTestId("scene-view").getAttribute("data-scene-id")).not.toBe(initialSceneId);
  });

  it("taking an in-shrine exit switches scene and logs a move narration", () => {
    render(<Harness />);
    // Within-map destinations are not flat-listed; the Ex_COM 移动 tool opens
    // the colored map and you click the destination cell. 神社 hub → 神社:鳥居
    // (cmd 10711) via the map. Narration is %CALLNAME-resolved at applyIntent.
    fireEvent.click(screen.getByTestId("excom-move"));
    expect(screen.getByTestId("colored-map")).toBeTruthy();
    const torii = document.querySelector(
      '.colored-map__cell--clickable[data-room="神社:鳥居"]',
    );
    expect(torii).toBeTruthy();
    fireEvent.click(torii!);
    expect(screen.getByTestId("scene-view").getAttribute("data-scene-id")).toBe("shrine-torii");
    // Phase D (#9): the SKIP_MOVE engine narrates arrival as "移动到了<房间>。"
    // (room short-name), replacing the old per-hop "移动到 神社:鳥居". Landing
    // in the immersive right-column history.
    expect(screen.getByTestId("text-game-history").textContent).toContain("移动到了鳥居");
  });

  it("cross-map travel goes through 外出 → world map (COM405 → @OTHERREGIONS)", () => {
    render(<Harness />);
    // 外出 is常驻 in Ex_COM (P1-2: previously gated to the home region only).
    // The inline cross-map exit buttons are gone — replaced by the world-map hub.
    const goOut = screen.getByTestId("excom-go-out");
    expect(goOut.textContent).toContain("外出");
    expect(
      screen.queryAllByTestId("exit-button").find((b) => b.getAttribute("data-command-no") === "10702"),
    ).toBeUndefined();
    fireEvent.click(goOut);
    // P2-c: world map now renders the COLOREDFIELD overview grid; region cells
    // are tagged by MAPID. 神社 (MAPID 0, current) is disabled; 人間の里
    // (MAPID 2, built) is clickable.
    const worldMap = screen.getByTestId("world-map");
    expect(worldMap).toBeTruthy();
    const village = screen
      .getAllByTestId("world-map-region")
      .find((r) => r.getAttribute("data-region") === "2")!;
    fireEvent.click(village);
    // 10702 moves the master to 人間之里 root → scene switches.
    expect(screen.getByTestId("scene-view").getAttribute("data-scene-id")).toBe("village-plaza");
  });

  it("keeps the selected world map visible throughout both travel preparation stages", async () => {
    const initial = makeState();
    initial.charas[67] = { charaNum: 67, location: "人間之里:寺子屋", state: emptyCharaSlotState() };
    let finishPreload!: () => void;
    let finishCommand!: () => void;
    const prepare = vi.fn(() => new Promise<void>(resolve => { finishPreload = resolve; }));
    const issue = vi.fn((_intent: AgentIntent) => new Promise<void>(resolve => { finishCommand = resolve; }));
    const client = (state: GameState) => <GameClient state={state} onIntent={issue} onPrepareKojoForLocations={prepare} />;
    const view = render(client(initial));
    fireEvent.click(screen.getByTestId("excom-go-out"));
    const village = screen.getAllByTestId("world-map-region-list").find(r => r.getAttribute("data-region") === "2")!;
    fireEvent.click(village);
    const expectWaiting = () => {
      expect(screen.getByTestId("world-map")).toHaveAttribute("aria-busy", "true");
      expect(screen.getByTestId("world-map")).toHaveTextContent("正在前往人間の里");
      expect(screen.getByTestId("world-map-close")).toBeDisabled();
      expect(village).toBeDisabled();
      expect(screen.queryByTestId("scene-view")).toBeNull();
    };
    expectWaiting();
    const bambooCell = screen.getAllByTestId("world-map-region").find(r => r.getAttribute("data-region") === "4")!;
    fireEvent.click(bambooCell);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(issue).not.toHaveBeenCalled();
    await act(async () => finishPreload());
    expect(issue).toHaveBeenCalledTimes(1);
    expectWaiting();
    await act(async () => {
      view.rerender(client(applyIntent(initial, issue.mock.calls[0]![0]).state));
      finishCommand();
    });
    expect(screen.queryByTestId("world-map")).toBeNull();
    expect(screen.getByTestId("scene-view")).toHaveAttribute("data-scene-id", "village-plaza");
    expect(screen.queryByTestId("map-departure-artwork")).toBeNull();
  });

  it("waits for deferred settlement even when the travel intent has already returned", () => {
    const initial = makeState();
    const prev = useGameStateStore.getState();
    let arrived = initial;
    const issue = (intent: AgentIntent) => {
      arrived = applyIntent(initial, intent).state;
      useGameStateStore.setState({ dialogueQueue: [{ id: "travel", owner: "command", transcript: [],
        priority: 1, interruptible: false, choice: null, aiRequestId: "pending", aiSettlesCommand: true }] });
    };
    const client = (state: GameState) => <GameClient state={state} onIntent={issue} />;
    try {
      const view = render(client(initial));
      fireEvent.click(screen.getByTestId("excom-go-out"));
      fireEvent.click(screen.getAllByTestId("world-map-region-list").find(r => r.getAttribute("data-region") === "2")!);
      expect(screen.getByTestId("world-map")).toHaveAttribute("aria-busy", "true");
      expect(screen.queryByText(/未能前往/)).toBeNull();
      act(() => {
        useGameStateStore.setState({ dialogueQueue: [] });
        view.rerender(client(arrived));
      });
      expect(screen.queryByTestId("world-map")).toBeNull();
      expect(screen.getByTestId("scene-view")).toHaveAttribute("data-scene-id", "village-plaza");
    } finally { cleanup(); useGameStateStore.setState(prev); }
  });

  it("retains the world map and allows retry when travel is not committed", async () => {
    const initial = makeState();
    initial.charas[67] = { charaNum: 67, location: "人間之里:寺子屋", state: emptyCharaSlotState() };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const prepare = vi.fn().mockRejectedValueOnce(new Error("prepare failed")).mockResolvedValue(undefined);
    const issue = vi.fn().mockResolvedValue(undefined);
    try {
      render(<GameClient state={initial} onIntent={issue} onPrepareKojoForLocations={prepare} />);
      fireEvent.click(screen.getByTestId("excom-go-out"));
      const village = screen.getAllByTestId("world-map-region-list").find(r => r.getAttribute("data-region") === "2")!;
      await act(async () => fireEvent.click(village));
      expect(issue).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("未能前往目的地");
      expect(village).not.toBeDisabled();
      await act(async () => fireEvent.click(village));
      expect(issue).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("world-map-close")).not.toBeDisabled();
      expect(screen.queryByTestId("scene-view")).toBeNull();
      fireEvent.click(screen.getByTestId("world-map-close"));
      expect(screen.getByTestId("scene-view")).toHaveAttribute("data-scene-id", "shrine");
    } finally { warn.mockRestore(); }
  });

  it("with a focused NPC, 外出 to 人間之里 issues COM405 with a date destination", () => {
    const intents: AgentIntent[] = [];
    const initial = makeStateWithNpc();
    initial.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;
    initial.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 10000;
    initial.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 1000;
    // `CAN_DATE` + `外出先から誘えるか`: 思慕, enough 気力, and inside the
    // [来訪時間, 帰宅時間) activity window.
    initial.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
    initial.charas[1]!.state.BASE[BASE_ID.気力] = 2000;
    initial.charas[1]!.state.CFLAG[CFLAG_ID.来訪時間] = 480;
    initial.charas[1]!.state.CFLAG[CFLAG_ID.帰宅時間] = 1080;
    initial.time.tickValue = 600;
    render(<RecordingHarness initial={initial} intents={intents} />);

    fireEvent.click(screen.getByTestId("excom-go-out"));
    const village = screen
      .getAllByTestId("world-map-region")
      .find((r) => r.getAttribute("data-region") === "2")!;
    fireEvent.click(village);

    const issued = intents.at(-1)!;
    expect(issued.kind).toBe("ISSUE_COMMAND");
    if (issued.kind !== "ISSUE_COMMAND") throw new Error("expected ISSUE_COMMAND");
    expect(issued.commandNo).toBe(405);
    expect(issued.target).toBe(1);
    expect(issued.promptAnswer).toEqual({ kind: "pick_one", value: 2 });
  });

  it("外出 stays in Ex_COM while inside the home map interior", () => {
    const deep = makeState();
    deep.homeLocation = "神社:自室";
    deep.master.location = "神社:居間"; // interior — no direct cross-map scene exits
    render(<Harness initial={deep} />);
    expect(screen.getByTestId("excom-go-out").textContent).toContain("外出");
    fireEvent.click(screen.getByTestId("excom-go-out"));
    expect(screen.getByTestId("world-map")).toBeTruthy();
  });

  it("P1-2: 外出 is常驻 even outside the home map (人間の里), opening the world map", () => {
    const away = makeState();
    away.homeLocation = "神社:自室";
    away.master.location = "人間之里:寺子屋";
    render(<Harness initial={away} />);
    // Previously 外出 was hidden outside the home region — now always available.
    expect(screen.getByTestId("excom-go-out").textContent).toContain("外出");
    fireEvent.click(screen.getByTestId("excom-go-out"));
    expect(screen.getByTestId("world-map")).toBeTruthy();
  });
});

describe("GameClient — mid-walk encounter prompt (实玩反馈 #9, Phase D slice 2)", () => {
  /** A state already paused on an encounter (魅魔 at 土間), dest 居間. */
  function pausedWalkState(canGreet = true): GameState {
    const s = makeState();
    s.master.location = "神社:本堂";
    s.charas = { 3: { charaNum: 3, callName: "魅魔", location: "神社:土間", state: emptyCharaSlotState() } };
    s.walkSession = {
      remaining: [],
      dest: "神社:居間",
      stepsTaken: 1,
      prevLocation: "神社:本堂",
      encounter: { location: "神社:土間", charaNum: 3, name: "魅魔", kehai: 1, canGreet },
    };
    return s;
  }

  it("renders the 无视/打招呼/停下来 prompt naming who was met", () => {
    render(<Harness initial={pausedWalkState()} />);
    const box = screen.getByTestId("walk-encounter");
    expect(box.textContent).toContain("魅魔");
    expect(screen.getByTestId("walk-progress").textContent).toContain("还剩 1 步");
    expect(screen.getByTestId("walk-progress").querySelector('[aria-current="location"]')?.getAttribute("title")).toBe("神社:土間");
    expect(screen.getByTestId("walk-encounter-portrait")).toBeTruthy();
    expect(screen.getByTestId("walk-encounter-img")).toBeTruthy();
    expect(screen.getByTestId("walk-ignore")).toBeTruthy();
    expect(screen.getByTestId("walk-greet")).toBeTruthy();
    expect(screen.getByTestId("walk-stop")).toBeTruthy();
    expect(screen.queryAllByTestId("action-button")).toHaveLength(0);
  });

  it("wires 无视 and 打招呼 to distinct walk choices", () => {
    const onResolveIgnore = vi.fn();
    render(
      <GameClient
        state={pausedWalkState()}
        onIntent={() => undefined}
        onResolveWalkEncounter={onResolveIgnore}
      />,
    );
    fireEvent.click(screen.getByTestId("walk-ignore"));
    expect(onResolveIgnore).toHaveBeenCalledWith("ignore");

    cleanup();

    const onResolveGreet = vi.fn();
    render(
      <GameClient
        state={pausedWalkState()}
        onIntent={() => undefined}
        onResolveWalkEncounter={onResolveGreet}
      />,
    );
    fireEvent.click(screen.getByTestId("walk-greet"));
    expect(onResolveGreet).toHaveBeenCalledWith("greet");
  });

  /** A walk paused at a locked 私室 door (灵梦 asleep inside), awaiting 潜入/算了. */
  function lockedDoorState(): GameState {
    const s = makeState();
    s.master.location = "神社:走廊";
    s.charas = {
      1: {
        charaNum: 1,
        callName: "灵梦",
        location: "神社:霊夢私室",
        homeLocation: "神社:霊夢私室",
        state: emptyCharaSlotState(),
      },
    };
    s.walkSession = {
      remaining: [],
      dest: "神社:霊夢私室",
      stepsTaken: 1,
      prevLocation: "神社:走廊",
      lockedDoor: { location: "神社:霊夢私室", ownerCharaNum: 1, ownerName: "灵梦" },
    };
    return s;
  }

  it("renders the 潜入/算了 prompt at a locked 私室 and blocks commands", () => {
    render(<Harness initial={lockedDoorState()} />);
    const box = screen.getByTestId("locked-door-stack");
    expect(box.querySelector('[aria-current="location"]')?.getAttribute("title")).toBe("神社:走廊");
    expect(box.textContent).toContain("已行 0 步　还剩 1 步");
    expect(box.textContent).toContain("灵梦");
    expect(screen.getByTestId("locked-door-sneak")).toBeTruthy();
    expect(screen.getByTestId("locked-door-giveup")).toBeTruthy();
    expect(screen.queryAllByTestId("action-button")).toHaveLength(0); // commands blocked
  });

  it("keeps door actions compact, gives the current visit keyboard control and preserves public check feedback", () => {
    const s = lockedDoorState();
    delete s.walkSession;
    s.master.location = "神社:居間";
    s.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10 };
    const room = "神社:霊夢私室";
    configurePrivateAccess(s, true);
    startSkipMove(s, [room], () => 10, 2);
    const visit = s.walkSession!.privateDoor!;
    s.privateAccess!.doors[room]!.locked = true;
    const resolve = vi.fn();
    const view = () => <GameClient state={s} onIntent={() => undefined} onResolveWalkEncounter={resolve} />;
    const { rerender } = render(view());
    const panel = screen.getByTestId("private-door-actions");
    expect(panel.textContent).not.toMatch(/分钟|声响|难度/);
    const actions = within(panel).getAllByRole("button");
    expect(actions.map(button => button.textContent)).toEqual(["敲门", "贴近门听声音", "尝试开门", "离开"]);
    expect(actions[0]).toHaveFocus();
    fireEvent.keyDown(actions[0]!, { key: "ArrowUp" });
    expect(actions[3]).toHaveFocus();
    act(() => useGameStateStore.setState({ pendingDoorVisit: visit }));
    try {
      expect(panel).toHaveTextContent("等候门内回应");
      expect(actions[0]).toBeDisabled();
      expect(actions[3]).toBeEnabled();
      fireEvent.keyDown(actions[3]!, { key: "Escape" });
    } finally {
      act(() => useGameStateStore.setState({ pendingDoorVisit: undefined }));
    }
    expect(resolve).toHaveBeenCalledWith("door-leave", { doorVisitId: visit.id, revision: visit.revision });
    resolvePrivateDoor(s, "door-try", () => 10);
    rerender(view());
    expect(screen.getByTestId("private-door-force")).toHaveTextContent("会发出声响");
    expect(panel.textContent).not.toContain("分钟");
    resolvePrivateDoor(s, "door-force", () => 10);
    rerender(view());
    expect(screen.getByTestId("private-door-check")).toHaveTextContent("难度 14");
    expect(screen.getByRole("img", { name: /^骰点 / })).toBeVisible();
  });

  it("算了吧 resolves the locked-door prompt and unblocks", () => {
    render(<Harness initial={lockedDoorState()} />);
    fireEvent.click(screen.getByTestId("locked-door-giveup"));
    expect(screen.queryByTestId("locked-door-sneak")).toBeNull();
    expect(screen.getByTestId("text-game-history").textContent).toContain("还是算了");
  });

  function dismissResultCardByClick(): void {
    // 2026-07-07: both `single` and `multi` result cards wait for a click —
    // no more auto-fade. The card holds until the player dismisses it.
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByTestId("walk-encounter")).toBeTruthy();
    fireEvent.click(screen.getByTestId("walk-encounter"));
    expect(screen.queryByTestId("walk-encounter")).toBeNull();
  }

  it("停下来 ends the walk at the encounter room, then the result card waits for click (single)", () => {
    render(<Harness initial={pausedWalkState()} />);
    fireEvent.click(screen.getByTestId("walk-stop"));
    expect(screen.getByTestId("walk-encounter-stack").className).toContain("walk-encounter-stack--result");
    expect(screen.getByTestId("text-game-history").textContent).toContain("陪在了魅魔身边");
    expect(screen.getByTestId("text-game-history").textContent).toContain("移动到了土間");
    dismissResultCardByClick();
  });

  it("打声招呼后继续 resumes the walk to the destination, then the result card waits for click (single)", () => {
    render(<Harness initial={pausedWalkState()} />);
    fireEvent.click(screen.getByTestId("walk-greet"));
    expect(screen.getByTestId("walk-encounter-stack").className).toContain("walk-encounter-stack--result");
    expect(screen.getByTestId("text-game-history").textContent).toContain("打了声招呼");
    expect(screen.getByTestId("text-game-history").textContent).toContain("移动到了居間");
    dismissResultCardByClick();
  });

  it("keeps the previous encounter result until clicked before showing the next person (multi)", () => {
    const s = pausedWalkState();
    s.walkSession!.remaining = ["神社:居間"];
    s.charas[4] = { charaNum: 4, callName: "魅魔二号", location: "神社:居間", state: emptyCharaSlotState() };
    render(<Harness initial={s} />);
    fireEvent.click(screen.getByTestId("walk-greet"));
    expect(screen.getByTestId("walk-encounter").textContent).toContain("魅魔");
    expect(screen.getByTestId("walk-encounter").textContent).not.toContain("魅魔二号");
    // Multi cards wait for a click (5s in, still showing).
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByTestId("walk-encounter")).toBeTruthy();
    fireEvent.click(screen.getByTestId("walk-encounter"));
    expect(screen.getByTestId("walk-encounter").textContent).toContain("魅魔二号");
    expect(screen.getByTestId("walk-greet")).toBeTruthy();
  });

  it("shows mid-walk EVENT 4 kojo below the right encounter card, then hides it on click (single)", () => {
    function KojoWalkHarness() {
      const [state, setState] = useState<GameState>(pausedWalkState());
      const onResolveWalkEncounter = (): void => {
        setState((s) => {
          const next = cloneGameState(s);
          next.walkSession = null;
          next.eventLog = [
            ...next.eventLog,
            { kind: "NARRATION", timestamp: 1, text: "向魅魔打了声招呼，继续赶路。" },
            { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 3, text: "路上小心。" },
          ];
          return next;
        });
      };
      return (
        <GameClient
          state={state}
          onIntent={() => undefined}
          onResolveWalkEncounter={onResolveWalkEncounter}
        />
      );
    }

    render(<KojoWalkHarness />);
    fireEvent.click(screen.getByTestId("walk-greet"));

    expect(screen.getByTestId("walk-encounter-kojo").textContent).toContain("路上小心");
    // The kojo stays in the encounter card, not the immersive right-column history.
    expect(screen.getByTestId("text-game-history").textContent).not.toContain("路上小心");

    dismissResultCardByClick();
    expect(screen.queryByTestId("walk-encounter-kojo")).toBeNull();
    expect(screen.getByTestId("text-game-history").textContent).not.toContain("路上小心");
  });

  it("substitutes the configured master name in mid-walk kojo", () => {
    function KojoWalkHarness() {
      const [state, setState] = useState<GameState>(() => {
        const s = pausedWalkState();
        s.master.callName = "伊川";
        return s;
      });
      const onResolveWalkEncounter = (): void => {
        setState((s) => {
          const next = cloneGameState(s);
          next.walkSession = null;
          next.eventLog = [
            ...next.eventLog,
            {
              kind: "DIALOGUE_LINE",
              timestamp: 1,
              charaNum: 3,
              text: "魅魔注意到了主人公出门的动作",
            },
          ];
          return next;
        });
      };
      return (
        <GameClient
          state={state}
          onIntent={() => undefined}
          onResolveWalkEncounter={onResolveWalkEncounter}
        />
      );
    }

    render(<KojoWalkHarness />);
    fireEvent.click(screen.getByTestId("walk-greet"));

    const text = screen.getByTestId("walk-encounter-kojo").textContent ?? "";
    expect(text).toContain("伊川出门的动作");
    expect(text).not.toContain("主人公");
  });

  it("打招呼 is disabled during 時間停止 (canGreet=false)", () => {
    render(<Harness initial={pausedWalkState(false)} />);
    expect((screen.getByTestId("walk-greet") as HTMLButtonElement).disabled).toBe(true);
  });
});

/** Click an action button by its commandNo (robust to the label's language —
 *  labels are now Chinese, sourced from Train.csv via the translation dict). */
function clickCommand(no: number): void {
  const btn = screen
    .getAllByTestId("action-button")
    .find((b) => b.getAttribute("data-command-no") === String(no));
  if (!btn) throw new Error(`no action button for command ${no}`);
  fireEvent.click(btn);
}

describe("GameClient — action interaction box (S4)", () => {
  it("highlights 带出去 before同行, then relabels it as 解除同行 without highlighting", () => {
    const state = makeStateWithNpc();
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 400;
    const view = render(<Harness initial={state} />);
    const takeAlong = () => screen.getAllByTestId("action-button")
      .find((button) => button.getAttribute("data-command-no") === "351")!;

    expect(takeAlong().textContent).toContain("带出去");
    expect(takeAlong().getAttribute("data-highlighted")).toBe("true");
    view.unmount();

    // Command availability is memoized by immutable GameState identity.
    // Use the same clone-on-write contract as production rather than mutating
    // the already-rendered state object behind the cache.
    const accompanied = cloneGameState(state);
    accompanied.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;
    render(<Harness initial={accompanied} />);
    expect(takeAlong().textContent).toContain("解除同行");
    expect(takeAlong().getAttribute("data-highlighted")).toBe("false");
  });

  it("renders a non-cancelable @MAKANAI choice from persisted game state", () => {
    const s = makeState();
    s.mobMealSession = {
      kind: "mob-meal",
      offeredAtTick: 720,
      location: "紅魔館:厨房",
      participants: [0],
      qualityRoll: 2,
    };
    render(<Harness initial={s} />);
    const prompt = screen.getByTestId("prompt-menu");
    expect(prompt.textContent).toContain("哥布林制作的料理");
    expect(within(prompt).getByRole("button", { name: "吃" })).toBeTruthy();
    expect(within(prompt).getByRole("button", { name: "拒绝" })).toBeTruthy();
    expect(within(prompt).queryByRole("button", { name: "取消" })).toBeNull();
  });

  it("renders the persisted generated-character remember choice", () => {
    const s = makeState();
    s.charas[10_000] = {
      charaNum: 10_000,
      callName: "小春",
      location: "人間之里:中央広場",
      state: emptyCharaSlotState(),
    };
    s.dynamicCharacters = {
      10_000: {
        origin: "generated", lifecycle: "transient", active: true, seed: 1,
        species: "村姑", encounterRegion: "人間之里",
        encounterSummary: "小春：相遇的村姑", createdDay: 0,
      },
    };
    s.mobGirlMemorySession = { kind: "mob-girl-memory", charaNum: 10_000, dayIndex: 0 };
    render(<Harness initial={s} />);
    const prompt = screen.getByTestId("prompt-menu");
    expect(prompt.textContent).toContain("小春");
    expect(within(prompt).getByRole("button", { name: "记得很清楚" })).toBeTruthy();
    expect(within(prompt).getByRole("button", { name: "忘记了" })).toBeTruthy();
    expect(within(prompt).queryByRole("button", { name: "取消" })).toBeNull();
  });

  it("plays a road encounter in its own frame and keeps the exit result until dismissal", () => {
    const s = makeState();
    s.outingEventSession = { kind: "outing-choice", eventId: 1, channel: "outing-return",
      startedAtTick: 0, rngSeed: 3, duelMoves: [], prompt: readDuel(s, 3, []).prompt };
    const previous = useGameStateStore.getState();
    useGameStateStore.setState({ state: s });
    render(<StoreBackedHarness />);
    expect(screen.getByTestId("outing-event-choice").textContent).toContain("第 1 / 5");
    fireEvent.click(screen.getByTestId("outing-event-option-1"));
    expect(screen.getByTestId("outing-event-choice").textContent).toContain("第 2 / 5");
    fireEvent.click(screen.getByTestId("outing-event-option-decline"));
    expect(screen.getByTestId("outing-event-result").textContent).toContain("耗时 5 分钟");
    fireEvent.click(within(screen.getByTestId("outing-event-result")).getByText("继续"));
    expect(screen.queryByTestId("outing-event-result")).toBeNull();
    cleanup();
    useGameStateStore.setState(previous);
  });

  it("keeps the morning response visible through settlement, then logs the answer", () => {
    const s = makeStateWithNpc();
    s.morningReply = { scene: "prank", day: 0, target: 1 };
    const previous = useGameStateStore.getState();
    useGameStateStore.setState({ state: s });
    render(<StoreBackedHarness />);
    fireEvent.click(screen.getByText("装作上当"));
    expect(screen.getByTestId("morning-reply").textContent).toContain("好感 +20");
    fireEvent.click(screen.getByText("开始今天的生活"));
    expect(screen.queryByTestId("morning-reply")).toBeNull();
    expect(useGameStateStore.getState().state?.eventLog.at(-1)).toMatchObject({ text: expect.stringContaining("好感 +20") });
    cleanup();
    useGameStateStore.setState(previous);
  });

  it("renders an authored outing-event scene and preserves its ASK_M labels", () => {
    const s = makeState();
    s.outingEventSession = {
      kind: "outing-choice",
      eventId: 7,
      channel: "outing-departure",
      startedAtTick: 0,
      prompt: {
        kind: "pick_one",
        question: "因幡的流动商贩在叫卖。要看看她带来的商品吗？",
        opening: [
          { kind: "narration", text: "中途，突然被因幡拦了下来……！？" },
          { kind: "dialogue", speaker: "因幡", text: "「客人，对商品有兴趣吗？」" },
        ],
        options: [
          { id: "decline", label: "无视并离开" },
          { id: 514, label: "仙香玉兎", detail: "45000 円" },
        ],
      },
    };
    render(<Harness initial={s} />);
    const prompt = screen.getByTestId("outing-event-choice");
    expect(within(prompt).getByTestId("outing-event-intro").textContent).toContain("因幡");
    expect(prompt.textContent).toContain("要看看她带来的商品吗");
    expect(within(prompt).getByRole("button", { name: "无视并离开" })).toBeTruthy();
    expect(within(prompt).getByRole("button", { name: /仙香玉兎/ })).toBeTruthy();
  });

  it("uses authored labels for an ask-yes-no outing event", () => {
    const s = makeState();
    s.outingEventSession = {
      kind: "outing-choice",
      eventId: 2,
      channel: "outing-return",
      startedAtTick: 0,
      prompt: {
        kind: "ask_yn",
        question: "狸猫们发出了参加宴会的邀请。要加入吗？",
        opening: [{ kind: "dialogue", speaker: "妖怪狸", text: "「客人要不要一起喝几杯？」" }],
        options: [
          { id: "accept", label: "参加宴会" },
          { id: "decline", label: "无视并离开" },
        ],
      },
    };
    render(<Harness initial={s} />);
    const prompt = screen.getByTestId("outing-event-choice");
    expect(within(prompt).getByRole("button", { name: "参加宴会" })).toBeTruthy();
    expect(within(prompt).getByRole("button", { name: "无视并离开" })).toBeTruthy();
  });

  it("renders dialogue lines and the selected branch in an outing result frame", () => {
    const s = makeState();
    s.outingEventSession = {
      kind: "outing-choice-result",
      eventId: 6,
      channel: "outing-return",
      startedAtTick: 0,
      answer: "rescue",
      rngSeed: 42,
      prompt: {
        kind: "ask_yn",
        question: "要救助吗？",
        options: [
          { id: "rescue", label: "救助" },
          { id: "decline", label: "不要妨碍" },
        ],
      },
      resultEvents: [
        { kind: "NARRATION", timestamp: 1, text: "你解开了陷阱。" },
        { kind: "DIALOGUE_LINE", timestamp: 2, charaNum: 0, text: "谢谢你。" },
      ],
    };
    render(<Harness initial={s} />);
    const result = screen.getByTestId("outing-event-result");
    expect(result.textContent).toContain("你的选择：救助");
    expect(result.textContent).toContain("你解开了陷阱");
    expect(result.textContent).toContain("「谢谢你。」");
    expect(result.querySelector("[data-event-kind='DIALOGUE_LINE']")).not.toBeNull();
  });

  it("renders COM626 as a souvenir grid and keeps unaffordable gifts visible", () => {
    useGameStateStore.setState({
      pendingPrompt: {
        commandNo: 626,
        target: 1,
        spec: pickOne("要给灵梦买点什么好呢……", [
          { id: 0, label: "普通礼物", detail: "评价 120 / 价格 500 円" },
          { id: 1, label: "昂贵礼物", detail: "评价 300 / 价格 50000 円", disabled: true },
          { id: -1, label: "只是看看（取消）" },
        ]),
      },
    });
    render(<Harness initial={makeStateWithNpc()} />);
    const prompt = screen.getByTestId("prompt-menu");
    expect(prompt.querySelector(".prompt-menu--souvenir")).toBeTruthy();
    expect(prompt.textContent).toContain("评价 120 / 价格 500 円");
    const disabled = within(prompt).getByRole("button", { name: /昂贵礼物/ }) as HTMLButtonElement;
    expect(disabled.disabled).toBe(true);
    expect(within(prompt).getByRole("button", { name: /只是看看/ }).className)
      .toContain("prompt-menu__btn--souvenir-cancel");
    useGameStateStore.setState({ pendingPrompt: null });
  });

  it("renders the COM444 personal information sheet before accepting a candidate", () => {
    const s = makeState();
    s.master.location = "人間之里:中央広場";
    useAiStore.getState().updateSettings({ enabled: false });
    useGameStateStore.setState({
      pendingPrompt: {
        spec: pickOne("村姑看起来怎么样？", [
          { id: "accept:0", label: "很中意" },
          { id: "cancel", label: "物色中止" },
        ]),
        commandNo: 444,
        target: 0,
        selections: [],
      },
    });
    render(<Harness initial={s} />);
    const panel = screen.getByTestId("mob-girl-candidate-panel");
    const expectedCandidate = mobGirlCandidateProfile(s, 0);
    expect(expectedCandidate).not.toBeNull();
    expect(panel.textContent).toContain(expectedCandidate!.callName);
    expect(panel.textContent).toContain("亲密偏好");
    expect(panel.textContent).toContain("相遇地点");
    expect(panel.textContent).toContain("体力");
    expect(panel.textContent).toContain("好感");
    useGameStateStore.setState({ pendingPrompt: null });
  });

  it("a real action (会話/300) opens the box and shows the prose narration (settlement stays in the background log)", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    clickCommand(300);
    const box = screen.getByTestId("interaction-box");
    const stream = within(box).getByTestId("interaction-stream");
    // The player-facing NARRATION is the prose action line. Settlement deltas
    // (好感度 ±N) are recorded as background STATUS_MESSAGE events and do NOT
    // surface in the UI stream ("不要在用户界面上显示结算结果，后面记录就行").
    expect(stream.textContent).toContain("说着话");
    expect(stream.textContent).not.toContain("好感度");
  });

  it("the box is a reaction reader: close it, then pick the next action from the bottom bar (Slice 9b)", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    clickCommand(300);
    // The box no longer carries its own command grid (that was the
    // "hundreds of commands in a popup" bug). It only has a close button.
    const box = screen.getByTestId("interaction-box");
    expect(within(box).queryAllByTestId("interaction-action-button")).toHaveLength(0);
    // Close the box, then issue a second action from the bottom bar.
    fireEvent.click(screen.getByTestId("interaction-exit-button"));
    expect(screen.queryByTestId("interaction-box")).toBeNull();
    clickCommand(310); // 摸屁股 — no intimacy gate, available at 亲热=0
    expect(screen.getByTestId("interaction-box")).toBeTruthy();
    // The reopened box shows the new action's reaction.
    expect(screen.getByTestId("interaction-stream").querySelectorAll("p").length).toBeGreaterThan(0);
  });

  it("the box shows only the sub-loop tail, not prior history", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    clickCommand(300);
    const stream = screen.getByTestId("interaction-stream");
    // The boot "ready" line predates the box and must not appear in it.
    expect(stream.textContent).not.toContain("ready");
  });

  it("escape closes the box and returns to the scene", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    clickCommand(300);
    expect(screen.queryByTestId("interaction-box")).not.toBeNull();
    fireEvent.click(screen.getByTestId("interaction-exit-button"));
    expect(screen.queryByTestId("interaction-box")).toBeNull();
    // The scene is still there.
    expect(screen.getByTestId("scene-view")).toBeTruthy();
  });
});

describe("GameClient — footer 上回指令 / PREVCOM (P-31, Wave 7)", () => {
  it("is absent before any command is issued", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    expect(screen.queryByTestId("prev-command-footer")).toBeNull();
  });

  it("shows the label of the most recently issued command", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    clickCommand(300); // 会话
    const footer = screen.getByTestId("prev-command-footer");
    expect(footer.textContent).toContain("上回指令");
    expect(footer.textContent).toContain("会话");
  });

  it("updates to the latest command across multiple actions", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    clickCommand(300); // 会话
    fireEvent.click(screen.getByTestId("interaction-exit-button"));
    clickCommand(310); // 摸屁股 — no intimacy gate, available at 亲热=0
    const footer = screen.getByTestId("prev-command-footer");
    expect(footer.textContent).toContain("摸屁股");
    expect(footer.textContent).not.toContain("会话");
  });
});

describe("GameClient — multi-map interaction", () => {
  it("village residents are interactable in their own map (not gated on 霊夢)", () => {
    render(<Harness initial={makeVillageStateWithNpc()} />);
    // 慧音 is present at 寺子屋 → the action menu (会话/300) is offered even
    // though 霊夢 is NOT here. Previously this was gated on reimuPresent.
    const talk = screen
      .getAllByTestId("action-button")
      .find((b) => b.getAttribute("data-command-no") === "300");
    expect(talk).toBeTruthy();
    // Her portrait renders with the real callName.
    const portraits = screen.getAllByTestId("scene-portrait");
    const keine = portraits.find((p) => p.getAttribute("data-chara") === "67");
    expect(keine).toBeTruthy();
    expect(keine!.textContent).toContain("慧音");
  });

  it("会話 on a village NPC resolves through real settlement (prose in UI, 好感度 in background only)", () => {
    render(<Harness initial={makeVillageStateWithNpc()} />);
    clickCommand(300);
    const stream = screen.getByTestId("interaction-stream");
    // Real settlement ran on 慧音 (target 67); the player sees the prose
    // narration, NOT the 好感度 delta (that's a background STATUS_MESSAGE).
    expect(stream.textContent).toContain("说着话");
    expect(stream.textContent).not.toContain("好感度");
  });

  it("the default action target is the first present village NPC", () => {
    const intents: AgentIntent[] = [];
    render(<RecordingHarness initial={makeVillageStateWithNpc()} intents={intents} />);
    clickCommand(300);
    const cmd = intents.find(
      (i): i is Extract<AgentIntent, { kind: "ISSUE_COMMAND" }> =>
        i.kind === "ISSUE_COMMAND" && i.commandNo === 300,
    );
    expect(cmd).toBeTruthy();
    expect(cmd!.target).toBe(67);
  });

  it("clicking a roster name switches the staged portrait and actual command target", () => {
    // Two village NPCs present at 寺子屋: 慧音 (67) + 阿求 (80). Default
    // target is 67 (ascending charaNum). Clicking 阿求's name makes
    // her the target of the next 会話.
    const s = makeVillageStateWithNpc();
    s.charas[80] = {
      charaNum: 80,
      callName: "阿求",
      location: "人間之里:寺子屋",
      state: emptyCharaSlotState(),
    };
    const intents: AgentIntent[] = [];
    render(<RecordingHarness initial={s} intents={intents} />);
    expect(screen.getAllByTestId("scene-portrait").map(p => p.dataset.chara)).toEqual(["67", "80"]);
    const akyuu = screen.getAllByTestId("scene-roster-name").find(p => p.dataset.chara === "80")!;
    fireEvent.click(akyuu);
    expect(akyuu.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByTestId("scene-portrait").map(p => p.dataset.chara)).toEqual(["80", "67"]);
    clickCommand(300);
    const cmd = intents.find(
      (i): i is Extract<AgentIntent, { kind: "ISSUE_COMMAND" }> =>
        i.kind === "ISSUE_COMMAND" && i.commandNo === 300,
    );
    expect(cmd!.target).toBe(80);
  });
});

describe("GameClient — @COM_ABLE gating (UI review 2026-06-20)", () => {
  /** Is command `no` rendered as an action button right now (any group)? */
  function shows(no: number): boolean {
    return screen
      .queryAllByTestId("action-button")
      .some((b) => b.getAttribute("data-command-no") === String(no));
  }

  // A state with master 気力>0 but 亲热=0 (game start): the faithful gates
  // should hide intimacy-gated commands. Use an INDOOR room (居間) — the game
  // starts there — so indoor-gated commands (膝枕 等) aren't hidden by location.
  function freshState(): GameState {
    const s = makeStateWithNpc(); // master 気力 already seeded by makeState
    s.master.location = "神社:居間";
    s.charas[1]!.location = "神社:居間";
    // 亲热 left at 0.
    return s;
  }

  it("at 亲热=0, sekuhara shows only 摸屁股(310)+掀裙子(330), not 摸头/抱き付く/キス", () => {
    render(<Harness initial={freshState()} commandMode="normal" />);
    // expand Ex_COM if present so we're not hidden by the collapse
    const more = screen.queryByRole("button", { name: /更多/ });
    if (more) fireEvent.click(more);
    expect(shows(310)).toBe(true); // 摸屁股 — no intimacy gate
    expect(shows(330)).toBe(true); // 掀裙子 — no intimacy gate
    expect(shows(309)).toBe(false); // 摸头 — needs 亲热>=1
    expect(shows(311)).toBe(false); // 抱き付く — needs 亲热>=2
    expect(shows(312)).toBe(false); // キス — needs 亲热>=2
  });

  it("restores both everyday touch commands when the sekuhara filter is turned back on", () => {
    render(<Harness initial={freshState()} commandMode="normal" />);
    const filter = screen.getAllByTestId("filter-toggle").find(b => b.getAttribute("data-toggle-id") === "837")!;
    expect(filter.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(filter);
    expect(shows(310)).toBe(false);
    expect(shows(330)).toBe(false);
    expect(filter.title).toContain("已隐藏");
    fireEvent.click(filter);
    expect(shows(310)).toBe(true);
    expect(shows(330)).toBe(true);
  });

  it("照料(335) and 战斗训练(411) are hidden in a normal room", () => {
    render(<Harness initial={freshState()} />);
    const more = screen.queryByRole("button", { name: /更多/ });
    if (more) fireEvent.click(more);
    // 照料 needs a passed-out-drunk target (unmodeled → blocked);
    // 战斗训练 needs a training-capable room (居間 isn't one).
    expect(shows(335)).toBe(false);
    expect(shows(411)).toBe(false);
  });

  it("膝枕(336) hidden until 亲热>=2, shown once seeded", () => {
    render(<Harness initial={freshState()} />);
    let more = screen.queryByRole("button", { name: /更多/ });
    if (more) fireEvent.click(more);
    expect(shows(336)).toBe(false);
    cleanup();
    const s = freshState();
    // 亲热 is derived on demand from the target's 態度 (INFO.ERB), not a stored
    // master TCVAR. 好感度 60000 + neutral 信頼度 400 → 態度 2 → 亲热 2.
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
    s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 400;
    render(<Harness initial={s} />);
    more = screen.queryByRole("button", { name: /更多/ });
    if (more) fireEvent.click(more);
    expect(shows(336)).toBe(true);
  });

  it("hides date-only commands outside a date, including COM626 at a gift shop", () => {
    const s = makeStateWithNpc();
    s.master.location = "绁炵ぞ:澧冨唴";
    s.charas[1]!.location = "绁炵ぞ:澧冨唴";
    render(<Harness initial={s} />);
    expect(shows(626)).toBe(false);
  });

  it("keeps COM626 unavailable for the shopkeeper while retaining conversation at 香霖堂", () => {
    render(<Harness initial={makeKourindouStateWithRinnosuke()} />);
    const more = screen.queryByRole("button", { name: /更多/ });
    if (more) fireEvent.click(more);
    expect(shows(626)).toBe(false);
    expect(shows(300)).toBe(true);
  });

  it("exposes chicken-coop COM499 where its garden gate passes", () => {
    const s = makeStateWithNpc();
    s.master.location = "神社:庭";
    s.charas[1]!.location = "神社:庭";
    render(<Harness initial={s} />);
    expect(shows(499)).toBe(true);
  });

});

describe("GameClient — H-mode command visibility (Slice 9b)", () => {
  it("enters H from COM350 with queued kojo without reopening the modal", () => {
    const initial = makeStateWithNpc();
    initial.charas[1]!.state.TALENT[TALENT_ID.合意誤認] = 1;
    initial.charas[1]!.state.TALENT[TALENT_ID.風騷] = 1;
    const onIntent = (intent: AgentIntent) => {
      const next = applyIntent(initial, intent).state;
      expect(next.training?.target).toBe(1);
      useGameStateStore.setState({ dialogueQueue: [{
        id: "command:h-entry", owner: "command", priority: 100,
        interruptible: false, choice: null,
        transcript: [
          ...next.eventLog.slice(initial.eventLog.length).filter((event) => event.kind === "COMMAND_ISSUED"),
          { kind: "DIALOGUE_LINE", timestamp: 2, charaNum: 1, text: "进入时的口上。" },
        ],
      }] });
      view.rerender(<GameClient state={next} onIntent={onIntent} />);
    };
    const view = render(<GameClient state={initial} onIntent={onIntent} />);
    fireEvent.click(screen.getAllByTestId("action-button")
      .find((button) => button.getAttribute("data-command-no") === "350")!);

    expect(screen.getByTestId("h-session-view")).toBeTruthy();
    expect(useSceneStore.getState().interaction.open).toBe(false);
    expect(screen.queryByTestId("interaction-box")).toBeNull();
    expect(screen.getByTestId("h-session-narrative").textContent).toContain("进入时的口上。");
  });

  it("acknowledges completed inline H kojo before the next command", () => {
    const state = makeStateWithNpc();
    enterHMode(state, 1);
    useGameStateStore.setState({ dialogueQueue: [{
      id: "command:h-previous", owner: "command", priority: 100,
      interruptible: false, choice: null,
      transcript: [{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "上一次口上。" }],
    }] });
    render(<Harness initial={state} />);
    expect(screen.getByTestId("h-session-narrative").textContent).toContain("上一次口上。");
    fireEvent.click(screen.getAllByTestId("action-button")
      .find((button) => button.getAttribute("data-command-no") === "826")!);
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(0);
    expect(screen.getByTestId("h-session-narrative").textContent).toContain("上一次口上。");
    expect(screen.getByTestId("h-session-narrative").textContent).toContain("开始挑逗。");
    expect(useSceneStore.getState().interaction.open).toBe(false);
  });

  it("renders command narration once when its transcript overlaps interleaved settlement events", () => {
    const initial = makeStateWithNpc();
    enterHMode(initial, 1);
    const onIntent = vi.fn();
    const view = render(<GameClient state={initial} onIntent={onIntent} />);
    const narration = { kind: "NARRATION" as const, timestamp: 1, text: "本回合动作完成。" };
    const status = { kind: "STATUS_MESSAGE" as const, timestamp: 1, source: "system" as const, text: "好感度 +1" };
    useGameStateStore.setState({ dialogueQueue: [{
      id: "command:h-overlap", owner: "command", priority: 100,
      interruptible: false, choice: null, transcript: [narration],
    }] });
    view.rerender(<GameClient state={{ ...initial, eventLog: [...initial.eventLog, narration, status] }} onIntent={onIntent} />);
    expect(screen.getByTestId("h-session-narrative").textContent).toBe(narration.text);
  });

  it("keeps one scene and one tool rail through H entry and restores the same map on return", () => {
    const state = makeStateWithNpc();
    state.master.location = state.charas[1]!.location = "神社:境内";
    enterHMode(state, 1);
    render(<Harness initial={state} />);
    const stage = screen.getByTestId("h-session-scene");
    expect(screen.queryByTestId("scene-view")).toBeNull();
    const bg = within(stage).getByTestId("ascii-backdrop").getAttribute("data-scene-id");
    expect(bg).toBeTruthy();
    fireEvent.click(within(stage).getByTestId("h-background"));
    expect(screen.queryByTestId("ascii-backdrop")).toBeNull();
    fireEvent.click(within(stage).getByTestId("h-background"));
    expect(screen.getByTestId("excom-row")).toBeVisible();
    expect(screen.getByTestId("excom-move")).toBeDisabled();
    fireEvent.click(screen.getByTestId("h-exit-999"));
    expect(screen.getByTestId("h-session-close")).toBeVisible();
    fireEvent.click(screen.getByTestId("h-session-close"));
    expect(screen.getByTestId("scene-view")).toHaveAttribute("data-scene-id", bg);
    expect(screen.getByTestId("excom-move")).toBeEnabled();
  });

  it("keeps the same tool collapse setting when the session switches command surfaces", () => {
    const state = makeStateWithNpc();
    const training = structuredClone(state);
    enterHMode(training, 1);
    const onIntent = vi.fn();
    const client = (value: GameState) => <GameClient state={value} onIntent={onIntent} />;
    const { rerender } = render(client(state));
    fireEvent.click(screen.getByTestId("excom-collapse"));
    rerender(client(training));
    expect(screen.getByTestId("h-session-view")).toContainElement(screen.getByTestId("excom-row"));
    expect(screen.getByTestId("excom-collapse")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("excom-tools")).toBeNull();

    rerender(client(state));
    expect(screen.getByTestId("excom-collapse")).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByTestId("excom-collapse"));
    expect(screen.getByTestId("excom-move")).toBeEnabled();
    expect(onIntent).not.toHaveBeenCalled();
  });

  it("restores a dedicated H session with one target, status and one command filter row", () => {
    const state = makeStateWithNpc();
    state.charas[1]!.callName = "灵梦";
    enterHMode(state, 1);

    render(<Harness initial={state} />);

    expect(screen.getByTestId("h-session-view").textContent).toContain("灵梦");
    expect(screen.getByTestId("h-session-view").textContent).not.toContain("与灵梦的会话");
    expect(screen.getByTestId("h-session-view").textContent).not.toContain("うふふ");
    expect(screen.getByTestId("h-session-portrait").getAttribute("data-chara")).toBe("1");
    expect(screen.getAllByTestId("status-h-session")).toHaveLength(1);
    expect(screen.queryByTestId("h-session-categories")).toBeNull();
    expect(screen.queryByTestId("h-session-history")).toBeNull();
    expect(screen.getByTestId("command-filter-row")).toBeTruthy();
    expect(screen.getByTestId("h-exit-999")).toBeTruthy();
    expect(screen.getByTestId("h-ai-settings")).toBeTruthy();
    for (const commandNo of [95, 700, 702, 703, 706, 712]) {
      expect(screen.queryAllByTestId("action-button").some((button) => button.getAttribute("data-command-no") === String(commandNo))).toBe(false);
    }
  });

  it("names the teasing control from the live equipment state", () => {
    const state = makeStateWithNpc();
    enterHMode(state, 1);
    const view = render(<Harness initial={state} />);
    expect(screen.getAllByTestId("action-button")
      .find((button) => button.getAttribute("data-command-no") === "826")?.textContent).toContain("挑逗");
    view.unmount();

    state.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;
    render(<Harness initial={state} />);
    expect(screen.getAllByTestId("action-button")
      .find((button) => button.getAttribute("data-command-no") === "826")?.textContent).toContain("结束挑逗");
  });

  it("appends H command text while preserving the previous command result", () => {
    const state = makeStateWithNpc();
    enterHMode(state, 1);
    render(<Harness initial={state} />);
    const teasing = screen.getAllByTestId("action-button")
      .find((button) => button.getAttribute("data-command-no") === "826");
    expect(teasing).toBeTruthy();
    fireEvent.click(teasing!);

    expect(screen.getByTestId("h-session-narrative").textContent).toContain("开始挑逗。");
    expect(screen.queryByTestId("interaction-box")).toBeNull();
    expect(screen.getByTestId("h-session-narrative").textContent).toContain("开始挑逗。");
    expect(screen.getAllByTestId("action-button")
      .find((button) => button.getAttribute("data-command-no") === "826")?.textContent).toContain("结束挑逗");

    fireEvent.click(screen.getAllByTestId("action-button")
      .find((button) => button.getAttribute("data-command-no") === "826")!);
    expect(screen.getByTestId("h-session-narrative").textContent).toContain("开始挑逗。");
    expect(screen.getByTestId("h-session-narrative").textContent).toContain("结束挑逗。");
  });

  it("leaves H mode without opening a nested interaction box", () => {
    const state = makeStateWithNpc();
    enterHMode(state, 1);
    render(<Harness initial={state} />);

    fireEvent.click(screen.getByTestId("h-exit-999"));

    expect(screen.queryByTestId("interaction-box")).toBeNull();
    expect(screen.getByTestId("h-session-view")).toBeTruthy();
    fireEvent.click(screen.getByTestId("h-session-close"));
    expect(screen.queryByTestId("h-session-view")).toBeNull();
    expect(screen.getByTestId("game-client").className).not.toContain("game-client--h-session");
  });

  /** Is command `no` rendered as an action button right now? */
  function hasCommand(no: number): boolean {
    return screen
      .queryAllByTestId("action-button")
      .some((b) => b.getAttribute("data-command-no") === String(no));
  }

  it("sex acts (正常位/60) are NOT shown on the everyday page", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    // 60 正常位 is a うふふ-only position command. With no うふふ flag set it
    // must not surface — eraTW hides sexual commands outside 調教.
    expect(hasCommand(60)).toBe(false);
  });

  it("keeps anal caress (COM314) in the H session despite its upstream daily folder", () => {
    const everyday = makeStateWithNpc();
    render(<Harness initial={everyday} />);
    expect(hasCommand(314)).toBe(false);

    cleanup();
    const training = makeStateWithNpc();
    training.master.state.BASE[BASE_ID.体力] = 2000;
    training.master.state.BASE[BASE_ID.気力] = 2000;
    training.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
    training.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 400;
    enterHMode(training, 1);
    expect(liveAvailableCommands(training, 1, "diagnostic").find((entry) => entry.commandNo === 314)?.reason)
      .toBeUndefined();
    render(<Harness initial={training} />);
    expect(hasCommand(314)).toBe(true);

    const occupied = makeStateWithNpc();
    occupied.master.state.BASE[BASE_ID.体力] = 2000;
    occupied.master.state.BASE[BASE_ID.気力] = 2000;
    occupied.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
    occupied.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 400;
    occupied.charas[1]!.state.TEQUIP[TEQUIP_ID.Ａ性交] = 0;
    enterHMode(occupied, 1);
    expect(liveAvailableCommands(occupied, 1, "diagnostic").find((entry) => entry.commandNo === 314))
      .toMatchObject({ usable: false, reason: { message: "肛门已在使用中。" } });
  });

  it("does not leak untagged 80-99 training commands onto everyday Act_COM", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    for (const commandNo of [88, 90, 91, 92, 93, 94, 95]) {
      expect(hasCommand(commandNo)).toBe(false);
    }
  });

  it("keeps unmodelled position commands hidden in clean H mode", () => {
    const s = makeStateWithNpc();
    // Enter うふふ on both master + target (COMF356 ERB 40-41 sets both).
    enterHMode(s, 1);
    render(<Harness initial={s} />);
    // Position/insertion/equipment state is not modelled for command 60 yet.
    // H-family membership alone must not expose it.
    expect(hasCommand(60)).toBe(false);
  });

  it("keeps the position filter available without exposing command 60", () => {
    const s = makeStateWithNpc();
    enterHMode(s, 1);
    render(<Harness initial={s} />);
    expect(hasCommand(60)).toBe(false);
    // Press [Ｖ] → filter off → V-class commands (正常位) hidden.
    const vBtn = screen
      .queryAllByTestId("filter-toggle")
      .find((b) => b.getAttribute("data-toggle-id") === "831");
    expect(vBtn).toBeTruthy();
    fireEvent.click(vBtn!);
    expect(hasCommand(60)).toBe(false);
  });

  it("shows the upstream ＳＭ filter only during training and filters SM commands", () => {
    const state = makeStateWithNpc();
    const view = render(<Harness initial={state} />);
    expect(
      screen.queryAllByTestId("filter-toggle")
        .some((button) => button.getAttribute("data-toggle-id") === "836"),
    ).toBe(false);

    view.unmount();
    enterHMode(state, 1);
    render(<Harness initial={state} />);
    const smButton = screen.queryAllByTestId("filter-toggle")
      .find((button) => button.getAttribute("data-toggle-id") === "836");
    expect(smButton).toBeTruthy();
    expect(hasCommand(100)).toBe(false);
    fireEvent.click(smButton!);
    expect(hasCommand(100)).toBe(false);
  });

  it("keeps deferred H commands hidden without a command-level menu gate", () => {
    const s = makeStateWithNpc();
    // P-23: 亲热強度≥2 gate — derived from the target's 態度, so seed the
    // target's 好感度 + trust rather than a stored master TCVAR.
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
    s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 400;
    enterHMode(s, 1); // 357 is うふふ-gated.
    render(<Harness initial={s} />);
    expect(hasCommand(357)).toBe(false);
  });

  it("shows bathroom play only behind its location gate and settles the visible action", () => {
    const outsideBath = makeStateWithNpc();
    outsideBath.charas[1]!.state.ABL[ABL_ID.従順] = 2;
    outsideBath.items = { 38: 1 };
    enterHMode(outsideBath, 1);
    const outsideView = render(<Harness initial={outsideBath} />);
    expect(hasCommand(187)).toBe(false);
    outsideView.unmount();
    const bypassAttempt = applyIntent(outsideBath, {
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 187,
    });
    expect(isEquipped(bypassAttempt.state.charas[1]!, TEQUIP_ID.浴室PLAY)).toBe(false);
    expect(bypassAttempt.appended.some((event) =>
      event.kind === "STATUS_MESSAGE" && event.text.includes("温水泳池或待客室"),
    )).toBe(true);

    const inGuestRoom = makeStateWithNpc();
    inGuestRoom.master.location = OMANEKI_PLACE;
    inGuestRoom.charas[1]!.location = OMANEKI_PLACE;
    inGuestRoom.charas[1]!.state.ABL[ABL_ID.従順] = 2;
    inGuestRoom.charas[1]!.state.BASE[BASE_ID.気力] = 30;
    inGuestRoom.items = { 38: 1 };
    enterHMode(inGuestRoom, 1);
    let issuedIntent: AgentIntent | undefined;
    render(
      <GameClient
        state={inGuestRoom}
        onIntent={(intent) => { issuedIntent = intent; }}
      />,
    );
    const action = screen
      .queryAllByTestId("action-button")
      .find((button) => button.getAttribute("data-command-no") === "187");
    expect(action?.textContent).toContain("浴室PLAY");
    fireEvent.click(action!);
    expect(issuedIntent).toMatchObject({ kind: "ISSUE_COMMAND", commandNo: 187, target: 1 });
    const result = applyIntent(inGuestRoom, issuedIntent!);
    expect(result.validation.ok).toBe(true);
    expect(isEquipped(result.state.charas[1]!, TEQUIP_ID.浴室PLAY)).toBe(true);
    expect(result.appended.some((event) => event.kind === "NARRATION" && event.text.includes("浴室PLAY"))).toBe(true);
  });
});

describe("GameClient — Ex_COM utility row (Parity QA P-1)", () => {
  it("renders the Ex_COM collapse + 移动 (opens the map page to pick a spot)", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    expect(screen.getByTestId("excom-row")).toBeTruthy();
    expect(screen.getByTestId("excom-collapse")).toBeTruthy();
    // Ex_COM 移动 (faithful original placement, user request): present where a
    // map exists, and clicking it opens the colored map page (selectable cells).
    expect(screen.queryByTestId("colored-map")).toBeNull();
    fireEvent.click(screen.getByTestId("excom-move"));
    expect(screen.getByTestId("colored-map")).toBeTruthy();
    // 移动 is NOT a settlement action-button (no 400 in the grid).
    const grid400 = screen
      .queryAllByTestId("action-button")
      .some((b) => b.getAttribute("data-command-no") === "400");
    expect(grid400).toBe(false);
  });


  it("keeps move and world travel available in generated map regions", () => {
    const forestRoot = Object.entries(GENERATED_MAP_ID_BY_PREFIX)
      .find(([, mapId]) => mapId === 5)![0];
    const state = makeState();
    state.master.location = forestRoot;

    render(<Harness initial={state} />);
    expect(screen.getByTestId("excom-move")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-go-out"));
    expect(screen.getByTestId("world-map")).toBeTruthy();
  });
  it("collapsing Ex_COM hides its movement tool", () => {
    const s = makeStateWithNpc();
    s.charas[2] = { charaNum: 2, callName: "魔理沙", location: "神社", state: emptyCharaSlotState() };
    render(<Harness initial={s} />);
    expect(screen.queryByTestId("excom-move")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-collapse"));
    expect(screen.queryByTestId("excom-move")).toBeNull();
  });

  it("does not show a separate change-target tool", () => {
    const s = makeStateWithNpc();
    s.charas[2] = { charaNum: 2, callName: "魔理沙", location: "神社", state: emptyCharaSlotState() };
    render(<Harness initial={s} />);
    expect(screen.queryByTestId("excom-cycle-target")).toBeNull();
    expect(screen.queryByTestId("immersive-target-button")).toBeNull();
  });
});

describe("GameClient — Ex_COM display panels", () => {
  it("所在地察觉 is always available and lists only characters on the current map", () => {
    const state = makeStateWithNpc();
    state.charas[1]!.callName = "灵梦";
    state.charas[2] = { charaNum: 2, callName: "咲夜", location: "紅魔館:大厅", state: emptyCharaSlotState() };
    render(<Harness initial={state} />);
    expect(screen.getByTestId("excom-whereabouts")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("excom-whereabouts"));
    const panel = screen.getByTestId("excom-whereabouts-body");
    expect(panel).toHaveTextContent("灵梦");
    expect(panel).not.toHaveTextContent("咲夜");
  });

  it("opens the existing master ability panel from the sidebar even without a target", () => {
    render(<Harness initial={makeState()} />);
    fireEvent.click(within(screen.getByTestId("text-game-status-info")).getByRole("button", { name: /主角状态/ }));
    expect(screen.getByTestId("excom-ability")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-panel-close"));
    expect(screen.queryByTestId("excom-panel")).toBeNull();
  });

  it("能力显示(主角)/日历/污渍显示 always show and open their panel", () => {
    render(<Harness initial={makeState()} />);
    // all three persistent display tools render even with no NPC present
    fireEvent.click(screen.getByTestId("excom-ability-master"));
    expect(screen.getByTestId("excom-ability")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-panel-close"));
    expect(screen.queryByTestId("excom-panel")).toBeNull();

    fireEvent.click(screen.getByTestId("excom-calendar"));
    expect(screen.getByTestId("excom-calendar-body")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-panel-close"));

    fireEvent.click(screen.getByTestId("excom-yogore"));
    expect(screen.getByTestId("excom-yogore-body")).toBeTruthy();
  });

  it("能力显示(对象) shows only with a focused NPC and opens the target panel", () => {
    const { unmount } = render(<Harness initial={makeState()} />);
    expect(screen.queryByTestId("excom-ability-target")).toBeNull(); // no NPC
    unmount();
    render(<Harness initial={makeStateWithNpc()} />);
    fireEvent.click(screen.getByTestId("excom-ability-target"));
    expect(screen.getByTestId("excom-ability")).toBeTruthy();
  });

  it("道具确认 opens the living panel and exposes modelled dish freshness", () => {
    const state = makeStateWithNpc();
    state.dish = seedDish({ name: "热汤", type: "主食", maxLimit: 100, limit: 100 });
    render(<Harness initial={state} />);
    fireEvent.click(screen.getByTestId("excom-items"));
    expect(screen.getByTestId("excom-living-body")).toHaveTextContent("100/100（刚做好）");
  });

  it("collapsing Ex_COM hides the display tools", () => {
    render(<Harness initial={makeState()} />);
    expect(screen.queryByTestId("excom-calendar")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-collapse"));
    expect(screen.queryByTestId("excom-calendar")).toBeNull();
  });
});

describe("GameClient — time-stop control in the TSP row (Parity QA P-16)", () => {
  it("shows the 时停 enter button (not the release one) when time is NOT stopped", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    expect(screen.queryByTestId("status-bar-timestop")).toBeNull();
    expect(screen.getByTestId("status-bar-timestart")).toBeTruthy();
  });

  it("shows the 解除时停 release button while 時間停止 (FLAG:70) is active", () => {
    const s = makeStateWithNpc();
    s.flagStore[70] = 1;
    render(<Harness initial={s} />);
    expect(screen.getByTestId("status-bar-timestop")).toBeTruthy();
    expect(screen.queryByTestId("status-bar-timestart")).toBeNull();
  });

  it("clicking 解除时停 issues COM999 and clears the stop (button disappears)", () => {
    const s = makeStateWithNpc();
    s.flagStore[70] = 1;
    render(<Harness initial={s} />);
    const btn = screen.getByTestId("status-bar-timestop");
    fireEvent.click(btn);
    // applyIntent ran COM999 → FLAG:70 cleared → the release button is gone,
    // the enter button is back.
    expect(screen.queryByTestId("status-bar-timestop")).toBeNull();
    expect(screen.getByTestId("status-bar-timestart")).toBeTruthy();
  });

  it("時間停止 (355) is NOT in the Act_COM grid (lives in the TSP row)", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    const inGrid = screen
      .queryAllByTestId("action-button")
      .some((b) => b.getAttribute("data-command-no") === "355");
    expect(inGrid).toBe(false);
  });
});

describe("GameClient — master-only commands with no NPC (Parity QA P-10)", () => {
  function hasCommand(no: number): boolean {
    return screen
      .queryAllByTestId("action-button")
      .some((b) => b.getAttribute("data-command-no") === String(no));
  }

  it("still shows master-only commands (待つ/440) when no NPC is present", () => {
    // makeState() has charas: {} — no NPC. The command grid must NOT vanish:
    // master-only commands (requiresTarget:false) still show, because the
    // upstream loop doesn't gate on TARGET (QOL_USERCOM.ERB:13-50).
    render(<Harness initial={makeState()} />);
    // The command grid is present (not gated out).
    expect(screen.getByTestId("command-grid")).toBeTruthy();
    // 待つ (440, requiresTarget:false) is offered with no NPC at the map
    // entrance/root. Its gate is requiresMasterStamina + notWhileTimeStopped
    // + requiresWaitSpot, and makeState seeds 気力=88 at 神社 root, so it passes.
    // (休憩/403 is NOT used here
    // because it carries a requiresPrivateRoom gate that correctly blocks it
    // at the outdoor 神社 hub — that's faithful, not the P-10 bug.)
    expect(hasCommand(440)).toBe(true);
  });

  it("hides target-directed commands (会話/300) when no NPC is present", () => {
    render(<Harness initial={makeState()} />);
    // 会話 needs a target → blocked at target 0 → not shown.
    expect(hasCommand(300)).toBe(false);
  });

  it("shows a readable label for COM419 水汲み when available", () => {
    const s = makeState();
    s.master.location = "神社:手水舎";
    render(<Harness initial={s} />);
    const drawWater = screen
      .getAllByTestId("action-button")
      .find((b) => b.getAttribute("data-command-no") === "419");
    expect(drawWater?.textContent).toContain("打水");
  });

  it("renders COM368's runtime free-action label in the frontend command grid", () => {
    const s = makeStateWithNpc();
    s.charas[1]!.state.TALENT[TALENT_ID.音楽知識] = 1;
    s.freeActions = { 1: { type: 8, remainingMinutes: 20 } };
    render(<Harness initial={s} />);
    const companion = screen
      .getAllByTestId("action-button")
      .find((b) => b.getAttribute("data-command-no") === "368");
    expect(companion?.textContent).toContain("协同合奏");
  });

  function readyShrineDuel() {
    const s = makeStateWithNpc();
    s.master.location = "神社:境内";
    s.master.state.BASE[BASE_ID.体力] = 2000;
    s.master.state.BASE[BASE_ID.気力] = 2000;
    s.charas[1]!.callName = "灵梦";
    s.charas[1]!.location = "神社:境内";
    s.charas[1]!.state.ABL[ABL_ID.战斗能力] = 1;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 2000;
    s.charas[1]!.state.BASE[BASE_ID.気力] = 2000;
    return s;
  }

  it.each([411, 480] as const)("fades into the shrine battle for COM%i without issuing a text command first", (commandNo) => {
    const prev = useGameStateStore.getState();
    const s = readyShrineDuel();
    s.danmakuBestPhase = { 1: 3 };
    s.master.state.ABL[ABL_ID.战斗能力] = 4;
    useGameStateStore.setState({ state: s });
    try {
      render(<StoreBackedHarness />);
      const button = screen.getAllByTestId("action-button")
        .find((b) => b.getAttribute("data-command-no") === String(commandNo));
      expect(button).toBeTruthy();
      fireEvent.click(button!);
      const current = useGameStateStore.getState().state!;
      expect(current.danmakuBattle?.config).toMatchObject({
        mode: commandNo === 411 ? "training" : "duel", pattern: "reimu", target: 1, attackPower: 10,
        ...(commandNo === 411 ? { trainingPhase: 3 } : {}),
      });
      expect(current.time.tickValue).toBe(s.time.tickValue);
      expect(current.eventLog).toEqual(s.eventLog);
      expect(useSceneStore.getState().screen).toBe("mainGame");
      act(() => { vi.advanceTimersByTime(300); });
      expect(useSceneStore.getState().screen).toBe("danmakuBattle");
    } finally {
      cleanup();
      useGameStateStore.setState(prev);
    }
  });

  it("opens the prototype's manual load picker and fades into the equipped realtime battle", () => {
    const prev = useGameStateStore.getState();
    const s = readyShrineDuel();
    s.items = { 403: 1, 856: 1 };
    useGameStateStore.setState({ state: s });
    try {
      render(<StoreBackedHarness />);
      fireEvent.click(screen.getAllByTestId("action-button").find(button => button.getAttribute("data-command-no") === "480")!);
      fireEvent.click(screen.getByRole("button", { name: "手动设定负荷" }));
      fireEvent.change(screen.getByLabelText("特训负荷"), { target: { value: "17" } });
      fireEvent.click(screen.getByRole("button", { name: "确定" }));
      fireEvent.click(screen.getByRole("button", { name: /命の卡片/ }));
      expect(useGameStateStore.getState().state?.danmakuBattle?.config.loadout).toEqual({ gipsLevel: 17, assistItem: 856 });
      expect(useSceneStore.getState().screen).toBe("mainGame");
      act(() => { vi.advanceTimersByTime(300); });
      expect(useSceneStore.getState().screen).toBe("danmakuBattle");
    } finally {
      cleanup();
      useGameStateStore.setState(prev);
    }
  });

  it("keeps text COM480 outside the authored roster", () => {
    const s = readyShrineDuel();
    s.charas = { 67: { ...s.charas[1]!, charaNum: 67, callName: "慧音" } };

    const intents: AgentIntent[] = [];
    render(<RecordingHarness initial={s} intents={intents} />);
    const danmaku = screen
      .getAllByTestId("action-button")
      .find((b) => b.getAttribute("data-command-no") === "480");
    expect(danmaku).toBeTruthy();
    expect(danmaku?.textContent).toContain("弹幕胜负");
    fireEvent.click(danmaku!);
    expect(intents.some((intent) => intent.kind === "ISSUE_COMMAND" && intent.commandNo === 480)).toBe(true);
    expect(useSceneStore.getState().screen).toBe("mainGame");
  });

  it("defers COM445 until gathering finishes and issues exactly one intent", () => {
    const state = makeState();
    state.master.location = "鎮守之森";
    state.master.state.BASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.気力] = 1000;
    const onIntent = vi.fn();
    render(<GameClient state={state} onIntent={onIntent} />);
    const gather = screen.getAllByTestId("action-button").find(button => button.dataset.commandNo === "445");
    expect(gather).toBeDefined();
    fireEvent.click(gather!);
    for (let frame = 0; frame < FRAME_COUNT; frame++) {
      expect(screen.getByTestId("gathering-progress")).toBeInTheDocument();
      expect(onIntent).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(FRAME_MS); });
    }
    act(() => { vi.advanceTimersByTime(FRAME_MS); });
    expect(screen.queryByTestId("gathering-progress")).toBeNull();
    expect(onIntent).toHaveBeenCalledTimes(1);
    expect(onIntent).toHaveBeenCalledWith({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 445 });
  });

  it("enters bug catching through 449 and also exposes the shared trap action in hunting areas", () => {
    const s = makeState();
    s.master.location = "神社:妖精的大樹";
    s.master.state.BASE[BASE_ID.体力] = 2000;
    s.master.state.BASE[BASE_ID.気力] = 2000;
    s.items = { 25: 1 };

    render(<Harness initial={s} />);
    const actions = screen.getAllByTestId("action-button");
    const bugCatch = actions.find((button) => button.getAttribute("data-command-no") === "449");
    expect(bugCatch).toBeTruthy();
    expect(actions.some((button) => button.getAttribute("data-command-no") === "448")).toBe(true);

    fireEvent.click(bugCatch!);
    expect(screen.getByTestId("bug-catching-menu")).toBeTruthy();
    expect(screen.getByText("快速捕虫")).toBeTruthy();
    fireEvent.click(screen.getByText("主动捕虫"));
    fireEvent.click(screen.getByText("✧ 沙沙 ✧"));
    expect(screen.getByText("挥网")).toBeTruthy();
    const menu = screen.getByTestId("bug-catching-menu");
    fireEvent.click(within(menu).getByText("返回"));
    fireEvent.click(within(menu).getByText("靠近虫影"));
    fireEvent.click(within(menu).getByText("返回"));
    fireEvent.click(within(menu).getByText("返回"));
    expect(screen.getByText("诱捕装置")).toBeTruthy();
  });
});

describe("GameClient — commission UI (Phase 9: portrait badge + popup)", () => {
  it("walks to a known client, then offers the real command and later the report separately", async () => {
    const cm = await import("../../../modernization/runtime/state/commission.js");
    const s = makeStateWithNpc();
    s.master.location = s.charas[1]!.location = "神社:参道";
    const def = cm.COMMISSION_DEFS.find(d => d.clientId === 1 && d.localId === 101)!;
    cm.setNewCommission(s, 1, def, cm.COMMISSION_PROGRESS.Offered);
    expect(cm.acceptCommission(s, 1)).toBeTruthy();
    s.charas[1]!.location = "神社:境内";
    const walk = vi.fn();
    const intent = vi.fn();
    const client = (state: GameState) => <GameClient state={state} onIntent={intent} onWalkPath={walk} />;
    const view = render(client(s));
    const panel = screen.getByTestId("scene-memo");
    expect(panel).toHaveTextContent("今日截止");
    expect(panel).toHaveTextContent("约 4 分钟");
    fireEvent.click(within(panel).getByText("[前往境内]"));
    expect(walk.mock.calls).toEqual([[["神社:鳥居", "神社:境内"]]]);
    expect(intent).not.toHaveBeenCalled();
    const arrived = cloneGameState(s);
    arrived.master.location = "神社:境内";
    view.rerender(client(arrived));
    fireEvent.click(within(panel).getByText("[揉肩]"));
    expect(intent).toHaveBeenCalledWith(expect.objectContaining({ commandNo: 367, target: 1 }));
    const done = cloneGameState(arrived);
    cm.setCommissionProgress(done, 1, cm.COMMISSION_PROGRESS.Completed);
    view.rerender(client(done));
    expect(within(panel).getByText("[报告]")).toBeDisabled();
    view.unmount();
    useSceneStore.setState({ interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
    render(client(done));
    fireEvent.click(within(screen.getByTestId("scene-memo")).getByText("[报告]"));
    expect(intent).toHaveBeenLastCalledWith(expect.objectContaining({ commandNo: 366, target: 1 }));
  });

  it("shows missing stock and refuses a shortcut if another request would win COM367", async () => {
    const cm = await import("../../../modernization/runtime/state/commission.js");
    const { memoCommissions } = await import("./memo.js");
    const s = makeStateWithNpc();
    s.charas[2] = { charaNum: 2, callName: "委托人", location: "神社", state: emptyCharaSlotState() };
    s.charas[2]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    for (const [id, local] of [[2, 8], [1, 14]] as const) {
      const def = cm.COMMISSION_DEFS.find(d => d.kind === "common" && d.localId === local)!;
      cm.setNewCommission(s, id, def, cm.COMMISSION_PROGRESS.Offered);
      expect(cm.acceptCommission(s, id)).toBeTruthy();
    }
    s.items = { [cm.ITEM_WOOD]: 2 };
    const step = (id: number) => memoCommissions(s, [1, 2]).find(row => row.id === id)!.step;
    expect(step(1).note).toContain("2 / 5");
    expect(step(2).action).toMatchObject({ command: 367, target: 1, label: "送出信件" });
    s.items[cm.ITEM_WOOD] = 5;
    expect(step(2)).toEqual({ note: "请先处理同一目标的另一条委托" });
    expect(step(1).action).toMatchObject({ command: 367, target: 1, label: "给5块木柴" });
  });

  it("respects place search clues and never silently travels between regions", async () => {
    const cm = await import("../../../modernization/runtime/state/commission.js");
    const { memoCommissions } = await import("./memo.js");
    const s = makeStateWithNpc();
    s.master.location = s.charas[1]!.location = "神社:参道";
    s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const def = cm.COMMISSION_DEFS.find(d => d.kind === "common" && d.localId === 10)!;
    cm.setNewCommission(s, 1, def, cm.COMMISSION_PROGRESS.Offered);
    const slot = cm.acceptCommission(s, 1)!;
    slot.targetLocation = "紅魔館:図書館";
    const row = () => memoCommissions(s, [1])[0]!;
    expect(JSON.stringify(row())).not.toContain("紅魔館");
    slot.searchReveal = "map";
    expect(row().step.note).toContain("紅魔館");
    expect(JSON.stringify(row())).not.toContain("図書館");
    expect(row().step.action).toBeUndefined();
    slot.searchReveal = "place";
    expect(row().step.action?.kind).toBe("world");
    slot.targetLocation = s.master.location;
    expect(row().step.action).toMatchObject({ command: 367, target: 0 });
  });

  it("directs library work to either valid library without requiring its client to be present", async () => {
    const cm = await import("../../../modernization/runtime/state/commission.js");
    const { memoCommissions } = await import("./memo.js");
    const s = makeState();
    s.master.location = "神社:境内";
    s.charas[49] = { charaNum: 49, location: "神社:境内", state: emptyCharaSlotState() };
    cm.setNewCommission(s, 49, cm.findCommissionDef("unique", 101, 49)!, cm.COMMISSION_PROGRESS.Offered);
    expect(cm.acceptCommission(s, 49)).toBeTruthy();
    const entry = memoCommissions(s, [49])[0]!.step;
    expect(entry.action?.kind).toBe("world");
    expect(entry.note).toContain("鈴奈庵");
    expect(entry.note).toContain("図書館");
    for (const location of ["人間之里:鈴奈庵", "紅魔館:図書館"]) {
      const arrived = cloneGameState(s);
      arrived.master.location = location;
      expect(memoCommissions(arrived, [])[0]!.step.action).toMatchObject({ command: 367, target: 0, label: "借书" });
    }
  });

  it("lists accepted commissions, with details but no remote execution after leaving", async () => {
    const { acceptCommission, setNewCommission, COMMISSION_PROGRESS, COMMISSION_DEFS } = await import(
      "../../../modernization/runtime/state/commission.js"
    );
    const s = makeStateWithNpc();
    s.charas[1]!.callName = "灵梦";
    const def = COMMISSION_DEFS.find(d => d.kind === "common" && d.localId === 14)!;
    setNewCommission(s, 1, def, COMMISSION_PROGRESS.Offered);
    const onIntent = vi.fn();
    const view = render(<GameClient state={s} onIntent={onIntent} />);
    expect(screen.getByTestId("scene-memo")).not.toHaveTextContent(def.name);
    const next = cloneGameState(s);
    acceptCommission(next, 1);
    view.rerender(<GameClient state={next} onIntent={onIntent} />);
    const memo = screen.getByTestId("scene-memo");
    expect(memo).toHaveTextContent(def.name);
    fireEvent.click(memo.querySelector("summary")!);
    expect(memo).toHaveTextContent(def.rewardText);
    fireEvent.click(within(memo).getByText(/与灵梦确认委托/));
    expect(screen.getByTestId("commission-popup")).toBeTruthy();
    expect(onIntent).not.toHaveBeenCalled();
    view.unmount();
    next.charas[1]!.location = "神社:境内";
    render(<GameClient state={next} onIntent={onIntent} />);
    expect(screen.getByTestId("scene-memo")).toHaveTextContent(def.name);
    expect(screen.getByTestId("scene-memo").querySelector("button")).toBeNull();
  });

  it("shows the committed common-request action text after executing from the portrait popup", async () => {
    const { acceptCommission, setNewCommission, COMMISSION_PROGRESS, COMMISSION_DEFS } = await import(
      "../../../modernization/runtime/state/commission.js"
    );
    const state = makeStateWithNpc();
    state.charas[1]!.callName = "灵梦";
    const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === 3)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    expect(acceptCommission(state, 1)).not.toBeNull();

    render(<Harness initial={state} />);
    fireEvent.click(screen.getByTestId("portrait-commission-badge"));
    fireEvent.click(screen.getByTestId("commission-popup-primary-execute"));

    expect(screen.queryByTestId("commission-popup")).toBeNull();
    expect(useSceneStore.getState().interaction.open).toBe(true);
    for (let i = 0; i < 12 && screen.queryByTestId("interaction-more-button"); i += 1) {
      fireEvent.click(screen.getByTestId("interaction-more-button"));
    }
    const transcript = screen.getByTestId("interaction-stream").textContent ?? "";
    expect(transcript).toContain("陪灵梦一起玩");
    expect(transcript).not.toContain("执行了「一起玩吧」");
    expect(transcript).not.toContain("＜一起玩吧＞");
  });

  it("opens the committed report narration in InteractionBox and closes the commission popup", async () => {
    const { acceptCommission, setNewCommission, setCommissionProgress, COMMISSION_PROGRESS, COMMISSION_DEFS } = await import(
      "../../../modernization/runtime/state/commission.js"
    );
    const state = makeStateWithNpc();
    state.charas[1]!.callName = "灵梦";
    state.charas[2] = { charaNum: 2, callName: "收信人", location: "神社", state: emptyCharaSlotState() };
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const def = COMMISSION_DEFS.find((entry) => entry.localId === 8 && entry.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 1)!;
    setCommissionProgress(state, 1, COMMISSION_PROGRESS.Completed, slot.iraiId);

    render(<Harness initial={state} />);
    fireEvent.click(screen.getByTestId("portrait-commission-badge"));
    fireEvent.click(screen.getByTestId("commission-popup-primary-report"));

    expect(screen.queryByTestId("commission-popup")).toBeNull();
    expect(useSceneStore.getState().interaction.open).toBe(true);
    for (let i = 0; i < 12 && screen.queryByTestId("interaction-more-button"); i += 1) {
      fireEvent.click(screen.getByTestId("interaction-more-button"));
    }
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent?.match(/获得了/g)).toHaveLength(4);
  });

  it("does not show 366 without an offered or active commission", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    const btn = screen
      .getAllByTestId("action-button")
      .find((b) => b.getAttribute("data-command-no") === "366");
    expect(btn).toBeUndefined();
  });

  it("does not show 367 without an executable commission", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    const btn = screen
      .getAllByTestId("action-button")
      .find((b) => b.getAttribute("data-command-no") === "367");
    expect(btn).toBeUndefined();
  });

  it("renders the portrait badge when a chara has commission state, and clicking opens the popup", async () => {
    const { setNewCommission, COMMISSION_PROGRESS, COMMISSION_DEFS } = await import(
      "../../../modernization/runtime/state/commission.js"
    );
    const s = makeStateWithNpc();
    s.charas[1]!.callName = "灵梦";
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(s, 1, def, COMMISSION_PROGRESS.Offered);
    render(<Harness initial={s} />);
    const badge = screen.getByTestId("portrait-commission-badge");
    expect(badge.getAttribute("data-tone")).toBe("green");
    fireEvent.click(badge);
    expect(screen.getByTestId("commission-popup")).toBeTruthy();
    expect(screen.getByTestId("commission-popup-primary-accept")).toBeTruthy();
  });

  it("does NOT render the portrait badge when the chara has no commission state", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    expect(screen.queryByTestId("portrait-commission-badge")).toBeNull();
  });

  it("clicking the [接受] button in the popup issues a 366 intent with pick_one answer", async () => {
    const { setNewCommission, COMMISSION_PROGRESS, COMMISSION_DEFS } = await import(
      "../../../modernization/runtime/state/commission.js"
    );
    const s = makeStateWithNpc();
    s.charas[1]!.callName = "灵梦";
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(s, 1, def, COMMISSION_PROGRESS.Offered);

    const intents: AgentIntent[] = [];
    render(<RecordingHarness initial={s} intents={intents} />);
    fireEvent.click(screen.getByTestId("portrait-commission-badge"));
    fireEvent.click(screen.getByTestId("commission-popup-primary-accept"));
    const last = intents[intents.length - 1]!;
    expect(last.kind).toBe("ISSUE_COMMAND");
    expect((last as { commandNo: number }).commandNo).toBe(366);
    expect((last as { target?: number }).target).toBe(1);
  });

  it("shows 送出信件 in ActCom and executes it against the recipient", async () => {
    const { acceptCommission, setNewCommission, COMMISSION_PROGRESS, COMMISSION_DEFS } = await import(
      "../../../modernization/runtime/state/commission.js"
    );
    const s = makeStateWithNpc();
    s.charas[2] = { charaNum: 2, callName: "委托人", location: "神社", state: emptyCharaSlotState() };
    s.charas[2]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const def = COMMISSION_DEFS.find((d) => d.localId === 8 && d.kind === "common")!;
    setNewCommission(s, 2, def, COMMISSION_PROGRESS.Offered);
    expect(acceptCommission(s, 2)).not.toBeNull();

    const intents: AgentIntent[] = [];
    render(<RecordingHarness initial={s} intents={intents} />);
    const button = screen
      .getAllByTestId("action-button")
      .find((entry) => entry.getAttribute("data-command-no") === "367");
    expect(button?.textContent).toContain("送出信件");
    fireEvent.click(button!);
    const last = intents[intents.length - 1]!;
    expect(last.kind).toBe("ISSUE_COMMAND");
    expect((last as { commandNo: number }).commandNo).toBe(367);
    expect((last as { target?: number }).target).toBe(1);
  });
});

describe("GameClient — NPC date invitation", () => {
  it("answers the first queued invitation even when another character owns the command grid", () => {
    const state = makeStateWithNpc();
    state.charas[1]!.callName = "灵梦";
    state.charas[2] = { charaNum: 2, location: "神社:居間", callName: "魔理沙", state: emptyCharaSlotState() };
    state.worldEvents = [
      { kind: "date-plan", id: "later", seed: 1, phase: "offered", partner: 1, createdAtTick: 5 },
      { kind: "date-plan", id: "first", seed: 2, phase: "offered", partner: 2, createdAtTick: 0 },
    ];
    const onIntent = vi.fn();
    render(<GameClient state={state} onIntent={onIntent} />);
    const card = screen.getByTestId("date-invitation-card");
    expect(card).toHaveTextContent("另有 1 份邀约");
    fireEvent.click(within(card).getByRole("button", { name: "[婉拒魔理沙]" }));
    expect(onIntent).toHaveBeenCalledTimes(1);
    expect(onIntent).toHaveBeenCalledWith({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 19988, target: 2 });
    expect(screen.queryByTestId("date-invitation-card")).toBeNull();
  });

  it("presents a named blocking invitation outside Ex_COM and keeps the accepted appointment visible", () => {
    const state = makeStateWithNpc();
    state.charas[1]!.callName = "灵梦";
    state.worldEvents = [{
      kind: "date-plan",
      id: "date-offer-1",
      partner: 1,
      seed: 7,
      phase: "offered",
      createdAtTick: 0,
      scheduledStartTick: 2000,
      location: "人間之里",
      arrivalTick: 1970,
      waitUntilTick: 2060,
    }];

    render(<Harness initial={state} />);

    const invitation = screen.getByTestId("date-invitation-card");
    expect(invitation.textContent).toContain("灵梦想和你约个时间一起出门");
    expect(invitation.textContent).toContain("人間之里");
    expect(invitation.textContent).not.toContain("回应前，其他行动会暂时停下");
    expect(within(invitation).getByRole("button", { name: "[接受灵梦的邀约]" })).toBeTruthy();
    expect(within(screen.getByTestId("excom-row")).queryByTestId("accept-date-invitation")).toBeNull();
    expect(screen.queryAllByTestId("action-button")).toHaveLength(0);

    fireEvent.click(within(invitation).getByRole("button", { name: "[接受灵梦的邀约]" }));

    expect(screen.queryByTestId("date-invitation-card")).toBeNull();
    expect(screen.getByTestId("interaction-box").textContent).toMatch(/已接受灵梦的邀约。约会时间：第 \d+ 日 \d{2}:\d{2}/);
    expect(screen.getByTestId("interaction-box").textContent).toContain("人間之里");
    expect(screen.getByTestId("date-appointment-status").textContent).toMatch(/已预约：与灵梦 · 第 \d+ 日 \d{2}:\d{2} · 人間之里/);
  });
});

describe("GameClient — map access", () => {
  it("opens the colored map from the movement control", () => {
    render(<Harness initial={makeStateWithNpc()} />);
    fireEvent.click(screen.getByTestId("excom-move"));
    expect(screen.getByTestId("colored-map")).toBeTruthy();
  });
});


describe("GameClient — the story badge replaced the permanent banner", () => {
  /** One scheduled story, told to the player but not yet walked into. */
  function stateWithStory(): GameState {
    const s = makeStateWithNpc();
    s.charas[1]!.callName = "灵梦";
    s.narrativeEvents = [{
      version: 1,
      id: "proposal:boxes",
      title: "古怪木盒与后山紫光",
      status: "scheduled",
      participantIds: [0, 1],
      locationIds: ["神社:境内"],
      windowStartTick: 30,
      windowEndTick: 30 + 6 * 60,
      deferCount: 0,
      createdAtTick: 0,
      contextHash: "boxes",
      introText: "阿求半跪在廊下，指尖抵着盒盖。",
      objectiveText: "两人还在僵持，你可以随时介入。",
      program: {
        version: 2, id: "story-v2:1:a", contextHash: "boxes", createdAtTick: 0,
        actorIds: [0, 1], locationIds: ["神社:境内"], acceptedFactIds: [],
        startNodeId: "n1", nodes: [], cursorNodeId: "n1", status: "active",
        executedNodeIds: [], executedCapabilityIds: [], selectedChoices: {}, capabilities: [],
      },
    }] as never;
    return s;
  }

  it("routes only to the public story window and lists commitments for today and tomorrow", () => {
    const state = stateWithStory();
    state.master.location = state.charas[1]!.location = "神社:参道";
    state.worldEvents = [0, 1, 2].map(day => ({
      kind: "date-plan", id: `date-${day}`, partner: 1, seed: 1, phase: "scheduled",
      createdAtTick: 0, scheduledStartTick: day * 1440 + 600, location: "神社:鳥居",
    }));
    const walk = vi.fn();
    render(<GameClient state={state} onIntent={vi.fn()} onWalkPath={walk} />);
    const panel = screen.getByTestId("scene-memo");
    expect(panel).toHaveTextContent("今天 10:00");
    expect(panel).toHaveTextContent("明天 10:00");
    expect(within(panel).getAllByText("[日历]")).toHaveLength(2);
    expect(within(panel).getAllByText("[前往鳥居]")).toHaveLength(1);
    expect(panel).not.toHaveTextContent("古怪木盒");
    expect(panel).not.toHaveTextContent("阿求半跪");
    fireEvent.click(within(panel).getByText("[前往境内]"));
    expect(walk).toHaveBeenCalledWith(["神社:鳥居", "神社:境内"]);
  });

  it("no longer renders a standing task banner above the commands", () => {
    render(<Harness initial={stateWithStory()} />);
    expect(screen.queryByTestId("narrative-task-status")).toBeNull();
  });

  it("shows only a character hint without story spoilers on click or hover", () => {
    render(<Harness initial={stateWithStory()} />);
    const badge = screen.getByTestId("status-bar-narrative-toggle");
    expect(badge.getAttribute("data-narrative-state")).toBe("waiting");
    expect(screen.queryByTestId("narrative-pursuit-panel")).toBeNull();

    fireEvent.click(badge);
    const panel = screen.getByTestId("narrative-pursuit-panel");
    const speaker = stateWithStory().charas[1]!;
    const hint = `好像${speaker.callName || speaker.name}要找你，不妨留意一下。`;
    expect(screen.getByTestId("narrative-pursuit-hint").textContent).toBe(hint);
    expect(panel.textContent).toContain("剧情已准备好：神社:境内");
    expect(badge.getAttribute("title")).toBe(hint);
    for (const hidden of ["古怪木盒", "阿求半跪", "僵持"]) {
      expect(screen.getByTestId("scene-memo").textContent).not.toContain(hidden);
      expect(panel.textContent).not.toContain(hidden);
      expect(badge.outerHTML).not.toContain(hidden);
    }
  });

  it("shows no badge at all when there is no story", () => {
    render(<Harness />);
    expect(screen.queryByTestId("status-bar-narrative-toggle")).toBeNull();
  });

  it("does not invite the player to an expired story", () => {
    const state = stateWithStory();
    state.narrativeEvents![0]!.status = "expired";
    render(<Harness initial={state} />);
    fireEvent.click(screen.getByTestId("status-bar-narrative-toggle"));
    expect(screen.getByTestId("narrative-pursuit-panel").textContent).toBe("好像已经错过了什么，之后再留意一下吧。");
  });

  it("does not invite the player to a missed story", () => {
    const state = stateWithStory();
    state.narrativeEvents![0]!.status = "missed";
    render(<Harness initial={state} />);
    expect(screen.getByTestId("status-bar-narrative-toggle").getAttribute("data-narrative-state")).toBe("missed");
    fireEvent.click(screen.getByTestId("status-bar-narrative-toggle"));
    expect(screen.getByTestId("narrative-pursuit-panel").textContent).toContain("错过");
  });

  it("shows the story opening in an empty room", () => {
    const state = stateWithStory();
    state.master.location = "神社:境内";
    state.charas[1]!.location = "神社:庭";
    state.narrativeEvents![0]!.status = "ready";
    state.narrativeEvents![0]!.startCommandLabel = "询问旧稿";
    render(<Harness initial={state} />);
    expect(screen.getByRole("button", { name: "询问旧稿" })).toBeTruthy();
  });

  it("keeps the L3 opening visible when the target's 剧本 filter is hidden", () => {
    const state = stateWithStory();
    state.master.location = "神社:境内";
    state.charas[1]!.location = "神社:境内";
    state.narrativeEvents![0]!.status = "ready";
    state.narrativeEvents![0]!.startCommandLabel = "询问旧稿";
    toggleComFilter(840, 1, state);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.allowKojoCom]).toBe(1);
    render(<Harness initial={state} />);
    expect(screen.getByRole("button", { name: "询问旧稿" })).toBeTruthy();
  });

  it("uses a neutral hint if no participant is available", () => {
    const state = stateWithStory();
    state.narrativeEvents![0]!.participantIds = [0, 99999];
    render(<Harness initial={state} />);
    fireEvent.click(screen.getByTestId("status-bar-narrative-toggle"));
    expect(screen.getByTestId("narrative-pursuit-hint").textContent).toBe("好像附近有些事件，不妨留意一下。");
  });
});
