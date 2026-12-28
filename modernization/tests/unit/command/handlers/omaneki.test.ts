/**
 * Slice O3 — OMANEKI 私室 697/698/699 tests.
 *
 * Pins the OMANEKI state core + the three handler gates + the exit flow.
 * State level: omanekiEnter writes 招待 + 初期位置 + 現在位置 (room 98 =
 * "神社:待客室") + initial YOGORE[OMANEKI] by 汚臭耐性; omanekiLeave clears
 * 招待 on both + moves them back to homeLocation.
 */

import { describe, expect, it } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  omaneki697HandlerEntry,
  omaneki697Prompt,
} from "../../../../runtime/command/handlers/omaneki-697.js";
import { omaneki698HandlerEntry } from "../../../../runtime/command/handlers/omaneki-698.js";
import { omaneki699HandlerEntry } from "../../../../runtime/command/handlers/omaneki-699.js";
import {
  OMANEKIBEYA_ID,
  OMANEKI_PLACE,
  initialOmanekiDirt,
  omanekiEnter,
  omanekiLeave,
  omanekiPlaceOf,
} from "../../../../runtime/world/omaneki.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

const zeroRng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T,>(a: readonly T[]) => a[0]!,
};
/** `RAND n` → n-1: tier roll 9 → CASE 4; 积攒度 0 → no ONABARE. */
const maxRng: Rng = {
  next: () => 0.99,
  int: (n) => n - 1,
  pick: <T,>(a: readonly T[]) => a[a.length - 1]!,
};

/** A 697 visit state: master away from base (shrine) at chara 1's 紅魔館 home,
 *  no active date, chara 1 present + 恋慕, stamina high enough to avoid the
 *  force-tier-1 arm (体力 < 1000). */
function make697VisitState() {
  const state = buildSeededGameState();
  state.homeLocation = "神社:自室";
  state.master.homeLocation = "神社:自室";
  state.master.location = "紅魔館:帕秋莉私室";
  state.master.state.CFLAG[CFLAG_ID.自宅位置] = 0;
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.MAXBASE[BASE_ID.気力] = 2000;
  const s = emptyCharaSlotState();
  s.BASE[BASE_ID.体力] = 2000;
  s.BASE[BASE_ID.気力] = 2000;
  s.MAXBASE[BASE_ID.気力] = 2000;
  s.TALENT[TALENT_ID.恋慕] = 1;
  s.CFLAG[CFLAG_ID.自宅位置] = 0;
  state.charas[1] = {
    charaNum: 1,
    callName: "帕秋莉",
    location: "紅魔館:帕秋莉私室",
    homeLocation: "紅魔館:帕秋莉私室",
    state: s,
  };
  return state;
}

function makeStateOnHomeDate() {
  const state = buildSeededGameState();
  state.homeLocation = "神社:自室";
  // Master + chara 1 both at 人間之里:中央広場 (a date-map room).
  state.master.location = "人間之里:中央広場";
  state.master.homeLocation = "神社:自室";
  state.master.state.CFLAG[CFLAG_ID.约会中] = 2;
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.MAXBASE[BASE_ID.気力] = 2000;
  // Chara 1 co-present at the same room (date map).
  const s = emptyCharaSlotState();
  s.BASE[BASE_ID.体力] = 2000;
  s.BASE[BASE_ID.気力] = 2000;
  s.MAXBASE[BASE_ID.気力] = 2000;
  s.CFLAG[CFLAG_ID.自宅位置] = 0;
  s.TALENT[TALENT_ID.恋慕] = 1;
  // emptyCharaSlotState leaves s.location == "" — set it explicitly.
  s.location = "人間之里:中央広場";
  state.charas[1] = {
    charaNum: 1,
    callName: "霊夢",
    location: "人間之里:中央広場",
    homeLocation: "人間之里:中央広場",
    state: s,
  };
  // The date partner is chara 2 (a different NPC) so chara 1 stays a
  // valid 697 visit candidate (upstream filters the date partner out
  // of the B9 list: `SIF LOCAL == FLAG:デート相手 → CONTINUE`).
  // chara 2 has no 恋慕 (only 思慕) + high trust to avoid the 嫉妬/浮気
  // gate in 697/698 (a co-present 恋慕 + 信赖<1000 chara triggers 浮気).
  const partner = emptyCharaSlotState();
  partner.BASE[BASE_ID.体力] = 2000;
  partner.BASE[BASE_ID.気力] = 2000;
  partner.MAXBASE[BASE_ID.気力] = 2000;
  partner.TALENT[TALENT_ID.思慕] = 1;
  partner.CFLAG[CFLAG_ID.信頼度] = 1500;
  partner.location = "人間之里:中央広場";
  state.charas[2] = {
    charaNum: 2,
    callName: "魔理沙",
    location: "人間之里:中央広場",
    homeLocation: "人間之里:中央広場",
    state: partner,
  };
  state.flagStore[FLAG_ID.デート相手] = 2;
  return state;
}

