// @vitest-environment jsdom

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, render, screen, fireEvent, cleanup } from "@testing-library/react";
import { buildInitialState } from "../../state/game-state-store";
import { usePreGameStore } from "../../state/pre-game-store";
import { useKojoSourceStore } from "../../state/kojo-source-store";
import { SCENE_BACKGROUND_ENABLED_KEY } from "../../state/scene-display-settings";
import { DEFAULT_DRAFT, RESIDENCE_OPTIONS } from "./newgame-draft";
import { RESIDENCE_REGIONS } from "./residence-data";
import { FLAG_ID, TALENT_ID } from "../../../../modernization/runtime/state/settlement.js";
import { itemCount } from "../../../../modernization/runtime/state/items.js";
import NewGameSetup from "./NewGameSetup";
import ResidenceSelect from "./ResidenceSelect";
import KojoSelect from "./KojoSelect";
import NewGameOptions from "./NewGameOptions";
import {
  ANATA_TALENT,
  PLAYER_TALENT_DISPLAY_IDS,
  filterDraftTalentForGender,
} from "./newgame-talent";

afterEach(cleanup);
beforeEach(() => {
  usePreGameStore.getState().resetDraft();
  window.localStorage.clear();
});

function goToSetupPage(testId: string): void {
  for (let guard = 0; guard < 8 && !screen.queryByTestId(testId); guard += 1) {
    fireEvent.click(screen.getByTestId("newgame-done"));
  }
  expect(screen.getByTestId(testId)).toBeTruthy();
}

