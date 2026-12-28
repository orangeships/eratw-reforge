import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type GameState, type CharaSlot } from "../../../runtime/state/game-state.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { advanceTimeTicks, BASE_ID, CFLAG_ID, EXP_ID } from "../../../runtime/state/settlement.js";
import { configurePrivateAccess, doorActivity, doorPermission, grantDoorPermit, hasDoorKey, heldDoorKeys, refreshPrivateDoor, syncPrivateDoors } from "../../../runtime/world/private-door-state.js";
import { resolvePrivateDoor, privateDoorView } from "../../../runtime/world/private-door.js";
import { mapCanApproachRoom, mapCanMove } from "../../../runtime/world/map-can-move.js";
import { startSkipMove } from "../../../runtime/world/skip-move.js";
import { createAgentRuntimeState } from "../../../runtime/agent/init.js";
import { deriveCheckSeed, resolveAbilityCheck } from "../../../runtime/world/checks.js";
import { applyIntent } from "../../../runtime/intent/apply-intent.js";
import { migrateGameState, GAME_STATE_SCHEMA_VERSION } from "../../../runtime/state/game-state-migration.js";
import { activePrivateOccupation, syncPrivateOccupations } from "../../../runtime/world/private-occupation.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";
import { createRng } from "../../../runtime/command/rng.js";
import { acceptExperience, getVisibleExperiences, observedActionPayload, reportedObservationPayload } from "../../../runtime/experience.js";
import { relayOrdinaryNews } from "../../../runtime/agent/social-knowledge.js";
import { setRelationTable } from "../../../runtime/world/relation.js";

const now = () => 10;
const bedroom = "神社:霊夢私室";
const hall = "神社:居間";
const house = "人間之里:慧音宅";
const street = "人間之里:東大街";

function actor(id: number, location: string, homeLocation?: string): CharaSlot {
  const state = emptyCharaSlotState();
  state.BASE[BASE_ID.体力] = state.BASE[BASE_ID.気力] = 1800;
  state.MAXBASE[BASE_ID.体力] = state.MAXBASE[BASE_ID.気力] = 2000;
  state.CFLAG[CFLAG_ID.延迟] = 120;
  state.CFLAG[CFLAG_ID.认识] = 1;
  return { charaNum: id, callName: id === 0 ? "主人公" : id === 501 ? "房主" : "路人", location, homeLocation, state };
}

function fixture(room = bedroom, outside = hall): GameState {
  const owner = actor(501, room, room);
  owner.state.CFLAG[CFLAG_ID.好感度] = 800;
  owner.state.CFLAG[CFLAG_ID.信頼度] = 200;
  const witness = actor(502, outside);
  witness.state.CFLAG[CFLAG_ID.认识] = 0;
  const runtime = createAgentRuntimeState();
  runtime.settings.masterEnabled = true;
  return { schemaVersion: GAME_STATE_SCHEMA_VERSION, time: { tickValue: 600, dayIndex: 0, hourOfDay: 10, season: 1, date: 1 },
    master: actor(0, outside, "神社:自室"), charas: { 501: owner, 502: witness },
    flagStore: {}, money: 1000, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(), agentRuntime: runtime };
}

function visit(state: GameState, room = bedroom) {
  configurePrivateAccess(state, true);
  const approached = startSkipMove(state, [room], now, 2);
  expect(approached.done).toBe(false);
  return state.walkSession!.privateDoor!;
}

function prepareOccupation(state: GameState): void {
  configurePrivateAccess(state, true);
  const owner = state.charas[501]!;
  owner.state.CFLAG[CFLAG_ID.溜まってる度] = 1000;
  let seed = 0;
  while (createRng(deriveCheckSeed(seed, "private-occupation", 501, 10)).int(100) >= 22) seed++;
  state.privateAccess!.seed = seed;
  state.time.tickValue = 599;
  state.time.hourOfDay = 9;
}

function elapse(state: GameState, minutes: number) {
  const before = state.time.tickValue;
  advanceTimeTicks(state, minutes);
  return reprojectSchedules(state, before, state.time.tickValue, now);
}

