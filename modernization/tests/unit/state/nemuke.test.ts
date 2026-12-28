/**
 * Parity QA Wave 7 — `NEMUKE()` 睡意 subsystem + the 402/417/403 rest gates.
 *
 * Pins:
 *   - `nemuke()` formula: absTime(tickValue) − 你起床 − 昼寝 − 清醒劑.
 *   - 402 就寝 (P-24): blocked outdoors / when NEMUKE<720; 陪睡中 bypasses
 *     the location gate; allowed indoors once sleepy enough.
 *   - 417 昼寝 (P-17): the 180≤NEMUKE≤720 window + private room + 1/day
 *     (昼寝 flag) gate; body sets 昼寝=90.
 *   - 403 休憩: blocked once NEMUKE>=960 (too tired to rest).
 *
 * buildEmptyGameState leaves 你起床 unset (0), so NEMUKE == tickValue here;
 * the live-game seed (480) is pinned in game-state-store.test.ts.
 */
import { describe, it, expect } from "vitest";
import { nemuke, absoluteTime } from "../../../runtime/state/nemuke.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../runtime/state/tflag.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { sleepHandlerEntry } from "../../../runtime/command/handlers/sleep.js";
import { comf417HandlerEntry } from "../../../runtime/command/comf/defs/comf417.js";
import { comf403HandlerEntry } from "../../../runtime/command/comf/defs/comf403.js";
import type { CommandContext } from "../../../runtime/command/types.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(state: ReturnType<typeof buildEmptyGameState>, commandNo: number, target = 0): CommandContext {
  return { state, actor: 0, target, commandNo, rng, now: () => 0 };
}

describe("nemuke() — sleepiness formula (COMMON.ERB:1517)", () => {
  it("absoluteTime === tickValue (monotonic absolute minute count)", () => {
    const s = buildEmptyGameState();
    s.time.tickValue = 5620; // day 3, 21:40
    expect(absoluteTime(s)).toBe(5620);
  });

  it("NEMUKE = tickValue − 你起床 − 昼寝 − 清醒劑 (all unset → 0)", () => {
    const s = buildEmptyGameState();
    s.time.tickValue = 480;
    expect(nemuke(s)).toBe(480); // 你起床/昼寝/清醒劑 all 0
  });

  it("NEMUKE is 0 at wake (你起床 == tickValue)", () => {
    const s = buildEmptyGameState();
    s.time.tickValue = 480;
    setTflag(s, TFLAG_ID.あなた起床, 480); // woke at 08:00
    expect(nemuke(s)).toBe(0);
  });

  it("grows 1/min from wake; 12h later (720) → can sleep", () => {
    const s = buildEmptyGameState();
    setTflag(s, TFLAG_ID.あなた起床, 480); // 08:00 wake
    s.time.tickValue = 480 + 720; // 20:00
    expect(nemuke(s)).toBe(720);
  });

  it("昼寝(198) credit reduces NEMUKE by 90 after a nap", () => {
    const s = buildEmptyGameState();
    setTflag(s, TFLAG_ID.あなた起床, 480);
    s.time.tickValue = 480 + 300; // 5h awake → 300
    expect(nemuke(s)).toBe(300);
    setTflag(s, TFLAG_ID.昼寝, 90); // napped
    expect(nemuke(s)).toBe(210); // 300 − 90
  });

  it("清醒劑(385) stimulant credit reduces NEMUKE", () => {
    const s = buildEmptyGameState();
    setTflag(s, TFLAG_ID.あなた起床, 480);
    s.time.tickValue = 480 + 800;
    s.master.state.CFLAG[CFLAG_ID.清醒劑] = 180;
    expect(nemuke(s)).toBe(800 - 180);
  });
});

// -- P-24: COMF402 就寝 gate (防大街睡 + NEMUKE≥720) ---------------------
describe("P-24: COMF402 就寝 execCheck", () => {
  it("blocked outdoors (street) regardless of sleepiness", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内"; // outdoor
    s.time.tickValue = 1200; // NEMUKE 1200 ≥ 720
    const r = sleepHandlerEntry.execCheck!(ctx(s, 402));
    expect(r.ok).toBe(false);
  });

  it("blocked when not sleepy (NEMUKE < 720), even indoors", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:霊夢私室"; // indoor private
    s.time.tickValue = 600; // NEMUKE 600 < 720
    const r = sleepHandlerEntry.execCheck!(ctx(s, 402));
    expect(r.ok).toBe(false);
  });

  it("allowed at the configured home once NEMUKE >= 720", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:霊夢私室";
    s.homeLocation = "神社:霊夢私室";
    s.time.tickValue = 1200; // NEMUKE 1200
    const r = sleepHandlerEntry.execCheck!(ctx(s, 402));
    expect(r.ok).toBe(true);
  });

  it("allows sleep in a configured 冥界 residence", () => {
    const s = buildEmptyGameState();
    s.homeLocation = "白玉楼:空室";
    s.master.location = "白玉楼:空室";
    s.time.tickValue = 1200;
    expect(sleepHandlerEntry.execCheck!(ctx(s, 402)).ok).toBe(true);
  });

  it("陪睡中 bypasses the outdoor-location gate", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内"; // outdoor
    s.master.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    s.time.tickValue = 1200; // still needs NEMUKE>=720
    const r = sleepHandlerEntry.execCheck!(ctx(s, 402));
    expect(r.ok).toBe(true);
  });
});

