import { describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { createAgentRuntimeState } from "../../../runtime/agent/init.js";
import { advanceClock } from "../../../runtime/world/clock.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { withAiPresentation } from "../../../runtime/state/original-effects.js";
import * as settlement from "../../../runtime/state/settlement.js";
import * as ids from "../../../runtime/state/settlement-ids.js";
import * as arithmetic from "../../../runtime/state/settlement-math.js";
import * as recovery from "../../../runtime/state/base-recovery.js";
import * as clothing from "../../../runtime/state/clothing-write.js";
import * as exposure from "../../../runtime/state/clothing-exposure.js";
import { TFLAG_ID } from "../../../runtime/state/tflag.js";

describe("shared settlement primitives", () => {
  it("keeps the existing entry points bound to the same definitions", () => {
    for (const [name, value] of Object.entries({ ...ids, ...arithmetic, ...recovery, TFLAG_ID })) {
      expect(settlement[name as keyof typeof settlement], name).toBe(value);
    }
    for (const [name, value] of Object.entries(exposure)) {
      expect(clothing[name as keyof typeof clothing], name).toBe(value);
    }
  });

  it.each(["original", "presentation", "agent"] as const)(
    "command and world clocks settle the same midnight once in %s mode", mode => {
      const state = withAiPresentation(buildSeededGameState(), mode === "presentation");
      state.agentRuntime = createAgentRuntimeState();
      state.agentRuntime.settings.masterEnabled = mode === "agent";
      state.master.location = "神社:境内";
      state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
      const markers = state.charas[1].state.TCVAR;
      markers[ids.TCVAR_ID.会話累計] = 106;
      markers[ids.TCVAR_ID.糖] = 12;
      state.time = { ...state.time, tickValue: 1439, dayIndex: 0, hourOfDay: 23 };
      const direct = structuredClone(state);
      const events = advanceClock(direct, 5, () => 0).events;
      const commandEvents = settlement.advanceTimeTicks(state, 5);
      expect(state.time.dayIndex).toBe(1);
      expect(commandEvents).toEqual(events.filter(e => e.kind === "NARRATION"));
      expect(state).toEqual(direct);
    },
  );

  it("preserves the clock's original-only cooldown and universal effect timers", () => {
    const state = buildSeededGameState();
    state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
    const { 会話累計, 会話不能, 糖 } = ids.TCVAR_ID;
    const markers = state.charas[1].state.TCVAR;
    markers[会話累計] = 104;
    markers[糖] = 10;
    const ai = withAiPresentation(structuredClone(state), true);
    recovery.decrementEffectTimers(state, 5);
    settlement.decrementEffectTimers(ai, 5);
    expect(markers).toMatchObject({ [会話累計]: 99, [会話不能]: 1, [糖]: 5 });
    expect(ai.charas[1]!.state.TCVAR).toMatchObject({ [会話累計]: 104, [糖]: 5 });
    recovery.decrementEffectTimers(state, 99);
    expect(markers).toMatchObject({ [会話累計]: 0, [会話不能]: 0, [糖]: 0 });
  });
});
