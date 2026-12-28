// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import GameStatusBar, { TextGameInfoPanel } from "./GameStatusBar";
import { emptyCharaSlotState, seedNamedStats, seedNamedStatMaxes, seedRelationStats, setCharaCstrTable, type GameState } from "../../../modernization/runtime";
import { ensureWeatherState } from "../../../modernization/runtime/state/weather-state.js";
import { COMMON_REGION, RAINBOW_ID, WEATHER_ID, WIND_ID } from "../../../modernization/runtime/weather/constants.js";
import { addItem } from "../../../modernization/runtime/state/items.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EX_ID, FLAG_ID, PALAM_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID } from "../../../modernization/runtime/state/settlement.js";
import { setEquipped } from "../../../modernization/runtime/state/tequip.js";
import { ITEM_FOLDING_UMBRELLA } from "../../../modernization/runtime/weather/umbrella.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock";

afterEach(() => {
  cleanup();
  setCharaCstrTable(null);
});

function makeState(money: number): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, callName: "主人公", location: "神社:居間", state: emptyCharaSlotState() },
    charas: {},
    flagStore: {},
    money,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("GameStatusBar", () => {
  it("keeps roster names as plain spans without a select handler", () => {
    const s = makeState(0);
    s.charas[1] = { charaNum: 1, callName: "霊梦", location: "神社:居間", state: emptyCharaSlotState() };
    render(<GameStatusBar state={s} />);
    expect(screen.getByTestId("status-bar-present").textContent).toContain("霊梦");
  });

  it("shows the real money from state, not a hardcoded value", () => {
    render(<GameStatusBar state={makeState(99999)} />);
    expect(screen.getByTestId("game-status-bar").textContent).toContain("99,999");
    expect(screen.getByTestId("game-status-bar").textContent).not.toContain("5000");
  });

  it("keeps the clock and weather together and switches the time glyph after dusk", () => {
    const s = makeState(0);
    const { container, rerender } = render(<GameStatusBar state={s} />);
    expect(container.querySelector(".status-bar__clock .status-bar__sun")).toBeTruthy();
    expect(container.querySelector(".status-bar__clock")?.textContent).toContain("08:00早晨");
    s.time.hourOfDay = 19;
    rerender(<GameStatusBar state={s} />);
    expect(container.querySelector(".status-bar__clock .status-bar__moon")).toBeTruthy();
    expect(screen.getByTestId("status-bar-weather").closest("button")).toBeNull();
    expect(screen.getByTestId("status-bar-tsp-row").contains(screen.getByTestId("status-bar-timestart"))).toBe(true);
  });

  it("updates the fixed face with the selected target and leaves a missing face empty", () => {
    const s = makeState(0);
    for (const id of [1, 2, 9999]) {
      s.charas[id] = { charaNum: id, callName: "角色" + id, location: s.master.location, state: emptyCharaSlotState() };
    }
    const before = JSON.stringify(s);
    const { container, rerender } = render(<TextGameInfoPanel state={s} target={1} />);
    const crop = () => container.querySelector(".text-game-info__face .sprite-crop__viewport");
    expect(crop()?.querySelector(".layered-sprite__canvas")).toBeTruthy();
    const first = crop()?.querySelector("img")?.getAttribute("src");
    rerender(<TextGameInfoPanel state={s} target={2} />);
    expect(crop()?.querySelector("img")?.getAttribute("src")).toBeTruthy();
    expect(crop()?.querySelector("img")?.getAttribute("src")).not.toBe(first);
    rerender(<TextGameInfoPanel state={s} target={9999} />);
    expect(crop()).toBeNull();
    expect(screen.getByTestId("status-bar-workline").textContent).toContain("角色9999");
    expect(JSON.stringify(s)).toEqual(before);
  });

  it("renders the master's stat bars", () => {
    render(<TextGameInfoPanel state={makeState(0)} />);
    expect(screen.getByTestId("status-bars-主人公")).toBeTruthy();
  });

  it("shows the focused target's 体力/気力 bars when a target is present", () => {
    const s = makeState(0);
    // A realistic NPC carries both its current values and the stat ceiling
    // (eraTW seeds the cap from the Chara CSV 基礎 values). The bar shows
    // value/realMax — seeded here via the namespace-free helpers.
    const tstate = seedNamedStatMaxes(
      seedNamedStats(emptyCharaSlotState(), { 体力: 40, 気力: 60 }),
      { 体力: 100, 気力: 100 },
    );
    s.charas[1] = {
      charaNum: 1,
      callName: "霊夢",
      location: "神社:居間",
      state: tstate,
    };
    render(<TextGameInfoPanel state={s} target={1} />);
    const targetBars = screen.getByTestId("status-bars-霊夢");
    expect(targetBars).toBeTruthy();
    // The target's real seeded value + real MAXBASE cap is shown (40/100).
    expect(targetBars.querySelector(".bar__num")?.textContent).toBe("40/100");
    const hp = within(targetBars).getByRole("progressbar", { name: "体力" });
    expect(hp.getAttribute("aria-valuenow")).toBe("40");
    expect(hp.getAttribute("aria-valuetext")).toBe("40/100");
    expect((hp.querySelector(".ascii-bar__filled") as HTMLElement).style.width).toBe("40%");
  });

  it("restores a persisted H-session status without an ephemeral target prop", () => {
    const s = makeState(0);
    s.charas[1] = {
      charaNum: 1,
      callName: "霊梦",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    s.training = {
      target: 1,
      startedAtTick: 10,
      startedDay: 0,
      lastTick: 20,
      lastCommandNo: 60,
      commandCount: 3,
      mode: "h",
      participants: [0, 1],
      recentCommands: [],
      vInserted: true,
      aInserted: false,
      currentPositionCommandNo: 60,
    };

    render(<GameStatusBar state={s} />);

    expect(screen.getByTestId("status-h-session")).toBeTruthy();
    expect(screen.getByTestId("status-h-session-target").textContent).toContain("霊梦");
    expect(screen.getByTestId("status-h-session-insertion").textContent).toContain("V 插入");
    expect(screen.getByTestId("status-h-session-position").textContent).toContain("正常位");
  });

  it("keeps H clothing, exposure, equipment, and owner visible after reload", () => {
    const s = makeState(0);
    s.charas[1] = {
      charaNum: 1,
      callName: "霊梦",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    s.charas[1].state.TEQUIP[TEQUIP_ID.避孕套] = 1;
    s.charas[1].state.TEQUIP[TEQUIP_ID.上半身裸露状態] = 1;
    s.training = {
      target: 1,
      startedAtTick: 10,
      startedDay: 0,
      lastTick: 20,
      lastCommandNo: 60,
      commandCount: 3,
      mode: "h",
      participants: [0, 1],
      recentCommands: [],
      vInserted: true,
      aInserted: false,
      currentPositionCommandNo: 60,
    };

    render(<GameStatusBar state={s} />);

    expect(screen.getByTestId("status-h-session-owner").textContent).toContain("主人公");
    expect(screen.getByTestId("status-h-session-clothing").textContent).toContain("上衣一");
    expect(screen.getByTestId("status-h-session-exposure").textContent).toContain("上身裸露");
    expect(screen.getByTestId("status-h-session-equipment").textContent).toContain("避孕套");
  });

  it("prints the focused character name only once across the status rows", () => {
    const s = makeState(0);
    s.charas[1] = {
      charaNum: 1,
      callName: "梦美",
      location: "神社:居間",
      state: seedNamedStatMaxes(
        seedNamedStats(emptyCharaSlotState(), { 体力: 2000, 気力: 1500 }),
        { 体力: 2000, 気力: 1500 },
      ),
    };
    render(<TextGameInfoPanel state={s} target={1} />);

    const panel = screen.getByTestId("text-game-info-panel");
    expect((panel.textContent?.match(/梦美/g) ?? [])).toHaveLength(1);
  });

  it("shows the focused target's alcohol face", () => {
    const s = makeState(0);
    const tstate = seedNamedStatMaxes(
      seedNamedStats(emptyCharaSlotState(), { 体力: 40, 気力: 60, 酒: 801 }),
      { 体力: 100, 気力: 100, 酒: 1000 },
    );
    s.charas[1] = { charaNum: 1, callName: "霊梦", location: "神社:居間", state: tstate };
    render(<TextGameInfoPanel state={s} target={1} />);
    expect(screen.getByTestId("status-alcohol-1").textContent).toContain("不省人事");
  });

  it("shows no target bars when no target is focused", () => {
    render(<TextGameInfoPanel state={makeState(0)} />);
    expect(screen.queryByTestId("status-bars-霊夢")).toBeNull();
  });

  it("shows the focused target's relational stats 好感度/信頼度/情緒♥/理性★/憤怒♥ (P-31)", () => {
    const s = makeState(0);
    const tstate = seedRelationStats(
      emptyCharaSlotState(),
      { 好感度: 250, 信頼度: 30, 情緒: 800, 理性: 200, 憤怒: 400 },
      { 情緒: 1000, 理性: 1000, 憤怒: 1000 },
    );
    s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: tstate };
    render(<TextGameInfoPanel state={s} target={1} />);
    const rel = screen.getByTestId("status-relation");
    expect(within(rel).getByText(/好感度 250/)).toBeTruthy();
    expect(within(rel).getByText(/信頼度 30/)).toBeTruthy();
    // 理性 200/1000 → 1★ (rationality, a ★ gauge); 情緒 800/1000 → 4♥;
    // 憤怒 400/1000 → 2♥ (the two emotional gauges use ♥/♡).
    const risei = screen.getByTestId("rel-risei");
    expect(risei.textContent).toContain("★☆☆☆☆");
    expect(within(risei).getByLabelText("1/5")).toHaveClass("status-bar__gauge--risei");
    expect(risei.querySelectorAll(".status-bar__gauge-symbol--filled")).toHaveLength(1);
    const joucho = screen.getByTestId("rel-joucho");
    expect(joucho.textContent).toContain("♥♥♥♥♡");
    expect(within(joucho).getByLabelText("4/5")).toHaveClass("status-bar__gauge--joucho");
    expect(joucho.querySelectorAll(".status-bar__gauge-symbol--filled")).toHaveLength(4);
    const fury = screen.getByTestId("rel-fury");
    expect(fury.textContent).toContain("!!!!!");
    expect(within(fury).getByLabelText("2/5")).toHaveClass("status-bar__gauge--fury");
    expect(fury.querySelectorAll(".status-bar__gauge-symbol--filled")).toHaveLength(2);
  });

  it("renders a calm freshly-loaded target as 理性 full / 情緒 + 憤怒 empty (P-31)", () => {
    // A character loaded from the CSV 基礎 caps starts calm: 理性 == its cap
    // (full ★), the two emotional gauges at 0 (empty ♥). Mirrors eraTW's
    // new-game seed (BEFORETRAIN.ERB:850 理性 = MAXBASE; 情緒/憤怒 = 0).
    const s = makeState(0);
    const tstate = seedRelationStats(
      emptyCharaSlotState(),
      { 情緒: 0, 理性: 1000, 憤怒: 0 },
      { 情緒: 1500, 理性: 1000, 憤怒: 1000 },
    );
    s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: tstate };
    render(<TextGameInfoPanel state={s} target={1} />);
    const risei = screen.getByTestId("rel-risei");
    expect(risei.textContent).toContain("★★★★★");
    expect(within(risei).getByLabelText("5/5")).toHaveClass("status-bar__gauge--risei");
    expect(risei.querySelectorAll(".status-bar__gauge-symbol--filled")).toHaveLength(5);
    const joucho = screen.getByTestId("rel-joucho");
    expect(joucho.textContent).toContain("♡♡♡♡♡");
    expect(within(joucho).getByLabelText("0/5")).toHaveClass("status-bar__gauge--joucho");
    expect(joucho.querySelectorAll(".status-bar__gauge-symbol--filled")).toHaveLength(0);
    const fury = screen.getByTestId("rel-fury");
    expect(fury.textContent).toContain("!!!!!");
    expect(within(fury).getByLabelText("0/5")).toHaveClass("status-bar__gauge--fury");
    expect(fury.querySelectorAll(".status-bar__gauge-symbol--filled")).toHaveLength(0);
  });

  it("uses @INFO_EMOTION's absolute /200 tiers, not a ratio of the 情緒 cap", () => {
    // Upstream: LIMIT(BASE:情緒/200, 0, 5) — every character caps 情緒 at 1500,
    // so 1200 already saturates the tier gauge (5♥) while the at-cap (pink)
    // marker only appears at 1500. A ratio gauge would show only 4♥ at 1200.
    const s = makeState(0);
    const tstate = seedRelationStats(
      emptyCharaSlotState(),
      { 情緒: 1200, 理性: 1000, 憤怒: 0 },
      { 情緒: 1500, 理性: 1000, 憤怒: 1000 },
    );
    s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: tstate };
    const { unmount } = render(<TextGameInfoPanel state={s} target={1} />);
    const joucho = screen.getByTestId("rel-joucho");
    expect(joucho.textContent).toContain("♥♥♥♥♥");
    expect(within(joucho).getByLabelText("5/5")).toBeTruthy();
    expect(joucho).not.toHaveClass("status-bar__gauge--full");

    const full = seedRelationStats(
      emptyCharaSlotState(),
      { 情緒: 1500, 理性: 1000, 憤怒: 0 },
      { 情緒: 1500, 理性: 1000, 憤怒: 1000 },
    );
    s.charas[1] = { ...s.charas[1]!, state: full };
    unmount();
    render(<TextGameInfoPanel state={s} target={1} />);
    const jouchoAtCapGauge = within(screen.getByTestId("rel-joucho")).getByLabelText("5/5");
    expect(jouchoAtCapGauge).toHaveClass("status-bar__gauge--full");
    expect(jouchoAtCapGauge).toHaveAttribute("title", "MAX");
  });

  it("shows no relational stats when no target is focused (P-31)", () => {
    render(<TextGameInfoPanel state={makeState(0)} />);
    expect(screen.queryByTestId("status-relation")).toBeNull();
  });

  it("shows H 体内精液量/充填率/生理/勃起/欲求 in the 状态 panel (A+B+C)", () => {
    const s = makeState(0);
    const tstate = emptyCharaSlotState();
    tstate.EX[EX_ID.精液残量] = 500;
    tstate.EX[EX_ID.アナル精液残量] = 120;
    tstate.BASE[BASE_ID.絶頂余韻] = 348;
    tstate.CFLAG[CFLAG_ID.生理周期] = 7; // 危险日
    tstate.CFLAG[CFLAG_ID.溜まってる度] = 800;
    tstate.BASE[BASE_ID.勃起] = 600; // ≥500 → 石更
    tstate.TALENT[TALENT_ID.性別] = 1; // 有女器无阴茎
    s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: tstate };
    const { rerender } = render(<TextGameInfoPanel state={s} target={1} />);
    const hb = screen.getByTestId("status-hbody");
    expect(within(hb).getByTestId("hbody-semen").textContent).toContain("膣内精液量:500");
    expect(within(hb).getByTestId("hbody-semen").textContent).toContain("肛内精液量:120");
    expect(within(hb).getByTestId("hbody-estrus").textContent).toContain("危险日");
    expect(within(hb).getByTestId("hbody-erection").textContent).toContain("石更");
    expect(within(hb).getByTestId("hbody-frustration").textContent).toContain("80%"); // 800/10
    expect(within(hb).getByTestId("hbody-frustration")).not.toHaveAttribute("data-desire-high");
    expect(within(hb).getByTestId("hbody-frustration").getAttribute("style")).toContain("rgb(252, 108, 188)");
    const afterglow = within(hb).getByTestId("hbody-afterglow");
    expect(afterglow).toHaveTextContent("高潮余韵：余韵强烈");
    expect(afterglow).not.toHaveTextContent("348");
    expect(within(hb).queryByTestId("hbody-ejaculate")).toBeNull(); // 无阴茎

    tstate.BASE[BASE_ID.絶頂余韻] = 140;
    rerender(<TextGameInfoPanel state={s} target={1} />);
    const updatedAfterglow = screen.getByTestId("hbody-afterglow");
    expect(updatedAfterglow).toHaveTextContent("高潮余韵：余韵尚存");
    expect(updatedAfterglow).not.toHaveTextContent("140");
  });

  it("activates the desire glow at 90%", () => {
    const s = makeState(0);
    const tstate = emptyCharaSlotState();
    tstate.CFLAG[CFLAG_ID.溜まってる度] = 900;
    s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: tstate };

    render(<TextGameInfoPanel state={s} target={1} />);

    const desire = screen.getByTestId("hbody-frustration");
    expect(desire).toHaveTextContent("90%");
    expect(desire).toHaveAttribute("data-desire-high", "true");
  });

  it("shows 射精槽 + [要去了！] when the target has a penis and 射精 is full (B)", () => {
    const s = makeState(0);
    const tstate = emptyCharaSlotState();
    tstate.TALENT[TALENT_ID.性別] = 3; // bit0 女器 + bit2 阴茎
    tstate.BASE[BASE_ID.射精] = 1000;
    tstate.MAXBASE = { ...tstate.MAXBASE, [BASE_ID.射精]: 1000 };
    tstate.TCVAR[TCVAR_ID.要去了] = 1;
    s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: tstate };
    render(<TextGameInfoPanel state={s} target={1} />);
    const ej = within(screen.getByTestId("status-hbody")).getByTestId("hbody-ejaculate");
    expect(ej.textContent).toContain("射精：1000/1000 [要去了！]");
  });

  it("shows 发情中 + 寸止 when set (B)", () => {
    const s = makeState(0);
    const tstate = emptyCharaSlotState();
    tstate.TCVAR[TCVAR_ID.発情] = 1;
    tstate.EX[EX_ID.Ｃ寸止め] = 3;
    tstate.EX[EX_ID.Ｖ寸止め] = 1;
    s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: tstate };
    render(<TextGameInfoPanel state={s} target={1} />);
    const hb = screen.getByTestId("status-hbody");
    expect(within(hb).getByTestId("hbody-estrus").textContent).toContain("发情中");
    expect(within(hb).getByTestId("hbody-chiburi").textContent).toContain("寸止：Ｃ3　Ｖ1");
  });

  it("swaps the TSP-row control between 时停 (enter) and 解除时停 (release) (P-4)", () => {
    // Not stopped → the「时停」enter button is shown, no release button.
    const s = makeState(0);
    const { unmount } = render(<GameStatusBar state={s} />);
    expect(screen.queryByTestId("status-bar-timestop")).toBeNull();
    expect(screen.getByTestId("status-bar-timestart").textContent).toContain("时停");
    unmount();
    // FLAG:70 (時間停止) set → the release button replaces it.
    const s2 = makeState(0);
    s2.flagStore[70] = 1;
    render(<GameStatusBar state={s2} />);
    expect(screen.queryByTestId("status-bar-timestart")).toBeNull();
    expect(screen.getByTestId("status-bar-timestop").textContent).toContain("解除时停");
  });

  it("shows main-HUD action hints for meal, dessert, time stop, and hypnosis", () => {
    const s = makeState(0);
    s.time.tickValue = 720;
    s.master.state.BASE[BASE_ID.TSP] = 20;
    s.master.state.BASE[BASE_ID.気力] = 10;
    s.master.state.TCVAR[TCVAR_ID.空腹時刻] = 600;
    s.master.state.TCVAR[TCVAR_ID.甜点空腹時刻] = 720;
    s.flagStore[FLAG_ID.催眠強度] = 25;

    render(<GameStatusBar state={s} />);

    const hints = screen.getByTestId("status-bar-hints").textContent ?? "";
    expect(hints).toContain("<可吃饭>");
    expect(hints).toContain("<可吃点心>");
    expect(hints).toContain("<时间停止可>");
    expect(hints).toContain("<催眠发动可>");
  });

  it("connects target work info and battle ability to the main HUD", () => {
    const s = makeState(0);
    s.time.tickValue = 9 * 60;
    s.time.hourOfDay = 9;
    const tstate = emptyCharaSlotState();
    tstate.ABL[ABL_ID.战斗能力] = 2;
    tstate.CFLAG[CFLAG_ID.行动] = 5;
    s.charas[2] = { charaNum: 2, callName: "留琴", location: "神社:居間", state: tstate };

    render(<TextGameInfoPanel state={s} target={2} />);

    const line = screen.getByTestId("status-bar-workline").textContent ?? "";
    expect(line).toContain("留琴");
    expect(line).toContain("工作情报：料理 工作日 18时~21时");
    expect(line).toContain("工作地点：厨房");
    expect(line).toContain("战斗能力：C 2");
    expect(line).toContain("工作中");
  });

  it("falls back to CSTR work info when the target has no transcribed work manifest arm", () => {
    const s = makeState(0);
    const tstate = emptyCharaSlotState();
    tstate.ABL[ABL_ID.战斗能力] = 1;
    tstate.CFLAG[CFLAG_ID.行动] = 5;
    s.charas[99] = {
      charaNum: 99,
      callName: "测试角色",
      location: "人間之里:中央広場",
      state: tstate,
    };
    setCharaCstrTable({
      "99": {
        CSTR: {
          "工作情報": "巡逻　毎朝　6時～10時",
          "職場": "中央广场",
        },
      },
    });

    render(<TextGameInfoPanel state={s} target={99} />);

    const line = screen.getByTestId("status-bar-workline").textContent ?? "";
    expect(line).toContain("测试角色");
    expect(line).toContain("工作情报：巡逻　每天早晨　6时～10时");
    expect(line).toContain("工作地点：中央广场");
    expect(line).toContain("工作中");
  });

  it("keeps only world information in the three-column top bar", () => {
    const s = makeState(0);
    s.charas[2] = {
      charaNum: 2,
      callName: "留琴",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };

    render(<GameStatusBar state={s} target={2} />);

    expect(screen.getByTestId("status-bar-loc").textContent).toContain("居間");
    expect(screen.getByTestId("status-bar-weather")).toBeTruthy();
    expect(screen.getByTestId("status-bar-tsp-row")).toBeTruthy();
    expect(screen.getByTestId("status-bar-present").textContent).toContain("留琴");
    expect(screen.queryByTestId("status-bar-workline")).toBeNull();
    expect(screen.queryByTestId("status-section-toggle-status")).toBeNull();
    expect(screen.queryByTestId("status-section-toggle-param")).toBeNull();
  });

  it("keeps the target, their attributes and the master in that reading order", () => {
    const s = makeState(0);
    const targetState = seedNamedStatMaxes(
      seedNamedStats(emptyCharaSlotState(), { 体力: 40, 気力: 60 }),
      { 体力: 100, 気力: 100 },
    );
    targetState.ABL[ABL_ID.战斗能力] = 2;
    targetState.PALAM[PALAM_ID.快Ｃ] = 300;
    s.charas[2] = {
      charaNum: 2,
      callName: "留琴",
      location: "神社:居間",
      state: targetState,
    };
    const onOpen = vi.fn();

    render(<TextGameInfoPanel state={s} target={2} onOpenCharaInfo={onOpen} />);

    const panel = screen.getByTestId("text-game-info-panel");
    expect(Array.from(panel.querySelectorAll("section")).map((element) => element.getAttribute("data-testid"))).toEqual([
      "text-game-object-info",
      "text-game-param-info",
      "text-game-status-info",
    ]);
    expect(screen.getByTestId("text-game-object-info").textContent).toContain("留琴");
    expect(screen.getByTestId("text-game-object-info").textContent).toContain("战斗能力：C 2");
    const target = within(screen.getByTestId("text-game-object-info"));
    expect(target.getByTestId("status-bars-留琴").textContent).toContain("40/100");
    expect(target.getByTestId("status-relation").textContent).toContain("酒 0/1000");
    const master = within(screen.getByTestId("text-game-status-info"));
    expect(master.getByTestId("status-bars-主人公")).toBeTruthy();
    expect(master.getByTestId("text-game-fortune")).toBeTruthy();
    expect(master.queryByTestId("status-relation")).toBeNull();
    const palam = screen.getByTestId("status-palam");
    expect(palam.getAttribute("data-expanded")).toBe("false");
    fireEvent.click(screen.getByTestId("text-game-palam-toggle"));
    expect(palam.getAttribute("data-expanded")).toBe("true");
    expect(palam.textContent).toContain("快CLv");
    expect(palam.querySelector("button.status-bar__ability-btn")).toBeNull();
    expect(target.getByTestId("status-relation").querySelector(".status-bar__rel--favor")?.textContent).toContain("好感度");
    expect(target.getByTestId("status-relation").querySelector(".status-bar__rel--trust")?.textContent).toContain("信頼度");
    fireEvent.click(target.getByRole("button", { name: "查看留琴的能力" }));
    expect(onOpen).toHaveBeenCalledWith(2);
  });

  it("reads identity and four default accumulators from the focused slot and refreshes when switched", () => {
    const s = makeState(0);
    const first = emptyCharaSlotState();
    first.TALENT[TALENT_ID.恋慕] = 1;
    first.TALENT[TALENT_ID.追加種族] = 1;
    first.PALAM[PALAM_ID.好意] = 35;
    first.PALAM[PALAM_ID.習得] = 24;
    first.PALAM[PALAM_ID.優越] = 18;
    first.PALAM[PALAM_ID.反感] = 9;
    s.charas[1] = { charaNum: 1, name: "博丽 灵梦", callName: "灵梦", location: "神社", state: first };
    s.charas[2] = { charaNum: 2, callName: "留琴", location: "神社", state: emptyCharaSlotState() };
    const { rerender } = render(<TextGameInfoPanel state={s} target={1} />);
    const labels = () => Array.from(screen.getByTestId("status-palam").querySelectorAll(".status-bar__palam-item"),
      element => [element.querySelector(".status-bar__palam-label")?.textContent, element.querySelector(".status-bar__palam-value")?.textContent]);
    expect(screen.getByTestId("status-bar-workline").textContent).toMatch(/博丽 灵梦.*恋慕.*巫女/);
    expect(labels()).toEqual([["好意", "35"], ["习得", "24"], ["优越", "18"], ["反感", "9"]]);
    fireEvent.click(screen.getByTestId("text-game-palam-toggle"));
    expect(labels()).toHaveLength(19);
    fireEvent.click(screen.getByTestId("text-game-palam-toggle"));
    rerender(<TextGameInfoPanel state={s} target={2} />);
    expect(labels()).toEqual([["好意", "0"], ["习得", "0"], ["优越", "0"], ["反感", "0"]]);
    expect(screen.getByTestId("status-bar-workline").textContent).not.toContain("巫女");
  });

  it("uses explicit safe empty states without inventing a target", () => {
    render(<TextGameInfoPanel state={makeState(0)} />);
    expect(screen.getByTestId("text-game-object-info").textContent).toContain("未选择对象");
    expect(screen.getByTestId("text-game-param-info").textContent).toContain("属性暂无内容");
    expect(screen.queryByTestId("status-palam")).toBeNull();
  });

  it("offers the target portrait update entry without changing the global kind toggle", () => {
    const onSetPortraitVariant = vi.fn();
    const state = makeState(0);
    state.charas[1] = {
      charaNum: 1,
      callName: "霊梦",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    render(
      <TextGameInfoPanel
        state={state}
        target={1}
        onSetPortraitVariant={onSetPortraitVariant}
      />,
    );
    fireEvent.click(screen.getByTestId("text-game-portrait-update"));
    expect(screen.getByTestId("portrait-variant-picker")).toBeTruthy();
    const option = screen
      .getAllByTestId("portrait-variant-option")
      .find((element) => element.getAttribute("data-variant") === "1");
    expect(option).toBeTruthy();
    expect(option).not.toBeDisabled();
    fireEvent.click(option!);
    expect(onSetPortraitVariant).toHaveBeenCalledWith(1, 1);
  });

  it("shows the focused target's full PALAM surface inside the 属性 panel (TARGET-gated)", () => {
    const s = makeState(0);
    const tstate = emptyCharaSlotState();
    tstate.PALAM[PALAM_ID.快Ｃ] = 300;
    tstate.PALAM[PALAM_ID.苦痛] = 1500;
    tstate.PALAM[PALAM_ID.眠姦] = 9000;
    s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: tstate };

    render(<TextGameInfoPanel state={s} target={1} />);
    fireEvent.click(screen.getByTestId("text-game-palam-toggle"));

    const palam = screen.getByTestId("status-palam");
    expect(palam.querySelectorAll(".status-bar__palam-item")).toHaveLength(19);
    const text = palam.textContent ?? "";
    expect(text).toContain("快CLv1");
    expect(text).toContain("苦痛Lv2");
    expect(text).toContain("眠奸Lv3");
  });

  it("does NOT show PALAM inside the 状态 panel (PALAM only under 属性, eraTW parity)", () => {
    const s = makeState(0);
    const tstate = emptyCharaSlotState();
    tstate.PALAM[PALAM_ID.快Ｃ] = 300;
    s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: tstate };

    render(<TextGameInfoPanel state={s} target={1} />);

    const sec = screen.getByTestId("text-game-status-info");
    expect(within(sec).queryByTestId("status-palam")).toBeNull();
  });

  it("shows the real calendar (月/日/曜日), not a mock anchor (P-2)", () => {
    // dayIndex 0 = new-game day 1: weekday (0+1)%7=1 → 月; season 1 (spring)
    // → 春之月; date 1. Was an (dayIndex+3)%7 mock.
    const s = makeState(0); // time.dayIndex 0, no season/date → defaults spring/1
    s.time.hourOfDay = 12;
    s.time.tickValue = 12 * 60;
    render(<GameStatusBar state={s} />);
    const txt = screen.getByTestId("game-status-bar").textContent ?? "";
    expect(txt).toContain("春之月1日");
    expect(txt).toContain("（周一）");
    expect(txt).toContain("午后");
    expect(txt).toContain("第1日");
  });

  it("shows weather + 気温 on the top line (P-31, Wave 7 / S4 corrected)", () => {
    // makeState: hourOfDay 8, season/date unset → spring date1, hour 8 (朝),
    // location 神社:居間 (indoor, 通用 region). No weather has been simulated
    // yet → the display shows the sim's canonical default 少云 (NOT the retired
    // weatherIndexApprox formula, which used to decouple the name from the sim).
    // base 気温_春_1T_8時 = 11 (1.1℃), then S4 建造物補正 (indoor, ≤25℃ → +5℃):
    // buildingCorrection(11) = 61 → 気温6.1℃.
    render(<GameStatusBar state={makeState(0)} />);
    expect(screen.getByTestId("status-bar-weather").textContent).toContain("少云");
    expect(screen.getByTestId("status-bar-temp").textContent).toBe("气温6.1℃");
  });

  it("気温 tracks season/date/hour deterministically; weather reflects the simulation (S4 / decoupling fix)", () => {
    // winter date1, hour 14 (午后): base 気温_冬_1T_14時 = 74 (7.4℃), indoor
    // 建造物補正 (≤25℃ → +5℃): buildingCorrection(74) = 124 → 気温12.4℃.
    // 気温 legitimately tracks season/date/hour (real base-temp table). The
    // weather NAME comes from the simulated gensokyoWeatherSystem — stage 雾雪
    // and verify the display reflects the sim, not the season/date approximation.
    const s = makeState(0);
    s.time = { tickValue: 14 * 60, dayIndex: 0, hourOfDay: 14, season: 4, date: 1 };
    ensureWeatherState(s).gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.雾雪;
    render(<GameStatusBar state={s} />);
    expect(screen.getByTestId("status-bar-weather").textContent).toContain("雾雪");
    expect(screen.getByTestId("status-bar-temp").textContent).toBe("气温12.4℃");
    // temperatureColor(124) → >=100 涼 → #fffff0 (jsdom renders as rgb).
    const tempEl = screen.getByTestId("status-bar-temp");
    expect(getComputedStyle(tempEl).color).toBe("rgb(255, 255, 240)");
  });

  it("shows S6 current-region weather effects on the top line", () => {
    const s = makeState(0);
    s.master.location = "魔界:入口";
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.晴;
    w.gensokyoRainbowSystem[COMMON_REGION] = RAINBOW_ID.彩虹;
    w.gensokyoWindVeSystem[COMMON_REGION] = WIND_ID.无风;

    render(<GameStatusBar state={s} />);

    expect(screen.getByTestId("status-bar-weather").textContent).toContain("天候不可知");
    expect(screen.getByTestId("status-bar-region").textContent).toContain("魔界");
    expect(screen.getByTestId("status-bar-wind").textContent).toContain("强风");
    expect(screen.getByTestId("status-bar-rainbow").textContent).toContain("天象不可知");
  });

  it("shows S7 warnings and umbrella durability on the top line", () => {
    const s = makeState(0);
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.暴雨;
    w.continuousRainfall = 16;
    addItem(s, ITEM_FOLDING_UMBRELLA, 1);
    s.flagStore[FLAG_ID.折畳伞耐久度] = 2500;

    render(<GameStatusBar state={s} />);

    expect(screen.getByTestId("status-bar-warning").textContent).toContain("大雨特別警報");
    expect(screen.getByTestId("status-bar-umbrella").textContent).toContain("伞:75%");
  });

  it("surfaces a 困意 indicator that tracks NEMUKE and gates on time-stop", () => {
    // makeState: flagStore empty → 你起床=0 → NEMUKE = tickValue. The 困意
    const s = makeState(0);
    s.time.tickValue = 0; // NEMUKE 0 → 低
    render(<TextGameInfoPanel state={s} />);
    expect(screen.getByTestId("status-bar-sleepiness").textContent).toContain("困意：低");
    cleanup();

    // 12:00 → NEMUKE 720 → 高 (at 神社:居間, homeLocation default unset → not home).
    const s2 = makeState(0);
    s2.time.tickValue = 720;
    render(<TextGameInfoPanel state={s2} />);
    expect(screen.getByTestId("status-bar-sleepiness").textContent).toContain("困意：高");
    expect(screen.getByTestId("status-bar-sleepiness").textContent).toContain("回自室");
    cleanup();

    // At home + sleepy → 「可就寝」 (no 回自室 hint).
    const s3 = makeState(0);
    s3.time.tickValue = 720;
    s3.homeLocation = "神社:居間"; // master.location is 神社:居間 → at home
    render(<TextGameInfoPanel state={s3} />);
    expect(screen.getByTestId("status-bar-sleepiness").textContent).toContain("可就寝");
    expect(screen.getByTestId("status-bar-sleepiness").textContent).not.toContain("回自室");
    cleanup();

    // 時間停止 hides 困意 (no sleepiness while the world is frozen).
    const s4 = makeState(0);
    s4.time.tickValue = 720;
    s4.flagStore[70] = 1; // FLAG:時間停止
    render(<TextGameInfoPanel state={s4} />);
    expect(screen.queryByTestId("status-bar-sleepiness")).toBeNull();
  });

  it("shows 清醒剂 as a `@INFO_SITUATION` tier tag (not the raw counter)", () => {
    const s = makeState(0);
    s.master.state.CFLAG[CFLAG_ID.清醒劑] = 240; // >180 → 强 (上游 threshold)

    render(<TextGameInfoPanel state={s} />);

    expect(screen.getByTestId("sit-tag-coffee").textContent).toBe("清醒剂・强");
  });

  it("renders `@INFO_SITUATION` tags: 挑逗中 / 已锁门 / 约会中", () => {
    const s = makeState(0);
    setEquipped(s.master, TEQUIP_ID.挑逗モード, true);
    s.flagStore[FLAG_ID.自室施錠] = 1;

    render(<TextGameInfoPanel state={s} />);

    expect(screen.getByTestId("sit-tag-tease").textContent).toBe("挑逗中");
    expect(screen.getByTestId("sit-tag-lock").textContent).toBe("已锁门");
  });

  it("hides the `@INFO_SITUATION` row when no situation applies", () => {
    const s = makeState(0);
    render(<TextGameInfoPanel state={s} />);
    expect(screen.queryByTestId("status-situation")).toBeNull();
  });
});

