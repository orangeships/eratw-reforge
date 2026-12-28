import { describe, expect, it } from "vitest";
import { createKojoVmMultiOptInRouter, createKojoVmOptInRouter, enableK59KojoVmCommandOptIn } from "./legacy-erb-executor-opt-in-router";
import type { DialogueRouter, KojoResolution } from "../../../modernization/runtime/kojo/types.js";

const resolution = (status: "resolved" | "unsupported"): KojoResolution => ({ status, lines: status === "resolved" ? [{ text: "vm", form: "PRINTFORMW", line: 1 }] : [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] });
const base: DialogueRouter = {
  collect: () => [{ text: "legacy", form: "PRINTFORMW", line: 1 }],
  collectDetailed: () => ({ ...resolution("resolved"), lines: [{ text: "legacy", form: "PRINTFORMW", line: 1 }] }),
  resolveEventKojo: () => [{ text: "legacy event", form: "PRINTFORMW", line: 1 }],
  resolveEventKojoDetailed: () => ({ ...resolution("resolved"), lines: [{ text: "legacy event", form: "PRINTFORMW", line: 1 }] }),
  resolveSpEventKojo: () => [],
  resolveEncounterKojo: () => [{ text: "legacy encounter", form: "PRINTFORMW", line: 1 }],
  resolveEncounterKojoDetailed: () => ({ ...resolution("resolved"), lines: [{ text: "legacy encounter", form: "PRINTFORMW", line: 1 }] }),
  resolveCounterKojo: () => [{ text: "legacy counter", form: "PRINTFORMW", line: 1 }],
  resolveCounterKojoDetailed: () => ({ ...resolution("resolved"), lines: [{ text: "legacy counter", form: "PRINTFORMW", line: 1 }] }),
};
const vm: DialogueRouter = { collect: () => [], collectDetailed: () => resolution("unsupported"), resolveEventKojo: () => [], resolveSpEventKojo: () => [] };

describe("KojoVM opt-in router", () => {
  it("does not fall back to legacy for an opted-in unsupported authored path", () => {
    const router = createKojoVmOptInRouter(base, vm, new Set([59]));
    expect(router.collectDetailed?.(59, 300, {} as never, {} as never)?.status).toBe("unsupported");
    expect(router.collect(59, 300, {} as never, {} as never)).toEqual([]);
    expect(router.collect(60, 300, {} as never, {} as never).map((line) => line.text)).toEqual(["legacy"]);
  });

  it("retains the base router when the K59 VM asset is unavailable", async () => {
    const router = await enableK59KojoVmCommandOptIn(base, {
      loadProgram: async () => ({ status: "unsupported", reason: "invalid shard" }),
    } as never);
    expect(router.collect(59, 300, {} as never, {} as never).map((line) => line.text)).toEqual(["legacy"]);
  });

  it("keeps an opted-in VM continuation on the VM adapter rather than legacy replay", () => {
    const vmContinuation: DialogueRouter = {
      ...vm,
      collectContinuation: () => ({
        continuationId: "kojo-vm:1",
        pending: { options: [{ label: "continue" }], values: [7], line: 4 },
        resolution: { ...resolution("resolved"), lines: [{ text: "prefix", form: "PRINTFORMW", line: 1 }] },
      }),
      resumeContinuation: (id, value) => ({
        pending: null,
        resolution: { ...resolution("resolved"), lines: [{ text: `${id}:${value}`, form: "PRINTFORMW", line: 2 }] },
      }),
    };
    const router = createKojoVmOptInRouter(base, vmContinuation, new Set([59]));
    expect(router.collectContinuation?.(59, 300, {} as never, {} as never)).toMatchObject({ continuationId: "kojo-vm:1" });
    expect(router.resumeContinuation?.("kojo-vm:1", 7).resolution.lines[0]?.text).toBe("kojo-vm:1:7");
  });

  it("routes only explicitly audited EVENT arms to VM and never falls back after VM failure", () => {
    const eventVm: DialogueRouter = {
      ...vm,
      resolveEventKojo: () => [],
      resolveEventKojoDetailed: () => resolution("unsupported"),
    };
    const router = createKojoVmMultiOptInRouter(base, new Map([[59, {
      router: eventVm,
      commandNos: new Set(),
      eventArms: new Set([1]),
    }]]));
    expect(router.resolveEventKojoDetailed?.(59, 1, {} as never, {} as never).status).toBe("unsupported");
    expect(router.resolveEventKojo(59, 1, {} as never, {} as never)).toEqual([]);
    expect(router.resolveEventKojo(59, 2, {} as never, {} as never).map((line) => line.text)).toEqual(["legacy event"]);
  });

  it("routes only an explicitly owned ENCOUNTER to VM and never falls back after VM failure", () => {
    const encounterVm: DialogueRouter = {
      ...vm,
      resolveEncounterKojo: () => [],
      resolveEncounterKojoDetailed: () => resolution("unsupported"),
    };
    const router = createKojoVmMultiOptInRouter(base, new Map([[59, {
      router: encounterVm,
      commandNos: new Set(),
      encounter: true,
    }]]));
    expect(router.resolveEncounterKojoDetailed?.(59, {} as never, {} as never).status).toBe("unsupported");
    expect(router.resolveEncounterKojo?.(59, {} as never, {} as never)).toEqual([]);
    expect(router.resolveEncounterKojo?.(60, {} as never, {} as never).map((line) => line.text)).toEqual(["legacy encounter"]);
  });

  it("binds an opted-in ENCOUNTER continuation to its VM router", () => {
    const encounterVm: DialogueRouter = {
      ...vm,
      resolveEncounterKojoContinuation: () => ({
        continuationId: "kojo-vm:encounter",
        pending: { options: [], values: [], inputMode: "string", line: 4 },
        resolution: { ...resolution("resolved"), lines: [{ text: "encounter prefix", form: "PRINTFORMW", line: 1 }] },
      }),
      resumeContinuation: (id, value) => ({
        pending: null,
        resolution: { ...resolution("resolved"), lines: [{ text: `${id}:${value}`, form: "PRINTFORMW", line: 5 }] },
      }),
    };
    const router = createKojoVmMultiOptInRouter(base, new Map([[59, {
      router: encounterVm,
      commandNos: new Set(),
      encounter: true,
    }]]));
    expect(router.resolveEncounterKojoContinuation?.(59, {} as never, {} as never)).toMatchObject({
      continuationId: "kojo-vm:encounter",
    });
    expect(router.resumeContinuation?.("kojo-vm:encounter", "Aya").resolution.lines[0]?.text).toBe("kojo-vm:encounter:Aya");
  });

  it("routes only explicitly owned COUNTER actions to VM and never falls back after VM failure", () => {
    const counterVm: DialogueRouter = {
      ...vm,
      resolveCounterKojo: () => [],
      resolveCounterKojoDetailed: () => resolution("unsupported"),
    };
    const router = createKojoVmMultiOptInRouter(base, new Map([[30, {
      router: counterVm,
      commandNos: new Set(),
      counterActions: new Set([3]),
    }]]));
    expect(router.resolveCounterKojoDetailed?.(30, 3, {} as never, {} as never).status).toBe("unsupported");
    expect(router.resolveCounterKojo?.(30, 3, {} as never, {} as never)).toEqual([]);
    expect(router.resolveCounterKojo?.(30, 4, {} as never, {} as never).map((line) => line.text)).toEqual(["legacy counter"]);
  });
});
