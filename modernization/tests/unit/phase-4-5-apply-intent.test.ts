import { describe, it, expect } from "vitest";
import { applyIntent } from "../../runtime/intent/index.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../schemas/mock.js";
import type { AgentIntent, Narration } from "../../schemas/types.js";

const FIXED_NOW = () => 1718467200000;

function makeState(masterLocation = "神社"): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: masterLocation, state: emptyCharaSlotState() },
    charas: {},
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function issue(commandNo: number): AgentIntent {
  return { kind: "ISSUE_COMMAND", actor: 0, commandNo };
}

describe("Phase 7.3 — applyIntent 700-series MOVE handlers (real, replaces 4.5B mock)", () => {
  it("a move command sets master.location and appends a NARRATION", () => {
    const s = makeState("神社");
    const out = applyIntent(s, issue(10702), FIXED_NOW); // 10702 -> 人間之里
    expect(out.state.master.location).toBe("人間之里");
    const narration = out.appended.find((e): e is Narration => e.kind === "NARRATION");
    // 刀二: %CALLNAME tokens are resolved at the applyIntent boundary.
    expect(narration?.text).toBe(`玩家 移动到 人間之里。`);
    // COMMAND_ISSUED is logged too.
    expect(out.appended.some((e) => e.kind === "COMMAND_ISSUED")).toBe(true);
  });

  it("resolves %CALLNAME:MASTER% to the player's custom name (state-first)", () => {
    // Regression: the opening wizard lets the player pick a name
    // (draft.callName → state.master.callName). applyIntent must render that
    // name, NOT the module-global "玩家" default (which App.tsx never wired).
    const s = makeState("神社");
    s.master = { ...s.master, callName: "阿求" };
    const out = applyIntent(s, issue(10702), FIXED_NOW); // 10702 -> 人間之里
    const narration = out.appended.find((e): e is Narration => e.kind === "NARRATION");
    expect(narration?.text).toBe(`阿求 移动到 人間之里。`);
  });

  it("does not mutate the input state (master ref preserved on input)", () => {
    const s = makeState("神社");
    const before = s.master;
    applyIntent(s, issue(10701), FIXED_NOW);
    expect(s.master).toBe(before);
    expect(s.master.location).toBe("神社");
  });

  it("each move target round-trips", () => {
    expect(applyIntent(makeState(), issue(10701), FIXED_NOW).state.master.location).toBe("神社:参道");
    expect(applyIntent(makeState(), issue(10702), FIXED_NOW).state.master.location).toBe("人間之里");
    expect(applyIntent(makeState(), issue(10703), FIXED_NOW).state.master.location).toBe("自宅");
  });

  it("10703 returns to the configured in-map homeLocation when present", () => {
    const s = makeState("人間之里");
    s.homeLocation = "神社:自室";
    expect(applyIntent(s, issue(10703), FIXED_NOW).state.master.location).toBe("神社:自室");
  });
});

describe("Unknown command handling", () => {
  it("an unregistered commandNo produces an unavailable status", () => {
    // 300 now RESOLVES (会話); 999 is now ported (Wave 0 sentinel) — use
    // 777, a genuinely-unknown id (not upstream, not synthetic nav) so the
    // fallback assertion stays stable as coverage approaches 270/270.
    const s = makeState("神社");
    const out = applyIntent(s, issue(777), FIXED_NOW);
    expect(out.state.master).toBe(s.master);
    const status = out.appended.find((e) => e.kind === "STATUS_MESSAGE");
    expect(status && "text" in status ? status.text : "").toBe(
      "command 777 is unavailable",
    );
    expect(out.state.master.location).toBe(s.master.location);
  });
});
