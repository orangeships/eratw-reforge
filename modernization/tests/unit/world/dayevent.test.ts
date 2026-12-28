/**
 * Phase DAYEVENT (Slice 1) — `dayevent.test.ts`.
 *
 * Pins the deterministic behaviour of `selectDayEvent` + `executeDayEvent`.
 *
 * Hand-checked against `ERB/fromEN/DAYEVENT.ERB`.
 */

import { describe, it, expect } from "vitest";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type GameState,
} from "../../../runtime/state/game-state.js";
import { defaultWeatherState } from "../../../runtime/state/weather-state.js";
import type { DialogueRouter, Rng } from "../../../runtime/command/types.js";
import type { KojoFunctionResolution } from "../../../runtime/kojo/types.js";
import {
  CFLAG_ID,
  EXP_ID,
  PALAM_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";
import { juelOf } from "../../../runtime/state/juel.js";
import {
  ABL_親密,
  ABL_欲望,
  CFLAG_溜まってる度,
  DAYEVENT_STARE,
  DAYEVENT_COWGIRL,
  NIGHTEVENT_DRINK,
  NIGHTEVENT_MOONVIEWING,
  NIGHTEVENT_KISS,
  NIGHTEVENT_SLEEPOVER,
  PALAM_好意,
  PALAM_恭順,
  PALAM_恥情,
  PALAM_優越,
  selectDayEvent,
  executeDayEvent,
} from "../../../runtime/world/dayevent.js";
import { runInitializeBeforeTrain } from "../../../runtime/world/initialize-before-train.js";

// ── Deterministic RNG (all methods return fixed values) ────────────
function fixedRng(): Rng {
  return {
    next: () => 0.4, // > any CD probability → pass; < 0.5 → lewd gate passes
    int: (_max: number) => 0,
    pick: <T>(arr: readonly T[]) => arr[0]!,
  };
}

// ── Minimal state builder ─────────────────────────────────────────
function makeState(): GameState {
  const master: CharaSlot = {
    charaNum: 0,
    location: "神社:居間",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: {
        // 初期位置 == 現在位置 → master is sleeping at their own spot.
        [CFLAG_ID.初期位置]: 40,
        [CFLAG_ID.現在位置]: 40,
        [CFLAG_ID.自宅位置]: 40,
      },
      BASE: { 0: 2000, 1: 2000, 5: 1000, 6: 1000 },
      MAXBASE: { 0: 2000, 1: 2000 },
    },
  };
  return {
    time: { tickValue: 1200, dayIndex: 30, hourOfDay: 20 },
    master,
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
  };
}

function addChara(
  state: GameState,
  num: number,
  mut?: (slot: CharaSlot) => void,
): void {
  const slot: CharaSlot = {
    charaNum: num,
    location: "神社:居間",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: {
        // Share master home → 初期位置 == master 現在位置.
        [CFLAG_ID.初期位置]: 40,
        [CFLAG_ID.現在位置]: 40,
      },
      BASE: { 0: 2000, 1: 2000, 5: 1000, 6: 1000 },
      MAXBASE: { 0: 2000, 1: 2000 },
    },
  };
  if (mut) mut(slot);
  state.charas[num] = slot;
}

const ROUTER_EMPTY: DialogueRouter = {
  collect: () => [],
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
};

const ROUTER_ONE_LINE: DialogueRouter = {
  collect: () => [],
  resolveEventKojo: () => [],
  resolveSpEventKojo: (charaNum: number, subid: number) => {
    if (subid === 1) {
      return [{ charaNum, text: `夜之吻台词(subid=${subid})` }];
    }
    return [];
  },
};

function dayEventHook(returnValue: number): KojoFunctionResolution {
  return {
    status: "resolved",
    lines: [],
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
    returnValue,
    resultSlots: {},
  };
}

// ── selectDayEvent gates ──────────────────────────────────────────

