/**
 * Phase 7 — COMF417 昼寝する. Rest-family sibling test.
 *
 * Lean: recoverPermil + MAXBASE are already pinned by comf403.test. This
 * pins what's bespoke to 417 — the 添い寝 SOURCE (歓楽+情愛 親密 brackets +
 * universal favor bonus), its 態度>0 gate, the extra 精力 recovery, 90 min.
 *
 * Also pins the `atMasterHome` location gate (faithful to
 * `COMF417 昼寝する.ERB:119` `CFLAG:MASTER:現在位置 != CFLAG:MASTER:311`),
 * which the older `requiresPrivateRoom: true` approximation let pass
 * in any 私室 (regression — see commit notes for the 2026-07-07 fix).
 */
import { describe, it, expect } from "vitest";
import { comf417Def, comf417HandlerEntry } from "../../../../runtime/command/comf/defs/comf417.js";
import { makeComfHandler } from "../../../../runtime/command/comf/make-comf-handler.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { makeComfCtx } from "./_ctx.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";

function makeNapTogetherCtx(
  opts: Parameters<typeof makeComfCtx>[0] = {},
) {
  return makeComfCtx({
    ...opts,
    cflag: {
      [CFLAG_ID.信頼度]: 1001,
      ...opts.cflag,
    },
    talent: {
      [TALENT_ID.恋慕]: 1,
      ...opts.talent,
    },
  });
}

describe("COMF417 昼寝する — ComfDef (rest sibling)", () => {
  it("params: master-centric, TIME 90, no downbase", () => {
    expect(comf417Def.commandNo).toBe(417);
    expect(comf417Def.requiresTarget).toBe(false);
    expect(comf417Def.timeCost).toBe(90);
    expect(comf417Def.downbase).toBeUndefined();
  });

  it("no SOURCE when napping alone or helper 態度==0", () => {
    expect(comf417Def.buildSources(makeComfCtx({ hasTarget: false }))).toEqual({});
    expect(comf417Def.buildSources(makeComfCtx({}))).toEqual({}); // 態度 default 0
  });

  it("添い寝 SOURCE: 親密0 → 歓楽 0 (≤1 arm has no 歓楽), 情愛 0", () => {
    // 態度>0 gates the block; 親密0 → 歓楽 bracket 0 + favor 0 = 0;
    // 情愛 bracket ≤1 = 親密*30 = 0.
    const c = makeNapTogetherCtx();
    expect(comf417Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 0,
      [SOURCE_ID.情愛]: 0,
    });
  });

  it("添い寝 SOURCE: 親密4 + 好感度1000", () => {
    // 歓楽: ≤5 arm 400+4*50=600, + favor(1000)=500+trunc(500/3)=666 → 1266.
    // 情愛: ≤5 arm 300+4*30=420.
    const c = makeNapTogetherCtx({
      cflag: { [CFLAG_ID.好感度]: 1000 },
      abl: { [ABL_ID.親密]: 4 },
    });
    expect(comf417Def.buildSources(c)).toEqual({
      [SOURCE_ID.歓楽]: 1266,
      [SOURCE_ID.情愛]: 420,
    });
  });

  it.each([[1, 240, 300, 120], [2, 280, 320, 140], [3, 300, 360, 160]])(
    "uses the same bed tier %i for both participants and protects the AI path", (tier, stamina, will, energy) => {
      for (const ai of [false, true]) {
        const c = makeNapTogetherCtx();
        c.ctx.state.items = { [ITEM_ID.桐木床]: tier };
        c.ctx.state.homeLocation = c.master.location;
        c.ctx.state.aiPresentationActive = c.next.aiPresentationActive = ai;
        const ids = [BASE_ID.体力, BASE_ID.気力, BASE_ID.精力];
        for (const slot of [c.master, c.t]) for (const id of ids) slot.state.MAXBASE[id] = 1000;
        comf417Def.body!(c);
        for (const slot of [c.master, c.t]) {
          expect(ids.map(id => slot.state.BASE[id])).toEqual(ai ? [200, 250, 100] : [stamina, will, energy]);
        }
        expect(c.t.state.CFLAG[CFLAG_ID.延迟] ?? 0).toBe(ai ? 0 : 90);
        expect(getTflag(c.next, TFLAG_ID.信頼度管理)).toBe(ai ? 0 : 3);
      }
    },
  );

  it("body recovers master 体力+200‰/気力+250‰/精力+100‰ of MAXBASE", () => {
    const c = makeComfCtx({});
    c.master.state.MAXBASE = {
      [BASE_ID.体力]: 1000,
      [BASE_ID.気力]: 1000,
      [BASE_ID.精力]: 1000,
    };
    c.master.state.BASE = {
      [BASE_ID.体力]: 100,
      [BASE_ID.気力]: 100,
      [BASE_ID.精力]: 100,
    };
    comf417Def.body?.(c);
    expect(c.master.state.BASE[BASE_ID.体力]).toBe(300); // +200
    expect(c.master.state.BASE[BASE_ID.気力]).toBe(350); // +250
    expect(c.master.state.BASE[BASE_ID.精力]).toBe(200); // +100
  });

  it("body recovers the napping-together chara only when 態度>0", () => {
    const c = makeNapTogetherCtx();
    c.t.state.MAXBASE = { [BASE_ID.体力]: 1000 };
    c.t.state.BASE = { [BASE_ID.体力]: 100 };
    comf417Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(300); // +200
  });

  it("P0-2: kojoGate suppresses the nap-together kojo unless 態度>0", () => {
    // Upstream dispatches 417's personal kojo only from the SOURCE path,
    // which @COM417 opens solely when TARGET>0 && CFLAG:TARGET:6>0 (ERB:40).
    // A present target with 態度==0 is a solo nap (TFLAG:194=2) — no kojo.
    expect(comf417Def.kojoGate).toBeDefined();
    expect(comf417Def.kojoGate!(makeComfCtx({}))).toBe(false); // 態度 default 0
    expect(
      comf417Def.kojoGate!(makeComfCtx({ cflag: { [CFLAG_ID.態度]: 0 } })),
    ).toBe(false);
    expect(comf417Def.kojoGate!(makeNapTogetherCtx())).toBe(true);
  });

  it("stale persisted 態度 alone does not enable nap-together behavior", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.態度]: 3 } });
    c.t.state.MAXBASE = { [BASE_ID.体力]: 1000 };
    c.t.state.BASE = { [BASE_ID.体力]: 100 };
    expect(comf417Def.buildSources(c)).toEqual({});
    expect(comf417Def.kojoGate!(c)).toBe(false);
    comf417Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(100);
  });
});

