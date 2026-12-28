// @vitest-environment jsdom

import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import CharacterInfoPopup from "./CharacterInfoPopup.js";
import { cloneGameState, emptyCharaSlotState, type GameState, type CharaSlot } from "../../../modernization/runtime/state/index.js";
import {
  CFLAG_ID,
  BASE_ID,
  ABL_ID,
  EX_ID,
  TALENT_ID,
  MARK_ID,
} from "../../../modernization/runtime/state/settlement.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import {
  setCharaDataTable,
  setCharaCstrTable,
  setGiftCatalog,
  setTalentCatalog,
} from "../../../modernization/runtime/index.js";
import { createAgentRuntimeState, ensureCognitiveState } from "../../../modernization/runtime/agent/index.js";

afterEach(cleanup);

// Inject the 3 data seams so the runtime has something real to render.
beforeAll(() => {
  setCharaDataTable({
    "1": {
      senseLike: "秩序/" + "巫術/".repeat(3) + "桜/".repeat(5),
      senseDislike: "混沌/混沌/",
      foodLike: "米/",
      foodDislike: "辣/",
      assistEffect: "和食/" + "和食＊/",
    },
  });
  setCharaCstrTable({
    "1": { CSTR: { "10": "～乐园的巫女～", "11": "●种族：人类" } },
  });
  setTalentCatalog({
    names: { "0": "处女", "100": "体型", "142": "風騷" },
    categories: { RACE: [0], PHYSICAL: [100], MENTAL: [142] },
  });
  setGiftCatalog({
    mains: { "11": { id: 11, name: "蝴蝶结", price: 600, sense: "握住/布製/装飾/", sellArea: 4095 } },
    adjects: { "101": { id: 101, name: "シンプルな", price: 100, sense: "シンプル/別緻/", sellArea: 4095 } },
  });
});

