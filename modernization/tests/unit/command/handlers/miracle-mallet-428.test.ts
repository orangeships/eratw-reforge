import { describe, expect, it } from "vitest";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { applyIntent, liveAvailableCommands } from "../../../../runtime/intent/apply-intent.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { FLAG_PANTY_SPECIES, PANTS_MGMT_OFFSET } from "../../../../runtime/state/panty-collection.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { miracleMallet428 } from "../../../../runtime/command/handlers/miracle-mallet-428.js";
import { prayerHandlerEntry } from "../../../../runtime/command/handlers/prayer.js";
import { CAGE, LIVING_ROOM, SHINMYOUMARU as id } from "../../../../runtime/world/miracle-mallet.js";
import { canEnterRoom } from "../../../../runtime/world/map-can-move.js";
import { runMorning, stubRng } from "../../../../runtime/world/day-cycle.js";
import { situationTags } from "../../../../runtime/state/situation.js";

function start() {
  const s = buildSeededGameState();
  s.master.location = LIVING_ROOM;
  s.homeLocation = "神社:別屋";
  s.charas[id] = { charaNum: id, location: LIVING_ROOM, homeLocation: CAGE, state: emptyCharaSlotState() };
  s.charas[id]!.state.TALENT[TALENT_ID.体型] = -5;
  s.master.state.TALENT[TALENT_ID.体型] = 2;
  s.master.state.TALENT[TALENT_ID.性別] = 2;
  return s;
}
type State = ReturnType<typeof start>;
const now = () => 1;
const ctx = (state: State, commandNo = 428, choice?: number) => ({
  state, actor: 0, target: 0, commandNo, now, rng: stubRng(),
  promptAnswer: choice === undefined ? undefined : pickOneAnswer(choice),
});
const choices = (state: State) => miracleMallet428.prompt!(ctx(state))?.options.map(o => o.id);
const wish = (s: State, choice: number) => miracleMallet428.handler(ctx(s, 428, choice)).state;
const pray = (s: State, choice: number) => prayerHandlerEntry.handler({ ...ctx(s, 421), promptAnswer: { kind: "pick_sequence", values: choice === 40 ? [40, "offer"] : [choice] } }).state;
function wake(s: State) {
  s.time.dayIndex++;
  return runMorning(s, { now });
}

