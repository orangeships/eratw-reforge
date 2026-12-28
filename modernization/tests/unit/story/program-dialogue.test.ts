import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { createAgentRuntimeState } from "../../../runtime/agent/index.js";
import { acceptNarrativeSituationChoice, advanceStoryProgram, compileNarrativeDirectorRequest, commitHookReceipt,
  deferUnprocessedProgramHook, issueHookGrant, selectNarrativeHook, selectDueNarrativeArc,
  type StoryGraphProposalV2 } from "../../../runtime/story/index.js";

function scene() {
  const agentRuntime = createAgentRuntimeState();
  agentRuntime.settings.masterEnabled = true; agentRuntime.activeRoster = [1];
  const input: GameState = {
    schemaVersion: GAME_STATE_SCHEMA_VERSION, time: { tickValue: 12000, dayIndex: 8, hourOfDay: 8, season: 1, date: 8 },
    master: { charaNum: 0, location: "神社:境内", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, callName: "灵梦", location: "神社:境内", state: emptyCharaSlotState() } },
    flagStore: {}, money: 99, eventLog: [], storyArcs: [], narrativeEvents: [], acceptedExperiences: [], agentRuntime,
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
  const situation = { id: "walk", premise: "灵梦正在整理观花的东西", characters: [{ characterId: 1, wants: "看看对方是否愿意同行" }],
    tension: "她手边的工作尚未做完", meetingPoint: "境内可以交谈", participantIds: [0, 1], locationIds: [input.master.location] };
  const request = compileNarrativeDirectorRequest(input, { generation: 1, manual: true, playerIntent: "邀约可以拒绝，不许强迫角色热情", chosenSituation: situation })!;
  const proposal: StoryGraphProposalV2 = { version: 2, proposalId: "l1-hook-story", title: "花与未完成的打扫", contextHash: request.context.snapshot.contextHash,
    participantIds: [0, 1], locationIds: situation.locationIds, factIds: [], startNodeId: "hook", nodes: [
      { id: "hook", kind: "dialogue-hook", actorId: 1, objective: "结合当前心情和关系，自然谈到观花的打算；允许暂缓或拒绝", nextNodeId: "time" },
      { id: "time", kind: "capability", capabilityId: "time:5", nextNodeId: "end" },
      { id: "end", kind: "end", outcomeId: "raised", summary: "话题已经被自然提起", continues: true },
    ] };
  const accepted = acceptNarrativeSituationChoice(request, situation, proposal);
  expect(accepted.accepted, accepted.diagnostics.join("; ")).toBe(true);
  const state = accepted.state;
  state.narrativeEvents![0]!.status = "active";
  state.storyProgram = structuredClone(state.narrativeEvents![0]!.program);
  return state;
}

