/**
 * ONABARE three-branch event (NASIKUZUSI.ERB @ONABARE).
 *
 * 失礼了 → 被掌握把柄=1 + オナバレ=1 + TIME+5.
 * 继续看 → オナバレ=3 + 好感度/信頼 deltas + 露出快楽/自慰 EXP + TIME+27.
 * 两个人一起 → 合意判定 gate; fail = 被赶出去 (被掌握把柄=1 + getAngry + TIME+5);
 *   success = NASIKUZUSI H (积攒度=0, オナバレ=2, 好感度 up, 体力/気力 down,
 *   TIME += 回数*20, 处女丧失 when V + 処女).
 */
import { describe, it, expect } from "vitest";
import type { Rng } from "../../../runtime/command/index.js";
import { onabare, hugResistance, resolveMubushiRequirement } from "../../../runtime/world/onabare.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  EXP_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { getTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { ejaculateAmount } from "../../../runtime/world/semen-residue.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: (a) => a[0]! };

function makeState(opts: {
  恋慕?: number;
  积攒度?: number;
  合意判定?: number;
  処女?: number;
  露出癖?: number;
  親密?: number;
  好感度?: number;
  信頼度?: number;
  性別?: number;
} = {}) {
  const state = buildSeededGameState();
  state.master.location = "紅魔館:帕秋莉私室";
  state.master.homeLocation = "神社:自室";
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.MAXBASE[BASE_ID.気力] = 2000;
  state.master.state.TALENT[TALENT_ID.性別] = opts.性別 ?? 0;
  const s = emptyCharaSlotState();
  s.BASE[BASE_ID.体力] = 2000;
  s.BASE[BASE_ID.気力] = 2000;
  s.MAXBASE[BASE_ID.気力] = 2000;
  s.TALENT[TALENT_ID.恋慕] = opts.恋慕 ?? 1;
  s.TALENT[TALENT_ID.性別] = 0;
  if (opts.処女 !== undefined) s.TALENT[TALENT_ID.処女] = opts.処女;
  if (opts.积攒度 !== undefined) s.CFLAG[CFLAG_ID.溜まってる度] = opts.积攒度;
  if (opts.露出癖 !== undefined) s.ABL[ABL_ID.露出癖] = opts.露出癖;
  if (opts.親密 !== undefined) s.ABL[ABL_ID.親密] = opts.親密;
  if (opts.好感度 !== undefined) s.CFLAG[CFLAG_ID.好感度] = opts.好感度;
  if (opts.信頼度 !== undefined) s.CFLAG[CFLAG_ID.信頼度] = opts.信頼度;
  // 合意判定 is derived by the relationship authority. Keep the scenario
  // shorthand, but seed its authoritative inputs instead of a stale mirror.
  if ((opts.合意判定 ?? 0) >= 5000) {
    s.CFLAG[CFLAG_ID.好感度] ??= 5000;
    s.CFLAG[CFLAG_ID.信頼度] ??= 5000;
    s.ABL[ABL_ID.親密] ??= 10;
    s.TALENT[TALENT_ID.恋慕] = 1;
  }
  state.charas[1] = {
    charaNum: 1,
    callName: "帕秋莉",
    location: "紅魔館:帕秋莉私室",
    homeLocation: "紅魔館:帕秋莉私室",
    state: s,
  };
  return state;
}

describe("onabare — 失礼了 (away)", () => {
  it("sets 被掌握把柄 + オナバレ=1, advances TIME by 5", () => {
    const state = makeState();
    const events = onabare(state, 1, "away", { rng: zeroRng });
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.被掌握把柄]).toBe(1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.オナバレ]).toBe(1);
    expect(state.time.tickValue).toBe(5);
    expect(events.map((e) => e.text).join(" ")).toContain("【把柄】");
  });

  it("does not double-write 被掌握把柄 when already caught", () => {
    const state = makeState();
    state.charas[1]!.state.CFLAG[CFLAG_ID.被掌握把柄] = 1;
    const events = onabare(state, 1, "away", { rng: zeroRng });
    expect(events.map((e) => e.text).join(" ")).not.toContain("【把柄】");
  });

  it("already-caught branch grants the upstream exposure/self-pleasure EXP", () => {
    const state = makeState();
    const target = state.charas[1]!;
    target.state.CFLAG[CFLAG_ID.被掌握把柄] = 1;
    target.state.ABL[ABL_ID.露出癖] = 2;
    target.state.ABL[ABL_ID.欲望] = 3;
    onabare(state, 1, "away", { rng: zeroRng });
    expect(target.state.EXP[EXP_ID.自慰経験]).toBe(23);
    expect(target.state.EXP[EXP_ID.露出快楽経験]).toBe(23);
  });
});

