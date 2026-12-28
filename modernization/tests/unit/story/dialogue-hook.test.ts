import { describe, expect, it, vi } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID, MARK_ID } from "../../../runtime/state/settlement.js";
import { commitHookReceipt, issueHookGrant, normalizeNarrativeHooks, selectNarrativeHook, refreshNarrativeHooks, hookBlockReason,
  commitHookPlayerResponse, cancelNarrativeHooks, type NarrativeHookV1 } from "../../../runtime/story/dialogue-hook.js";
import type { AcceptedExperience } from "../../../runtime/experience.js";
import { CommandCatalog, resolveCommand } from "../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";
import { compileNarrativeSnapshot } from "../../../runtime/story/snapshot.js";

function fixture() {
  const state = buildEmptyGameState();
  state.master.location = "0";
  state.charas[1] = { charaNum: 1, location: "0", state: emptyCharaSlotState() };
  const hook: NarrativeHookV1 = { version: 1, id: "lost-book", storyId: "book", sceneId: "invitation", speakerId: 1,
    revision: 1, priority: 5, objective: "询问是否愿意帮忙找书", guard: { locationIds: ["0"], minTrust: 0, maxRebellion: 1 },
    factIds: [], fallback: ["我的书不见了。你愿意帮我找找吗？"], status: "pending" };
  state.narrativeHooks = [hook];
  return { state, hook };
}
const lines = [{ id: "reply:0", text: "今天先不提了。" }];
const result = { hookId: "lost-book", revision: 1, disposition: "defer", lineIds: ["reply:0"] };

