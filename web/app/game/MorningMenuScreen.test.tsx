// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import MorningMenuScreen from "./MorningMenuScreen";
import {
  emptyCharaSlotState,
  seedNamedStats,
  type GameState,
} from "../../../modernization/runtime";
import { ensureWeatherState } from "../../../modernization/runtime/state/weather-state.js";
import { COMMON_REGION, WEATHER_ID, WIND_ID } from "../../../modernization/runtime/weather/constants.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock";
import { ITEM_STOCK_CODE } from "../../../modernization/runtime/state/shop.js";
import { ABL_ID, CFLAG_ID, FLAG_ID, TALENT_ID } from "../../../modernization/runtime/state/settlement.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { configurePrivateAccess, refreshPrivateDoor } from "../../../modernization/runtime/world/private-door-state.js";
import { collectPerformanceScore } from "../../../modernization/runtime/state/music-scores.js";

afterEach(cleanup);

function makeState(): GameState {
  const masterState = seedNamedStats(emptyCharaSlotState(), {
    体力: 2162,
    気力: 1243,
    TSP: 6666,
    精力: 1011,
  });
  return {
    time: { tickValue: 1920, dayIndex: 1, hourOfDay: 8, season: 1, date: 2 },
    homeLocation: "神社:自室",
    masterWakeMinute: 480,
    master: { charaNum: 0, location: "神社:自室", state: masterState },
    charas: {
      1: {
        charaNum: 1,
        callName: "灵梦",
        location: "神社:霊夢私室",
        homeLocation: "神社:霊夢私室",
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    money: 99999,
    items: { 40: 2 },
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function command(code: number): HTMLElement {
  const btn = screen
    .getAllByTestId("morning-menu-command")
    .find((el) => el.getAttribute("data-command-code") === String(code));
  if (!btn) throw new Error(`missing command ${code}`);
  return btn;
}


describe("MorningMenuScreen", () => {
  it("opens L3 status even when generation is disabled", () => {
    render(<MorningMenuScreen state={makeState()} onOpenEyes={() => {}} />);
    expect(command(114)).not.toBeDisabled();
    fireEvent.click(command(114));
    expect(screen.getByTestId("l3-status-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-panel-close"));
    expect(screen.queryByTestId("l3-status-panel")).toBeNull();
  });
  it("renders the morning main menu with numbered commands and opens eyes via [100]", () => {
    const onOpenEyes = vi.fn();
    render(<MorningMenuScreen state={makeState()} onOpenEyes={onOpenEyes} />);
    expect(screen.getByTestId("screen-morning-menu").textContent).toContain("【起居】");
    expect(command(100).textContent).toContain("睁开眼睛");
    fireEvent.click(command(100));
    expect(onOpenEyes).toHaveBeenCalledTimes(1);
  });

  it("opens real supported panels: ability and inventory", () => {
    render(<MorningMenuScreen state={makeState()} onOpenEyes={() => {}} />);
    fireEvent.click(command(101));
    expect(screen.getByTestId("excom-ability")).toBeTruthy();
    fireEvent.click(screen.getByTestId("excom-panel-close"));

    fireEvent.click(command(104));
    expect(screen.getByTestId("morning-inventory").textContent).toContain("润滑液");
    fireEvent.click(screen.getByTestId("morning-panel-close"));
  });

  it("opens UPDATE [500] and persists a selected portrait package", () => {
    const onSetPortraitVariant = vi.fn();
    render(
      <MorningMenuScreen
        state={makeState()}
        onOpenEyes={() => {}}
        onSetPortraitVariant={onSetPortraitVariant}
      />,
    );
    fireEvent.click(command(500));
    expect(screen.getByTestId("morning-portrait-update")).toBeTruthy();
    const option = screen
      .getAllByTestId("portrait-variant-option")
      .find((element) => element.getAttribute("data-variant") === "1");
    expect(option).toBeTruthy();
    fireEvent.click(option!);
    expect(onSetPortraitVariant).toHaveBeenCalledWith(1, 1);
  });

  it("opens SHOP [110] bug list and exposes release/material actions for caged insects", () => {
    const state = makeState();
      state.bugCollection = { 1: true };
      state.bugCage = [{ id: "1-1-1-12-00", bugNum: 1, rank: 12, gType: false, xType: false, caughtDay: 1, location: "神社:妖精的大樹" }];
      state.bugTrap = { location: "神社:妖精的大樹", baitItemId: 41, baitName: "媚薬", baitTypes: "蜜/", baitQuality: 5, placedTick: 20, caughtBugNum: 1, caughtPower: 10 };
    const onReleaseBug = vi.fn(() => true);
    const onMaterializeBug = vi.fn(() => true);
    render(<MorningMenuScreen state={state} onOpenEyes={() => {}} onReleaseBug={onReleaseBug} onMaterializeBug={onMaterializeBug} />);
    fireEvent.click(command(110));
      expect(screen.getByTestId("morning-bug-list").textContent).toContain("菜粉蝶");
      expect(screen.getByTestId("morning-bug-list").textContent).toMatch(/Lv\.12 · 86%.*体 593.*攻 258.*速 533/);
      expect(screen.getByTestId("morning-bug-trap").textContent).toContain("有虫上钩了");
    fireEvent.click(screen.getByRole("button", { name: "放生" }));
    fireEvent.click(screen.getByRole("button", { name: "做成素材" }));
    expect(onReleaseBug).toHaveBeenCalledWith("1-1-1-12-00");
    expect(onMaterializeBug).toHaveBeenCalledWith("1-1-1-12-00");
  });

  it("opens SHOP [108] fishing records from the persisted catch ledger", () => {
    const state = makeState();
    state.fishingGear = {
      ownedRods: { bamboo: true },
      lineSpools: { cotton: 80 },
      equippedRod: "bamboo",
      equippedLine: "cotton",
      catches: 3,
      catchCounts: { 7: 2 },
      bestSizes: { 7: 31 },
    };
    render(<MorningMenuScreen state={state} onOpenEyes={() => {}} />);

    fireEvent.click(command(108));
    const panel = screen.getByTestId("morning-fishing-list");
    expect(panel).toHaveTextContent("总钓获：3");
    expect(panel).toHaveTextContent("鲫鱼");
    expect(panel).toHaveTextContent(/钓获 ×2\s+最大 31 cm/);
  });

  it("uses the catalog shop backend callback for 隙间商店 purchases", () => {
    const onBuyCatalogItem = vi.fn(() => ({
      ok: true,
      code: ITEM_STOCK_CODE.OK,
      unitPrice: 300,
      total: 300,
      qty: 1,
    }));
    render(
      <MorningMenuScreen
        state={makeState()}
        onOpenEyes={() => {}}
        onBuyCatalogItem={onBuyCatalogItem}
      />,
    );
    fireEvent.click(command(103));
    const buy = screen.getAllByTestId("morning-shop-buy").find((b) => !b.hasAttribute("disabled"))!;
    fireEvent.click(buy);
    expect(onBuyCatalogItem).toHaveBeenCalledWith(expect.any(Number), 1);
    expect(screen.getByTestId("morning-gap-shop").textContent).toContain("购买成功");
    expect(screen.getAllByText("润滑液")).toHaveLength(1);
  });

  it("lists the upstream 昆虫采集套装 and buys it through the catalog callback", () => {
    const onBuyCatalogItem = vi.fn(() => ({
      ok: true,
      code: ITEM_STOCK_CODE.OK,
      unitPrice: 7000,
      total: 7000,
      qty: 1,
    }));
    render(
      <MorningMenuScreen
        state={makeState()}
        initialPanel="gap-shop"
        onOpenEyes={() => {}}
        onBuyCatalogItem={onBuyCatalogItem}
      />,
    );
    const row = screen.getByText("昆虫采集套装").closest(".morning-menu__shop-row")!;
    expect(row.querySelector(".item-illustration__icon")).toBeTruthy();
    expect(row).toHaveTextContent("幻想乡里的虫子，什么样的都能捉");
    expect(row).not.toHaveTextContent("河城荷取");
    expect(row.textContent).toContain("日用品");
    expect(row.textContent).toContain("一次限购");
    expect(row.textContent).toContain("7,000円");
    fireEvent.click(row.querySelector("button")!);
    expect(onBuyCatalogItem).toHaveBeenCalledWith(25, 1);
    expect(screen.getByTestId("morning-gap-shop")).toHaveTextContent("购买成功：昆虫采集套装");
  });

  it("quotes custom quantities and the affordable maximum, keeping single purchases limited", () => {
    const state = makeState();
    state.money = 2300;
    const buy = vi.fn((_: number, qty = 1) => ({ ok: true, code: ITEM_STOCK_CODE.OK, unitPrice: 300, total: 300 * qty, qty }));
    render(<MorningMenuScreen state={state} initialPanel="gap-shop" onOpenEyes={vi.fn()} onBuyCatalogItem={buy} />);
    const panel = screen.getByRole("dialog", { name: "隙间商店" });
    expect(panel).toHaveClass("morning-menu__modal--shop");
    const row = screen.getByText("润滑液").closest(".morning-menu__shop-row")!;
    const button = row.querySelector("button")!;
    const input = screen.getByLabelText("购买数量");
    for (const value of ["", "-2", "1.5", "8", "1000"]) {
      fireEvent.change(input, { target: { value } });
      expect(button).toBeDisabled();
    }
    fireEvent.change(input, { target: { value: "3" } });
    expect(row).toHaveTextContent("共 900円");
    fireEvent.click(button);
    expect(buy).toHaveBeenCalledWith(40, 3);
    fireEvent.click(screen.getByText("最多"));
    expect(row).toHaveTextContent("购买7个");
    fireEvent.click(button);
    expect(buy).toHaveBeenLastCalledWith(40, 7);
    expect(screen.getByRole("dialog", { name: "隙间商店" })).toBe(panel);
  });

  it("retains per-item quantities across categories, can remove items and checks out together", () => {
    const checkout = vi.fn(() => ({ ok: true as const, total: 7900, qty: 4 }));
    render(<MorningMenuScreen state={makeState()} initialPanel="gap-shop" onOpenEyes={vi.fn()} onBuyCatalogBatch={checkout} />);
    fireEvent.change(screen.getByLabelText("购买数量"), { target: { value: "3" } });
    fireEvent.click(screen.getByLabelText("选购润滑液"));
    fireEvent.click(screen.getByRole("tab", { name: "日用品" }));
    fireEvent.click(screen.getByLabelText("选购昆虫采集套装"));
    expect(screen.getByText("合计 7,900円")).toBeTruthy();
    fireEvent.click(screen.getByText("已选 2 种"));
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.getByText("已选3个")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("选购昆虫采集套装"));
    expect(screen.getByText("合计 900円")).toBeTruthy();
    fireEvent.click(screen.getByText("已选 1 种"));
    fireEvent.click(screen.getByLabelText("选购昆虫采集套装"));
    fireEvent.click(screen.getByText("批量购买"));
    expect(checkout).toHaveBeenCalledWith([{ itemId: 40, qty: 3 }, { itemId: 25, qty: 1 }]);
    expect(screen.getByText("批量购买")).toBeDisabled();
    expect(screen.getByTestId("morning-gap-shop")).toHaveTextContent("购买成功：2 种，共 4 件");
  });

  it("blocks over-budget orders and keeps the selection on a rejected checkout", () => {
    const state = makeState();
    state.money = 300;
    const checkout = vi.fn(() => ({ ok: false as const, code: ITEM_STOCK_CODE.SOLD_OUT, itemId: 81 }));
    render(<MorningMenuScreen state={state} initialPanel="gap-shop" onOpenEyes={vi.fn()} onBuyCatalogBatch={checkout} />);
    fireEvent.click(screen.getByLabelText("选购润滑液"));
    fireEvent.click(screen.getByLabelText("选购平价食材"));
    const button = screen.getByText("批量购买");
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByLabelText("选购润滑液"));
    fireEvent.click(button);
    expect(screen.getByTestId("morning-gap-shop")).toHaveTextContent("整单未扣款");
    expect(screen.getByLabelText("选购平价食材")).toBeChecked();
    fireEvent.click(screen.getByText("清空"));
    expect(button).toBeDisabled();
  });

  it("can open directly on the 隙间商店 panel after night settlement", () => {
    render(<MorningMenuScreen state={makeState()} initialPanel="gap-shop" onOpenEyes={() => {}} />);
    expect(screen.getByTestId("morning-gap-shop")).toBeTruthy();
  });

  it("renders SHOP panels above the scrolling menu and closes them via button, scrim, or Escape", () => {
    render(<MorningMenuScreen state={makeState()} onOpenEyes={() => {}} />);

    fireEvent.click(command(103));
    const shopPanel = screen.getByTestId("morning-menu-panel");
    expect(shopPanel.parentElement).toBe(document.body);
    fireEvent.click(screen.getByTestId("morning-panel-close"));
    expect(screen.queryByTestId("morning-gap-shop")).toBeNull();

    fireEvent.click(command(103));
    fireEvent.click(screen.getByTestId("morning-menu-panel"));
    expect(screen.queryByTestId("morning-gap-shop")).toBeNull();

    fireEvent.click(command(103));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("morning-gap-shop")).toBeNull();
  });

  it("opens a SAVE/LOAD page with 3 存档位 and saves to an empty slot", async () => {
    const onSaveSlot = vi.fn().mockResolvedValue(true);
    const onLoadSlot = vi.fn();
    const onRefreshSlots = vi.fn();
    render(
      <MorningMenuScreen
        state={makeState()}
        onOpenEyes={() => {}}
        onSaveSlot={onSaveSlot}
        onLoadSlot={onLoadSlot}
        onRefreshSlots={onRefreshSlots}
        saveSlots={[
          { slot: 1, exists: false, savedAt: null, summary: null },
          { slot: 2, exists: false, savedAt: null, summary: null },
          { slot: 3, exists: false, savedAt: null, summary: null },
        ]}
        lastSavedAt={123456789}
      />,
    );
    fireEvent.click(command(300));
    const panel = screen.getByTestId("morning-save-panel");
    expect(panel.textContent).toContain("SAVE / LOAD");
    expect(onRefreshSlots).toHaveBeenCalled();
    // three slots, each labelled 空存档位.
    const saveButtons = screen.getAllByTestId("morning-save-slot-button");
    expect(saveButtons).toHaveLength(3);
    expect(screen.getAllByTestId("morning-save-slot-label")[0]!.textContent).toContain("空存档位");
    // saving to an empty slot needs no confirm.
    fireEvent.click(saveButtons[1]!); // slot 2
    expect(onSaveSlot).toHaveBeenCalledWith(2);
    await waitFor(() => {
      expect(screen.getByTestId("morning-save-message").textContent).toContain("已存档到存档位 2");
    });
  });

  it("overwriting an existing slot needs a two-click confirm", async () => {
    const onSaveSlot = vi.fn().mockResolvedValue(true);
    render(
      <MorningMenuScreen
        state={makeState()}
        onOpenEyes={() => {}}
        onSaveSlot={onSaveSlot}
        saveSlots={[
          { slot: 1, exists: true, savedAt: 111, summary: { day: 3, place: "神社:本堂", name: "阿求" } },
          { slot: 2, exists: false, savedAt: null, summary: null },
          { slot: 3, exists: false, savedAt: null, summary: null },
        ]}
      />,
    );
    fireEvent.click(command(300));
    const saveBtn = screen.getAllByTestId("morning-save-slot-button")[0]!; // slot 1 (exists)
    expect(screen.getAllByTestId("morning-save-slot-label")[0]!.textContent).toContain("第3日");
    fireEvent.click(saveBtn); // first click → arm confirm
    expect(onSaveSlot).not.toHaveBeenCalled();
    expect(saveBtn.textContent).toContain("确认覆盖");
    fireEvent.click(saveBtn); // second click → save
    expect(onSaveSlot).toHaveBeenCalledWith(1);
  });

  it("读档 needs a two-click confirm and only works on a filled slot", async () => {
    const onLoadSlot = vi.fn().mockResolvedValue(true);
    render(
      <MorningMenuScreen
        state={makeState()}
        onOpenEyes={() => {}}
        onLoadSlot={onLoadSlot}
        saveSlots={[
          { slot: 1, exists: true, savedAt: 111, summary: { day: 3, place: "神社:本堂", name: "阿求" } },
          { slot: 2, exists: false, savedAt: null, summary: null },
          { slot: 3, exists: false, savedAt: null, summary: null },
        ]}
      />,
    );
    fireEvent.click(command(300));
    const loadButtons = screen.getAllByTestId("morning-load-slot-button");
    // slot 2/3 empty → load disabled.
    expect((loadButtons[1] as HTMLButtonElement).disabled).toBe(true);
    const loadBtn = loadButtons[0]!; // slot 1 filled
    fireEvent.click(loadBtn); // first click → arm confirm
    expect(onLoadSlot).not.toHaveBeenCalled();
    expect(loadBtn.textContent).toContain("确认读档");
    fireEvent.click(loadBtn); // second click → load
    expect(onLoadSlot).toHaveBeenCalledWith(1);
    await waitFor(() => {
      expect(screen.getByTestId("morning-save-message").textContent).toContain("已读取存档位 1");
    });
  });

  it("hides the unwired entries and keeps the wired ones available", () => {
    render(<MorningMenuScreen state={makeState()} onOpenEyes={() => {}} />);
    const codes = screen
      .getAllByTestId("morning-menu-command")
      .map((el) => el.getAttribute("data-command-code"));
    // 未接入 / DLC 暂不做的入口整条不渲染 —— 不再以灰色按钮占位。
    for (const hidden of [112, 150, 151, 600, 666]) {
      expect(codes).not.toContain(String(hidden));
    }
    // [200] SAVE 与 [411] 出现场所列表已撤下。
    expect(codes).not.toContain("200");
    expect(codes).not.toContain("411");
    // 已有真实状态来源的页面保持可用。
    for (const wired of [120, 106, 107, 3333, 160, 161, 105, 111, 410, 108, 109, 300]) {
      expect(command(wired)).not.toBeDisabled();
    }
    // 按运行时装态开关的入口仍然显示（[113] L3 未开启时置灰并给 reason）。
    expect(command(113)).toBeDisabled();
    expect(command(113).getAttribute("title")).toContain("L3");
    expect(codes).toEqual([
      "100", "102", "120", // 起居
      "101", "104", "105", "106", "107", "108", "109", "110", "111", // 情报一览
      "103", "410", "500", // 商店与服务
      "160", "161", "300", "3333", "400", "420", "113", "114", // 系统
    ]);
  });

  it("shows actual score progress, acquisition conditions and owned tracks", () => {
    const state = makeState();
    collectPerformanceScore(state, 1, 1, { int: () => 0 });
    render(<MorningMenuScreen state={state} onOpenEyes={() => {}} />);
    fireEvent.click(command(106));
    expect(screen.getByText(/已收藏 2\/428/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /東方靈異伝/ }));
    expect(screen.getByText(/对灵梦演奏大成功/)).toBeTruthy();
    expect(screen.getByText(/A Sacred Lot/)).toBeTruthy();
    expect(screen.getAllByText("未取得").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "只看已收藏" }));
    expect(screen.queryByText("未取得")).toBeNull();
  });

  it("unlocks the pillow from the real morning tutorial action and hides its acquisition route", () => {
    const previous = useGameStateStore.getState();
    const state = makeState();
    state.flagStore[FLAG_ID.チュート文累計] = 290;
    state.flagStore[FLAG_ID.チュートBONUS進行] = 3;
    useGameStateStore.setState({ state });
    function Harness() {
      const live = useGameStateStore(store => store.state)!;
      const read = useGameStateStore(store => store.readTutorialTopicAction);
      return <MorningMenuScreen state={live} onOpenEyes={() => {}} onReadTutorialTopic={read} />;
    }
    try {
      render(<Harness />);
      fireEvent.click(command(420));
      expect(screen.getByTestId("morning-tutorial")).toHaveTextContent("甜蜜安眠枕");
      fireEvent.click(screen.getByRole("button", { name: "时间停止" }));
      expect(useGameStateStore.getState().state?.items?.[404]).toBeUndefined();
      fireEvent.click(screen.getByRole("button", { name: "读完，返回目录" }));
      expect(screen.getByTestId("morning-tutorial-message")).toHaveTextContent("甜蜜安眠枕");
      expect(useGameStateStore.getState().state?.items?.[404]).toBe(1);
      fireEvent.click(screen.getByTestId("morning-panel-close"));
      fireEvent.click(command(104));
      expect(screen.getByTestId("morning-inventory").querySelector('[data-item-id="404"]')).not.toHaveTextContent("累计研读达到 300");
    } finally {
      cleanup();
      useGameStateStore.setState(previous);
    }
  });

  it("opens the [3333] 日历 panel and shows 节日 when today is one", () => {
    const s = makeState();
    s.time = { ...s.time, season: 4, date: 14 }; // 冬之月 14日 = 情人節
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(3333));
    const panel = screen.getByTestId("morning-calendar");
    expect(screen.getByRole("dialog", { name: "日历" }).className).toContain("morning-menu__modal--calendar");
    expect(panel.textContent).toContain("节日：情人節");
    expect(panel.textContent).toContain("今天");
  });

  it("opens the [120] 搬家 panel and routes home picks through onSetHomeLocation", () => {
    const onSetHomeLocation = vi.fn();
    const s = makeState();
    s.time.dayIndex = 0; // 首日免判定
    render(
      <MorningMenuScreen
        state={s}
        onOpenEyes={() => {}}
        onSetHomeLocation={onSetHomeLocation}
      />,
    );
    fireEvent.click(command(120));
    const panel = screen.getByTestId("morning-movehome");
    // [120] follows SET_MAINHOME's region → room flow.
    fireEvent.click(
      screen.getAllByTestId("morning-movehome-residence-region-tab")
        .find((button) => button.getAttribute("data-map") === "人間の里")!,
    );
    const choices = screen.getAllByTestId("morning-home-choice");
    expect(choices.length).toBeGreaterThan(0);
    const target = choices.find((b) => b.getAttribute("data-location") === "人間之里:空的部屋")!;
    fireEvent.click(target);
    expect(onSetHomeLocation).toHaveBeenCalledWith("人間之里:空的部屋");
    // OMANEKI 门测试:把 master 移到待客室后,所有选项应被替换成警告段
    expect(panel.textContent).not.toContain("正在待客室");
  });

  it("blocks the [120] 搬家 panel when master is 客中 (in 待客室)", () => {
    const s = makeState();
    s.master.location = "神社:待客室"; // OMANEKI_PLACE
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(120));
    expect(screen.getByTestId("morning-movehome-omaneki").textContent).toContain("正在待客室");
    // 选项按钮应被替换成警告段,不再列出私室候補
    expect(screen.queryAllByTestId("morning-home-choice")).toHaveLength(0);
  });

  it("opens the [107] 礼物 panel and shows the per-chara history with empty state when none", () => {
    const s = makeState();
    s.gifts = {
      1: {
        records: [
          { count: 1, score: 720, day: 3, area: 5, adject: 200, main: 30, name: "高级红茶" },
          { count: 2, score: 320, day: 5, area: 5, adject: 201, main: 31, name: "便宜香烟" },
        ],
        favoriteIdx: 0,
        latestIdx: 1,
        todayIdx: undefined,
      },
    };
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(107));
    const panel = screen.getByTestId("morning-gifts");
    // chara picker 显示灵梦并有 2 次送出计数
    const pick = screen.getAllByTestId("morning-gift-pick").find((b) => b.getAttribute("data-chara") === "1")!;
    expect(pick.textContent).toContain("已送 2 次");
    // 详情行渲染
    const rows = screen.getAllByTestId("morning-gift-list")[0]!.children;
    expect(rows.length).toBeGreaterThan(0);
    // 收藏(720 分)应该带 ★
    expect(rows[0]!.textContent).toContain("★");
    expect(rows[0]!.textContent).toContain("高级红茶");
    // 累计 2 次
    expect(panel.textContent).toContain("累计送出 2 次");
  });

  it("[107] 礼物 panel shows empty state for a chara with no gift history", () => {
    const s = makeState();
    // 灵梦 gifts 字段缺失
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(107));
    expect(screen.getByTestId("morning-gift-empty").textContent).toContain("还没有送给");
  });

  it("[104] inventory uses items.bundle as 2nd-tier fallback for IDs not in SHOP_CATALOG", () => {
    const s = makeState();
    s.items = { ...s.items, 625: 2, 141: 625 };
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(104));
    const panel = screen.getByTestId("morning-inventory");
    expect(panel.textContent).toContain("龙血");
    expect(panel.textContent).not.toContain("兽的报恩");
    expect(panel.querySelector('[data-item-id="141"]')).toBeNull();
  });

  it("shows only actually held room credentials in the inventory and supports key searches", () => {
    const s = makeState();
    s.items = {};
    const room = "人間之里:慧音宅";
    s.charas[1]!.callName = "慧音";
    s.charas[1]!.homeLocation = s.charas[1]!.location = room;
    configurePrivateAccess(s, true);
    const door = refreshPrivateDoor(s, room)!;
    s.privateAccess!.keys.push({ doorId: room, grantedBy: 1, keyVersion: door.keyVersion, grantedAt: s.time.tickValue });
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(104));
    const panel = screen.getByTestId("morning-inventory");
    expect(panel).toHaveTextContent("慧音宅的备用钥匙");
    expect(panel).not.toHaveTextContent("慧音交给你的备用钥匙");
    expect(panel).not.toHaveTextContent("当前没有持有道具");
    fireEvent.change(screen.getByLabelText("搜索道具"), { target: { value: "不存在" } });
    expect(panel).toHaveTextContent("没有符合条件的物品");
    fireEvent.change(screen.getByLabelText("搜索道具"), { target: { value: "慧音" } });
    expect(panel.querySelector("[data-door-key]")).toBeTruthy();
  });

  it("paginates items and keys together and resets or clamps the page as results change", () => {
    const s = makeState();
    const room = "人間之里:慧音宅";
    s.charas[1]!.homeLocation = s.charas[1]!.location = room;
    configurePrivateAccess(s, true);
    const door = refreshPrivateDoor(s, room)!;
    s.privateAccess!.keys.push({ doorId: room, grantedBy: 1, keyVersion: door.keyVersion, grantedAt: s.time.tickValue });
    s.items = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, 20]));
    const view = render(<MorningMenuScreen state={s} initialPanel="inventory" onOpenEyes={() => {}} />);
    const panel = screen.getByTestId("morning-inventory");
    const entries = () => panel.querySelectorAll("article");
    expect(entries()).toHaveLength(10);
    expect(panel.querySelector("dt")?.textContent).toBe("用途");
    expect(screen.getByText("上一页")).toBeDisabled();
    fireEvent.click(screen.getByText("下一页"));
    expect(entries()[0]?.getAttribute("data-item-id")).toBe("11");
    fireEvent.click(screen.getByText("查看下一页"));
    expect(entries()).toHaveLength(1);
    expect(screen.getByText("回到页首")).toBeInTheDocument();
    expect(entries()[0]).toHaveAttribute("data-door-key", room);
    expect(screen.getByText("下一页")).toBeDisabled();
    view.rerender(<MorningMenuScreen state={{ ...s, items: { ...s.items, 20: 0 } }} initialPanel="inventory" onOpenEyes={() => {}} />);
    expect(entries()).toHaveLength(10);
    expect(entries()[9]).toHaveAttribute("data-door-key", room);
    fireEvent.change(screen.getByLabelText("道具分类"), { target: { value: "房间钥匙" } });
    expect(entries()).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("道具分类"), { target: { value: "全部" } });
    expect(entries()[0]?.getAttribute("data-item-id")).toBe("1");
    fireEvent.change(screen.getByLabelText("跳转到道具页"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("搜索道具"), { target: { value: "慧音宅" } });
    expect(entries()).toHaveLength(1);
    expect(screen.queryByText("下一页")).toBeNull();
  });

  it("shows only the note itself and searches the visible copy without exposing the gift slot", () => {
    const state = makeState();
    state.items = { 37: 1, 15: 2, 141: 3, 99999: 1 };
    render(<MorningMenuScreen state={state} initialPanel="inventory" onOpenEyes={() => {}} />);
    const panel = screen.getByTestId("morning-inventory");
    expect(panel.querySelectorAll(".item-illustration__icon")).toHaveLength(3);
    expect(panel.querySelector('[data-item-id="141"]')).toBeNull();
    expect(panel.querySelector('[data-item-id="37"] .item-illustration__note')?.textContent)
      .toBe("可以钓鱼");
    expect(panel).not.toHaveTextContent("森近霖之助");
    expect(panel).toHaveTextContent("标签已经磨花了");
    const search = screen.getByLabelText("搜索道具");
    fireEvent.change(search, { target: { value: "可以钓鱼" } });
    expect(panel).toHaveTextContent("可以钓鱼");
    expect(panel).not.toHaveTextContent("鼻梁");
    fireEvent.change(search, { target: { value: "鼻梁" } });
    expect(panel).toHaveTextContent("鼻梁");
    expect(panel).not.toHaveTextContent("可以钓鱼");
  });

  it("renders and searches only the current explanation, including after an ability change", () => {
    const state = makeState();
    state.items = { 666: 1, 854: 1 };
    state.master.state.ABL[ABL_ID.教養] = 2;
    state.charas[54] = { ...state.charas[1]!, charaNum: 54, state: emptyCharaSlotState() };
    state.charas[54]!.state.ABL[ABL_ID.親密] = 4;
    const view = render(<MorningMenuScreen state={state} initialPanel="inventory" onOpenEyes={() => {}} />);
    const panel = screen.getByTestId("morning-inventory");
    expect(panel).toHaveTextContent("为什么要拿这样的东西");
    expect(panel).toHaveTextContent("向知识丰富的魔法使打听一下吧");
    expect(panel).not.toHaveTextContent("原版物品说明");
    const search = screen.getByLabelText("搜索道具");
    fireEvent.change(search, { target: { value: "因曲霉作用" } });
    expect(panel).toHaveTextContent("没有符合条件的物品");
    const next = structuredClone(state);
    next.master.state.ABL[ABL_ID.教養] = 3;
    next.charas[54]!.state.ABL[ABL_ID.親密] = 5;
    view.rerender(<MorningMenuScreen state={next} initialPanel="inventory" onOpenEyes={() => {}} />);
    expect(panel).toHaveTextContent("因曲霉作用");
    fireEvent.change(search, { target: { value: "" } });
    expect(panel).toHaveTextContent("从帕秋莉那学的");
    expect(panel).not.toHaveTextContent("为什么要拿这样的东西");
  });

  it("keeps uses searchable without displaying or matching acquisition routes", () => {
    const s = makeState();
    s.items = { 30: 1, 95: 1, 162: 2 };
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(104));
    const panel = screen.getByTestId("morning-inventory");
    expect(panel).toHaveTextContent("演奏");
    expect(panel).not.toHaveTextContent("河童道具屋购买");
    expect(panel).toHaveTextContent("成功时消耗 1 个并解除刻印");
    fireEvent.change(screen.getByLabelText("搜索道具"), { target: { value: "花屋" } });
    expect(panel).toHaveTextContent("没有符合条件的物品");
    fireEvent.change(screen.getByLabelText("搜索道具"), { target: { value: "演奏" } });
    expect(panel).toHaveTextContent("电子琴");
  });

  it("shows compounding uses but leaves recipe sources out of the inventory", () => {
    const s = makeState();
    s.items = { 29: 1, 500: 2, 607: 3 };
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(104));
    const panel = screen.getByTestId("morning-inventory");
    expect(panel.querySelector('[data-item-id="29"]')).toHaveTextContent("在自室使用「调合」");
    expect(panel.querySelector('[data-item-id="607"]')).toHaveTextContent("可在「调合」中作为素材");
    expect(panel.querySelector('[data-item-id="500"]')).not.toHaveTextContent("调合 Lv1 配方：山菜×1、水 → 1 个");
    fireEvent.change(screen.getByLabelText("搜索道具"), { target: { value: "调合" } });
    expect(panel.querySelectorAll("[data-item-id]")).toHaveLength(3);
  });

  it("opens the hunting ledger and keeps the trap usage in the inventory", () => {
    const s = makeState();
    s.huntingTraps = [{ location: "魔法之森:菌菇群生地", type: 132, placedDay: 0, progressedDay: 1, density: 5, alertness: 73, durability: 23, caughtId: 13, caughtDay: 1 }];
    s.huntingCaptures = { 13: 1 };
    s.items = { 132: 1, 702: 2 };
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(109));
    const ledger = screen.getByTestId("morning-hunting-list");
    expect(ledger).toHaveTextContent("已设置陷阱：1 / 3");
    expect(ledger).toHaveTextContent("有猎物上钩");
    expect(ledger).toHaveTextContent("捕获 ×1");
    fireEvent.click(screen.getByTestId("morning-panel-close"));
    fireEvent.click(command(104));
    const inventory = screen.getByTestId("morning-inventory");
    expect(inventory.querySelector('[data-item-id="132"]')).toHaveTextContent("陷阱完好时回收");
    expect(inventory.querySelector('[data-item-id="702"]')).not.toHaveTextContent("设置狩猎陷阱并收取猎物");
  });

  it("shows feed and fertilizer uses without acquisition routes", () => {
    const s = makeState();
    s.items = { 83: 1, 711: 3, 712: 2, 636: 1 };
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(104));
    const inventory = screen.getByTestId("morning-inventory");
    expect(inventory.querySelector('[data-item-id="83"]')).toHaveTextContent("消耗 1 个供所有动物当日进食");
    expect(inventory.querySelector('[data-item-id="711"]')).not.toHaveTextContent("日结时产蛋");
    expect(inventory.querySelector('[data-item-id="712"]')).not.toHaveTextContent("死亡蠕虫");
    expect(inventory.querySelector('[data-item-id="636"]')).not.toHaveTextContent("清理饲育动物积累的粪便");
    expect(inventory.querySelector('[data-item-id="636"]')).toHaveTextContent("肥料");
  });

  it("explains special items and the installed pool modifications without bypassing their staged commands", () => {
    const s = makeState();
    s.items = { 38: 1, 521: 1, 530: 1 };
    s.flagStore[1022] = 5;
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} onUseInventoryItem={vi.fn()} />);
    fireEvent.click(command(104));
    const inventory = screen.getByTestId("morning-inventory");
    const pool = inventory.querySelector('[data-item-id="38"]');
    expect(pool).toHaveTextContent("自走马达（已安装）");
    expect(pool).toHaveTextContent("温水机能（5000 円）");
    expect(pool).toHaveTextContent("不可思议的泡");
    expect(inventory.querySelector('[data-item-id="521"]')).toHaveTextContent("选择占卜");
    expect(inventory.querySelector('[data-item-id="521"]')).not.toHaveTextContent("清晨随同收藏隙间补充");
    expect(inventory.querySelector('[data-item-id="530"]')).toHaveTextContent("选择一名角色使用");
    expect(screen.queryByTestId("morning-inventory-use")).toBeNull();
  });

  it("describes battle aids and training devices without acquisition routes", () => {
    const s = makeState();
    s.items = { 28: 1, 403: 1, 856: 1 };
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    fireEvent.click(command(104));
    const inventory = screen.getByTestId("morning-inventory");
    expect(inventory.querySelector('[data-item-id="28"]')).toHaveTextContent("Easy、Normal、Hard");
    expect(inventory.querySelector('[data-item-id="403"]')).not.toHaveTextContent("首次战胜犬走椛后再次挑战");
    expect(inventory.querySelector('[data-item-id="856"]')).toHaveTextContent("开战前选择携带，消耗 1 个");
    expect(inventory.querySelector('[data-item-id="856"]')).toHaveTextContent("初始残机增加 1");
    expect(inventory.querySelector('[data-item-id="856"]')).not.toHaveTextContent("调合 Lv4");
  });

  it("[104] offers use only for modelled COMF490 consumables", () => {
    const s = makeState();
    s.items = { 121: 1, 132: 2 };
    const onUseInventoryItem = vi.fn(() => ({ ok: true, message: "使用了巧克力。" }));
    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} onUseInventoryItem={onUseInventoryItem} />);
    fireEvent.click(command(104));
    const buttons = screen.getAllByTestId("morning-inventory-use");
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]!);
    expect(onUseInventoryItem).toHaveBeenCalledWith(121);
    expect(screen.getByTestId("morning-inventory-message")).toHaveTextContent("使用了巧克力");
  });

  it("opens the supported [105] collection, [111] special-dish, and [410] gathering ledgers", () => {
    const s = makeState();
    s.charas[1]!.state.CFLAG[100] = 2;
    s.flagStore[700] = 10;
    s.learnedMenu = { 1: 100 };
    const onClaimPantyCollectionBonus = vi.fn(() => true);
    const onSellPantyDuplicates = vi.fn(() => 1);
    render(
      <MorningMenuScreen
        state={s}
        onOpenEyes={() => {}}
        onClaimPantyCollectionBonus={onClaimPantyCollectionBonus}
        onSellPantyDuplicates={onSellPantyDuplicates}
      />,
    );

    fireEvent.click(command(105));
    expect(screen.getByTestId("morning-collection")).toHaveTextContent("灵梦的前缎带胖次");
    fireEvent.click(screen.getByTestId("morning-collection-sell-duplicates"));
    expect(onSellPantyDuplicates).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("morning-collection-bonus-1"));
    expect(onClaimPantyCollectionBonus).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByTestId("morning-panel-close"));

    fireEvent.click(command(111));
    expect(screen.getByTestId("morning-special-dishes")).toHaveTextContent("习得");
    fireEvent.click(screen.getByTestId("morning-panel-close"));

    fireEvent.click(command(410));
    expect(screen.getByTestId("morning-gathering-list")).toHaveTextContent("普通的菌菇");
    fireEvent.change(screen.getByLabelText("采集地点"), { target: { value: "2" } });
    expect(screen.getByTestId("morning-gathering-list")).toHaveTextContent("竹笋");
    expect(screen.getByTestId("morning-gathering-list")).not.toHaveTextContent("普通的菌菇");
  });

  it("[160] commission reset: two-step confirm → runs onReset and shows result", () => {
    const onResetCommissions = vi.fn(() => ({ resetSlots: 2, resetFlags: 4 }));
    const s = makeState();
    s.commissions = { offers: {}, slots: [
      { iraiId: 1001, clientId: 1, localId: 1, kind: "common", task: "work", deadlineDay: 0, acceptedDay: 0 },
      { iraiId: 2008, clientId: 2, localId: 8, kind: "common", task: "deliver_person", deadlineDay: 3, acceptedDay: 0, targetCharaNum: 1 },
    ] };
    s.charas[1]!.state.CFLAG[403] = 2;
    s.charas[1]!.state.CFLAG[404] = 1001;
    render(
      <MorningMenuScreen
        state={s}
        onOpenEyes={() => {}}
        onResetCommissions={onResetCommissions}
      />,
    );
    fireEvent.click(command(160));
    const panel = screen.getByTestId("morning-reset-commission");
    expect(panel.textContent).toContain("进行中委托");
    // step 1: confirm
    fireEvent.click(screen.getByTestId("morning-reset-commission-confirm"));
    // step 2: doit
    fireEvent.click(screen.getByTestId("morning-reset-commission-doit"));
    expect(onResetCommissions).toHaveBeenCalledTimes(1);
    // result shown
    expect(screen.getByTestId("morning-reset-commission-done").textContent).toContain("清空 2");
  });

  it("[160] commission reset: cancel at step 1 → no reset called", () => {
    const onResetCommissions = vi.fn(() => ({ resetSlots: 0, resetFlags: 0 }));
    render(
      <MorningMenuScreen
        state={makeState()}
        onOpenEyes={() => {}}
        onResetCommissions={onResetCommissions}
      />,
    );
    fireEvent.click(command(160));
    fireEvent.click(screen.getByTestId("morning-reset-commission-confirm"));
    // 点击 "算了" — 唯一非 danger 按钮 in ask2 容器
    const ask2 = screen.getByTestId("morning-reset-commission-ask2");
    const cancelBtn = Array.from(ask2.querySelectorAll("button")).find((b) => b.textContent === "算了")!;
    fireEvent.click(cancelBtn);
    expect(onResetCommissions).not.toHaveBeenCalled();
  });

  it("[161] clothes reset: confirms two-step → restores NPC defaults + clears coordinates (master excluded)", () => {
    const onResetClothes = vi.fn(() => ({ resetNpcs: 1, resetCoords: 2 }));
    const s = makeState();
    (s as any).outfitSets = {
      1: { 1: { 帽子: 5 }, 2: { 靴: 12 } },
      2: { 1: { 帽子: 9 } },
    };
    render(
      <MorningMenuScreen
        state={s}
        onOpenEyes={() => {}}
        onResetClothes={onResetClothes}
      />,
    );
    fireEvent.click(command(161));
    const panel = screen.getByTestId("morning-reset-clothes");
    // NPC 计数=1 (chara 1), 套装计数=3 (chara 1 的 2 个 + chara 2 的 1 个)
    // textContent strips <strong> tags, so just match the inner number+text.
    expect(panel.textContent).toContain("1");
    expect(panel.textContent).toContain("名");
    expect(panel.textContent).toContain("当前 3 个");
    // 明确说明排除 master
    expect(panel.textContent).toContain("主角不参与");
    // step 1
    fireEvent.click(screen.getByTestId("morning-reset-clothes-confirm"));
    // step 2
    fireEvent.click(screen.getByTestId("morning-reset-clothes-doit"));
    expect(onResetClothes).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("morning-reset-clothes-done").textContent).toContain("恢复 1");
  });

  it("lets the residence panel set the configured wake time", () => {
    const onSetWakeMinute = vi.fn();
    render(
      <MorningMenuScreen
        state={makeState()}
        onOpenEyes={() => {}}
        onSetWakeMinute={onSetWakeMinute}
      />,
    );
    expect(screen.getByTestId("screen-morning-menu").textContent).toContain("［起床时间］：08:00");
    fireEvent.click(command(102));
    expect(screen.getByTestId("morning-residence-panel").textContent).toContain("08:00");
    const seven = screen.getAllByTestId("morning-wake-choice").find((b) => b.textContent === "07:00")!;
    fireEvent.click(seven);
    expect(onSetWakeMinute).toHaveBeenCalledWith(420);
  });

  it("keeps [102] private-room scheduling separate from [120] map-based moving", () => {
    const state = makeState();
    state.charas[1]!.state.CFLAG[CFLAG_ID.神社在住] = 1;
    state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
    const onSetHomeLocation = vi.fn();

    render(
      <MorningMenuScreen
        state={state}
        onOpenEyes={() => {}}
        onSetHomeLocation={onSetHomeLocation}
      />,
    );
    fireEvent.click(command(102));

    expect(screen.getByTestId("morning-cohabitation")).toBeTruthy();
    expect(screen.queryAllByTestId("morning-home-choice")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("morning-cohab-choice"));
    expect(onSetHomeLocation).toHaveBeenCalledWith("神社:霊夢私室");
  });

  it("shows S6 regional weather effects in the waking menu", () => {
    const s = makeState();
    s.master.location = "魔界:入口";
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.晴;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.无风;

    render(<MorningMenuScreen state={s} onOpenEyes={() => {}} />);
    const text = screen.getByTestId("screen-morning-menu").textContent ?? "";
    expect(text).toContain("［天气］：天候不可知（魔界）");
    expect(text).toContain("风:强风");
  });

  it("closes the calendar with the shared panel close button", () => {
    render(<MorningMenuScreen state={makeState()} onOpenEyes={() => {}} />);
    fireEvent.click(command(3333));
    expect(screen.getByTestId("morning-calendar")).toBeTruthy();
    expect(screen.queryByTestId("excom-panel")).toBeNull();
    fireEvent.click(screen.getByTestId("morning-panel-close"));
    expect(screen.queryByTestId("morning-calendar")).toBeNull();
  });

  it("opens OPTION 角色绘的类型 and flips 立絵種類 via the callback", () => {
    const state = makeState();
    state.flagStore = {};
    const onTogglePortraitKind = vi.fn();
    render(
      <MorningMenuScreen
        state={state}
        onOpenEyes={() => {}}
        onTogglePortraitKind={onTogglePortraitKind}
      />,
    );
    fireEvent.click(command(400)); // OPTION
    const toggle = screen.getByTestId("morning-option-toggle-portrait-kind");
    expect(toggle.textContent).toBe("角色绘的类型 — 立绘"); // flag absent → standing
    fireEvent.click(toggle);
    expect(onTogglePortraitKind).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("morning-option-close"));
    expect(screen.queryByTestId("morning-option")).toBeNull();
  });

  it("renders OPTION [3] as 颜绘 when 立絵種類 == 1", () => {
    const state = makeState();
    state.flagStore = { 1047: 1 };
    render(<MorningMenuScreen state={state} onOpenEyes={() => {}} />);
    fireEvent.click(command(400));
    expect(screen.getByTestId("morning-option-toggle-portrait-kind").textContent).toContain("颜绘");
  });
});
// ── 睁眼等待门 — agent-night sidecar progress on the morning menu ────────────
describe("MorningMenuScreen — night wait gate", () => {
  function setStatus(entries: { charaNum: number; name: string; phase: "reflecting" | "reviewing" | "judging-diary" | "writing" | "settled" | "failed" }[]): void {
    useGameStateStore.setState({
      nightCycleStatus: { running: true, dayIndex: 2, phase: "preparing", entries },
    });
  }

  afterEach(() => {
    useGameStateStore.setState({ nightCycleStatus: null });
    vi.useRealTimers();
  });

  it("shows per-character progress lines and 少女祈祷中 while the cycle runs", () => {
    setStatus([
      { charaNum: 1, name: "灵梦", phase: "reflecting" },
      { charaNum: 2, name: "魔理沙", phase: "writing" },
      { charaNum: 3, name: "帕秋莉", phase: "failed" },
    ]);
    render(<MorningMenuScreen state={makeState()} onOpenEyes={() => {}} />);

    const status = screen.getByTestId("morning-night-status");
    expect(screen.getByTestId("morning-night-status-generic").textContent).toContain("少女祈祷中");
    expect(screen.getAllByTestId("morning-night-status-chara").map((el) => el.textContent))
      .toEqual(["灵梦正在回想一天的经历", "魔理沙正在写日记"]);
    // failed characters get no line.
    expect(status.textContent).not.toContain("帕秋莉");
  });

  it("distinguishes reviewing and diary judgment from actually writing", () => {
    setStatus([{ charaNum: 1, name: "灵梦", phase: "reviewing" },
      { charaNum: 2, name: "魔理沙", phase: "judging-diary" }, { charaNum: 3, name: "帕秋莉", phase: "settled" }]);
    render(<MorningMenuScreen state={makeState()} onOpenEyes={() => {}} />);
    const status = screen.getByTestId("morning-night-status");
    expect(status.textContent).toContain("正在整理反思");
    expect(status.textContent).toContain("正在考虑是否写日记");
    expect(status.textContent).not.toContain("正在写日记");
    expect(status.textContent).not.toContain("帕秋莉");
  });

  it("disables [100] while the cycle runs (immersive mode)", () => {
    const onOpenEyes = vi.fn();
    setStatus([{ charaNum: 1, name: "灵梦", phase: "reflecting" }]);
    render(<MorningMenuScreen state={makeState()} onOpenEyes={onOpenEyes} />);

    const openEyes = command(100) as HTMLButtonElement;
    expect(openEyes.disabled).toBe(true);
    fireEvent.click(openEyes);
    expect(onOpenEyes).not.toHaveBeenCalled();
  });

  it("renders no status block by default and [100] stays enabled", () => {
    const onOpenEyes = vi.fn();
    render(<MorningMenuScreen state={makeState()} onOpenEyes={onOpenEyes} />);
    expect(screen.queryByTestId("morning-night-status")).toBeNull();
    expect((command(100) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(command(100));
    expect(onOpenEyes).toHaveBeenCalledTimes(1);
  });

  it("offers the 不再等待 escape hatch only after 30s and abandons + wakes on pick", () => {
    vi.useFakeTimers();
    const onOpenEyes = vi.fn();
    const abandon = vi.fn();
    useGameStateStore.setState({ abandonNightCycleAction: abandon });
    setStatus([{ charaNum: 1, name: "灵梦", phase: "reflecting" }]);
    render(<MorningMenuScreen state={makeState()} onOpenEyes={onOpenEyes} />);

    expect(screen.queryByTestId("morning-night-skip")).toBeNull();
    act(() => { vi.advanceTimersByTime(30_000); });
    const skip = screen.getByTestId("morning-night-skip");
    fireEvent.click(skip);
    expect(abandon).toHaveBeenCalledTimes(1);
    expect(onOpenEyes).toHaveBeenCalledTimes(1);
  });
});

describe("春晓开发预览", () => {
  function key(key: string) {
    return fireEvent.keyDown(document.activeElement ?? document.body, { key });
  }

  it("keeps numbers as navigation, restores the trigger and switches views in place", () => {
    const open = vi.fn();
    render(<MorningMenuScreen state={makeState()} onOpenEyes={open} />);
    key("F8");
    try {
      expect(screen.getByTestId("screen-morning-menu")).toHaveAttribute("data-spring", "soft");
      key("F9");
      expect(screen.getByTestId("screen-morning-menu")).toHaveAttribute("data-spring", "light");
      key("F9");
      for (const digit of "104") key(digit);
      expect(document.activeElement).toBe(command(104));
      expect(screen.queryByTestId("morning-inventory")).toBeNull();
      fireEvent.mouseOver(command(103));
      expect(document.activeElement).toBe(command(104));
      fireEvent.click(command(104));
      expect(screen.getByTestId("morning-inventory")).toBeTruthy();
      for (const digit of "100") key(digit);
      expect(document.activeElement).not.toBe(command(100));
      fireEvent.click(screen.getByTestId("morning-panel-close"));
      expect(document.activeElement).toBe(command(104));
      key("ArrowRight");
      expect(document.activeElement).not.toBe(command(104));
      expect(open).not.toHaveBeenCalled();
    } finally {
      key("F8");
    }
    expect(screen.getByTestId("screen-morning-menu").textContent).toContain("【起居】");
  });

  it("blocks accidental activation while the number is incomplete or disabled", () => {
    render(<MorningMenuScreen state={makeState()} onOpenEyes={() => {}} />);
    key("F8");
    try {
      key("ArrowDown");
      expect(document.activeElement).toBe(command(100));
      key("1");
      expect(key("Enter")).toBe(false);
      key("1");
      key("3");
      expect(command(113)).toBeDisabled();
      expect(key("Enter")).toBe(false);
      key("Escape");
      expect(key("Enter")).toBe(true);
    } finally {
      key("F8");
    }
  });
});
