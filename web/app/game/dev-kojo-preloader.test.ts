import { describe, expect, it, vi } from "vitest";
import { DevKojoPreloader } from "./dev-kojo-preloader.js";
import type { KojoCache } from "../../../modernization/runtime/kojo/kojo-cache.js";
import type { KojoCommandIndex } from "../../../modernization/runtime/kojo/types.js";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/index.js";

function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, location: "神社:居間", state: emptyCharaSlotState() },
      2: { charaNum: 2, location: "神社:庭", state: emptyCharaSlotState() },
    },
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: {} as GameState["readOnlyMetadata"],
  };
}
function cache() {
  const index: KojoCommandIndex = {
    generatedAt: "test", projectRoot: "unused", charaNums: [1, 2], eventMessages: {},
    variants: Object.fromEntries([1, 2].map((charaNum) => [charaNum, [{
      variantCode: "", label: "test", description: "", resultsSuffix: "", files: [],
      commands: Object.fromEntries([300, 301].map((commandNo) => [`COM:${commandNo}`, {
        filePath: `${charaNum}.ERB`, funcName: `@M_KOJO_MESSAGE_COM_K${charaNum}_${commandNo}`,
        lineStart: 1, lineEnd: 3, comType: "COM", contentFingerprint: "v1",
      }])),
    }]])),
  };
  return {
    getIndex: () => index,
    preparationRevision: 0,
    prepareInteractiveKojo: vi.fn<KojoCache["prepareInteractiveKojo"]>(async () => {}),
  };
}

describe("DevKojoPreloader", () => {
  it("prepares an explicitly clicked command outside the background command budget", async () => {
    const preloader = new DevKojoPreloader(() => [300]);
    const router = cache();
    await preloader.prepareCommand(router, state(), { kind: "ISSUE_COMMAND", actor: 0, target: 2, commandNo: 499 });
    expect(router.prepareInteractiveKojo.mock.calls[0]![1]).toEqual([
      { charaNum: 2, commandNos: [499] },
    ]);
    expect(router.prepareInteractiveKojo.mock.calls[0]![2]).toMatchObject({ commandOnly: true, retainPrepared: true });
  });

  it("prepares destination encounters without changing the master's location", async () => {
    const preloader = new DevKojoPreloader(() => [300]);
    const router = cache();
    const current = state();
    await preloader.prepareLocations(router, current, ["神社:庭"]);
    expect(router.prepareInteractiveKojo.mock.calls[0]![1]).toEqual([{ charaNum: 2, commandNos: [] }]);
    expect(current.master.location).toBe("神社:居間");
  });

  it("does not settle against a cache invalidated during foreground preparation", async () => {
    const preloader = new DevKojoPreloader(() => [300]);
    const router = cache();
    router.prepareInteractiveKojo.mockImplementation(async () => { router.preparationRevision += 1; });
    await expect(preloader.prepareCommand(router, state(), { kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 }))
      .rejects.toThrow("资源已更新");
  });
  it("prepares the current room and explicit interaction target only", async () => {
    const preloader = new DevKojoPreloader(() => [300]);
    const router = cache();
    const current = state();
    await preloader.prepare(router, current);
    expect(router.prepareInteractiveKojo.mock.calls[0]![1]).toEqual([{ charaNum: 1, commandNos: [300] }]);
    current.training = { target: 2 } as GameState["training"];
    await preloader.prepare(router, current);
    expect(router.prepareInteractiveKojo.mock.calls[1]![1])
      .toEqual([{ charaNum: 1, commandNos: [300] }, { charaNum: 2, commandNos: [300] }]);
  });

  it("does not restart preparation for time/log/UI changes with the same routes", async () => {
    const preloader = new DevKojoPreloader(() => [300]);
    const router = cache();
    const first = state();
    await preloader.prepare(router, first);
    const next = structuredClone(first);
    next.time.tickValue = 5;
    next.money = 100;
    await preloader.prepare(router, next);
    expect(router.prepareInteractiveKojo).toHaveBeenCalledTimes(1);
  });

  it("cancels the previous room and starts the new room's preparation", async () => {
    const preloader = new DevKojoPreloader(() => [300]);
    const router = cache();
    await preloader.prepare(router, state());
    const firstSignal = router.prepareInteractiveKojo.mock.calls[0]![2]!.signal!;
    const moved = state();
    moved.master.location = "神社:庭";
    await preloader.prepare(router, moved);
    expect(firstSignal.aborted).toBe(true);
    expect(router.prepareInteractiveKojo.mock.calls[1]![1]).toEqual([{ charaNum: 2, commandNos: [300] }]);
    expect(router.prepareInteractiveKojo.mock.calls[1]![2]!.signal!.aborted).toBe(false);
  });

  it("refreshes preparation when usable commands or indexed fingerprints change", async () => {
    let commands = [300];
    const preloader = new DevKojoPreloader(() => commands);
    const router = cache();
    await preloader.prepare(router, state());
    commands = [300, 301];
    await preloader.prepare(router, state());
    router.getIndex().variants[1]![0]!.commands["COM:300"]!.contentFingerprint = "v2";
    await preloader.prepare(router, state());
    expect(router.prepareInteractiveKojo).toHaveBeenCalledTimes(3);
  });

  it("cancels on teardown and allows a later preparation", async () => {
    const preloader = new DevKojoPreloader(() => [300]);
    const router = cache();
    await preloader.prepare(router, state());
    const signal = router.prepareInteractiveKojo.mock.calls[0]![2]!.signal!;
    preloader.cancel();
    expect(signal.aborted).toBe(true);
    await preloader.prepare(router, state());
    expect(router.prepareInteractiveKojo).toHaveBeenCalledTimes(2);
  });

  it("prepares again after an explicit cache invalidation", async () => {
    const preloader = new DevKojoPreloader(() => [300]);
    const router = cache();
    await preloader.prepare(router, state());
    router.preparationRevision += 1;
    await preloader.prepare(router, state());
    expect(router.prepareInteractiveKojo).toHaveBeenCalledTimes(2);
  });
});
