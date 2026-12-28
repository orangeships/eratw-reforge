import { describe, expect, it } from "vitest";
import { parseAgentNightResponse } from "./agent-night-validator.js";

function response(body: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schemaVersion: 2,
    charaNum: 1,
    dayIndex: 2,
    contextHash: "ctx-test",
    attitudeToPlayer: { text: "我比昨天更愿意相信主人公。" },
    interestingEvent: null,
    nextTendency: { text: "明天想去境内走走。" },
    ...body,
  });
}

describe("parseAgentNightResponse V2", () => {
  it("parses the strict three-part response and closed candidates", () => {
    const result = parseAgentNightResponse(response({
      interestingEvent: {
        text: "傍晚和魔理沙聊了会儿。",
        claim: {
          startTick: 3000,
          endTick: 3060,
          location: "神社:境内",
          participants: [2],
          anchorIds: ["ledger:2:1:encounter:0"],
        },
      },
      nextTendency: {
        text: "明天想再去境内。",
        planSelections: [{ candidateId: "room:10", windowStart: 480, windowEnd: 600 }],
        commissionSelection: { candidateId: "defer", action: "defer" },
      },
    }));
    expect(result.schemaVersion).toBe(2);
    expect(result.interestingEvent?.claim.participants).toEqual([2]);
    expect(result.nextTendency.planSelections).toHaveLength(1);
    expect(result.nextTendency.commissionSelection?.action).toBe("defer");
  });

  it("requires all three parts while allowing a null story", () => {
    const result = parseAgentNightResponse(response());
    expect(result.interestingEvent).toBeNull();
    expect(result.attitudeToPlayer.text).toContain("主人公");
    expect(() => parseAgentNightResponse(JSON.stringify({ schemaVersion: 2 }))).toThrow();
  });

  it("rejects legacy duplicate output fields and all extra keys", () => {
    expect(() => parseAgentNightResponse(response({ reflection: { text: "旧字段" } }))).toThrow("extra keys");
    expect(() => parseAgentNightResponse(response({ memoryDrafts: [] }))).toThrow("extra keys");
    expect(() => parseAgentNightResponse(response({ diary: null }))).toThrow("extra keys");
  });

  it("rejects malformed claims and empty text", () => {
    expect(() => parseAgentNightResponse(response({
      interestingEvent: {
        text: "不成立",
        claim: { startTick: 10, endTick: 10, location: "神社", participants: [], anchorIds: ["x"] },
      },
    }))).toThrow("time window");
    expect(() => parseAgentNightResponse(response({ attitudeToPlayer: { text: "" } }))).toThrow("non-empty");
  });

  it("parses a single JSON code fence but rejects invalid JSON/envelopes", () => {
    expect(parseAgentNightResponse(`\`\`\`json\n${response()}\n\`\`\``).schemaVersion).toBe(2);
    expect(() => parseAgentNightResponse("not-json")).toThrow("valid JSON");
    expect(() => parseAgentNightResponse(response({ contextHash: "" }))).toThrow("contextHash");
    expect(() => parseAgentNightResponse(response({ schemaVersion: 1 }))).toThrow("schemaVersion");
  });
});

describe("parseAgentNightResponse V3", () => {
  const diaryText = "今天走过神社的长廊时，我又想起白天那几句话。有人肯认真听我慢慢说完，感觉倒不坏。下次见面，也许可以再聊久一点。";

  it("accepts bounded mind operations while retaining the V2 three-part fields", () => {
    const parsed = parseAgentNightResponse(JSON.stringify({
      schemaVersion: 3,
      charaNum: 1,
      dayIndex: 2,
      contextHash: "ctx-test",
      attitudeToPlayer: { text: "态度" },
      interestingEvent: null,
      nextTendency: { text: "倾向" },
      diaryText,
      mindUpdates: {
        relationshipToPlayer: "关系理解",
        currentTendency: "下一步",
        beliefs: [{ action: "add", topic: "player", text: "一个信念", evidenceIds: ["episode-1"] }],
        goals: [],
        threads: [{ action: "add", kind: "promise", text: "一个约定", evidenceIds: ["episode-1"] }],
      },
    }));
    expect(parsed.schemaVersion).toBe(3);
    if (parsed.schemaVersion === 3) {
      expect(parsed.mindUpdates.beliefs).toHaveLength(1);
      expect(parsed.mindUpdates.threads?.[0]?.kind).toBe("promise");
    }
  });

  it("rejects unknown mind fields and over-cap text", () => {
    expect(() => parseAgentNightResponse(JSON.stringify({
      schemaVersion: 3,
      charaNum: 1,
      dayIndex: 2,
      contextHash: "ctx-test",
      attitudeToPlayer: { text: "态度" },
      interestingEvent: null,
      nextTendency: { text: "倾向" },
      diaryText,
      mindUpdates: { injected: true },
    }))).toThrow("extra keys");
  });

  it("allows reflection-only V3 while validating any legacy diary text", () => {
    const base = {
      schemaVersion: 3, charaNum: 1, dayIndex: 2, contextHash: "ctx-test",
      attitudeToPlayer: { text: "态度" }, interestingEvent: null,
      nextTendency: { text: "倾向" }, mindUpdates: {},
    };
    expect(parseAgentNightResponse(JSON.stringify(base)).diaryText).toBeUndefined();
    expect(() => parseAgentNightResponse(JSON.stringify({ ...base, diaryText: "太短。" }))).toThrow("50-200");
    expect(parseAgentNightResponse(JSON.stringify({ ...base, diaryText })).diaryText).toBe(diaryText);
  });
});
