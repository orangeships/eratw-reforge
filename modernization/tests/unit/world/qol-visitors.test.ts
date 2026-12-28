import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { selectQolVisitorTarget, qolVisitorFallbackAreas } from "../../../runtime/world/qol-visitors.js";
import { canMoveToQolRoom, qolVisitorRoomsForArea, setCharaMoveSpotTable } from "../../../runtime/world/chara-move-spots.js";
import { emptyCharaSlotState, type CharaSlot, type GameState } from "../../../runtime/state/game-state.js";
import { ABL_ID, CFLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { setRelationTable } from "../../../runtime/world/relation.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";
import { stateFieldDefinition } from "../../../runtime/state/state-field-registry.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function bundlePath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..", "..", "..", "..", "web", "app", "game", "chara-move-spots.bundle.json");
}

function makeSlot(charaNum: number, location = "人間之里:長屋前"): CharaSlot {
  return { charaNum, location, homeLocation: location, callName: `#${charaNum}`, state: emptyCharaSlotState() };
}

function makeState(visitor: CharaSlot, residents: CharaSlot[] = []): GameState {
  const homeLocation = "神社:居間";
  return {
    time: { tickValue: 480, dayIndex: 3, hourOfDay: 8, date: 1, season: 1 },
    master: { charaNum: 0, location: homeLocation, homeLocation, state: emptyCharaSlotState() },
    charas: Object.fromEntries([visitor, ...residents].map((slot) => [slot.charaNum, slot])),
    homeLocation,
    flagStore: {}, money: 0, yogore: {}, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("QOL visitor target selection", () => {
  const previousBundle = JSON.parse(readFileSync(bundlePath(), "utf8"));

  beforeAll(() => {
    setCharaMoveSpotTable(previousBundle as Parameters<typeof setCharaMoveSpotTable>[0]);
  });
  afterAll(() => {
    setCharaMoveSpotTable(null);
    setRelationTable(null);
  });

  it("uses per-character CASE 7 area preference and CASE 4 room exclusions", () => {
    setRelationTable({});
    const visitor = makeSlot(1);
    const state = makeState(visitor);
    const point = selectQolVisitorTarget(state, visitor, 0);
    expect([1, 2, 4, 9, 10, 24]).toContain(point);
    expect(canMoveToQolRoom(1, 30)).toBe(false);
  });

  it("uses the upstream fallback area sequence, including its duplicate arch entry", () => {
    setRelationTable({});
    const visitor = makeSlot(67);
    expect(qolVisitorFallbackAreas(visitor, 0)).toEqual([10, 20, 30, 40, 10]);
  });

  it("retains the original shrine-area weights and registers the target as a TCVAR field", () => {
    expect(qolVisitorRoomsForArea(10)).toEqual([
      { roomId: 1, weight: 5 },
      { roomId: 24, weight: "cleanliness" },
    ]);
    expect(stateFieldDefinition("TCVAR", "INITIAL_VISITATION_POINT")).toMatchObject({
      id: TCVAR_ID.INITIAL_VISITATION_POINT,
      authority: "visitor-navigation",
      resetOwner: "visitor-arrival-or-destination-reached",
    });
  });

  it("includes eligible shrine residents with the upstream relation weight", () => {
    const visitor = makeSlot(67);
    const resident = makeSlot(1, "神社:境内");
    resident.state.CFLAG[CFLAG_ID.神社在住] = 1;
    setRelationTable({ 67: { 1: 200 } });
    const state = makeState(visitor, [resident]);
    setCharaMoveSpotTable({
      generatedAt: "test", spotNames: [], byChara: {}, blockedRoomsByChara: {}, qolAreaDestinations: {},
    });
    expect(selectQolVisitorTarget(state, visitor, 0)).toBe(-1);
  });

  it("shares an existing companion target without rerolling", () => {
    const visitor = makeSlot(67);
    const companion = makeSlot(1);
    companion.state.TCVAR[TCVAR_ID.INITIAL_VISITATION_POINT] = 24;
    const state = makeState(visitor, [companion]);
    expect(selectQolVisitorTarget(state, visitor, 0, 1)).toBe(24);
  });

  it("applies education and race gates from the character state", () => {
    setRelationTable({});
    const visitor = makeSlot(67);
    visitor.state.ABL[ABL_ID.教養] = 3;
    visitor.state.TALENT[TALENT_ID.妖精] = 1;
    const areas = qolVisitorFallbackAreas(visitor, 0);
    expect(areas).toEqual([10, 20, 30, 40, 10, 50, 60]);
  });

  it("enters through the base entrance and walks toward its weighted room target", () => {
    setRelationTable({});
    const visitor = makeSlot(67);
    visitor.state.CFLAG[CFLAG_ID.来訪時間] = 480;
    visitor.state.CFLAG[CFLAG_ID.帰宅時間] = 1080;
    visitor.state.CFLAG[CFLAG_ID.拠点来訪] = 1;
    setCharaMoveSpotTable({
      generatedAt: "test",
      spotNames: [],
      byChara: { 67: { pIds: [10], wildcard: false } },
      blockedRoomsByChara: {},
      qolAreaDestinations: { 10: [{ roomId: 4, weight: 10 }] },
    });
    const state = makeState(visitor);

    reprojectSchedules(state, 479, 480, () => 1718467200000);
    expect(visitor.location).toBe("神社:参道");
    expect(visitor.state.TCVAR[TCVAR_ID.INITIAL_VISITATION_POINT]).toBe(4);

    reprojectSchedules(state, 480, 600, () => 1718467200000);
    expect(visitor.location).toBe("神社:境内");
    reprojectSchedules(state, 600, 720, () => 1718467200000);
    expect(visitor.state.TCVAR[TCVAR_ID.INITIAL_VISITATION_POINT] ?? 0).toBe(0);
    expect(visitor.location).not.toBe("神社:参道");
  });
});
