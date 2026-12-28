import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("player kojo wiring", () => {
  it("keeps retired executor adapters out of Browser and Tauri bootstrap", async () => {
    const [appSource, playerEnv] = await Promise.all([
      readFile(resolve(process.cwd(), "app", "App.tsx"), "utf8"),
      readFile(resolve(process.cwd(), ".env.player"), "utf8"),
    ]);

    expect(appSource).not.toContain("VITE_KOJO_VM_");
    expect(appSource).not.toContain("legacy-erb-executor-opt-in-router");
    expect(appSource).not.toContain("legacy-erb-executor-loader");
    expect(appSource).not.toContain("runtime/kojo-vm");
    expect(playerEnv).not.toContain("VITE_KOJO_VM_");
    expect(appSource).toContain("createBrowserKojoRouter(bundle)");
    expect(appSource).toContain("createTauriKojoCacheRouter({ kojoRoot, projectRoot: activeProjectRoot ?? undefined, callNames, signal })");
    expect(appSource).toContain("cache.replaceIndex(pendingIndex)");
    expect(appSource).toContain("clearAuthoredVoiceSampleCache()");
  });

  it("auto-wires this checkout's ERB source only in Tauri dev", async () => {
    const appSource = await readFile(resolve(process.cwd(), "app", "App.tsx"), "utf8");

    const config = await readFile(resolve(process.cwd(), "vite.config.ts"), "utf8");
    expect(config).toContain('path.resolve(__dirname, "../eratw-sub-modding-main")');
    expect(config).toContain('command === "serve" && mode !== "player"');
    expect(appSource).toContain("import.meta.env.VITE_DEV_PROJECT_ROOT");
    expect(appSource).toContain('DEV_AUTO_PROJECT_ROOT + "/ERB"');
    expect(appSource).toContain("!PLAYER_BUILD && import.meta.env.DEV && tauriRuntime");
    expect(appSource).toContain("autoDevKojoSource ?? (validation?.isValid ? lastPath : null)");
    expect(appSource).toContain("const activeProjectRoot = hasValidProject ? lastPath : autoDevProjectRoot");
    expect(appSource).toContain("startWatch(activeProjectRoot)");
    expect(appSource).toContain("const canBrowse = PLAYER_BUILD || hasValidProject");
    expect(appSource).toContain("const canPlay = PLAYER_BUILD ? gameState !== null : activeProjectRoot !== null && gameState !== null");
    expect(appSource).toContain("const saveKey = PLAYER_BUILD ? BROWSER_PLAYER_SAVE_KEY : (lastPath ?? DEFAULT_SAVE_KEY)");
  });

  it("wires the generated common TRAIN_MESSAGE bundle in both player dialogue paths", async () => {
    const appSource = await readFile(resolve(process.cwd(), "app", "App.tsx"), "utf8");

    expect(appSource).toContain('import trainMessageBundle from "./game/train-message.bundle.json";');
    expect(appSource).toContain("createTrainMessageRouter(");
    expect(appSource).toContain("trainMessageBundle as TrainMessageBundle");
    expect(appSource).not.toContain("NOOP_TRAIN_MESSAGE_ROUTER");
    expect((appSource.match(/trainMessageRouter/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("does not replace an already-wired development router during screen-driven reloads", async () => {
    const appSource = await readFile(resolve(process.cwd(), "app", "App.tsx"), "utf8");

    expect(appSource).toContain("const kojoRouterReady = useRef(false)");
    expect(appSource).toContain("if (!alreadyStarted && !kojoRouterReady.current)");
    expect((appSource.match(/kojoRouterReady\.current = true/g) ?? [])).toHaveLength(3);
  });
});
