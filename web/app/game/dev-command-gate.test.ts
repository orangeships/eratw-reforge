import { describe, expect, it, vi } from "vitest";
import { DevCommandGate, localCommandTimings } from "./dev-command-gate.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";

describe("dev command gate", () => {
  it("waits before settlement and drops a duplicate click", async () => {
    const state = {} as GameState;
    let release!: () => void;
    const prepare = vi.fn(() => new Promise<void>((resolve) => { release = resolve; }));
    const apply = vi.fn();
    const busy = vi.fn();
    const gate = new DevCommandGate(busy);
    const first = gate.run(300, 1, prepare, apply, () => state);
    expect(apply).not.toHaveBeenCalled();
    await expect(gate.run(300, 1, prepare, apply, () => state)).resolves.toBe(false);
    release();
    await expect(first).resolves.toBe(true);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(busy.mock.calls).toEqual([[true], [false]]);
  });

  it("does not apply an input after load/reset replaces state", async () => {
    let state = {} as GameState;
    const apply = vi.fn();
    const gate = new DevCommandGate();
    const result = gate.run(300, 1, async () => { state = {} as GameState; }, apply, () => state);
    await expect(result).resolves.toBe(false);
    expect(apply).not.toHaveBeenCalled();
    expect(localCommandTimings()[0]!.outcome).toBe("obsolete");
  });

  it("cancels old inputs on teardown and releases the gate after failure", async () => {
    const state = {} as GameState;
    const apply = vi.fn();
    const gate = new DevCommandGate();
    await expect(gate.run(300, 1, async () => { gate.cancel(); }, apply, () => state)).resolves.toBe(false);
    expect(apply).not.toHaveBeenCalled();
    await expect(gate.run(300, 1, async () => { throw new Error("failed"); }, apply, () => state)).rejects.toThrow("failed");
    await expect(gate.run(300, 1, async () => {}, apply, () => state)).resolves.toBe(true);
  });

  it("measures the frame only after a React commit notification", async () => {
    const state = {} as GameState;
    let frame!: () => void;
    const nextFrame = vi.fn((callback: () => void) => { frame = callback; return 1; });
    const gate = new DevCommandGate(() => {}, nextFrame, vi.fn());
    await gate.run(300, 1, async () => {}, () => {}, () => state);
    expect(nextFrame).not.toHaveBeenCalled();
    gate.notifyCommit();
    expect(localCommandTimings()[0]!.commitFrameMs).toBeNull();
    frame();
    expect(localCommandTimings()[0]!.commitFrameMs).toBeGreaterThanOrEqual(0);
  });
});
