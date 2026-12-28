/**
 * Phase 7 B1a — 快感 converters (`SOURCE:快Ｃ/快Ｖ → PALAM`).
 *
 * Pins `sourceKaikanC`/`sourceKaikanV` in isolation (no pre-scalers) against
 * `SOURCE_CBVA.ERB`, plus one end-to-end `applySourceCheck` case proving the
 * wiring (the settlement 40/60 now use to make pleasure persist).
 */
import { describe, it, expect } from "vitest";
import {
  sourceKaikanC,
  sourceKaikanV,
  sourceKaikanA,
  sourceKaikanB,
  sourceKaikanM,
  applyCommandPleasureCorrections,
  applySourceCheck,
} from "../../../runtime/command/source-check.js";
import {
  ABL_ID,
  CFLAG_ID,
  EXP_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type CharaSlot,
} from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function slot(over: Partial<ReturnType<typeof emptyCharaSlotState>> = {}): CharaSlot {
  return { charaNum: 1, location: "x", state: { ...emptyCharaSlotState(), ...over } };
}

describe("快感 converters — isolated (B1a)", () => {
  it("快Ｃ clean target: 250 → CUP 快Ｃ 200, 欲情 62", () => {
    // 感度0 ×1; 感覚0 REVISION1(0)=10 → ×1 = 250; 欲情0<100 → ×0.8 = 200.
    // 欲情 side: 250 × REVISION2(0)=25 /100 = 62.
    const t = slot();
    sourceKaikanC(t, { [SOURCE_ID.快Ｃ]: 250 });
    expect(t.state.CUP[PALAM_ID.快Ｃ]).toBe(200);
    expect(t.state.CUP[PALAM_ID.欲情]).toBe(62);
  });

  it("快Ｃ with 感覚10 / 欲情40000 / 欲望10", () => {
    // 感覚10 REVISION1=65 → 250×65/10=1625; 欲情40000 (<palamLv7=100000) → ×1.4 = 2275.
    // 欲情 side: 1625 × REVISION2(10)=80 /100 = 1300.
    const t = slot({
      ABL: { [ABL_ID.Ｃ感覚]: 10, [ABL_ID.欲望]: 10 },
      PALAM: { [PALAM_ID.欲情]: 40000 },
    });
    sourceKaikanC(t, { [SOURCE_ID.快Ｃ]: 250 });
    expect(t.state.CUP[PALAM_ID.快Ｃ]).toBe(2275);
    expect(t.state.CUP[PALAM_ID.欲情]).toBe(1300);
  });

  it("快Ｖ clean (virgin + dry) target: 300 → gutted to CUP 快Ｖ 5, 欲情 2", () => {
    // 感覚0 ×1 = 300; Ｖ経験0<EXPLV1 → ×0.3 = 90; 潤滑0<palamLv1 → ×0.1 = 9;
    // 欲情0<palamLv1 → ×0.6 = 5. 欲情 side: 9 × 25 /100 = 2.
    const t = slot();
    sourceKaikanV(t, { [SOURCE_ID.快Ｖ]: 300 });
    expect(t.state.CUP[PALAM_ID.快Ｖ]).toBe(5);
    expect(t.state.CUP[PALAM_ID.欲情]).toBe(2);
  });

  it("快Ｖ experienced + wet target settles much higher", () => {
    // Ｖ経験 high (×1.5), 潤滑 high (×1.0), 欲情 high → bigger 快Ｖ.
    const t = slot({
      EXP: { [EXP_ID.Ｖ経験]: 1000 },
      PALAM: { [PALAM_ID.潤滑]: 40000, [PALAM_ID.欲情]: 40000 },
    });
    sourceKaikanV(t, { [SOURCE_ID.快Ｖ]: 300 });
    // 300 ×1 ×1.5 (exp) ×1.0 (潤滑=40000≥palamLv5) = 450; 欲情40000<palamLv7 → ×1.2 = 540.
    expect(t.state.CUP[PALAM_ID.快Ｖ]).toBe(540);
  });

  it("快Ａ clean virgin/dry target: 300 → CUP 快Ａ 8, 欲情 2", () => {
    // A経験0: ×0.3 = 90; 潤滑0: ×0.1 = 9; 欲情0: ×0.9 = 8.
    const t = slot();
    sourceKaikanA(t, { [SOURCE_ID.快Ａ]: 300 });
    expect(t.state.CUP[PALAM_ID.快Ａ]).toBe(8);
    expect(t.state.CUP[PALAM_ID.欲情]).toBe(2);
  });

  it("快Ａ applies the upstream chastity 屈従 reduction", () => {
    const t = slot({
      TALENT: { [TALENT_ID.貞操]: 1 },
      EXP: { [EXP_ID.Ｖ経験]: 0 },
    });
    const sources = { [SOURCE_ID.快Ａ]: 300, [SOURCE_ID.屈従]: 90 };
    sourceKaikanA(t, sources);
    expect(sources[SOURCE_ID.屈従]).toBe(30);
  });

  it("快Ｂ clean target: 250 → CUP 快Ｂ 200, 欲情 62", () => {
    const t = slot();
    sourceKaikanB(t, { [SOURCE_ID.快Ｂ]: 250 });
    expect(t.state.CUP[PALAM_ID.快Ｂ]).toBe(200);
    expect(t.state.CUP[PALAM_ID.欲情]).toBe(62);
  });

  it("快Ｍ clean target: 300 → CUP 快Ｍ 45, 欲情 18", () => {
    // M経験0: ×0.25 = 75; 欲情0: ×0.6 = 45.
    const t = slot();
    sourceKaikanM(t, { [SOURCE_ID.快Ｍ]: 300 });
    expect(t.state.CUP[PALAM_ID.快Ｍ]).toBe(45);
    expect(t.state.CUP[PALAM_ID.欲情]).toBe(18);
  });
});

