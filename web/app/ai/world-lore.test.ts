// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { buildInitialState } from "../state/game-state-store.js";
import { buildAiKojoCompletion, finishLocalRecall } from "./context.js";
import { prepareMemoryRecords, clearMemoryArchiveCache } from "./memory-archive.js";
import * as embedding from "./local-embedding.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import { retrieveWorldLore, type LoreEntry } from "./world-lore.js";

afterEach(() => { vi.restoreAllMocks(); clearMemoryArchiveCache(); });

describe("topic references", () => {
  it("requires the actual topic, prefers nearby lore, and separates rules and private authorship", () => {
    const speaker = { audience: "speaker", location: "神社:境内", actorId: 1 } as const;
    expect(retrieveWorldLore({ ...speaker, cue: "你吃了吗？" })).toEqual([]);
    expect(retrieveWorldLore({ ...speaker, cue: "检定" })).toEqual([]);
    expect(retrieveWorldLore({ audience: "player", cue: "怎么掷骰？" })).toMatchObject([{ kind: "rule" }]);
    const shared: LoreEntry = { id: "shared", title: "街口", kind: "lore", keys: ["风铃"], text: "有一个缺口。", audience: "public" };
    const refs: LoreEntry[] = [shared, { ...shared, id: "close", places: ["神社:"] },
      { ...shared, id: "one", audience: [1], keys: ["蓝色风铃", "风铃"] },
      { ...shared, id: "secret", audience: "director", keys: ["蓝色风铃"] },
      { ...shared, id: "", keys: ["蓝色风铃"] }, { ...shared, text: "长".repeat(201) }];
    const cue = "蓝色风铃";
    expect(retrieveWorldLore({ ...speaker, cue }, refs)).toEqual([{ id: "one", title: "街口", kind: "lore", text: "有一个缺口。" }]);
    expect(retrieveWorldLore({ ...speaker, cue, actorId: undefined }, refs)).toMatchObject([{ id: "close" }]);
    expect(retrieveWorldLore({ cue, audience: "director" }, refs).map(r => r.id)).toEqual(["secret", "shared", "close"]);
    expect(retrieveWorldLore({ cue, audience: "player" }, refs).map(r => r.id)).toEqual(["shared", "close"]);
  });
});

async function fixture() {
  const state = buildInitialState(1);
  state.sleepSession = null;
  state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  state.master.location = "神社:境内";
  state.time.dayIndex = 2;
  state.time.tickValue = 3500;
  for (const slot of Object.values(state.charas)) slot.location = "神社:庭";
  for (const id of [1, 2]) state.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
  state.charas[1]!.location = state.master.location;
  const runtime = state.agentRuntime!;
  runtime.settings.masterEnabled = true;
  runtime.memoryArchive = await prepareMemoryRecords(runtime, [{
    charaNum: 1, dayIndex: 0, tick: 100, kind: "ai-dialogue", sourceId: "private:1", sessionId: "earlier",
    lines: [{ speaker: "character", text: "我把花名册藏在石头底下了。" }], location: state.master.location,
  }]);
  vi.spyOn(embedding, "localEmbeddingStatus").mockReturnValue("ready");
  const encode = vi.spyOn(embedding.localMemoryEncoder, "encode").mockImplementation(async rows =>
    rows.map(() => Float32Array.of(1, 0)));
  const chat = () => buildAiKojoCompletion({ requestId: "test", historyEntryId: "test", target: 1,
    commandNo: 19986, beforeState: state, afterState: state, playerSemantic: "参拜的人都有谁？",
    settings: DEFAULT_AI_SETTINGS, routeStatus: "not-authored", events: [] });
  return { state, chat, encode };
}

describe("local recall in a live L1 prompt", () => {
  it("adds a semantic match once, preserving world references and the attached prompt suffix", async () => {
    const { chat, encode } = await fixture();
    const request = chat();
    expect(request.user).toContain("world_reference");
    expect(request.user).not.toContain("花名册");
    request.user += "\n备选回复";
    await finishLocalRecall(request, new AbortController().signal);
    expect(encode).toHaveBeenCalled();
    expect(request.user).toContain("花名册");
    expect(request.user.endsWith("\n备选回复")).toBe(true);
    expect(finishLocalRecall(request, new AbortController().signal)).toBeUndefined();
  });

  it("does not append a late private hit to a public scene, a cancelled turn or an obsolete branch", async () => {
    const { state, chat, encode } = await fixture();
    state.charas[2]!.location = state.master.location;
    const shared = chat();
    expect(shared.sceneSpeakers).toEqual([2]);
    expect(finishLocalRecall(shared, new AbortController().signal)).toBeUndefined();
    expect(shared.user).not.toContain("花名册");
    state.charas[2]!.location = "神社:庭";
    const ctrl = new AbortController();
    ctrl.abort();
    const aborted = chat();
    expect(finishLocalRecall(aborted, ctrl.signal)).toBeUndefined();
    expect(encode).not.toHaveBeenCalled();
    const obsolete = chat();
    const result = finishLocalRecall(obsolete, new AbortController().signal);
    state.agentRuntime!.memoryArchive = undefined;
    await result;
    expect(obsolete.user).not.toContain("花名册");
  });
});
