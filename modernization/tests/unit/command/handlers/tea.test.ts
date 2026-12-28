/**
 * `COMF301 お茶を淹れる` — multi-target tea settlement + @COM_ABLE301 gates.
 *
 * Upstream `@COM301` loops over every present TARGET (`GET_TARGETNUM`) and
 * runs `COM301_1` for each awake chara in the scene; the handler settles all
 * of them, not just the focused target.
 *
 * P1-3 (实玩反馈 #8, user-requested deviation): upstream `@COM_ABLE301` has no
 * "target present" gate (solo tea is allowed upstream, and the handler keeps a
 * solo fallback for direct/oracle calls), BUT the user reports original-eraTW
 * hides 泡茶 when the player is alone. So execCheck now blocks when no AWAKE
 * NPC is present. The handler-level solo path is still covered below as a
 * defensive fallback.
 *
 * Also covers the @COM_ABLE301 gates: 60-min cooldown (TCVAR:300), 気力<=0,
 * 時間停止 (FLAG:70), focused-target-sleeping, and room (kitchen/dining).
 */
import { describe, it, expect } from "vitest";
import { teaHandlerEntry } from "../../../../runtime/command/handlers/tea.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { applyMasterConsumable } from "../../../../runtime/command/handlers/item-use.js";

const STUB_RNG = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]): T => a[0]! };

function ctx(state: ReturnType<typeof buildEmptyGameState>, target: number): CommandContext {
  return { state, actor: 0, target, commandNo: 301, rng: STUB_RNG, now: () => 0 };
}

/** A kitchen-located master at a realistic morning tick (08:00), so the
 *  60-min tea cooldown isn't tripped by the default tickValue 0. */
function kitchenState(tick = 480): ReturnType<typeof buildEmptyGameState> {
  const s = buildEmptyGameState();
  s.master.location = "神社:厨房";
  s.time.tickValue = tick;
  // Realistic BASE so the @COM301 DOWNBASE (気力 -100 / 体力 -50) is visible
  // without going negative.
  s.master.state.BASE[BASE_ID.気力] = 1000;
  s.master.state.BASE[BASE_ID.体力] = 2000;
  return s;
}

