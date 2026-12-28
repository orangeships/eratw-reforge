// @vitest-environment jsdom

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import ScreenRouter, { type ScreenRouterProps } from "./ScreenRouter";
import { useSceneStore } from "./state/scene-store";
import { useGameStateStore } from "./state/game-state-store";
import { emptyCharaSlotState, type GameState } from "../../modernization/runtime";
import { mockEmptyWorldSnapshot } from "../../modernization/schemas/mock";
import { defaultStoneContestProgress, openStoneContestLobby, startStoneContest } from "../../modernization/runtime/state/stone-contest";

afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

beforeEach(() => {
  useSceneStore.setState({
    screen: "title",
    interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 },
  });
});

function makeState(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: {},
    flagStore: {},
    money: 99999,
    eventLog: [{ kind: "STATUS_MESSAGE", timestamp: 0, source: "system", text: "ready" }],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function renderRouter(over: Partial<ScreenRouterProps> = {}) {
  return render(
    <ScreenRouter
      gameState={over.gameState ?? null}
      onIntent={over.onIntent ?? (() => {})}
      onFinishSleep={over.onFinishSleep}
      onOpenEyes={over.onOpenEyes}
      onSaveSlot={over.onSaveSlot}
      onLoadSlot={over.onLoadSlot}
      onRefreshSlots={over.onRefreshSlots}
      saveSlots={over.saveSlots}
      onBuyCatalogItem={over.onBuyCatalogItem}
      lastSavedAt={over.lastSavedAt}
      onStartGame={over.onStartGame ?? (() => {})}
      onEnterGame={over.onEnterGame ?? (() => {})}
      onListNewGameKojoUpdates={over.onListNewGameKojoUpdates}
      onResolveNewGameKojoUpdate={over.onResolveNewGameKojoUpdate}
      canPlay={over.canPlay ?? false}
      canBrowse={over.canBrowse ?? false}
    />,
  );
}


describe("ScreenRouter — boots on the title screen", () => {
  it.each([true, false])("enables scene dialogue only in a development shell (DEV=%s)", development => {
    vi.stubEnv("DEV", development);
    useSceneStore.setState({ screen: "mainGame" });
    renderRouter({ gameState: makeState(), canPlay: true });
    expect(document.querySelector(".game-client--scene-dialogue") !== null).toBe(development);
  });
  it("renders the title screen by default", () => {
    renderRouter();
    expect(screen.getByTestId("screen-title")).toBeTruthy();
  });

  it("继续游戏 is disabled with no game state, enabled with one", () => {
    const { rerender } = renderRouter({ canPlay: false });
    expect(screen.getByTestId("title-continue")).toBeDisabled();
    rerender(
      <ScreenRouter
        gameState={makeState()}
        onIntent={() => {}}
        onStartGame={() => {}}
        onEnterGame={() => {}}
        canPlay={true}
        canBrowse={true}
      />,
    );
    expect(screen.getByTestId("title-continue")).not.toBeDisabled();
  });
});

describe("ScreenRouter — opening flow reaches mainGame (S1 nav)", () => {
  it("开始游戏 fires onStartGame (begins the new-game wizard)", () => {
    const onStartGame = vi.fn();
    renderRouter({ canPlay: false, canBrowse: false, onStartGame });
    fireEvent.click(screen.getByTestId("title-start"));
    expect(onStartGame).toHaveBeenCalledTimes(1);
  });

  it("walks newGameSetup → kojo → residence → options → character update → SHOP", () => {
    // Enter the flow as if a project is chosen (set before render).
    useSceneStore.setState({ screen: "newGameSetup" });
    const onEnterGame = vi.fn(() => useSceneStore.setState({ screen: "kojoUpdate" }));
    renderRouter({ canPlay: true, canBrowse: true, gameState: makeState(), onEnterGame });

    fireEvent.click(screen.getByTestId("newgame-done")); // 称呼 → 能力
    fireEvent.click(screen.getByTestId("newgame-done")); // 能力 → 素质
    fireEvent.click(screen.getByTestId("newgame-done")); // 素质 → 口上
    expect(screen.getByTestId("screen-kojo")).toBeTruthy();
    fireEvent.click(screen.getByTestId("kojo-back"));
    expect(screen.getByTestId("newgame-page-talent")).toBeTruthy();
    fireEvent.click(screen.getByTestId("newgame-done"));

    fireEvent.click(screen.getByTestId("kojo-done"));
    expect(screen.getByTestId("screen-residence")).toBeTruthy();

    fireEvent.click(screen.getByTestId("residence-confirm"));
    expect(screen.getByTestId("screen-newgame-options")).toBeTruthy();

    fireEvent.click(screen.getByTestId("newgame-options-done"));
    expect(onEnterGame).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("screen-kojo-update")).toBeTruthy();
    fireEvent.click(screen.getByTestId("kojo-update-start"));
    fireEvent.click(screen.getByTestId("kojo-update-done"));
    expect(screen.getByTestId("screen-morning-menu")).toBeTruthy();
  });

  it("读取存档 lets the player choose a slot before resuming at the morning menu", async () => {
    const onLoadSlot = vi.fn(async () => true);
    renderRouter({
      canPlay: true,
      canBrowse: true,
      gameState: makeState(),
      onLoadSlot,
      saveSlots: [{ slot: 1, exists: true, savedAt: 1, summary: null }],
    });
    fireEvent.click(screen.getByTestId("title-continue"));
    fireEvent.click(await screen.findByTestId("title-load-slot-1"));
    await waitFor(() => expect(onLoadSlot).toHaveBeenCalledWith(1));
    // SAVE/LOAD lives at the pre-wake morning menu (原版 morning SHOP).
    expect(await screen.findByTestId("screen-morning-menu")).toBeTruthy();
  });
});