describe("selectDayEvent — player location gate", () => {
  it("returns null when master isn't at their home spot", () => {
    const s = makeState();
    s.master.state.CFLAG[CFLAG_ID.現在位置] = 99; // away
    addChara(s, 1, (t) => {
      t.state.CFLAG[CFLAG_ID.現在位置] = 40;
      t.state.ABL[ABL_親密] = 10;
      t.state.PALAM[PALAM_ID.欲情] = 100;
      t.state.EXP[EXP_ID.キス経験] = 50;
    });
    expect(selectDayEvent(s, "night", fixedRng())).toBeNull();
  });

  it("honors the persisted ENABLE_DAYEVENTS hard-off value", () => {
    const s = makeState();
    s.dayEventsEnabled = 0;
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.ABL[10] = 7;
      t.state.EXP[EXP_ID.愛情経験] = 50;
    });
    s.time.dayIndex = 100;
    expect(selectDayEvent(s, "day", fixedRng())).toBeNull();
  });
});

describe("selectDayEvent — exact DAYEVENT_VISIT windows", () => {
  it("uses a field resident's wake→return window instead of a fixed hour", () => {
    const s = makeState();
    s.master.location = "神社:走廊";
    addChara(s, 1, (t) => {
      t.location = "永遠亭:永琳私室";
      t.homeLocation = "永遠亭:永琳私室";
      t.state.CFLAG[CFLAG_ID.起床時間] = 420;
      t.state.CFLAG[CFLAG_ID.帰宅時間] = 1080;
      t.state.ABL[ABL_親密] = 10;
      t.state.ABL[10] = 7;
      t.state.EXP[EXP_ID.愛情経験] = 50;
    });
    s.time.dayIndex = 100;
    s.time.tickValue = 900;
    // The upstream non-homeowner gate is a 70% rejection; use a draw that
    // passes it so this test remains about the wake→return window.
    const fieldResidentRng = (): Rng => ({
      ...fixedRng(),
      next: () => 0.9,
    });
    expect(selectDayEvent(s, "day", fieldResidentRng())?.scenario).toBe(DAYEVENT_STARE);
    s.time.tickValue = 1140;
    expect(selectDayEvent(s, "day", fieldResidentRng())).toBeNull();
  });
});