function ctx(
  state: GameState,
  opts: Partial<Pick<CommandContext, "actor" | "target" | "commandNo" | "promptAnswer" | "rng">> = {},
): CommandContext {
  return {
    state,
    actor: opts.actor ?? 0,
    target: opts.target ?? 1,
    commandNo: opts.commandNo ?? 697,
    rng: opts.rng ?? zeroRng,
    now: () => 0,
    promptAnswer: opts.promptAnswer,
  };
}

type GameState = ReturnType<typeof makeStateOnHomeDate>;

describe("omaneki state core", () => {
  it("OMANEKIBEYA_ID = 98 (matches upstream)", () => {
    expect(OMANEKIBEYA_ID).toBe(98);
  });

  it("OMANEKI_PLACE is the modern 待客室 string", () => {
    expect(OMANEKI_PLACE).toBe("神社:待客室");
  });

  it("omanekiPlaceOf wraps the chara name in the 私室 format", () => {
    expect(omanekiPlaceOf("霊夢")).toBe("霊夢の私室");
    expect(omanekiPlaceOf("魔理沙")).toBe("魔理沙の私室");
  });

  it("initialOmanekiDirt follows 汚臭耐性: 0→1999 / 1→3999 / -1→0 / -2→0 (clamped)", () => {
    // ERB formula: MAX(1999 + (TALENT:61 * 2000), 0)
    // 0 = 普通 (no talent) → 1999 (middle dirt)
    // 1 = 鈍感 → 1999 + 2000 = 3999 (max dirt)
    // -1 = 敏感 → 1999 - 2000 = -1, clamped to 0 (no dirt)
    // -2 = 無視 → 1999 - 4000 = -2001, clamped to 0 (no dirt)
    expect(initialOmanekiDirt(0)).toBe(1999);
    expect(initialOmanekiDirt(1)).toBe(3999);
    expect(initialOmanekiDirt(-1)).toBe(0);
    expect(initialOmanekiDirt(-2)).toBe(0);
  });

  it("omanekiEnter writes 招待 + 初期位置 + 現在位置 + YOGORE", () => {
    const state = makeStateOnHomeDate();
    const r = omanekiEnter(state, 1);
    expect(r.ok).toBe(true);
    expect(state.master.state.CFLAG[CFLAG_ID.招待]).toBe(1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.招待]).toBe(1);
    expect(state.master.state.CFLAG[CFLAG_ID.初期位置]).toBe(OMANEKIBEYA_ID);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.初期位置]).toBe(OMANEKIBEYA_ID);
    expect(state.master.location).toBe(OMANEKI_PLACE);
    expect(state.charas[1]!.location).toBe(OMANEKI_PLACE);
    // YOGORE seeded by 汚臭耐性 (=0 by default → 1999).
    expect(state.yogore?.[OMANEKI_PLACE]).toBe(1999);
  });

  it("omanekiEnter is idempotent on re-enter (does not reset YOGORE)", () => {
    const state = makeStateOnHomeDate();
    omanekiEnter(state, 1);
    // Simulate bath time — drop YOGORE to 500.
    if (state.yogore) state.yogore[OMANEKI_PLACE] = 500;
    omanekiEnter(state, 1);
    // YOGORE should NOT be re-seeded to 1999.
    expect(state.yogore?.[OMANEKI_PLACE]).toBe(500);
  });

  it("omanekiLeave clears 招待 on both + returns to homeLocation", () => {
    const state = makeStateOnHomeDate();
    omanekiEnter(state, 1);
    const r = omanekiLeave(state, "神社:自室");
    expect(r.exitedFromTarget).toBe(1);
    expect(r.homeLocation).toBe("神社:自室");
    expect(state.master.state.CFLAG[CFLAG_ID.招待]).toBe(0);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.招待]).toBe(0);
    expect(state.master.location).toBe("神社:自室");
    expect(state.charas[1]!.location).toBe("神社:自室");
  });

  it("omanekiEnter rejects charaNum 0 or missing", () => {
    const state = makeStateOnHomeDate();
    expect(omanekiEnter(state, 0).ok).toBe(false);
    expect(omanekiEnter(state, 999).ok).toBe(false);
  });
});