describe("onabare — 继续看 (watch)", () => {
  it("sets オナバレ=3, raises 好感度/信頼 down, EXP, TIME+27", () => {
    const state = makeState({ 积攒度: 400, 露出癖: 5, 親密: 8, 好感度: 5000, 信頼度: 3000 });
    const beforeFavor = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]!;
    const beforeTrust = state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]!;
    const beforeExp = state.charas[1]!.state.EXP[EXP_ID.自慰経験] ?? 0;
    const events = onabare(state, 1, "watch", { rng: zeroRng });
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.オナバレ]).toBe(3);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]!).toBeGreaterThan(beforeFavor);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]!).toBeLessThan(beforeTrust);
    expect((state.charas[1]!.state.EXP[EXP_ID.自慰経験] ?? 0)).toBeGreaterThan(beforeExp);
    expect(state.time.tickValue).toBe(27);
    expect(events.map((e) => e.text).join(" ")).toContain("没能察觉到自己被偷窥");
  });
});

describe("onabare — 两个人一起 (join)", () => {
  it("合意判定 low → 被赶出去 (被掌握把柄 + 不機嫌 + TIME+5)", () => {
    const state = makeState({ 合意判定: 0, 积攒度: 0, 恋慕: 0 });
    const events = onabare(state, 1, "join", { rng: zeroRng });
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.オナバレ]).toBe(1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.被掌握把柄]).toBe(1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.不機嫌]).toBe(1);
    expect(state.time.tickValue).toBe(5);
    expect(events.map((e) => e.text).join(" ")).toContain("赶了出去");
  });

  it("合意判定 high → NASIKUZUSI H (积攒度=0, オナバレ=2, 好感度 up, TIME+=回数*20)", () => {
    const state = makeState({ 合意判定: 5000, 积攒度: 600, 親密: 8, 恋慕: 1, 信頼度: 3000, 好感度: 2000 });
    // V-preference non-virgin → V hole (no virgin-loss message → "交合").
    state.charas[1]!.state.ABL[ABL_ID.Ａ感覚] = 0;
    state.charas[1]!.state.ABL[ABL_ID.Ｖ感覚] = 5;
    const beforeFavor = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]!;
    const beforeTori = state.charas[1]!.state.CFLAG[CFLAG_ID.溜まってる度]!;
    const beforeVp = state.master.state.BASE[BASE_ID.体力]!;
    const joinRng: Rng = { ...zeroRng, int: (n) => (n === 3 ? 2 : 0) };
    const events = onabare(state, 1, "join", { rng: joinRng });
    const t = state.charas[1]!.state;
    expect(t.CFLAG[CFLAG_ID.溜まってる度]).toBe(0);
    expect(t.CFLAG[CFLAG_ID.オナバレ]).toBe(2);
    expect(t.CFLAG[CFLAG_ID.好感度]!).toBeGreaterThan(beforeFavor);
    expect(state.master.state.BASE[BASE_ID.体力]!).toBeLessThan(beforeVp);
    // 回数 = MIN(欲望/2,5)+积攒度/200 = 0 + 3 = 3 → TIME += 60.
    expect(state.time.tickValue).toBe(60);
    expect(events.map((e) => e.text).join(" ")).toContain("3次");
    void beforeTori;
  });

  it("処女 V-loss stamps 処女喪失記念日 + narration", () => {
    const state = makeState({ 合意判定: 5000, 积攒度: 400, 処女: 1 });
    state.time.date = 7;
    const events = onabare(state, 1, "join", { rng: zeroRng });
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.処女喪失記念日]).toBe(7);
    expect(state.charas[1]!.state.TALENT[TALENT_ID.処女]).toBe(0);
    expect(events.map((e) => e.text).join(" ")).toContain("处女丧失");
  });

  it("join closes the H state: first kiss, experience, semen residue and daily ejaculation bit", () => {
    const state = makeState({ 合意判定: 5000, 积攒度: 400, 処女: 1 });
    state.master.state.TALENT[TALENT_ID.キス未経験] = 1;
    state.charas[1]!.state.TALENT[TALENT_ID.キス未経験] = 1;
    state.master.state.BASE[BASE_ID.射精] = 10000;
    state.master.state.ABL[ABL_ID.Ｃ感覚] = 10;
    state.master.state.BASE[BASE_ID.精力] = 2000;
    state.master.state.MAXBASE[BASE_ID.精力] = 2000;
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    const joinRng: Rng = { ...zeroRng, int: (n) => (n === 3 ? 2 : 0) };
    const events = onabare(state, 1, "join", { rng: joinRng });
    const target = state.charas[1]!;
    const amount = ejaculateAmount(state.master.state);
    expect(target.state.CFLAG[CFLAG_ID.ヤラせちゃった]).toBe(1);
    expect(target.state.EXP[EXP_ID.Ｖ性交経験]).toBeGreaterThan(0);
    expect(target.state.EX[EX_ID.膣内精液]).toBe(amount);
    expect(target.state.CFLAG[CFLAG_ID.累計膣内精液]).toBe(amount);
    expect(state.master.state.CFLAG[CFLAG_ID.累計膣内射精]).toBe(amount);
    expect(getTflag(state, TFLAG_ID.一日一回) & (1 << 8)).not.toBe(0);
    expect(state.firstKissHistory?.[1]?.partner).toEqual({ kind: "character", charaNum: 0 });
    expect(state.firstKissHistory?.[0]?.partner).toEqual({ kind: "character", charaNum: 1 });
    expect(target.state.TALENT[TALENT_ID.キス未経験]).toBe(0);
    expect(events.map((e) => e.text).join(" ")).toContain("处女丧失");
  });

  it("無自覚非処女 A-loss stamps 尻穴処女喪失記念日", () => {
    const state = makeState({ 合意判定: 5000, 积攒度: 400, 処女: 0 });
    // A-hole preference: !処女 && Ａ感覚 >= Ｖ感覚 → 1 (anal).
    state.charas[1]!.state.ABL[ABL_ID.Ａ感覚] = 5;
    state.charas[1]!.state.ABL[ABL_ID.Ｖ感覚] = 2;
    state.time.date = 9;
    const events = onabare(state, 1, "join", { rng: zeroRng });
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.尻穴処女喪失記念日]).toBe(9);
    expect(events.map((e) => e.text).join(" ")).toContain("肛门处女丧失");
  });
});

describe("onabare — consent helpers", () => {
  it("hugResistance: 350 base + 恋慕/思慕/愛欲 presence avoids +50", () => {
    const state = makeState({ 恋慕: 1 });
    const r = hugResistance(state.charas[1]!, state);
    // 350 + 態度*20(態度 1? see below) — no 一線/自尊心/性的兴趣/貞操/無知.
    // 恋慕 set → no +50. 態度 via computeAttitude — assert in a band.
    expect(r).toBeGreaterThanOrEqual(350);
  });

  it("resolveMubushiRequirement adds the ONABARE-specific deltas", () => {
    const state = makeState({ 恋慕: 1, 积攒度: 400 });
    state.charas[1]!.state.TALENT[TALENT_ID.羞恥心] = 1;
    state.charas[1]!.state.ABL[ABL_ID.露出癖] = 2;
    const r = resolveMubushiRequirement(state.charas[1]!, state);
    // base - 50 + 羞恥心*50 - 露出癖*30 - 积攒度/20
    expect(r).toBeLessThan(hugResistance(state.charas[1]!, state));
  });
});
