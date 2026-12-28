import { describe, expect, it } from "vitest";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import { CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import {
  chkDateNow,
  mapIdOfLocation,
} from "../../../runtime/world/location-predicates.js";
import {
  ODEKAKE_DESTINATIONS,
  ODEKAKE_MAP_ID_VILLAGE,
  enterOdekake,
  leaveOdekake,
  cleanGroupDates,
  endOdekakeIfReturningHome,
} from "../../../runtime/world/odekake.js";
import { GENERATED_MAP_ID_BY_PREFIX } from "../../../runtime/world/generated-map-prefixes.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { TFLAG_ID, getTflag } from "../../../runtime/state/tflag.js";
import { endDate, startDate } from "../../../runtime/world/date-session.js";

function datingState() {
  const state = buildSeededGameState();
  state.homeLocation = "神社:自室";
  state.master.location = "神社:居間";
  state.master.homeLocation = "神社:自室";
  state.charas[1] = {
    charaNum: 1,
    callName: "霊夢",
    location: "神社:居間",
    homeLocation: "神社:客間",
    state: emptyCharaSlotState(),
  };
  return state;
}

describe("CHK_DATENOW / MAPID helpers", () => {
  it("treats MAIN_MAP(0) as not dating and mapId=2 as dating", () => {
    expect(chkDateNow(0)).toBe(false);
    expect(chkDateNow(null)).toBe(false);
    expect(chkDateNow(ODEKAKE_MAP_ID_VILLAGE)).toBe(true);
  });

  it("resolves the built region prefixes to upstream MAPID values", () => {
    expect(mapIdOfLocation("神社:居間")).toBe(0);
    expect(mapIdOfLocation("人間之里:中央広場")).toBe(2);
    expect(mapIdOfLocation("迷いの竹林")).toBe(4);
    expect(mapIdOfLocation("霧の湖")).toBe(3);
  });
});

describe("ODEKAKE state core", () => {
  it("ordinary outing is independent from date state and supports maps 0-10", () => {
    const state = datingState();
    const dest = ODEKAKE_DESTINATIONS.find((item) => item.mapId === 2)!;

    const entered = enterOdekake(state, ODEKAKE_MAP_ID_VILLAGE, [1]);

    expect(entered).toBe(dest);
    expect(state.outing?.mapId).toBe(2);
    expect(state.dateSession).toBeUndefined();
    expect(state.master.state.CFLAG[CFLAG_ID.约会中] ?? 0).toBe(0);
    expect(state.master.location).toBe(dest.representativeLocation);
    expect(state.charas[1]!.location).toBe(dest.representativeLocation);
    expect(ODEKAKE_DESTINATIONS.map((item) => item.mapId)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("lands every generated map destination on a canonical navigable root", () => {
    for (const destination of ODEKAKE_DESTINATIONS.filter((item) => item.mapId >= 5)) {
      const root = destination.representativeLocation.split(":")[0]!;
      expect(GENERATED_MAP_ID_BY_PREFIX[root], destination.label).toBe(destination.mapId);
    }
  });

  it("leaveOdekake clears date state and returns participants home", () => {
    const state = datingState();
    enterOdekake(state, ODEKAKE_MAP_ID_VILLAGE, [1]);
    startDate(state, { partner: 1, source: "player-405", mapId: 2 });
    state.master.state.CFLAG[CFLAG_ID.同行] = 60;
    state.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;

    leaveOdekake(state);

    expect(state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    expect(state.master.state.CFLAG[CFLAG_ID.同行]).toBe(0);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(0);
    expect(state.master.location).toBe("神社:自室");
    expect(state.charas[1]!.location).toBe("神社:客間");
    expect(state.flagStore[FLAG_ID.デート相手]).toBe(0);
    expect(getTflag(state, TFLAG_ID.约会道中)).toBe(0);
  });
});

describe("Slice O4 — endOdekakeIfReturningHome + cleanGroupDates", () => {
  it("cleanGroupDates is a faithful no-op stub (MOREDATE deferred)", () => {
    const state = datingState();
    expect(cleanGroupDates(state)).toBe(false);
  });

  it("endOdekakeIfReturningHome is a no-op when not on a date", () => {
    const state = datingState();
    // Master at 神社:居間 (MAIN_MAP), not dating.
    expect(endOdekakeIfReturningHome(state, "神社:自室")).toBe(false);
    expect(state.master.state.CFLAG[CFLAG_ID.约会中] ?? 0).toBe(0);
  });

  it("endOdekakeIfReturningHome is a no-op when dest is a date map", () => {
    const state = datingState();
    enterOdekake(state, ODEKAKE_MAP_ID_VILLAGE, [1]);
    startDate(state, { partner: 1, source: "player-405", mapId: 2 });
    // Moving to another 人間之里 room — date continues.
    expect(endOdekakeIfReturningHome(state, "人間之里:中央広場")).toBe(false);
    expect(state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(ODEKAKE_MAP_ID_VILLAGE);
    expect(state.flagStore[FLAG_ID.デート相手]).toBe(1);
  });

  it("entering map 0 does not end an active date", () => {
    const state = datingState();
    enterOdekake(state, ODEKAKE_MAP_ID_VILLAGE, [1]);
    startDate(state, { partner: 1, source: "player-405", mapId: 2 });
    const fired = endOdekakeIfReturningHome(state, "神社:自室");
    expect(fired).toBe(false);
    expect(state.dateSession?.partner).toBe(1);
  });

  it("explicit endDate clears mirrors and returns both participants home", () => {
    const state = datingState();
    enterOdekake(state, ODEKAKE_MAP_ID_VILLAGE, [1]);
    startDate(state, { partner: 1, source: "player-405", mapId: 2 });
    endDate(state, { returnHome: true });
    expect(state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    expect(state.master.location).toBe("神社:自室");
  });
});