describe("ScreenRouter — full-screen danmaku boundary", () => {
  it("shows the recorded spell, actual attack and practice timer in a targeted session", () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    try {
      const s = makeState();
      s.danmakuBattle = {
        id: "practice-spell-test", commandNo: 411, startedAtTick: 0, inputFrames: [],
        config: { mode: "training", target: 1, targetName: "灵梦", pattern: "reimu", seed: 1, attackPower: 13, trainingPhase: 4 },
      };
      useSceneStore.setState({ screen: "danmakuBattle" });
      renderRouter({ canPlay: true, gameState: s });
      expect(screen.getByRole("status").textContent).toBe("特训 4 / 4 · 博丽大结界");
      expect(screen.getByText("攻击力").textContent).toBe("攻击力 13");
      expect(screen.getByText("余时 30.0 秒")).toBeTruthy();
      expect(screen.queryByText("基础弹幕 · 混合练习")).toBeNull();
    } finally {
      context.mockRestore();
    }
  });

  it("renders the dedicated battle screen instead of the game client while a session is active", () => {
    const canvasContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as typeof HTMLCanvasElement.prototype.getContext;
    const s = makeState();
    s.danmakuBattle = {
      id: "battle-test",
      commandNo: 480,
      config: { mode: "duel", target: 120, targetName: "阿吽", pattern: "aunn", seed: 1 },
      startedAtTick: 0,
      inputFrames: [],
    };
    useSceneStore.setState({ screen: "danmakuBattle" });
    renderRouter({ canPlay: true, gameState: s });
    expect(screen.getByTestId("danmaku-battle")).toBeTruthy();
    expect(screen.getByTestId("danmaku-touch-control")).toBeTruthy();
    expect(screen.queryByTestId("game-client")).toBeNull();
    HTMLCanvasElement.prototype.getContext = canvasContext;
  });

  it("keeps solo battle training silent: battle dialogue is character-bound", () => {
    const canvasContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as typeof HTMLCanvasElement.prototype.getContext;
    const s = makeState();
    s.danmakuBattle = {
      id: "battle-training-test",
      commandNo: 411,
      config: { mode: "training", target: 0, targetName: "自机", pattern: "training", seed: 1 },
      startedAtTick: 0,
      inputFrames: [],
    };
    useSceneStore.setState({ screen: "danmakuBattle" });
    renderRouter({ canPlay: true, gameState: s });
    expect(screen.queryByTestId("danmaku-kojo")).toBeNull();
    HTMLCanvasElement.prototype.getContext = canvasContext;
  });

  it("renders captured authored training kojo below the opponent meter", () => {
    const canvasContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as typeof HTMLCanvasElement.prototype.getContext;
    const s = makeState();
    s.danmakuBattle = {
      id: "battle-training-kojo-test",
      commandNo: 411,
      config: { mode: "training", target: 120, targetName: "阿吽", pattern: "training", seed: 1 },
      startedAtTick: 0,
      inputFrames: [],
      kojoLines: [{ text: "「那么，我们的训练开始吧！」" }],
    };
    useSceneStore.setState({ screen: "danmakuBattle" });
    renderRouter({ canPlay: true, gameState: s });
    expect(screen.getByTestId("danmaku-kojo").textContent).toContain("我们的训练开始吧");
    HTMLCanvasElement.prototype.getContext = canvasContext;
  });
});

