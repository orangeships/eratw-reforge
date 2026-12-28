import { describe, expect, it } from "vitest";
import { commandSegments, requestSegments } from "./ai-perf.js";
import type { CommandTimingRecord } from "./command-perf.js";

function aiRecord(overrides: Partial<CommandTimingRecord> = {}): CommandTimingRecord {
  return {
    id: 1,
    commandNo: 302,
    route: "ai",
    startedAt: 0,
    settleMs: 10,
    prepareMs: 20,
    ai: { preparationMs: 1, stateContextMs: 0.5, firstTokenMs: 100, providerMs: 150, parseMs: 0.5, providerCalls: 1 },
    totalMs: 200,
    outcome: "success",
    ...overrides,
  } as CommandTimingRecord;
}

describe("perf segment views (single request, no aggregation)", () => {
  it("breaks an AI command record into its five segments", () => {
    const segments = commandSegments(aiRecord());
    expect(segments.map((segment) => segment.label)).toEqual([
      "确定性结算+公共地文",
      "AI 准备（采样+组装）",
      "网络等待（首 token 前）",
      "网络生成（首 token 后）",
      "解析+发布",
    ]);
    expect(segments.map((segment) => segment.value)).toEqual([10, 20, 100, 50, 0.5]);
  });

  it("renders an authored command as a single appearance segment", () => {
    const segments = commandSegments(aiRecord({ route: "authored", ai: null, totalMs: 45 }));
    expect(segments).toEqual([{ label: "结算与公共地文（出现）", value: 45 }]);
  });

  it("clamps negative generation time to zero", () => {
    const segments = requestSegments({ firstTokenMs: 100, providerMs: 80, preparationMs: 2, stateContextMs: 1, parseMs: 1 });
    expect(segments.find((segment) => segment.label === "网络生成（首 token 后）")!.value).toBe(0);
    expect(segments.find((segment) => segment.label === "本地段合计（采样/检索/解析）")!.value).toBe(4);
  });

  it("treats missing timing keys as zero for request segments", () => {
    const segments = requestSegments({});
    expect(segments.every((segment) => segment.value === 0)).toBe(true);
  });
});