describe("resident-owned door transitions", () => {
  it("allows a public hallway witness to relay only the visible doorway behavior while an anonymous witness and resident retain separate knowledge", () => {
    const state = fixture();
    state.charas[502]!.state.CFLAG[CFLAG_ID.认识] = 1;
    state.charas[503] = actor(503, hall);
    state.charas[503]!.state.CFLAG[CFLAG_ID.认识] = 0;
    state.charas[504] = actor(504, "神社:庭");
    visit(state);
    expect(resolvePrivateDoor(state, "door-knock", now).done).toBe(false);
    const known = getVisibleExperiences(state.acceptedExperiences!, 502).find(entry => entry.kind === "observed-action")!;
    const anonymous = getVisibleExperiences(state.acceptedExperiences!, 503).find(entry => entry.kind === "observed-action")!;
    expect(observedActionPayload(known)).toMatchObject({ detailGrade: "identified", fact: { action: "doorway", behavior: "knock" } });
    expect(observedActionPayload(anonymous)).toMatchObject({ detailGrade: "anonymous", activity: "doorway", sharePolicy: "local-only" });
    expect(known.locationIds).toEqual([hall]);
    expect(JSON.stringify(known)).not.toContain(bedroom);
    const forged = { ...known, id: "doorway-forged", sourceIds: ["doorway-forged"], payload: { ...known.payload,
      fact: { action: "doorway", behavior: "knock", residentId: 501 } } };
    expect(acceptExperience(state.acceptedExperiences!, forged).accepted).toBe(false);
    expect(JSON.stringify(anonymous)).not.toContain("主人公");
    expect(getVisibleExperiences(state.acceptedExperiences!, 501).some(entry => entry.kind === "observed-action")).toBe(false);
    expect(getVisibleExperiences(state.acceptedExperiences!, 504)).toEqual([]);

    try {
      setRelationTable({ 502: { 504: 150 }, 504: { 502: 150 } });
      state.charas[502]!.location = state.charas[504]!.location;
      state.time.tickValue = 720;
      state.time.hourOfDay = 12;
      relayOrdinaryNews(state, 601, 720, now, false);
      const report = getVisibleExperiences(state.acceptedExperiences!, 504).find(entry => entry.kind === "reported-observation")!;
      expect(reportedObservationPayload(report)).toMatchObject({ originId: observedActionPayload(known)!.originId, tellerId: 502, recipientId: 504,
        reportedContent: "主人公在门前敲门。", subjectIds: [0] });
      expect(JSON.stringify(report)).not.toContain(bedroom);
      expect(JSON.stringify(report)).not.toContain("房主");
      const restored = migrateGameState(JSON.parse(JSON.stringify(state)), state).state;
      expect(getVisibleExperiences(restored.acceptedExperiences!, 504).find(entry => entry.id === report.id)?.payload).toEqual(report.payload);
    } finally {
      setRelationTable(undefined);
    }
  });
  it("restores the upstream independent-home rule while optional gameplay is off", () => {
    const state = fixture(house, street);
    const owner = state.charas[501]!;
    expect(mapCanMove(state, house, state.master).can).toBe(true);
    owner.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(mapCanMove(state, house, state.master).can).toBe(false);
    owner.state.CFLAG[CFLAG_ID.睡眠] = 0;
    owner.location = street;
    expect(mapCanMove(state, house, state.master).can).toBe(false);
    state.charas[502]!.location = house;
    expect(mapCanMove(state, house, state.master).can).toBe(true);
    state.charas[502]!.location = street;
    owner.state.CFLAG[CFLAG_ID.同行] = 1;
    expect(mapCanMove(state, house, state.master).can).toBe(true);
    owner.state.CFLAG[CFLAG_ID.同行] = 0;
    state.master.homeLocation = house;
    expect(mapCanMove(state, house, state.master).can).toBe(true);
  });

  it("pauses at a private door, displays four ordinary options, and enters only after actual permission and action", () => {
    const state = fixture();
    state.charas[502]!.state.CFLAG[CFLAG_ID.同行] = 1;
    visit(state);
    expect(state.master.location).toBe(hall);
    expect(state.time.tickValue).toBe(600);
    const view = privateDoorView(state)!;
    expect(view.options.map(option => option.id)).toEqual(["door-knock", "door-listen", "door-try", "door-leave"]);
    expect(JSON.stringify(view)).not.toContain("房主");
    expect(mapCanMove(state, bedroom, state.master).can).toBe(false);
    expect(mapCanMove(state, bedroom, state.charas[502]!).can).toBe(false);
    expect(mapCanMove(state, bedroom, state.charas[501]!).can).toBe(true);
    expect(resolvePrivateDoor(state, "door-knock", now).done).toBe(false);
    expect(state.time.tickValue).toBe(601);
    expect(privateDoorView(state)?.options.some(option => option.id === "door-identify")).toBe(true);
    const knocked = state.acceptedExperiences!.find(entry => entry.id.includes(":knock:"));
    expect(knocked?.actorIds).toEqual([501]);
    expect(knocked?.payload.summary).not.toContain("主人公");
    resolvePrivateDoor(state, "door-identify", now);
    expect(state.time.tickValue).toBe(602);
    expect(state.master.location).toBe(hall);
    expect(privateDoorView(state)?.options.some(option => option.id === "door-enter")).toBe(true);
    expect(doorPermission(state, state.privateAccess!.doors[bedroom]!)).toBe(true);
    expect(resolvePrivateDoor(state, "door-enter", now).done).toBe(true);
    expect(state.time.tickValue).toBe(604);
    expect(state.master.location).toBe(bedroom);
    expect(state.charas[502]!.location).toBe(hall);
    expect(state.walkSession).toBeNull();
    expect(state.privateAccess!.doors[bedroom]!.permits).toEqual([]);
  });

  it("does not announce occupants or hidden results on a locked or silent door; no repeated force rerolls", () => {
    const state = fixture();
    visit(state);
    const door = state.privateAccess!.doors[bedroom]!;
    door.locked = true;
    resolvePrivateDoor(state, "door-try", now);
    expect(state.master.location).toBe(hall);
    expect(privateDoorView(state)?.text).toContain("锁着");
    const current = state.privateAccess!.doors[bedroom]!;
    const condition = `${current.version}:0:0:${hall}`;
    let seed = 0;
    while (resolveAbilityCheck(deriveCheckSeed(seed, bedroom, "force", condition), 0, 0, 14, true).grade !== "failure") seed++;
    state.privateAccess!.seed = seed;
    resolvePrivateDoor(state, "door-force", now);
    const check = privateDoorView(state)?.check;
    expect(check?.grade).toBe("failure");
    const restored = migrateGameState(JSON.parse(JSON.stringify(state)), fixture()).state;
    expect(privateDoorView(restored)?.check).toEqual(check);
    resolvePrivateDoor(restored, "door-force", now);
    expect(privateDoorView(restored)?.check).toEqual(check);
    resolvePrivateDoor(state, "door-force", now);
    expect(privateDoorView(state)?.check).toEqual(check);
    expect(state.master.location).toBe(hall);
    resolvePrivateDoor(state, "door-leave", now);
    const tick = state.time.tickValue;
    startSkipMove(state, [bedroom], now, 2);
    expect(state.time.tickValue).toBe(tick);
    resolvePrivateDoor(state, "door-listen", now);
    expect(privateDoorView(state)?.check).toBeUndefined();
    expect(privateDoorView(state)?.text).not.toContain("房主");
  });

  it("keeps lock rolls stable, persists a separately granted key and invalidates it on owner change", () => {
    const state = fixture(house, street);
    state.charas[501]!.state.CFLAG[CFLAG_ID.好感度] = 2500;
    state.charas[501]!.state.CFLAG[CFLAG_ID.信頼度] = 700;
    visit(state, house);
    const first = structuredClone(state.privateAccess!.doors[house]);
    syncPrivateDoors(state);
    expect(state.privateAccess!.doors[house]).toEqual(first);
    resolvePrivateDoor(state, "door-knock", now);
    resolvePrivateDoor(state, "door-identify", now);
    resolvePrivateDoor(state, "door-ask-key", now);
    expect(hasDoorKey(state, state.privateAccess!.doors[house]!)).toBe(true);
    expect(state.privateAccess!.doors[house]!.permits[0]?.kind).toBe("once");
    resolvePrivateDoor(state, "door-ask-regular", now);
    expect(state.privateAccess!.doors[house]!.permits[0]?.kind).toBe("unattended");
    const saved = migrateGameState(JSON.parse(JSON.stringify(state)), fixture(house, street)).state;
    expect(saved.walkSession?.privateDoor?.location).toBe(house);
    expect(saved.privateAccess!.doors[house]).toEqual(state.privateAccess!.doors[house]);
    expect(hasDoorKey(saved, saved.privateAccess!.doors[house]!)).toBe(true);
    expect(heldDoorKeys(saved)).toHaveLength(1);
    saved.charas[501]!.homeLocation = bedroom;
    saved.charas[502]!.homeLocation = house;
    expect(heldDoorKeys(saved)).toEqual([]);
    const changed = refreshPrivateDoor(saved, house)!;
    expect(changed.residents).toEqual([502]);
    expect(hasDoorKey(saved, changed)).toBe(false);
    expect(changed.permits).toEqual([]);
  });

  it("refuses private-room shortcuts and forged exits; direct scene commands open the same door instead of teleporting", () => {
    const state = fixture();
    configurePrivateAccess(state, true);
    const no = startSkipMove(state, [bedroom, "神社:壁櫥間"], now, 2);
    expect(no.done).toBe(true);
    expect(state.master.location).toBe(hall);
    expect(state.time.tickValue).toBe(600);
    const direct = applyIntent(state, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 10743 }, now);
    expect(direct.state.walkSession?.privateDoor?.location).toBe(bedroom);
    expect(direct.state.master.location).toBe(hall);
    const forged = structuredClone(state);
    forged.master.location = "神社:境内";
    expect(startSkipMove(forged, [bedroom], now, 2).done).toBe(true);
    expect(forged.master.location).toBe("神社:境内");
    expect(mapCanApproachRoom(state, "神社:小人的虫籠").can).toBe(false);
  });
});

