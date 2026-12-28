/**
 * Slice O2 — `sansaku-604.ts` (COMF604 散歩する) tests.
 *
 * Pins the pure walk-time formula + the handler orchestration:
 *   - prompt is the 7 ODEKAKE_ZONES as a pick_one
 *   - gate requires `!AT_HOME` + no 诶嘿嘿/潜伏/约会道中
 *   - handler moves master + date partner, advances TIME by walkMin,
 *     bumps 约会道中 by walkMin
 *   - chosen zone's representative room is the new master.location
 *   - Manhattan distance × 2 (the up-stream 散歩所要時間 formula)
 */

import { describe, expect, it } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  sansaku604HandlerEntry,
  walkMinutesBetween,
  sansakuPrompt,
} from "../../../../runtime/command/handlers/sansaku-604.js";
import { sweetsShop617HandlerEntry } from "../../../../runtime/command/handlers/sweets-617.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import {
  CFLAG_ID,
  FLAG_ID,
} from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";
import { ODEKAKE_ZONES } from "../../../../runtime/world/odekake-village.js";
import { ODEKAKE_MAP_ID_VILLAGE } from "../../../../runtime/world/odekake.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

const zeroRng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T,>(a: readonly T[]) => a[0]!,
};

function makeStateOnDate() {
  const state = buildSeededGameState();
  state.homeLocation = "神社:自室";
  state.master.location = "人間之里:中央広場";
  state.master.homeLocation = "神社:自室";
  state.master.state.CFLAG[CFLAG_ID.约会中] = ODEKAKE_MAP_ID_VILLAGE;
  state.master.state.CFLAG[CFLAG_ID.現在位置] = 201; // upstream P202
  state.charas[1] = {
    charaNum: 1,
    callName: "霊夢",
    location: "人間之里:中央広場",
    homeLocation: "神社:客間",
    state: emptyCharaSlotState(),
  };
  state.charas[1]!.state.CFLAG[CFLAG_ID.约会中] = ODEKAKE_MAP_ID_VILLAGE;
  state.charas[1]!.state.CFLAG[CFLAG_ID.現在位置] = 201;
  state.flagStore[FLAG_ID.デート相手] = 1;
  setTflag(state, TFLAG_ID.约会道中, 0);
  return state;
}

function ctx(
  state: ReturnType<typeof makeStateOnDate>,
  opts: Partial<Pick<CommandContext, "actor" | "target" | "commandNo" | "promptAnswer">> = {},
): CommandContext {
  return {
    state,
    actor: opts.actor ?? 0,
    target: opts.target ?? 1,
    commandNo: opts.commandNo ?? 604,
    rng: zeroRng,
    now: () => 0,
    promptAnswer: opts.promptAnswer,
  };
}

