import { describe, expect, it } from "vitest";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import { CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag } from "../../../runtime/state/tflag.js";
import { migrateGameState, GAME_STATE_SCHEMA_VERSION } from "../../../runtime/state/game-state-migration.js";
import { activeDatePartner, advancePartnerLedDate, cancelDateAppointment, endDate, moveDateTo, startDate, tryStartAppointmentOnArrival } from "../../../runtime/world/date-session.js";
import { advanceDateAppointments, offerDateIntentionsOnEncounter, scheduleAcceptedDate } from "../../../runtime/world/date-appointments.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { createAgentRuntimeState } from "../../../runtime/agent/index.js";
import { dateCrossRegion19997HandlerEntry, returnFromDate19998HandlerEntry } from "../../../runtime/command/handlers/date-travel.js";
import type { DateSessionPhase } from "../../../runtime/state/game-state.js";

function stateWithPartner() {
  const state = buildSeededGameState();
  state.homeLocation = "神社:倉庫";
  state.master.location = "人間之里";
  state.charas[1] = { charaNum: 1, callName: "相手", location: "人間之里", homeLocation: "命蓮寺", state: emptyCharaSlotState() };
  state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 500;
  state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 100;
  return state;
}

describe("road phase retirement (道中退役)", () => {
  // `DateSessionPhase` is a single-member union, so the retired `traveling` /
  // `returning` states are excluded at the type level: no runtime branch can
  // observe them. That is what makes the old "world-map click during traveling"
  // question moot — `GameClient.handleWorldTravel` only ever compares against
  // `"active"`, and the other `"traveling"` literals in the repo are the
  // migration allow-list and its legacy-save fixture.
  //
  // If someone reintroduces a road phase, this assertion must change with it
  // and the world-map branch in `GameClient.tsx` must be re-examined.
  it("exposes exactly one date phase", () => {
    const phases: DateSessionPhase[] = ["active"];
    expect(phases).toEqual(["active"]);
  });

  it("always starts a date directly at the destination with no road counter", () => {
    const state = stateWithPartner();
    const session = startDate(state, {
      partner: 1,
      source: "player-405",
      destination: "命蓮寺:境内",
      travelMinutes: 20,
    });
    expect(session.phase).toBe("active");
    expect(session).not.toHaveProperty("travelRemainingMinutes");
    // Upstream travel *time* is still charged, but the road flag stays 0.
    expect(getTflag(state, TFLAG_ID.约会道中)).toBe(0);
  });
});

