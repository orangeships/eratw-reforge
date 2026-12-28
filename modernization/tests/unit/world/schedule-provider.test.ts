/**
 * Schedule-provider seam — the runtime hook a future agent runtime plugs into.
 * Pins: (1) the default `agentOverrideProvider` honors a registered
 * OVERRIDE_SCHEDULE's active agent slot (location = slot.activity), gated by
 * @MAP_CAN_MOVE_0; (2) a barred override is dropped → null (deterministic
 * fallback); (3) no active slot / no override → null (deterministic fallback);
 * (4) PROPOSE_DIALOGUE candidates are stored + retrievable (sideband, never
 * auto-applied). No LLM, no RNG — the provider only forwards a stated location.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  agentOverrideProvider,
  registerScheduleOverride,
  clearScheduleOverrides,
  registerDialogueCandidate,
  getProposedDialogue,
  clearDialogueCandidates,
  setScheduleProvider,
} from "../../../runtime/world/schedule-provider.js";
import { TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type GameState,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import type { CharacterSchedule } from "../../../schemas/types.js";
import { createAgentRuntimeState, ensureCognitiveState } from "../../../runtime/agent/init.js";
import { compileHardBlocks, hashPlanContext } from "../../../runtime/agent/plan-compiler.js";

function slot(charaNum: number, location: string, mutate?: (s: CharaSlot) => void): CharaSlot {
  const sl: CharaSlot = {
    charaNum,
    callName: `#${charaNum}`,
    location,
    homeLocation: location,
    state: emptyCharaSlotState(),
  };
  mutate?.(sl);
  return sl;
}

function stateWith(charas: CharaSlot[], masterLoc = "神社:居間"): GameState {
  return {
    time: { tickValue: 600, dayIndex: 0, hourOfDay: 10, date: 1, season: 1 },
    master: { charaNum: 0, location: masterLoc, state: emptyCharaSlotState() },
    charas: Object.fromEntries(charas.map((c) => [c.charaNum, c])),
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function agentSchedule(charaNum: number, slots: Array<[number, number, string]>): CharacterSchedule {
  return {
    charaNum,
    slots: slots.map(([startTime, endTime, activity]) => ({
      startTime,
      endTime,
      activity,
      source: "agent" as const,
    })),
  };
}

beforeEach(() => {
  clearScheduleOverrides();
  clearDialogueCandidates();
  setScheduleProvider(agentOverrideProvider);
});

describe("agentOverrideProvider — active agent slot overrides location", () => {
  it("uses the destination persisted in an accepted plan instead of following a moving visit target", () => {
    const s = stateWith([slot(1, "神社:居間"), slot(2, "魔法之森:入口")]);
    s.agentRuntime = createAgentRuntimeState();
    s.agentRuntime.settings.masterEnabled = true;
    const cognition = ensureCognitiveState(s.agentRuntime, 1);
    cognition.currentPlan = {
      dayIndex: 0,
      acceptedAtTick: 500,
      contextHash: hashPlanContext(compileHardBlocks(s, 1, 0)),
      selections: [{
        candidateId: "visit:2",
        kind: "visit",
        location: "神社:境内",
        windowStart: 480,
        windowEnd: 720,
      }],
    };
    expect(agentOverrideProvider.decideLocation(s, 1, 600)).toBe("神社:境内");
    s.charas[2].location = "冥界:白玉楼";
    expect(agentOverrideProvider.decideLocation(s, 1, 600)).toBe("神社:境内");
  });

  it("returns the active slot's activity as the location", () => {
    // tick 600 = 10:00; slot [480, 720) = 08:00-12:00 is active.
    const reimu = slot(1, "神社:居間");
    const s = stateWith([reimu]);
    registerScheduleOverride(1, agentSchedule(1, [[480, 720, "神社:境内"]]));
    expect(agentOverrideProvider.decideLocation(s, 1, 600)).toBe("神社:境内");
  });

  it("returns null when no slot is active at the tick (defer to deterministic)", () => {
    const reimu = slot(1, "神社:居間");
    const s = stateWith([reimu]);
    // slot [480,720); tick 800 (13:20) is outside → no active slot.
    registerScheduleOverride(1, agentSchedule(1, [[480, 720, "神社:境内"]]));
    expect(agentOverrideProvider.decideLocation(s, 1, 800)).toBeNull();
  });

  it("returns null when no override is registered for the chara", () => {
    const s = stateWith([slot(1, "神社:居間")]);
    expect(agentOverrideProvider.decideLocation(s, 1, 600)).toBeNull();
  });

  it("wraps midnight (a slot crossing 00:00 is active before AND after)", () => {
    const reimu = slot(1, "神社:居間");
    const s = stateWith([reimu]);
    // slot [1380, 480) = 23:00-08:00 wraps midnight.
    registerScheduleOverride(1, agentSchedule(1, [[1380, 480, "神社:境内"]]));
    expect(agentOverrideProvider.decideLocation(s, 1, 1420)).toBe("神社:境内"); // 23:40
    expect(agentOverrideProvider.decideLocation(s, 1, 300)).toBe("神社:境内"); // 05:00
    expect(agentOverrideProvider.decideLocation(s, 1, 700)).toBeNull(); // 11:40, outside
  });
});

describe("agentOverrideProvider — @MAP_CAN_MOVE_0 validator on schedule moves", () => {
  it("drops an override into a barred room (non-小人 → 虫籠) → null (deterministic fallback)", () => {
    // 霊夢 (体型 0) cannot enter 小人の虫籠 per @MAP_CAN_MOVE_0. The agent
    // override must not bypass that gate — it returns null so the deterministic
    // model runs instead. (This is the AGENTs.md "intent passes the validator"
    // rule applied to schedule-driven moves.)
    const reimu = slot(1, "神社:居間"); // 体型 unset → 0, not 小人
    const s = stateWith([reimu]);
    registerScheduleOverride(1, agentSchedule(1, [[480, 720, "神社:小人的虫籠"]]));
    expect(agentOverrideProvider.decideLocation(s, 1, 600)).toBeNull();
  });

  it("honors the override for a 小人 chara into 虫籠 (gate permits)", () => {
    const shinmyou = slot(71, "神社:居間", (sl) => {
      sl.state.TALENT[TALENT_ID.体型] = -5; // 小人
    });
    const s = stateWith([shinmyou]);
    registerScheduleOverride(71, agentSchedule(71, [[480, 720, "神社:小人的虫籠"]]));
    expect(agentOverrideProvider.decideLocation(s, 71, 600)).toBe("神社:小人的虫籠");
  });
});

describe("PROPOSE_DIALOGUE candidate registry (sideband, never auto-applied)", () => {
  it("stores a candidate retrievable by charaNum, null when absent", () => {
    expect(getProposedDialogue(1)).toBeNull();
    registerDialogueCandidate(1, {
      charaNum: 1,
      alternatives: [{ text: "「……あら？」", kojoFile: "kojo/K1.ERB", lineRange: null }],
    });
    const got = getProposedDialogue(1);
    expect(got).not.toBeNull();
    expect(got!.alternatives[0]!.text).toBe("「……あら？」");
  });
});