describe("#13 buildInitialState(draft)", () => {
  it("uses faithful NEWGAME defaults when no draft is given", () => {
    const s = buildInitialState();
    expect(s.master.callName).toBe("主人公");
    expect(s.homeLocation).toBe("神社:倉庫");
    expect(s.master.state.TALENT[TALENT_ID.形状]).toBe(3);
  });

  it("applies 称呼 / 性別 / 能力(ABL) / 素质 / 居住地", () => {
    const s = buildInitialState(0, {
      mode: 0,
      callName: "二号",
      gender: 1,
      abl: { 12: 2, 9: 1 }, // 技巧=2, 親密=1
      talent: { 11: 1, 33: -1, 27: 1 }, // 态度=叛逆(1), 羞耻心=不知羞耻(-1), 无知=on
      exp: {},
      disabledKojo: {},
      homeLocation: "人間之里:長屋前",
    });
    expect(s.master.callName).toBe("二号");
    expect(s.master.state.TALENT[TALENT_ID.性別]).toBe(1);
    expect(s.master.state.ABL[12]).toBe(2);
    expect(s.master.state.ABL[9]).toBe(1);
    expect(s.master.state.TALENT[11]).toBe(1);
    expect(s.master.state.TALENT[33]).toBe(-1);
    expect(s.master.state.TALENT[27]).toBe(1);
    expect(s.homeLocation).toBe("人間之里:長屋前");
    expect(s.flagStore[FLAG_ID.扮演]).toBe(0);
  });

  it("models the selected male-organ shape as canonical TALENT:形状", () => {
    const s = buildInitialState(0, { ...DEFAULT_DRAFT, penisShape: 6 });
    expect(s.master.state.TALENT[TALENT_ID.形状]).toBe(6);
  });

  it("normalize (@CUSTOM_INIT) clears 处女/胸围/Ｖ感度 under 男体 (gender=2)", () => {
    const s = buildInitialState(0, {
      mode: 0,
      callName: "x",
      gender: 2, // 男体
      abl: {},
      talent: { 0: 1, 105: 2, 102: 1 }, // 处女=1, 胸围=巨乳, Ｖ感度=敏感
      exp: { 1: 5, 26: 3, 20: 2, 29: 4 }, // V经验/乳交/Ｖ性交/挿入
      disabledKojo: {},
      homeLocation: "神社:倉庫",
    });
    expect(s.master.state.TALENT[0]).toBe(0); // 処女 → 0
    expect(s.master.state.TALENT[105]).toBe(-2); // 胸围 → -2
    expect(s.master.state.TALENT[102]).toBe(0); // Ｖ感度 → 0
    expect(s.master.state.ABL[1]).toBe(0); // ABL Ｖ感覚 → 0
    // 经验 联动 normalize: 男体清 百合/噴乳/Ｖ系/乳交/Ｖ性交/Ｖ拡張/子宮口
    expect(s.master.state.EXP[1]).toBe(0); // Ｖ経験
    expect(s.master.state.EXP[26]).toBe(0); // 乳交経験
    expect(s.master.state.EXP[20]).toBe(0); // Ｖ性交経験
    // 男器存在 (gender=2) → 挿入経験 保留
    expect(s.master.state.EXP[29]).toBe(4);
  });

  it("apply exp + base in buildInitialState", () => {
    const s = buildInitialState(0, {
      mode: 0,
      callName: "x",
      gender: 2,
      abl: {},
      talent: {},
      exp: { 0: 5, 11: 10 }, // Ｃ経験=5, 射精経験=10
      maxHp: 2300,
      maxMp: 1800,
      disabledKojo: {},
      homeLocation: "神社:倉庫",
    });
    expect(s.master.state.EXP[0]).toBe(5);
    expect(s.master.state.EXP[11]).toBe(10);
    expect(s.master.state.BASE[0]).toBe(2300); // 体力 MAXBASE
    expect(s.master.state.BASE[1]).toBe(1800); // 気力 MAXBASE
  });

  it("base clamp: buildInitialState clamps MAXBASE to [1000, 2500]", () => {
    const s = buildInitialState(0, {
      mode: 0,
      callName: "x",
      gender: 2,
      abl: {},
      talent: {},
      exp: {},
      maxHp: 100, // out of range
      maxMp: 9999, // out of range
      disabledKojo: {},
      homeLocation: "神社:倉庫",
    });
    expect(s.master.state.BASE[0]).toBe(1000);
    expect(s.master.state.BASE[1]).toBe(2500);
  });

  it("a blank 称呼 keeps the seeded default", () => {
    const s = buildInitialState(0, { ...DEFAULT_DRAFT, callName: "   " });
    expect(s.master.callName).toBe("主人公");
  });

  it("6b: 主角睡在 home 卧室 — master.location == homeLocation", () => {
    const s = buildInitialState(0, {
      mode: 0,
      callName: "x",
      gender: 2,
      abl: {},
      talent: {},
      exp: {},
      disabledKojo: {},
      homeLocation: "人間之里:長屋前",
    });
    expect(s.master.location).toBe("人間之里:長屋前");
    expect(s.masterWakeMinute).toBe(420); // 7 点起床
    expect(s.sleepSession).not.toBeNull();
    expect(s.sleepSession?.requestedWakeMinute).toBe(420);
    expect(s.sleepSession?.forced).toBe(false);
  });

  it("6b: 无 draft 时也走默认 home 卧室 + 起床 7 点", () => {
    const s = buildInitialState(0);
    expect(s.master.location).toBe("神社:倉庫");
    expect(s.masterWakeMinute).toBe(420);
    expect(s.sleepSession).not.toBeNull();
  });

  it("applies opening options: disabled kojo, selected kojo variant, no-guts flag, starter cheap ingredients", () => {
    const s = buildInitialState(0, {
      ...DEFAULT_DRAFT,
      disabledKojo: { 1: true },
      selectedKojoVariants: { 1: "2" },
      noGuts: true,
    });
    expect(s.disabledKojo?.[1]).toBe(true);
    expect(s.selectedKojoVariants?.[1]).toBe("2");
    expect(s.flagStore[FLAG_ID.甲斐性無]).toBe(1);
    expect(s.flagStore[FLAG_ID.NEWGAME_OPTION初期化]).toBe(6);
    expect(itemCount(s, 81)).toBe(10);
  });
});

