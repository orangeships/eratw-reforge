import { describe, expect, it } from "vitest";
import { createMemoryBlock, normalizeMemoryArchive, validateMemoryBlock, type AgentMemoryRecordV1 } from "../../../runtime/agent/memory-archive.js";

const record: AgentMemoryRecordV1 = { kind: "ai-dialogue", charaNum: 1, sourceId: "accepted:one",
  dayIndex: 1, tick: 1441, location: "神社:境内", lines: [{ speaker: "player", text: "a".repeat(2400) }, { speaker: "character", text: "b".repeat(3600) }] };

describe("immutable long-term memory contract", () => {
  it("preserves complete lines, is deterministic and detaches input arrays", () => {
    const source = structuredClone(record);
    const block = createMemoryBlock(null, source);
    source.lines[0]!.text = "changed";
    expect(block.record.lines[0]!.text).toHaveLength(2400);
    expect(block.record.lines[1]!.text).toHaveLength(3600);
    expect(createMemoryBlock(null, record)).toEqual(block);
    expect(validateMemoryBlock(JSON.parse(JSON.stringify(block)))).toEqual(block);
    const reordered = Object.fromEntries(Object.entries(record).reverse()) as unknown as AgentMemoryRecordV1;
    expect(createMemoryBlock(null, reordered)).toEqual(block);
    expect(validateMemoryBlock({ ...block, record: reordered })).toEqual(block);
  });
  it("rejects tampered content and illegal parents", () => {
    const block = createMemoryBlock(null, record);
    expect(() => validateMemoryBlock({ ...block, record: { ...record, tick: 1442 } })).toThrow("checksum");
    expect(() => createMemoryBlock("../outside", record)).toThrow();
    expect(() => createMemoryBlock(null, { ...record, charaNum: 0 })).toThrow();
  });
  it("retains only roots and cursors and refuses malformed persisted references", () => {
    const block = createMemoryBlock(null, record);
    const root = normalizeMemoryArchive({ version: 1, heads: { 1: block.id }, reflectedThrough: {}, legacyImported: true, fullText: record });
    expect(JSON.stringify(root).length).toBeLessThan(300);
    expect(Object.keys(root!)).toEqual(["version", "heads", "reflectedThrough", "legacyImported"]);
    expect(() => normalizeMemoryArchive({ ...root, heads: { 1: "bad" } })).toThrow();
    expect(normalizeMemoryArchive(undefined)).toBeUndefined();
  });
});
