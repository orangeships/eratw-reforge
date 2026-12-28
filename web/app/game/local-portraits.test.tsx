// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/game-state.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import { portraitOwner, preparePortrait } from "./local-portraits.js";
import PortraitSprite from "./PortraitSprite.js";
import PortraitVariantPicker from "./PortraitVariantPicker.js";
import MorningMenuScreen from "./MorningMenuScreen.js";

function stateWithRoster(): GameState {
  const slot = (charaNum: number, callName: string) => ({ charaNum, callName, location: "神社", state: emptyCharaSlotState() });
  return {
    time: { tickValue: 1920, dayIndex: 1, hourOfDay: 8, season: 1, date: 2 },
    master: slot(0, "玩家"),
    charas: { 1: slot(1, "灵梦"), 11: slot(11, "魔理沙"), 9999: slot(9999, "测试") },
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function raster(header = "RIFF1234WEBP", size = 64) {
  return { size, slice: () => ({ arrayBuffer: async () => new TextEncoder().encode(header).buffer }) } as File;
}

let seq = 0;
beforeEach(() => {
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => `blob:preview-${seq++}`);
    static revokeObjectURL = vi.fn();
  });
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 2000, height: 3000, close: vi.fn() })));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(done => done(new Blob(["test"])));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function choose(kind: string) {
  const input = screen.getByLabelText(`导入${kind}`);
  await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { files: [raster()] } });
  return screen.findByRole("button", { name: `应用${kind}` });
}

describe("local portrait library", () => {
  it("rejects oversized, disguised and corrupt files before saving and limits decoded output", async () => {
    await expect(preparePortrait(raster("", 11 * 1024 * 1024))).rejects.toThrow("10 MB");
    await expect(preparePortrait(raster("<svg/>"))).rejects.toThrow("PNG");
    expect(createImageBitmap).not.toHaveBeenCalled();
    vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error());
    await expect(preparePortrait(raster())).rejects.toThrow("解码");
    expect(await preparePortrait(raster())).toMatchObject({ width: 1024, height: 1536 });
  });

  it("uses the transformed identity and never binds a reusable random slot", () => {
    const state = stateWithRoster();
    state.charas[1].state.CFLAG[CFLAG_ID.変化先] = 11;
    expect(portraitOwner(state, 1)).toBe("11");
    state.dynamicCharacters = { 11: {
      origin: "generated", lifecycle: "transient", active: true, seed: 1,
      species: "人間", encounterRegion: "神社", encounterSummary: "", createdDay: 1,
    } };
    expect(portraitOwner(state, 1)).toBeUndefined();
    state.dynamicCharacters[11] = {
      origin: "authored", role: "shopkeeper", lifecycle: "resident", active: true,
      seed: 1, adult: true, createdDay: 1, homeLocation: "神社",
    };
    expect(portraitOwner(state, 1)).toBe("role:shopkeeper");
  });

  it("previews before committing, overrides only the requested dimension and restores EagloV without editing GameState", async () => {
    const state = stateWithRoster();
    const before = JSON.stringify(state);
    const select = vi.fn();
    const { container } = render(<>
      <PortraitVariantPicker state={state} charaNum={11} compact onSelect={select} />
      <section><PortraitSprite state={state} charaNum={11} source={undefined} alt="舞台" />
        <PortraitSprite state={state} charaNum={11} source={undefined} alt="头像" faceOnly /></section>
    </>);
    const stage = container.querySelector("section")!;
    const apply = await choose("立绘");
    expect(stage.querySelectorAll("[data-layer-count]")).toHaveLength(2);
    fireEvent.click(apply);
    await screen.findByText("恢复内置立绘");
    expect(stage.querySelector('[data-sprite="local:11:standing"]')).toBeTruthy();
    expect(stage.querySelectorAll("[data-layer-count]")).toHaveLength(1);
    const previous = stage.querySelector("img")?.src;
    const replacement = await choose("立绘");
    vi.spyOn(indexedDB, "open").mockImplementationOnce(() => { throw new Error("quota"); });
    fireEvent.click(replacement);
    await screen.findByText(/本地保存失败/);
    expect(stage.querySelector("img")?.src).toBe(previous);
    fireEvent.click(screen.getByText("取消"));
    fireEvent.click(screen.getByText("恢复内置立绘"));
    await screen.findByText("启用立绘");
    expect(stage.querySelectorAll("[data-layer-count]")).toHaveLength(2);
    fireEvent.click(screen.getByText("启用立绘"));
    await screen.findByText("恢复内置立绘");
    fireEvent.click(screen.getAllByTestId("portrait-variant-option")[0]);
    await waitFor(() => expect(select).toHaveBeenCalledWith(0));
    fireEvent.click(screen.getByText("删除立绘"));
    fireEvent.click(screen.getByText("确认删除"));
    await waitFor(() => expect(screen.queryByText("删除立绘")).toBeNull());
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    expect(JSON.stringify(state)).toEqual(before);
  });

  it("discards pending art on character change and filters the roster including characters without a pack", async () => {
    const state = stateWithRoster();
    render(<MorningMenuScreen state={state} initialPanel="portrait-update" onOpenEyes={() => {}} />);
    await choose("颜绘");
    fireEvent.change(screen.getByLabelText("搜索立绘角色"), { target: { value: "9999" } });
    expect(screen.queryByAltText("导入预览")).toBeNull();
    fireEvent.click(await choose("颜绘"));
    await screen.findByText("恢复内置颜绘");
    fireEvent.change(screen.getByLabelText("搜索立绘角色"), { target: { value: "" } });
    fireEvent.click(screen.getByLabelText("仅已导入"));
    expect(screen.getAllByTestId("morning-portrait-character")).toHaveLength(1);
    expect(screen.getByTestId("morning-portrait-character")).toHaveAttribute("data-chara", "9999");
    render(<PortraitSprite state={state} charaNum={9999} source={undefined} alt="测试头像" faceOnly />);
    expect(screen.getByRole("img", { name: "测试头像" })).toHaveAttribute("data-sprite", "local:9999:face");
    fireEvent.click(screen.getByText("删除颜绘"));
    fireEvent.click(screen.getByText("确认删除"));
    await screen.findByText(/没有匹配的角色/);
  });
});