function makeState(): GameState {
  const reimu: CharaSlot = {
    charaNum: 1,
    callName: "霊夢",
    location: "神社:境内",
    homeLocation: "神社:霊夢私室",
    state: emptyCharaSlotState(),
  };
  reimu.state.CFLAG[CFLAG_ID.认识] = 1;
  reimu.state.TALENT[TALENT_ID.性別] = 1; // female — needed for 処女 id=0 rendering gate
  reimu.state.BASE[BASE_ID.身長] = 1500;
  reimu.state.BASE[BASE_ID.体重] = 4500;
  reimu.state.BASE[BASE_ID.胸圍] = 760;
  reimu.state.BASE[BASE_ID.腰圍] = 600;
  reimu.state.BASE[BASE_ID.臀圍] = 800;
  reimu.state.CFLAG[CFLAG_ID.身体測定] = 1;
  reimu.state.CFLAG[CFLAG_ID.性格傾向] = 1;
  reimu.state.CFLAG[CFLAG_ID.好感度] = 1234;
  reimu.state.CFLAG[CFLAG_ID.信頼度] = 567;
  reimu.state.ABL[ABL_ID.親密] = 6;
  reimu.state.TALENT[TALENT_ID.処女] = 1;
  reimu.state.TALENT[TALENT_ID.体型] = -2;
  reimu.state.TALENT[TALENT_ID.風騷] = 1;
  return {
    time: { tickValue: 480 + 1440, dayIndex: 1, hourOfDay: 8, season: 1, date: 1 },
    master: { charaNum: 0, callName: "主人公", location: "神社:自室", state: emptyCharaSlotState() },
    charas: { 1: reimu },
    flagStore: {},
    money: 999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("CharacterInfoPopup", () => {
  it("renders title + close button + tab navigation", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    expect(screen.getByTestId("character-info-panel")).toBeTruthy();
    expect(screen.getByRole("button", { name: "关闭角色情报" }).textContent).toBe("[关闭]");
    expect(screen.getByTestId("ci-tabs")).toBeTruthy();
    expect(screen.getByTestId("ci-tab-0").textContent).toBe("服装&能力");
    expect(screen.getByTestId("ci-tab-2").textContent).toBe("个人情报");
    expect(screen.getByTestId("ci-tab-0").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("ci-tab-2"));
    expect(screen.getByTestId("ci-tab-0").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("ci-tab-2").getAttribute("aria-pressed")).toBe("true");
  });

  it("clicking close fires onClose", () => {
    let closed = false;
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => { closed = true; }} />);
    fireEvent.click(screen.getByTestId("ci-panel-close"));
    expect(closed).toBe(true);
  });

  it("switches tabs", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("ci-tab-2"));
    expect(screen.getByTestId("ci-page-2")).toBeTruthy();
    expect(screen.getByTestId("ci-personal-body")).toBeTruthy();
  });

  it("shows audited three-part reflection as explicitly subjective Agent content", () => {
    const state = makeState();
    state.agentRuntime = createAgentRuntimeState();
    state.agentRuntime.settings.masterEnabled = true;
    ensureCognitiveState(state.agentRuntime, 1).reflections.push({
      id: "v2",
      createdDay: 0,
      createdTick: 1440,
      text: "兼容摘要",
      parts: {
        attitudeToPlayer: "我愿意更信任主人公。",
        interestingEvent: "我记得一起扫过落叶。",
        nextTendency: "明天想留意神社周围。",
      },
      auditStatus: "accepted",
    });
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("ci-tab-7"));
    expect(screen.getByTestId("ci-agent-page")).toHaveTextContent("对主角的态度");
    expect(screen.getByTestId("ci-agent-page")).toHaveTextContent("今天有意思的事");
    expect(screen.getByTestId("ci-agent-page")).toHaveTextContent("接下来的倾向");
    expect(screen.getByTestId("ci-agent-page")).toHaveTextContent("故事为核查后的主观记忆（accepted）；实时关系与 Runtime 状态优先");
  });

  it("shows page 0 by default with BASIC_STATE and ABL grid", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    expect(screen.getByTestId("ci-basic")).toBeTruthy();
    expect(screen.getByTestId("ci-ability-body")).toBeTruthy();
  });

  it("shows a newly acquired rebellion brand in the NPC header", () => {
    const state = makeState();
    state.charas[1]!.state.MARK[MARK_ID.反発刻印] = 2;
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    expect(screen.getByTestId("ci-rebellion-brand")).toHaveTextContent("Lv2/3");
  });

  it("shows current levels for the four ordinary training marks", () => {
    const state = makeState();
    const marks = state.charas[1]!.state.MARK;
    marks[MARK_ID.苦痛刻印] = 1;
    marks[MARK_ID.快楽刻印] = 2;
    marks[MARK_ID.不埒刻印] = 3;
    marks[MARK_ID.反発刻印] = 2;

    const { rerender } = render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    expect(screen.getByTestId("ci-training-mark-0")).toHaveTextContent("苦痛刻印 Lv1/3");
    expect(screen.getByTestId("ci-training-mark-1")).toHaveTextContent("快乐刻印 Lv2/3");
    expect(screen.getByTestId("ci-training-mark-2")).toHaveTextContent("不埒刻印 Lv3/3");
    expect(screen.getByTestId("ci-rebellion-brand")).toHaveTextContent("Lv2/3");

    // Re-read the final level after command settlement crosses multiple thresholds.
    const settled = cloneGameState(state);
    settled.charas[1]!.state.MARK[MARK_ID.苦痛刻印] = 3;
    rerender(<CharacterInfoPopup state={settled} charaNum={1} onClose={() => {}} />);
    expect(screen.getByTestId("ci-training-mark-0")).toHaveTextContent("苦痛刻印 Lv3/3");
  });

  it("露米娅 renders her imported default outfit instead of the naked marker", () => {
    const state = makeState();
    state.charas = {
      12: {
        charaNum: 12,
        callName: "露米娅",
        location: "魔法之森:露米娅的棲息処",
        homeLocation: "魔法之森:露米娅的棲息処",
        state: emptyCharaSlotState(),
      },
    };
    render(<CharacterInfoPopup state={state} charaNum={12} onClose={() => {}} />);
    const clothes = screen.getByTestId("ci-clothes-body");
    expect(clothes).toHaveTextContent("女式衬衫");
    expect(clothes).toHaveTextContent("漆黑胖次");
    expect(clothes).not.toHaveTextContent("＜全裸＞");
  });

  it("MASTER: tab 5 shows 技能习得 instead of 陷落状态", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={0} onClose={() => {}} />);
    expect(screen.getByTestId("ci-tab-5").textContent).toBe("技能习得");
  });

  it("NPC: tab 5 shows 陷落状态", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    expect(screen.getByTestId("ci-tab-5").textContent).toBe("陷落状态");
  });

  // === PAGE 0 — 新接入: SIZE + 素质 6 类别 ===

  it("PAGE 0: SIZE 实测后显示身高/体重/三围(cm/kg)", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    expect(screen.getByTestId("ci-size-measured")).toBeTruthy();
    expect(screen.getByTestId("ci-size-three")).toBeTruthy();
    const size = screen.getByTestId("ci-size-measured");
    expect(size.textContent).toMatch(/身高/);
    expect(size.textContent).toMatch(/体重/);
  });

  it("PAGE 0: SIZE 未测定 ⇒ 占位文案", () => {
    const state = makeState();
    state.charas[1]!.state.CFLAG[CFLAG_ID.身体測定] = 0;
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    expect(screen.getByTestId("ci-size-unmeasured")).toBeTruthy();
  });

  it("PAGE 0: 素质 6 类别 — 处女(种族) + 体型(身体) + 風騷(精神) 三段渲染", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    expect(screen.getByTestId("ci-talent-body")).toBeTruthy();
    // 处女 hits hot-tag tone (id=0 → 6 类里没有，归 RACE) → 实际类别由 catalog RACE=[0]
    expect(screen.getByTestId("ci-talent-body").textContent).toContain("种族");
    expect(screen.getByTestId("ci-talent-body").textContent).toContain("身体");
    expect(screen.getByTestId("ci-talent-body").textContent).toContain("精神");
  });

  // === PAGE 1 — 调教中切换 (inTraining/exBoard/pregnancy) ===

  it("PAGE 1: 默认非调教中 ⇒ 显宝珠", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("ci-tab-1"));
    expect(screen.queryByTestId("ci-in-training")).toBeNull();
    expect(screen.getByTestId("ci-juel-section")).toBeTruthy();
  });

  it("PAGE 1: inTraining=true (H-mode) ⇒ 切到 exBoard + '调教中' 文案", () => {
    const state = makeState();
    // isTrainingTarget intentionally requires the master and target to share
    // a room; a stale CFLAG alone must not make the status panel claim H mode.
    state.master.location = state.charas[1]!.location;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    state.charas[1]!.state.EX[EX_ID.Ｃ絶頂] = 3;
    state.charas[1]!.state.EX[EX_ID.膣内精液] = 50;
    state.charas[1]!.state.CFLAG[CFLAG_ID.妊娠経過日数] = 25;
    state.charas[1]!.state.CFLAG[CFLAG_ID.兒童人数] = 0;
    state.charas[1]!.state.TALENT[TALENT_ID.妊娠] = 1; // gates buildPregnancyInfo
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("ci-tab-1"));
    expect(screen.getByTestId("ci-in-training")).toBeTruthy();
    expect(screen.getByTestId("ci-ex-board")).toBeTruthy();
    // Pregnancy 段 (妊娠経過日数>0)
    expect(screen.getByTestId("ci-pregnancy-body")).toBeTruthy();
  });

  // === PAGE 2 — 介绍文 + 相性表 ===

  it("PAGE 2: 介绍文 (CSTR 10..19) 与 相性表 各渲染", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("ci-tab-2"));
    expect(screen.getByTestId("ci-intro")).toBeTruthy();
    expect(screen.getByTestId("ci-intro").textContent).toContain("乐园的巫女");
    expect(screen.getByTestId("ci-compat-body")).toBeTruthy();
  });

  it("PAGE 2: shows Suika's enabled Monday drink schedule instead of a static work summary", () => {
    const state = makeState();
    state.time.dayIndex = 0;
    state.time.tickValue = 16 * 60 + 30;
    state.time.hourOfDay = 16;
    state.charas[10] = {
      charaNum: 10,
      callName: "萃香",
      location: "神社:走廊",
      homeLocation: "神社:居间",
      state: emptyCharaSlotState(),
    };
    render(<CharacterInfoPopup state={state} charaNum={10} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("ci-tab-2"));
    const schedule = screen.getByTestId("ci-work-schedule");
    expect(schedule.textContent).toContain("饮酒");
    expect(schedule.textContent).not.toContain("お酒");
    expect(schedule.textContent).toContain("16:00–21:00");
    expect(schedule.textContent).toContain("神社:走廊");
    expect(schedule.textContent).not.toContain("训练　周三");
  });

  // === PAGE 3 — 感性四框 + 礼物历史 (新 TasteView) ===

  it("PAGE 3: 感性四框 + 礼物历史 — 数据已注入展开", () => {
    const state = makeState();
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("ci-tab-3"));
    expect(screen.getByTestId("ci-taste-sense-like")).toBeTruthy();
    expect(screen.getByTestId("ci-taste-sense-dislike")).toBeTruthy();
    expect(screen.getByTestId("ci-taste-food-like")).toBeTruthy();
    expect(screen.getByTestId("ci-taste-food-dislike")).toBeTruthy();
    expect(screen.getByTestId("ci-gift-history-body")).toBeTruthy();
    // 桜 是 weight=5 → tier 3 class rendered
    expect(screen.getByTestId("ci-taste-sense-like").textContent).toContain("桜");
  });

  // === PAGE 4 — 肉体情報 双面板 ===

  it("PAGE 4: 肉体情報 front/back 段都渲染（NPC in 场内）", () => {
    const state = makeState();
    state.charas[1]!.location = state.master.location = "神社:境内";
    render(<CharacterInfoPopup state={state} charaNum={1} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("ci-tab-4"));
    expect(screen.getByTestId("ci-page-4")).toBeTruthy();
  });
});
