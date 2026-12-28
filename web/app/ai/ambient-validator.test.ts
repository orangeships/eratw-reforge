import { describe, expect, it } from "vitest";
import type { AmbientInitiativeOpportunity } from "../../../modernization/runtime/world/ambient-initiative.js";
import { parsePartialSceneAmbientResponse, parseSceneAmbientResponse } from "./ambient-validator.js";

function opportunity(
  kind: AmbientInitiativeOpportunity["kind"],
  participantIds = kind === "npc-exchange" ? [1, 2] : [1],
): AmbientInitiativeOpportunity {
  return {
    trigger: "location-idle",
    mode: kind === "address-player" || kind === "question-player"
      ? "character-dialogue"
      : "scene-interaction",
    kind,
    location: "神社:大广场",
    participantIds,
    initiatorId: 1,
    ...(participantIds[1] ? { partnerId: participantIds[1] } : {}),
    probability: 0.07,
  };
}

describe("scene ambient response validation", () => {
  it("retains speech cues in both completed stream rows and the final ambient packet", () => {
    const line = { participantId: 1, form: "speech", performance: { emotion: "轻快", beats: [["早安", "雀跃"]] }, text: "早安呀。" };
    const raw = JSON.stringify({ lines: [line] });
    expect(parsePartialSceneAmbientResponse(raw.slice(0,-2), opportunity("address-player"))).toEqual([line]);
    expect(parseSceneAmbientResponse(raw, opportunity("address-player"))).toEqual([line]);
  });
  it("accepts bounded speech and a two-NPC exchange", () => {
    expect(parseSceneAmbientResponse(JSON.stringify({
      lines: [
        { participantId: 1, form: "speech", text: "今天倒是很安静。" },
      ],
    }), opportunity("address-player"))).toHaveLength(1);
    expect(parseSceneAmbientResponse(JSON.stringify({
      lines: [
        { participantId: 1, form: "speech", text: "你也听见了吗？" },
        { participantId: 2, form: "speech", text: "只是风声吧。" },
      ],
    }), opportunity("npc-exchange"))).toHaveLength(2);
  });

  it("streams only complete, safe line objects", () => {
    const raw = '{"lines":[{"participantId":1,"form":"speech","text":"第一句。"},{"participantId":1,"form":"action","text":"尚未完成';
    expect(parsePartialSceneAmbientResponse(raw, opportunity("address-player"))).toEqual([
      { participantId: 1, form: "speech", text: "第一句。" },
    ]);
    expect(parsePartialSceneAmbientResponse(
      '{"lines":[{"participantId":1,"form":"action","text":"不应显示"}]}',
      opportunity("address-player"),
    )).toEqual([]);
    expect(parsePartialSceneAmbientResponse(
      '{"lines":[{"participantId":1,"form":"speech","text":"只有一方"}]}',
      opportunity("npc-exchange"),
    )).toEqual([]);
  });

  it("enforces interaction-specific participant and form structure", () => {
    expect(() => parseSceneAmbientResponse(JSON.stringify({
      lines: [{ participantId: 1, form: "action", text: "她把袖口轻轻理平。" }],
    }), opportunity("address-player"))).toThrow(/speech lines only/);
    expect(() => parseSceneAmbientResponse(JSON.stringify({
      lines: [
        { participantId: 1, form: "speech", text: "我在这里。" },
        { participantId: 2, form: "speech", text: "我也是。" },
      ],
    }), opportunity("address-player", [1, 2]))).toThrow(/one participant/);
    expect(() => parseSceneAmbientResponse(JSON.stringify({
      lines: [{ participantId: 1, form: "action", text: "她抬起头。" }],
    }), opportunity("event-echo"))).toThrow(/speech lines only/);
    expect(() => parseSceneAmbientResponse(JSON.stringify({
      lines: [{ participantId: 1, form: "speech", text: "只有我说话。" }],
    }), opportunity("npc-exchange"))).toThrow(/both participants/);
    expect(() => parseSceneAmbientResponse(JSON.stringify({
      lines: [{ participantId: 1, form: "speech", text: "这不是问题。" }],
    }), opportunity("question-player"))).toThrow(/question/);
    expect(() => parseSceneAmbientResponse(JSON.stringify({
      lines: [{ participantId: 99, form: "speech", text: "越界。" }],
    }), opportunity("address-player"))).toThrow(/out-of-scope/);
  });

  it("rejects player ghostwriting, rule consequences, metadata, long and excessive output", () => {
    for (const text of [
      "主角：好啊。",
      "她答应约会，随后离开了这里。",
      "作为AI，我会补一段。",
    ]) {
      expect(() => parseSceneAmbientResponse(JSON.stringify({
        lines: [{ participantId: 1, form: "speech", text }],
      }), opportunity("address-player"))).toThrow();
    }
    expect(() => parseSceneAmbientResponse(JSON.stringify({
      lines: [{ participantId: 1, form: "speech", text: "长".repeat(181) }],
    }), opportunity("address-player"))).toThrow(/1-50/);
    expect(() => parseSceneAmbientResponse(JSON.stringify({
      lines: Array.from({ length: 7 }, () => ({ participantId: 1, form: "speech", text: "多。" })),
    }), opportunity("address-player"))).toThrow(/1-3/);
  });

  it("enforces the total bubble and scene exchange length in both final and streamed replies", () => {
    for (const [kind, limit] of [["address-player", 50], ["npc-exchange", 120]] as const) {
      const selected = opportunity(kind);
      const content = (length: number) => JSON.stringify({ lines: [
        { participantId: 1, form: "speech", text: "字".repeat(25) },
        { participantId: kind === "npc-exchange" ? 2 : 1, form: "speech", text: "字".repeat(length - 25) },
      ] });
      expect(parseSceneAmbientResponse(content(limit), selected)).toHaveLength(2);
      expect(parsePartialSceneAmbientResponse(content(limit), selected)).toHaveLength(2);
      expect(() => parseSceneAmbientResponse(content(limit + 1), selected)).toThrow(/total characters/);
      expect(parsePartialSceneAmbientResponse(content(limit + 1), selected)).toEqual([]);
    }
  });
});
