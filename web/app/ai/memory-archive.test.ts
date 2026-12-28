import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentRuntimeState } from "../../../modernization/runtime/agent/init.js";
import type { AgentMemoryRecordV1 } from "../../../modernization/runtime/agent/memory-archive.js";
import { worldMemoryRecord } from "../../../modernization/runtime/agent/world-memory.js";
import { type AcceptedExperience } from "../../../modernization/runtime/experience.js";
import { archivedCharacterBlocks, clearMemoryArchiveCache, exportMemoryBlocks, hydrateMemoryArchive,
  pendingArchivedDialogues, prepareMemoryRecords, preparePendingWorldMemory, retrieveCharacterMemories,
  warmCharacterMemoryVectors } from "./memory-archive.js";
import type { LocalMemoryEncoder } from "./memory-recall.js";
import { exportSaveDocument, importSaveDocument, loadState, saveState } from "../ipc/tauri-bridge.js";
import * as storage from "../ipc/memory-archive-storage.js";

const record = (id: string, charaNum = 1): AgentMemoryRecordV1 => ({ kind: "ai-dialogue", charaNum,
  sourceId: id, sessionId: id, dayIndex: 1, tick: 1441, location: "神社:境内",
  lines: [{ speaker: "player", text: "约定" }, { speaker: "character", text: "原文".repeat(1200) + `：${id}` }] });

const evidence = (id: string, tick: number, summary: string, status: "made" | "completed" | "failed" | "cancelled" = "made"): AcceptedExperience => ({
  id, schemaVersion: 1, factClass: "runtime-hard", kind: "commitment-event", startTick: tick, endTick: tick,
  actorIds: [0, 1], participantIds: [0, 1], locationIds: ["神社:境内"],
  visibility: { participantIds: [0, 1], witnessIds: [], public: false },
  sourceIds: [id], contextHash: "meeting:1:test", payload: { summary, commitmentId: "meeting:1:test", status },
});

beforeEach(() => { clearMemoryArchiveCache(); vi.restoreAllMocks(); });

const spoken = (id: string, text: string, actor = 1): AgentMemoryRecordV1 => ({
  ...record(id, actor), lines: [{ speaker: "character", text }],
});

