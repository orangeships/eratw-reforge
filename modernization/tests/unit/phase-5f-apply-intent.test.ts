/**
 * applyIntent routes registered commandNos through the real
 * `resolveCommand`. These tests prove the live command path and its
 * fail-closed behavior:
 *   - a registered, target-directed command produces REAL settlement
 *     (PALAM/CFLAG change) in the returned state + events in eventLog;
 *   - an unknown commandNo produces no fabricated settlement or output.
 */

import { describe, it, expect } from "vitest";
import { applyIntent } from "../../runtime/intent/index.js";
import { emptyCharaSlotState, type GameState } from "../../runtime/state/index.js";
import { ensureWeatherState } from "../../runtime/state/weather-state.js";
import { addItem } from "../../runtime/state/items.js";
import { FLAG_ID, TALENT_ID } from "../../runtime/state/settlement.js";
import { COMMON_REGION, WEATHER_ID } from "../../runtime/weather/constants.js";
import { ITEM_FOLDING_UMBRELLA } from "../../runtime/weather/umbrella.js";
import { mockEmptyWorldSnapshot } from "../../schemas/mock.js";
import type { AgentIntent } from "../../schemas/types.js";

const FIXED_NOW = () => 1718467200000;

function stateWithChara1(): GameState {
  // Master 気力 + a target-only attitude floor make 300/309 @COM_ABLE pass.
  // 合意誤認 raises derived 亲热 without changing either command's SOURCE
  // inputs, so the clean settlement trace remains stable.
  const masterState = emptyCharaSlotState();
  masterState.BASE[1] = 88;
  const targetState = emptyCharaSlotState();
  targetState.TALENT[TALENT_ID.合意誤認] = 1;
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社", state: masterState },
    charas: { 1: { charaNum: 1, location: "神社", state: targetState } },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function issue(commandNo: number, target?: number): AgentIntent {
  const i: AgentIntent = { kind: "ISSUE_COMMAND", actor: 0, commandNo };
  if (target !== undefined) i.target = target;
  return i;
}

describe("Phase 5F — applyIntent → resolveCommand wiring (M2)", () => {
  it("頭撫 (309) with target runs REAL settlement through the resolver", () => {
    const s = stateWithChara1();
    const out = applyIntent(s, issue(309, 1), FIXED_NOW);
    // real SOURCE_CHECK PALAM writes (matches headpat.test.ts trace)
    expect(out.state.charas[1]?.state.PALAM[20]).toBe(220); // 好意
    expect(out.state.charas[1]?.state.PALAM[30]).toBe(200); // 反感
    expect(out.state.time.tickValue).toBe(10);
    // COMMAND_ISSUED + NARRATION appended to eventLog
    expect(out.appended.some((e) => e.kind === "COMMAND_ISSUED")).toBe(true);
    expect(out.appended.some((e) => e.kind === "NARRATION")).toBe(true);
    expect(out.state.eventLog.length).toBe(s.eventLog.length + out.appended.length);
    // input not mutated
    expect(s.charas[1]?.state.PALAM[20]).toBeUndefined();
  });

  it("会話 (300) and 仕事 (304) are also routed through the resolver", () => {
    const s = stateWithChara1();
    const talk = applyIntent(s, issue(300, 1), FIXED_NOW);
    expect(talk.state.charas[1]?.state.CFLAG[2]).toBe(4); // 好感度 (会話 clean)
    // P-5: 304 帮忙干活 now faithfully requires a WORKING target (CFLAG:行動==5
    // + 仕事量>0) per @COM_ABLE304. Seed chara 1 as working so the resolver
    // reaches settlement; this pins the routing, not the gate (gates pinned in
    // parity-qa-gates.test.ts).
    const workState = stateWithChara1();
    workState.charas[1]!.state.CFLAG[325] = 5; // 行動==5 仕事中
    workState.charas[1]!.state.BASE[13] = 50; // 残仕事量
    const work = applyIntent(workState, issue(304, 1), FIXED_NOW);
    // The deterministic roll need not be a great success (the only arm that
    // grants 会話経験 for this fixture); the authoritative proof of routing is
    // that the target's remaining work is actually consumed.
    expect(work.state.charas[1]!.state.BASE[13]).toBeLessThan(50);
  });

  it("a target-directed command with no target is blocked by the handler", () => {
    const s = stateWithChara1();
    const out = applyIntent(s, issue(309), FIXED_NOW); // target defaults to actor=0
    expect(out.state.charas[1]?.state.PALAM[20]).toBeUndefined(); // no settlement
    expect(out.appended.some((e) => e.kind === "STATUS_MESSAGE")).toBe(true);
  });

  it("an unknown commandNo fails closed without changing location", () => {
    const s = stateWithChara1();
    const out = applyIntent(s, issue(777), FIXED_NOW);
    expect(out.state.master.location).toBe(s.master.location);
    expect(out.commandOutcome).toBe("noop");
    expect(out.commandFailReason).toEqual({ kind: "unknown_command", commandNo: 777 });
    expect(out.appended.some((event) => event.kind === "STATUS_MESSAGE")).toBe(true);
  });

  it("S7 WEATHERCHECK runs after outdoor time-advancing commands", () => {
    const s = stateWithChara1();
    s.master.location = "神社:境内";
    const w = ensureWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.雨;
    addItem(s, ITEM_FOLDING_UMBRELLA, 1);

    const out = applyIntent(s, issue(495), FIXED_NOW); // 空を眺める: TIME +1

    expect(out.state.time.tickValue).toBe(1);
    expect(out.state.flagStore[FLAG_ID.折畳伞耐久度]).toBe(2);
  });
});
