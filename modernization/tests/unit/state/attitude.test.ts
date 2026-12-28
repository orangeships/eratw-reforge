/**
 * Phase 7 — `attitude.ts` subsystem unit tests.
 *
 * Pinned against `ERB/ステータス計算関連/ATTITUDE.ERB:8-104` +
 * `INFO.ERB:1130-1146`. Each `it` traces to one ERA decision branch.
 */

import { describe, expect, it } from "vitest";
import type { CharaSlot } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  MARK_ID,
  PALAM_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";
import {
  computeAttitude,
  computeConsentJudgement,
  computeShinchitsu,
  deriveRelationshipAuthority,
  hConsentAcquired,
} from "../../../runtime/state/attitude.js";

/**
 * Default chara slot. Sets 理性=1000 so the
 * `(1000 - BASE:理性) / 25` rationality component (ATTITUDE.ERB:48)
 * is zero unless a test explicitly overrides it. This keeps the
 * per-test arithmetic legible — tests can write `好感度=2000` and
 * expect exactly +50, not +90.
 */
function mkSlot(): CharaSlot {
  const slot: CharaSlot = {
    charaNum: 1,
    location: "x",
    state: emptyCharaSlotState(),
  };
  slot.state.BASE[BASE_ID.理性] = 1000;
  // Neutral trust band (301..500). Individual trust tests override it.
  slot.state.CFLAG[CFLAG_ID.信頼度] = 400;
  return slot;
}

function mkMaster(): CharaSlot {
  const slot: CharaSlot = {
    charaNum: 0,
    location: "x",
    state: emptyCharaSlotState(),
  };
  slot.state.BASE[BASE_ID.理性] = 1000;
  return slot;
}

describe("computeConsentJudgement (ATTITUDE.ERB:8-104)", () => {
  it("好感度 0 → score 0 (no favors)", () => {
    const t = mkSlot();
    const m = mkMaster();
    expect(computeConsentJudgement(t, m)).toBe(0);
  });

  it("好感度 bracket 1001-3000 → +50 base (ATTITUDE.ERB:14)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 2000;
    expect(computeConsentJudgement(t, m)).toBe(50);
  });

  it("好感度 5001-10000 → +100 base (ATTITUDE.ERB:18)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 7000;
    expect(computeConsentJudgement(t, m)).toBe(100);
  });

  it("好感度 30001-50000 → +200 base (ATTITUDE.ERB:22)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 40000;
    expect(computeConsentJudgement(t, m)).toBe(200);
  });

  it("好感度 >50000 → +300 base (ATTITUDE.ERB:25)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 60000;
    expect(computeConsentJudgement(t, m)).toBe(300);
  });

  it("信頼度 bands contribute -50 through +100 (ATTITUDE.ERB:27-40)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.信頼度] = 0;
    expect(computeConsentJudgement(t, m)).toBe(-50);
    t.state.CFLAG[CFLAG_ID.信頼度] = 200;
    expect(computeConsentJudgement(t, m)).toBe(-20);
    t.state.CFLAG[CFLAG_ID.信頼度] = 600;
    expect(computeConsentJudgement(t, m)).toBe(30);
    t.state.CFLAG[CFLAG_ID.信頼度] = 800;
    expect(computeConsentJudgement(t, m)).toBe(50);
    t.state.CFLAG[CFLAG_ID.信頼度] = 1001;
    expect(computeConsentJudgement(t, m)).toBe(100);
  });

  it("恋慕 +100 / 思慕 +30 / 愛欲 +80 / 炮友 +30 (ATTITUDE.ERB:42)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.TALENT[TALENT_ID.恋慕] = 1;
    t.state.TALENT[TALENT_ID.思慕] = 1;
    t.state.TALENT[TALENT_ID.愛欲] = 1;
    t.state.TALENT[TALENT_ID.炮友] = 1;
    expect(computeConsentJudgement(t, m)).toBe(100 + 30 + 80 + 30);
  });

  it("ABL 親密 20 → +200; ABL 欲望 20 → +100 (ATTITUDE.ERB:44)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.ABL[ABL_ID.親密] = 20;
    t.state.ABL[ABL_ID.欲望] = 20;
    expect(computeConsentJudgement(t, m)).toBe(200 + 100);
  });

  it("ABL 親密 30 clamps to 20 (ATTITUDE.ERB:44 MIN cap)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.ABL[ABL_ID.親密] = 30;
    expect(computeConsentJudgement(t, m)).toBe(200);
  });

  it("情緒 1000/25 = +40; 理性 0/25 = +40 (ATTITUDE.ERB:48)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.BASE[BASE_ID.情緒] = 1000;
    t.state.BASE[BASE_ID.理性] = 0;
    expect(computeConsentJudgement(t, m)).toBe(80);
  });

  it("風騷 → +400 (ATTITUDE.ERB:77)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.TALENT[TALENT_ID.風騷] = 1;
    expect(computeConsentJudgement(t, m)).toBe(400);
  });

  it("弱み握り → +40 (ATTITUDE.ERB:58)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.弱み握り] = 1;
    expect(computeConsentJudgement(t, m)).toBe(40);
  });

  it("MARK, forced-creampie, cowardice, and hypnosis use live state", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.MARK[MARK_ID.不埒] = 1;
    t.state.MARK[MARK_ID.快乐] = 2;
    t.state.MARK[MARK_ID.时奸] = 2;
    t.state.CFLAG[CFLAG_ID.强行内射] = 1;
    t.state.CFLAG[CFLAG_ID.好感度] = 7000;
    const world = {
      flagStore: {
        [FLAG_ID.甲斐性無]: 1,
        [FLAG_ID.催眠強度]: 5,
      },
    };
    // 好感100 + 不埒20 + 快乐40 + 时奸差60 - 强行100
    // + 甲斐性無50 + 催眠20 = 190.
    expect(computeConsentJudgement(t, m, world)).toBe(190);
  });

  it("typical high-favor 灵梦 (好感度 60000 + 親密 15 + 情緒 1000) → 態度 3 (≥500)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 60000; // +300
    t.state.ABL[ABL_ID.親密] = 15; // +150
    t.state.BASE[BASE_ID.情緒] = 1000; // +40
    t.state.BASE[BASE_ID.理性] = 0; // +40
    // total = 530 → bracket 態度 3
    expect(computeConsentJudgement(t, m)).toBe(530);
    expect(computeAttitude(t, m)).toBe(3);
  });
});