describe("hybrid original recall", () => {
  it("recognizes a rephrased event, with no false hit on the same weather, unrelated loans or a meeting plan", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [
      spoken("umbrella", "这把油纸伞你先拿去，改天再还我。"),
      spoken("books", "下雨那天，我借给你一本书。"),
      spoken("weather", "下雨那天，伞面被吹翻了。"),
      spoken("missed", "在桥头从清晨等到天黑，你也没来。"),
      spoken("plan", "等下在桥头见。"),
      spoken("bird", "桥头的鸽子飞了。"),
      { ...spoken("private", "我记得那天借伞。"), kind: "legacy-reflection" },
    ]);
    expect(retrieveCharacterMemories(runtime, 1, "你还记得下雨那天借伞的事吗？")).toMatchObject([
      { sourceId: "umbrella", text: "角色：这把油纸伞你先拿去，改天再还我。" },
    ]);
    expect(retrieveCharacterMemories(runtime, 1, "上次我爽约了")).toMatchObject([
      { sourceId: "missed", text: "角色：在桥头从清晨等到天黑，你也没来。" },
    ]);
    expect(retrieveCharacterMemories(runtime, 1, "又放我鸽子？").map(m => m.sourceId)).toEqual(["missed"]);
    expect(retrieveCharacterMemories(runtime, 1, "爽约", 3, { excludeSessionIds: new Set(["missed"]) })).toEqual([]);
  });

  it("returns the original passage, even at the end of a long synonym-only match", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [
      spoken("old", "……".repeat(500) + "。别再让我白等了！"),
    ]);
    expect(retrieveCharacterMemories(runtime, 1, "爽约")[0]?.text).toBe("角色：别再让我白等了！");
  });

  it("fuses warmed paraphrases with literal matches without handing reflections, other owners or excluded sessions to the encoder", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [
      spoken("literal", "晚霞。"),
      spoken("both", "晚霞染红了云。"),
      spoken("semantic", "日落时天边烧成一片。"),
      spoken("muted", "排除的会话。"),
      spoken("other", "旁人的话。", 2),
      { ...spoken("reflection", "内心猜测。"), kind: "nightly-reflection" },
      { ...spoken("later", "未来的话。"), tick: 4999 },
    ]);
    const encode = vi.fn(async (texts: readonly string[], kind?: "query" | "document") => texts.map(text =>
      kind === "query" || text.includes("日落") ? [1, 0] : text.includes("染红") ? [4, 1] : [0, 1]));
    const encoder = { modelId: "test", encode };
    const scope = { encoder, dayIndex: 1, tick: 1500, excludeSessionIds: new Set(["muted"]) };
    const unread = pendingArchivedDialogues(runtime, 1, 1);
    const recall = () => retrieveCharacterMemories(runtime, 1, "晚霞", 3, scope);
    expect(recall().map(row => row.sourceId)).not.toContain("semantic");
    expect(encode).not.toHaveBeenCalled();
    await Promise.all(Array.from({ length: 3 }, () => warmCharacterMemoryVectors(runtime, 1, "晚霞", encoder, scope)));
    await warmCharacterMemoryVectors(runtime, 1, "晚霞", encoder, scope);
    expect(encode).toHaveBeenCalledTimes(2);
    expect(encode).toHaveBeenNthCalledWith(1, ["晚霞"], "query");
    expect(encode.mock.calls[1]![0].slice().sort()).toEqual(["角色：晚霞。", "角色：晚霞染红了云。", "角色：日落时天边烧成一片。"].sort());
    expect(recall()[0]?.sourceId).toBe("both");
    expect(recall()).toContainEqual(expect.objectContaining({ sourceId: "semantic", text: "角色：日落时天边烧成一片。" }));
    expect(retrieveCharacterMemories(runtime, 1, "晚霞", 3, { ...scope, encoder: undefined })
      .map(row => row.sourceId)).not.toContain("semantic");
    expect(retrieveCharacterMemories(runtime, 1, "晚霞", 3, { ...scope, tick: 1440 })).toEqual([]);
    expect(retrieveCharacterMemories(runtime, 1, "晚霞", 3, { ...scope, excludeSourceIds: new Set(["semantic"]) })
      .map(row => row.sourceId)).not.toContain("semantic");
    expect(retrieveCharacterMemories(runtime, 2, "晚霞", 3, scope)).toEqual([]);
    expect(retrieveCharacterMemories(runtime, 1, "你还记得吗？", 3, scope)).toEqual([]);
    expect(pendingArchivedDialogues(runtime, 1, 1)).toEqual(unread);
    expect(runtime.memoryArchive.reflectedThrough).toEqual({});
  });

  it("ignores a future branch, aborted warmups and invalid or missing local embeddings", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [spoken("old", "纸鹤。")]);
    const old = structuredClone(runtime);
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [spoken("future", "日落时天边烧成一片。")]);
    const encoder: LocalMemoryEncoder = { modelId: "scope", encode: vi.fn(async (texts: readonly string[]) =>
      texts.map(text => text.includes("纸鹤") ? [0, 1] : [1, 0])) };
    const controller = new AbortController();
    controller.abort();
    await warmCharacterMemoryVectors(runtime, 1, "晚霞", encoder, { signal: controller.signal });
    expect(encoder.encode).not.toHaveBeenCalled();
    await warmCharacterMemoryVectors(runtime, 1, "晚霞", encoder);
    expect(retrieveCharacterMemories(runtime, 1, "晚霞", 3, { encoder })[0]?.sourceId).toBe("future");
    expect(retrieveCharacterMemories(old, 1, "晚霞", 3, { encoder })).toEqual([]);
    for (const response of [null, [], [[0, 0]], [[NaN, 0]], new Error("not installed")]) {
      const broken: LocalMemoryEncoder = { modelId: "bad", encode: async () => {
        if (response instanceof Error) throw response;
        return response;
      } };
      await warmCharacterMemoryVectors(old, 1, "晚霞", broken);
      expect(retrieveCharacterMemories(old, 1, "晚霞", 3, { encoder: broken })).toEqual([]);
      expect(retrieveCharacterMemories(old, 1, "纸鹤", 3, { encoder: broken })[0]?.sourceId).toBe("old");
    }
  });

  it("also indexes visible queued evidence and returns the dated outcome without giving it to Night", async () => {
    const runtime = createAgentRuntimeState();
    runtime.pendingWorldEvidence = [
      evidence("loan", 100, "日落前先把雨具拿去。"),
      evidence("returned", 150, "已经当面交还。", "completed"),
    ];
    const encoder: LocalMemoryEncoder = { modelId: "world", encode: vi.fn(async (texts: readonly string[]) =>
      texts.map(text => text.includes("当面") ? [0, 1] : [1, 0])) };
    await warmCharacterMemoryVectors(runtime, 1, "黄昏", encoder, { includeWorldEvidence: false });
    await warmCharacterMemoryVectors(runtime, 2, "黄昏", encoder);
    expect(encoder.encode).not.toHaveBeenCalled();
    await warmCharacterMemoryVectors(runtime, 1, "黄昏", encoder);
    expect(retrieveCharacterMemories(runtime, 1, "黄昏", 3, { encoder })[0]?.followUp?.tick).toBe(150);
    expect(retrieveCharacterMemories(runtime, 1, "黄昏", 3, { encoder, tick: 120 })[0]?.followUp).toBeUndefined();
    expect(retrieveCharacterMemories(runtime, 1, "黄昏", 3, { encoder, includeWorldEvidence: false })).toEqual([]);
    expect(pendingArchivedDialogues(runtime, 1, 1)).toEqual([]);
  });

  it("keeps greetings and coincidental time phrases out, even when a vector is available", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [
      spoken("sick", "昨天下午我一直躺着。"),
      spoken("garden", "院子里的花开了。"),
    ]);
    const encode = vi.fn(async (texts: readonly string[], kind?: "query" | "document") => texts.map(text => {
      if (kind === "query") return text.includes("起风") && !text.includes("昨天") ? [0, -1] : [1, 0];
      return text.includes("躺着") ? [1, 0] : [0, 1];
    }));
    const encoder = { modelId: "time", encode };
    for (const cue of ["晚安", "你好呀", "早上好", "昨天下午起风了吗？"]) {
      await warmCharacterMemoryVectors(runtime, 1, cue, encoder);
      expect(retrieveCharacterMemories(runtime, 1, cue, 3, { encoder })).toEqual([]);
    }
    expect(encode).toHaveBeenCalledWith(["起风了吗？"], "query");
  });

  it("requires an unambiguous lead over another visible candidate for weak vector-only matches", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [spoken("a", "红叶"), spoken("b", "绿树")]);
    const encoder: LocalMemoryEncoder = {
      modelId: "weak", encode: async (texts, kind) => texts.map(text => {
        if (kind === "query") return [1, 0];
        const score = text.includes("红叶") ? .47 : .31;
        return [score, Math.sqrt(1 - score * score)];
      }),
    };
    await warmCharacterMemoryVectors(runtime, 1, "秋色", encoder);
    expect(retrieveCharacterMemories(runtime, 1, "秋色", 3, { encoder })[0]?.sourceId).toBe("a");
    expect(retrieveCharacterMemories(runtime, 1, "秋色", 3, { encoder, excludeSourceIds: new Set(["b"]) })).toEqual([]);
  });

  it("warms at most the requested foreground batch and reuses prior vectors on the next turn", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, Array.from({ length: 7 }, (_, i) => spoken("n" + i, "纸鹤" + i)));
    const encode = vi.fn(async (texts: readonly string[], _kind?: "query" | "document") => texts.map(() => [1, 0]));
    const encoder = { modelId: "bounded", encode };
    for (let i = 0; i < 3; i++) await warmCharacterMemoryVectors(runtime, 1, "暮色", encoder, { documentBatch: 4 });
    expect(encode.mock.calls.map(([texts, kind]) => [kind, texts.length])).toEqual([
      ["query", 1], ["document", 4], ["document", 3],
    ]);
  });

  it("retains hearsay and a later cancelled appointment as such across aliases, owners and save time", async () => {
    const runtime = createAgentRuntimeState();
    const report: AcceptedExperience = {
      id: "news:2", schemaVersion: 1, kind: "reported-observation", factClass: "runtime-hard",
      actorIds: [1], participantIds: [1, 2], visibility: { participantIds: [1, 2], witnessIds: [], public: false },
      startTick: 350, endTick: 350, locationIds: ["神社:境内"], sourceIds: ["source:2"], contextHash: "news",
      payload: { version: 1, originId: "news", rootSliceId: "original", parentId: "original", originTick: 330,
        tellerId: 1, recipientId: 2, viaIds: [1], hop: 1, subjectIds: [0],
        reportedContent: "主人公捕虫时一无所获。", summary: "甲转告乙，主人公捕虫时一无所获。" },
    };
    runtime.pendingWorldEvidence = [report, evidence("made", 200, "约好借给你油纸伞。")];
    runtime.memoryArchive = await preparePendingWorldMemory(runtime);
    runtime.pendingWorldEvidence = [evidence("called-off", 400, "临时有事，改天再说。", "cancelled")];
    expect(retrieveCharacterMemories(runtime, 2, "捉虫")[0]?.text).toBe("从他人处听说：甲转告乙，主人公捕虫时一无所获。");
    expect(retrieveCharacterMemories(runtime, 1, "捉虫")[0]?.text).toContain("曾向他人转述");
    expect(retrieveCharacterMemories(runtime, 3, "捉虫")).toEqual([]);
    expect(retrieveCharacterMemories(runtime, 1, "借伞")[0]?.followUp?.text).toContain("约定已取消");
    expect(retrieveCharacterMemories(runtime, 1, "借伞", 3, { tick: 299 })[0]?.followUp).toBeUndefined();
  });
});