// -- P-17: COMF417 昼寝 gate (180≤NEMUKE≤720 + atMasterHome + 1/day) ------
// 2026-07-07: gate changed from `requiresPrivateRoom` (any 私室) to
// `atMasterHome` (only `state.homeLocation`, i.e. the player's own room,
// matching upstream `CFLAG:MASTER:現在位置 == CFLAG:MASTER:311`).
describe("P-17: COMF417 昼寝 execCheck", () => {
  // 417 is master-centric (requiresTarget:false) — target 0. Default
  // location is the master's own room (`state.homeLocation`); tests that
  // explore a different room must opt out via the second arg AND clear
  // `homeLocation` (or move it) to stay in sync.
  function napState(tickValue: number, location = "神社:自室") {
    const s = buildEmptyGameState();
    s.master.location = location;
    s.homeLocation = "神社:自室"; // CFLAG:MASTER:311 — the player's own room
    s.master.state.BASE[1] = 100; // 気力 (gate stamina check is off for 417)
    s.time.tickValue = tickValue; // 你起床 unset → NEMUKE == tickValue
    return s;
  }

  it("blocked just after wake (NEMUKE < 180)", () => {
    const s = napState(120); // 08:00+2h, only 120 min awake
    expect(comf417HandlerEntry.execCheck!(ctx(s, 417)).ok).toBe(false);
  });

  it("blocked when too tired (NEMUKE > 720)", () => {
    const s = napState(800);
    expect(comf417HandlerEntry.execCheck!(ctx(s, 417)).ok).toBe(false);
  });

  it("blocked outdoors (atMasterHome gate — not 神社:自室)", () => {
    const s = napState(300, "神社:境内"); // outdoor, NEMUKE 300 in window
    expect(comf417HandlerEntry.execCheck!(ctx(s, 417)).ok).toBe(false);
  });

  it("blocked in another private room (霊夢私室 — not the master's own)", () => {
    // Regression guard for the old (too lenient) `requiresPrivateRoom`
    // gate. Upstream `CFLAG:MASTER:現在位置 != CFLAG:MASTER:311` strictly
    // requires the player's own room — 霊夢私室 (or any other 私室) is
    // not enough.
    const s = napState(300, "神社:霊夢私室");
    expect(comf417HandlerEntry.execCheck!(ctx(s, 417)).ok).toBe(false);
  });

  it("blocked when already napped today (TFLAG:昼寝 > 0)", () => {
    const s = napState(300);
    setTflag(s, TFLAG_ID.昼寝, 90);
    expect(comf417HandlerEntry.execCheck!(ctx(s, 417)).ok).toBe(false);
  });

  it("allowed in the 180–720 window, in the master's own room, first nap of day", () => {
    const s = napState(300); // NEMUKE 300, 神社:自室 (== homeLocation), 昼寝 unset
    expect(comf417HandlerEntry.execCheck!(ctx(s, 417)).ok).toBe(true);
  });

  it("body sets TFLAG:昼寝 = 90 (the 1/day + NEMUKE credit)", () => {
    const s = napState(300);
    const result = comf417HandlerEntry.handler(ctx(s, 417));
    expect(getTflag(result.state, TFLAG_ID.昼寝)).toBe(90);
  });
});

// -- 403 休憩: NEMUKE >= 960 block ---------------------------------------
describe("COMF403 休憩 execCheck — NEMUKE ceiling", () => {
  // 403 requiresPrivateRoom (生成 gate) + nemuke max 959.
  function restState(tickValue: number) {
    const s = buildEmptyGameState();
    s.master.location = "神社:霊夢私室"; // private
    s.master.state.BASE[1] = 100;
    s.time.tickValue = tickValue; // NEMUKE == tickValue
    return s;
  }

  it("allowed when rested (NEMUKE < 960)", () => {
    const s = restState(300);
    expect(comf403HandlerEntry.execCheck!(ctx(s, 403)).ok).toBe(true);
  });

  it("allows rest in a generated room carrying PLACE_REST", () => {
    const bedroom = restState(300);
    bedroom.master.location = "白玉楼:空室";
    expect(comf403HandlerEntry.execCheck!(ctx(bedroom, 403)).ok).toBe(true);
  });

  it.each(["神社:脱衣所", "神社:風呂"])(
    "blocks a non-home private/bath fixture without PLACE_REST: %s",
    (location) => {
      const s = restState(300);
      s.homeLocation = "神社:自室";
      s.master.location = location;
      expect(comf403HandlerEntry.execCheck!(ctx(s, 403)).ok).toBe(false);
    },
  );

  it("allows the shrine warehouse after its upstream futon flag is restored", () => {
    const s = restState(300);
    s.homeLocation = "神社:自室";
    s.master.location = "神社:倉庫";
    expect(comf403HandlerEntry.execCheck!(ctx(s, 403)).ok).toBe(true);
  });

  it("allows rest at the configured home even without a room rest flag", () => {
    const s = restState(300);
    s.homeLocation = "人間之里:長屋前";
    s.master.location = "人間之里:長屋前";
    expect(comf403HandlerEntry.execCheck!(ctx(s, 403)).ok).toBe(true);
  });

  it("blocked once too tired (NEMUKE >= 960)", () => {
    const s = restState(960);
    expect(comf403HandlerEntry.execCheck!(ctx(s, 403)).ok).toBe(false);
  });
});