describe("computeAttitude (ATTITUDE.ERB:85-99 brackets)", () => {
  it("score 0 → 態度 0", () => {
    const t = mkSlot();
    const m = mkMaster();
    expect(computeAttitude(t, m)).toBe(0);
  });

  it("score 149 → 態度 0 (below 150)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 200; // +0
    t.state.TALENT[TALENT_ID.恋慕] = 1; // +100
    t.state.BASE[BASE_ID.情緒] = 1200; // 1200/25 = 48
    // total = 148
    expect(computeConsentJudgement(t, m)).toBe(148);
    expect(computeAttitude(t, m)).toBe(0);
  });

  it("score 150 → 態度 1 (ATTITUDE.ERB:91)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 200; // +0
    t.state.TALENT[TALENT_ID.恋慕] = 1; // +100
    t.state.BASE[BASE_ID.情緒] = 1300; // 1300/25 = 52
    // total = 152
    expect(computeConsentJudgement(t, m)).toBe(152);
    expect(computeAttitude(t, m)).toBe(1);
  });

  it("score 300 → 態度 2 (ATTITUDE.ERB:89)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 40000; // +200
    t.state.TALENT[TALENT_ID.恋慕] = 1; // +100
    // total = 300
    expect(computeConsentJudgement(t, m)).toBe(300);
    expect(computeAttitude(t, m)).toBe(2);
  });

  it("score 500 → 態度 3 (ATTITUDE.ERB:87)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 60000; // +300
    t.state.TALENT[TALENT_ID.風騷] = 1; // +400
    expect(computeConsentJudgement(t, m)).toBe(700);
    expect(computeAttitude(t, m)).toBe(3);
  });

  it("睡眠 → 態度 0 (ATTITUDE.ERB:102)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 60000;
    t.state.TALENT[TALENT_ID.風騷] = 1;
    t.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(computeAttitude(t, m)).toBe(0);
  });

  it("勃然大怒 zeros attitude except an unaware target during time stop", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 60000;
    t.state.TALENT[TALENT_ID.風騷] = 1;
    t.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(computeAttitude(t, m, { flagStore: {} })).toBe(0);
    expect(
      computeAttitude(t, m, {
        flagStore: { [FLAG_ID.時間停止]: 1 },
      }),
    ).toBe(3);
    t.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    expect(
      computeAttitude(t, m, {
        flagStore: { [FLAG_ID.時間停止]: 1 },
      }),
    ).toBe(0);
  });

  it("合意誤認 floors 態度 to 2 when score < 300 (ATTITUDE.ERB:95-99)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.TALENT[TALENT_ID.合意誤認] = 1;
    // score 50 (well below 300) — without 合意誤認 this would be 態度 0.
    t.state.CFLAG[CFLAG_ID.好感度] = 2000; // +50
    expect(computeConsentJudgement(t, m)).toBe(50);
    expect(computeAttitude(t, m)).toBe(2);
  });

  it("合意誤認 does NOT lower 態度 below 2 (only lifts)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.TALENT[TALENT_ID.合意誤認] = 1;
    t.state.CFLAG[CFLAG_ID.好感度] = 60000; // +300 → 態度 2
    expect(computeAttitude(t, m)).toBe(2);
  });
});