describe("L3 dialogue goals performed by L1", () => {
  it("arms one hook without fixed dialogue, elapsed time, later nodes or story completion", () => {
    const state = scene(), before = structuredClone(state);
    const first = advanceStoryProgram(state);
    expect(first.events).toEqual([]); expect(first.expressionRequests).toEqual([]);
    expect(first.pendingDialogueHookId).toBeTruthy();
    expect(first.state.storyProgram).toMatchObject({ status: "active", cursorNodeId: "hook", executedNodeIds: [] });
    expect(first.state.time).toEqual(before.time); expect(first.state.money).toBe(before.money);
    expect(first.state.acceptedExperiences).toEqual(before.acceptedExperiences);
    expect(first.state.narrativeHooks).toHaveLength(1);
    expect(first.state.narrativeHooks![0]!.fallback).toBeUndefined();
    const again = advanceStoryProgram(first.state);
    expect(again.state.narrativeHooks).toHaveLength(1); expect(again.events).toEqual([]);
  });

  it("advances only after a final valid L1 receipt and archives its actual lines", () => {
    const state = advanceStoryProgram(scene()).state;
    const grant = issueHookGrant(state, 1, 300, "conversation")!;
    expect(commitHookReceipt(state, grant, { hookId: grant.hookId, revision: 1, disposition: "raise", lineIds: ["reply:0"] },
      [{ id: "reply:0", text: "要是你不赶时间，扫完这里再去看花也行。" }])).toBe(true);
    const next = advanceStoryProgram(state);
    expect(next.state.time.tickValue).toBe(state.time.tickValue + 5);
    expect(next.state.storyProgram!.status).toBe("awaiting-player");
    expect(next.state.storyProgram!.version).toBe(2);
    if (next.state.storyProgram!.version === 2) expect(next.state.storyProgram!.rounds![0]!.narration).toContain("要是你不赶时间，扫完这里再去看花也行。");
  });

  it("keeps unrelated receipts and distinguishes actual dialogue when another round reuses a node ID", () => {
    let state = scene();
    state.narrativeHooks = [{ version: 1, id: "author-receipt", storyId: "authored-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "作者故事目标", guard: {}, factIds: [], status: "resolved" }];
    const initialProgram = structuredClone(state.storyProgram!);
    state = advanceStoryProgram(state).state;
    expect(state.narrativeHooks?.some(h => h.id === "author-receipt")).toBe(true);
    for (let round = 0; round < 2; round++) {
      if (round) {
        const previous = state.storyProgram!;
        if (previous.version !== 2 || initialProgram.version !== 2) throw new Error("V2 expected");
        state.storyProgram = { ...structuredClone(initialProgram), roundIndex: round, rounds: previous.rounds };
        const ending = state.storyProgram.nodes.find(node => node.kind === "end")!;
        if (ending.kind === "end") { ending.id = "end-round-two"; ending.outcomeId = "raised-round-two"; }
        const cost = state.storyProgram.nodes.find(node => node.id === "time")!;
        if (cost.kind === "capability") cost.nextNodeId = "end-round-two";
        state.narrativeEvents![0]!.program = structuredClone(state.storyProgram);
        state = advanceStoryProgram(state).state;
      }
      const grant = issueHookGrant(state, 1, 300, `round-${round}`)!;
      expect(commitHookReceipt(state, grant, { hookId: grant.hookId, revision: 1, disposition: "raise", lineIds: ["reply:0"] },
        [{ id: "reply:0", text: round ? "这次该看看别处的花了。" : "先看看这里的花吧。" }])).toBe(true);
      const advanced = advanceStoryProgram(state);
      expect(advanced.diagnostics).toEqual([]);
      state = advanced.state;
    }
    const program = state.storyProgram!;
    if (program.version !== 2) throw new Error("V2 expected");
    expect(program.rounds!.at(-1)!.narration).toContain("这次该看看别处的花了。");
    expect(program.rounds!.at(-1)!.narration).not.toContain("先看看这里的花吧。");
  });

  it.each(["defer", "decline"])("does not advance on %s and waits for the next evolution without reoffering the same hook", disposition => {
    const state = advanceStoryProgram(scene()).state;
    const tick = state.time.tickValue, history = structuredClone(state.acceptedExperiences);
    const grant = issueHookGrant(state, 1, 19986, "chat")!;
    expect(commitHookReceipt(state, grant, { hookId: grant.hookId, revision: 1, disposition, lineIds: ["reply:0"] },
      [{ id: "reply:0", text: "今天就算了，我还不想聊这个。" }])).toBe(true);
    const next = advanceStoryProgram(state);
    expect(next.events).toEqual([]); expect(next.state.time.tickValue).toBe(tick);
    expect(next.state.storyProgram).toMatchObject({ status: "aborted", cursorNodeId: "hook", executedNodeIds: [] });
    expect(next.state.narrativeEvents![0]!.status).toBe("cancelled");
    expect(next.state.storyArcs![0]!.status).toBe("active");
    expect(next.state.storyArcs![0]!.maintenance!.nextChance).toBeNull();
    expect(next.state.acceptedExperiences).toEqual(history);
    expect(selectNarrativeHook(next.state, 1, 300)).toBeUndefined();
    expect(selectDueNarrativeArc(next.state, "clock-boundary")).toBeNull();
    next.state.time.tickValue += 180;
    expect(selectDueNarrativeArc(next.state, "clock-boundary")?.arc.id).toBe(next.state.storyArcs![0]!.id);
  });

  it("rejects forged receipts and parks an unhandled reply without fabricating an expression receipt", () => {
    const state = advanceStoryProgram(scene()).state;
    const grant = issueHookGrant(state, 1, 300, "reply")!;
    expect(commitHookReceipt(state, grant, { hookId: grant.hookId, revision: 1, disposition: "raise", lineIds: ["missing"] }, [])).toBe(false);
    expect(state.storyProgram!.status).toBe("active");
    expect(deferUnprocessedProgramHook(state, grant, "本次回复没有处理目标")).toBe(true);
    expect(state.narrativeHooks![0]!.lastReceipt).toBeUndefined();
    expect(state.storyProgram!.status).toBe("aborted");
  });

  it("allows current character state to block a goal and preserves pending hooks across save/load", () => {
    const state = advanceStoryProgram(scene()).state;
    const loaded = migrateGameState(JSON.parse(JSON.stringify(state)), scene()).state!;
    expect(loaded.narrativeHooks).toEqual(state.narrativeHooks);
    expect(advanceStoryProgram(loaded).events).toEqual([]);
    const old = { ...structuredClone(state), schemaVersion: 40 };
    expect(migrateGameState(old, scene()).state!.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    // Current relationship is checked via the same Runtime guard as ordinary dialogue hooks.
    const hook = loaded.narrativeHooks![0]!;
    hook.guard.minTrust = Number.MAX_SAFE_INTEGER;
    const blocked = advanceStoryProgram(loaded);
    expect(blocked.state.storyProgram!.status).toBe("aborted");
    expect(blocked.state.storyArcs![0]!.status).toBe("active");
  });
});
