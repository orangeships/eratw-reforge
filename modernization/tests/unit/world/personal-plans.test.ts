import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { BASE_ID, CFLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";
import { applyPersonalDecision, personalDestination, respondToPersonalMeeting, type PersonalDecision } from "../../../runtime/world/personal-plans.js";
import { createAgentRuntimeState } from "../../../runtime/agent/init.js";
import { getVisibleExperiences } from "../../../runtime/experience.js";
import { beginOrRefreshWork, workRuntimeEntryAt } from "../../../runtime/world/work/work-system.js";

function setup(active = true) {
  const s = buildEmptyGameState();
  s.schemaVersion = GAME_STATE_SCHEMA_VERSION;
  s.time = { tickValue: 600, hourOfDay: 10, dayIndex: 0, season: 1, date: 1 };
  s.master.location = "神社:境内";
  for (const id of [1,2]) s.charas[id] = { charaNum: id, callName: "NPC"+id, location: s.master.location,
    state: emptyCharaSlotState() };
  const npc = s.charas[1]!;
  s.workRuntime = { dayIndex: 0, entries: [{ entryKey: "duty", charaNum: 1, jobType: 1,
    startMin: active ? 540 : 630, endMin: 950, location: s.master.location, workRoomId: 2,
    workload: 4000, wage: 100, noHelp: 0, giftId: 10, status: "ready" }] };
  if (active) {
    beginOrRefreshWork(s, npc, s.workRuntime.entries[0]!, 600);
    npc.state.BASE[BASE_ID.仕事量] = 2300;
    npc.state.TCVAR[TCVAR_ID.帮忙工作量_TARGET] = 2000;
  }
  return s;
}
function advance(s: GameState, tick: number) {
  const before = s.time.tickValue;
  s.time.tickValue = tick;
  s.time.hourOfDay = Math.floor(tick / 60) % 24;
  s.time.dayIndex = Math.floor(tick / 1440);
  return reprojectSchedules(s, before, tick, () => 0);
}
const meet: PersonalDecision = { kind: "meet", destination: "神社:鳥居", depart: 633, start: 651, end: 711,
  work: "leave", disclosed: true };
const save = (s: GameState) => migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
function enabled() {
  const s = setup();
  s.agentRuntime = createAgentRuntimeState();
  s.agentRuntime.settings.masterEnabled = true;
  return s;
}
const commitmentStatuses = (s: GameState, observer: number) => getVisibleExperiences(s.acceptedExperiences ?? [], observer)
  .flatMap(e => e.kind === "commitment-event" && "status" in e.payload ? [e.payload.status] : []);

describe("personal schedules", () => {
  it("crosses an early departure and appointment exactly once, remembers meeting after reload", () => {
    const src = setup();
    const offered = applyPersonalDecision(src, 1, "invite", meet)!;
    const s = respondToPersonalMeeting(offered, 1, "invite", "accept")!;
    expect(src.personalPlans).toBeUndefined();
    advance(s, 632);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.行动]).toBe(5);
    advance(s, 633);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.行动]).toBe(0);
    expect(s.workRuntime?.entries[0]?.status).toBe("completed");
    expect(s.items?.[10]).toBeFalsy();
    const loaded = save(s);
    expect(loaded.personalPlans?.pending[1]?.acceptedAt).toBe(600);
    advance(loaded, 651);
    expect(loaded.charas[1]!.location).toBe(meet.destination);
    expect(loaded.personalPlans?.pending[1]?.status).toBe("waiting");
    loaded.master.location = meet.destination!;
    advance(loaded, 658);
    expect(loaded.personalPlans?.pending[1]?.status).toBe("met");
    advance(loaded, 750);
    expect(loaded.personalPlans?.pending[1]).toBeUndefined();
    expect(loaded.personalPlans?.recent.filter(e => e.text.includes("如约见面"))).toHaveLength(1);
    expect(loaded.items?.[10]).toBeFalsy();
  });
  it("records an unanswered invitation as an unfulfilled opportunity without a player no-show", () => {
    const s = applyPersonalDecision(setup(), 1, "invite", meet)!;
    advance(s, 760);
    expect(s.personalPlans?.recent.at(-1)).toMatchObject({ tick: 711, text: expect.stringContaining("没有碰到玩家") });
    expect(s.personalPlans?.recent.some(e => e.text.includes("未赴约"))).toBe(false);
  });
  it("separates invitation, explicit commitment, and a real absence with observer-scoped evidence", () => {
    const offered = applyPersonalDecision(enabled(), 1, "invite", meet)!;
    expect(commitmentStatuses(offered, 1)).toEqual([]);
    expect(getVisibleExperiences(offered.acceptedExperiences!, 0).map(e => e.kind)).toEqual(["character-interaction"]);
    const s = respondToPersonalMeeting(offered, 1, "invite", "accept")!;
    expect(offered.personalPlans?.pending[1]?.acceptedAt).toBeUndefined();
    expect(commitmentStatuses(s, 1)).toEqual(["made"]);
    expect(commitmentStatuses(s, 0)).toEqual(["made"]);
    expect(respondToPersonalMeeting(s, 1, "invite", "accept")).toBeUndefined();
    advance(s, 760);
    expect(s.personalPlans?.recent.at(-1)?.text).toContain("未赴约");
    expect(commitmentStatuses(s, 1)).toEqual(["made", "failed"]);
    expect(commitmentStatuses(s, 0)).toEqual(["made"]);
    expect(getVisibleExperiences(s.acceptedExperiences!, 2)).toEqual([]);
  });
  it("records acceptance and meeting once, and interrupted waiting never blames the player", () => {
    const accepted = () => respondToPersonalMeeting(applyPersonalDecision(enabled(), 1, "meet", meet)!, 1, "meet", "accept")!;
    const met = accepted();
    advance(met, 651);
    met.master.location = meet.destination!;
    advance(met, 658);
    expect(commitmentStatuses(met, 1)).toEqual(["made", "completed"]);
    advance(met, 760);
    expect(commitmentStatuses(met, 1)).toEqual(["made", "completed"]);
    const interrupted = accepted();
    advance(interrupted, 651);
    interrupted.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    personalDestination(interrupted, interrupted.charas[1]!);
    expect(interrupted.personalPlans?.pending[1]?.waitInterrupted).toBe(true);
    interrupted.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    advance(interrupted, 760);
    expect(commitmentStatuses(interrupted, 1)).toEqual(["made", "cancelled"]);
    expect(interrupted.personalPlans?.recent.at(-1)?.text).not.toContain("未赴约");
  });
  it("requires a current disclosed invitation and an awake in-person response", () => {
    const offered = applyPersonalDecision(enabled(), 1, "invite", meet)!;
    expect(respondToPersonalMeeting(offered, 1, "old-menu", "accept")).toBeUndefined();
    expect(respondToPersonalMeeting(offered, 1, "invite", "withdraw")).toBeUndefined();
    const privateOffer = applyPersonalDecision(enabled(), 1, "private", { ...meet, disclosed: false })!;
    expect(respondToPersonalMeeting(privateOffer, 1, "private", "accept")).toBeUndefined();
    offered.charas[1]!.location = "神社:鳥居";
    expect(respondToPersonalMeeting(offered, 1, "invite", "accept")).toBeUndefined();
    offered.charas[1]!.location = offered.master.location;
    offered.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(respondToPersonalMeeting(offered, 1, "invite", "accept")).toBeUndefined();
    offered.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const declined = respondToPersonalMeeting(offered, 1, "invite", "decline")!;
    expect(declined.personalPlans?.pending[1]).toBeUndefined();
    expect(commitmentStatuses(declined, 1)).toEqual([]);
    expect(declined.personalPlans?.recent.at(-1)?.text).toContain("婉拒");
    const accepted = respondToPersonalMeeting(offered, 1, "invite", "accept")!;
    const withdrawn = respondToPersonalMeeting(accepted, 1, "invite", "withdraw")!;
    expect(withdrawn.personalPlans?.pending[1]).toBeUndefined();
    expect(commitmentStatuses(withdrawn, 1)).toEqual(["made", "cancelled"]);
    advance(withdrawn, 760);
    expect(commitmentStatuses(withdrawn, 1)).toEqual(["made", "cancelled"]);
  });
  it("does not inherit a response from an older save or a revised invitation", () => {
    const s = respondToPersonalMeeting(applyPersonalDecision(enabled(), 1, "invite", meet)!, 1, "invite", "accept")!;
    const oldVersion = structuredClone(s);
    oldVersion.schemaVersion = 46;
    oldVersion.personalPlans!.recent.push({ actor: 1, tick: 600, id: "old", text: "在神社:鳥居等到约定结束，玩家没有赴约。" });
    const restored = save(oldVersion);
    expect(restored.personalPlans?.pending[1]?.acceptedAt).toBeUndefined();
    expect(restored.personalPlans?.recent.at(-1)?.text).toContain("没有碰到玩家");
    const revised = applyPersonalDecision(s, 1, "changed", { ...meet, start: 670, end: 730 }, "invite")!;
    expect(revised.personalPlans?.pending[1]?.acceptedAt).toBeUndefined();
    expect(commitmentStatuses(revised, 1)).toEqual(["made", "cancelled"]);
    expect(respondToPersonalMeeting(revised, 1, "invite", "accept")).toBeUndefined();
  });
  it("retains actual progress during a break, then resumes the same shift", () => {
    const s = applyPersonalDecision(setup(), 1, "break", { ...meet, depart: 600, start: 600, work: "break" })!;
    expect(s.charas[1]!.location).toBe(meet.destination);
    expect(s.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(2300);
    const loaded = save(s);
    expect(loaded.workRuntime!.entries[0]!.status).toBe("paused");
    advance(loaded, 711);
    expect(loaded.workRuntime!.entries[0]!.status).toBe("active");
    expect(loaded.charas[1]!.state.CFLAG[CFLAG_ID.行动]).toBe(5);
    expect(loaded.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(2300);
    expect(loaded.charas[1]!.location).toBe("神社:境内");
  });
  it.each(["delay", "skip"] as const)("handles a future shift: %s", work => {
    const s = applyPersonalDecision(setup(false), 1, "shift", { kind:"shift", work,
      depart:600, start:600, end:720, disclosed:true })!;
    advance(s, 680);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.行动] ?? 0).not.toBe(5);
    advance(s, 725);
    expect(!!workRuntimeEntryAt(s, 1, 725)).toBe(work === "delay");
  });
  it("changes or cancels only the exact outstanding commitment and does not replay it", () => {
    const s = applyPersonalDecision(setup(), 1, "one", meet)!;
    expect(applyPersonalDecision(s, 1, "two", meet)).toBeUndefined();
    const updated = applyPersonalDecision(s, 1, "two", { ...meet, destination: "神社:参道" }, "one")!;
    expect(applyPersonalDecision(updated, 1, "stale", "cancel", "one")).toBeUndefined();
    const cancelled = applyPersonalDecision(updated, 1, "three", "cancel", "two")!;
    expect(cancelled.personalPlans?.pending[1]).toBeUndefined();
    expect(applyPersonalDecision(cancelled, 1, "one", meet)).toBeUndefined();
    advance(cancelled, 680);
    expect(cancelled.charas[1]!.location).toBe("神社:境内");
  });
  it("finds the other character where they actually are at the appointed time", () => {
    const s = applyPersonalDecision(setup(), 1, "visit", { kind:"visit", visitId:2,
      start:615, depart:615, end:700, disclosed:false, work:"break" })!;
    s.charas[2]!.location = "神社:参道";
    s.charas[2]!.state.CFLAG[CFLAG_ID.延迟] = 300;
    advance(s, 615);
    expect(s.charas[1]!.location).toBe("神社:参道");
  });
  it("does not bypass a shift or accept a fabricated room or actor", () => {
    const s = setup();
    expect(applyPersonalDecision(s, 1, "x", { ...meet, destination:"虚空" })).toBeUndefined();
    expect(applyPersonalDecision(s, 1, "x", { ...meet, destination:undefined, kind:"visit", visitId:99 })).toBeUndefined();
    const kept = applyPersonalDecision(s, 1, "keep", { ...meet, work:"keep" })!;
    advance(kept, 660);
    expect(kept.charas[1]!.location).toBe("神社:境内");
    expect(kept.personalPlans?.pending[1]?.status).toBe("planned");
  });
  it("preserves tomorrow's appointment across midnight, without moving a sleeping actor", () => {
    const s = applyPersonalDecision(setup(), 1, "tomorrow", { ...meet, work:"break", depart:2280, start:2280, end:2340 })!;
    advance(s, 1450);
    const loaded = save(s);
    expect(loaded.personalPlans?.pending[1]?.start).toBe(2280);
    advance(loaded, 2280);
    expect(loaded.charas[1]!.location).toBe(meet.destination);
    expect(loaded.personalPlans?.pending[1]?.status).toBe("waiting");
  });
  it("does not force an appointment over sleep or produce a false no-show", () => {
    const s = applyPersonalDecision(setup(), 1, "rest", meet)!;
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    advance(s, 720);
    expect(s.charas[1]!.location).not.toBe(meet.destination);
    expect(s.personalPlans!.recent.at(-1)!.text).toContain("未能按计划到场");
  });
  it("discards invalid or pre-feature plan records", () => {
    const s = applyPersonalDecision(setup(), 1, "plan", meet)!;
    s.personalPlans!.pending[1]!.end = -1;
    expect(save(s).personalPlans?.pending[1]).toBeUndefined();
    s.schemaVersion = 45;
    expect(save(s).personalPlans).toBeUndefined();
  });
});