describe("#13 NewGameSetup (identity step)", () => {
  beforeEach(() => {
    render(<NewGameSetup onNext={() => {}} onBack={() => {}} />);
  });
  it("writes callName / gender to the shared draft (no 魔法版 mode选择)", () => {
    expect(screen.queryByTestId("mode-option")).toBeNull(); // 魔法版 dropped
    fireEvent.change(screen.getByTestId("callname-input"), { target: { value: "幽幽子" } });
    fireEvent.click(screen.getAllByTestId("gender-option")[0]); // 女
    const d = usePreGameStore.getState().draft;
    expect(d.callName).toBe("幽幽子");
    expect(d.gender).toBe(1);
  });

  it("shows only identity, ability, and talent pages", () => {
    expect(screen.getByTestId("newgame-page-profile")).toBeTruthy();
    expect(screen.queryByTestId("abl-grid")).toBeNull();
    expect(screen.queryByTestId("talent-list")).toBeNull();
    expect(screen.queryByTestId("exp-list")).toBeNull();
    expect(screen.queryByTestId("base-list")).toBeNull();
    fireEvent.click(screen.getByTestId("newgame-done"));
    expect(screen.getByTestId("newgame-page-ability")).toBeTruthy();
    expect(screen.getByLabelText("开场进度").querySelector('[aria-current="step"]')?.textContent).toBe("能力");
    expect(screen.queryByTestId("newgame-intro")).toBeNull();
    fireEvent.click(screen.getByTestId("newgame-done"));
    expect(screen.getByTestId("newgame-page-talent")).toBeTruthy();
    expect(screen.queryByTestId("exp-list")).toBeNull();
    expect(screen.queryByTestId("base-list")).toBeNull();
  });

  it("能力 editor steps a level within 0..2 and writes the draft", () => {
    goToSetupPage("newgame-page-ability");
    const firstInc = screen.getAllByTestId("abl-inc")[0];
    fireEvent.click(firstInc);
    fireEvent.click(firstInc);
    // capped at 2 → the + button disables
    expect(firstInc).toBeDisabled();
    const firstRow = screen.getAllByTestId("abl-row")[0];
    const id = Number(firstRow.getAttribute("data-abl"));
    expect(usePreGameStore.getState().draft.abl[id]).toBe(2);
  });

  it("素质 chips pick a 性格档位 and write the draft (中立 ↔ 倾向)", () => {
    goToSetupPage("newgame-page-talent");
    const attitudeRow = screen
      .getAllByTestId("talent-row")
      .find((r) => r.getAttribute("data-talent") === "11")!;
    const chips = Array.from(attitudeRow.querySelectorAll('[data-testid="talent-chip"]'));
    // ladder [-1,0,1] → 坦率 / 中立 / 叛逆; pick 叛逆 (value 1, last chip).
    fireEvent.click(chips[chips.length - 1]!);
    expect(usePreGameStore.getState().draft.talent[11]).toBe(1);
    // pick 坦率 (value -1, first chip).
    fireEvent.click(chips[0]!);
    expect(usePreGameStore.getState().draft.talent[11]).toBe(-1);
  });

  it("talent: shows only the player-facing identity projection with revised labels", () => {
    goToSetupPage("newgame-page-talent");
    const levelIds = screen.getAllByTestId("talent-row")
      .map((row) => Number(row.getAttribute("data-talent")));
    const toggleIds = screen.getAllByTestId("talent-toggle")
      .map((button) => Number(button.getAttribute("data-talent")));

    expect([...levelIds, ...toggleIds].sort((a, b) => a - b)).toEqual(
      [...PLAYER_TALENT_DISPLAY_IDS].sort((a, b) => a - b),
    );
    expect(levelIds).toEqual([10, 11, 12, 17, 23, 24, 33, 81, 100]);
    expect(toggleIds).toEqual([14, 18, 19, 20, 21, 26, 27, 151]);

    const age = screen.getAllByTestId("talent-row")
      .find((row) => row.getAttribute("data-talent") === "17")!;
    expect(age.textContent).toContain("青年");
    expect(screen.getByText("青年")).toHaveAttribute("title", expect.stringContaining("年纪"));
    expect(screen.getByText("小人")).toHaveAttribute("title", expect.stringMatching(/^身高约 1[57] 厘米。$/u));
    expect(screen.getByText("傲娇")).toHaveAttribute("title", expect.stringContaining("拒绝"));
    const interest = screen.getAllByTestId("talent-row")
      .find((row) => row.getAttribute("data-talent") === "23")!;
    expect(interest.textContent).toContain("开放的");
    expect(screen.getByText("爱出风头")).toBeTruthy();
    expect(screen.queryByText("目立ちたがり")).toBeNull();
  });

  it("talent: toggle traits are one directly clickable highlighted option", () => {
    goToSetupPage("newgame-page-talent");
    const ignorance = screen.getAllByTestId("talent-toggle")
      .find((button) => button.getAttribute("data-talent") === "27")!;
    expect(ignorance.textContent).toBe("无知");
    expect(ignorance).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(ignorance);
    expect(ignorance).toHaveAttribute("aria-pressed", "true");
    expect(usePreGameStore.getState().draft.talent[27]).toBe(1);
    fireEvent.click(ignorance);
    expect(ignorance).toHaveAttribute("aria-pressed", "false");
    expect(usePreGameStore.getState().draft.talent[27]).toBe(0);
  });

  it("keeps hidden upstream TALENT definitions and deterministic gender filtering intact", () => {
    expect(ANATA_TALENT.find((talent) => talent.id === 13)?.name).toBe("自尊心");
    expect(ANATA_TALENT.find((talent) => talent.id === 101)?.name).toBe("Ｃ感度");
    expect(filterDraftTalentForGender({ 0: 1, 13: 1, 101: 1 }, 2)).toEqual({
      13: 1,
      101: 1,
    });
  });

  it("gender gates 百合(17, 女) vs 断袖(18, 非女) abilities", () => {
    // default gender = 2 (男) → 断袖 shown, 百合 hidden
    fireEvent.click(screen.getAllByTestId("gender-option")[1]); // 男
    goToSetupPage("newgame-page-ability");
    let ids = screen.getAllByTestId("abl-row").map((r) => Number(r.getAttribute("data-abl")));
    expect(ids).toContain(18);
    expect(ids).not.toContain(17);
    fireEvent.click(screen.getByTestId("newgame-back"));
    fireEvent.click(screen.getAllByTestId("gender-option")[0]); // 女
    goToSetupPage("newgame-page-ability");
    ids = screen.getAllByTestId("abl-row").map((r) => Number(r.getAttribute("data-abl")));
    expect(ids).toContain(17);
    expect(ids).not.toContain(18);
  });

  it("renders the 紫-voiced DQPRINT intro", () => {
    const intro = screen.getByTestId("newgame-intro").textContent ?? "";
    expect(intro).toContain("幻想乡");
    expect(intro).toContain("啊啦"); // Yukari's signature opener (2026-08 rewrite)
  });

  it("继续 is disabled with a blank 称呼", () => {
    fireEvent.change(screen.getByTestId("callname-input"), { target: { value: "" } });
    expect(screen.getByTestId("newgame-done")).toBeDisabled();
  });
});

