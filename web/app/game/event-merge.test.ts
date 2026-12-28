import { describe, expect, it } from "vitest";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { mergeCommandTranscript } from "./event-merge.js";

describe("H command transcript merge", () => {
  const line: ObservationEvent = { kind: "NARRATION", timestamp: 1, text: "动作完成。" };
  const status: ObservationEvent = { kind: "STATUS_MESSAGE", timestamp: 1, source: "system", text: "结算完成。" };

  it("deduplicates echoed narration across interleaved settlement events", () => {
    expect(mergeCommandTranscript([line, status], [line])).toEqual([line, status]);
  });

  it("retains identical text from distinct command instances", () => {
    const later = { ...line, timestamp: 2 };
    expect(mergeCommandTranscript([line, later, status], [later])).toEqual([line, later, status]);
  });

  it("preserves the number of authored repetitions at the same timestamp", () => {
    expect(mergeCommandTranscript([line, line, status], [line])).toEqual([line, line, status]);
  });

  it("keeps new stream text and choice-only lines", () => {
    const stream = { ...line, text: "新的实时回应。" };
    expect(mergeCommandTranscript([line], [stream])).toEqual([line, stream]);
  });
});
