/**
 * @EVENTCOMEND2 daily-path slice — 勃起度２ sync + 勃起 clamp + sleepiness drain.
 *
 * Pins the two lines we ported (EVENTCOMEND2:154-155): every command snapshots
 * BASE:勃起 into CFLAG:勃起度２ and clamps 勃起 to its MAXBASE ceiling, for master
 * and every NPC. It also pins the late-night NEMUKE drain at lines 255-263.
 */
import { describe, it, expect } from "vitest";
import { runEventComEnd2 } from "../../../../runtime/command/handlers/event-com-end.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  TCVAR_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { beginKojoExecutionFrame, TFLAG_ID, setTflag } from "../../../../runtime/state/tflag.js";
import { STAIN_BIT, STAIN_PART } from "../../../../runtime/state/stain.js";

describe("runEventComEnd2 (EVENTCOMEND2 daily slice)", () => {
  it("snapshots master BASE:勃起 into CFLAG:勃起度２", () => {
    const s = buildEmptyGameState();
    s.master.state.BASE[BASE_ID.勃起] = 1000;
    s.master.state.MAXBASE[BASE_ID.勃起] = 3000; // ceiling above value → no clamp
    runEventComEnd2(s);
    expect(s.master.state.CFLAG[CFLAG_ID.勃起度２]).toBe(1000);
    expect(s.master.state.BASE[BASE_ID.勃起]).toBe(1000); // unclamped
  });

  it("clamps 勃起 to MAXBASE, but snapshots the PRE-clamp value (ERB L154 before L155)", () => {
    const s = buildEmptyGameState();
    s.master.state.BASE[BASE_ID.勃起] = 5000;
    s.master.state.MAXBASE[BASE_ID.勃起] = 3000;
    runEventComEnd2(s);
    // L154 runs before L155: snapshot is the raw 5000, BASE then clamps to 3000.
    expect(s.master.state.CFLAG[CFLAG_ID.勃起度２]).toBe(5000);
    expect(s.master.state.BASE[BASE_ID.勃起]).toBe(3000);
  });

  it("leaves 勃起 alone when no ceiling is known (bare fixture, MAXBASE unset)", () => {
    const s = buildEmptyGameState();
    s.master.state.BASE[BASE_ID.勃起] = 9999;
    // MAXBASE:勃起 unset → no clamp (same "no ceiling → don't touch" rule).
    runEventComEnd2(s);
    expect(s.master.state.CFLAG[CFLAG_ID.勃起度２]).toBe(9999);
    expect(s.master.state.BASE[BASE_ID.勃起]).toBe(9999);
  });

  it("applies to every NPC, not just master", () => {
    const s = buildEmptyGameState();
    s.charas[1] = { charaNum: 1, location: "0", state: { ...emptyCharaSlotState(), BASE: { [BASE_ID.勃起]: 800 }, MAXBASE: { [BASE_ID.勃起]: 1000 } } };
    s.charas[2] = { charaNum: 2, location: "0", state: { ...emptyCharaSlotState(), BASE: { [BASE_ID.勃起]: 2000 }, MAXBASE: { [BASE_ID.勃起]: 1500 } } };
    runEventComEnd2(s);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.勃起度２]).toBe(800);
    expect(s.charas[1]!.state.BASE[BASE_ID.勃起]).toBe(800); // under ceiling
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.勃起度２]).toBe(2000); // pre-clamp snapshot
    expect(s.charas[2]!.state.BASE[BASE_ID.勃起]).toBe(1500); // clamped
  });

  it("returns no events (silent bookkeeping)", () => {
    const s = buildEmptyGameState();
    expect(runEventComEnd2(s)).toEqual([]);
  });

  it("drains master 気力 only when sleepy (NEMUKE >= 840)", () => {
    const s = buildEmptyGameState();
    setTflag(s, TFLAG_ID.あなた起床, 480);
    s.time.tickValue = 1320; // NEMUKE = 840
    s.master.state.BASE[BASE_ID.体力] = 2000;
    s.master.state.BASE[BASE_ID.気力] = 2000;

    runEventComEnd2(s, 60);

    expect(s.master.state.BASE[BASE_ID.体力]).toBe(2000);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(1880);
  });

  it("drains master 体力 and 気力 harder when exhausted-sleepy (NEMUKE >= 960)", () => {
    const s = buildEmptyGameState();
    setTflag(s, TFLAG_ID.あなた起床, 480);
    s.time.tickValue = 1440; // NEMUKE = 960
    s.master.state.BASE[BASE_ID.体力] = 400;
    s.master.state.BASE[BASE_ID.気力] = 500;

    runEventComEnd2(s, 60);

    expect(s.master.state.BASE[BASE_ID.体力]).toBe(100);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(0);
  });

  it("settles V/A flags, pose history, internal stains, and post-ejaculation erection", () => {
    const s = buildEmptyGameState();
    s.master.state.TCVAR[TCVAR_ID.已射精部位FLAG] = 2;
    s.master.state.TCVAR[TCVAR_ID.V被中出FLAG] = 2;
    s.master.state.TCVAR[TCVAR_ID.Vに中出しした角色番号] = 7;
    s.master.state.TCVAR[TCVAR_ID.A被中出FLAG] = 1;
    s.master.state.TCVAR[TCVAR_ID.Aに中出しした角色番号] = 8;
    s.master.state.TCVAR[TCVAR_ID.調教履歴] = 33;
    s.master.state.TEQUIP[TEQUIP_ID.体位履歴現在 + 1] = 7;
    s.master.state.TEQUIP[TEQUIP_ID.体位履歴前回 + 1] = 8;
    s.master.state.TEQUIP[141] = 99; // outside the current + three-history ring
    s.master.state.EX[EX_ID.精液残量] = 2000;
    s.master.state.STAIN[STAIN_PART.膣内] = STAIN_BIT.精液;
    s.master.state.BASE[BASE_ID.勃起] = 1000;
    s.master.state.MAXBASE[BASE_ID.勃起] = 5000;
    s.master.state.BASE[BASE_ID.精力] = 100;
    s.master.state.MAXBASE[BASE_ID.精力] = 1000;
    s.master.state.ABL[ABL_ID.欲望] = 0;
    const frame = beginKojoExecutionFrame(s, 0, 0, 317);
    frame.nowExByChara[0] = { [EX_ID.射精]: 1 };

    runEventComEnd2(s);

    expect(s.master.state.TCVAR[TCVAR_ID.前ターン射精箇所]).toBe(2);
    expect(s.master.state.TCVAR[TCVAR_ID.V被中出FLAG]).toBe(1);
    expect(s.master.state.TCVAR[TCVAR_ID.A被中出FLAG]).toBe(0);
    expect(s.master.state.TCVAR[TCVAR_ID.Aに中出しした角色番号]).toBe(-1);
    expect(s.master.state.TCVAR[TCVAR_ID.調教履歴保存]).toBe(33);
    expect(s.master.state.TEQUIP[TEQUIP_ID.体位履歴前回 + 1]).toBe(7);
    expect(s.master.state.TEQUIP[TEQUIP_ID.体位履歴二回前 + 1]).toBe(8);
    expect(s.master.state.TEQUIP[TEQUIP_ID.体位履歴三回前 + 1]).toBe(0);
    expect(s.master.state.TEQUIP[141]).toBe(99);
    expect(s.master.state.STAIN[STAIN_PART.Ｖ] & STAIN_BIT.精液).toBeTruthy();
    expect(s.master.state.BASE[BASE_ID.勃起]).toBe(25);
  });
});
