// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import {
  compileNarrativeSnapshot, compileStoryGraphProposalV2, createFreeStoryArcFixture,
} from "../../../modernization/runtime/story/index.js";
import { tableBeatOwner, tableCheck, tableRoll, type TableTurn } from "../../../modernization/runtime/story/table-turn.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { useAiStore } from "./store.js";
import { configureStoryProviderForTests } from "./story-runtime.js";
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import GameClient from "../game/GameClient.js";
import { useSceneStore } from "../state/scene-store.js";

function openChoice() {
  const tick = 8 * 1440 + 18 * 60;
  const state = buildInitialState(tick);
  state.time = { tickValue: tick, dayIndex: 8, hourOfDay: 18, season: 2, date: 7 };
  state.master.location = state.charas[1]!.location = "神社:境内";
  state.sleepSession = null;
  state.master.state.CFLAG[CFLAG_ID.睡眠] = state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
  state.agentRuntime!.settings.masterEnabled = true;
  state.agentRuntime!.activeRoster = [1];
  const cast = [0, 1];
  const arc = createFreeStoryArcFixture(state, cast)!;
  state.storyArcs = [arc];
  const context = compileNarrativeSnapshot(state, [], cast);
  const compiled = compileStoryGraphProposalV2({
    version: 2, proposalId: "choice-table", title: "纸上的墨迹", contextHash: context.snapshot.contextHash,
    participantIds: cast, locationIds: [state.master.location], factIds: [], startNodeId: "start", nodes: [
      { id: "start", kind: "narration", text: "纸角的墨还没干。", nextNodeId: "pick" },
      { id: "pick", kind: "player-choice", question: "怎么处理？", options: [
        { id: "fold", label: "折起纸角", nextNodeId: "a" }, { id: "cancel", label: "放下草稿", nextNodeId: "b" },
      ] },
      { id: "a", kind: "end", outcomeId: "folded", summary: "墨在纸角印出两道痕迹。" },
      { id: "b", kind: "end", outcomeId: "unchosen", summary: "草稿留在原地。" },
    ],
  }, context, { createdAtTick: tick, arcId: arc.id, eventId: "table" });
  if (!compiled.accepted) throw new Error(compiled.diagnostics.join());
  const { program } = compiled;
  state.storyProgram = program;
  state.narrativeEvents = [{ version: 1, id: "table", title: program.title, status: "active", participantIds: cast,
    locationIds: [state.master.location], windowStartTick: tick, windowEndTick: tick + 300, deferCount: 0,
    createdAtTick: tick, contextHash: context.snapshot.contextHash, program: structuredClone(program), arcId: arc.id }];
  useGameStateStore.setState({ state, dialogueQueue: [] });
  useGameStateStore.getState().recoverStoryProgramAction();
  expect(useGameStateStore.getState().dialogueQueue[0]).toMatchObject({
    owner: "story", id: program.id, choice: { storyBeatId: "pick", storyQuestion: "怎么处理？", storyChoiceIds: ["fold", "cancel"] },
  });
  const turn: TableTurn = { action: "举到光下", scene: "纸背上透出一行小字。", die: "普通" };
  return { id: program.id, turn, table: { owner: tableBeatOwner(program, "pick", tick), turns: [turn] } };
}

function world() {
  const { time, money, items, master, charas } = useGameStateStore.getState().state!;
  return structuredClone({ time, money, items, master, npc: charas[1] });
}

