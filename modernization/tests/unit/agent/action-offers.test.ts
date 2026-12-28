import { afterEach, describe, expect, it } from "vitest";
import { applyAgentActionProposal, compileAgentActionOffers } from "../../../runtime/agent/action-offers.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { roomPathDistance } from "../../../runtime/world/map-distance.js";
import { ROOM_CATALOG_BY_LOCATION } from "../../../runtime/world/room-catalog.js";
import { setRelationTable } from "../../../runtime/world/relation.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

function stateWithActor() {
  const state = buildSeededGameState();
  state.master.location = "神社:境内";
  state.charas[900] = { charaNum: 900, callName: "调查者", location: "神社:境内", state: emptyCharaSlotState() };
  return state;
}

describe("bounded L1/L2 action offers", () => {
  afterEach(() => setRelationTable(null));

  it("samples at most five nearby and five other same-map destinations reproducibly", () => {
    const state = stateWithActor();
    const first = compileAgentActionOffers(state, 900).find((offer) => offer.kind === "move-self")!;
    const second = compileAgentActionOffers(state, 900).find((offer) => offer.kind === "move-self")!;
    const destinations = first.parameters[0]!.options.map((entry) => entry.id);
    const currentMapId = ROOM_CATALOG_BY_LOCATION[state.charas[900]!.location]!.mapId;

    expect(first).toEqual(second);
    expect(destinations.length).toBeLessThanOrEqual(10);
    expect(new Set(destinations).size).toBe(destinations.length);
    expect(destinations.every((location) => ROOM_CATALOG_BY_LOCATION[location]?.mapId === currentMapId)).toBe(true);
    expect(destinations.slice(0, Math.min(5, destinations.length)).every((location) => {
      const distance = roomPathDistance(state.charas[900]!.location, location);
      return distance !== null && distance > 0 && distance <= 2;
    })).toBe(true);
  });

  it("prefers same-map characters with directional compatibility above 100 and otherwise caps the fallback at ten", () => {
    const state = stateWithActor();
    state.charas = { 900: state.charas[900]! };
    const rooms = ["神社:鳥居", "神社:庭", "神社:本堂", "神社:手水舎"];
    for (let id = 1; id <= 14; id += 1) {
      state.charas[id] = { charaNum: id, callName: `角色${id}`, location: rooms[id % rooms.length]!, state: emptyCharaSlotState() };
    }
    // A cross-map character must never enter either the preferred or fallback pool.
    state.charas[99] = { charaNum: 99, callName: "远方角色", location: "人間之里:中央広場", state: emptyCharaSlotState() };
    setRelationTable({ 900: { 2: 101, 7: 180, 99: 999 } });
    const preferred = compileAgentActionOffers(state, 900).find((offer) => offer.kind === "visit-character")!;
    expect(preferred.parameters[0]!.options.map((entry) => entry.id).sort()).toEqual(["2", "7"]);

    setRelationTable(null);
    const fallback = compileAgentActionOffers(state, 900).find((offer) => offer.kind === "visit-character")!;
    expect(fallback.parameters[0]!.options).toHaveLength(10);
    expect(fallback.parameters[0]!.options.some((entry) => entry.id === "99")).toBe(false);
  });

  it("leaves movement and visit offers empty when the actor has no catalogued current map", () => {
    const state = stateWithActor();
    state.charas[900]!.location = "未建模:地点";
    state.master.location = "未建模:地点";
    const offers = compileAgentActionOffers(state, 900);
    expect(offers.some((offer) => offer.kind === "move-self" || offer.kind === "visit-character")).toBe(false);
  });

  it("settles a runtime-authored move and rejects a forged destination", () => {
    const state = stateWithActor();
    const move = compileAgentActionOffers(state, 900).find((offer) => offer.kind === "move-self")!;
    const destination = move.parameters[0]!.options[0]!.id;
    const applied = applyAgentActionProposal(state, 900, {
      version: 1,
      offerId: move.id,
      contextHash: move.contextHash,
      parameters: { destination },
    });
    expect(applied.status).toBe("applied");
    expect(applied.state.charas[900]!.location).toBe(destination);
    expect(state.charas[900]!.location).toBe("神社:境内");

    const rejected = applyAgentActionProposal(state, 900, {
      version: 1,
      offerId: move.id,
      contextHash: move.contextHash,
      parameters: { destination: "不存在:房间" },
    });
    expect(rejected.status).toBe("rejected");
    expect(rejected.state.charas[900]!.location).toBe("神社:境内");
  });

  it("turns an event interaction into an accepted fact without arbitrary state writes", () => {
    const state = stateWithActor();
    state.storyArcs = [{
      version: 1,
      id: "arc:test",
      templateId: "test",
      title: "测试事件",
      status: "active",
      phase: 1,
      participantRoles: [{ characterId: 900, roleId: "investigator" }],
      goals: [],
      acceptedFactIds: [],
      variables: {},
      beatHistory: [],
      nextOpportunities: [],
      deadlineTick: state.time.tickValue + 300,
      createdAtTick: state.time.tickValue,
      updatedAtTick: state.time.tickValue,
    }];
    state.activeEventContext = {
      version: 1,
      eventId: "event:test",
      arcId: "arc:test",
      beatId: "investigate",
      participantIds: [0, 900],
      objective: "调查当前异常",
      actorRole: "investigator",
      visibleFactIds: [],
      revealableFactIds: [],
      forbiddenClaims: [],
      allowedIntentIds: ["investigate-current-location"],
      completionFactIds: [],
      openedAtTick: state.time.tickValue,
      expiresAtTick: state.time.tickValue + 300,
    };
    const eventOffer = compileAgentActionOffers(state, 900).find((offer) => offer.kind === "event-intent")!;
    const result = applyAgentActionProposal(state, 900, {
      version: 1,
      offerId: eventOffer.id,
      contextHash: eventOffer.contextHash,
      parameters: { intentId: "investigate-current-location" },
    });
    expect(result.status).toBe("applied");
    expect(result.state.storyArcs![0]!.acceptedFactIds).toContain("event-intent:investigate-current-location");
    expect(result.state.acceptedAgentActionIds).toContain(eventOffer.idempotencyKey);
  });

  it("lets the character choose one runtime-listed date destination and keeps it canonical", () => {
    const state = stateWithActor();
    state.charas[900]!.state.TALENT[TALENT_ID.恋慕] = 1;
    state.charas[900]!.state.CFLAG[CFLAG_ID.好感度] = 5000;
    state.charas[900]!.state.CFLAG[CFLAG_ID.信頼度] = 500;
    const date = compileAgentActionOffers(state, 900).find((offer) => offer.kind === "request-partner-led-date")!;
    const destination = "人間之里";
    expect(date.parameters[0]!.options.map((entry) => entry.id)).toContain(destination);
    const result = applyAgentActionProposal(state, 900, {
      version: 1,
      offerId: date.id,
      contextHash: date.contextHash,
      parameters: { destination },
    });
    expect(result.status).toBe("applied");
    expect(result.state.worldEvents.find((event) => event.kind === "date-plan")).toMatchObject({
      phase: "scheduled",
      partner: 900,
      location: destination,
      controller: "partner",
    });
  });
});