describe("selectDayEvent — authored DAYEVENT_COND routing", () => {
  it("ENABLE=1 excludes a character without an authored condition hook", () => {
    const s = makeState();
    s.dayEventsEnabled = 1;
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.ABL[10] = 7;
      t.state.EXP[EXP_ID.愛情経験] = 50;
    });
    const router: DialogueRouter = {
      ...ROUTER_EMPTY,
      resolveDayEventCondition: () => ({
        ...dayEventHook(0),
        status: "not-authored",
      }),
    };
    expect(selectDayEvent(s, "day", fixedRng(), router)).toBeNull();
  });

  it("ENABLE=2 falls back to the built-in condition for an un-authored character", () => {
    const s = makeState();
    s.dayEventsEnabled = 2;
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.ABL[10] = 7;
      t.state.EXP[EXP_ID.愛情経験] = 50;
    });
    const router: DialogueRouter = {
      ...ROUTER_EMPTY,
      resolveDayEventCondition: () => ({
        ...dayEventHook(0),
        status: "not-authored",
      }),
    };
    expect(selectDayEvent(s, "day", fixedRng(), router)?.scenario).toBe(DAYEVENT_STARE);
  });

  it("honors authored -1 blocks and positive scenario overrides", () => {
    const blocked = makeState();
    blocked.dayEventsEnabled = 2;
    addChara(blocked, 1, () => { /* no generic scenario prerequisites */ });
    const blockRouter: DialogueRouter = {
      ...ROUTER_EMPTY,
      resolveDayEventCondition: (_chara, _type, scenario) =>
        dayEventHook(scenario === 0 ? 1 : -1),
    };
    expect(selectDayEvent(blocked, "day", fixedRng(), blockRouter)).toBeNull();

    const overridden = makeState();
    overridden.dayEventsEnabled = 1;
    addChara(overridden, 1, () => { /* scenario is authored below */ });
    const overrideRouter: DialogueRouter = {
      ...ROUTER_EMPTY,
      resolveDayEventCondition: (_chara, _type, scenario) =>
        dayEventHook(scenario === 0 ? 1 : scenario === DAYEVENT_STARE ? 1 : -1),
    };
    expect(selectDayEvent(overridden, "day", fixedRng(), overrideRouter)?.scenario)
      .toBe(DAYEVENT_STARE);
  });

  it("RETURN 2 bypasses visit-window and cooldown gates", () => {
    const s = makeState();
    s.dayEventsEnabled = 1;
    s.time.tickValue = 1200;
    addChara(s, 1, (t) => {
      t.location = "永遠亭:永琳私室";
      t.state.CFLAG[CFLAG_ID.起床時間] = 420;
      t.state.CFLAG[CFLAG_ID.帰宅時間] = 600;
      t.state.ABL[ABL_親密] = 10;
      t.state.ABL[10] = 7;
      t.state.EXP[EXP_ID.愛情経験] = 50;
    });
    const router: DialogueRouter = {
      ...ROUTER_EMPTY,
      resolveDayEventCondition: (_chara, _type, scenario) => dayEventHook(scenario === 0 ? 2 : 0),
    };
    expect(selectDayEvent(s, "day", fixedRng(), router)?.scenario).toBe(DAYEVENT_STARE);
  });

  it("treats missing pregnancy and childcare talents as zero for night drinks", () => {
    const s = makeState();
    s.dayEventsEnabled = 2;
    addChara(s, 30, (t) => {
      t.state.ABL[13] = 3;
      t.state.EXP[EXP_ID.Ｂ経験] = 50;
    });
    const router: DialogueRouter = {
      ...ROUTER_EMPTY,
      resolveDayEventCondition: (_chara, _type, scenario) =>
        dayEventHook(scenario === 0 ? 2 : scenario === NIGHTEVENT_DRINK ? 1 : -1),
    };
    expect(selectDayEvent(s, "night", fixedRng(), router)).toEqual({
      target: 30,
      scenario: NIGHTEVENT_DRINK,
    });
  });
});

describe("selectDayEvent — room privacy and authored scenario gates", () => {
  it("blocks an ordinary event when an unrelated third character shares the room", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.ABL[10] = 7;
      t.state.EXP[EXP_ID.愛情経験] = 50;
    });
    addChara(s, 2);
    s.time.dayIndex = 100;
    expect(selectDayEvent(s, "day", fixedRng())).toBeNull();
  });

  it("requires the master-side sexual history for a male-led cowgirl event", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.TALENT[TALENT_ID.性別] = 1;
      t.state.ABL[ABL_欲望] = 11;
      t.state.EXP[3] = 50;
    });
    s.master.state.TALENT[TALENT_ID.性別] = 2;
    s.time.dayIndex = 100;
    expect(selectDayEvent(s, "day", fixedRng())).toBeNull();
    s.master.state.TALENT[TALENT_ID.非童貞] = 1;
    s.master.state.EXP[EXP_ID.Ｖ経験] = 50;
    expect(selectDayEvent(s, "day", fixedRng())?.scenario).toBe(DAYEVENT_COWGIRL);
  });
});

describe("selectDayEvent — moon-viewing gates", () => {
  it("requires moon-capable location, night time, and favorable weather", () => {
    const s = makeState();
    s.master.location = "神社:走廊";
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
    });
    s.weather = defaultWeatherState();
    s.weather.gensokyoWeatherSystem[0] = 1;
    s.time.dayIndex = 100;
    expect(selectDayEvent(s, "night", fixedRng())?.scenario).toBe(NIGHTEVENT_MOONVIEWING);
    s.weather.gensokyoWeatherSystem[0] = 5;
    expect(selectDayEvent(s, "night", fixedRng())).toBeNull();
  });
});

describe("selectDayEvent — night exhaustion gate", () => {
  it("returns null when target HP<1000 or 気力<=0 or 衰弱", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.BASE[0] = 500; // HP<1000 → fail exhaustion
      t.state.ABL[ABL_親密] = 10;
      t.state.EXP[EXP_ID.キス経験] = 50;
    });
    expect(selectDayEvent(s, "night", fixedRng())).toBeNull();
  });
});