describe("COMF604 散歩する / ODEKAKE O2", () => {
  it("is registered in the live command catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(604)).toBe(true);
  });

  it("offers the 7 ODEKAKE_ZONES as a pick_one prompt", () => {
    const spec = sansakuPrompt({ state: makeStateOnDate() });
    expect(spec?.kind).toBe("pick_one");
    expect(spec?.options.map((o) => o.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // Currently at zone 1 (広場); the option's detail should be "现在地".
    const here = spec?.options.find((o) => o.id === 1);
    expect(here?.detail).toBe("现在地");
  });

  it("blocks when master is at the home base", () => {
    const at = makeStateOnDate();
    at.master.location = "神社:自室";
    at.master.state.CFLAG[CFLAG_ID.约会中] = 0; // 退据点
    expect(sansaku604HandlerEntry.execCheck!(ctx(at)).ok).toBe(false);
  });

  it("blocks when 诶嘿嘿==2 (mid-H) or 约会道中 mid-stroll", () => {
    const h = makeStateOnDate();
    h.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(sansaku604HandlerEntry.execCheck!(ctx(h)).ok).toBe(false);

    const stroll = makeStateOnDate();
    setTflag(stroll, TFLAG_ID.约会道中, 5);
    expect(sansaku604HandlerEntry.execCheck!(ctx(stroll)).ok).toBe(false);
  });

  it("walkMinutesBetween is Manhattan × 2", () => {
    // 広場 (col=5,row=5) → 商家町 (col=7,row=5) = 2 grids → 4 min.
    const hiroba = ODEKAKE_ZONES.find((z) => z.zone === "広場")!;
    const shouten = ODEKAKE_ZONES.find((z) => z.zone === "商家町")!;
    expect(walkMinutesBetween(hiroba, shouten)).toBe(4);
    // 広場 → 呑屋小道 (col=5,row=7) = 2 grids → 4 min.
    const nomi = ODEKAKE_ZONES.find((z) => z.zone === "呑屋小道")!;
    expect(walkMinutesBetween(hiroba, nomi)).toBe(4);
    // 広場 → 寺子屋 (col=7,row=3) = 4 grids → 8 min.
    const terakoya = ODEKAKE_ZONES.find((z) => z.zone === "寺子屋")!;
    expect(walkMinutesBetween(hiroba, terakoya)).toBe(8);
  });

  it("moves master + date partner to the chosen zone + advances TIME", () => {
    const state = makeStateOnDate();
    const shouten = ODEKAKE_ZONES.find((z) => z.zone === "商家町")!;
    const res = sansaku604HandlerEntry.handler(
      ctx(state, { promptAnswer: pickOneAnswer(shouten.region) }),
    );
    expect(res.outcome).toBe("ok");
    expect(res.state.master.location).toBe(shouten.representativeLocation);
    expect(res.state.charas[1]!.location).toBe(shouten.representativeLocation);
    // 広場 → 商家町 = 4 min walk.
    expect(res.state.time.tickValue).toBe(4);
    // デート道中 += 4.
    expect(getTflag(res.state, TFLAG_ID.约会道中)).toBe(4);
  });

  it("moves to the SAME zone with 0 walk time (idempotent)", () => {
    const state = makeStateOnDate();
    const hiroba = ODEKAKE_ZONES.find((z) => z.zone === "広場")!;
    const res = sansaku604HandlerEntry.handler(
      ctx(state, { promptAnswer: pickOneAnswer(hiroba.region) }),
    );
    expect(res.outcome).toBe("ok");
    expect(res.state.master.location).toBe(hiroba.representativeLocation);
    expect(res.state.time.tickValue).toBe(0);
    expect(getTflag(res.state, TFLAG_ID.约会道中)).toBe(0);
  });

  it("blocking a no-zone answer is a noop (date state untouched)", () => {
    const state = makeStateOnDate();
    const res = sansaku604HandlerEntry.handler(ctx(state));
    expect(res.outcome).toBe("noop");
    expect(res.state.master.location).toBe("人間之里:中央広場");
    expect(getTflag(res.state, TFLAG_ID.约会道中)).toBe(0);
  });

  it("does not move the partner when no FLAG:约会的对象 is set", () => {
    const state = makeStateOnDate();
    state.flagStore[FLAG_ID.デート相手] = 0;
    const shouten = ODEKAKE_ZONES.find((z) => z.zone === "商家町")!;
    const res = sansaku604HandlerEntry.handler(
      ctx(state, { promptAnswer: pickOneAnswer(shouten.region) }),
    );
    expect(res.outcome).toBe("ok");
    expect(res.state.master.location).toBe(shouten.representativeLocation);
    // Partner stays at the previous representative room.
    expect(res.state.charas[1]!.location).toBe("人間之里:中央広場");
  });

  it("after 散歩, 617 甘味処 is reachable from 広場 / 217 甜品店 (O2 unlocks)", () => {
    // 604 lands master at the zone's representative room. The 広場 zone
    // includes 人間之里 (the gate, P201) per @MAP_SEARCH_REPLACEMENT_2,
    // and 217 甜品店 is its own representative. SWEETS_SHOP returns true
    // for both — so post-散歩 617 is a faithful 1-step reach (i.e., the
    // player walked to 広場 and can now sweet-shop there).
    const state = makeStateOnDate();
    const hiroba = ODEKAKE_ZONES.find((z) => z.zone === "広場")!;
    const moved = sansaku604HandlerEntry.handler(
      ctx(state, { promptAnswer: pickOneAnswer(hiroba.region) }),
    );
    expect(moved.outcome).toBe("ok");
    // 4.980 @SWEETS_SHOP accepts the public 広場 zone away from home.
    // The pre-existing AI route still requires the gate or the actual shop.
    expect(moved.state.master.location).toBe("人間之里:中央広場");
    const canInvite = () => sweetsShop617HandlerEntry.execCheck!(
      ctx(moved.state, { commandNo: 617, target: 1 }),
    ).ok;
    expect(canInvite()).toBe(true);
    moved.state.aiPresentationActive = true;
    expect(canInvite()).toBe(false);
    const atGate = moved.state;
    atGate.master.location = "人間之里";
    atGate.charas[1]!.location = "人間之里";
    expect(
      sweetsShop617HandlerEntry.execCheck!(
        ctx(atGate, { commandNo: 617, target: 1 }),
      ).ok,
    ).toBe(true);
  });
});
