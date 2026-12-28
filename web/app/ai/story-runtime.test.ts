import { describe, expect, it, vi } from "vitest";
import { buildStoryProgram, buildTanabataFixture, compileNarrativeArcEvolutionRequest, compileNarrativeSnapshot, createFreeStoryArcFixture, selectDueNarrativeArc, compileStoryOpportunity } from "../../../modernization/runtime/story/index.js";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/game-state.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import {
  buildStoryExpressionCompletion,
  buildStoryAutonomousChoiceCompletion,
  buildStorySelectionCompletion,
  buildNarrativeSituationsCompletion,
  buildNarrativeOpeningCompletion,
  buildStoryGraphCompletion,
  parseNarrativeSituationsResponse,
  parseNarrativeOpeningResponse,
  parseStoryGraphResponse,
  parseStorySelectionResponse,
  parseStoryExpressionResponse,
  parseStoryAutonomousChoiceResponse,
  requestStoryExpression,
  requestStorySelection,
  requestNarrativeSituations,
  requestNarrativeOpening,
  requestNarrativeContinuation,
  buildNarrativeArcEvolutionCompletion,
  parseNarrativeArcEvolutionResponse,
  requestNarrativeArcEvolution,
  requestStoryAutonomousChoice,
  L3_NARRATIVE_LIMITS,
} from "./story-runtime.js";