describe("selectDayEvent — night NIGHTEVENT_KISS path", () => {
  it("selects NIGHTEVENT_KISS when 親密≥10 + キス経験≥30 + lewd-gate passes", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.ABL[ABL_欲望] = 7; // > 6 → lewd gate passes
      t.state.EXP[EXP_ID.キス経験] = 50;
    });
    // 8+ days since last visit → CD pass.
    s.time.dayIndex = 100;
    const sel = selectDayEvent(s, "night", fixedRng());
    expect(sel).not.toBeNull();
    expect(sel!.target).toBe(1);
    expect(sel!.scenario).toBe(NIGHTEVENT_KISS);
  });
});

describe("selectDayEvent — day DAYEVENT_STARE path", () => {
  it("selects DAYEVENT_STARE when 親密≥10 + 従順≥7 + 愛情経験≥50", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.ABL[10 /* 従順 */] = 7;
      t.state.EXP[EXP_ID.愛情経験] = 50;
    });
    s.time.dayIndex = 100;
    const sel = selectDayEvent(s, "day", fixedRng());
    expect(sel).not.toBeNull();
    // 50% lewd gate (default fixedRng 0.5 fails strict <). With
    // 溜まってる度 ≤ 300 and 欲望 ≤ 10, lewd gate fails → fall through
    // to normal range (KISS..PRANK). STARE is the only normal scenario
    // that passes the test's seeded conds.
    expect(sel!.target).toBe(1);
    expect(sel!.scenario).toBe(DAYEVENT_STARE);
  });
});

describe("selectDayEvent — empty charas", () => {
  it("returns null when no charas in the pool", () => {
    const s = makeState();
    expect(selectDayEvent(s, "night", fixedRng())).toBeNull();
  });
});

// ── executeDayEvent: NIGHTEVENT_KISS ───────────────────────────────

describe("executeDayEvent — NIGHTEVENT_KISS writes", () => {
  it("applies MUTUAL_KISS + same-sex EXP without the old invented PALAM/frustration writes", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.EXP[EXP_ID.キス経験] = 30;
      t.state.CFLAG[CFLAG_溜まってる度] = 200;
    });
    const beforeExp = s.charas[1]!.state.EXP[EXP_ID.キス経験] ?? 0;
    const beforeMasterExp = s.master.state.EXP[EXP_ID.キス経験] ?? 0;
    const events = executeDayEvent(
      s,
      { target: 1, scenario: NIGHTEVENT_KISS },
      ROUTER_EMPTY,
      fixedRng(),
      () => 0,
    );
    expect(s.charas[1]!.state.PALAM[PALAM_恭順]).toBeUndefined();
    expect(s.charas[1]!.state.EXP[EXP_ID.キス経験]).toBe(beforeExp + 1);
    expect(s.master.state.EXP[EXP_ID.キス経験]).toBe(beforeMasterExp + 1);
    expect(s.charas[1]!.state.EXP[52]).toBe(5);
    expect(s.master.state.EXP[52]).toBe(5);
    expect(s.charas[1]!.state.CFLAG[CFLAG_溜まってる度]).toBe(200);
    // LastHomeVisit night = dayIndex 30.
    expect(s.flagStore[1 * 2 + 0]).toBe(30);
    // Events: at least one NARRATION. No DIALOGUE_LINE since router is empty.
    expect(events.some((e) => e.kind === "NARRATION")).toBe(true);
    expect(events.filter((e) => e.kind === "DIALOGUE_LINE")).toHaveLength(0);
  });

  it("emits DIALOGUE_LINE when SP_EVENT router returns a body", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.EXP[EXP_ID.キス経験] = 30;
    });
    const events = executeDayEvent(
      s,
      { target: 1, scenario: NIGHTEVENT_KISS },
      ROUTER_ONE_LINE,
      fixedRng(),
      () => 0,
    );
    const dlg = events.find((e) => e.kind === "DIALOGUE_LINE");
    expect(dlg).toBeDefined();
    if (dlg && dlg.kind === "DIALOGUE_LINE") {
      expect(dlg.text).toContain("夜之吻");
    }
  });
});