describe("command/handlers/tea (COMF301) — multi-target + gates", () => {
  it("consumes red tea once through the tea menu and marks its special Kojo branch", () => {
    const state = kitchenState();
    state.items = { 215: 2 };
    state.charas[15] = { charaNum: 15, location: state.master.location, state: emptyCharaSlotState() };
    const choices = teaHandlerEntry.prompt!(ctx(state, 15));
    expect(choices?.options.map((option) => option.id)).toEqual(["ordinary", "black-tea"]);
    const result = teaHandlerEntry.handler({ ...ctx(state, 15), promptAnswer: pickOneAnswer("black-tea") });
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[215]).toBe(1);
    expect(getTflag(result.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(1);
    expect((result.state.master.state.TCVAR[TCVAR_ID.特別的茶水] ?? 0) & 1).toBe(0);
  });

  it("uses a red tea prepared from inventory without charging another packet", () => {
    const state = kitchenState();
    state.items = { 215: 2 };
    state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
    expect(applyMasterConsumable(state, 215).ok).toBe(true);
    expect(applyMasterConsumable(state, 215).ok).toBe(false);
    expect(state.items?.[215]).toBe(1);
    expect(teaHandlerEntry.prompt!(ctx(state, 1))).toBeNull();
    const result = teaHandlerEntry.handler(ctx(state, 1));
    expect(result.state.items?.[215]).toBe(1);
    expect(result.state.master.state.TCVAR[TCVAR_ID.特別的茶水]).toBe(0);
  });
  it("P1-3: execCheck blocks when the player is alone (no awake NPC present)", () => {
    const r = teaHandlerEntry.execCheck!(ctx(kitchenState(), 0));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.message).toContain("一起喝茶");
  });

  it("P1-3: execCheck blocks when the only present NPC is asleep", () => {
    const s = kitchenState();
    s.charas[1] = { charaNum: 1, location: "神社:厨房", state: emptyCharaSlotState() };
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(teaHandlerEntry.execCheck!(ctx(s, 0)).ok).toBe(false);
  });

  it("handler settles alone (defensive fallback, direct call): advances time, neutral narration, records tea time", () => {
    const s = kitchenState();
    const r = teaHandlerEntry.handler(ctx(s, 0));
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(510); // 480 + TIME += 30 (@COM301 L105)
    const narr = r.events.find((e) => e.kind === "NARRATION");
    expect(narr).toBeDefined();
    if (narr?.kind === "NARRATION") {
      expect(narr.text).not.toContain("TARGET"); // solo narration
      expect(narr.text).toContain("泡好了茶");
    }
    expect(r.events.some((e) => e.kind === "DIALOGUE_LINE")).toBe(false);
    // @COM301 L79-80: DOWNBASE:MASTER:気力 += 100 / 体力 += 50.
    expect(r.state.master.state.BASE[BASE_ID.気力]).toBe(900);
    expect(r.state.master.state.BASE[BASE_ID.体力]).toBe(1950);
    // Solo path records the cooldown tracker on MASTER (post-advance tick).
    expect(r.state.master.state.TCVAR[TCVAR_ID.饮茶时刻]).toBe(480);
  });

  it("still works WITH a target present (敬茶 path unbroken) + records on TARGET", () => {
    const s = kitchenState();
    s.charas[1] = { charaNum: 1, location: "神社:厨房", state: emptyCharaSlotState() };
    s.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    const r = teaHandlerEntry.handler(ctx(s, 1));
    expect(r.outcome).toBe("ok");
    const narr = r.events.find((e) => e.kind === "NARRATION");
    if (narr?.kind === "NARRATION") expect(narr.text).toContain("在场的人");
    // @COM301 L79-80: master pays 気力 -100 / 体力 -50 regardless of target.
    expect(r.state.master.state.BASE[BASE_ID.気力]).toBe(900);
    expect(r.state.master.state.BASE[BASE_ID.体力]).toBe(1950);
    // @COM301_1 L118: per-target DOWNBASE:気力 += 10 (bare = TARGET).
    expect(r.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(490);
    // Per-target tracker (upstream semantics).
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.饮茶时刻]).toBe(480);
  });

  it("settles tea for every awake NPC in the current scene, not only the focused target", () => {
    const s = kitchenState();
    s.charas[1] = { charaNum: 1, location: "神社:厨房", state: emptyCharaSlotState() };
    s.charas[2] = { charaNum: 2, location: "神社:厨房", state: emptyCharaSlotState() };
    s.charas[3] = { charaNum: 3, location: "神社:厨房", state: emptyCharaSlotState() };
    s.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    s.charas[2]!.state.BASE[BASE_ID.気力] = 600;
    s.charas[3]!.state.BASE[BASE_ID.気力] = 700;
    s.charas[3]!.state.CFLAG[CFLAG_ID.睡眠] = 1;

    const r = teaHandlerEntry.handler(ctx(s, 1));

    expect(r.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(490);
    expect(r.state.charas[2]!.state.BASE[BASE_ID.気力]).toBe(590);
    expect(r.state.charas[3]!.state.BASE[BASE_ID.気力]).toBe(700);
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBeGreaterThan(0);
    expect(r.state.charas[2]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(0);
    expect(r.state.charas[2]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(0);
    expect(Object.values(r.state.charas[2]!.state.PALAM).some(n => n > 0)).toBe(true);
    const ai = teaHandlerEntry.handler(ctx({ ...s, aiPresentationActive: true }, 1));
    expect(ai.state.charas[2]!.state.CFLAG[CFLAG_ID.好感度]).toBeGreaterThan(0);
    for (const n of [1, 2]) {
      s.charas[n]!.state.BASE[BASE_ID.気力] = 5;
      s.charas[n]!.state.BASE[BASE_ID.体力] = 2000;
    }
    const low = teaHandlerEntry.handler(ctx(s, 1));
    for (const n of [1, 2]) {
      expect(low.state.charas[n]!.state.BASE[BASE_ID.気力]).toBe(0);
      expect(low.state.charas[n]!.state.BASE[BASE_ID.体力]).toBe(2000);
    }
    expect(r.state.charas[3]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(0);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.饮茶时刻]).toBe(480);
    expect(r.state.charas[2]!.state.TCVAR[TCVAR_ID.饮茶时刻]).toBe(480);
    expect(r.state.charas[3]!.state.TCVAR[TCVAR_ID.饮茶时刻] ?? 0).toBe(0);
  });

  it("execCheck hides tea when the focused target is sleeping", () => {
    const s = kitchenState();
    s.charas[1] = { charaNum: 1, location: "神社:厨房", state: emptyCharaSlotState() };
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(teaHandlerEntry.execCheck!(ctx(s, 1)).ok).toBe(false);
  });

  it("skips the target DOWNBASE when the target is sleeping (@COM301_1 L90 skip)", () => {
    const s = kitchenState();
    s.charas[1] = { charaNum: 1, location: "神社:厨房", state: emptyCharaSlotState() };
    s.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const r = teaHandlerEntry.handler(ctx(s, 1));
    expect(r.outcome).toBe("ok");
    // Sleeping target is skipped: 気力 unchanged.
    expect(r.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(500);
  });

  it.each([
    "神社:境内", "神社:手水舎", "神社:居間", "神社:走廊",
    "神社:庭", "神社:脱衣所", "神社:倉庫",
  ])("allows tea with an awake NPC at %s", (location) => {
    const s = kitchenState();
    s.master.location = location;
    s.charas[1] = { charaNum: 1, location, state: emptyCharaSlotState() };
    expect(teaHandlerEntry.execCheck!(ctx(s, 1)).ok).toBe(true);
  });

  it("blocks tea in the bath", () => {
    const s = kitchenState();
    s.master.location = "神社:風呂";
    s.charas[1] = { charaNum: 1, location: s.master.location, state: emptyCharaSlotState() };
    expect(teaHandlerEntry.execCheck!(ctx(s, 1)).ok).toBe(false);
  });

  it("blocks within 60 min of the last tea (TIME_PROGRESS(TCVAR:300) < 60)", () => {
    const s = kitchenState(500);
    s.homeLocation = "神社:自室"; // at-home root so the 外出親密 gate doesn't fire
    s.charas[1] = { charaNum: 1, location: "神社:厨房", state: emptyCharaSlotState() };
    // Cooldown tracker is per-target (upstream TCVAR:300 on the focused target).
    s.charas[1]!.state.TCVAR[TCVAR_ID.饮茶时刻] = 490; // brewed 10 min ago
    expect(teaHandlerEntry.execCheck!(ctx(s, 1)).ok).toBe(false);
  });

  it("allows again once 60 min have passed", () => {
    const s = kitchenState(560);
    s.homeLocation = "神社:自室"; // at-home root so the 外出親密 gate doesn't fire
    s.charas[1] = { charaNum: 1, location: "神社:厨房", state: emptyCharaSlotState() };
    s.charas[1]!.state.TCVAR[TCVAR_ID.饮茶时刻] = 490; // 70 min ago
    expect(teaHandlerEntry.execCheck!(ctx(s, 1)).ok).toBe(true);
  });

  it("uses the action start time, so a 30-minute tea is ready again 30 minutes after it ends", () => {
    const s = kitchenState(480);
    s.charas[1] = { charaNum: 1, location: "神社:厨房", state: emptyCharaSlotState() };
    const brewed = teaHandlerEntry.handler(ctx(s, 1));
    // The command ended at 510 but upstream recorded TCVAR:300 at 480.
    expect(brewed.state.time.tickValue).toBe(510);
    brewed.state.time.tickValue = 540;
    expect(teaHandlerEntry.execCheck!(ctx(brewed.state, 1)).ok).toBe(true);
  });

  // Issue 5 (实玩反馈 2026-07-05): 「在其他地图无法敬茶」. The old `atHome` check
  // (same map root as homeLocation) wrongly blocked tea on every non-神社 base map
  // (命蓮寺/紅魔館/竹林) via the 外出親密<3 gate. Upstream AT_HOME(MASTER) is true on
  // ANY 拠点/base map — the gate only fires on a 外出/ODEKAKE date outing.
  it("works on another base map (命蓮寺) with 親密<3 — AT_HOME 拠点, not an outing", () => {
    const s = buildEmptyGameState();
    s.master.location = "命蓮寺:本堂"; // base map, non-shrine → no room-props gate
    s.homeLocation = "神社:自室";
    s.time.tickValue = 480;
    s.master.state.BASE[BASE_ID.気力] = 1000;
    s.charas[1] = { charaNum: 1, location: "命蓮寺:本堂", state: emptyCharaSlotState() };
    s.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    s.charas[1]!.state.ABL[9] = 0; // 親密 < 3
    expect(teaHandlerEntry.execCheck!(ctx(s, 1)).ok).toBe(true);
  });

  it("still requires 親密>=3 while on a date outing (CFLAG:约会中 != MAIN_MAP)", () => {
    const s = buildEmptyGameState();
    s.master.location = "人間之里:情人用宿屋";
    s.homeLocation = "神社:自室";
    s.time.tickValue = 480;
    s.master.state.BASE[BASE_ID.気力] = 1000;
    s.master.state.CFLAG[12] = 2; // CFLAG:约会中 = date-map id (chkDateNow → true)
    s.charas[1] = { charaNum: 1, location: "人間之里:情人用宿屋", state: emptyCharaSlotState() };
    s.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    s.charas[1]!.state.ABL[9] = 2; // 親密 < 3
    const r = teaHandlerEntry.execCheck!(ctx(s, 1));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.message).toContain("亲密");
  });

  it("blocks when 気力 <= 0", () => {
    const s = kitchenState();
    s.master.state.BASE[BASE_ID.気力] = 0;
    expect(teaHandlerEntry.execCheck!(ctx(s, 0)).ok).toBe(false);
  });

  it("blocks while 時間停止 (FLAG:70) is active", () => {
    const s = kitchenState();
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(teaHandlerEntry.execCheck!(ctx(s, 0)).ok).toBe(false);
  });
});

describe("command/handlers/tea — personal kojo transaction", () => {
  it("uses post-settlement state, commits effects, and preserves the cooldown write", () => {
    const s = kitchenState();
    s.charas[1] = { charaNum: 1, location: s.master.location, state: emptyCharaSlotState() };
    s.charas[1]!.state.BASE[1] = 500;
    let observedWill = -1;
    const result = teaHandlerEntry.handler({
      ...ctx(s, 1),
      dialogueRouter: {
        collect: () => [],
        collectDetailed: (_charaNum, _commandNo, state) => {
          observedWill = state.charas[1]!.state.BASE[1] ?? -1;
          return {
            status: "resolved",
            lines: [{ text: "tea reaction", form: "PRINTFORMW", line: 1 }],
            effects: [{
              kind: "set",
              target: { ns: "FLAG", scope: "GLOBAL", id: 778 },
              value: 4,
              line: 2,
            }],
            unsupportedPredicates: [],
            unsupportedEffects: [],
            diagnostics: [],
          };
        },
      },
    });

    expect(observedWill).toBe(490);
    expect(result.events.some((event) => event.kind === "DIALOGUE_LINE")).toBe(true);
    expect(result.state.flagStore[778]).toBe(4);
    expect(result.state.charas[1]!.state.TCVAR[300]).toBe(480);
    expect(result.kojoHandled).toBe(true);
  });
});
