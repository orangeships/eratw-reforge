import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { rukoto420HandlerEntry } from "../../../../runtime/command/handlers/rukoto-420.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { FLAG_ID, CFLAG_ID } from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 420, rng, now: () => 0, promptAnswer };
}

function seedChara(
  s: ReturnType<typeof buildEmptyGameState>,
  charaNum: number,
  callName: string,
  location: string,
) {
  s.charas[charaNum] = { charaNum, callName, location, state: emptyCharaSlotState() };
}

function baseState() {
  const s = buildEmptyGameState();
  s.master.location = "神社:居間";
  // @COM_ABLE420 CASE 0: 留琴 = Chara #2 must be co-present (same room, awake).
  seedChara(s, 2, "留琴", "神社:居間");
  return s;
}

function narration(r: ReturnType<typeof rukoto420HandlerEntry.handler>): string {
  return r.events.map((e) => (e.kind === "NARRATION" ? e.text : "")).join("\n");
}

describe("command/handlers/rukoto-420 (COMF420 る～ことと話す)", () => {
  it("registerDailyHandlers includes the 420 handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(420)).toBe(true);
  });

  // -- execCheck (@COM_ABLE420) --

  it("available at a base (AT_HOME) with 留琴 co-present; blocked off-base and under time-stop", () => {
    expect(rukoto420HandlerEntry.execCheck!(ctx(baseState())).ok).toBe(true);

    const off = baseState();
    off.master.location = "魔界:入口"; // not a base map
    expect(rukoto420HandlerEntry.execCheck!(ctx(off)).ok).toBe(false);

    const stopped = baseState();
    stopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(rukoto420HandlerEntry.execCheck!(ctx(stopped)).ok).toBe(false);
  });

  it("only shows when 留琴 (Chara #2) is co-present and awake (@COM_ABLE420 CASE 0)", () => {
    // 留琴 in another room → blocked.
    const away = baseState();
    away.charas[2]!.location = "神社:本堂";
    expect(rukoto420HandlerEntry.execCheck!(ctx(away)).ok).toBe(false);

    // 留琴 co-present but sleeping → blocked (ERB:480).
    const asleep = baseState();
    asleep.charas[2]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(rukoto420HandlerEntry.execCheck!(ctx(asleep)).ok).toBe(false);

    // 留琴 not instantiated at all → blocked.
    const gone = baseState();
    delete gone.charas[2];
    expect(rukoto420HandlerEntry.execCheck!(ctx(gone)).ok).toBe(false);

    // 紅魔館 (map 3) helper room (323) not built → blocked faithfully.
    const koumakan = baseState();
    koumakan.master.location = "紅魔館:大廳";
    expect(rukoto420HandlerEntry.execCheck!(ctx(koumakan)).ok).toBe(false);
  });

  it("prompt lists the 4 upstream menu options", () => {
    const spec = rukoto420HandlerEntry.prompt!(ctx(baseState()));
    expect(spec?.options.map((o) => o.id)).toEqual([0, 1, 2, 100]);
  });

  // -- handler branches --

  it("找人 (0) reports charas in the current map, excludes other maps, no turn", () => {
    const s = baseState();
    seedChara(s, 1, "灵梦", "神社:本堂");
    seedChara(s, 2, "魔理沙", "命蓮寺:境内"); // different base map
    const r = rukoto420HandlerEntry.handler(ctx(s, pickOneAnswer(0)));
    const text = narration(r);
    expect(text).toContain("灵梦：神社:本堂");
    expect(text).not.toContain("魔理沙");
    expect(r.outcome).toBe("noop"); // info command consumes no turn
    expect(r.state.time.tickValue).toBe(s.time.tickValue);
  });

  it("扫除 (1) reports room cleanliness for this map", () => {
    const r = rukoto420HandlerEntry.handler(ctx(baseState(), pickOneAnswer(1)));
    expect(narration(r)).toContain("清洁度");
    expect(r.outcome).toBe("noop");
  });

  it("git flavor (2) prints the gag", () => {
    const r = rukoto420HandlerEntry.handler(ctx(baseState(), pickOneAnswer(2)));
    expect(narration(r)).toContain("git");
  });

  it("nameless helper defaults to 留琴 at the shrine, 女仆妖精 at 紅魔館", () => {
    const shrine = rukoto420HandlerEntry.prompt!(ctx(baseState()));
    expect(shrine?.question).toContain("留琴");
    const koumakan = baseState();
    koumakan.master.location = "紅魔館:大廳";
    expect(rukoto420HandlerEntry.prompt!(ctx(koumakan))?.question).toContain("女仆妖精");
  });
});