describe("ScreenRouter — full-screen fishing boundary", () => {
  it("renders the dedicated fishing surface while a persisted session is active", () => {
    const canvasContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as typeof HTMLCanvasElement.prototype.getContext;
    const s = makeState();
    s.fishingGame = {
      id: "fishing-test", seed: 1, spotId: 1, spotName: "霧之湖", partner: 0, startedAtTick: 0,
      rodId: "bamboo", lineId: "cotton", rodControl: 1, lineTension: 1, lineDurability: 100,
      catch: { itemId: 707, name: "鲫鱼", isLegendary: false, rank: 30, sizeCm: 22 },
      biteDelayMs: 1800, hookWindowMs: 900, difficulty: 30,
    };
    useSceneStore.setState({ screen: "fishingGame" });
    renderRouter({ canPlay: true, gameState: s });
    expect(screen.getByTestId("fishing-game")).toBeTruthy();
    expect(screen.getByTestId("fishing-touch-control")).toBeTruthy();
    expect(screen.queryByTestId("game-client")).toBeNull();
    HTMLCanvasElement.prototype.getContext = canvasContext;
  });
});

describe("ScreenRouter — full-screen stone contest boundary", () => {
  it("renders the persisted lobby instead of the game client", () => {
    const canvasContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as typeof HTMLCanvasElement.prototype.getContext;
    const base = makeState();
    base.master.location = "彼岸:賽の河原";
    base.stoneContestProgress = defaultStoneContestProgress();
    const state = openStoneContestLobby(base, 0, 3);
    useSceneStore.setState({ screen: "stoneContest" });
    renderRouter({ canPlay: true, gameState: state });
    expect(screen.getByTestId("stone-contest-screen")).toBeTruthy();
    expect(screen.getByTestId("stone-contest-lobby")).toBeTruthy();
    expect(screen.queryByTestId("game-client")).toBeNull();
    HTMLCanvasElement.prototype.getContext = canvasContext;
  });

  it("renders the black realtime arena with three candidate stones and a 30-second clock", () => {
    const canvasContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as typeof HTMLCanvasElement.prototype.getContext;
    const base = makeState();
    base.master.location = "彼岸:賽の河原";
    base.master.state.TALENT[274] = 1;
    base.stoneContestProgress = { ...defaultStoneContestProgress(), rank: 1 };
    const state = startStoneContest(openStoneContestLobby(base, 0, 4), { mode: "solo", rank: 0 });
    useSceneStore.setState({ screen: "stoneContest" });
    renderRouter({ canPlay: true, gameState: state });
    expect(screen.getByTestId("stone-contest-arena")).toBeTruthy();
    expect(screen.getByLabelText("石头库：候选石与回库石").querySelectorAll("button")).toHaveLength(3);
    expect(screen.getByText("30.0")).toBeTruthy();
    expect(screen.getByText("对手动态")).toBeTruthy();
    HTMLCanvasElement.prototype.getContext = canvasContext;
  });
});