// ── 2026-07-07 实玩反馈: 午睡 (417) 地点门控太宽泛 ──
// Upstream @COM_ABLE417 line 119:
//   SIF CFLAG:MASTER:現在位置 != CFLAG:MASTER:311 RETURN 0
// The previous `requiresPrivateRoom: true` let 417 fire in any 私室 —
// too lenient. The new `atMasterHome` gate compares the master's
// current location to `state.homeLocation` (modern canonical form of
// CFLAG:311). The player can nap only in their own room, not in any
// private room (e.g. 霊夢私室, 帕秋莉私室, etc).
describe("COMF417 昼寝する — execCheck location gate (atMasterHome)", () => {
  const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

  function buildState() {
    const s = buildEmptyGameState();
    s.homeLocation = "神社:自室";
    s.time.tickValue = 9 * 60; // 09:00 — within NEMUKE 180-720 window
    s.master.state.BASE[BASE_ID.気力] = 1000;
    return s;
  }

  function runCheck(state: ReturnType<typeof buildEmptyGameState>) {
    return comf417HandlerEntry.execCheck!({
      state, actor: 0, target: 0, commandNo: 417, rng, now: () => 0,
    });
  }

  it("allows nap when master is in their own room (state.homeLocation)", () => {
    const s = buildState();
    s.master.location = "神社:自室";
    expect(runCheck(s).ok).toBe(true);
  });

  it("blocks nap in a different 私室 (霊夢私室 — the old false-positive case)", () => {
    const s = buildState();
    s.master.location = "神社:霊夢私室";
    const r = runCheck(s);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.message).toBe("需要回到自己的房间。");
  });

  it("blocks nap in another map's room (迷途竹林)", () => {
    const s = buildState();
    s.master.location = "迷途竹林:竹林入口";
    expect(runCheck(s).ok).toBe(false);
  });

  it("blocks nap in 神社:居間 (a different shrine room, even if 私室-flagged)", () => {
    const s = buildState();
    s.master.location = "神社:居間";
    expect(runCheck(s).ok).toBe(false);
  });

  it("blocks nap in 命蓮寺:本堂 (a 拠点_主 public room)", () => {
    const s = buildState();
    s.master.location = "命蓮寺:本堂";
    expect(runCheck(s).ok).toBe(false);
  });

  it("blocks nap when state.homeLocation is unset (regression guard)", () => {
    const s = buildState();
    s.homeLocation = undefined;
    s.master.location = "神社:自室"; // would have passed under the old check
    expect(runCheck(s).ok).toBe(false);
  });

  it("falls back to master slot homeLocation when state.homeLocation is undefined", () => {
    const s = buildState();
    s.homeLocation = undefined;
    s.master.homeLocation = "神社:自室";
    s.master.location = "神社:自室";
    expect(runCheck(s).ok).toBe(true);
  });

  it("still respects the 1/day gate (TFLAG:昼寝) even at home", () => {
    const s = buildState();
    s.master.location = "神社:自室";
    setTflag(s, TFLAG_ID.昼寝, 90); // already napped earlier today
    expect(runCheck(s).ok).toBe(false);
  });
});