describe("COMF697 部屋を訪ねる / ODEKAKE O3", () => {
  it("is registered in the live command catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(697)).toBe(true);
  });

  it("prompt offers co-present 恋慕 chara as a pick_one", () => {
    const state = makeStateOnHomeDate();
    const spec = omaneki697Prompt(ctx(state));
    expect(spec?.kind).toBe("pick_one");
    expect(spec?.options.map((o) => o.id)).toEqual([1]);
    expect(spec?.options[0]?.label).toBe("霊夢の私室");
  });

  it("blocks at home base / during 诶嘿嘿 / without candidates", () => {
    const at = makeStateOnHomeDate();
    at.master.location = "神社:自室";
    expect(omaneki697HandlerEntry.execCheck!(ctx(at)).ok).toBe(false);

    const generatedHome = makeStateOnHomeDate();
    generatedHome.homeLocation = "饭纲丸邸:龙的卧室";
    generatedHome.master.homeLocation = generatedHome.homeLocation;
    generatedHome.master.location = generatedHome.homeLocation;
    expect(omaneki697HandlerEntry.execCheck!(ctx(generatedHome)).ok).toBe(false);

    const h = makeStateOnHomeDate();
    h.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(omaneki697HandlerEntry.execCheck!(ctx(h)).ok).toBe(false);

    const noCand = makeStateOnHomeDate();
    // Non-恋慕/思慕 residents remain valid candidates and are downgraded
    // after the RAND roll. Remove the resident entirely for the true empty
    // candidate case.
    delete noCand.charas[1];
    expect(omaneki697HandlerEntry.execCheck!(ctx(noCand)).ok).toBe(false);
  });

  it("blocks the whole command while a date is active (デート相手 set)", () => {
    // The date-partner state (makeStateOnHomeDate) has flagStore:デート相手 = 2
    // — the full ceremony refuses to visit anyone mid-date (ERB 77-80).
    const state = makeStateOnHomeDate();
    const res = omaneki697HandlerEntry.handler(
      ctx(state, {
        promptAnswer: { kind: "pick_sequence", values: [1] },
      }),
    );
    expect(res.outcome).toBe("blocked");
    expect(res.state.master.location).toBe("人間之里:中央広場");
  });

  it("CASE 4 + 打扰了 + 恋慕 → omanekiEnter (moves to 待客室 + TIME+3)", () => {
    // A visit state WITHOUT an active date. RAND:10 → 9 (tier 4), 积攒度 0 →
    // no ONABARE; CASE 4 ASK_YN answer 0 (打扰了) + 恋慕 → OMANEKI_ENTER.
    const state = make697VisitState();
    const res = omaneki697HandlerEntry.handler(
      ctx(state, {
        rng: maxRng,
        promptAnswer: { kind: "pick_sequence", values: [1, 0] },
      }),
    );
    expect(res.outcome).toBe("ok");
    expect(res.state.master.location).toBe(OMANEKI_PLACE);
    expect(res.state.charas[1]!.location).toBe(OMANEKI_PLACE);
    expect(res.state.time.tickValue).toBe(3);
    expect(res.state.master.state.CFLAG[CFLAG_ID.招待]).toBe(1);
    // The 1/day visit latch was stamped.
    expect(res.state.charas[1]!.state.TCVAR[TCVAR_ID.お宅訪問]).toBe(1);
  });
});