function state(): GameState {
  return {
    time: { tickValue: 600, dayIndex: 2, hourOfDay: 10 },
    master: { charaNum: 0, callName: "主人公", location: "神社:居间", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, callName: "灵梦", location: "神社:居间", state: emptyCharaSlotState() } },
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("story AI routes", () => {
  it("offers the kitchen from storage without a move grant, pins promises and drops misplaced cooking", async () => {
    const s = state();
    s.master.location = s.charas[1]!.location = "神社:倉庫";
    const context = compileNarrativeSnapshot(s, [], [0, 1]);
    const settings = DEFAULT_AI_SETTINGS;
    const prompt = buildNarrativeSituationsCompletion(context, settings, "free");
    expect(prompt.system).toContain("非对抗");
    expect(prompt.system).toContain("来回互动");
    const runtime = JSON.parse(prompt.user).runtime;
    expect(runtime.legalLocations.map((r: { locationId: string }) => r.locationId)).toContain("神社:厨房");
    expect(runtime.legalLocations.find((r: { locationId: string }) => r.locationId === "神社:厨房").uses).toContain("可用灶烹饪");
    expect(runtime.legalLocations.find((r: { locationId: string }) => r.locationId === "神社:倉庫").uses).not.toContain("可用灶烹饪");
    expect(runtime.legalLocations.map((r: { locationId: string }) => r.locationId)).not.toContain("神社:霊夢私室");
    expect(runtime.capabilities).toEqual([]);
    const pinned = buildNarrativeSituationsCompletion(context, settings, "free", undefined, { promisedLocationIds: ["神社:倉庫"] });
    expect(JSON.parse(pinned.user).runtime.legalLocations).toHaveLength(1);
    const meal = { id: "meal", premise: "两人正在蒸糕", characters: [{ characterId: 1, wants: "试试新花样" }],
      tension: "想给朋友惊喜", meetingPoint: "蒸笼升起白气", participantIds: [0, 1], locationIds: ["神社:倉庫"] };
    const kitchen = { ...meal, id: "kitchen", locationIds: ["神社:厨房"] };
    const provider = { complete: async () => JSON.stringify({ version: 1, contextHash: context.snapshot.contextHash, situations: [meal, kitchen] }) };
    expect(await requestNarrativeSituations(context, settings, new AbortController().signal, "free", provider)).toEqual([kitchen]);
  });
  it("accepts eight-person candidate and graph responses using the same cast bound", () => {
    const s = state();
    s.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10, season: 2, date: 7 };
    s.master.location = '神社:境内';
    for (let id = 1; id <= 7; id++) s.charas[id] = { charaNum: id, callName: `参与者${id}`, location: s.master.location, state: emptyCharaSlotState() };
    const fixture = buildTanabataFixture(s)!;
    const ids = [0,1,2,3,4,5,6,7];
    const situation = { id: 'gather', premise: '大家准备看星空', characters: ids.slice(1).map(characterId => ({ characterId, wants: '商量安排' })),
      tension: '时间尚未决定', meetingPoint: '境内相遇', participantIds: ids, locationIds: [s.master.location] };
    expect(parseNarrativeSituationsResponse(JSON.stringify({ version: 1, contextHash: fixture.context.snapshot.contextHash, situations: [situation] }), fixture.context).situations[0]?.participantIds).toEqual(ids);
    expect(parseStoryGraphResponse(JSON.stringify(fixture.proposal), fixture.context).participantIds).toEqual(ids);
    expect(() => parseNarrativeSituationsResponse(JSON.stringify({ version: 1, contextHash: fixture.context.snapshot.contextHash,
      situations: [{ ...situation, participantIds: [...ids, 8] }] }), fixture.context)).toThrow(/participants/);
  });
  it("sends the focused Arc's complete background to candidates, opening, graph, continuation and background evolution", async () => {
    const s = state();
    const arc = createFreeStoryArcFixture(s, [0, 1])!;
    const text = "星".repeat(9988) + "末尾约定：留给玩家选择。";
    arc.background = { version: 1, source: "player", text, createdAtTick: s.time.tickValue };
    const other = { ...structuredClone(arc), id: "other-story", background: { ...arc.background, text: "另一条故事的设定" } };
    s.storyArcs = [arc, other];
    const context = { ...compileNarrativeSnapshot(s), storyArcId: arc.id };
    const settings = { ...DEFAULT_AI_SETTINGS, narrativeEnabled: true };
    const situation = { id: "walk", premise: "灵梦正在准备散步", characters: [{ characterId: 1, wants: "一起看花" }], tension: "打扫尚未完成", meetingPoint: "境内相遇", participantIds: [0, 1], locationIds: [s.master.location] };
    for (const completion of [
      buildNarrativeSituationsCompletion(context, settings, "free"),
      buildNarrativeOpeningCompletion(context, situation, settings),
      buildStoryGraphCompletion(context, situation, settings, "当前幕目标"),
    ]) {
      const sent = JSON.parse(completion.user);
      expect(sent.runtime.currentStory).toMatchObject({ arcId: arc.id, background: { source: "player", text } });
      expect(completion.system).toContain("故事必要信息");
      expect(completion.system).toContain("欲望与需求");
      expect(completion.system).toContain("有代价的开放选择");
      expect(completion.system).toContain("铺垫与兑现");
      expect(completion.system).not.toContain("context for tone only");
    }
    const candidateRequest = buildNarrativeSituationsCompletion({ ...context, unavailableIntentCharacterNames: ["小伞"] }, settings, "free", "小伞陪同主角去无缘塚");
    for (const request of [
      buildNarrativeSituationsCompletion(context, settings, "free", text),
      buildNarrativeOpeningCompletion(context, situation, settings, text),
      buildStoryGraphCompletion(context, situation, settings, "继续这一幕", text),
    ]) {
      const doc = JSON.parse(request.user);
      expect(doc.runtime.currentStory.background.text).toBe(text);
      expect(doc.playerIntent).toContain("runtime.currentStory.background.text");
      expect(request.user.split("末尾约定").length).toBe(2);
    }
    expect(JSON.parse(buildNarrativeOpeningCompletion(context, situation, settings, text + "另一项请求").user).playerIntent)
      .toBe(text + "另一项请求");
    expect(JSON.parse(candidateRequest.user).runtime.cast.unavailableIntentCharacterNames).toEqual(["小伞"]);
    expect(candidateRequest.system).toContain("last unresolved action");
    expect(candidateRequest.system).toContain("do not substitute unrelated characters");
    expect(candidateRequest.system).toContain("World weather and calendar are staging constraints");
    const captured: { system: string; user: string }[] = [];
    const provider = { complete: vi.fn(async (request: { system: string; user: string }) => { captured.push(request); throw new Error("captured request"); }) };
    await expect(requestNarrativeContinuation(context, settings, new AbortController().signal, "接着已发生的事", [0, 1], [s.master.location], provider)).rejects.toThrow("captured request");
    expect(JSON.parse(captured[0]!.user).runtime.currentStory.background.text).toBe(text);
    const request = compileNarrativeArcEvolutionRequest(s, { arc, trigger: "clock-boundary" })!;
    const evolved = buildNarrativeArcEvolutionCompletion(context, request, settings);
    expect(JSON.parse(evolved.user).runtime.arc.background).toEqual(arc.background);
    expect(evolved.system).toContain("稳定故事背景");
    expect(evolved.system).toContain("缺少合法推进依据时 defer");
    expect(arc.background.text).toBe(text);
    expect(buildNarrativeSituationsCompletion(context, settings, "free", "兑现新的窗口").system).toContain("current-scene request inside it; never replace the stable background");
  });

  it("uses a graph example with genuinely different player choices and legal branch endings", () => {
    const s = state();
    s.master.location = "神社:境内";
    s.charas[1]!.location = "神社:境内";
    const context = compileNarrativeSnapshot(s);
    const situation = { id: "walk", premise: "一段互动", characters: [{ characterId: 1, wants: "交流" }], tension: "有事待谈", meetingPoint: "同处一室", participantIds: [0, 1], locationIds: [s.master.location] };
    const completion = buildStoryGraphCompletion(context, situation, DEFAULT_AI_SETTINGS, "本幕");
    const example = JSON.parse(completion.user).schema.minimumValidExample;
    expect(example.nodes.some((node: { kind: string }) => node.kind === "dialogue-hook")).toBe(true);
    expect(example.nodes.some((node: { kind: string }) => ["expression", "bounded-talk"].includes(node.kind))).toBe(false);
    const choice = example.nodes.find((node: { kind: string }) => node.kind === "player-choice");
    expect(choice.options).toHaveLength(2);
    expect(new Set(choice.options.map((option: { nextNodeId: string }) => option.nextNodeId)).size).toBe(2);
    expect(completion.system).toContain("把两个分支的结果互换");
    expect(completion.system).toContain("续幕第一拍接玩家");
    const branches = choice.options.map(({ nextNodeId }: { nextNodeId: string }) =>
      example.nodes.find((node: { id: string }) => node.id === nextNodeId));
    expect(branches.map((node: { kind: string }) => node.kind)).toEqual(["narration", "dialogue-hook"]);
    expect(branches[0].text).toContain("折到了背面");
    expect(branches[1].objective).toContain("铃声");
    expect(() => parseStoryGraphResponse(JSON.stringify(example), context)).not.toThrow();
  });
  it("keeps background Arc evolution reference-only and bounded", async () => {
    const s = state();
    s.storyArcs = [createFreeStoryArcFixture(s, [0, 1])!];
    const selection = selectDueNarrativeArc(s, "clock-boundary");
    const request = compileNarrativeArcEvolutionRequest(s, selection!);
    const context = compileNarrativeSnapshot(s, request!.capabilities, request!.participantIds);
    const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, narrativeEnabled: true, apiKey: "test", maxTokens: 2048 };
    const completion = buildNarrativeArcEvolutionCompletion(context, request!, settings);
    expect(completion.system).toContain("BACKGROUND_ARC_EVOLUTION");
    expect(completion.system).toContain("capability ids");
    const raw = JSON.stringify({
      version: 1,
      proposalId: "background-test",
      arcId: request!.arcId,
      baseArcHash: request!.baseArcHash,
      outcome: "defer",
      capabilityIds: [],
      summary: "wait for the next legal chance",
    });
    expect(parseNarrativeArcEvolutionResponse(raw, request!).outcome).toBe("defer");
    const provider = { complete: vi.fn().mockResolvedValue(raw) };
    await expect(requestNarrativeArcEvolution(context, request!, settings, new AbortController().signal, provider)).resolves.toMatchObject({ outcome: "defer" });
    expect(provider.complete).toHaveBeenCalledTimes(1);
    expect(() => parseNarrativeArcEvolutionResponse(JSON.stringify({ ...JSON.parse(raw), capabilityIds: ["forged"] }), request!)).toThrow(/capability/);
  });

  it("builds and parses a closed template ranking", async () => {
    const s = state();
    const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, storyEnabled: true, apiKey: "test" };
    const { opportunity, completion } = buildStorySelectionCompletion(s, settings);
    expect(completion.user).toContain("rankedTemplateIds");
    const raw = JSON.stringify({ rankedTemplateIds: [2, 1], actorId: 1, locationId: s.master.location });
    expect(parseStorySelectionResponse(raw, opportunity)).toMatchObject({
      rankedCandidateIds: [2, 1], actorIds: [1], locationId: s.master.location,
    });
    const provider = { complete: vi.fn().mockResolvedValue(raw) };
    const result = await requestStorySelection(s, settings, new AbortController().signal, provider);
    expect(result.proposal.contextHash).toBe(compileStoryOpportunity(s).contextHash);
  });

  it("rejects unknown templates, actors, locations, and extra proposal fields", () => {
    const opportunity = compileStoryOpportunity(state());
    for (const raw of [
      { rankedTemplateIds: [1, 999], actorId: 1, locationId: "神社:居间" },
      { rankedTemplateIds: [1, 2], actorId: 99, locationId: "神社:居间" },
      { rankedTemplateIds: [1, 2], actorId: 1, locationId: "月" },
      { rankedTemplateIds: [1, 2], actorId: 1, locationId: "神社:居间", effect: "write flag" },
    ]) expect(() => parseStorySelectionResponse(JSON.stringify(raw), opportunity)).toThrow();
  });

  it("keeps story expression presentation-only and validates its output", async () => {
    const s = state();
    const program = buildStoryProgram(s, 1, [1], s.master.location, "h-story");
    const beat = program.beats.find((entry) => entry.kind === "ai-expression")!;
    const request = {
      programId: program.id,
      beatId: beat.id,
      actorId: beat.actorId,
      locationId: program.locationId,
      promptHint: beat.promptHint,
      fallbackText: beat.fallbackText,
      contextHash: program.contextHash,
    };
    const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, storyEnabled: true, apiKey: "test" };
    const completion = buildStoryExpressionCompletion(s, request, settings);
    expect(completion.system).toContain("不得改变分支、时间、地点、关系、物品、任务、数值");
    expect(completion.system).toContain("不是A，而是B");
    expect(completion.system).toContain("适度文学性的叙述承载情绪");
    const provider = { complete: vi.fn().mockResolvedValue(JSON.stringify({ lines: [{ text: "一起喝杯茶吧。", form: "PRINTFORML" }] })) };
    await expect(requestStoryExpression(s, request, settings, new AbortController().signal, undefined, provider)).resolves.toEqual([
      { text: "一起喝杯茶吧。", form: "PRINTFORML" },
    ]);
    expect(parseStoryExpressionResponse(JSON.stringify({ lines: [{ text: "「一起喝杯茶吧。」", form: "PRINTFORML" }] }))).toEqual([
      { text: "一起喝杯茶吧。", form: "PRINTFORML" },
    ]);
    expect(() => parseStoryExpressionResponse(JSON.stringify({ lines: [{ text: "缺少 form" }] }))).toThrow(/line 1/);
    expect(() => parseStoryExpressionResponse(JSON.stringify({
      lines: [{ text: "台词", form: "PRINTFORML" }],
      choice: { question: "越权", options: [] },
    }))).toThrow(/only 1-2 lines/);
  });

  it("runs the situation stage, then the opening stage, and rejects forged graphs", async () => {
    const s = state();
    s.time = { tickValue: 2 * 1440 + 18 * 60, dayIndex: 2, hourOfDay: 18, season: 2, date: 7 };
    s.master.location = "神社:境内";
    s.charas[1]!.location = "神社:境内";
    const fixture = buildTanabataFixture(s)!;
    const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, narrativeEnabled: true, apiKey: "test", maxTokens: 1024 };
    const situationRaw = JSON.stringify({
      version: 1,
      contextHash: fixture.context.snapshot.contextHash,
      situations: [
        { id: "star-note", premise: "灵梦正在为今晚的短笺发愁。", characters: [{ characterId: 1, wants: "想把短笺挂到最好的位置" }], tension: "她够不到高处的树枝。", meetingPoint: "去境内就能遇上她。", participantIds: [0, 1], locationIds: ["神社:境内"] },
        { id: "quiet-grounds", premise: "境内安静得有些反常。", characters: [{ characterId: 1, wants: "想弄清楚风声的来源" }], tension: "她怀疑有人动过祭具。", meetingPoint: "去境内就能看到她四处查看。", participantIds: [0, 1], locationIds: ["神社:境内"] },
      ],
    });
    const situation = parseNarrativeSituationsResponse(situationRaw, fixture.context).situations[0]!;
    expect(buildNarrativeSituationsCompletion(fixture.context, settings, "tanabata").system).toContain("不得生成代码");
    expect(buildNarrativeOpeningCompletion(fixture.context, situation, settings).system).toContain("不得生成代码");
    const opening = buildNarrativeOpeningCompletion(fixture.context, situation, settings);
    const graph = buildStoryGraphCompletion(fixture.context, situation, settings, "七夕插曲");
    expect(opening.system).toContain("不是A，而是B");
    expect(graph.system).toContain("适度文学性的叙述承载情绪");
    expect(graph.system).toContain("capability");
    const normalized = parseStoryGraphResponse(JSON.stringify(fixture.proposal), fixture.context);
    expect(normalized.proposalId).toBe(fixture.proposal.proposalId);
    expect(normalized.nodes.some(node => node.kind === "dialogue-hook")).toBe(true);
    expect(normalized.nodes.some(node => node.kind === "expression" || node.kind === "bounded-talk")).toBe(false);
    expect(normalized.nodes.filter(node => node.kind === "dialogue-hook").every(node => !("fallback" in node))).toBe(true);

    const forged = structuredClone(fixture.proposal);
    const capability = forged.nodes.find((node) => node.kind === "capability")!;
    if (capability.kind === "capability") capability.capabilityId = "write:CFLAG:1";
    expect(() => parseStoryGraphResponse(JSON.stringify(forged), fixture.context)).toThrow(/runtime catalog/);

    const solo = structuredClone(fixture.proposal);
    solo.participantIds = [0];
    solo.nodes = solo.nodes.filter((node) => node.kind !== "bounded-talk");
    expect(() => parseStoryGraphResponse(JSON.stringify(solo), fixture.context)).toThrow(/non-player participant/);

    // Stage A spends exactly one call and produces no opening or graph.
    const situationsProvider = { complete: vi.fn().mockResolvedValueOnce(situationRaw) };
    const situations = await requestNarrativeSituations(
      fixture.context, settings, new AbortController().signal, "tanabata", situationsProvider);
    expect(situations).toHaveLength(2);
    expect(situationsProvider.complete).toHaveBeenCalledTimes(1);
    expect(situationsProvider.complete.mock.calls[0]![0]).toMatchObject({ maxTokens: L3_NARRATIVE_LIMITS.situationMaxTokens });

    // Stage B spends two calls and yields the opening plus the first act.
    const openingRaw = JSON.stringify({
      version: 1,
      contextHash: fixture.context.snapshot.contextHash,
      title: "星愿",
      introText: "灵梦托人传话，请你去境内看看。",
      objectiveText: "前往境内与灵梦确认星愿短笺。",
      startCommandLabel: "回应境内的星愿",
    });
    const provider = { complete: vi.fn()
      .mockResolvedValueOnce(openingRaw)
      .mockResolvedValueOnce(JSON.stringify(fixture.proposal)) };
    await expect(requestNarrativeOpening(
      fixture.context, situation, settings, new AbortController().signal, "七夕插曲", provider,
    )).resolves.toMatchObject({
      opening: { title: "星愿", introText: "灵梦托人传话，请你去境内看看。" },
      proposal: { proposalId: fixture.proposal.proposalId },
    });
    expect(provider.complete).toHaveBeenCalledTimes(2);
    expect(provider.complete.mock.calls[1]![0]).toMatchObject({ maxTokens: L3_NARRATIVE_LIMITS.graphMaxTokens });
    expect(JSON.parse(provider.complete.mock.calls[1]![0].user).openingPresentation).toEqual(JSON.parse(openingRaw));
    expect(() => parseNarrativeOpeningResponse(JSON.stringify({ ...JSON.parse(openingRaw), contextHash: "stale" }), fixture.context)).toThrow(/stale/);
  });

  it("describes the exact L3 graph protocol and ignores the global dialogue budget", () => {
    const s = state();
    s.time = { tickValue: 2 * 1440 + 18 * 60, dayIndex: 2, hourOfDay: 18, season: 2, date: 7 };
    s.master.location = "神社:境内";
    s.charas[1]!.location = "神社:境内";
    const fixture = buildTanabataFixture(s)!;
    const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, narrativeEnabled: true, apiKey: "test", maxTokens: 128 };
    const situation = { id: "star-note", premise: "灵梦正在为今晚的短笺发愁。", characters: [{ characterId: 1, wants: "想把短笺挂到最好的位置" }], tension: "她够不到高处的树枝。", meetingPoint: "去境内就能遇上她。", participantIds: [0, 1], locationIds: ["神社:境内"] };
    const situations = buildNarrativeSituationsCompletion(fixture.context, settings, "tanabata");
    const opening = buildNarrativeOpeningCompletion(fixture.context, situation, settings);
    const graph = buildStoryGraphCompletion(fixture.context, situation, settings, "七夕插曲");
    expect(situations.system).toContain("JSON");
    expect(situations.system).toContain("already developing among the NPCs before the protagonist arrives");
    expect(situations.system).toContain("no record exists");
    expect(opening.system).toContain("free entrant");
    expect(opening.system).toContain("The chosen situation is fixed");
    expect(graph.system).toContain("Do not write the protagonist's actions or attitude");
    expect(graph.system).toContain("directional compatibility edges");
    expect(situations.maxTokens).toBe(L3_NARRATIVE_LIMITS.situationMaxTokens);
    expect(graph.system).toContain("kind");
    expect(graph.system).toContain("nextNodeId");
    expect(graph.system).toContain("禁止使用 type、next");
    expect(graph.user).toContain("minimumValidExample");
    expect(graph.user).toContain("coreNodeShapes");
    expect(graph.user).toContain("nodes");
    expect(graph.maxTokens).toBe(L3_NARRATIVE_LIMITS.graphMaxTokens);
  });

  it("sends the director four named context blocks and states the round-boundary protocol", () => {
    const s = state();
    s.time = { tickValue: 2 * 1440 + 18 * 60, dayIndex: 2, hourOfDay: 18, season: 2, date: 7 };
    s.master.location = "神社:境内";
    s.charas[1]!.location = "神社:境内";
    const fixture = buildTanabataFixture(s)!;
    const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, narrativeEnabled: true, apiKey: "test" };
    const situations = buildNarrativeSituationsCompletion(fixture.context, settings, "tanabata");
    const runtime = JSON.parse(situations.user).runtime;
    // Four blocks, addressed by name, with the hash plumbing left where the
    // shell and the staleness guard expect it.
    expect(Object.keys(runtime.world).sort()).toEqual(["agenda", "semantic_state", "weather"]);
    expect(runtime.continuity).toBeDefined();
    expect(runtime.cast.characters).toBeDefined();
    expect(runtime.cast.compatibility).toBeDefined();
    expect(runtime.cast.subjective).toBeDefined();
    expect(runtime.evidence.recentExperiences).toBeDefined();
    expect(runtime.contextHash).toBe(fixture.context.snapshot.contextHash);
    expect(situations.system).toContain("runtime.world");
    expect(situations.system).toContain("runtime.continuity");
    expect(situations.system).toContain("runtime.cast");
    expect(situations.system).toContain("runtime.evidence");
    // The old flat shape must not be advertised any more.
    expect(situations.system).not.toContain("runtime.characters[].knows");

    const situation = { id: "star-note", premise: "灵梦正在为今晚的短笺发愁。", characters: [{ characterId: 1, wants: "想把短笺挂到最好的位置" }], tension: "她够不到高处的树枝。", meetingPoint: "去境内就能遇上她。", participantIds: [0, 1], locationIds: ["神社:境内"] };
    const graph = buildStoryGraphCompletion(fixture.context, situation, settings, "七夕插曲");
    // `end.continues` is supported by the validator, the executor and the
    // types; the protocol must actually tell the model about it.
    expect(graph.system).toContain("end.continues=true");
    expect(graph.user).toContain("continues");
    expect(JSON.parse(graph.user).schema.minimumValidExample.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "end", continues: true }),
      expect.objectContaining({ kind: "end", continues: false }),
    ]));
  });

  it("accepts an empty answer or a single complete candidate without inventing alternatives", () => {
    const s = state();
    s.time = { tickValue: 2 * 1440 + 18 * 60, dayIndex: 2, hourOfDay: 18, season: 2, date: 7 };
    s.master.location = "神社:境内";
    s.charas[1]!.location = "神社:境内";
    const fixture = buildTanabataFixture(s)!;
    const hash = fixture.context.snapshot.contextHash;
    expect(parseNarrativeSituationsResponse(JSON.stringify({ version: 1, contextHash: hash, situations: [] }), fixture.context).situations)
      .toEqual([]);
    const situation = { id: "only", premise: "只有一件。", characters: [{ characterId: 1, wants: "想做点什么" }], tension: "没有对手。", meetingPoint: "境内。", participantIds: [0, 1], locationIds: ["神社:境内"] };
    expect(parseNarrativeSituationsResponse(JSON.stringify({ version: 1, contextHash: hash, situations: [situation] }), fixture.context).situations)
      .toEqual([situation]);
  });

  it("lets agent/director routes select only accepted branch ids", async () => {
    const s = state();
    const prompt = {
      programId: "story-v2:test",
      nodeId: "agent",
      owner: "agent" as const,
      actorId: 1,
      question: "如何调查？",
      options: [{ id: "careful", label: "谨慎" }, { id: "direct", label: "直接" }],
      fallbackOptionId: "careful",
      contextHash: "context",
    };
    const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, narrativeEnabled: true, apiKey: "test" };
    expect(buildStoryAutonomousChoiceCompletion(s, prompt, settings).system).toContain("已接受选项");
    expect(parseStoryAutonomousChoiceResponse('{"optionId":"direct"}', prompt)).toBe("direct");
    expect(() => parseStoryAutonomousChoiceResponse('{"optionId":"invented"}', prompt)).toThrow(/invalid/);
    const provider = { complete: vi.fn().mockResolvedValue('{"optionId":"careful"}') };
    await expect(requestStoryAutonomousChoice(s, prompt, settings, new AbortController().signal, provider)).resolves.toBe("careful");
  });
});
