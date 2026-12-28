// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import * as eaglov from "./eaglov-portraits.js";
import { togglePortraitKind } from "../../../modernization/runtime/state/portrait-kind.js";
import SceneView, { portraitFrame } from "./SceneView";
import { BanquetPanel } from "./BanquetScene.js";
import { banquetView } from "../../../modernization/runtime/world/banquet-view.js";
import { BANQUET_TEMPLATES, scheduleBanquet, advanceBanquetsInPlace } from "../../../modernization/runtime/world/banquet.js";
import { banquetArtwork } from "./ascii/authored-scene-art.js";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { SceneAmbientPanel, SceneHistoryPanel } from "./SceneSidebar";
import type { SceneAsset } from "../../../modernization/runtime/scene";
import { SCENE_BACKGROUND_ENABLED_KEY } from "../state/scene-display-settings";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type GameState,
} from "../../../modernization/runtime/state";
import {
  COMMISSION_PROGRESS,
  COMMISSION_DEFS,
  setNewCommission,
} from "../../../modernization/runtime/state/commission.js";
import type { ObservationEvent } from "../../../modernization/schemas/types";
import { buildSeededGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { defaultWeatherState } from "../../../modernization/runtime/state/weather-state.js";
import { WEATHER_ID } from "../../../modernization/runtime/weather/constants.js";
import portraits from "./portraits.bundle.json";

afterEach(cleanup);

/** Sheet filename/rect come from build-portraits, which fingerprints each
 *  output name from its upstream path. Read them from the bundle rather than
 *  hardcoding, so a generator rename is not mistaken for a render bug. */
const REIMU_DEFAULT = (portraits as Record<string, { src: string; rect: number[] }>)["1"]!;
const REIMU_FACE = (portraits as Record<string, { face?: { src: string; rect: number[] } }>)["1"]!
  .face;

const SCENE: SceneAsset = {
  id: "shrine",
  location: "神社",
  displayName: "博麗神社",
  intro: "晨雾未散。",
  exits: [],
};

function chara(charaNum: number): CharaSlot {
  return { charaNum, location: "神社", state: emptyCharaSlotState() };
}

describe("SceneView", () => {
  it("does not render a legacy TXT backdrop or start photo conversion at unfinished scenes", () => {
    window.localStorage.setItem(SCENE_BACKGROUND_ENABLED_KEY, "true");
    const scene = { ...SCENE, id: "unfinished-room", ascii: "LEGACY TXT BACKDROP", backgroundImage: "/legacy-room.webp" };
    const request = vi.fn();
    vi.stubGlobal("requestAnimationFrame", request);
    try {
      render(<SceneView scene={scene} present={[]} />);
      expect(screen.queryByText("LEGACY TXT BACKDROP")).toBeNull();
      expect(screen.getByTestId("ascii-backdrop").children).toHaveLength(0);
      expect(request).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      window.localStorage.removeItem(SCENE_BACKGROUND_ENABLED_KEY);
    }
  });
  it("updates the character backdrop from simulated weather without changing GameState", () => {
    window.localStorage.setItem(SCENE_BACKGROUND_ENABLED_KEY, "true");
    const state = buildSeededGameState();
    state.master.location = "神社:参道";
    state.weather = defaultWeatherState();
    state.weather.gensokyoWeatherSystem[0] = WEATHER_ID.雨;
    const scene = { ...SCENE, id: "shrine-sando", location: state.master.location };
    const before = JSON.stringify(state);
    const view = render(<SceneView scene={scene} state={state} present={[]} />);
    expect(screen.getByTestId("ascii-scene-motion")).toHaveAttribute("data-weather", "rain");
    expect(JSON.stringify(state)).toBe(before);
    const snow = { ...state, weather: { ...state.weather, gensokyoWeatherSystem: [WEATHER_ID.雪, ...state.weather.gensokyoWeatherSystem.slice(1)] } };
    view.rerender(<SceneView scene={scene} state={snow} present={[]} />);
    expect(screen.getByTestId("ascii-scene-motion")).toHaveAttribute("data-weather", "snow");
    expect(JSON.stringify(state)).toBe(before);
    view.unmount();
    window.localStorage.removeItem(SCENE_BACKGROUND_ENABLED_KEY);
  });
  it("previews weather locally and restores live weather without modifying state or saves", () => {
    window.localStorage.setItem(SCENE_BACKGROUND_ENABLED_KEY, "true");
    const state = buildSeededGameState();
    state.master.location = "神社:参道";
    state.weather = defaultWeatherState();
    state.weather.gensokyoWeatherSystem[0] = WEATHER_ID.雨;
    const scene = { ...SCENE, id: "shrine-sando", location: state.master.location };
    const before = JSON.stringify(state), preferences = JSON.stringify(window.localStorage);
    const view = render(<SceneView scene={scene} state={state} present={[]} />);
    for (const [mode, expected] of [["clear", ""], ["drizzle", "rain"], ["heavy-rain", "rain"], ["storm", "rain"], ["snow", "snow"], ["heavy-snow", "snow"], ["sleet", "rain,snow"], ["hail", "hail"], ["underwear", "underwear"], ["game", "rain"]]) {
      fireEvent.change(screen.getByLabelText("天气效果预览"), { target: { value: mode } });
      expect(screen.getByTestId("ascii-scene-motion")).toHaveAttribute("data-weather", expected);
      expect(JSON.stringify(state)).toBe(before);
      expect(JSON.stringify(window.localStorage)).toBe(preferences);
    }
    fireEvent.change(screen.getByLabelText("天气效果预览"), { target: { value: "snow" } });
    view.unmount();
    render(<SceneView scene={scene} state={state} present={[]} />);
    expect(screen.getByLabelText("天气效果预览")).toHaveValue("game");
    expect(screen.getByTestId("ascii-scene-motion")).toHaveAttribute("data-weather", "rain");
    window.localStorage.removeItem(SCENE_BACKGROUND_ENABLED_KEY);
  });
  it("exposes a persistent background switch even when an earlier preference hid the artwork", () => {
    window.localStorage.setItem(SCENE_BACKGROUND_ENABLED_KEY, "false");
    const scene = { ...SCENE, id: "shrine-ima" };
    const view = render(<SceneView scene={scene} present={[]} />);
    const toggle = screen.getByRole("button", { name: "场景背景" });
    expect(toggle).toHaveTextContent("[背景：关]");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("ascii-backdrop")).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByTestId("ascii-backdrop").querySelector("img")).toBeTruthy();
    expect(toggle).toHaveTextContent("[背景：开]");
    expect(window.localStorage.getItem(SCENE_BACKGROUND_ENABLED_KEY)).toBe("true");
    fireEvent.click(toggle);
    expect(screen.queryByTestId("ascii-backdrop")).toBeNull();
    view.unmount();
    render(<SceneView scene={scene} present={[]} />);
    expect(screen.getByRole("button", { name: "场景背景" })).toHaveAttribute("aria-pressed", "false");
    window.localStorage.removeItem(SCENE_BACKGROUND_ENABLED_KEY);
  });
  it("uses the ASCII shell backdrop by default while respecting an explicit opt-out", () => {
    window.localStorage.removeItem(SCENE_BACKGROUND_ENABLED_KEY);
    const view = render(<SceneView scene={SCENE} present={[]} />);
    expect(screen.getByTestId("ascii-backdrop").getAttribute("data-scene-id")).toBe("shrine");
    expect(screen.queryByTestId("scene-bg-toggle")).toBeNull();
    view.unmount();
    window.localStorage.setItem(SCENE_BACKGROUND_ENABLED_KEY, "false");
    render(<SceneView scene={SCENE} present={[]} />);
    expect(screen.queryByTestId("ascii-backdrop")).toBeNull();
    window.localStorage.removeItem(SCENE_BACKGROUND_ENABLED_KEY);
  });
  it("renders a placeholder when there is no scene", () => {
    render(<SceneView scene={null} present={[]} />);
    expect(screen.getByTestId("scene-missing")).toBeTruthy();
  });

  it("shows the authored room introduction below the location", () => {
    render(<SceneView scene={SCENE} present={[]} />);
    expect(screen.getByTestId("scene-header").textContent).toContain("博麗神社");
    expect(screen.getByTestId("scene-ascii").textContent).toContain(SCENE.intro);
    expect(screen.getByTestId("scene-view").getAttribute("data-scene-id")).toBe("shrine");
  });

  it("does not expose an un-authored room-intro diagnostic to the player", () => {
    render(
      <SceneView
        scene={{ ...SCENE, intro: "[not-authored: MAP_COMM location prose unavailable for 神社:自室]" }}
        present={[]}
      />,
    );
    expect(screen.queryByTestId("scene-ascii")).toBeNull();
    expect(screen.getByTestId("scene-header").textContent).toContain("博麗神社");
  });

  it("shows the scene intro and dynamic prose below the central location", () => {
    render(
      <SceneView
        scene={{ ...SCENE, ambientProse: "店内排列着很多书架" }}
        present={[]}
      />,
    );
    const header = screen.getByTestId("scene-header");
    expect(screen.getByTestId("scene-ascii").textContent).toContain(SCENE.intro);
    expect(screen.getByTestId("scene-ambient").textContent).toContain("店内排列着很多书架");
    expect(header.textContent!.indexOf(SCENE.displayName)).toBeLessThan(
      header.textContent!.indexOf(SCENE.intro),
    );
  });

  it("hides the ambient prose block when the scene has none", () => {
    render(<SceneView scene={SCENE} present={[]} />);
    expect(screen.queryByTestId("scene-ambient")).toBeNull();
  });

  it("renders one portrait per present NPC, never for the master (P-30a)", () => {
    // charaNum 0 = master: filtered out (the player-character is never drawn).
    render(<SceneView scene={SCENE} present={[chara(0), chara(3)]} />);
    const portraits = screen.getAllByTestId("scene-portrait");
    expect(portraits.map((p) => p.getAttribute("data-chara"))).toEqual(["3"]);
  });

  it("bounds the stage width occupied by a solo portrait and a conversation pair", () => {
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe() {
        this.callback([{ contentRect: { width: 750, height: 540 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      disconnect() {}
    });
    try {
      const props = { scene: SCENE, present: [chara(1), chara(2)], selectedChara: 1 };
      const { rerender } = render(<SceneView {...props} present={[chara(1)]} />);
      const width = () => screen.getAllByTestId("scene-portrait-crop").map(node =>
        parseFloat(node.querySelector<HTMLElement>(".sprite-crop__viewport")!.style.width));
      expect(width()[0]).toBeGreaterThan(0);
      expect(width()[0]).toBeLessThanOrEqual(750 * .34);
      rerender(<SceneView {...props} dialogueFocus={{ speaker: 2 }} />);
      expect(width()).toHaveLength(2);
      expect(width().every(value => value > 0 && value <= 750 * .27)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stages the selected target and up to two others while keeping the entire room selectable", () => {
    const onSelectChara = vi.fn();
    render(
      <SceneView
        scene={SCENE}
        present={[chara(1), chara(2), chara(3), chara(4), chara(5)]}
        selectedChara={3}
        onSelectChara={onSelectChara}
      />,
    );
    expect(screen.getAllByTestId("scene-roster-name")).toHaveLength(5);
    expect(screen.getAllByTestId("scene-portrait").map((node) => node.getAttribute("data-chara")))
      .toEqual(["3", "1", "2"]);
    fireEvent.click(screen.getAllByTestId("scene-roster-name")[0]!);
    expect(onSelectChara).toHaveBeenCalledWith(1);
  });

  it("marks the persisted H target on both the roster and portrait", () => {
    const state = buildSeededGameState();
    state.charas[1] = { ...chara(1), callName: "灵梦" };
    state.training = {
      target: 1,
      startedAtTick: 10,
      startedDay: 0,
      lastTick: 20,
      lastCommandNo: 60,
      commandCount: 2,
      mode: "h",
      participants: [0, 1],
      recentCommands: [],
      vInserted: true,
      aInserted: false,
      currentPositionCommandNo: 60,
    };
    render(
      <SceneView
        scene={SCENE}
        present={[state.charas[1]!]}
        state={state}
        onSelectChara={() => undefined}
      />,
    );

    expect(screen.getByTestId("scene-roster-name").getAttribute("data-h-target")).toBe("true");
    expect(screen.getByTestId("scene-portrait").getAttribute("data-h-target")).toBe("true");
    expect(screen.getByTestId("scene-h-target-badge").textContent).toContain("H 目标");
  });

  it("replaces the focused portrait from the full roster", () => {
    const onSelectChara = vi.fn();
    const present = Array.from({ length: 8 }, (_, index) => chara(index + 1));
    const view = render(
      <SceneView
        scene={SCENE}
        present={present}
        selectedChara={1}
        onSelectChara={onSelectChara}
      />,
    );
    expect(screen.getAllByTestId("scene-roster-name")).toHaveLength(8);
    expect(screen.getAllByTestId("scene-portrait")).toHaveLength(3);
    expect(screen.getAllByTestId("scene-portrait").map((node) => node.getAttribute("data-chara")))
      .not.toContain("8");

    fireEvent.click(screen.getAllByTestId("scene-roster-name")[7]!);
    expect(onSelectChara).toHaveBeenCalledWith(8);
    view.rerender(
      <SceneView
        scene={SCENE}
        present={present}
        selectedChara={8}
        onSelectChara={onSelectChara}
      />,
    );
    expect(screen.getAllByTestId("scene-portrait")).toHaveLength(3);
    expect(screen.getAllByTestId("scene-portrait").map((node) => node.getAttribute("data-chara")))
      .toContain("8");
  });

  it("keeps the active character-dialogue participant on stage and renders it above that portrait", () => {
    const state = buildSeededGameState();
    state.charas[1] = { ...chara(1), callName: "灵梦" };
    const present = Array.from({ length: 8 }, (_, index) => chara(index + 1));
    render(
      <SceneView
        scene={SCENE}
        present={present}
        state={state}
        selectedChara={1}
        ambientEntry={{
          requestId: "ambient:dialogue",
          trigger: "interaction-ended",
          mode: "character-dialogue",
          kind: "address-player",
          participantIds: [8],
          complete: false,
          lines: [{ participantId: 8, form: "speech", text: "你也在这里啊。" }],
        }}
      />,
    );
    const portraits = screen.getAllByTestId("scene-portrait");
    expect(portraits).toHaveLength(3);
    expect(portraits.map((node) => node.getAttribute("data-chara"))).toContain("8");
    const dialogue = screen.getByTestId("scene-portrait-dialogue");
    expect(dialogue.getAttribute("data-chara")).toBe("8");
    expect(dialogue.textContent).toContain("你也在这里啊。");
    expect(screen.queryByTestId("scene-ambient-initiative")).toBeNull();
  });

  it("renders every character-dialogue line inside the scrollable portrait bubble", () => {
    render(
      <SceneView
        state={buildSeededGameState()}
        scene={SCENE}
        present={[chara(8)]}
        ambientEntry={{
          requestId: "ambient:long-dialogue",
          trigger: "location-idle",
          mode: "character-dialogue",
          kind: "address-player",
          participantIds: [8],
          complete: true,
          lines: [
            { participantId: 8, form: "speech", text: "第一行！" },
            { participantId: 8, form: "speech", text: "第二行" },
            { participantId: 8, form: "speech", text: "第三行" },
          ],
        }}
      />,
    );
    const dialogue = screen.getByTestId("scene-portrait-dialogue");
    expect(dialogue.querySelectorAll(".scene-view__portrait-dialogue-line")).toHaveLength(3);
    expect(dialogue.querySelector(".kojo-lead")?.textContent).toBe("第一行！");
    expect(dialogue.textContent).toContain("第三行");
  });

  it("shows the character-dialogue name in the character's kojo color", () => {
    const state = buildSeededGameState();
    state.charas[1] = { ...chara(1), callName: "灵梦" };
    render(
      <SceneView
        scene={SCENE}
        present={[state.charas[1]]}
        state={state}
        ambientEntry={{
          requestId: "ambient:color",
          trigger: "location-idle",
          mode: "character-dialogue",
          kind: "address-player",
          participantIds: [1],
          complete: true,
          lines: [{ participantId: 1, form: "speech", text: "今天还好吗？" }],
        }}
      />,
    );
    const dialogueName = screen.getByTestId("scene-portrait-dialogue").querySelector(
      ".scene-view__portrait-dialogue-name",
    ) as HTMLElement;
    expect(dialogueName.style.color).toBe("rgb(255, 69, 0)");
  });

  it("shows （无人）when only the master is present (P-30a)", () => {
    render(<SceneView scene={SCENE} present={[chara(0)]} />);
    expect(screen.queryAllByTestId("scene-portrait")).toHaveLength(0);
    expect(screen.getByTestId("scene-portraits").textContent).toContain("无人");
  });

  it("crops the registered default sprite instead of showing the whole sheet (P-30b)", () => {
    // 霊夢 is registered as 立絵_服_通常_1. The sheet filename is
    // fingerprinted from its upstream path by build-portraits, so read the
    // expected src out of the bundle instead of hardcoding it — a rename in
    // the generator must not read as a rendering regression.
    render(<SceneView scene={SCENE} present={[chara(1)]} />);
    const crop = screen.getByTestId("scene-portrait-crop");
    const img = screen.getByTestId("scene-portrait-img") as HTMLImageElement;
    expect(img.tagName).toBe("IMG");
    expect(img.getAttribute("src")).toBe(REIMU_DEFAULT.src);
    expect(crop.getAttribute("data-sprite")).toBe("立絵_服_通常_1");
    const viewport = crop.querySelector(".sprite-crop__viewport") as HTMLElement;
    expect(viewport.getAttribute("data-crop-x")).toBe(String(REIMU_DEFAULT.rect[0]));
    expect(viewport.getAttribute("data-crop-y")).toBe(String(REIMU_DEFAULT.rect[1]));
    expect(viewport.getAttribute("data-crop-width")).toBe(String(REIMU_DEFAULT.rect[2]));
    expect(viewport.getAttribute("data-crop-height")).toBe(String(REIMU_DEFAULT.rect[3]));
    expect(viewport.style.overflow).toBe(""); // clipping is pinned by the CSS class
  });

  it("falls back to the silhouette (no <img>) for a chara without a立绘 (P-30b)", () => {
    // charaNum 999 is not registered in portraits.bundle.json → silhouette, no img.
    render(<SceneView scene={SCENE} present={[chara(999)]} />);
    expect(screen.queryByTestId("scene-portrait-img")).toBeNull();
    // the portrait button still renders (with the silhouette span inside).
    expect(screen.getByTestId("scene-portrait")).toBeTruthy();
  });

  it("renders the 顔絵 (face) sheet when 立絵種類 == 1 (FLAG:1047)", () => {
    const state = buildSeededGameState();
    togglePortraitKind(state);
    // Isolate the classic fallback from the now-default layered pack.
    const classic = vi.spyOn(eaglov, "eaglovPortraitForState").mockReturnValue(undefined);
    try {
      render(<SceneView scene={SCENE} present={[chara(1)]} state={state} />);
    } finally {
      classic.mockRestore();
    }
    const img = screen.getByTestId("scene-portrait-img") as HTMLImageElement;
    expect(REIMU_FACE).toBeDefined();
    expect(img.getAttribute("src")).toBe(REIMU_FACE!.src);
    expect(screen.getByTestId("scene-portrait-crop").getAttribute("data-sprite")).toBe("顔絵_服_通常_1");
    // The face dimension must be a DIFFERENT sheet from the standing one.
    // These two used to collide on `1_顔.webp` / `1.webp` in a flat output
    // directory, which is how a replacement pack's art ended up on screen as
    // a character's default portrait.
    expect(REIMU_FACE!.src).not.toBe(REIMU_DEFAULT.src);
  });

  it("does not cycle the portrait expression when a portrait is clicked", () => {
    // The old cosmetic click-expression cycle was meant to be removed (see
    // DEBUG-BOARD 2026-08-05) but survived in SceneView, leaving the only
    // mutable portrait state in the component: a per-charaNum `useState` face
    // that outlived target changes, scene changes and H-scene exits.
    const state = buildSeededGameState();
    const onSelectChara = vi.fn();
    render(
      <SceneView
        scene={SCENE}
        present={[chara(1)]}
        state={state}
        selectedChara={2}
        onSelectChara={onSelectChara}
      />,
    );
    const before = screen.getByTestId("scene-portrait-crop").getAttribute("data-sprite");
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByTestId("scene-portrait"));
    }
    expect(onSelectChara).toHaveBeenCalledTimes(4);
    expect(screen.getByTestId("scene-portrait-crop").getAttribute("data-sprite")).toBe(before);
  });

  it("clicking the CURRENT TARGET's portrait flips 立絵種類, not selects", () => {
    const state = buildSeededGameState();
    const onSelectChara = vi.fn();
    const onTogglePortraitKind = vi.fn();
    render(
      <SceneView
        scene={SCENE}
        present={[chara(1)]}
        state={state}
        selectedChara={1}
        onSelectChara={onSelectChara}
        onTogglePortraitKind={onTogglePortraitKind}
      />,
    );
    fireEvent.click(screen.getByTestId("scene-portrait"));
    expect(onTogglePortraitKind).toHaveBeenCalledTimes(1);
    expect(onSelectChara).not.toHaveBeenCalled();
  });

  it("clicking a NON-selected portrait selects it as the target (no kind flip)", () => {
    const state = buildSeededGameState();
    const onSelectChara = vi.fn();
    const onTogglePortraitKind = vi.fn();
    render(
      <SceneView
        scene={SCENE}
        present={[chara(1), chara(2)]}
        state={state}
        selectedChara={1}
        dialogueFocus={{ speaker: 2 }}
        onSelectChara={onSelectChara}
        onTogglePortraitKind={onTogglePortraitKind}
      />,
    );
    const portraits = screen.getAllByTestId("scene-portrait");
    const chara2 = portraits.find((n) => n.getAttribute("data-chara") === "2")!;
    expect(chara2.getAttribute("data-speaking")).toBe("true");
    expect(portraits[0]!.getAttribute("data-speaking")).toBe("false");
    fireEvent.click(chara2);
    expect(onSelectChara).toHaveBeenCalledWith(2);
    expect(onTogglePortraitKind).not.toHaveBeenCalled();
  });

  it("renders the narrative band with per-kind classes", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "晨雾未散。" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "何の用だ" },
    ];
    render(<SceneHistoryPanel events={events} />);
    const band = screen.getByTestId("text-game-history");
    expect(band.textContent).toContain("晨雾未散。");
    expect(band.textContent).toContain("「何の用だ」");
    expect(band.querySelector(".scene-view__line--DIALOGUE_LINE")).toBeTruthy();
  });

  it("renders disposable single/two-character ambient lines outside eventLog with kojo colors", () => {
    const state = buildSeededGameState();
    state.charas[1] = { ...chara(1), callName: "灵梦" };
    state.charas[2] = { ...chara(2), callName: "留琴" };
    render(
      <SceneAmbientPanel enabled
        state={state}
        entry={{
          requestId: "ambient:1",
          trigger: "roster-changed",
          mode: "scene-interaction",
          kind: "npc-exchange",
          participantIds: [1, 2],
          complete: false,
          lines: [
            { participantId: 1, form: "speech", text: "你也听见了吗？" },
            { participantId: 2, form: "action", text: "她侧耳听了片刻。" },
          ],
        }}
      />,
    );
    const layer = screen.getByTestId("text-game-ambient");
    expect(layer.textContent).toContain("灵梦");
    expect(layer.textContent).toContain("你也听见了吗？");
    expect(layer.textContent).toContain("她侧耳听了片刻。");
  });

  it("keeps scene interaction out of the central column", () => {
    render(
      <SceneView
        scene={SCENE}
        present={[chara(1)]}
        ambientEntry={{
          requestId: "ambient:right-only",
          trigger: "location-idle",
          mode: "scene-interaction",
          kind: "address-player",
          participantIds: [1],
          complete: true,
          lines: [{ participantId: 1, form: "speech", text: "右栏见。" }],
        }}
      />,
    );

    expect(screen.getByTestId("scene-stage")).toBeTruthy();
    expect(screen.queryByTestId("text-game-history")).toBeNull();
    expect(screen.queryByTestId("scene-ambient-initiative")).toBeNull();
    expect(screen.queryByTestId("scene-portrait-dialogue")).toBeNull();
  });

  it("keeps character dialogue above the portrait while scene interaction is moved to the sidebar", () => {
    render(
      <SceneView
        scene={SCENE}
        present={[chara(1)]}
        ambientEntry={{
          requestId: "ambient:portrait-only",
          trigger: "location-idle",
          mode: "character-dialogue",
          kind: "address-player",
          participantIds: [1],
          complete: false,
          lines: [{ participantId: 1, form: "speech", text: "我就在这里说。" }],
        }}
      />,
    );

    expect(screen.getByTestId("scene-portrait-dialogue").textContent).toContain("我就在这里说。");
    expect(screen.queryByTestId("scene-ambient-initiative")).toBeNull();
    expect(screen.queryByTestId("text-game-history")).toBeNull();
  });

  it("keeps the right scene panel focused on event prose and AI scene interaction", () => {
    const state = buildSeededGameState();
    state.charas[1] = { ...chara(1), callName: "灵梦" };
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "玩家 gently touched 灵梦" },
      { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "风声很近。" },
    ];
    render(
      <>
        <SceneAmbientPanel
          state={state}
          enabled
          sceneEvents={[{
            kind: "NARRATION",
            timestamp: 0,
            text: "刚才的动作在当前场景中还留下了痕迹。",
            presentation: "ambient",
          }]}
          entry={{
            requestId: "ambient:stream",
            trigger: "location-idle",
            mode: "scene-interaction",
            kind: "npc-exchange",
            participantIds: [1],
            complete: false,
            lines: [{ participantId: 1, form: "speech", text: "你听见了吗？" }],
          }}
        />
        <SceneHistoryPanel events={events} state={state} />
      </>,
    );

    const ambient = screen.getByTestId("text-game-ambient");
    expect(ambient.textContent).not.toContain("晨雾未散");
    expect(ambient.textContent).not.toContain("风从鸟居下穿过");
    expect(ambient.textContent).toContain("刚才的动作在当前场景中还留下了痕迹。");
    expect(ambient.textContent!.indexOf("刚才的动作在当前场景中还留下了痕迹。")).toBeLessThan(
      ambient.textContent!.indexOf("你听见了吗"),
    );
    expect(screen.queryByTestId("scene-sidebar-intro")).toBeNull();
    expect(screen.queryByTestId("scene-sidebar-ambient")).toBeNull();
    expect(ambient.getAttribute("data-complete")).toBe("false");
    expect(ambient.querySelector(".kojo-text")).toBeTruthy();
    expect(ambient.textContent).toContain("灵梦：");
    expect(ambient.textContent).toContain("生成中");
    expect((ambient.querySelector(".text-game-ambient__line--speech") as HTMLElement).style.color)
      .toBe("rgb(255, 69, 0)");
    const history = screen.getByTestId("text-game-history");
    expect(history.textContent).toContain("风声很近");
    expect(history.textContent).not.toContain("gently touched");
  });

  it("leaves character-dialogue entries to the portrait instead of duplicating them in the sidebar", () => {
    const state = buildSeededGameState();
    state.charas[1] = { ...chara(1), callName: "灵梦" };
    render(
      <SceneAmbientPanel
        state={state}
        enabled
        entry={{
          requestId: "ambient:portrait-route",
          trigger: "location-idle",
          mode: "character-dialogue",
          kind: "address-player",
          participantIds: [1],
          complete: false,
          lines: [{ participantId: 1, form: "speech", text: "不要在侧栏重复我。" }],
        }}
      />,
    );

    const ambient = screen.getByTestId("text-game-ambient");
    expect(ambient.getAttribute("data-mode")).toBe("empty");
    expect(ambient.textContent).toContain("场景");
    expect(ambient.textContent).not.toContain("不要在侧栏重复我。");
  });

  it("keeps stable ambient empty states for disabled and no-output sessions", () => {
    const state = buildSeededGameState();
    const view = render(<SceneAmbientPanel state={state} enabled={false} entry={null} />);
    expect(screen.getByTestId("text-game-ambient").textContent).toContain("场景");

    view.rerender(<SceneAmbientPanel state={state} enabled entry={null} />);
    expect(screen.getByTestId("text-game-ambient").textContent).toContain("场景");

    view.rerender(
      <SceneAmbientPanel
        state={state}
        enabled
        entry={{
          requestId: "ambient:empty-complete",
          trigger: "location-idle",
          mode: "scene-interaction",
          kind: "event-echo",
          participantIds: [],
          complete: true,
          lines: [],
        }}
      />,
    );
    expect(screen.getByTestId("text-game-ambient").textContent).toContain("场景");
  });

  it("filters migration-era English placeholder narration from the narrative band", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "玩家 gently touched 萃香" },
      { kind: "NARRATION", timestamp: 1, text: "风从林中吹过。" },
    ];
    render(<SceneHistoryPanel events={events} />);
    const band = screen.getByTestId("text-game-history");
    expect(band.textContent).toContain("风从林中吹过。");
    expect(band.textContent).not.toContain("gently touched");
  });

  it("retains ambient narration in the scene history", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "The work bell rings in the distance.", presentation: "ambient" },
    ];
    render(<SceneHistoryPanel events={events} />);
    expect(screen.getByTestId("text-game-history").textContent).toContain("work bell");
  });

  it("routes deterministic ambient narration into the scene description panel", () => {
    const state = buildSeededGameState();
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 1, text: "地板上还留着刚才的污渍。", presentation: "ambient" },
    ];
    render(
      <>
        <SceneAmbientPanel state={state} enabled sceneEvents={events} />
        <SceneHistoryPanel events={events} state={state} />
      </>,
    );

    expect(screen.getByTestId("text-game-scene-events").textContent).toContain("地板上还留着刚才的污渍。");
    expect(screen.getByTestId("text-game-history").textContent).toContain("地板上还留着刚才的污渍。");
  });

  it("renders the current dynamic scene prose (场景动态地文) as its own block (问题1)", () => {
    const state = buildSeededGameState();
    render(
      <SceneAmbientPanel
        state={state}
        enabled
        dynamicProse={"地板一尘不染。\n落穴被雪和落叶盖住了……看来有些事要发生。"}
      />,
    );

    const prose = screen.getByTestId("text-game-dynamic-prose");
    expect(prose.textContent).toContain("落穴被雪和落叶盖住了……看来有些事要发生。");
    expect(prose.textContent).toContain("地板一尘不染。");
    // Blank lines are dropped rather than rendered as empty paragraphs.
    expect(prose.querySelectorAll("p")).toHaveLength(2);
    // No prose passed → the block is absent (no stray empty panel).
    cleanup();
    render(<SceneAmbientPanel state={state} enabled entry={null} />);
    expect(screen.queryByTestId("text-game-dynamic-prose")).toBeNull();
  });

  it("tints a spoken line by the speaker's kojo color (P-25)", () => {
    // 灵梦 (charaNum 1) = #FF4500 from @M_KOJO_COLOR_K1.
    const events: ObservationEvent[] = [
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "何の用だ" },
    ];
    render(<SceneHistoryPanel events={events} />);
    const line = screen
      .getByTestId("text-game-history")
      .querySelector(".scene-view__line--DIALOGUE_LINE") as HTMLElement;
    // jsdom normalizes the hex to rgb().
    expect(line.style.color).toBe("rgb(255, 69, 0)");
  });

  it("uses Ichirin's authored blue kojo color", () => {
    // 云居一轮 (85) = #75D2FD, from @M_KOJO_COLOR_K85.
    const events: ObservationEvent[] = [
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 85, text: "云山，拜托你了。" },
    ];
    render(<SceneHistoryPanel events={events} />);
    const line = screen
      .getByTestId("text-game-history")
      .querySelector(".scene-view__line--DIALOGUE_LINE") as HTMLElement;
    expect(line.style.color).toBe("rgb(117, 210, 253)");
  });

  it("uses yellow for navigation narration", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "移动到了神社:居间。" },
      { kind: "NARRATION", timestamp: 1, text: "主人公 移动到 神社:居间。" },
    ];
    render(<SceneHistoryPanel events={events} />);
    const lines = screen.getByTestId("text-game-history").querySelectorAll(".scene-view__line--movement");
    expect(lines).toHaveLength(2);
  });

  it("keeps only the last requested history events", () => {
    const events: ObservationEvent[] = Array.from({ length: 10 }, (_, i) => ({
      kind: "NARRATION" as const,
      timestamp: i,
      text: `line${i}`,
    }));
    render(<SceneHistoryPanel events={events} max={3} />);
    const band = screen.getByTestId("text-game-history");
    expect(band.querySelectorAll("p")).toHaveLength(3);
    expect(band.textContent).toContain("line9");
    expect(band.textContent).not.toContain("line6");
  });

  it("does not render a commission badge without state/onCommissionClick props", () => {
    render(<SceneView scene={SCENE} present={[chara(1)]} />);
    expect(screen.queryByTestId("portrait-commission-badge")).toBeNull();
  });

  it("renders the badge when state + onCommissionClick are provided and chara has Offered", () => {
    const state: GameState = buildSeededGameState();
    state.charas[1] = { ...chara(1), callName: "灵梦" };
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    render(
      <SceneView
        scene={SCENE}
        present={[chara(1)]}
        state={state}
        onCommissionClick={() => {}}
      />,
    );
    const badge = screen.getByTestId("portrait-commission-badge");
    expect(badge.getAttribute("data-chara")).toBe("1");
    expect(badge.getAttribute("data-tone")).toBe("green");
  });

  it("badge click fires onCommissionClick and does NOT trigger portrait selection", () => {
    const state: GameState = buildSeededGameState();
    state.charas[1] = { ...chara(1), callName: "灵梦" };
    const def = COMMISSION_DEFS.find((d) => d.localId === 14 && d.kind === "common")!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const onCommissionClick = vi.fn();
    const onSelectChara = vi.fn();
    render(
      <SceneView
        scene={SCENE}
        present={[chara(1)]}
        selectedChara={1}
        onSelectChara={onSelectChara}
        state={state}
        onCommissionClick={onCommissionClick}
      />,
    );
    fireEvent.click(screen.getByTestId("portrait-commission-badge"));
    expect(onCommissionClick).toHaveBeenCalledWith(1);
    expect(onSelectChara).not.toHaveBeenCalled();
  });
});


