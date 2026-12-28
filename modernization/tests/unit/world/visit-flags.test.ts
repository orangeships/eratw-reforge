import { describe, it, expect, afterEach } from "vitest";
import {
  baseVisitRate,
  visitorCap,
  computeVisitRate,
  computeVisitFlags,
} from "../../../runtime/world/visit-flags.js";
import { setRelationTable } from "../../../runtime/world/relation.js";
import { CFLAG_ID, FLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

interface CharaOpts {
  好感度?: number;
  神社在住?: number;
  路人?: number;
  出禁?: number;
  来訪不能?: number;
  翌日来訪?: number;
  依頼状況?: number;
  恋慕?: number;
  思慕?: number;
  オナバレ?: number;
  拠点来訪?: number;
  最後に来訪した日?: number;
  宴会参加?: number;
}

function makeChara(charaNum: number, opts: CharaOpts = {}): CharaSlot {
  const state = emptyCharaSlotState();
  const setC = (id: number, v?: number) => {
    if (v !== undefined) state.CFLAG[id] = v;
  };
  const setT = (id: number, v?: number) => {
    if (v !== undefined) state.TALENT[id] = v;
  };
  setC(CFLAG_ID.好感度, opts.好感度);
  setC(CFLAG_ID.神社在住, opts.神社在住);
  setC(CFLAG_ID.出禁, opts.出禁);
  setC(CFLAG_ID.来訪不能, opts.来訪不能);
  setC(CFLAG_ID.翌日来訪, opts.翌日来訪);
  setC(CFLAG_ID.依頼状況, opts.依頼状況);
  setC(CFLAG_ID.オナバレ, opts.オナバレ);
  setC(CFLAG_ID.拠点来訪, opts.拠点来訪);
  setC(CFLAG_ID.最後に来訪した日, opts.最後に来訪した日);
  setC(CFLAG_ID.宴会参加, opts.宴会参加);
  setT(TALENT_ID.路人, opts.路人);
  setT(TALENT_ID.恋慕, opts.恋慕);
  setT(TALENT_ID.思慕, opts.思慕);
  return { charaNum, location: "人間之里:長屋前", homeLocation: "人間之里:長屋前", state };
}

function makeState(npcs: CharaSlot[], dayIndex = 1, flags: Record<number, number> = {}): GameState {
  const charaMap: Record<number, CharaSlot> = {};
  for (const c of npcs) charaMap[c.charaNum] = c;
  return {
    time: { tickValue: dayIndex * 1440 + 480, dayIndex, hourOfDay: 8, date: 1, season: 1 },
    master: { charaNum: 0, location: "神社:居間", homeLocation: "神社:居間", state: emptyCharaSlotState() },
    charas: charaMap,
    flagStore: { ...flags },
    money: 0,
    yogore: {},
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

/** `RAND` always 0 → every `!RAND` hits; shuffle picks j=0 (deterministic). */
const zeroRng = { int: () => 0 };
/** `RAND n` → n-1 → `!RAND` never hits unless the divisor is 1. */
const maxRng = { int: (n: number) => n - 1 };

it("permits even a requested visit from Wakasagihime only with the bubble modification", () => {
  const state = makeState([makeChara(93, { 翌日来訪: 1 })]);
  expect(computeVisitFlags(state, zeroRng).visitors).toEqual([]);
  state.charas[93]!.state.CFLAG[CFLAG_ID.翌日来訪] = 1;
  state.flagStore[FLAG_ID.泳池] = 15;
  expect(computeVisitFlags(state, zeroRng).visitors).toEqual([{ charaNum: 93, reason: "guaranteed" }]);
});

describe("baseVisitRate (出禁人数 ratio → RAND divisor)", () => {
  it("no bans → 18 (least likely base)", () => {
    expect(baseVisitRate(0, 10)).toBe(18);
  });
  it("20% / 40% / 60% banned → 17 / 16 / 15", () => {
    expect(baseVisitRate(2, 10)).toBe(17);
    expect(baseVisitRate(4, 10)).toBe(16);
    expect(baseVisitRate(6, 10)).toBe(15);
  });
  it("guards against divide-by-zero CHARANUM", () => {
    expect(baseVisitRate(5, 0)).toBe(18);
  });
});

describe("visitorCap (千客万来)", () => {
  it("20 normally, 30 with 千客万来", () => {
    expect(visitorCap(false)).toBe(20);
    expect(visitorCap(true)).toBe(30);
  });
});

describe("computeVisitRate (来訪確率 formula)", () => {
  const base = { baseRate: 18, 恋慕: false, 思慕: 0, 補正: 0, オナバレ: false, day: 1, lastVisitDay: 0 };

  it("base, no modifiers → 18", () => {
    expect(computeVisitRate(base)).toBe(18);
  });
  it("恋慕 → −2, 思慕 → −level, 補正 → −value (all lower the divisor = more likely)", () => {
    expect(computeVisitRate({ ...base, 恋慕: true })).toBe(16);
    expect(computeVisitRate({ ...base, 思慕: 3 })).toBe(15);
    expect(computeVisitRate({ ...base, 補正: 5 })).toBe(13);
    expect(computeVisitRate({ ...base, 恋慕: true, 思慕: 2 })).toBe(14);
  });
  it("オナバレ → +5 (less likely)", () => {
    expect(computeVisitRate({ ...base, オナバレ: true })).toBe(23);
  });
  it("clamps to ≥1", () => {
    expect(computeVisitRate({ ...base, 思慕: 100 })).toBe(1);
  });
  it("first month (DAY ≤ 30) is recency-exempt", () => {
    expect(computeVisitRate({ ...base, day: 30, lastVisitDay: 29 })).toBe(18);
  });
  it("recency damping past day 30: <4d → +100, <8d → +10", () => {
    expect(computeVisitRate({ ...base, day: 40, lastVisitDay: 38 })).toBe(118); // d=2
    expect(computeVisitRate({ ...base, day: 40, lastVisitDay: 34 })).toBe(28); // d=6
  });
  it("recency reward for long absence: >30d → ×2/3, >20d → ×3/4 (truncated)", () => {
    expect(computeVisitRate({ ...base, day: 40, lastVisitDay: 5 })).toBe(12); // d=35 → trunc(36/3)... 18*2/3
    expect(computeVisitRate({ ...base, day: 40, lastVisitDay: 15 })).toBe(13); // d=25 → trunc(54/4)=13
  });
  it("mid-range absence (8..20d) leaves the rate unchanged", () => {
    expect(computeVisitRate({ ...base, day: 40, lastVisitDay: 25 })).toBe(18); // d=15
  });
});

describe("computeVisitFlags (selection + gating)", () => {
  it("an eligible favored chara visits; sets 拠点来訪 + 最後に来訪した日", () => {
    const c = makeChara(1, { 好感度: 60 });
    const s = makeState([c], 5);
    const res = computeVisitFlags(s, zeroRng);
    expect(c.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
    expect(c.state.CFLAG[CFLAG_ID.最後に来訪した日]).toBe(5);
    expect(res.anyVisitor).toBe(true);
    expect(res.visitors).toEqual([{ charaNum: 1, reason: "probability" }]);
  });

  it("mode 1 blocks 好感度 ≤ 50", () => {
    const c = makeChara(1, { 好感度: 50 });
    const s = makeState([c]);
    const res = computeVisitFlags(s, zeroRng);
    expect(c.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0);
    expect(res.anyVisitor).toBe(false);
  });

  it("absolute gates: 神社在住 / 路人 / 出禁 / 来訪不能 never visit even when favored", () => {
    const resident = makeChara(1, { 好感度: 999, 神社在住: 1 });
    const mob = makeChara(2, { 好感度: 999, 路人: 1 });
    const banned = makeChara(3, { 好感度: 999, 出禁: 1 });
    const blocked = makeChara(4, { 好感度: 999, 来訪不能: 1 });
    const s = makeState([resident, mob, banned, blocked]);
    const res = computeVisitFlags(s, zeroRng);
    expect(res.anyVisitor).toBe(false);
    for (const c of [resident, mob, banned, blocked]) {
      expect(c.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0);
    }
  });

  it("翌日来訪 forces a guaranteed visit, bypassing the favor gate (even with maxRng)", () => {
    const c = makeChara(1, { 好感度: 0, 翌日来訪: 1 });
    const s = makeState([c]);
    const res = computeVisitFlags(s, maxRng); // probability path would never hit
    expect(c.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
    expect(res.visitors).toEqual([{ charaNum: 1, reason: "guaranteed" }]);
  });

  it("依頼状況 == 3 forces a guaranteed visit", () => {
    const c = makeChara(1, { 好感度: 0, 依頼状況: 3 });
    const s = makeState([c]);
    computeVisitFlags(s, maxRng);
    expect(c.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
  });

  it("mode 3 disables the probabilistic path (guaranteed still allowed)", () => {
    const prob = makeChara(1, { 好感度: 999 });
    const s = makeState([prob], 1, { [FLAG_ID.交流来訪模式]: 3 });
    const res = computeVisitFlags(s, zeroRng);
    expect(prob.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0);
    expect(res.anyVisitor).toBe(false);
  });

  it("caps probabilistic visitors at 20 (千客万来 raises it to 30)", () => {
    const many = Array.from({ length: 35 }, (_, i) => makeChara(i + 1, { 好感度: 999 }));
    const s = makeState(many);
    const res = computeVisitFlags(s, zeroRng);
    expect(res.visitors.length).toBe(20);

    const many2 = Array.from({ length: 35 }, (_, i) => makeChara(i + 1, { 好感度: 999 }));
    const s2 = makeState(many2);
    s2.master.state.TALENT[TALENT_ID.千客万来] = 1;
    const res2 = computeVisitFlags(s2, zeroRng);
    expect(res2.visitors.length).toBe(30);
  });

  it("clears a stale 拠点来訪 from yesterday when the chara is no longer eligible", () => {
    const c = makeChara(1, { 好感度: 0, 拠点来訪: 1 }); // visited yesterday, now low favor
    const s = makeState([c]);
    computeVisitFlags(s, zeroRng);
    expect(c.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0);
  });

  it("recency suppresses a just-visited chara while a long-absent one still comes", () => {
    // day 40: A visited yesterday (divisor 118), B absent 40d (divisor 12).
    const a = makeChara(1, { 好感度: 999, 最後に来訪した日: 39 });
    const b = makeChara(2, { 好感度: 999, 最後に来訪した日: 0 });
    const s = makeState([a, b], 40);
    // Hit only when the divisor ≤ 12.
    const thresholdRng = { int: (n: number) => (n <= 12 ? 0 : 1) };
    computeVisitFlags(s, thresholdRng);
    expect(a.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0);
    expect(b.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
  });
});

describe("V5b — 宴会参加 (banquet guest)", () => {
  it("a banquet guest visits when the venue is in the master's map — bypassing the favor gate", () => {
    // master at 神社:居間 → map 0. Venue 0 = same map. 好感度 0 would fail mode 1.
    const c = makeChara(1, { 好感度: 0, 宴会参加: 1 });
    const s = makeState([c], 1, { [FLAG_ID.宴会会場]: 0 });
    const res = computeVisitFlags(s, maxRng); // probability path never hits
    expect(c.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
    expect(res.visitors).toEqual([{ charaNum: 1, reason: "guaranteed" }]);
  });

  it("a banquet guest does NOT visit when the venue is a different map", () => {
    const c = makeChara(1, { 好感度: 999, 宴会参加: 1 });
    const s = makeState([c], 1, { [FLAG_ID.宴会会場]: 2 }); // venue 人里, master 神社
    computeVisitFlags(s, maxRng);
    expect(c.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0);
  });
});

describe("V5a — 来訪連鎖 (compatible friend tags along)", () => {
  afterEach(() => setRelationTable({})); // reset module-global table

  it("pulls in a compatible (相性>100) friend when a chara visits", () => {
    setRelationTable({ 1: { 2: 200 } }); // A(1)'s 相性 toward B(2) = 200
    // A: 恋慕+思慕 push the divisor to 1 → always hits independently.
    // B: plain → divisor 18 → misses independently, but is chained in.
    const a = makeChara(1, { 好感度: 999, 恋慕: 1, 思慕: 17 });
    const b = makeChara(2, { 好感度: 999 });
    const s = makeState([a, b]);
    // int(1)→0 (A hits), int(18)→17 (B independent miss), int(100)→0<50 (chain hit).
    const chainRng = { int: (n: number) => (n === 1 || n === 100 ? 0 : n - 1) };
    const res = computeVisitFlags(s, chainRng);
    expect(a.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
    expect(b.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
    expect(res.visitors).toContainEqual({ charaNum: 2, reason: "chain" });
  });

  it("does not chain a friend with 相性 ≤ 100", () => {
    setRelationTable({ 1: { 2: 100 } }); // exactly 100 → not > 100
    const a = makeChara(1, { 好感度: 999, 恋慕: 1, 思慕: 17 });
    const b = makeChara(2, { 好感度: 999 });
    const s = makeState([a, b]);
    const chainRng = { int: (n: number) => (n === 1 || n === 100 ? 0 : n - 1) };
    computeVisitFlags(s, chainRng);
    expect(a.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
    expect(b.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0); // no chain, no independent hit
  });

  it("does not chain an ineligible friend (神社在住 resident)", () => {
    setRelationTable({ 1: { 2: 200 } });
    const a = makeChara(1, { 好感度: 999, 恋慕: 1, 思慕: 17 });
    const b = makeChara(2, { 好感度: 999, 神社在住: 1 }); // resident — 来訪可能 false
    const s = makeState([a, b]);
    const chainRng = { int: (n: number) => (n === 1 || n === 100 ? 0 : n - 1) };
    computeVisitFlags(s, chainRng);
    expect(b.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0);
  });
});