describe("GameStatusBar — story badge and panel", () => {
  const pursuit = {
    id: "proposal:boxes",
    title: "古怪木盒与后山紫光",
    hint: "好像阿求有事要说，不妨找她聊聊。",
    state: "waiting" as const,
    stateLabel: "等待你到场",
    locationLabel: "博麗神社 · 境内",
    opening: "阿求半跪在廊下，指尖抵着盒盖。",
    objective: "两人还在僵持，你可以随时介入。",
    count: 1,
  };

  it("renders nothing for a story when there is none to report", () => {
    render(<GameStatusBar state={makeState(0)} />);
    expect(screen.queryByTestId("status-bar-narrative-toggle")).toBeNull();
  });

  it("puts the badge immediately right of the time-stop control", () => {
    render(<GameStatusBar state={makeState(0)} narrativePursuit={pursuit} onToggleNarrativePanel={() => {}} />);
    const bar = screen.getByTestId("game-status-bar");
    const control = screen.getByTestId("status-bar-timestart");
    const badge = screen.getByTestId("status-bar-narrative-toggle");
    // DOM order is what "right of" means here: both live in the same row.
    expect(control.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.contains(badge)).toBe(true);
    expect(badge.textContent).toContain("!");
    expect(badge.getAttribute("data-narrative-state")).toBe("waiting");
  });

  it("keeps the panel closed until the badge is clicked, and follows aria-expanded", () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <GameStatusBar state={makeState(0)} narrativePursuit={pursuit} onToggleNarrativePanel={onToggle} />,
    );
    expect(screen.queryByTestId("narrative-pursuit-panel")).toBeNull();
    const badge = screen.getByTestId("status-bar-narrative-toggle");
    expect(badge.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(badge);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <GameStatusBar state={makeState(0)} narrativePursuit={pursuit} narrativePanelOpen onToggleNarrativePanel={onToggle} />,
    );
    expect(screen.getByTestId("status-bar-narrative-toggle").getAttribute("aria-expanded")).toBe("true");
    const panel = screen.getByTestId("narrative-pursuit-panel");
    expect(panel.textContent).toBe(pursuit.hint);
    expect(badge.getAttribute("title")).toBe(pursuit.hint);
    for (const hidden of [pursuit.title, pursuit.opening, pursuit.objective, pursuit.locationLabel]) {
      expect(panel.textContent).not.toContain(hidden);
      expect(badge.outerHTML).not.toContain(hidden);
    }
    // The panel must not be a live region: the banner this replaces announced
    // itself on every render, which is one of the reported problems.
    expect(panel.getAttribute("role")).toBeNull();
  });

  it("marks a story the player can act on and dims one that is over", () => {
    const { rerender } = render(<GameStatusBar state={makeState(0)} narrativePursuit={pursuit} />);
    expect(screen.getByTestId("status-bar-narrative-toggle").className).toContain("status-bar__narrative-toggle--active");
    rerender(<GameStatusBar state={makeState(0)} narrativePursuit={{ ...pursuit, state: "missed", hint: "好像已经错过了什么，之后再留意一下吧。" }} />);
    const badge = screen.getByTestId("status-bar-narrative-toggle");
    expect(badge.className).not.toContain("status-bar__narrative-toggle--active");
    expect(badge.getAttribute("data-narrative-state")).toBe("missed");
  });

  it("shows a count only when more than one story is tracked", () => {
    const { rerender } = render(<GameStatusBar state={makeState(0)} narrativePursuit={{ ...pursuit, count: 3 }} />);
    expect(screen.getByTestId("status-bar-narrative-toggle").textContent).toContain("3");
    rerender(<GameStatusBar state={makeState(0)} narrativePursuit={pursuit} />);
    expect(screen.getByTestId("status-bar-narrative-toggle").textContent).not.toContain("3");
  });
});