it("fails closed for an unsupported scenario id", () => {
  const state = makeState();
  const before = JSON.stringify(state);
  expect(executeDayEvent(state, { target: 1, scenario: 999 }, ROUTER_EMPTY, fixedRng(), () => 0)).toEqual([]);
  expect(JSON.stringify(state)).toBe(before);
});

// ── executeDayEvent: DAYEVENT_STARE ───────────────────────────────

describe("executeDayEvent — DAYEVENT_STARE writes", () => {
  it("writes PALAM 好意/恥情/優越/恭順, stamps LastHomeVisit day", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.ABL[10 /* 従順 */] = 7;
      t.state.EXP[EXP_ID.愛情経験] = 50;
    });
    const before好意 = s.charas[1]!.state.PALAM[PALAM_好意] ?? 0;
    const before恥情 = s.charas[1]!.state.PALAM[PALAM_恥情] ?? 0;
    const before優越 = s.charas[1]!.state.PALAM[PALAM_優越] ?? 0;
    const before恭順 = s.charas[1]!.state.PALAM[PALAM_恭順] ?? 0;
    executeDayEvent(
      s,
      { target: 1, scenario: DAYEVENT_STARE },
      ROUTER_EMPTY,
      fixedRng(),
      () => 0,
    );
    expect(s.charas[1]!.state.PALAM[PALAM_好意]).toBe(before好意 + 2700);
    expect(s.charas[1]!.state.PALAM[PALAM_恥情]).toBe(before恥情 + 3000);
    expect(s.charas[1]!.state.PALAM[PALAM_優越]).toBe(before優越 + 700);
    expect(s.charas[1]!.state.PALAM[PALAM_恭順]).toBe(before恭順 + 500);
    // LastHomeVisit day slot.
    expect(s.flagStore[1 * 2 + 1]).toBe(30);
  });
});

// ── executeDayEvent: the 11 ported scenarios (#5) ──────────────────
// Expected values hand-checked against DAYEVENT.ERB @DAYEVENT_EXECUTE_EVENT.

describe("executeDayEvent — DAYEVENT_KISS (4)", () => {
  it("writes PALAM 好意/恥情/優越/恭順 + キス経験 + 親密×5 tail (day)", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 2;
    });
    executeDayEvent(s, { target: 1, scenario: 4 }, ROUTER_EMPTY, fixedRng(), () => 0);
    const st = s.charas[1]!.state;
    expect(st.PALAM[PALAM_好意]).toBe(3000);
    expect(st.PALAM[PALAM_恥情]).toBe(1000);
    expect(st.PALAM[PALAM_優越]).toBe(700);
    expect(st.PALAM[PALAM_恭順]).toBe(500);
    expect(st.EXP[EXP_ID.キス経験]).toBe(1);
    // 昼普 tail: CFLAG:2 += 親密(2)×5 = 10; LastHomeVisit day.
    expect(st.CFLAG[2]).toBe(10);
    expect(s.flagStore[1 * 2 + 1]).toBe(30);
  });
});

describe("executeDayEvent — DAYEVENT_ORAL (1)", () => {
  it("writes PALAM 欲情/恭順/優越 + Ｍ/口淫 EXP + session-EXP mirror + 昼淫 tail drains", () => {
    const s = makeState();
    addChara(s, 1);
    executeDayEvent(s, { target: 1, scenario: 1 }, ROUTER_EMPTY, fixedRng(), () => 0);
    const st = s.charas[1]!.state;
    expect(st.PALAM[PALAM_ID.欲情]).toBe(1000);
    expect(st.PALAM[PALAM_恭順]).toBe(500);
    expect(st.PALAM[PALAM_優越]).toBe(300);
    // Ｍ経験(4) = 口淫経験(25) = 3 + 0*2; session mirror TCVAR:(400+id).
    expect(st.EXP[EXP_ID.Ｍ経験]).toBe(3);
    expect(st.EXP[EXP_ID.口淫経験]).toBe(3);
    expect(st.TCVAR[400 + EXP_ID.Ｍ経験]).toBe(3);
    // 昼淫 tail: master 体力 2000→1900, 気力 2000→1850, master 絶頂経験 +1.
    expect(s.master.state.BASE[0]).toBe(1900);
    expect(s.master.state.BASE[1]).toBe(1850);
    expect(s.master.state.EXP[EXP_ID.絶頂経験]).toBe(1);
    expect(juelOf(st, PALAM_ID.快Ｍ)).toBeGreaterThan(0);
    expect(s.flagStore[1 * 2 + 1]).toBe(30); // day stamp
  });
});