describe("banquet in the ordinary scene", () => {
  afterEach(cleanup);
  function party() {
    const base = buildSeededGameState();
    Object.assign(base.time, { dayIndex: 5, date: 1, season: 1 });
    for (const id of [1, 10, 11]) base.charas[id] = { ...chara(id), callName: `宾客${id}` };
    const { state, instance } = scheduleBanquet(base, createRng(1));
    state.master.location = instance!.venue;
    return { state, start: instance!.scheduledStartTick };
  }
  it("packages twelve distinct static plates, including both shared rooms and all ENKAI_1 choices", () => {
    const urls = new Set<string>();
    for (const template of BANQUET_TEMPLATES) {
      const venues = template.id === 1
        ? ["神社:庭", "神社:境内", "神社:本殿の裏", "神社:守矢神社分社", "人間之里:小料理屋"]
        : [template.venue];
      for (const venue of venues) {
        const event = { onsite: true, venue, templateId: template.id };
        const art = banquetArtwork(venue, event);
        if ([7, 11].includes(template.id)) {
          expect(art).toBeUndefined();
          expect(banquetArtwork("神社:庭", { ...event, venue: "神社:庭" })).toBeUndefined();
          continue;
        }
        expect(art, venue).toMatch(/banquet\/\w+\.png/);
        expect(art).not.toContain("/source/");
        urls.add(art!);
        expect(banquetArtwork("神社:本殿", event)).toBeUndefined();
        expect(banquetArtwork(venue, { ...event, onsite: false })).toBeUndefined();
      }
    }
    expect(urls.size).toBe(12);
  });

  it("restores ordinary art after a failed plate or departure and preserves the background switch", () => {
    const { state, start } = party();
    state.time.tickValue = start;
    advanceBanquetsInPlace(state);
    const banquet = { ...banquetView(state)!, templateId: 1, venue: "神社:庭" };
    const scene = { ...SCENE, id: "shrine-niwa", location: banquet.venue };
    const stage = render(<SceneView scene={scene} present={[]} />);
    const bg = () => screen.getByTestId("ascii-backdrop").querySelector("img")!;
    const everyday = bg().src;
    stage.rerender(<SceneView scene={scene} present={[]} banquet={banquet} />);
    expect(bg().src).toContain("blossoms.png");
    expect(screen.queryByTestId("ascii-scene-motion")).toBeNull();
    fireEvent.error(bg());
    expect(bg().src).toBe(everyday);
    stage.rerender(<SceneView scene={scene} present={[]} banquet={{ ...banquet, templateId: 9 }} />);
    expect(bg().src).toContain("starlight.png");
    const toggle = screen.getByTestId("scene-background-toggle");
    fireEvent.click(toggle);
    expect(screen.queryByTestId("ascii-backdrop")).toBeNull();
    fireEvent.click(toggle);
    expect(bg().src).toContain("starlight.png");
    stage.rerender(<SceneView scene={scene} present={[]} />);
    expect(bg().src).toBe(everyday);
  });

  it("can stage a banquet behind the shrine without adding a permanent room", () => {
    const { state, start } = party();
    state.time.tickValue = start;
    advanceBanquetsInPlace(state);
    state.master.location = "神社:本殿の裏";
    const banquet = { ...banquetView(state)!, onsite: true, templateId: 1, venue: state.master.location };
    const stage = render(<SceneView scene={null} state={state} present={[]} banquet={banquet} />);
    expect(screen.getByTestId("ascii-backdrop").querySelector("img")!.src).toContain("cedars.png");
    stage.rerender(<SceneView scene={null} state={state} present={[]} />);
    expect(screen.getByTestId("scene-missing")).toBeTruthy();
  });

  it("turns an invitation into a live stage and keeps dialogue focus separate", () => {
    const { state, start } = party();
    const onAction = vi.fn();
    const panel = render(<BanquetPanel view={banquetView(state)!} target={1} available={[334]} onAction={onAction} />);
    expect(screen.getByText("查看请帖")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    state.time.tickValue = start;
    advanceBanquetsInPlace(state);
    const view = banquetView(state)!;
    panel.rerender(<BanquetPanel view={view} target={1} available={[334]} onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: "碰杯 · 宾客1" }));
    expect(onAction).toHaveBeenCalledWith(334);
    const props = { scene: SCENE, present: Object.values(state.charas), selectedChara: 1, banquet: view };
    const stage = render(<SceneView {...props} />);
    expect(screen.getByTestId("banquet-banner").textContent).toContain(view.title);
    expect(screen.getAllByTestId("scene-portrait")).toHaveLength(3);
    expect(screen.getAllByTestId("scene-roster-name")).toHaveLength(3);
    stage.rerender(<SceneView {...props} dialogueFocus={{ speaker: 10 }} />);
    expect(screen.getAllByTestId("scene-portrait")).toHaveLength(2);
  });

  it("offers only enabled work commands during setup and hides seats outside the venue", () => {
    const { state, start } = party();
    state.time.tickValue = start - 20;
    advanceBanquetsInPlace(state);
    const view = banquetView(state)!;
    const onAction = vi.fn();
    const panel = render(<BanquetPanel view={view} target={1} available={[304, 334]} onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: "帮忙 · 宾客1" }));
    expect(onAction).toHaveBeenCalledWith(304);
    expect(screen.queryByText("[碰杯]")).toBeNull();
    state.master.location = "别处";
    panel.rerender(<BanquetPanel view={banquetView(state)!} target={1} available={[304]} onAction={onAction} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/正忙着/)).toBeNull();
  });
});

describe("portrait framing", () => {
  it("uses the short phone stage for both guests without hiding their names", () => {
    const frame = portraitFrame(306, 150, 2, false, true);
    expect(frame.width).toBeGreaterThanOrEqual(110);
    expect(frame.width * 2).toBeLessThan(306);
    expect(frame.height + 32).toBeLessThanOrEqual(150);
  });

  it("leaves room for speech and keeps desktop framing", () => {
    expect(portraitFrame(346, 190, 3, true, true).height).toBe(94);
    expect(portraitFrame(800, 442, 2, false, false)).toEqual({ width: 200, height: 272 });
  });
});
