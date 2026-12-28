import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { comf351HandlerEntry } from "../../../runtime/command/handlers/family7.js";
import { CommandCatalog } from "../../../runtime/command/catalog.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { availableCommands } from "../../../runtime/command/available.js";
import { acceptDialogueActionProposal, blocksDialogueAccompany, dialogueAccompanyInvitations, hasDialogueAccompanyPermit, hasDialogueOutingConsent, prepareDialogueActionInput, pruneDialogueAccompanyPermits, respondDialogueAccompany } from "../../../runtime/ai-state/dialogue-action.js";
import { settleDialogueAction, settleDialogueAccompanyResponse } from "../../../runtime/ai-state/dialogue-action-settlement.js";
import type { CommandContext } from "../../../runtime/command/types.js";

function fixture() {
  const state = buildEmptyGameState();
  state.master.location = "神社";
  state.charas[1] = { charaNum: 1, location: "神社", state: emptyCharaSlotState() };
  state.charas[2] = { charaNum: 2, location: "神社", state: emptyCharaSlotState() };
  return state;
}
const proposal = { action: "allow-accompany", evidence: "好啊，我陪你出去" };
function input(state: ReturnType<typeof fixture>) {
  return prepareDialogueActionInput(state, 1, "chat-1", "陪我出去好吗？", "「好啊，我陪你出去。」")!;
}
function context(state: ReturnType<typeof fixture>): CommandContext {
  return { state, actor: 0, target: 1, commandNo: 351, now: () => 0,
    rng: { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! } };
}

