/**
 * COMF697 部屋を訪ねる full-ceremony tests — RAND:10 tier matrix, gates,
 * COM697_1 SOURCE, setsubun, ONABARE integration. The staged prompt flow is
 * pinned here at the handler level (the store drives the multi-stage UI).
 *
 * RNG contract: `planOmaneki697` consumes `int(10)` (tier) then, when
 * tier>1 && 积攒度>300, `int(积攒度+幸運*50)` + `int(700)` (ONABARE). The
 * handler then consumes per-branch rolls (翌日来訪 `int(2)`, setsubun snack
 * `int(5)`, onabare internals). `seqRng` feeds fixed values in order.
 */
import { describe, it, expect } from "vitest";
import type { CommandContext, Rng } from "../../../../runtime/command/index.js";
import { omaneki697HandlerEntry } from "../../../../runtime/command/handlers/omaneki-697.js";
import { omaneki697Prompt } from "../../../../runtime/command/handlers/omaneki-697.js";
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
import { configurePrivateAccess } from "../../../../runtime/world/private-door-state.js";
import { runOnanism } from "../../../../runtime/world/onanism.js";

/** `int` returns successive fixed values (clamped to < max), `next` 0.5. */
function seqRng(...values: number[]): Rng {
  let i = 0;
  return {
    next: () => 0.5,
    int: (n) => {
      const v = values[Math.min(i, values.length - 1)] ?? 0;
      i += 1;
      return v % n;
    },
    pick: (a) => a[0]!,
  };
}

function makeVisitState(opts: {
  chara?: number;
  恋慕?: number;
  思慕?: number;
  积攒度?: number;
  体力?: number;
  season?: number;
  date?: number;
  心情?: number;
  信頼度?: number;
} = {}) {
  const state = buildSeededGameState();
  state.homeLocation = "神社:自室";
  state.master.homeLocation = "神社:自室";
  state.master.location = "紅魔館:帕秋莉私室";
  state.master.state.CFLAG[CFLAG_ID.自宅位置] = 0;
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.MAXBASE[BASE_ID.気力] = 2000;
  state.master.state.ABL[ABL_ID.話術技能] = 3;
  if (opts.season !== undefined) state.time.season = opts.season;
  if (opts.date !== undefined) state.time.date = opts.date;
  const n = opts.chara ?? 1;
  const s = emptyCharaSlotState();
  s.BASE[BASE_ID.体力] = opts.体力 ?? 2000;
  s.BASE[BASE_ID.気力] = 2000;
  s.MAXBASE[BASE_ID.気力] = 2000;
  s.TALENT[TALENT_ID.恋慕] = opts.恋慕 ?? 1;
  s.TALENT[TALENT_ID.思慕] = opts.思慕 ?? 0;
  if (opts.积攒度 !== undefined) s.CFLAG[CFLAG_ID.溜まってる度] = opts.积攒度;
  if (opts.信頼度 !== undefined) s.CFLAG[CFLAG_ID.信頼度] = opts.信頼度;
  s.CFLAG[CFLAG_ID.好感度] = 2000;
  if (opts.心情 !== undefined) s.TALENT[TALENT_ID.心情] = opts.心情;
  s.CFLAG[CFLAG_ID.自宅位置] = 0;
  state.charas[n] = {
    charaNum: n,
    callName: "帕秋莉",
    location: "紅魔館:帕秋莉私室",
    homeLocation: "紅魔館:帕秋莉私室",
    state: s,
  };
  return state;
}

function ctx(
  state: ReturnType<typeof makeVisitState>,
  rng: Rng,
  answer?: { kind: "pick_sequence"; values: (number | string)[] },
): CommandContext {
  return {
    state,
    actor: 0,
    target: 1,
    commandNo: 697,
    rng,
    now: () => 0,
    promptAnswer: answer,
  };
}

/** tier 1 (RAND:10 → 0). */
const TIER1 = seqRng(0);
/** tier 2 (RAND:10 → 3). */
const TIER2 = seqRng(3);
/** tier 3 (RAND:10 → 6). */
const TIER3 = seqRng(6);
/** tier 4 (RAND:10 → 9). */
const TIER4 = seqRng(9);