describe("快感 converters — wired into applySourceCheck (B1a)", () => {
  it.each([[true, 224], [false, 268]] as const)("快Ｃ persists once with the mode's difficulty (AI=%s)", (ai, expected) => {
    const next = buildEmptyGameState();
    if (ai) next.aiPresentationActive = true;
    next.charas[1] = slot();
    const before = next.charas[1]!.state.PALAM[PALAM_ID.快Ｃ] ?? 0;
    applySourceCheck(next, 1, { [SOURCE_ID.快Ｃ]: 250 });
    // Pre-scalers (favor/technique/reason for a clean chara) lift 250→281,
    // then 欲情0 ×0.8 → 224. 初期設定:4 and SOURCE_CBVA:758
    // give 224 × (16 − 4 × 1) / 10 → 268 offline.
    expect(next.charas[1]!.state.PALAM[PALAM_ID.快Ｃ]).toBe(expected);
    expect(next.charas[1]!.state.PALAM[PALAM_ID.快Ｃ]).toBeGreaterThan(before);
  });

  it("a 快Ｃ-only command still produces a 好感度 delta (favor path intact)", () => {
    const next = buildEmptyGameState();
    next.charas[1] = slot();
    const r = applySourceCheck(next, 1, { [SOURCE_ID.快Ｃ]: 250 });
    expect(typeof r.favorDelta).toBe("number");
    expect(next.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(Math.max(0, r.favorDelta));
  });

  it("all five pleasure SOURCE channels persist through SOURCE_CHECK", () => {
    const next = buildEmptyGameState();
    next.charas[1] = slot({
      EXP: {
        [EXP_ID.Ｖ経験]: 1000,
        [EXP_ID.Ａ経験]: 1000,
        [EXP_ID.Ｍ経験]: 1000,
      },
      PALAM: {
        [PALAM_ID.潤滑]: 40000,
      },
    });
    applySourceCheck(next, 1, {
      [SOURCE_ID.快Ｃ]: 100,
      [SOURCE_ID.快Ｖ]: 100,
      [SOURCE_ID.快Ａ]: 100,
      [SOURCE_ID.快Ｂ]: 100,
      [SOURCE_ID.快Ｍ]: 100,
    });
    for (const id of [PALAM_ID.快Ｃ, PALAM_ID.快Ｖ, PALAM_ID.快Ａ, PALAM_ID.快Ｂ, PALAM_ID.快Ｍ]) {
      expect(next.charas[1]!.state.PALAM[id] ?? 0).toBeGreaterThan(0);
    }
  });

  it("applies command V/A corrections after converters and before CUP flush", () => {
    const t = slot({
      CUP: {
        [PALAM_ID.快Ｖ]: 100,
        [PALAM_ID.快Ａ]: 100,
      },
      TCVAR: {
        [TCVAR_ID.指令Ｖ補正]: 25,
        [TCVAR_ID.指令Ａ補正]: -50,
      },
    });
    applyCommandPleasureCorrections(t);
    expect(t.state.CUP[PALAM_ID.快Ｖ]).toBe(125);
    expect(t.state.CUP[PALAM_ID.快Ａ]).toBe(50);
  });

  it("wires a command correction into the settled PALAM channel", () => {
    const bare = buildEmptyGameState();
    bare.charas[1] = slot({
      EXP: { [EXP_ID.Ｖ経験]: 1000 },
      PALAM: { [PALAM_ID.潤滑]: 40000 },
    });
    applySourceCheck(bare, 1, { [SOURCE_ID.快Ｖ]: 100 });
    const bareValue = bare.charas[1]!.state.PALAM[PALAM_ID.快Ｖ] ?? 0;

    const boosted = buildEmptyGameState();
    boosted.charas[1] = slot({
      EXP: { [EXP_ID.Ｖ経験]: 1000 },
      PALAM: { [PALAM_ID.潤滑]: 40000 },
      TCVAR: { [TCVAR_ID.指令Ｖ補正]: 50 },
    });
    applySourceCheck(boosted, 1, { [SOURCE_ID.快Ｖ]: 100 });
    expect(boosted.charas[1]!.state.PALAM[PALAM_ID.快Ｖ]).toBe(Math.trunc(bareValue * 1.5));
  });
});