describe("dialogue consent COM351 experiment", () => {
  it("opens the actual menu gate, leaves stats/time alone, and consumes permission on the player command", () => {
    const s = fixture(), cat = new CommandCatalog(); registerDailyHandlers(cat);
    const available = (state: typeof s) => availableCommands(cat, state, 1).find(item => item.commandNo === 351)?.usable;
    expect(available(s)).toBe(false);
    const flags = structuredClone(s.charas[1]!.state), time = { ...s.time };
    expect(acceptDialogueActionProposal(s, input(s), proposal)).toBe("accepted");
    expect(available(s)).toBe(true);
    expect(s.charas[1]!.state).toEqual(flags); expect(s.time).toEqual(time);
    expect(hasDialogueAccompanyPermit(s, 2)).toBe(false);
    const result = comf351HandlerEntry.handler(context(s));
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(59);
    expect(result.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(59);
    expect(hasDialogueAccompanyPermit(result.state, 1)).toBe(false);
    expect(hasDialogueOutingConsent(result.state, 1)).toBe(true);
    expect(s.aiDialogueAccompany?.[1]).toBeDefined();
  });
  it.each([null, {}, { action: "none" }, { action: "allow-accompany", evidence: "伪造的证据" },
    { ...proposal, favor_delta: 100 }, { action: "move-self", evidence: proposal.evidence }])("rejects unsupported or unanchored proposals %j", value => {
    const s = fixture(); acceptDialogueActionProposal(s, input(s), value);
    expect(hasDialogueAccompanyPermit(s, 1)).toBe(false);
    expect(comf351HandlerEntry.execCheck!(context(s)).ok).toBe(false);
  });
  it.each(["sleep", "work", "h", "time-stop", "tired", "date", "room", "day", "expiry", "rewind"])("invalidates permission on %s", kind => {
    const s = fixture(); acceptDialogueActionProposal(s, input(s), proposal);
    if (kind === "sleep") s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    if (kind === "work") s.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5;
    if (kind === "h") s.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    if (kind === "time-stop") s.flagStore[FLAG_ID.時間停止] = 1;
    if (kind === "tired") s.master.state.BASE[BASE_ID.気力] = 0;
    if (kind === "date") s.master.state.CFLAG[CFLAG_ID.约会中] = 1;
    if (kind === "room") s.master.location = "人間の里";
    if (kind === "day") s.time.dayIndex++;
    if (kind === "expiry") s.time.tickValue += 30;
    if (kind === "rewind") s.time.tickValue--;
    expect(hasDialogueAccompanyPermit(s, 1)).toBe(false);
    expect(comf351HandlerEntry.execCheck!(context(s)).ok).toBe(false);
  });
  it("drops stale judgments and cannot refresh a duplicate permission", () => {
    const s = fixture(), initial = input(s);
    s.time.tickValue++;
    expect(acceptDialogueActionProposal(s, initial, proposal)).toBe("stale");
    const fresh = input(s); expect(acceptDialogueActionProposal(s, fresh, proposal)).toBe("accepted");
    expect(acceptDialogueActionProposal(s, fresh, proposal)).toBe("duplicate");
  });
  it("discards agreements on save load", () => {
    const s = fixture(); acceptDialogueActionProposal(s, input(s), proposal);
    expect(migrateGameState(JSON.parse(JSON.stringify(s)), fixture()).state.aiDialogueAccompany).toBeUndefined();
  });
  it.each(["reject-accompany", "invite-accompany", "cancel-accompany"] as const)("enforces %s even when the old favor gate would allow COM351", action => {
    const s = fixture();
    if (action === "cancel-accompany") acceptDialogueActionProposal(s, input(s), proposal);
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 50001;
    expect(comf351HandlerEntry.execCheck!(context(s)).ok).toBe(true);
    const i = prepareDialogueActionInput(s, 1, "new", "出去吗", "这次不去了。")!;
    expect(i.allowedActions).toContain(action === "cancel-accompany" ? "cancel-accompany" : "reject-accompany");
    expect(i.allowedActions).not.toContain(action === "cancel-accompany" ? "reject-accompany" : "cancel-accompany");
    expect(acceptDialogueActionProposal(s, i, { action, evidence: "这次不去了" })).toBe("accepted");
    expect(blocksDialogueAccompany(s, 1)).toBe(true);
    expect(comf351HandlerEntry.execCheck!(context(s)).ok).toBe(false);
    delete s.aiDialogueAccompany;
    expect(comf351HandlerEntry.execCheck!(context(s)).ok).toBe(true);
  });
  it("keeps unrelated, malformed and failed decisions from erasing a promise", () => {
    const s = fixture(); acceptDialogueActionProposal(s, input(s), proposal);
    const before = structuredClone(s.aiDialogueAccompany);
    for (const p of [null, { action: "none" }, { action: "cancel-accompany", evidence: "fake" }]) {
      acceptDialogueActionProposal(s, prepareDialogueActionInput(s, 1, "next", "天气如何", "好天气")!, p);
      expect(s.aiDialogueAccompany).toEqual(before);
    }
  });
  it.each(["accept", "reject", "cancel"] as const)("requires a fresh actual player %s response without extending the invitation deadline", response => {
    const s = fixture(), i = input(s);
    acceptDialogueActionProposal(s, i, { action: "invite-accompany", evidence: proposal.evidence });
    const deadline = s.aiDialogueAccompany![1]!.expiresTick;
    expect(dialogueAccompanyInvitations(s)).toHaveLength(1);
    expect(respondDialogueAccompany(s, 2, i.requestId, response)).toBe(false);
    expect(respondDialogueAccompany(s, 1, "stale", response)).toBe(false);
    expect(respondDialogueAccompany(s, 1, i.requestId, response)).toBe(true);
    expect(respondDialogueAccompany(s, 1, i.requestId, response)).toBe(false);
    expect(hasDialogueAccompanyPermit(s, 1)).toBe(response === "accept");
    expect(s.aiDialogueAccompany![1]!.expiresTick).toBe(deadline);
    expect(acceptDialogueActionProposal(s, i, proposal)).toBe("stale");
  });
  it("drops expired invitations and terminal refusals on state publication and load", () => {
    for (const action of ["invite-accompany", "reject-accompany"] as const) {
      const s = fixture(); acceptDialogueActionProposal(s, input(s), { action, evidence: proposal.evidence });
      expect(migrateGameState(JSON.parse(JSON.stringify(s)), fixture()).state.aiDialogueAccompany).toBeUndefined();
      s.time.tickValue += 30; pruneDialogueAccompanyPermits(s);
      expect(s.aiDialogueAccompany?.[1]).toBeUndefined();
    }
  });
  it("validates stop intents against actual following and reuses native command settlement once", () => {
    const s = fixture(); s.time.tickValue = 600; s.time.hourOfDay = 10;
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60; s.master.state.CFLAG[CFLAG_ID.同行] = 60;
    const i = prepareDialogueActionInput(s, 1, "stop", "累了吗", "我不跟着你了")!;
    expect(i.allowedActions).toEqual(["stop-accompany"]);
    const value = { action: "stop-accompany", evidence: i.characterText };
    const result = settleDialogueAction(s, i, value);
    expect(result.result).toBe("accepted");
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(0);
    expect(result.state.time.tickValue).toBe(601);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(60);
    expect(settleDialogueAction(result.state, i, value).result).toBe("stale");
    const forged = prepareDialogueActionInput(result.state, 1, "forged", "", i.characterText)!;
    forged.allowedActions = ["stop-accompany"];
    expect(acceptDialogueActionProposal(result.state, forged, value)).toBe("invalid");
  });
  it("cannot silently end a live date through the accompaniment capability", () => {
    const s = fixture(); s.master.state.CFLAG[CFLAG_ID.约会中] = 1;
    expect(prepareDialogueActionInput(s, 1, "date-end", "", "先回家吧")).toBeNull();
  });
  it("player acceptance runs native COM351 and cannot execute after a state constraint changes", () => {
    const s = fixture(); s.time.tickValue = 600; s.time.hourOfDay = 10;
    acceptDialogueActionProposal(s, input(s), { action: "invite-accompany", evidence: proposal.evidence });
    const id = s.aiDialogueAccompany![1]!.requestId;
    const next = settleDialogueAccompanyResponse(s, 1, id, "accept")!;
    expect(next.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(59);
    expect(hasDialogueOutingConsent(next, 1)).toBe(true);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(settleDialogueAccompanyResponse(s, 1, id, "accept")).toBeNull();
  });
});