describe("private activity windows", () => {
  it("starts at a real schedule boundary and expires without settlement, including a split wait and a saved window", () => {
    const state = fixture();
    prepareOccupation(state);
    const uninterrupted = structuredClone(state);
    const beforeExp = state.charas[501]!.state.EXP[EXP_ID.自慰経験];
    elapse(state, 1);
    const occupation = activePrivateOccupation(state, 501)!;
    expect(occupation).toMatchObject({ startsAt: 600, endsAt: 615, status: "active", location: bedroom });
    expect(doorActivity(state, state.charas[501]!, bedroom)).toBe("private");
    const save = migrateGameState(JSON.parse(JSON.stringify(state)), fixture()).state;
    expect(activePrivateOccupation(save, 501)).toEqual(occupation);
    elapse(save, 15);
    elapse(uninterrupted, 16);
    expect(save.privateAccess!.occupations).toEqual(uninterrupted.privateAccess!.occupations);
    expect(save.privateAccess!.occupations!.byActor[501]).toMatchObject({ status: "ended", closedAt: 615, reason: "elapsed" });
    expect(save.charas[501]!.state.EXP[EXP_ID.自慰経験]).toBe(beforeExp);
    expect(save.charas[501]!.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(1000);
    expect(save.charas[501]!.state.CFLAG[CFLAG_ID.オナバレ] ?? 0).toBe(0);
    expect(activePrivateOccupation(save, 501)).toBeUndefined();
  });

  it("requires actual solitude and does not reroll after repeated projection or a feature toggle", () => {
    const state = fixture();
    prepareOccupation(state);
    state.charas[502]!.location = bedroom;
    elapse(state, 1);
    expect(activePrivateOccupation(state, 501)).toBeUndefined();
    state.charas[502]!.location = hall;
    syncPrivateOccupations(state, 599, 600);
    expect(activePrivateOccupation(state, 501)).toBeUndefined();
    configurePrivateAccess(state, false);
    configurePrivateAccess(state, true);
    syncPrivateOccupations(state, 599, 600);
    expect(activePrivateOccupation(state, 501)).toBeUndefined();
    expect(state.privateAccess!.occupations!.lastWindowHour).toBe(10);
  });

  it("responds naturally to a knock, keeps private details out of the view and interrupts once at the actual threshold", () => {
    const state = fixture();
    prepareOccupation(state);
    elapse(state, 1);
    visit(state);
    const door = state.privateAccess!.doors[bedroom]!;
    grantDoorPermit(state, door, 501, "regular");
    door.locked = false;
    const knock = resolvePrivateDoor(state, "door-knock", now);
    expect(knock.done).toBe(false);
    expect(privateDoorView(state)?.text).toContain("不太方便");
    expect(JSON.stringify(privateDoorView(state))).not.toContain("private:501");
    expect(activePrivateOccupation(state, 501)).toBeDefined();
    const interrupted = resolvePrivateDoor(state, "door-try", now);
    expect(interrupted.done).toBe(true);
    expect(state.master.location).toBe(hall);
    expect(state.privateAccess!.occupations!.byActor[501]).toMatchObject({ status: "interrupted", reason: "visitor" });
    expect(state.charas[501]!.state.CFLAG[CFLAG_ID.オナバレ] ?? 0).toBe(0);
    expect(state.charas[501]!.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(1000);
    expect(JSON.stringify(state.acceptedExperiences)).not.toContain("private:501");
    expect(JSON.stringify(state.acceptedExperiences)).not.toContain("自慰");
    const saved = migrateGameState(JSON.parse(JSON.stringify(state)), fixture()).state;
    expect(saved.privateAccess!.occupations).toEqual(state.privateAccess!.occupations);
  });
});