describe("COMF697 — RAND:10 tier branches", () => {
  it("picker includes a non-love resident so the post-roll downgrade is reachable", () => {
    const state = makeVisitState({ 恋慕: 0, 思慕: 0 });
    const spec = omaneki697Prompt(ctx(state, TIER3));
    expect(spec?.kind).toBe("pick_one");
    expect(spec && "options" in spec ? spec.options.map((option) => option.id) : []).toContain(1);
  });

  it("tier 1 same-room: 打开门缝…请不要擅自进来 + TIME+3 (OWARI)", () => {
    const state = makeVisitState();
    const res = omaneki697HandlerEntry.handler(ctx(state, TIER1, { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(3);
    const texts = res.events.map((e) => e.text).join(" ");
    expect(texts).toContain("打开门缝");
    expect(texts).toContain("请不要擅自进来");
    // 1/day latch consumed even by a no-response visit.
    expect(res.state.charas[1]!.state.TCVAR[TCVAR_ID.お宅訪問]).toBe(1);
  });

  it("tier 2: 多忙 + 翌日来訪 ASK + COM697_1 SOURCE + TIME+5", () => {
    const state = makeVisitState();
    const before = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    // 翌日来訪 roll int(2) → 0 hits → 翌日来訪=1.
    const res = omaneki697HandlerEntry.handler(ctx(state, seqRng(3, 0), { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(5);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.翌日来訪]).toBe(1);
    // COM697_1 ran → 好感度 rose.
    expect((res.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0)).toBeGreaterThan(before);
    expect(res.events.map((e) => e.text).join(" ")).toContain("今天没有时间");
  });

  it("tier 3: 稍待 + ×3.5 SOURCE (好感度BONUS 200) + TIME+30", () => {
    const state = makeVisitState();
    const before = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    const res = omaneki697HandlerEntry.handler(ctx(state, seqRng(6, 1), { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(30);
    expect(res.events.map((e) => e.text).join(" ")).toContain("谈笑了一段时间");
    // tier3 favorBias 200 → larger gain than tier2 would give.
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]!).toBeGreaterThan(before + 200);
  });

  it("tier 4 + 邀请约会 (1) → date session starts", () => {
    const state = makeVisitState();
    const res = omaneki697HandlerEntry.handler(ctx(state, TIER4, { kind: "pick_sequence", values: [1, 1] }));
    expect(res.outcome).toBe("ok");
    expect(res.state.dateSession?.partner).toBe(1);
    expect(res.state.flagStore[FLAG_ID.デート相手]).toBe(1);
    expect(res.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(60);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(60);
  });

  it("tier 4 + 打扰了 (0) but !恋慕 → forced date", () => {
    const state = makeVisitState({ 恋慕: 0, 思慕: 1 });
    const res = omaneki697HandlerEntry.handler(ctx(state, TIER4, { kind: "pick_sequence", values: [1, 0] }));
    expect(res.outcome).toBe("ok");
    expect(res.state.dateSession?.partner).toBe(1);
  });

  it("非恋慕/思慕 → tier>2 downgrades (tier 3 → 2)", () => {
    const state = makeVisitState({ 恋慕: 0, 思慕: 0 });
    // int(10)=6 → base tier 3, downgraded to 2 → 多忙 branch (TIME+5).
    const res = omaneki697HandlerEntry.handler(ctx(state, seqRng(6), { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(5);
    expect(res.events.map((e) => e.text).join(" ")).toContain("今天没有时间");
  });

  it("体力 < 1000 → force tier 1 (same-room 不要擅自进来, not CASE 4)", () => {
    const state = makeVisitState({ 体力: 500 });
    const res = omaneki697HandlerEntry.handler(ctx(state, TIER4, { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(3); // OWARI, not tier 4.
    expect(res.events.map((e) => e.text).join(" ")).toContain("打开门缝");
    expect(res.state.charas[1]!.state.TALENT[TALENT_ID.心情]).not.toBe(1);
  });
});

describe("COMF697 — 三角麦田節分", () => {
  it("季节3 + 日期13 + tier>1 → 点心 reward (giveSnack: 教養>=5)", () => {
    const state = makeVisitState({ season: 3, date: 13 });
    state.charas[1]!.state.ABL[ABL_ID.教養] = 5;
    const itemsBefore = state.items;
    const res = omaneki697HandlerEntry.handler(ctx(state, seqRng(6), { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(10);
    const texts = res.events.map((e) => e.text).join(" ");
    expect(texts).toContain("荞麦丰收");
    expect(texts).toContain("给了我点心");
    // An item was added.
    const gained = Object.values(res.state.items ?? {}).reduce<number>(
      (sum, v) => sum + (Array.isArray(v) ? (v as number[]).reduce((a, b) => a + b, 0) : (v as number)),
      Object.values(itemsBefore ?? {}).reduce<number>(
        (sum, v) => sum + (Array.isArray(v) ? (v as number[]).reduce((a, b) => a + b, 0) : (v as number)),
        0,
      ),
    );
    expect(gained).toBeGreaterThan(0);
  });

  it("季节3 + 日期15 + tier>1 + 教養<5 → 疑惑关门", () => {
    const state = makeVisitState({ season: 3, date: 15 });
    const res = omaneki697HandlerEntry.handler(ctx(state, seqRng(6), { kind: "pick_sequence", values: [1] }));
    const texts = res.events.map((e) => e.text).join(" ");
    expect(texts).toContain("露出了疑惑的表情");
    expect(texts).toContain("感到悲伤");
  });
});

describe("COMF697 — ONABARE trigger", () => {
  it("uses the currently encountered activity once and preserves the nightly accrual path", () => {
    const state = makeVisitState({ 积攒度: 800 });
    state.time.tickValue = 600;
    state.time.hourOfDay = 10;
    configurePrivateAccess(state, true);
    state.privateAccess!.occupations = { lastWindowHour: 10, byActor: { 1: {
      id: "private:1:600", actorId: 1, location: state.master.location, startsAt: 600, endsAt: 615, status: "active",
    } } };
    const noRoll = { ...seqRng(), int: () => { throw new Error("encounter should not roll an independent visit outcome"); } };
    const invalid = omaneki697HandlerEntry.handler(ctx(state, noRoll, { kind: "pick_sequence", values: [1, "watch"] }));
    expect(invalid.outcome).toBe("blocked");
    expect(invalid.state.privateAccess!.occupations!.byActor[1]?.status).toBe("active");
    expect(invalid.state.charas[1]!.state.TCVAR[TCVAR_ID.お宅訪問] ?? 0).toBe(0);
    const result = omaneki697HandlerEntry.handler(ctx(state, noRoll, { kind: "pick_sequence", values: [1, "away"] }));
    expect(result.outcome).toBe("ok");
    expect(result.state.privateAccess!.occupations!.byActor[1]).toMatchObject({ status: "interrupted", reason: "encounter", closedAt: 600 });
    const owner = result.state.charas[1]!;
    expect(owner.state.CFLAG[CFLAG_ID.オナバレ]).toBe(1);
    expect(omaneki697HandlerEntry.handler(ctx(result.state, seqRng(), { kind: "pick_sequence", values: [1, "away"] })).outcome).toBe("blocked");
    const previousFrustration = owner.state.CFLAG[CFLAG_ID.溜まってる度] ?? 0;
    runOnanism(result.state, { now: () => 0, rng: seqRng() });
    expect(owner.state.CFLAG[CFLAG_ID.オナバレ]).toBe(1);
    expect(owner.state.CFLAG[CFLAG_ID.溜まってる度]).toBeGreaterThan(previousFrustration);
  });

  it("does not invent an encounter with an absent resident when door gameplay is enabled", () => {
    const state = makeVisitState({ 积攒度: 800 });
    state.charas[1]!.location = "紅魔館:廊下";
    configurePrivateAccess(state, true);
    const result = omaneki697HandlerEntry.handler(ctx(state, seqRng(3, 0, 0), { kind: "pick_sequence", values: [1] }));
    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.オナバレ] ?? 0).toBe(0);
  });
  it("积攒度>300 + RAND hit → 3-way prompt available + watch branch settles", () => {
    const state = makeVisitState({ 积攒度: 350 });
    // plan: int(10)=8 (tier4), int(350)=0, int(700)=0 → 0>=0 → onabare.
    const res = omaneki697HandlerEntry.handler(
      ctx(state, seqRng(8, 0, 0), { kind: "pick_sequence", values: [1, "watch"] }),
    );
    expect(res.outcome).toBe("ok");
    // 继续看 → オナバレ=3; TIME = 27 (onabare) + 3 (OWARI).
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.オナバレ]).toBe(3);
    expect(res.state.time.tickValue).toBe(30);
    expect(res.events.map((e) => e.text).join(" ")).toContain("没能察觉到自己被偷窥");
  });

  it("积攒度>300 but RAND miss → falls through to CASE 4 ASK_YN", () => {
    const state = makeVisitState({ 积攒度: 350 });
    // int(10)=8 (tier4), int(350)=349, int(700)=0 → 349>=0 → onabare!
    // To MISS: roll1 must be < roll2 → int(350)=0, int(700)=699.
    const res = omaneki697HandlerEntry.handler(
      ctx(state, seqRng(8, 0, 699), { kind: "pick_sequence", values: [1, 0] }),
    );
    // int(350)=0, int(700)=699 → 0 >= 699 false → CASE 4 → 打扰了 + 恋慕 → enter.
    expect(res.outcome).toBe("ok");
    expect(res.state.master.location).toBe("神社:待客室");
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.オナバレ]).toBeUndefined();
  });

  it("积攒度<=300 → no ONABARE regardless of rolls", () => {
    const state = makeVisitState(); // 积攒度 0
    const res = omaneki697HandlerEntry.handler(
      ctx(state, seqRng(9, 999, 999), { kind: "pick_sequence", values: [1, 0] }),
    );
    expect(res.outcome).toBe("ok");
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.オナバレ]).toBeUndefined();
  });
});

describe("COMF697 — gates", () => {
  it("1/day お宅訪問 latch blocks the second visit", () => {
    const state = makeVisitState();
    state.charas[1]!.state.TCVAR[TCVAR_ID.お宅訪問] = 1;
    const res = omaneki697HandlerEntry.handler(ctx(state, TIER4, { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("blocked");
    expect(res.events.map((e) => e.text).join(" ")).toContain("今天还是算了吧");
  });

  it("嫉妬 (co-present 輝夜) blocks with the jealousy narration", () => {
    const state = makeVisitState();
    const sixty = emptyCharaSlotState();
    sixty.BASE[BASE_ID.体力] = 2000;
    sixty.TALENT[TALENT_ID.恋慕] = 1;
    state.charas[60] = {
      charaNum: 60,
      callName: "輝夜",
      location: "紅魔館:帕秋莉私室",
      homeLocation: "紅魔館:帕秋莉私室",
      state: sixty,
    };
    const res = omaneki697HandlerEntry.handler(ctx(state, TIER4, { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("blocked");
    expect(res.events.map((e) => e.text).join(" ")).toContain("干涉");
  });

  it("浮気 (co-present 恋慕 + 信赖<1000) blocks", () => {
    const state = makeVisitState();
    const co = emptyCharaSlotState();
    co.BASE[BASE_ID.体力] = 2000;
    co.TALENT[TALENT_ID.恋慕] = 1;
    co.CFLAG[CFLAG_ID.信頼度] = 500;
    state.charas[3] = {
      charaNum: 3,
      callName: "旁觀者",
      location: "紅魔館:帕秋莉私室",
      homeLocation: "紅魔館:帕秋莉私室",
      state: co,
    };
    const res = omaneki697HandlerEntry.handler(ctx(state, TIER4, { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("blocked");
    expect(res.events.map((e) => e.text).join(" ")).toContain("叫住");
  });

  it("主人公拥有左拥右抱时不触发同室嫉妒/浮気拦截", () => {
    const state = makeVisitState();
    state.master.state.TALENT[TALENT_ID.左拥右抱] = 1;
    const co = emptyCharaSlotState();
    co.TALENT[TALENT_ID.恋慕] = 1;
    co.CFLAG[CFLAG_ID.信頼度] = 100;
    state.charas[3] = {
      charaNum: 3,
      callName: "旁觀者",
      location: state.master.location,
      homeLocation: state.master.location,
      state: co,
    };
    const res = omaneki697HandlerEntry.handler(ctx(state, TIER1, { kind: "pick_sequence", values: [1] }));
    expect(res.outcome).toBe("ok");
  });
});
