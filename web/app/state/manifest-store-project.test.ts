import { afterEach, describe, expect, it, vi } from "vitest";
import { useManifestStore } from "./manifest-store.js";
import { getManifest } from "../ipc/tauri-studio-bridge.js";

vi.mock("../ipc/tauri-studio-bridge.js", () => ({ getManifest: vi.fn() }));

afterEach(() => {
  useManifestStore.getState().reset();
  vi.clearAllMocks();
});

describe("Studio manifest project isolation", () => {
  it("ignores late rebuild and load results when the user switches projects", async () => {
    let complete!: () => void;
    const hold = new Promise<void>(resolve => { complete = resolve; });
    vi.mocked(getManifest).mockImplementation(async (path, name) => {
      if (path === "old") await hold;
      return { path, name, data: { path } };
    });
    const store = useManifestStore.getState();
    const load = store.loadAll("old");
    const refresh = store.onRebuilt({ projectRoot: "old", generatedAt: "old", durationMs: 4, manifestCount: 9 });
    store.reset();
    await store.loadAll("new");
    complete();
    await Promise.all([load, refresh]);
    expect(useManifestStore.getState()).toMatchObject({
      projectRoot: "new", kojos: { path: "new" }, loading: false, watchError: null,
    });
  });
});
