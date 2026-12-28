// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import OptionsPanel from "./OptionsPanel";
import OptionsDialog from "./OptionsDialog";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime";
import { FLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { useGameStateStore } from "../state/game-state-store";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock";
import { DEFAULT_UI_PREFERENCES, UI_PREFERENCES_KEY, useApplyUiPreferences, useUiPreferences } from "../state/ui-preferences";
import { setSceneBackgroundEnabled } from "../state/scene-display-settings";
import { AsciiText } from "./ascii/AsciiEffects";
import { performancePrompt } from "../ai/dialogue-performance";

function state(): GameState {
  return { time: { tickValue: 480, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, state: emptyCharaSlotState(), location: "神社:自室" },
    charas: {}, money: 0, flagStore: {}, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot() };
}
function View({ game }: { game: GameState }) {
  useApplyUiPreferences();
  return <OptionsPanel state={game} onClose={vi.fn()} />;
}
beforeEach(() => { useUiPreferences.getState().update(DEFAULT_UI_PREFERENCES); setSceneBackgroundEnabled(true); });
afterEach(() => { cleanup(); useUiPreferences.getState().update(DEFAULT_UI_PREFERENCES); setSceneBackgroundEnabled(true); });

describe("game options", () => {
  it("exposes the household option only with family support and stores it on this save", () => {
    const game = state();
    const previous = useGameStateStore.getState().state;
    try {
      const view = render(<View game={game} />);
      expect(screen.queryByText("儿童描写")).toBeNull();
      game.flagStore[FLAG_ID.妊娠開关] = 1;
      useGameStateStore.setState({ state: game });
      view.rerender(<View game={game} />);
      fireEvent.click(screen.getByRole("checkbox", { name: /儿童描写/ }));
      expect(useGameStateStore.getState().state!.flagStore[FLAG_ID.兒童描写]).toBe(1);
      expect(game.flagStore[FLAG_ID.兒童描写]).toBeUndefined();
      view.rerender(<View game={useGameStateStore.getState().state!} />);
      fireEvent.click(screen.getByRole("checkbox", { name: /儿童描写/ }));
      expect(useGameStateStore.getState().state!.flagStore[FLAG_ID.兒童描写]).toBe(0);
    } finally {
      useGameStateStore.setState({ state: previous });
    }
  });

  it("defaults to all effects and uses one switch for preview and L1 cues", () => {
    render(<View game={state()} />);
    expect(screen.queryByLabelText("生活玩法")).toBeNull();
    expect(screen.queryByText("私室门禁与访问")).toBeNull();
    expect(screen.queryByText("生活中的小事务")).toBeNull();
    const toggle = screen.getByRole("checkbox", { name: /口上文字演出/ });
    expect(toggle).toBeChecked();
    expect(screen.queryByLabelText("演出丰富度")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "紧张" }));
    const preview = document.querySelector(".kojo-preview")!;
    fireEvent.click(preview);
    expect(preview.querySelector(".kojo-shake")?.textContent).toBe("别过来");
    expect(preview.querySelector(".kojo-rush")?.textContent).toBe("才没有");
    expect(performancePrompt(512)[0]).toContain("最多4处");
    expect(performancePrompt(128)[0]).toContain("最多1处");
    fireEvent.click(toggle);
    expect(preview.querySelector(".kojo-text")).toBeNull();
    expect(performancePrompt(512)).toEqual([]);
    fireEvent.click(toggle);
    expect(preview.querySelector(".kojo-shake")?.textContent).toBe("别过来");
    expect(performancePrompt(512)[0]).toContain("颤抖、雀跃");
    expect(JSON.parse(localStorage.getItem(UI_PREFERENCES_KEY)!)).not.toHaveProperty("dialogueVariety");
  });
  it("previews the real dialogue effects and lets readers keep plain typewriting", () => {
    render(<View game={state()} />);
    const preview = document.querySelector(".kojo-preview")!;
    const original = preview.textContent;
    expect(preview.querySelector(".kojo-aside")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /口上文字演出/ }));
    expect(preview.textContent).toBe(original);
    expect(preview.querySelector(".kojo-text")).toBeNull();
    expect(JSON.parse(localStorage.getItem(UI_PREFERENCES_KEY)!)).toMatchObject({ dialogueEffects: false });
    fireEvent.click(screen.getByRole("button", { name: "重播试读" }));
    expect(preview.querySelector(".ascii-type-head")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /减少动态效果/ }));
    expect(preview.textContent).toBe(original);
    expect(preview.querySelector(".ascii-type-head")).toBeNull();
  });
  it("updates device preferences and scene background without changing canonical state", () => {
    const game = state();
    const snapshot = JSON.stringify(game);
    render(<View game={game} />);
    fireEvent.change(screen.getByLabelText("字体大小"), { target: { value: "120" } });
    fireEvent.change(screen.getByLabelText("口上行距"), { target: { value: "1.8" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /口上渐隐/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /场景背景/ }));
    expect(document.documentElement.style.getPropertyValue("--ui-font-scale")).toBe("1.2");
    expect(document.documentElement.style.getPropertyValue("--ui-line-height")).toBe("1.8");
    expect(document.documentElement.dataset.dialogueFade).toBe("off");
    expect(JSON.parse(localStorage.getItem(UI_PREFERENCES_KEY)!)).toMatchObject({ fontScale: 1.2, lineHeight: 1.8, dialogueFade: false });
    expect(localStorage.getItem("era-scene-bg-enabled")).toBe("false");
    expect(JSON.stringify(game)).toBe(snapshot);
    fireEvent.click(screen.getByRole("button", { name: "恢复阅读默认值" }));
    expect(screen.getByLabelText("字体大小")).toHaveValue("100");
    expect(document.documentElement.dataset.dialogueFade).toBe("on");
  });
  it("opens the actual AI settings and returns to options without enabling features", () => {
    const game = state();
    render(<View game={game} />);
    fireEvent.click(screen.getByRole("button", { name: /打开 AI 设置/ }));
    expect(screen.getByRole("dialog", { name: "AI 设置" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "连接" }));
    expect(screen.getByRole("tabpanel")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(screen.getByLabelText("字体大小")).toBeTruthy();
  });
  it("applies reduced motion to the real typewriter immediately", () => {
    function TextView() { useApplyUiPreferences(); return <><OptionsPanel state={state()} onClose={vi.fn()} /><AsciiText text="这一句立即完整显示。" animate /></>; }
    render(<TextView />);
    fireEvent.click(screen.getByRole("checkbox", { name: /减少动态效果/ }));
    expect(document.documentElement.dataset.uiMotion).toBe("reduced");
    expect(screen.getByText("这一句立即完整显示。")).toBeTruthy();
    expect(document.querySelector(".ascii-type-head")).toBeNull();
  });
  it("bounds malformed and excessive preference values", () => {
    useUiPreferences.getState().update({ fontScale: 200, lineHeight: Number.NaN });
    expect(useUiPreferences.getState()).toMatchObject({ fontScale: 1.3, lineHeight: 1.5 });
  });
  it("can disable typewriting independently of other animations", () => {
    render(<><OptionsPanel state={state()} onClose={vi.fn()} /><AsciiText text="完整的台词" animate /></>);
    fireEvent.change(screen.getByRole("combobox", { name: "文字显示速度" }), { target: { value: "0" } });
    expect(screen.getByText("完整的台词")).toBeTruthy();
    expect(useUiPreferences.getState().reducedMotion).toBe(false);
  });
  it("traps keyboard focus and restores it when options close", () => {
    const trigger = document.createElement("button");
    document.body.append(trigger); trigger.focus();
    const onClose = vi.fn();
    const view = render(<OptionsDialog state={state()} onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "OPTION" });
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getByTestId("morning-option-close"));
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "关闭设置" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
    view.unmount();
    expect(document.activeElement).toBe(trigger); trigger.remove();
  });
});