describe("ScreenRouter — developer tools are reachable but not default", () => {
  it("title → developerTools and back to title", () => {
    renderRouter({ canPlay: false, canBrowse: false });
    fireEvent.click(screen.getByTestId("title-dev"));
    expect(screen.getByTestId("screen-developer")).toBeTruthy();
    expect(screen.getByText("上传文档")).toBeTruthy();
    fireEvent.click(screen.getByTestId("dev-back"));
    expect(screen.getByTestId("screen-title")).toBeTruthy();
  });

  it("returns to title even with a bootstrapped game state", () => {
    renderRouter({ canPlay: true, canBrowse: true, gameState: makeState() });
    fireEvent.click(screen.getByTestId("title-dev"));
    fireEvent.click(screen.getByTestId("dev-back"));
    expect(screen.getByTestId("screen-title")).toBeTruthy();
    expect(screen.queryByTestId("game-client")).toBeNull();
  });

  it("opens a newly imported slot without requiring a game in memory and stays on title if loading fails", async () => {
    const onLoadSlot = vi.fn().mockResolvedValue(false);
    renderRouter({ canPlay: false, onLoadSlot, saveSlots: [{ slot: 3, exists: true, savedAt: 1, summary: null }] });
    fireEvent.click(screen.getByTestId("title-continue"));
    fireEvent.click(screen.getByTestId("title-load-slot-3"));
    expect(await screen.findByText("槽位 3 读取失败。")).toBeTruthy();
    expect(onLoadSlot).toHaveBeenCalledWith(3);
    expect(screen.getByTestId("screen-title")).toBeTruthy();
  });

  it("title load slot resumes at the morning menu (SAVE/LOAD lives there)", async () => {
    const onLoadSlot = vi.fn().mockResolvedValue(true);
    renderRouter({
      canPlay: true,
      canBrowse: true,
      gameState: makeState(),
      onLoadSlot,
      onRefreshSlots: vi.fn(),
      saveSlots: [
        { slot: 1, exists: true, savedAt: 1, summary: null },
        { slot: 2, exists: false, savedAt: null, summary: null },
        { slot: 3, exists: false, savedAt: null, summary: null },
      ],
    });
    fireEvent.click(screen.getByTestId("title-continue"));
    expect(screen.getByTestId("title-load-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("title-load-slot-1"));
    expect(onLoadSlot).toHaveBeenCalledWith(1);
    await waitFor(() => expect(screen.getByTestId("screen-morning-menu")).toBeTruthy());
  });
});

describe("ScreenRouter — sleep boundary", () => {
  it("discards a stale presentation shell when entering from the wake-up menu", async () => {
    const s = makeState();
    useSceneStore.setState({ screen: "morningMenu", interaction: {
      open: true, rootCommandNo: 0, eventLogIndexAtOpen: s.eventLog.length,
    } });
    useGameStateStore.setState({ dialogueQueue: [], pendingArrivalEvents: null, pendingKojoChoice: null, pendingPrompt: null });
    const onOpenEyes = vi.fn();
    const onIntent = vi.fn();
    renderRouter({ gameState: s, canPlay: true, onOpenEyes, onIntent });
    fireEvent.click(screen.getAllByTestId("morning-menu-command")
      .find(button => button.getAttribute("data-command-code") === "100")!);
    await waitFor(() => expect(screen.getByTestId("game-client")).toBeTruthy());
    expect(useSceneStore.getState().interaction.open).toBe(false);
    expect(screen.getByTestId("excom-move")).toBeEnabled();
    expect(onOpenEyes).toHaveBeenCalledTimes(1);
    expect(onIntent).not.toHaveBeenCalled();
  });

  it("keeps a real morning choice while replacing the previous presentation shell", async () => {
    const s = makeState();
    s.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社", state: emptyCharaSlotState() };
    useSceneStore.setState({ screen: "morningMenu", interaction: {
      open: true, rootCommandNo: 305, eventLogIndexAtOpen: 500,
    } });
    const transcript = [{ kind: "DIALOGUE_LINE" as const, charaNum: 1, text: "早上要一起喝茶吗？", timestamp: 0 }];
    const morning = { id: "morning:test", owner: "event" as const, priority: 90, interruptible: false,
      transcript, choice: { kind: "dayevent" as const, charaNum: 1, seed: 1, choices: [],
        options: [{ label: "一起喝茶" }], transcriptStart: 0 } };
    useGameStateStore.setState({ dialogueQueue: [morning], pendingArrivalEvents: transcript, pendingKojoChoice: morning.choice, pendingPrompt: null });
    try {
      renderRouter({ gameState: s, canPlay: true });
      fireEvent.click(screen.getAllByTestId("morning-menu-command")
        .find(button => button.getAttribute("data-command-code") === "100")!);
      await waitFor(() => expect(screen.getByTestId("game-client")).toBeTruthy());
      expect(useGameStateStore.getState().dialogueQueue).toEqual([morning]);
      expect(useSceneStore.getState().interaction.rootCommandNo).toBe(0);
      expect(screen.getByTestId("interaction-stream")).toBeTruthy();
    } finally {
      useGameStateStore.setState({ dialogueQueue: [], pendingArrivalEvents: null, pendingKojoChoice: null });
    }
  });

  it("stops at night settlement, then morning menu, until the player opens their eyes", async () => {
    const onOpenEyes = vi.fn();
    const s = makeState();
    s.eventLog = [
      ...s.eventLog,
      { kind: "NARRATION", timestamp: 1, text: "睡了 12 个小时。" },
    ];
    useSceneStore.setState({ screen: "nightSettlement" });
    renderRouter({ canPlay: true, gameState: s, onOpenEyes });
    expect(screen.getByTestId("screen-night-settlement")).toBeTruthy();
    fireEvent.click(screen.getByTestId("night-continue-menu"));
    expect(screen.getByTestId("screen-morning-menu")).toBeTruthy();
    expect(screen.getByTestId("morning-gap-shop")).toBeTruthy();
    fireEvent.click(screen.getByTestId("morning-panel-close"));
    const openEyes = screen
      .getAllByTestId("morning-menu-command")
      .find((b) => b.getAttribute("data-command-code") === "100")!;
    fireEvent.click(openEyes);
    expect(onOpenEyes).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId("game-client")).toBeTruthy());
  });

  it("night settlement pending state auto-calls the sleep settlement action", async () => {
    const onFinishSleep = vi.fn();
    const s = makeState();
    s.sleepSession = { startedAtTick: 1200, forced: false };
    useSceneStore.setState({ screen: "nightSettlement" });
    renderRouter({ canPlay: true, gameState: s, onFinishSleep });
    expect(screen.getByTestId("night-pending")).toBeTruthy();
    expect(screen.queryByTestId("night-save")).toBeNull();
    expect(screen.queryByTestId("night-settle")).toBeNull();
    await waitFor(() => expect(onFinishSleep).toHaveBeenCalledTimes(1));
  });
});

describe("ScreenRouter — projectSelect gating", () => {
  it("the continue button is disabled until a project is valid", () => {
    useSceneStore.setState({ screen: "projectSelect" });
    renderRouter({ canBrowse: false });
    expect(screen.getByTestId("project-continue")).toBeDisabled();
  });
});