describe("COMF698 部屋に入る / ODEKAKE O3", () => {
  it("is registered in the live command catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(698)).toBe(true);
  });

  it("blocks when master is not at the chara's home", () => {
    const state = makeStateOnHomeDate();
    state.master.location = "人間之里:中央広場";
    state.charas[1]!.location = "人間之里:中央広場";
    // Master not co-located with the chara's home.
    state.charas[1]!.homeLocation = "人間之里:鈴奈庵";
    expect(omaneki698HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("blocks when target is not fallen + not 発情 + no 催眠", () => {
    const state = makeStateOnHomeDate();
    state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 0;
    state.charas[1]!.state.TALENT[TALENT_ID.思慕] = 0;
    state.charas[1]!.state.TALENT[TALENT_ID.淫乱] = 0;
    state.charas[1]!.state.TALENT[TALENT_ID.愛欲] = 0;
    state.charas[1]!.state.TALENT[TALENT_ID.炮友] = 0;
    expect(omaneki698HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("allows when 恋慕 or 思慕 or 淫乱 or 愛欲 or 炮友≠0 (IS_FALLEN)", () => {
    for (const tid of [
      TALENT_ID.恋慕,
      TALENT_ID.思慕,
      TALENT_ID.淫乱,
      TALENT_ID.愛欲,
      TALENT_ID.炮友,
    ]) {
      const state = makeStateOnHomeDate();
      // All others 0
      state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 0;
      state.charas[1]!.state.TALENT[TALENT_ID.思慕] = 0;
      state.charas[1]!.state.TALENT[TALENT_ID.淫乱] = 0;
      state.charas[1]!.state.TALENT[TALENT_ID.愛欲] = 0;
      state.charas[1]!.state.TALENT[TALENT_ID.炮友] = 0;
      state.charas[1]!.state.TALENT[tid] = 1;
      expect(omaneki698HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
    }
  });

  it("blocks during 睡眠 / 時停 / 潜伏", () => {
    // Note: 诶嘿嘿 is NOT in upstream 698's gate (only 697's) — 698 is a
    // committed "enter the private room" action that supersedes 诶嘿嘿.
    // The 睡眠 gate is on the MASTER (not the target), per upstream.
    const s = makeStateOnHomeDate();
    s.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(omaneki698HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);

    const t = makeStateOnHomeDate();
    t.flagStore[FLAG_ID.時間停止] = 1;
    expect(omaneki698HandlerEntry.execCheck!(ctx(t)).ok).toBe(false);

    const sn = makeStateOnHomeDate();
    sn.flagStore[FLAG_ID.潜伏] = 1;
    expect(omaneki698HandlerEntry.execCheck!(ctx(sn)).ok).toBe(false);
  });

  it("handler moves master + target + advances TIME by 1", () => {
    const state = makeStateOnHomeDate();
    const before = state.time.tickValue;
    const res = omaneki698HandlerEntry.handler(ctx(state));
    expect(res.outcome).toBe("ok");
    expect(res.state.master.location).toBe(OMANEKI_PLACE);
    expect(res.state.charas[1]!.location).toBe(OMANEKI_PLACE);
    expect(res.state.time.tickValue).toBe(before + 1);
  });

  it("blocks when 嫉妬 (chara 60 恋慕) is co-present", () => {
    const state = makeStateOnHomeDate();
    const sixty = emptyCharaSlotState();
    sixty.CFLAG[CFLAG_ID.自宅位置] = 0;
    sixty.TALENT[TALENT_ID.恋慕] = 1;
    sixty.location = state.master.location;
    state.charas[60] = {
      charaNum: 60,
      callName: "輝夜",
      location: state.master.location,
      homeLocation: state.master.location,
      state: sixty,
    };
    expect(omaneki698HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
    const res = omaneki698HandlerEntry.handler(ctx(state));
    // Detection happens in handler — returns noop with jealousy text.
    expect(res.outcome).toBe("noop");
    // Master not moved.
    expect(res.state.master.location).toBe("人間之里:中央広場");
  });
});

describe("COMF699 外に出る / ODEKAKE O3", () => {
  it("is registered in the live command catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(699)).toBe(true);
  });

  it("blocks when master is not in the OMANEKI place", () => {
    const state = makeStateOnHomeDate();
    expect(omaneki699HandlerEntry.execCheck!(ctx(state, { commandNo: 699 })).ok).toBe(false);
  });

  it("blocks when 気力 == 0", () => {
    const state = makeStateOnHomeDate();
    omanekiEnter(state, 1);
    state.master.state.BASE[BASE_ID.気力] = 0;
    expect(omaneki699HandlerEntry.execCheck!(ctx(state, { commandNo: 699 })).ok).toBe(false);
  });

  it("handler clears 招待 + moves both back to homeLocation", () => {
    const state = makeStateOnHomeDate();
    omanekiEnter(state, 1);
    const res = omaneki699HandlerEntry.handler(ctx(state, { commandNo: 699 }));
    expect(res.outcome).toBe("ok");
    expect(res.state.master.state.CFLAG[CFLAG_ID.招待]).toBe(0);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.招待]).toBe(0);
    // Home is 人間之里:中央広場 (the date-map room we entered from).
    // 699's `omanekiLeave` falls back to `state.homeLocation` (=神社:自室)
    // when no override is passed.
    expect(res.state.master.location).toBe(state.homeLocation);
  });
});
