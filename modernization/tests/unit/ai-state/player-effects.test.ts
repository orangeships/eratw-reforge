import { describe, expect, it } from "vitest";
import { issuePlayerEffects } from "../../../runtime/ai-state/player-effects.js";
import { cloneGameState, emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

function fixture() {
  const s = buildSeededGameState();
  s.money = 90;
  s.master.state.BASE[BASE_ID.体力] = 1740;
  s.master.state.MAXBASE[BASE_ID.体力] = 2000;
  s.charas[1] = { charaNum: 1, location: s.master.location, state: emptyCharaSlotState() };
  return s;
}

describe("player resources in a published dialogue", () => {
  it("reports post-command ranges and commits once, without touching another gauge or speaker", () => {
    const s = fixture();
    const before = cloneGameState(s);
    before.master.state.BASE[BASE_ID.体力] = 2000;
    const grant = issuePlayerEffects(s, 1, "a", before)!;
    expect(grant.ranges).toEqual({ 金钱: [-90, 1000], 体力: [-500, 260] });
    expect(grant.settled).toEqual({ 体力: -260 });
    const proposed = { 体力: 260, 金钱: -90 };
    expect(grant.stage(proposed)).toBe(true);
    proposed.金钱 = 99999;
    expect(grant.commit(s, "someone-else")).toBeUndefined();
    expect(s.money).toBe(90);
    expect(grant.commit(s, "a")).toBe("玩家　金钱-90 · 体力+260");
    expect(s.money).toBe(0);
    expect(s.master.state.BASE).toEqual(before.master.state.BASE);
    expect(s.charas).toEqual(before.charas);
    expect(grant.commit(s, "a")).toBeUndefined();
    expect(grant.stage({ 金钱: 100 })).toBe(false);
  });

  it("rejects an invalid pair as a whole and never drains to collapse or rewards beyond capacity", () => {
    const s = fixture();
    const before = cloneGameState(s);
    for (const raw of [undefined, null, [], {}, { 金钱: 0 }, { 金钱: -91 }, { 金钱: 1001 }, { 体力: 261 },
      { 体力: -501 }, { 金钱: 1, 好感: 2 }, { 金钱: 1, 体力: "1" }, { 金钱: 3.5 }, { 体力: Infinity }, { constructor: 3 }]) {
      const grant = issuePlayerEffects(s, 1, "b")!;
      expect(grant.stage(raw)).toBe(false);
      expect(grant.commit(s, "b")).toBeUndefined();
    }
    expect(s).toEqual(before);
    s.master.state.BASE[BASE_ID.体力] = 13;
    expect(issuePlayerEffects(s, 1, "c")!.stage({ 体力: -13 })).toBe(false);
    s.money = Number.MAX_SAFE_INTEGER;
    expect(issuePlayerEffects(s, 1, "c")!.stage({ 金钱: 1 })).toBe(false);
  });

  it("refuses absent, sleeping and time-stopped speakers and stale projections", () => {
    const s = fixture();
    expect(issuePlayerEffects(s, 99, "a")).toBeUndefined();
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(issuePlayerEffects(s, 1, "a")).toBeUndefined();
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(issuePlayerEffects(s, 1, "a")).toBeUndefined();
    s.flagStore[FLAG_ID.時間停止] = 0;
    for (const field of ["money", "time", "location", "max"]) {
      const grant = issuePlayerEffects(s, 1, "a")!;
      expect(grant.stage({ 金钱: 200, 体力: -150 })).toBe(true);
      const newer = cloneGameState(s);
      if (field === "money") newer.money++;
      if (field === "time") newer.time.tickValue++;
      if (field === "location") newer.master.location += "x";
      if (field === "max") newer.master.state.MAXBASE[BASE_ID.体力] = 1800;
      const original = cloneGameState(newer);
      expect(grant.commit(newer, "a")).toBeUndefined();
      expect(newer).toEqual(original);
    }
  });
});