describe("computeShinchitsu (INFO.ERB:1130-1146)", () => {
  it("態度 3 without consent / blackmail → cap to 2 (INFO.ERB:1137)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 60000;
    t.state.TALENT[TALENT_ID.風騷] = 1;
    // 態度 3
    expect(computeAttitude(t, m)).toBe(3);
    // without 既成事實 bit 0 or 弱み握り → 亲热 = MIN(3, 2) = 2
    expect(computeShinchitsu(t, m)).toBe(2);
  });

  it("既成事實 bit 0 (接吻) → 親热 = 態度 (full)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 60000;
    t.state.TALENT[TALENT_ID.風騷] = 1;
    t.state.CFLAG[CFLAG_ID.既成事実] = 1 << 0; // bit 0
    expect(computeShinchitsu(t, m)).toBe(3);
  });

  it("弱み握り → 親热 = 態度 (full, INFO.ERB:1134)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 60000;
    t.state.TALENT[TALENT_ID.風騷] = 1;
    t.state.CFLAG[CFLAG_ID.弱み握り] = 1;
    expect(computeShinchitsu(t, m)).toBe(3);
  });

  it("態度 0 → 親热 0 (gate-blocked)", () => {
    const t = mkSlot();
    const m = mkMaster();
    expect(computeShinchitsu(t, m)).toBe(0);
  });

  it("態度 2 without consent → 親热 2 (gate-passes)", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.好感度] = 40000; // +200
    t.state.TALENT[TALENT_ID.恋慕] = 1; // +100
    // total = 300 → 態度 2
    expect(computeAttitude(t, m)).toBe(2);
    expect(computeShinchitsu(t, m)).toBe(2);
  });
});

describe("hConsentAcquired (COMF350 line 132 / 221)", () => {
  it("default → false", () => {
    const t = mkSlot();
    expect(hConsentAcquired(t)).toBe(false);
  });

  it("既成事實 bit 1 → true", () => {
    const t = mkSlot();
    t.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1;
    expect(hConsentAcquired(t)).toBe(true);
  });

  it("bit 0 only (kiss-consent) → false (not H-consent)", () => {
    const t = mkSlot();
    t.state.CFLAG[CFLAG_ID.既成事実] = 1 << 0;
    expect(hConsentAcquired(t)).toBe(false);
  });

  it("合意誤認 TALENT alone → true", () => {
    const t = mkSlot();
    t.state.TALENT[TALENT_ID.合意誤認] = 1;
    expect(hConsentAcquired(t)).toBe(true);
  });
});

describe("PALAM inputs are wired (smoke test for ATTITUDE.ERB:46)", () => {
  it("PALAM 欲情=500 (level 2) → +10 score (ATTITUDE.ERB:46 *5)", () => {
    const t = mkSlot();
    const m = mkMaster();
    // 500 < PALAMLV[3]=3000 → level 2 → +10.
    t.state.PALAM[PALAM_ID.欲情] = 500;
    expect(computeConsentJudgement(t, m)).toBe(10);
  });
});

describe("deriveRelationshipAuthority", () => {
  it("ignores stale persisted 態度 and exposes one trust/mark/anger snapshot", () => {
    const t = mkSlot();
    const m = mkMaster();
    t.state.CFLAG[CFLAG_ID.態度] = 3;
    t.state.CFLAG[CFLAG_ID.信頼度] = 0;
    t.state.MARK[MARK_ID.反発刻印] = 2;
    t.state.CFLAG[CFLAG_ID.不機嫌] = 2;
    t.state.CFLAG[CFLAG_ID.勃然大怒] = 1;

    expect(deriveRelationshipAuthority(t, m, { flagStore: {} })).toMatchObject({
      trust: 0,
      rebellionMark: 2,
      displeasure: 2,
      angry: true,
      attitude: 0,
      shinchitsu: 0,
    });
  });
});
