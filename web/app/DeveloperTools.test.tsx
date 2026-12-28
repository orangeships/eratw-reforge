// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eraFixture } from "../../modernization/tests/unit/importer/era-save-fixture.js";
import { convertLegacySave, writeLegacySave } from "./legacy-save-import.js";
import { loadState, saveState, slotInfo } from "./ipc/tauri-bridge.js";
import { useGameStateStore } from "./state/game-state-store.js";
import DeveloperTools from "./DeveloperTools.js";

function file(bytes = eraFixture(7153n, 4980n)) {
  return { name: "save01.sav", size: bytes.length, arrayBuffer: async () => new Uint8Array(bytes).buffer };
}
afterEach(() => { cleanup(); window.localStorage.clear(); });
describe("开发者工具 · 本地存档转换", () => {
  it("previews ERAZIP, writes only on confirmation and loads through the game's restore path", async () => {
    const refresh = vi.fn();
    const active = useGameStateStore.getState().state;
    await saveState("test", 1, { keep: true });
    render(<DeveloperTools saveKey="test" onRefreshSlots={refresh} onBack={vi.fn()} />);
    expect(screen.queryByText(/口上创作|数据浏览|资源预览/)).toBeNull();
    fireEvent.change(screen.getByLabelText("选择原版存档"), { target: { files: [file()] } });
    expect(await screen.findByText(/第 8 日/, {}, { timeout: 10000 })).toBeTruthy();
    expect(await loadState("test", 2)).toBeNull();
    const commit = screen.getByText("写入存档");
    fireEvent.click(screen.getByRole("radio", { name: /第 1 档/ }));
    expect(commit).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(commit).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: /第 2 档/ }));
    fireEvent.click(commit);
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1), { timeout: 10000 });
    expect(useGameStateStore.getState().state).toBe(active);
    expect(await loadState("test", 1)).toEqual({ keep: true });
    expect((await slotInfo("test", 2)).summary?.day).toBe(8);
    expect(await useGameStateStore.getState().restore("test", 2)).toBe(true);
    expect(useGameStateStore.getState().state?.money).toBe(3456);
    useGameStateStore.setState({ state: active });
  }, 20000);
  it("accepts uncompressed ERA and refuses stale slots", async () => {
    const preview = await convertLegacySave(file(eraFixture(7153n, 0n, false)));
    expect(preview.state.charas[1]?.state.CFLAG[2]).toBe(18504);
    const slot = await slotInfo("test", 1);
    await saveState("test", 1, { keep: true });
    await expect(writeLegacySave("test", slot, preview, false)).rejects.toThrow("发生变化");
    await expect(writeLegacySave("test", await slotInfo("test", 1), preview, false)).rejects.toThrow("确认覆盖");
  });
  it("rejects truncation, unrelated games and invalid uploads without changing slots", async () => {
    await expect(convertLegacySave(file(eraFixture(9n)))).rejects.toThrow("游戏编号");
    await expect(convertLegacySave(file(eraFixture().subarray(0, 24)))).rejects.toThrow("无法读取");
    await expect(convertLegacySave({ ...file(), name: "invalid.txt" })).rejects.toThrow(".sav");
    expect(await loadState("test", 1)).toBeNull();
  });
});