describe("long-term memory persistence and retrieval", () => {
  it("archives only the explicitly visible owner, retains evidence on a failed write, and recalls the latest settlement", async () => {
    const runtime = createAgentRuntimeState();
    const promised = evidence("appointment:10:made", 240, "答应次日到桥边归还蓝色提灯。");
    const completed = evidence("appointment:20:completed", 1700, "已经当面交还约好的东西。", "completed");
    runtime.pendingWorldEvidence = [promised];
    expect(retrieveCharacterMemories(runtime, 1, "蓝色提灯")[0]).toMatchObject({
      sourceId: "world-evidence:appointment:10:made", text: "当时确认的约定：答应次日到桥边归还蓝色提灯。",
    });
    expect(retrieveCharacterMemories(runtime, 2, "蓝色提灯")).toEqual([]);
    expect(retrieveCharacterMemories(runtime, 1, "蓝色提灯", 3, { includeWorldEvidence: false })).toEqual([]);
    expect(worldMemoryRecord(promised, 2)).toBeUndefined();
    vi.spyOn(storage, "persistMemoryBlock").mockRejectedValueOnce(new Error("disk full"));
    await expect(preparePendingWorldMemory(runtime)).rejects.toThrow("disk full");
    expect(runtime.memoryArchive).toBeUndefined();
    expect(runtime.pendingWorldEvidence).toEqual([promised]);
    runtime.memoryArchive = await preparePendingWorldMemory(runtime);
    runtime.pendingWorldEvidence = [];
    const old = structuredClone(runtime);
    runtime.pendingWorldEvidence = [completed];
    expect(retrieveCharacterMemories(runtime, 1, "蓝色提灯")[0]?.followUp).toMatchObject({
      sourceId: "world-evidence:appointment:20:completed", tick: 1700, text: "约定已兑现：已经当面交还约好的东西。",
    });
    expect(retrieveCharacterMemories(runtime, 1, "蓝色提灯", 3, { tick: 1000 })[0]?.followUp).toBeUndefined();
    expect(retrieveCharacterMemories(old, 1, "蓝色提灯")[0]?.followUp).toBeUndefined();
    runtime.memoryArchive = await preparePendingWorldMemory(runtime);
    runtime.pendingWorldEvidence = [];
    const source = { agentRuntime: runtime, aiPresentationActive: true };
    const portable = await exportSaveDocument(source);
    expect(portable.state).not.toHaveProperty("aiPresentationActive");
    expect(source.aiPresentationActive).toBe(true);
    expect(portable.memoryBlocks).toHaveLength(2);
    clearMemoryArchiveCache();
    await importSaveDocument("world-evidence-archive", 1, portable);
    const loaded = await loadState("world-evidence-archive", 1) as { agentRuntime: typeof runtime };
    expect(retrieveCharacterMemories(loaded.agentRuntime, 1, "蓝色提灯")[0]?.followUp?.tick).toBe(1700);
    expect(retrieveCharacterMemories(loaded.agentRuntime, 2, "蓝色提灯")).toEqual([]);
    expect(pendingArchivedDialogues(loaded.agentRuntime, 1, 3)).toEqual([]);
  });

  it("rejects an archived evidence record with a forged owner or quoted claim", async () => {
    const original = worldMemoryRecord(evidence("owner:check", 500, "归还紫色提灯。"), 1)!;
    const runtime = createAgentRuntimeState();
    await expect(prepareMemoryRecords(runtime, [{ ...original, charaNum: 2 }])).rejects.toThrow("Invalid agent memory record");
    await expect(prepareMemoryRecords(runtime, [{ ...original, lines: [{ speaker: "character", text: "凭空交付了钥匙。" }] }])).rejects.toThrow("Invalid agent memory record");
  });
  it("keeps more than twelve complete dialogues outside hot state and processes oldest unread first", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, Array.from({ length: 20 }, (_, i) => record(`retained:${i}`)));
    const list = archivedCharacterBlocks(runtime, 1);
    expect(list).toHaveLength(20);
    expect(list[0]!.record.lines[1]!.text).toContain("retained:0");
    expect(list[0]!.record.lines[1]!.text.length).toBeGreaterThan(1200);
    expect(JSON.stringify(runtime)).not.toContain("原文");
    expect(pendingArchivedDialogues(runtime, 1, 1).map(b => b.record.sourceId)).toEqual(Array.from({ length: 12 }, (_, i) => `retained:${i}`));
    runtime.memoryArchive.reflectedThrough[1] = list[11]!.id;
    expect(pendingArchivedDialogues(runtime, 1, 1)).toHaveLength(8);
    expect(archivedCharacterBlocks(runtime, 1)).toHaveLength(20);
  });

  it("does not publish a root on write failure or accept changed content for an existing source", async () => {
    const runtime = createAgentRuntimeState();
    vi.spyOn(storage, "persistMemoryBlock").mockRejectedValueOnce(new Error("disk full"));
    await expect(prepareMemoryRecords(runtime, [record("failed:one")])).rejects.toThrow("disk full");
    expect(runtime.memoryArchive).toBeUndefined();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [record("idempotent:one")]);
    const first = structuredClone(runtime.memoryArchive);
    expect(await prepareMemoryRecords(runtime, [record("idempotent:one")])).toEqual(first);
    await expect(prepareMemoryRecords(runtime, [{ ...record("idempotent:one"), location: "different" }])).rejects.toThrow("different content");
  });

  it("reads only the current character and save prefix, even when future blocks are cached", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [record("past:one")]);
    const old = structuredClone(runtime);
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [record("future:two"), record("private:other", 2)]);
    expect(archivedCharacterBlocks(old, 1).map(b => b.record.sourceId)).toEqual(["past:one"]);
    expect(retrieveCharacterMemories(old, 2)).toEqual([]);
    const fork = structuredClone(old);
    fork.memoryArchive = await prepareMemoryRecords(fork, [record("alternate:two")]);
    expect(archivedCharacterBlocks(fork, 1).map(b => b.record.sourceId)).toEqual(["past:one", "alternate:two"]);
    expect(exportMemoryBlocks(fork).some(b => b.record.sourceId === "future:two")).toBe(false);
  });

  it("hydrates originals after cache loss, saves independent slots and exports a portable attachment", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [record("portable:old")]);
    const old = { agentRuntime: structuredClone(runtime) };
    await saveState("archive-portable-world", 1, old);
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [record("portable:future")]);
    await saveState("archive-portable-world", 2, { agentRuntime: runtime });
    clearMemoryArchiveCache();
    const loaded = await loadState("archive-portable-world", 1) as typeof old;
    expect(archivedCharacterBlocks(loaded.agentRuntime, 1)).toHaveLength(1);
    const exported = await exportSaveDocument(loaded);
    expect(exported.memoryBlocks).toHaveLength(1);
    await expect(importSaveDocument("archive-incomplete-world", 1, { ...exported, memoryBlocks: [] })).rejects.toThrow("Incomplete");
    clearMemoryArchiveCache();
    await importSaveDocument("archive-imported-world", 3, JSON.parse(JSON.stringify(exported)));
    const imported = await loadState("archive-imported-world", 3) as typeof old;
    expect(archivedCharacterBlocks(imported.agentRuntime, 1)[0]!.record.lines).toEqual(record("portable:old").lines);
    await saveState("archive-portable-world", 1, { reset: true });
    expect(await loadState("archive-portable-world", 1)).toEqual({ reset: true });
  });

  it("refuses missing blocks, foreign owners and cursors from another timeline", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [record("cursor:old")]);
    const old = structuredClone(runtime.memoryArchive);
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [record("cursor:future")]);
    await expect(hydrateMemoryArchive({ ...old, reflectedThrough: { 1: runtime.memoryArchive.heads[1] } })).rejects.toThrow("outside");
    await expect(hydrateMemoryArchive({ ...old, heads: { 2: old.heads[1] } })).rejects.toThrow("owner");
    await expect(hydrateMemoryArchive({ ...old, heads: { 1: "f".repeat(32) } })).rejects.toThrow("Missing");
  });

  it("finds an old topic inside a long original without promoting it into a current fact", async () => {
    const runtime = createAgentRuntimeState();
    const early = record("retrieval:old");
    early.lines[1]!.text += "暗号是青色纸鹤。";
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [early, record("retrieval:new")]);
    const matches = retrieveCharacterMemories(runtime, 1, "纸鹤暗号", 1);
    expect(matches[0]!.sourceId).toBe("retrieval:old");
    expect(matches[0]!.text).toContain("青色纸鹤");
    expect(matches[0]!.text.length).toBeLessThanOrEqual(480);
  });

  it("returns relevant spoken history only, with no unrelated or reflective filler", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [
      { ...record("past:origami"), lines: [{ speaker: "character", text: "我没有把青色纸鹤交给任何人。" }] },
      { ...record("private:reflection"), kind: "nightly-reflection", lines: [{ speaker: "character", text: "青色纸鹤是我未说出口的想法。" }] },
      { ...record("other:owner", 2), lines: [{ speaker: "character", text: "青色纸鹤藏在竹林。" }] },
      { ...record("recent:hello"), lines: [{ speaker: "character", text: "今天你好啊。" }] },
    ]);
    const recall = (cue: string) => retrieveCharacterMemories(runtime, 1, cue);
    expect(recall("你还记得纸鹤吗？")).toMatchObject([{
      sourceId: "past:origami", dayIndex: 1, tick: 1441, text: "角色：我没有把青色纸鹤交给任何人。",
    }]);
    expect(recall("陌生密室的账册")).toEqual([]);
    expect(recall("你还记得吗？")).toEqual([]);
    expect(recall("")).toEqual([]);
  });

  it("rechecks branches, chronology, current conversations and source grouping on an indexed query", async () => {
    const runtime = createAgentRuntimeState();
    const dialogue = (sourceId: string, sessionId: string, dayIndex: number, tick: number, text: string): AgentMemoryRecordV1 => ({
      ...record(sourceId), sessionId, dayIndex, tick, lines: [{ speaker: "character", text }],
    });
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [
      dialogue("past", "talk:old", 0, 300, "宝箱的钥匙仍没有找到。"),
      dialogue("choice", "talk:old", 0, 310, "宝箱的钥匙还需要问人。"),
    ]);
    const old = structuredClone(runtime);
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [
      dialogue("later", "talk:future", 1, 1500, "宝箱的钥匙已经交还。"),
      dialogue("now", "talk:now", 0, 350, "宝箱的钥匙可能在架子上。"),
    ]);
    expect(retrieveCharacterMemories(runtime, 1, "宝箱钥匙", 3, {
      dayIndex: 0, tick: 340, excludeSessionIds: new Set(["talk:now"]),
    }).map(memory => memory.sourceId)).toEqual(["choice"]);
    expect(retrieveCharacterMemories(old, 1, "宝箱钥匙").map(memory => memory.sourceId)).toEqual(["choice"]);
    expect(retrieveCharacterMemories(runtime, 1, "宝箱钥匙", 3, {
      dayIndex: 1, tick: 1600, excludeSessionIds: new Set(["talk:old", "talk:now"]),
    }).map(memory => memory.sourceId)).toEqual(["later"]);
    const fork = structuredClone(old);
    fork.memoryArchive = await prepareMemoryRecords(fork, [dialogue("fork", "alternate", 1, 1500, "宝箱的钥匙借给了朋友。")]);
    expect(retrieveCharacterMemories(fork, 1, "宝箱钥匙").map(memory => memory.sourceId)).not.toContain("later");
    expect(retrieveCharacterMemories(runtime, 1, "宝箱钥匙").map(memory => memory.sourceId)).not.toContain("fork");
  });

  it("does not block ordinary recall when the archive cache is missing", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [record("cold")]);
    clearMemoryArchiveCache();
    expect(retrieveCharacterMemories(runtime, 1, "约定")).toEqual([]);
    await hydrateMemoryArchive(runtime.memoryArchive);
    expect(retrieveCharacterMemories(runtime, 1, "约定")[0]?.sourceId).toBe("cold");
  });

  it("retains a simulated year while the hot state remains independent of transcript size", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, Array.from({ length: 365 }, (_, day) => ({
      ...record(`year:${day}`), dayIndex: day, tick: day * 1440 + 420,
      lines: [{ speaker: "character" as const, text: day === 0 ? "陈年约定仍然记得。" : `第${day + 1}天正常问候。` }],
    })));
    expect(JSON.stringify(structuredClone(runtime)).length).toBeLessThan(1000);
    clearMemoryArchiveCache();
    await hydrateMemoryArchive(runtime.memoryArchive);
    expect(archivedCharacterBlocks(runtime, 1)).toHaveLength(365);
    expect(retrieveCharacterMemories(runtime, 1, "陈年约定", 1)[0]!.sourceId).toBe("year:0");
  });

  it("keeps rare old details and recent hits for a frequently discussed topic", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, Array.from({ length: 530 }, (_, day) => ({
      ...record(`cooking:${day}`), dayIndex: day, tick: day * 1440 + 480,
      lines: [{ speaker: "character" as const, text: day === 0 ? "料理时用了八角香料。" : `第${day}天一起做了料理。` }],
    })));
    expect(retrieveCharacterMemories(runtime, 1, "料理", 1)[0]?.sourceId).toBe("cooking:529");
    expect(retrieveCharacterMemories(runtime, 1, "八角香料料理", 1)[0]?.sourceId).toBe("cooking:0");
  });
});