describe("executeDayEvent — DAYEVENT_COWGIRL (3)", () => {
  it("writes 潤滑/快Ｖ/欲情/恭順 + target drains + Ｖ EXP; ASK_YN takes default (no escalation)", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.BASE[0] = 2000;
      t.state.BASE[1] = 2000;
    });
    executeDayEvent(s, { target: 1, scenario: 3 }, ROUTER_EMPTY, fixedRng(), () => 0);
    const st = s.charas[1]!.state;
    expect(st.PALAM[PALAM_ID.潤滑]).toBe(2300);
    expect(st.PALAM[PALAM_ID.快Ｖ]).toBe(800);
    expect(st.PALAM[PALAM_ID.欲情]).toBe(700);
    expect(st.PALAM[PALAM_恭順]).toBe(500);
    expect(st.BASE[0]).toBe(1900); // target 体力 -100
    expect(st.BASE[1]).toBe(1850); // target 気力 -150
    expect(st.EXP[EXP_ID.絶頂経験]).toBe(2);
    expect(st.EXP[EXP_ID.Ｖ絶頂経験]).toBe(2);
    expect(st.EXP[EXP_ID.Ｖ経験]).toBe(6);
    // master gets +1 絶頂経験 from the 昼淫 tail only (escalation deferred).
    expect(s.master.state.EXP[EXP_ID.絶頂経験]).toBe(1);
  });
});

describe("executeDayEvent — NIGHTEVENT_YOBAI (10)", () => {
  it("lez branch: n=1 → Ｃ EXP both + 溜まってる度=0 + 今日会ったか + night stamp", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.CFLAG[CFLAG_溜まってる度] = 500;
    });
    executeDayEvent(s, { target: 1, scenario: 10 }, ROUTER_EMPTY, fixedRng(), () => 0);
    const st = s.charas[1]!.state;
    // n = max(min(0/2,5) + 500/200, 1) = max(2, 1) = 2.
    expect(st.EXP[EXP_ID.絶頂経験]).toBe(4); // 2*n
    expect(st.EXP[EXP_ID.Ｃ経験]).toBe(4);
    expect(s.master.state.EXP[EXP_ID.絶頂経験]).toBe(2); // n
    expect(st.CFLAG[CFLAG_溜まってる度]).toBe(0);
    expect(st.TCVAR[182]).toBe(31); // 今日会ったか = dayIndex+1
    expect(s.flagStore[1 * 2 + 0]).toBe(30); // night stamp
  });

  it("master-penis branch writes V/creampie and insertion/ejaculation EXP plus semen residue", () => {
    const s = makeState();
    s.master.state.TALENT[TALENT_ID.性別] = 2;
    addChara(s, 1, (t) => {
      t.state.TALENT[TALENT_ID.性別] = 1;
      t.state.CFLAG[CFLAG_溜まってる度] = 400;
    });
    executeDayEvent(s, { target: 1, scenario: 10 }, ROUTER_EMPTY, fixedRng(), () => 0);
    const st = s.charas[1]!.state;
    expect(st.EXP[EXP_ID.Ｖ性交経験]).toBe(2);
    expect(st.EXP[EXP_ID.膣射経験]).toBe(2);
    expect(s.master.state.EXP[EXP_ID.挿入経験]).toBe(2);
    expect(s.master.state.EXP[EXP_ID.射精経験]).toBe(2);
    expect(st.CFLAG[CFLAG_ID.累計膣内精液]).toBeGreaterThan(0);
    expect(s.master.state.BASE[5]).toBe(0);
  });

  it("target-penis branch writes master V/creampie and target insertion/ejaculation EXP", () => {
    const s = makeState();
    s.master.state.TALENT[TALENT_ID.性別] = 1;
    addChara(s, 1, (t) => {
      t.state.TALENT[TALENT_ID.性別] = 2;
      t.state.CFLAG[CFLAG_溜まってる度] = 400;
    });
    executeDayEvent(s, { target: 1, scenario: 10 }, ROUTER_EMPTY, fixedRng(), () => 0);
    const st = s.charas[1]!.state;
    expect(s.master.state.EXP[EXP_ID.Ｖ性交経験]).toBe(2);
    expect(s.master.state.EXP[EXP_ID.膣射経験]).toBe(2);
    expect(st.EXP[EXP_ID.挿入経験]).toBe(4);
    expect(st.EXP[EXP_ID.射精経験]).toBe(4);
    expect(s.master.state.CFLAG[CFLAG_ID.累計膣内精液]).toBeGreaterThan(0);
    expect(st.BASE[5]).toBe(0);
  });
});

