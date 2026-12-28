import { describe, expect, it } from "vitest";
import fixture from "../../../storylets/lost-book.storylet.json";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState, cloneGameState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID, MARK_ID } from "../../../runtime/state/settlement.js";
import { acceptStorylet, refreshStorylets, startReadyStorylet, recordStoryletDialogue, normalizeStorylets } from "../../../runtime/story/storylet-runtime.js";
import { validateStoryletDocument } from "../../../runtime/story/storylet-document.js";
import { advanceStoryProgram } from "../../../runtime/story/executor.js";
import { issueHookGrant, commitHookReceipt, commitHookPlayerResponse } from "../../../runtime/story/dialogue-hook.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";

const SHRINE = "神社:境内", VILLAGE = "人間之里:中央広場";
const bindings = { characters: { 伙伴: 1 }, locations: { 神社: SHRINE, 村里: VILLAGE } };
function world() {
  const state = buildEmptyGameState(); state.master.location = SHRINE;
  state.charas[1] = { charaNum: 1, location: SHRINE, state: emptyCharaSlotState() };
  return state;
}
function openInvitation() {
  const accepted = acceptStorylet(world(), fixture, bindings); expect(accepted.accepted).toBe(true);
  const state = cloneGameState(accepted.state);
  expect(startReadyStorylet(state).started).toBe(true);
  const played = advanceStoryProgram(state).state; refreshStorylets(played); refreshStorylets(played);
  return played;
}
describe("portable small-story scenes", () => {
  it("plays a cast-free unconditional announcement at the player's current location without an arrival event", () => {
    const doc = { version: 1, id: "notice", title: "公告", premise: "一则已接受的世界通知。", roles: [], places: [], start: "notice",
      scenes: [{ id: "notice", participants: [], trigger: { kind: "immediate" }, graph: { start: "line", nodes: [
        { id: "line", kind: "narration", text: "今天的旧书市集已经开始。", next: "end" },
        { id: "end", kind: "end", outcome: "announced", summary: "感兴趣的话，可以去看看。" },
      ] } }] };
    expect(validateStoryletDocument(doc)).toEqual([]);
    const accepted = acceptStorylet(world(), doc, { characters: {}, locations: {} });
    const state = cloneGameState(accepted.state); state.master.location = VILLAGE;
    expect(startReadyStorylet(state).started).toBe(true);
    expect(state.storyProgram?.version === 2 ? state.storyProgram.locationIds : []).toEqual([VILLAGE]);
    expect(state.storylets![0]!.seenEventIds).not.toContain("arrival");
  });
  it("keeps a pending arrival choice through save migration without replaying the opening or adding new authority", () => {
    const accepted = acceptStorylet(world(), fixture, bindings);
    const state = cloneGameState(accepted.state);
    state.storylets![0]!.currentSceneId = "bookstall";
    state.master.location = VILLAGE;
    expect(startReadyStorylet(state).started).toBe(true);
    const playing = advanceStoryProgram(state).state;
    const restored = migrateGameState(JSON.parse(JSON.stringify(playing)), world()).state;
    expect(restored.storylets![0]!.phase).toBe("playing");
    expect(restored.nextStoryletSerial).toBe(1);
    const resumed = advanceStoryProgram(restored);
    expect(resumed.pendingChoice?.options.map(o => o.id)).toEqual(["inspect", "leave"]);
    expect(resumed.events.some(e => e.kind === "NARRATION" && e.text.includes("几次望向"))).toBe(false);
    const ended = advanceStoryProgram(resumed.state, "leave").state; refreshStorylets(ended);
    expect(ended.storylets![0]!.status).toBe("completed");
    expect(startReadyStorylet(ended).started).toBe(false);
  });
  it("starts an in-place time-window readiness exactly once, and expires an unexpressed dialogue hook", () => {
    const doc = structuredClone(fixture);
    doc.scenes[0]!.guard = { startAfterMinutes: 30 };
    const accepted = acceptStorylet(world(), doc, bindings); const state = cloneGameState(accepted.state);
    refreshStorylets(state); expect(state.storylets![0]!.phase).toBe("waiting");
    state.time.tickValue += 30; refreshStorylets(state);
    expect(state.storylets![0]!.phase).toBe("ready");
    const events = [...state.storylets![0]!.seenEventIds]; refreshStorylets(state);
    expect(state.storylets![0]!.seenEventIds).toEqual(events);
    const invitation = openInvitation();
    const h = invitation.narrativeHooks![0]!; h.guard.endTick = invitation.time.tickValue + 1;
    invitation.time.tickValue++;
    refreshStorylets(invitation);
    expect(h.status).toBe("expired");
    expect(invitation.storylets![0]!.status).toBe("completed");
    expect(invitation.storyProgram).toBeNull();
  });
  it("validates portable aliases and bounded graphs; rejects live grants, cycles and unresolved bindings", () => {
    expect(validateStoryletDocument(fixture)).toEqual([]);
    expect(acceptStorylet(world(), fixture, { ...bindings, locations: { 神社: "unknown", 村里: VILLAGE } }).accepted).toBe(false);
    expect(validateStoryletDocument({ ...fixture, contextHash: "live-token" })).not.toEqual([]);
    const cyclic = structuredClone(fixture); cyclic.scenes[0]!.transitions![0]!.next = "opening";
    expect(validateStoryletDocument(cyclic)).toContain("storylet scene transitions must be acyclic");
  });
  it("releases the opening foreground while waiting for a genuine dialogue, without replaying it on load", () => {
    const state = openInvitation();
    expect(state.storyProgram).toBeNull();
    expect(state.storylets![0]!.currentSceneId).toBe("invitation");
    expect(state.storylets![0]!.phase).toBe("waiting");
    expect(state.narrativeHooks?.[0]?.status).toBe("pending");
    const restored = cloneGameState(state); restored.storylets = normalizeStorylets(JSON.parse(JSON.stringify(state.storylets)));
    refreshStorylets(restored); expect(startReadyStorylet(restored).started).toBe(false);
    expect(restored.storylets![0]!.startedSceneIds).toEqual(["opening"]);
    recordStoryletDialogue(restored, { id: "not-a-talk", kind: "dialogue", speakerId: 1, commandNo: 301 as 300, tick: restored.time.tickValue });
    expect(restored.storylets![0]!.phase).toBe("waiting");
  });
  it.each([300, 19986] as const)("accepts command %s, waits for a formal reply, and binds the arrival graph at its new location", commandNo => {
    const state = openInvitation();
    recordStoryletDialogue(state, { id: "talk", kind: "dialogue", speakerId: 1, commandNo, tick: state.time.tickValue });
    startReadyStorylet(state);
    expect(state.storyProgram).toBeNull();
    expect(state.storylets![0]!.phase).toBe("waiting-hooks");
    const grant = issueHookGrant(state, 1, commandNo, "dialogue-owner")!;
    expect(commitHookReceipt(state, grant, { hookId: grant.hookId, revision: 1, disposition: "raise", lineIds: ["l"] }, [{ id: "l", text: "愿意帮忙吗？" }])).toBe(true);
    refreshStorylets(state); expect(state.storylets![0]!.currentSceneId).toBe("invitation");
    expect(commitHookPlayerResponse(state, grant.hookId, 1, "dialogue-owner", "accept")).toBe(true);
    refreshStorylets(state); refreshStorylets(state);
    expect(state.storylets![0]!.currentSceneId).toBe("bookstall");
    expect(state.storylets![0]!.phase).toBe("waiting");
    expect(state.charas[1]!.location).toBe(SHRINE);
    state.master.location = VILLAGE; state.time.tickValue += 20;
    refreshStorylets(state); expect(state.storylets![0]!.seenEventIds.at(-1)).toContain("arrival:");
    expect(startReadyStorylet(state).started).toBe(true);
    expect(state.storyProgram?.version === 2 ? state.storyProgram.locationIds : []).toEqual([VILLAGE]);
    const played = advanceStoryProgram(state); expect(played.pendingChoice?.options.map(o => o.id)).toEqual(["inspect", "leave"]);
    const ended = advanceStoryProgram(played.state, "inspect").state; refreshStorylets(ended);
    expect(ended.storylets![0]!.status).toBe("completed"); expect(ended.storyProgram).toBeNull();
    expect(ended.charas[1]!.location).toBe(SHRINE);
  });
  it("requires non-H readiness and rejects an unusable relationship as dialogue evidence", () => {
    const state = world(); state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    const accepted = acceptStorylet(state, fixture, bindings); expect(accepted.accepted).toBe(true);
    const draft = cloneGameState(accepted.state); expect(startReadyStorylet(draft).started).toBe(false);
    expect(draft.storylets![0]!.seenEventIds).toEqual([]);
    const invitation = openInvitation(); invitation.charas[1]!.state.MARK[MARK_ID.反発刻印] = 3;
    recordStoryletDialogue(invitation, { id: "blocked", kind: "dialogue", speakerId: 1, commandNo: 300, tick: invitation.time.tickValue });
    expect(invitation.storylets![0]!.phase).toBe("waiting");
  });
});
