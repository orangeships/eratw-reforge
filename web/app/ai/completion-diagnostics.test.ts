import { beforeEach, describe, expect, it } from "vitest";
import { recordCompletionExchanges } from "./completion-diagnostics.js";
import { useAiStore } from "./store.js";
import type { AiDebugEntry } from "./types.js";
import { evaluationRecordFromDebug } from "./s4-evaluation.js";

function seedNarrativeEntry(requestId: string): void {
  useAiStore.getState().addDebugEntry({
    requestId,
    createdAt: 1,
    feature: "narrative-director",
    status: "pending",
  } as AiDebugEntry);
}

describe("recordCompletionExchanges", () => {
  beforeEach(() => {
    useAiStore.setState({ debugEntries: [] });
  });

  it("appends multiple exchanges under the same requestId", () => {
    const requestId = "narrative:test:1";
    seedNarrativeEntry(requestId);
    const recorder = recordCompletionExchanges(requestId);
    recorder.onExchange({ prompt: "P1", response: "R1" });
    recorder.onExchange({ prompt: "P2", response: "R2" });
    const entry = useAiStore.getState().debugEntries.find((e) => e.requestId === requestId);
    expect(entry?.prompt).toBe("P1"); // prompt is the compiled request; first hop wins
    expect(entry?.response).toBe("R1\n\n--- RESPONSE ---\nR2");
  });

  it("truncates oversized prompts and responses with a marker", () => {
    const requestId = "narrative:test:2";
    seedNarrativeEntry(requestId);
    const recorder = recordCompletionExchanges(requestId);
    recorder.onExchange({ prompt: "P".repeat(20_000), response: "R".repeat(30_000) });
    const entry = useAiStore.getState().debugEntries.find((e) => e.requestId === requestId);
    expect(entry?.prompt?.length).toBeLessThan(10_000);
    expect(entry?.prompt).toContain("截断");
    expect(entry?.response?.length).toBeLessThan(18_000);
    expect(entry?.response).toContain("截断");
  });

  it("does not touch other entries and tolerates a missing entry", () => {
    const requestId = "narrative:test:3";
    seedNarrativeEntry(requestId);
    seedNarrativeEntry("other:1");
    const recorder = recordCompletionExchanges(requestId);
    recorder.onExchange({ prompt: "P", response: "R" });
    // A request whose debug entry was already rotated out must not crash.
    expect(() => recordCompletionExchanges("gone").onExchange({ prompt: "p", response: "r" })).not.toThrow();
    const other = useAiStore.getState().debugEntries.find((e) => e.requestId === "other:1");
    expect(other?.response).toBeUndefined();
  });

  // Privacy pin (2026-09-18): narrative/daytime exchanges may now carry the
  // full prompt text, so the S4 export filter that excludes prompt/response
  // must hold — otherwise recorded text leaks into persisted reports.
  it("keeps narrative exchanges out of the persisted S4 evaluation records", () => {
    const narrative: AiDebugEntry = {
      requestId: "n:1", createdAt: 1, feature: "narrative-director", status: "success",
      prompt: "SECRET PROMPT", response: "SECRET RESPONSE", error: "SECRET ERROR",
    } as AiDebugEntry;
    expect(evaluationRecordFromDebug(narrative)).toBeNull();
  });
});
