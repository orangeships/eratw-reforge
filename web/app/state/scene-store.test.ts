import { describe, it, expect, beforeEach } from "vitest";
import { useSceneStore, selectScene, type GameScreen } from "./scene-store.js";
import type { SceneAsset } from "../../../modernization/runtime/scene/index.js";

function asset(id: string, location: string): SceneAsset {
  return {
    id,
    location,
    displayName: location,
    intro: "...",
    exits: [],
  };
}

const SCENES: Record<string, SceneAsset> = {
  神社: asset("shrine", "神社"),
  人間之里: asset("village", "人間之里"),
  自宅: asset("home", "自宅"),
};

describe("scene-store (S1 UI-only navigation)", () => {
  beforeEach(() => {
    // Reset to the store's documented initial state between tests.
    useSceneStore.setState({
      screen: "title",
      interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 },
    });
  });

  it("starts on the title screen with the interaction box closed", () => {
    const s = useSceneStore.getState();
    expect(s.screen).toBe("title");
    expect(s.interaction.open).toBe(false);
  });

  it("setScreen switches the top-level screen", () => {
    useSceneStore.getState().setScreen("mainGame");
    expect(useSceneStore.getState().screen).toBe("mainGame");
    useSceneStore.getState().setScreen("developerTools");
    expect(useSceneStore.getState().screen).toBe("developerTools");
  });

  it("openInteraction records the command and the eventLog index", () => {
    useSceneStore.getState().openInteraction(301, 12);
    const { interaction } = useSceneStore.getState();
    expect(interaction.open).toBe(true);
    expect(interaction.rootCommandNo).toBe(301);
    expect(interaction.eventLogIndexAtOpen).toBe(12);
  });

  it("closeInteraction resets the interaction state", () => {
    useSceneStore.getState().openInteraction(301, 12);
    useSceneStore.getState().closeInteraction();
    const { interaction } = useSceneStore.getState();
    expect(interaction).toEqual({ open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 });
  });

  it("switching screens does not touch the interaction box (orthogonal state)", () => {
    useSceneStore.getState().openInteraction(302, 3);
    useSceneStore.getState().setScreen("mainGame");
    expect(useSceneStore.getState().interaction.open).toBe(true);
  });
});

describe("selectScene (S1 pure projection)", () => {
  it("returns the scene matching master.location on mainGame", () => {
    expect(selectScene("mainGame", "神社", SCENES)?.id).toBe("shrine");
    expect(selectScene("mainGame", "自宅", SCENES)?.id).toBe("home");
  });

  it("returns null for any non-mainGame screen", () => {
    const screens: GameScreen[] = [
      "title",
      "projectSelect",
      "newGameSetup",
      "residenceSelect",
      "kojoSelect",
      "newGameOptions",
      "nightSettlement",
      "morningMenu",
      "developerTools",
    ];
    for (const screen of screens) {
      expect(selectScene(screen, "神社", SCENES)).toBeNull();
    }
  });

  it("returns null on mainGame when the location has no scene", () => {
    expect(selectScene("mainGame", "未知之地", SCENES)).toBeNull();
  });
});
