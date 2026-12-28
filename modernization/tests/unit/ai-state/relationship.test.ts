import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { issueRelationshipGrant, settleRelationshipProposal, normalizeRelationshipLedger } from "../../../runtime/ai-state/relationship.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
function fixture() {
  const s = buildEmptyGameState();
  s.charas[1] = { charaNum: 1, location: s.master.location, state: emptyCharaSlotState() };
  return s;
}
function proposal(g: NonNullable<ReturnType<typeof issueRelationshipGrant>>, favor = 2, trust = 1) {
  return { grant_id: g.id, favor_delta: favor, trust_delta: trust, evidence_ids: [g.evidenceId], reason: "这次交流让我更放心" };
}
describe("AI relationship transaction", () => {
  it("settles only the two fields and keeps a persistent monotonic receipt", () => {
    const s = fixture(), g = issueRelationshipGrant(s, 1, "chat-1")!;
    const beforeTime = { ...s.time };
    expect(settleRelationshipProposal(s, g, proposal(g))).toMatchObject({ status: "applied", favorDelta: 2, trustDelta: 1 });
    expect(s.charas[1]!.state.CFLAG).toEqual({ [CFLAG_ID.好感度]: 2, [CFLAG_ID.信頼度]: 1 });
    expect(s.time).toEqual(beforeTime);
    const loaded = JSON.parse(JSON.stringify(s));
    expect(settleRelationshipProposal(loaded, g, proposal(g)).status).toBe("duplicate");
  });
  it("records actual zero-floor deltas but charges absolute requested budget", () => {
    const s = fixture(), g = issueRelationshipGrant(s, 1, "chat-1")!;
    expect(settleRelationshipProposal(s, g, proposal(g, -5, -1))).toMatchObject({ status: "applied", favorDelta: 0, trustDelta: 0 });
    expect(s.aiRelationshipLedger?.accounts[1]).toMatchObject({ favorSpent: 5, trustSpent: 1 });
  });
  it.each([NaN, Infinity, 0.5, 999999])("rejects invalid or excessive delta %s", value => {
    const s = fixture(), g = issueRelationshipGrant(s, 1, "chat-1")!;
    const before = JSON.stringify(s);
    expect(settleRelationshipProposal(s, g, proposal(g, value)).status).toBe("rejected");
    expect(JSON.stringify(s)).toBe(before);
  });
  it("rejects arbitrary fields, forged grants and evidence", () => {
    const s = fixture(), g = issueRelationshipGrant(s, 1, "chat-1")!;
    for (const p of [{ ...proposal(g), money: 999 }, { ...proposal(g), grant_id: "forged" }, { ...proposal(g), evidence_ids: ["invented"] }])
      expect(settleRelationshipProposal(s, g, p).status).toBe("rejected");
  });
  it("rejects same-tick relationship changes and movement", () => {
    const s = fixture(), g = issueRelationshipGrant(s, 1, "chat-1")!;
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 4;
    expect(settleRelationshipProposal(s, g, proposal(g)).reason).toBe("stale-context");
    const g2 = issueRelationshipGrant(s, 1, "chat-2")!;
    s.master.location = "elsewhere";
    expect(settleRelationshipProposal(s, g2, proposal(g2)).status).toBe("rejected");
  });
  it("does not issue grants during sleep or stopped time", () => {
    const s = fixture(); s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(issueRelationshipGrant(s, 1, "x")).toBeUndefined();
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0; s.flagStore[FLAG_ID.時間停止] = 1;
    expect(issueRelationshipGrant(s, 1, "x")).toBeUndefined();
  });
  it("prevents positive/negative budget cancellation and resets only daily budget", () => {
    const s = fixture();
    for (let i = 0; i < 4; i++) {
      const g = issueRelationshipGrant(s, 1, `chat-${i}`)!;
      expect(settleRelationshipProposal(s, g, proposal(g, i % 2 ? -5 : 5, i % 2 ? -1 : 1)).status).toBe("applied");
    }
    expect(issueRelationshipGrant(s, 1, "spent")).toBeUndefined();
    s.time.dayIndex++;
    expect(issueRelationshipGrant(s, 1, "tomorrow")).toMatchObject({ sequence: 4, favorLimit: 5, trustLimit: 1 });
  });
  it("migrates old saves and sanitizes ledger input", () => {
    const old = fixture(); old.schemaVersion = 28;
    expect(migrateGameState(old, old).state.aiRelationshipLedger).toEqual({ version: 1, accounts: {} });
    expect(normalizeRelationshipLedger({ version: 1, accounts: { 1: { sequence: 8, day: 1, favorSpent: 5, trustSpent: 1 }, 2: { sequence: -1 } } }).accounts).toEqual({ 1: { sequence: 8, day: 1, favorSpent: 5, trustSpent: 1 } });
  });
});