describe("narrative dialogue hooks", () => {
  it("blocks and restores eligible hooks without rewriting expressed history, then expires at the exclusive deadline", () => {
    const { state, hook } = fixture();
    hook.guard.endTick = state.time.tickValue + 20;
    state.charas[1]!.state.MARK[MARK_ID.反発刻印] = 3;
    refreshNarrativeHooks(state);
    expect(hook.status).toBe("blocked");
    expect(hookBlockReason(state, hook)).toContain("关系");
    state.charas[1]!.state.MARK[MARK_ID.反発刻印] = 0;
    refreshNarrativeHooks(state);
    expect(hook.status).toBe("pending");
    const grant = issueHookGrant(state, 1, 300, "offered")!;
    expect(commitHookReceipt(state, grant, { ...result, disposition: "raise" }, lines)).toBe(true);
    const receipt = structuredClone(hook.lastReceipt);
    state.charas[1]!.location = "1";
    refreshNarrativeHooks(state);
    expect(hook.status).toBe("blocked");
    state.charas[1]!.location = "0";
    refreshNarrativeHooks(state);
    expect(hook.status).toBe("offered");
    expect(selectNarrativeHook(state, 1, 300)).toBeUndefined();
    state.time.tickValue = hook.guard.endTick;
    refreshNarrativeHooks(state);
    expect(hook.status).toBe("expired");
    expect(hook.lastReceipt).toEqual(receipt);
  });
  it("distinguishes expression-only completion, formal player response and story-owned cancellation", () => {
    const { state, hook } = fixture();
    hook.completion = { kind: "expression" };
    const grant = issueHookGrant(state, 1, 300, "expression")!;
    expect(commitHookReceipt(state, grant, { ...result, disposition: "raise" }, lines)).toBe(true);
    expect(hook.status).toBe("resolved");
    const other = fixture();
    other.hook.responses = [{ id: "yes", label: "愿意帮忙", result: "accept", lines: ["谢谢。"] }];
    const offer = issueHookGrant(other.state, 1, 300, "response-owner")!;
    commitHookReceipt(other.state, offer, { ...result, disposition: "raise" }, lines);
    expect(commitHookPlayerResponse(other.state, other.hook.id, 1, "wrong-owner", "yes")).toBe(false);
    expect(commitHookPlayerResponse(other.state, other.hook.id, 1, "response-owner", "invented")).toBe(false);
    expect(commitHookPlayerResponse(other.state, other.hook.id, 1, "response-owner", "yes")).toBe(true);
    expect(other.hook.status).toBe("resolved");
    expect(commitHookPlayerResponse(other.state, other.hook.id, 1, "response-owner", "yes")).toBe(false);
    other.state.narrativeHooks!.push({ ...structuredClone(other.hook), id: "different-story", storyId: "other", status: "pending", lastReceipt: undefined, playerResponse: undefined });
    cancelNarrativeHooks(other.state, "book");
    expect(other.hook.status).toBe("resolved");
    expect(other.state.narrativeHooks![1]!.status).toBe("pending");
    cancelNarrativeHooks(other.state, "other");
    expect(other.state.narrativeHooks![1]!.status).toBe("cancelled");
  });
  it("does not complete an action from acceptance, old execution or another character's private record", () => {
    const { state, hook } = fixture();
    hook.completion = { kind: "capability", programId: "program", idempotencyKey: "move:owned" };
    hook.responses = [{ id: "yes", label: "接受邀请", result: "accept", lines: ["那就出发吧。"] }];
    const execution: AcceptedExperience = { id: "old", schemaVersion: 1, factClass: "story-runtime", kind: "story-beat",
      startTick: state.time.tickValue, endTick: state.time.tickValue, actorIds: [1], participantIds: [0, 1], locationIds: ["0"],
      visibility: { participantIds: [0, 1], witnessIds: [], public: false }, sourceIds: ["old"], contextHash: "test",
      payload: { programId: "program", beatId: "capability:move:owned", outcomeId: "move:owned", summary: "实际执行移动。" } };
    state.acceptedExperiences = [execution];
    const grant = issueHookGrant(state, 1, 300, "action")!;
    commitHookReceipt(state, grant, { ...result, disposition: "raise" }, lines);
    expect(commitHookPlayerResponse(state, hook.id, 1, "action", "yes")).toBe(true);
    refreshNarrativeHooks(state);
    expect(hook.status).toBe("offered");
    state.acceptedExperiences.push({ ...structuredClone(execution), id: "private", visibility: { participantIds: [2], witnessIds: [], public: false } });
    refreshNarrativeHooks(state);
    expect(hook.status).toBe("offered");
    state.acceptedExperiences.push({ ...structuredClone(execution), id: "after-acceptance" });
    state.master.location = "1";
    state.charas[1]!.location = "1";
    refreshNarrativeHooks(state);
    expect(hook.status).toBe("resolved");
    expect(normalizeNarrativeHooks(JSON.parse(JSON.stringify([hook])))[0]!.playerResponse).toEqual(hook.playerResponse);
  });
  it("returns speaker-owned receipts to the director and changes the snapshot freshness hash", () => {
    const { state } = fixture();
    const before = compileNarrativeSnapshot(state, [], [0, 1]).snapshot;
    const grant = issueHookGrant(state, 1, 19986, "snapshot-session")!;
    expect(commitHookReceipt(state, grant, result, lines)).toBe(true);
    const after = compileNarrativeSnapshot(state, [], [0, 1]).snapshot;
    expect(after.contextHash).not.toBe(before.contextHash);
    expect(after.characters.find(c => c.id === 1)?.dialogueHooks?.[0]?.lastReceipt?.disposition).toBe("defer");
    expect(after.characters.find(c => c.id === 0)?.dialogueHooks).toBeUndefined();
    expect(before.characters.find(c => c.id === 1)?.dialogueHooks?.[0]?.status).toBe("pending");
  });
  it("uses only the two dialogue entries and stable priority/window arbitration", () => {
    const { state, hook } = fixture();
    state.narrativeHooks!.push({ ...structuredClone(hook), id: "priority", priority: 6 });
    expect(selectNarrativeHook(state, 1, 300)?.id).toBe("priority");
    expect(selectNarrativeHook(state, 1, 19986)?.id).toBe("priority");
    expect(selectNarrativeHook(state, 1, 301)).toBeUndefined();
    state.narrativeHooks![1]!.guard.startTick = 100;
    expect(selectNarrativeHook(state, 1, 300)?.id).toBe(hook.id);
  });
  it("blocks relationship, sleep, H and location conflicts without consuming a hook", () => {
    const { state, hook } = fixture();
    state.charas[1]!.state.MARK[MARK_ID.反発刻印] = 3;
    expect(issueHookGrant(state, 1, 300, "session")).toBeNull();
    state.charas[1]!.state.MARK[MARK_ID.反発刻印] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(selectNarrativeHook(state, 1, 19986)).toBeUndefined();
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(selectNarrativeHook(state, 1, 300)).toBeUndefined();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    state.master.location = "1";
    expect(selectNarrativeHook(state, 1, 300)).toBeUndefined();
    expect(hook.status).toBe("pending");
  });
  it("requires a closed valid receipt and actual complete line IDs; retry does not consume twice", () => {
    const { state, hook } = fixture();
    const grant = issueHookGrant(state, 1, 19986, "session")!;
    expect(commitHookReceipt(state, grant, { ...result, lineIds: ["invented"] }, lines)).toBe(false);
    expect(commitHookReceipt(state, grant, { ...result, gameplayEffect: "start-following" }, lines)).toBe(false);
    expect(commitHookReceipt(state, grant, result, lines)).toBe(true);
    expect(hook.status).toBe("deferred");
    expect(commitHookReceipt(state, grant, result, lines)).toBe(false);
    const nextGrant = issueHookGrant(state, 1, 300, "next-session")!;
    expect(commitHookReceipt(state, nextGrant, result, lines)).toBe(true);
    expect(commitHookReceipt(state, grant, result, lines)).toBe(false);
    const finalGrant = issueHookGrant(state, 1, 300, "third-session")!;
    expect(commitHookReceipt(state, finalGrant, { ...result, disposition: "raise" }, lines)).toBe(true);
    expect(hook.status).toBe("offered");
    expect(selectNarrativeHook(state, 1, 300)).toBeUndefined();
  });
  it("rejects stale speaker dependencies while ignoring unrelated character private state", () => {
    const { state } = fixture();
    const grant = issueHookGrant(state, 1, 300, "session")!;
    state.charas[2] = { charaNum: 2, location: "9", state: emptyCharaSlotState() };
    state.charas[2]!.state.CFLAG[CFLAG_ID.信頼度] = 100;
    expect(commitHookReceipt(state, grant, { ...result, disposition: "decline" }, lines)).toBe(true);
    const again = fixture();
    const stale = issueHookGrant(again.state, 1, 300, "stale")!;
    again.state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 5;
    expect(commitHookReceipt(again.state, stale, result, lines)).toBe(false);
  });
  it("takes over COM300 before personal effects while preserving canonical settlement", () => {
    const { state } = fixture();
    const cat = new CommandCatalog(); registerDailyHandlers(cat);
    const collect = vi.fn(() => { throw new Error("personal kojo must not execute"); });
    const deps = { catalog: cat, now: () => 123, rng: { next: () => 0, int: () => 50, pick: <T>(a: readonly T[]) => a[0]! }, dialogueRouter: { collect } };
    const actual = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), state, deps);
    expect(actual.outcome).toBe("ok");
    expect(collect).not.toHaveBeenCalled();
    expect(actual.events.some(e => e.kind === "DIALOGUE_LINE" && e.text.includes("书不见了"))).toBe(true);
    expect(actual.state.narrativeHooks![0]!.status).toBe("offered");
    expect(state.narrativeHooks![0]!.status).toBe("pending");
    const ordinary = structuredClone(state); delete ordinary.narrativeHooks;
    const baseline = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), ordinary, { ...deps, dialogueRouter: { collect: () => [] } });
    expect(actual.state.time).toEqual(baseline.state.time);
    expect(actual.state.master).toEqual(baseline.state.master);
    expect(actual.state.charas).toEqual(baseline.state.charas);
  });
  it("fails closed on unknown guards and forged persisted receipt identities", () => {
    const { hook } = fixture();
    expect(() => normalizeNarrativeHooks([{ ...hook, guard: { code: "arbitrary" } }])).toThrow();
    expect(() => normalizeNarrativeHooks([hook, hook])).toThrow();
    expect(() => normalizeNarrativeHooks([{ ...hook, lastReceipt: { ...result, speakerId: 2, sessionId: "x", expressedAtTick: 1 } }])).toThrow();
    expect(normalizeNarrativeHooks([hook])).toEqual([hook]);
  });
});