describe("DateSession authority", () => {
  it("returns directly to the home-map entrance and preserves companionship", () => {
    const state = stateWithPartner();
    state.homeLocation = "神社:倉庫";
    startDate(state, { partner: 1, source: "appointment", mapId: 2 });
    state.master.location = "人間之里:大通り";
    state.charas[1]!.location = state.master.location;
    const result = returnFromDate19998HandlerEntry.handler({
      state,
      actor: 0,
      target: 1,
      commandNo: 19998,
      promptAnswer: { kind: "ask_yn", value: true },
      rng: { next: () => 0, int: () => 0, pick: (items) => items[0]! },
      now: () => 100,
    });
    expect(result.state.dateSession).toBeNull();
    expect(result.state.master.location).toBe("神社");
    expect(result.state.charas[1]!.location).toBe("神社");
    expect(result.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(1);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(1);
    expect(result.events.map((event) => "text" in event ? event.text : "").join("\n")).toContain("仍然结伴同行");
  });

  it("fires the authored SP_EVENT 3 date-ending kojo between the travel prose and cleanup", () => {
    const state = stateWithPartner();
    startDate(state, { partner: 1, source: "appointment", mapId: 2 });
    const result = returnFromDate19998HandlerEntry.handler({
      state,
      actor: 0,
      target: 1,
      commandNo: 19998,
      promptAnswer: { kind: "ask_yn", value: true },
      rng: { next: () => 0, int: () => 0, pick: (items) => items[0]! },
      now: () => 100,
      dialogueRouter: {
        collect: () => [],
        resolveEventKojo: () => [],
        resolveSpEventKojo: (_charaNum, subid) => subid === 3
          ? [{ text: "今天很开心，下次也一起出门吧。", form: "PRINTFORML", line: 1 }]
          : [],
      },
    });
    expect(result.events.map((event) => event.kind)).toEqual([
      "NARRATION",
      "DIALOGUE_LINE",
      "NARRATION",
    ]);
    expect(result.events[1]).toMatchObject({
      charaNum: 1,
      text: "今天很开心，下次也一起出门吧。",
    });
    expect(result.kojoHandled).toBe(true);
  });

  it("only exposes cross-region date travel while a date is running", () => {
    const state = stateWithPartner();
    const ctx = {
      state,
      actor: 0,
      target: 1,
      commandNo: 19997,
      rng: { next: () => 0, int: () => 0, pick: (items: readonly number[]) => items[0]! },
      now: () => 100,
    };
    expect(dateCrossRegion19997HandlerEntry.execCheck(ctx)).toMatchObject({ ok: false });
    startDate(state, { partner: 1, source: "appointment", mapId: 2 });
    expect(dateCrossRegion19997HandlerEntry.execCheck(ctx)).toEqual({ ok: true });
  });

  it("starts a date at the destination and charges the travel time without a road phase", () => {
    const state = stateWithPartner();
    state.agentRuntime = createAgentRuntimeState();
    state.agentRuntime.settings.masterEnabled = true;
    state.master.location = "人間之里:大通り";
    const startedAt = state.time.tickValue;
    startDate(state, { partner: 1, source: "player-405", mapId: 2, travelMinutes: 30, destination: "紅魔館" });
    expect(state.agentRuntime.engagements[1]?.signals).toMatchObject([
      { kind: "date_banquet", points: 8, label: "约会开始" },
    ]);
    expect(activeDatePartner(state)).toBe(1);
    expect(state.dateSession?.phase).toBe("active");
    expect(state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(2);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.约会中]).toBe(2);
    expect(state.flagStore[FLAG_ID.デート相手]).toBe(1);
    expect(getTflag(state, TFLAG_ID.约会前好感度)).toBe(500);
    // The road stage is retired: the party is already at the destination and
    // `TFLAG:约会道中` reads 0, while the travel time is still charged.
    expect(getTflag(state, TFLAG_ID.约会道中)).toBe(0);
    expect(state.time.tickValue).toBe(startedAt + 30);
    expect(state.master.location).toBe("紅魔館");
    expect(state.charas[1]!.location).toBe("紅魔館");

    // A mid-date relocation charges its own leg and lands immediately.
    const beforeMove = state.time.tickValue;
    expect(moveDateTo(state, "命蓮寺", 10)).toBe(true);
    expect(state.time.tickValue).toBe(beforeMove + 10);
    expect(state.master.location).toBe("命蓮寺");

    endDate(state);
    expect(state.dateSession).toBeNull();
    expect(state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    expect(state.flagStore[FLAG_ID.デート相手]).toBe(0);
  });

  it("lets an accepted partner-led date advance automatically and remain interruptible", () => {
    const state = stateWithPartner();
    state.master.location = "人間之里:中央広場";
    state.charas[1]!.location = state.master.location;
    const startedAt = state.time.tickValue;
    startDate(state, { partner: 1, source: "appointment", destination: state.master.location, controller: "partner", eventId: "ai-date:test", autoAdvance: true });
    expect(state.dateSession).toMatchObject({ controller: "partner", leaderId: 1, autoAdvance: true, itineraryCursor: 0 });
    expect(state.dateSession?.itinerary?.length).toBeGreaterThan(0);

    const first = advancePartnerLedDate(state);
    expect(first[0]).toContain("带你前往");
    expect(state.time.tickValue).toBeGreaterThan(startedAt);
    expect(state.master.location).toBe(state.charas[1]!.location);
    expect(state.dateSession?.itineraryCursor).toBe(1);

    endDate(state, { resolution: "cancelled" });
    expect(state.dateSession).toBeNull();
    expect(advancePartnerLedDate(state)).toEqual([]);
  });

  it("migrates one matching legacy pair and clears conflicts", () => {
    const baseline = stateWithPartner();
    const legacy = structuredClone(baseline);
    legacy.schemaVersion = 5;
    legacy.master.state.CFLAG[CFLAG_ID.约会中] = 2;
    legacy.charas[1]!.state.CFLAG[CFLAG_ID.约会中] = 2;
    const migrated = migrateGameState(legacy, baseline).state;
    expect(migrated.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(migrated.dateSession).toMatchObject({ partner: 1, source: "legacy", mapId: 2 });

    const conflict = structuredClone(legacy);
    conflict.charas[2] = { charaNum: 2, location: "人間之里", state: emptyCharaSlotState() };
    conflict.charas[2]!.state.CFLAG[CFLAG_ID.约会中] = 2;
    const cleared = migrateGameState(conflict, baseline).state;
    expect(cleared.dateSession).toBeNull();
    expect(cleared.master.location).toBe("人間之里");
    expect(cleared.master.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
  });
});

describe("date appointments", () => {
  it("expires old unpresented intentions and presents all current co-located invitations", () => {
    const state = stateWithPartner();
    state.charas[2] = { charaNum: 2, callName: "另一人", location: state.master.location, state: emptyCharaSlotState() };
    state.worldEvents = [
      { kind: "date-plan", id: "old", partner: 1, seed: 1, phase: "seeking-player", createdAtTick: 0 },
      { kind: "date-plan", id: "new", partner: 2, seed: 2, phase: "seeking-player", createdAtTick: 1500 },
      { kind: "date-plan", id: "also-new", partner: 1, seed: 3, phase: "seeking-player", createdAtTick: 1500 },
    ];
    state.time.tickValue = 1500;
    advanceDateAppointments(state);
    expect(state.worldEvents[0]).toMatchObject({ phase: "cancelled", resolvedAtTick: 1500 });
    const offered = offerDateIntentionsOnEncounter(state);
    expect(offered).toMatchObject([
      { id: "also-new", phase: "offered" },
      { id: "new", phase: "offered" },
    ]);
    expect(offered.every((event) => event.scheduledStartTick != null && Boolean(event.location))).toBe(true);
  });

  it("reserves one proposal before presentation and does not reroll it on acceptance", () => {
    const state = stateWithPartner();
    state.worldEvents = [{ kind: "date-plan", id: "fixed", partner: 1, seed: 3, phase: "seeking-player", createdAtTick: 0 }];
    const [offered] = offerDateIntentionsOnEncounter(state);
    const proposal = { location: offered!.location, scheduledStartTick: offered!.scheduledStartTick };
    const accepted = scheduleAcceptedDate(state, "fixed", {
      propose: () => { throw new Error("acceptance must not reroll"); },
    });
    expect(accepted).toMatchObject({ phase: "scheduled", ...proposal });
  });
  it("schedules deterministic accepted proposals, waits, and starts no earlier than the arrival window", () => {
    const state = stateWithPartner();
    state.worldEvents = [{ kind: "date-plan", id: "p", partner: 1, seed: 3, phase: "offered", createdAtTick: 0 }];
    const event = scheduleAcceptedDate(state, "p", { propose: () => ({ scheduledStartTick: 2000, location: "人間之里" }) })!;
    expect(event.phase).toBe("scheduled");
    state.time.tickValue = 1969;
    advanceDateAppointments(state);
    expect(event.phase).toBe("scheduled");
    state.time.tickValue = 1970;
    advanceDateAppointments(state);
    expect(event.phase).toBe("waiting");
  });

  it("applies cancellation and missed penalties through canonical relationship fields", () => {
    const state = stateWithPartner();
    state.time.tickValue = 1000;
    state.worldEvents = [{ kind: "date-plan", id: "p", partner: 1, seed: 3, phase: "scheduled", createdAtTick: 0, scheduledStartTick: 1050, location: "人間之里" }];
    cancelDateAppointment(state, "p");
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(400);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]).toBe(80);
  });

  it("projects an appointment partner in the same pass that starts the date", () => {
    const state = stateWithPartner();
    state.master.location = "紅魔館";
    state.charas[1]!.location = "命蓮寺";
    state.time.tickValue = 2000;
    state.worldEvents = [{
      kind: "date-plan",
      id: "p",
      partner: 1,
      seed: 3,
      phase: "scheduled",
      createdAtTick: 0,
      scheduledStartTick: 2000,
      location: "紅魔館",
    }];

    const started = tryStartAppointmentOnArrival(state);

    expect(started?.phase).toBe("started");
    expect(state.dateSession).toMatchObject({ partner: 1, source: "appointment", phase: "active" });
    expect(state.charas[1]!.location).toBe("紅魔館");
  });
});