describe("free-story choice and table handoff through the player store", () => {
  const complete = vi.fn(async ({ user }: { user: string }) => {
    const { runtime, chosenSituation } = JSON.parse(user);
    return JSON.stringify({
      version: 2, proposalId: "next-page", title: "纸背的字", contextHash: runtime.contextHash,
      participantIds: chosenSituation.participantIds, locationIds: chosenSituation.locationIds, factIds: [],
      startNodeId: "reply", nodes: [
        { id: "reply", kind: "narration", text: "灵梦凑近了些，指尖停在那行字旁。", nextNodeId: "ask" },
        { id: "ask", kind: "dialogue-hook", actorId: 1, objective: "请对方辨认背面的字", nextNodeId: "end" },
        { id: "end", kind: "end", outcomeId: "read", summary: "两人一起辨认小字。" },
      ],
    });
  });
  beforeEach(() => {
    window.localStorage.clear();
    useGameStateStore.getState().reset();
    useAiStore.getState().clearDebug();
    useAiStore.getState().updateSettings({ enabled: true, kojoEnabled: true, fullAiKojoEnabled: true,
      narrativeEnabled: true, apiKey: "test", maxTokens: 1024 });
    complete.mockClear();
    configureStoryProviderForTests({ complete });
  });
  afterEach(() => {
    useGameStateStore.getState().reset();
    configureStoryProviderForTests(null);
  });

  it("offers an inline reply with no separate table and leaves original story choices playable", async () => {
    const { id } = openChoice();
    const scene = useSceneStore.getState();
    useSceneStore.setState({ screen: "mainGame", interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
    try {
      const state = useGameStateStore.getState().state!;
      render(createElement(GameClient, { state, onIntent: vi.fn(), sceneDialogue: true }));
      expect(await screen.findByLabelText("自己回应", {}, { timeout: 3000 })).toBeTruthy();
      expect(screen.queryByText("跑团")).toBeNull();
      expect(screen.queryByLabelText("跑团行动")).toBeNull();
      fireEvent.click(screen.getByTestId("interaction-choice-0"));
      expect(useGameStateStore.getState().dialogueQueue[0]).toMatchObject({ id, choice: null });
      expect(complete).not.toHaveBeenCalled();
    } finally { cleanup(); useSceneStore.setState(scene); }
  });

  it("echoes the actual option before its consequence, once, without displaying the other route", () => {
    openChoice();
    const before = world();
    const { resolveStoryChoiceAction } = useGameStateStore.getState();
    resolveStoryChoiceAction("fold");
    resolveStoryChoiceAction("cancel");
    expect(useGameStateStore.getState().dialogueQueue[0]).toMatchObject({ choice: null, transcript: [
      { kind: "NARRATION", text: "纸角的墨还没干。" },
      { kind: "DIALOGUE_LINE", charaNum: 0, form: "PRINTFORMDL", text: "折起纸角" },
      { kind: "NARRATION", text: "墨在纸角印出两道痕迹。" },
    ] });
    expect(world()).toEqual(before);
    expect(complete).not.toHaveBeenCalled();
  });

  it("keeps the same question open on a stale session, another action or a disabled director", async () => {
    const { id, turn, table } = openChoice();
    const { submitStoryReplyAction: submit, state, dialogueQueue } = useGameStateStore.getState();
    useGameStateStore.setState({ dialogueQueue: [] });
    expect(submit(id, "pick", turn.action, table)).toBe(false);
    useGameStateStore.setState({ dialogueQueue });
    expect(submit("other", "pick", turn.action, table)).toBe(false);
    expect(submit(id, "other", turn.action, table)).toBe(false);
    expect(submit(id, "pick", turn.action, { ...table, owner: "stale" })).toBe(false);
    expect(submit(id, "pick", "放下草稿", table)).toBe(false);
    useAiStore.getState().updateSettings({ narrativeEnabled: false });
    expect(submit(id, "pick", turn.action, table)).toBe(false);
    await Promise.resolve();
    expect(useGameStateStore.getState().state).toBe(state);
    expect(useGameStateStore.getState().dialogueQueue).toBe(dialogueQueue);
    expect(complete).not.toHaveBeenCalled();
  });

  it("preserves the submitted scene and never falls through to an authored option when continuation fails", async () => {
    complete.mockRejectedValueOnce(new Error("mock offline"));
    const { id, turn, table } = openChoice();
    const before = world();
    const { state, submitStoryReplyAction: submit } = useGameStateStore.getState();
    const first = { action: "辨认纸上的字迹", scene: "纸张两面都洇了墨。" };
    const check = tableCheck(state!, table.owner, 0, first)!;
    table.turns.unshift(first);
    expect(submit(id, "pick", turn.action, table)).toBe(true);
    const transcript = structuredClone(useGameStateStore.getState().dialogueQueue[0]!.transcript);
    expect(transcript).toMatchObject([
      { text: "纸角的墨还没干。" },
      { charaNum: 0, text: first.action }, { tableCheck: true, text: check.text }, { text: first.scene },
      { charaNum: 0, text: turn.action }, { tableCheck: true, text: tableRoll(table.owner, 1, "普通") }, { text: turn.scene },
    ]);
    await vi.waitFor(() => expect(useAiStore.getState().debugEntries).toContainEqual(
      expect.objectContaining({ narrativePhase: "continuation", status: "error" }),
    ));
    const parked = useGameStateStore.getState();
    expect(parked.dialogueQueue[0]?.transcript).toEqual(transcript);
    expect(parked.state?.storyProgram).toMatchObject({
      id, status: "awaiting-player", rounds: [{ outcomeId: "open-reply", selectedChoices: {} }],
    });
    expect(submit(id, "pick", turn.action, table)).toBe(false);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(world()).toEqual(before);
  });

  it("echoes the committed action and GM scene, then opens one continuation with just that action as evidence", async () => {
    const { id, turn, table } = openChoice();
    const before = world();
    const { submitStoryReplyAction: submit } = useGameStateStore.getState();
    expect(submit(id, "pick", turn.action, table)).toBe(true);
    expect(submit(id, "pick", turn.action, table)).toBe(false);
    const parked = useGameStateStore.getState();
    const committed = [
      { kind: "NARRATION", text: "纸角的墨还没干。" },
      { kind: "DIALOGUE_LINE", charaNum: 0, form: "PRINTFORMDL", text: turn.action },
      { kind: "NARRATION", tableCheck: true, text: tableRoll(table.owner, 0, "普通") },
      { kind: "NARRATION", text: turn.scene },
    ];
    expect(parked.dialogueQueue[0]).toMatchObject({ id, owner: "story", choice: null, transcript: committed });
    const summary = "玩家另作回应：" + turn.action;
    expect(parked.state?.storyProgram).toMatchObject({ status: "awaiting-player", continuationEvidence: { summary } });
    expect(world()).toEqual(before);
    await vi.waitFor(() => expect(useGameStateStore.getState().state?.storyProgram?.status).toBe("active"), { timeout: 3000 });
    expect(complete).toHaveBeenCalledTimes(1);
    const { runtime } = JSON.parse(complete.mock.calls[0]![0].user);
    expect(runtime.continuity.currentProgram).toMatchObject({
      playerInteraction: { summary }, recentRounds: [{ outcomeId: "open-reply", selectedChoices: {}, narration: [
        "纸角的墨还没干。", "你尝试「举到光下」 · " + tableRoll(table.owner, 0, "普通"), "主持叙述（仅本幕） " + turn.scene,
      ] }],
    });
    const resumed = useGameStateStore.getState();
    expect(resumed.dialogueQueue).toMatchObject([{ id, owner: "story", choice: null,
      transcript: [...committed, { kind: "NARRATION", text: "灵梦凑近了些，指尖停在那行字旁。" }] }]);
    expect(resumed.state?.narrativeHooks).toContainEqual(expect.objectContaining({ storyId: id, speakerId: 1, status: "pending" }));
    expect(world()).toEqual(before);
  });
});
