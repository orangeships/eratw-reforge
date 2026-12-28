import { describe, expect, it, vi } from "vitest";
import { generateDraft, type DraftTransport } from "./ai.js";
import { exampleDocument } from "./model.js";

const connection = { baseUrl: "https://example.com/v1", model: "test-model", apiKey: "" };
describe("自然语言候选草稿", () => {
  it("validates a candidate and retains author-controlled character and route settings", async () => {
    const original = exampleDocument();
    const response = { ...exampleDocument("random"), characterId: 999, variant: 1, signature: "REPLACE", title: "新的想法" };
    const complete = vi.fn<DraftTransport>().mockResolvedValue(JSON.stringify(response));
    const result = await generateDraft("写一段温柔的小互动", original, connection, new AbortController().signal, complete);
    expect(result.title).toBe("新的想法");
    expect(result.characterId).toBe(original.characterId);
    expect(result.variant).toBe(original.variant);
    expect(result.signature).toBe(original.signature);
    expect(original.title).toBe("春日的一杯茶");
    expect(complete.mock.calls[0][2]).not.toContain("GameState");
  });
  it("rejects malformed response text", async () => {
    await expect(generateDraft("想法", exampleDocument(), connection, new AbortController().signal, async () => "不是故事图")).rejects.toThrow("格式");
  });
  it("rejects unsupported code and disconnected drafts", async () => {
    const document = exampleDocument(); document.edges = [];
    await expect(generateDraft("想法", exampleDocument(), connection, new AbortController().signal, async () => JSON.stringify(document))).rejects.toThrow("不能使用");
  });
  it("discards a late result after cancellation even when transport ignores the signal", async () => {
    const controller = new AbortController();
    const transport: DraftTransport = async () => { controller.abort(); return JSON.stringify(exampleDocument()); };
    await expect(generateDraft("想法", exampleDocument(), connection, controller.signal, transport)).rejects.toMatchObject({ name: "AbortError" });
  });
  it("requires a valid connection before making a request", async () => {
    const complete = vi.fn<DraftTransport>();
    await expect(generateDraft("想法", exampleDocument(), { ...connection, baseUrl: "file:///local" }, new AbortController().signal, complete)).rejects.toThrow("服务地址");
    expect(complete).not.toHaveBeenCalled();
  });
});