describe("#13 ResidenceSelect (居住地)", () => {
  it("does not expose 魔界 as a residence map or candidate", () => {
    expect(RESIDENCE_REGIONS.some((region) => region.mapName === "魔界")).toBe(false);
    expect(RESIDENCE_OPTIONS.some((option) => option.mapName === "魔界")).toBe(false);
  });

  it("renders a SET_MAINHOME-like map/owner/trust selection surface", () => {
    render(<ResidenceSelect onConfirm={() => {}} />);
    const ui = screen.getByTestId("residence-map-ui");
    expect(ui.textContent).toContain("可以设定住处");
    expect(ui.textContent).toContain("必要信赖");
    expect(screen.getByTestId("residence-mappreview")).toBeTruthy();
    expect(screen.getAllByTestId("residence-option")[0].textContent).toContain("家主");
    expect(screen.getAllByTestId("residence-option")[0].textContent).toContain("必要信赖度");
    expect(document.querySelector(".pre-card__ascii")).toBeNull();
  });

  it("keeps the long regional prose on the map preview, not in room scenes", () => {
    render(<ResidenceSelect onConfirm={() => {}} />);
    const summit = RESIDENCE_REGIONS.find((region) => region.mapId === 8)!;
    const tab = screen
      .getAllByTestId("residence-region-tab")
      .find((button) => button.getAttribute("data-map") === summit.mapName)!;
    fireEvent.click(tab);
    const info = screen.getByTestId("residence-info");
    expect(info.textContent).toContain("所以交通状况其实还不错。");
    expect(info.textContent).toContain("守矢神签里虽然可以抽中有用的道具和约会权");
  });

  it("writes homeLocation then confirms", () => {
    const onConfirm = vi.fn();
    render(<ResidenceSelect onConfirm={onConfirm} />);
    fireEvent.click(screen.getAllByTestId("residence-option")[1]); // 神社:三妖精之家・地下室
    expect(usePreGameStore.getState().draft.homeLocation).toBe("神社:三妖精之家・地下室");
    fireEvent.click(screen.getByTestId("residence-confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("#13 KojoSelect (口上加载确认)", () => {
  it("can select a newly published Studio variant without remounting the roster", () => {
    const base = { label: "初始", description: "", resultsSuffix: "", variantCode: "", files: [], commands: {} };
    const index = { generatedAt: "test", projectRoot: "/project", charaNums: [1], eventMessages: {}, variants: { 1: [base] } };
    useKojoSourceStore.setState({ liveIndex: index });
    try {
      render(<KojoSelect onNext={() => {}} />);
      expect(screen.getByTestId("kojo-count").textContent).toBe("0");
      const studio = { ...base, label: "独立试稿", resultsSuffix: "_TEA", variantCode: "99" };
      act(() => useKojoSourceStore.setState({ liveIndex: { ...index, variants: { 1: [base, studio] } } }));
      expect(screen.getByTestId("kojo-count").textContent).toBe("1");
      const button = screen.getAllByTestId("kojo-variant").find(el => el.dataset.variant === "99")!;
      fireEvent.click(button);
      const draft = usePreGameStore.getState().draft;
      expect(draft.selectedKojoVariants?.[1]).toBe("99");
      expect(buildInitialState(0, draft).selectedKojoVariants?.[1]).toBe("99");
    } finally {
      act(() => useKojoSourceStore.setState({ liveIndex: null }));
    }
  });
  it("surfaces the loaded kojo roster + count", () => {
    render(
      <KojoSelect
        loaded={[
          {
            charaNum: 1,
            name: "灵梦",
            defaultVariantId: "1",
            variants: [
              {
                variantId: "1",
                variantCode: "1",
                label: "无个性版",
                description: "无个性版说明",
                commandCount: 0,
                eventCount: 0,
                spEventCount: 0,
              },
              {
                variantId: "2",
                variantCode: "2",
                label: "《少女之梦》版",
                description: "国人口上",
                commandCount: 0,
                eventCount: 0,
                spEventCount: 0,
              },
            ],
          },
          { charaNum: 2, name: "留琴" },
        ]}
        onNext={() => {}}
      />,
    );
    expect(screen.getByTestId("kojo-total-count").textContent).toBe("2");
    expect(screen.getByTestId("kojo-count").textContent).toBe("1");
    expect(screen.getByTestId("kojo-list").textContent).toContain("灵梦");
    expect(screen.getByTestId("kojo-list").textContent).not.toContain("留琴");
    const search = screen.getByLabelText("查找角色");
    fireEvent.change(search, { target: { value: "留琴" } });
    expect(screen.getByTestId("kojo-list")).toHaveTextContent("没有匹配的角色");
    fireEvent.change(search, { target: { value: "少女之梦" } });
    expect(screen.getByTestId("kojo-list")).toHaveTextContent("灵梦");
    fireEvent.click(screen.getByText("[清除]"));
    expect(search).toHaveValue("");
    expect(usePreGameStore.getState().draft.disabledKojo).toEqual({});
  });

  it("writes per-character kojo enable/disable choices to the draft", () => {
    render(
      <KojoSelect
        loaded={[
          {
            charaNum: 1,
            name: "灵梦",
            defaultVariantId: "1",
            variants: [
              {
                variantId: "1",
                variantCode: "1",
                label: "无个性版",
                description: "无个性版说明",
                commandCount: 0,
                eventCount: 0,
                spEventCount: 0,
              },
              {
                variantId: "2",
                variantCode: "2",
                label: "《少女之梦》版",
                description: "国人口上",
                commandCount: 0,
                eventCount: 0,
                spEventCount: 0,
              },
            ],
          },
          {
            charaNum: 2,
            name: "留琴",
            defaultVariantId: "2",
            variants: [
              {
                variantId: "1",
                variantCode: "1",
                label: "无个性版",
                description: "无个性版说明",
                commandCount: 0,
                eventCount: 0,
                spEventCount: 0,
              },
              {
                variantId: "2",
                variantCode: "2",
                label: "别版",
                description: "别版说明",
                commandCount: 0,
                eventCount: 0,
                spEventCount: 0,
              },
            ],
          },
        ]}
        onNext={() => {}}
      />,
    );
    fireEvent.click(screen.getAllByTestId("kojo-toggle")[0]);
    expect(usePreGameStore.getState().draft.disabledKojo[1]).toBe(true);
    fireEvent.click(screen.getByTestId("kojo-disable-all"));
    expect(usePreGameStore.getState().draft.disabledKojo[1]).toBe(true);
    expect(usePreGameStore.getState().draft.disabledKojo[2]).toBe(true);
    fireEvent.click(screen.getByTestId("kojo-enable-all"));
    expect(usePreGameStore.getState().draft.disabledKojo).toEqual({});
  });

  it("hovering a variant chip updates the right detail panel live (master-detail)", () => {
    render(
      <KojoSelect
        loaded={[
          {
            charaNum: 1,
            name: "灵梦",
            defaultVariantId: "1",
            variants: [
              {
                variantId: "1",
                variantCode: "1",
                label: "無個版",
                description: "默认口上说明",
                commandCount: 183,
                eventCount: 25,
                spEventCount: 3,
              },
              {
                variantId: "2",
                variantCode: "2",
                label: "灵梦-少女之梦",
                description: "少女之梦版本说明",
                commandCount: 199,
                eventCount: 34,
                spEventCount: 3,
              },
            ],
          },
        ]}
        onNext={() => {}}
      />,
    );
    // Initially the detail panel shows the default variant.
    const detail = screen.getByTestId("kojo-detail");
    expect(detail.textContent).toContain("無個版");
    expect(detail.textContent).toContain("默认口上说明");
    expect(detail.textContent).toContain("183");
    expect(detail.textContent).toContain("25");

    // Hovering the second chip switches the detail panel live.
    const variants = screen.getAllByTestId("kojo-variant");
    fireEvent.mouseEnter(variants[1]);
    expect(screen.getByTestId("kojo-detail-description").textContent).toContain("少女之梦版本说明");
    expect(screen.getByTestId("kojo-detail-counts").textContent).toContain("199");
    expect(screen.getByTestId("kojo-detail-counts").textContent).toContain("34");
    expect(screen.getByTestId("kojo-detail-name").textContent).toContain("灵梦-少女之梦");
  });

  it("clicking a variant chip writes the selection to the draft", () => {
    render(
      <KojoSelect
        loaded={[
          {
            charaNum: 1,
            name: "灵梦",
            defaultVariantId: "1",
            variants: [
              {
                variantId: "1",
                variantCode: "1",
                label: "无个性版",
                description: "默认",
                commandCount: 183,
                eventCount: 25,
                spEventCount: 3,
              },
              {
                variantId: "2",
                variantCode: "2",
                label: "少女之梦",
                description: "国人口上",
                commandCount: 199,
                eventCount: 34,
                spEventCount: 3,
              },
            ],
          },
        ]}
        onNext={() => {}}
      />,
    );
    const variants = screen.getAllByTestId("kojo-variant");
    fireEvent.click(variants[1]);
    expect(usePreGameStore.getState().draft.selectedKojoVariants?.[1]).toBe("2");
    fireEvent.click(variants[0]);
    expect(usePreGameStore.getState().draft.selectedKojoVariants?.[1]).toBeUndefined();
  });

  it("the default roster loads the baked bundle (non-empty)", () => {
    render(<KojoSelect onNext={() => {}} />);
    expect(Number(screen.getByTestId("kojo-count").textContent)).toBeGreaterThan(0);
  });

  it("the default roster uses upstream Chinese call names and no mouse-instruction copy", () => {
    render(<KojoSelect onNext={() => {}} />);
    const search = screen.getByLabelText("查找角色");
    fireEvent.change(search, { target: { value: "灵梦" } });
    fireEvent.click(screen.getByTestId("kojo-disable-all"));
    expect(usePreGameStore.getState().draft.disabledKojo).toEqual({ 1: true });
    fireEvent.click(screen.getByTestId("kojo-enable-all"));
    expect(usePreGameStore.getState().draft.disabledKojo).toEqual({});
    fireEvent.click(screen.getByText("[清除]"));
    const rosterText = screen.getByTestId("kojo-roster").textContent ?? "";
    const fullText = screen.getByTestId("screen-kojo").textContent ?? "";
    expect(rosterText).toContain("琪露诺");
    expect(rosterText).not.toContain("チルノ");
    expect(fullText).not.toContain("鼠标移到左侧");
  });
});

describe("#13 NewGameOptions", () => {
  it("shows the setup options, including the default-on scene background toggle", () => {
    render(<NewGameOptions onDone={() => {}} onEditIdentity={() => {}} onEditResidence={() => {}} />);
    expect(screen.getByTestId("screen-newgame-options")).toBeTruthy();
    expect(screen.getByTestId("newgame-option-0")).toBeTruthy();
    expect(screen.getByTestId("newgame-option-1")).not.toBeDisabled();
    expect(screen.getByTestId("newgame-option-3")).toBeTruthy();
    expect(screen.getByTestId("newgame-option-5")).toBeTruthy();
    expect(screen.getByTestId("newgame-option-6")).toHaveTextContent("场景背景：开启");
    expect(screen.queryByTestId("newgame-option-2")).toBeNull();
    expect(screen.queryByTestId("newgame-option-4")).toBeNull();
    expect(screen.queryByTestId("newgame-option-10")).toBeNull();
    expect(screen.queryByTestId("newgame-option-11")).toBeNull();
    expect(screen.queryByTestId("newgame-option-20")).toBeNull();
    expect(screen.getByTestId("newgame-option-3").textContent).toContain("有告白的胆量");
    fireEvent.click(screen.getByTestId("newgame-option-3"));
    expect(usePreGameStore.getState().draft.noGuts).toBe(true);
    expect(screen.getByTestId("newgame-option-3").textContent).toContain("没有告白的胆量");
    fireEvent.click(screen.getByTestId("newgame-option-6"));
    expect(screen.getByTestId("newgame-option-6")).toHaveTextContent("场景背景：关闭");
    expect(window.localStorage.getItem(SCENE_BACKGROUND_ENABLED_KEY)).toBe("false");
  });

  it("edits the male-organ shape and stores it in the draft", () => {
    render(<NewGameOptions onDone={() => {}} onEditIdentity={() => {}} onEditResidence={() => {}} />);
    fireEvent.click(screen.getByTestId("newgame-option-1"));
    expect(screen.getByTestId("newgame-penis-shapes")).toBeTruthy();
    fireEvent.click(screen.getAllByTestId("newgame-penis-shape")[0]!);
    // The first upstream option is 未成熟 (TALENT:形状 = 1).
    expect(usePreGameStore.getState().draft.penisShape).toBe(1);
    expect(screen.getByTestId("newgame-option-1")).toHaveTextContent("未成熟");
  });

  it("routes edit identity / residence / done actions", () => {
    const onDone = vi.fn();
    const onEditIdentity = vi.fn();
    const onEditResidence = vi.fn();
    render(
      <NewGameOptions
        onDone={onDone}
        onEditIdentity={onEditIdentity}
        onEditResidence={onEditResidence}
      />,
    );
    fireEvent.click(screen.getByTestId("newgame-option-0"));
    fireEvent.click(screen.getByTestId("newgame-option-5"));
    fireEvent.click(screen.getByTestId("newgame-options-done"));
    expect(onEditIdentity).toHaveBeenCalledTimes(1);
    expect(onEditResidence).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