describe("COM428 / KODUCHI", () => {
  it("uses 71 independently of the selected target and allows only the two nearby rooms on the home map", () => {
    const s = start();
    expect(choices(s)).toEqual([2, 3, 4, 5, 7, 100]);
    s.charas[id]!.location = CAGE;
    for (const room of [LIVING_ROOM, "神社:走廊"]) {
      s.master.location = room;
      expect(choices(s)).toEqual([3, 4, 5, 7, 100]);
      expect(liveAvailableCommands(structuredClone(s), 0).find(c => c.commandNo === 428)?.usable).toBe(true);
    }
    s.homeLocation = "紅魔館:客室";
    expect(choices(s)).toBeUndefined();
    s.master.location = "神社:境内";
    s.homeLocation = "神社:別屋";
    expect(choices(s)).toBeUndefined();
    delete s.charas[id];
    expect(choices(s)).toBeUndefined();
    s.flagStore[FLAG_ID.扮演] = id;
    expect(choices(s)).toEqual([3, 4, 5, 7, 100]);
  });

  it("rechecks sleeping, stopped time, mode and stale / invalid answers without spending time", () => {
    const s = start();
    s.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(choices(s)).toBeUndefined();
    expect(wish(s, 2)).toEqual(s);
    s.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(choices(s)).toBeUndefined();
    s.flagStore[FLAG_ID.時間停止] = 0;
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(choices(s)).toBeUndefined();
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    s.master.state.TALENT[TALENT_ID.性別] = 1;
    expect(choices(s)).toEqual([2, 5, 7, 100]);
    for (const answer of [3, 4, 6, 100, 999]) expect(wish(s, answer)).toEqual(s);
    expect(miracleMallet428.handler(ctx(s)).state).toEqual(s);
  });

  it("does not advance time or consume a wish on return through the actual resolver", () => {
    const s = start();
    const result = applyIntent(s, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 428, promptAnswer: pickOneAnswer(100) }, now);
    expect(result.state.time).toEqual(s.time);
    expect(result.state.master.state.CFLAG[CFLAG_ID.小槌] ?? 0).toBe(0);
    expect(result.appended.some(e => e.kind === "NARRATION" && e.text.includes("明智"))).toBe(true);
  });

  it("leaves one of each piece if duplicates suffice and clears a same-day twin wish on waking", () => {
    const s = wish(start(), 4);
    s.master.location = "神社:賽銭箱";
    s.money = 0;
    const flags = s.charas[id]!.state.CFLAG;
    flags[PANTS_MGMT_OFFSET + 1] = 1;
    flags[PANTS_MGMT_OFFSET + 3] = 5;
    expect(liveAvailableCommands(s, 0).find(a => a.commandNo === 421)?.usable).toBe(true);
    const after = pray(s, 40);
    expect(after.charas[id]!.state.CFLAG[PANTS_MGMT_OFFSET + 1]).toBe(1);
    expect(after.charas[id]!.state.CFLAG[PANTS_MGMT_OFFSET + 3]).toBe(1);
    expect(after.flagStore[FLAG_PANTY_SPECIES]).toBe(2);
    expect(after.flagStore[FLAG_ID.篤信]).toBe(4);
    wake(after);
    expect(after.master.state.TALENT[TALENT_ID.双槍]).toBe(0);
    expect(after.master.state.CFLAG[CFLAG_ID.小槌]).toBe(0);
  });

  it("resolves a real command, opens the cage, and restores once per day across a save roundtrip", () => {
    const s = start();
    expect(canEnterRoom(s, CAGE, s.master)).toBe(false);
    const applied = applyIntent(s, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 428, promptAnswer: pickOneAnswer(5) }, now);
    const next: State = JSON.parse(JSON.stringify(applied.state));
    expect(next.time.tickValue - s.time.tickValue).toBe(5);
    expect(next.master.state.TALENT[TALENT_ID.体型]).toBe(-5);
    expect(canEnterRoom(next, CAGE, next.master)).toBe(true);
    expect(situationTags(next).find(t => t.kind === "mallet")?.text).toContain("小人");
    next.master.location = next.charas[id]!.location = CAGE;
    expect(wish(next, 6)).toEqual(next);
    next.master.homeLocation = next.homeLocation = CAGE;
    next.master.state.CFLAG[CFLAG_ID.初期位置] = 54;
    wake(next);
    expect(next.master.location).toBe(LIVING_ROOM);
    expect(next.master.state.CFLAG[CFLAG_ID.現在位置]).toBe(9);
    expect(next.homeLocation).toBe("神社:倉庫");
    expect(next.master.state.CFLAG[CFLAG_ID.初期位置]).toBe(53);
    expect(next.master.state.TALENT[TALENT_ID.体型]).toBe(2);
    expect(runMorning(next, { now })).toEqual([]);
    expect(next.master.state.CFLAG[CFLAG_ID.魔力回収]).toBe(2);
    expect(choices(next)).toBeUndefined();
    wake(next);
    wake(next);
    expect(choices(next)).toContain(5);
    expect(situationTags(next).some(t => t.kind === "mallet")).toBe(false);
  });

  it.each([5, 7])("allows early reversal only for the active size wish %i", choice => {
    const s = wish(start(), choice);
    expect(s.master.state.TALENT[TALENT_ID.体型]).toBe(choice === 5 ? -5 : 5);
    expect(choices(s)).toEqual([6, 100]);
    expect(wish(s, 5)).toEqual(s);
    const restored = wish(s, 6);
    expect(restored.master.state.TALENT[TALENT_ID.体型]).toBe(2);
    expect(restored.master.state.CFLAG[CFLAG_ID.小槌]).toBe(7);
    expect(choices(restored)).toBeUndefined();
  });

  it("returns the lender to her original size and home at the next wake", () => {
    const s = start();
    s.charas[id]!.state.TALENT[TALENT_ID.体型] = -4;
    const next = wish(s, 2);
    expect(next.charas[id]!.state.TALENT[TALENT_ID.体型]).toBe(0);
    expect(choices(next)).toBeUndefined();
    wake(next);
    expect(next.charas[id]!.state.TALENT[TALENT_ID.体型]).toBe(-4);
    expect(next.charas[id]!.location).toBe(CAGE);
    expect(next.charas[id]!.state.CFLAG[CFLAG_ID.現在位置]).toBe(54);
    expect(next.master.state.CFLAG[CFLAG_ID.小槌]).toBe(0);
  });

  it.each([3, 4])("handles six mornings and the daily cost for wish %i", choice => {
    const s = start();
    s.master.state.TALENT[TALENT_ID.形状] = 6;
    s.master.state.BASE[BASE_ID.精力] = 900;
    s.master.state.MAXBASE[BASE_ID.精力] = 101;
    const next = wish(s, choice);
    const master = next.master.state;
    expect(master.TALENT[choice === 3 ? TALENT_ID.形状 : TALENT_ID.双槍]).toBe(choice === 3 ? 10 : 1);
    for (let i = 1; i <= 5; i++) {
      wake(next);
      expect(master.TALENT[TALENT_ID.形状]).toBe(2);
      expect(master.TALENT[TALENT_ID.双槍] ?? 0).toBe(0);
      expect(master.BASE[BASE_ID.精力]).toBe(900 - (choice === 4 ? 50 * i : 0));
      expect(choices(next)).toBeUndefined();
    }
    wake(next);
    expect(master.TALENT[TALENT_ID.形状]).toBe(6);
    expect(choices(next)).toContain(3);
  });

  it("offers COM421 relief, consumes duplicates first, recounts species and never spends money on stale picks", () => {
    const s = start();
    s.master.state.TALENT[TALENT_ID.形状] = 5;
    const next = wish(s, 3);
    wake(next);
    next.master.location = "神社:賽銭箱";
    const flags = next.charas[id]!.state.CFLAG;
    flags[PANTS_MGMT_OFFSET] = 1;
    expect(pray(next, 40)).toEqual(next);
    expect(pray(next, 100)).toEqual(next);
    flags[PANTS_MGMT_OFFSET + 2] = 3;
    expect(prayerHandlerEntry.prompt!(ctx(next, 421))?.options.find(o => o.id === 40)?.label).toContain("最后一份");
    const after = pray(next, 40);
    expect(after.charas[id]!.state.CFLAG[PANTS_MGMT_OFFSET]).toBe(0);
    expect(after.charas[id]!.state.CFLAG[PANTS_MGMT_OFFSET + 2]).toBe(1);
    expect(after.flagStore[FLAG_PANTY_SPECIES]).toBe(1);
    expect(after.flagStore[FLAG_ID.篤信]).toBe(3);
    expect(after.master.state.TALENT[TALENT_ID.形状]).toBe(5);
    expect(after.master.state.CFLAG[CFLAG_ID.魔力回収]).toBe(1);
    expect(after.money).toBe(next.money);
    expect(after.time.tickValue - next.time.tickValue).toBe(10);
    expect(pray(next, 2).money).toBe(next.money - 3000);
    wake(after);
    expect(prayerHandlerEntry.prompt!(ctx(after, 421))?.options.some(o => o.id === 40)).toBe(false);
    expect(pray(after, 40)).toEqual(after);
  });
});