describe("NIGHTEVENT_SLEEPOVER temporary home lifecycle", () => {
  it("moves an eligible guest to the master home and restores them at BEFORETRAIN", () => {
    const s = makeState();
    s.homeLocation = "神社:居間";
    addChara(s, 1, (t) => {
      t.state.CFLAG[CFLAG_ID.初期位置] = 202;
      t.homeLocation = "人間之里:中央広場";
    });
    executeDayEvent(s, { target: 1, scenario: NIGHTEVENT_SLEEPOVER }, ROUTER_EMPTY, fixedRng(), () => 0);
    expect(s.flagStore[582]).toBe(1);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.本来の初期位置]).toBe(202);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.初期位置]).toBe(40);
    runInitializeBeforeTrain(s);
    expect(s.flagStore[582]).toBe(0);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.初期位置]).toBe(202);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.本来の初期位置]).toBe(0);
  });
});

describe("executeDayEvent — NIGHTEVENT_DRINK (11)", () => {
  it("recovers 酒気 +500 on both (capped at MAXBASE)", () => {
    const s = makeState();
    s.master.state.MAXBASE[15] = 3000;
    addChara(s, 1, (t) => {
      t.state.MAXBASE[15] = 3000;
    });
    executeDayEvent(s, { target: 1, scenario: 11 }, ROUTER_EMPTY, fixedRng(), () => 0);
    expect(s.charas[1]!.state.BASE[15]).toBe(500);
    expect(s.master.state.BASE[15]).toBe(500);
    // night normal tail: 親密×5, night stamp.
    expect(s.flagStore[1 * 2 + 0]).toBe(30);
  });
});

// ── 溜まってる度 release semantics ────────────────────────────────

describe("NIGHTEVENT_KISS frustration fidelity", () => {
  it("does not invent a frustration reduction absent from the upstream case", () => {
    const s = makeState();
    addChara(s, 1, (t) => {
      t.state.ABL[ABL_親密] = 10;
      t.state.EXP[EXP_ID.キス経験] = 30;
      t.state.CFLAG[CFLAG_溜まってる度] = 500;
    });
    executeDayEvent(
      s,
      { target: 1, scenario: NIGHTEVENT_KISS },
      ROUTER_EMPTY,
      fixedRng(),
      () => 0,
    );
    expect(s.charas[1]!.state.CFLAG[CFLAG_溜まってる度]).toBe(500);
  });
});

// ── 積攒度釋放語義結束 ──────────────────────────────────────────

// Sanity guard so the unused TALENT import doesn't get flagged — keep
// it because the next slice will need it for additional scenarios.
void TALENT_ID;
void PALAM_ID;
void CFLAG_溜まってる度; // touch the import to keep the doc-link
void ABL_欲望;
