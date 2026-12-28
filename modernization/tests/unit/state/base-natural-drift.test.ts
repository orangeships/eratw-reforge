/**
 * `@BASE自然変動` non-DLC core slice — hand-pinned against the ERB formulas.
 *
 * Source: `eratw-sub-modding-main/ERB/MOVEMENTS/BASE自然変動.ERB`
 *   - away from master (18-21): 情緒 decay + 理性 recovery toward cap
 *   - 理性 clamp (99): LIMIT(理性, 0, MAXBASE理性)
 *   - working 行动==5 (102-103): 仕事量 -= Lapse*10, floor 0
 */
import { describe, it, expect } from "vitest";
import { applyNaturalDrift } from "../../../runtime/state/base-natural-drift.js";
import { emptyCharaSlotState, type CharaSlot } from "../../../runtime/state/game-state.js";
import {
  BASE_ID,
  CFLAG_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { JOB_ID } from "../../../runtime/world/work/work-manifest.js";

const MASTER_LOC = "神社:居間";

function makeChara(location: string): CharaSlot {
  return { charaNum: 1, location, state: emptyCharaSlotState() };
}

describe("applyNaturalDrift (BASE自然変動 core)", () => {
  it("truncates alcohol and fatigue contributions separately while asleep", () => {
    const c = makeChara(MASTER_LOC);
    c.state.CFLAG[CFLAG_ID.睡眠] = 1;
    c.state.BASE[BASE_ID.酒気] = 5;
    c.state.TCVAR[TCVAR_ID.疲労度] = 2;
    applyNaturalDrift(c, MASTER_LOC, 1);
    expect(c.state.TCVAR[TCVAR_ID.睡眠深度]).toBe(10);
  });

  it("decays 情緒 toward 0 while away from master", () => {
    const c = makeChara("神社:本堂"); // away
    c.state.BASE[BASE_ID.情緒] = 1500;
    applyNaturalDrift(c, MASTER_LOC, 10);
    // 1500 - trunc(10*4*(1500+500)/500) = 1500 - 160 = 1340.
    expect(c.state.BASE[BASE_ID.情緒]).toBe(1340);
  });

  it("recovers 理性 toward its cap while away (integer-truncated)", () => {
    const c = makeChara("神社:本堂");
    c.state.BASE[BASE_ID.理性] = 600;
    c.state.MAXBASE[BASE_ID.理性] = 1000;
    applyNaturalDrift(c, MASTER_LOC, 10);
    // 600 + trunc(10*(1000+500)/(600+500)) = 600 + trunc(15000/1100=13.6) = 613.
    expect(c.state.BASE[BASE_ID.理性]).toBe(613);
  });

  it("keeps a calm 情緒 (0) at 0 when away", () => {
    const c = makeChara("神社:本堂");
    c.state.BASE[BASE_ID.情緒] = 0;
    applyNaturalDrift(c, MASTER_LOC, 10);
    expect(c.state.BASE[BASE_ID.情緒]).toBe(0);
  });

  it("leaves 情緒/理性 unchanged when in the same room as the master", () => {
    const c = makeChara(MASTER_LOC); // not away
    c.state.BASE[BASE_ID.情緒] = 1500;
    c.state.BASE[BASE_ID.理性] = 600;
    c.state.MAXBASE[BASE_ID.理性] = 1000;
    applyNaturalDrift(c, MASTER_LOC, 10);
    expect(c.state.BASE[BASE_ID.情緒]).toBe(1500); // no decay
    expect(c.state.BASE[BASE_ID.理性]).toBe(600); // clamp is a no-op in range
  });

  it("clamps 理性 at MAXBASE when recovery would overshoot", () => {
    const c = makeChara("神社:本堂");
    c.state.BASE[BASE_ID.理性] = 998;
    c.state.MAXBASE[BASE_ID.理性] = 1000;
    applyNaturalDrift(c, MASTER_LOC, 100);
    // 998 + trunc(100*1500/1498=100.1) = 1098 → clamp to 1000.
    expect(c.state.BASE[BASE_ID.理性]).toBe(1000);
  });

  it("does not touch 理性 when no MAXBASE cap is set (unset fixture)", () => {
    const c = makeChara("神社:本堂"); // away
    c.state.BASE[BASE_ID.理性] = 600; // MAXBASE:理性 unset (0)
    c.state.BASE[BASE_ID.情緒] = 1000;
    applyNaturalDrift(c, MASTER_LOC, 10);
    expect(c.state.BASE[BASE_ID.理性]).toBe(600); // untouched
    // 情緒 still decays (it has no cap dependency).
    // 1000 - trunc(10*4*1500/500) = 1000 - 120 = 880.
    expect(c.state.BASE[BASE_ID.情緒]).toBe(880);
  });

  it("drains 仕事量 while working (行动 == 5)", () => {
    const c = makeChara(MASTER_LOC);
    c.state.CFLAG[CFLAG_ID.行动] = 5;
    c.state.BASE[BASE_ID.仕事量] = 500;
    applyNaturalDrift(c, MASTER_LOC, 10);
    expect(c.state.BASE[BASE_ID.仕事量]).toBe(400); // 500 - 10*10
  });

  it("floors 仕事量 at 0", () => {
    const c = makeChara(MASTER_LOC);
    c.state.CFLAG[CFLAG_ID.行动] = 5;
    c.state.BASE[BASE_ID.仕事量] = 50;
    applyNaturalDrift(c, MASTER_LOC, 10);
    expect(c.state.BASE[BASE_ID.仕事量]).toBe(0);
  });

  it("leaves 仕事量 alone when not working", () => {
    const c = makeChara(MASTER_LOC);
    c.state.CFLAG[CFLAG_ID.行动] = 0;
    c.state.BASE[BASE_ID.仕事量] = 500;
    applyNaturalDrift(c, MASTER_LOC, 10);
    expect(c.state.BASE[BASE_ID.仕事量]).toBe(500);
  });

  it("reduces 酒気 as time passes and floors it at zero", () => {
    const c = makeChara(MASTER_LOC);
    c.state.BASE[BASE_ID.酒気] = 15;
    applyNaturalDrift(c, MASTER_LOC, 10);
    expect(c.state.BASE[BASE_ID.酒気]).toBe(5);
    applyNaturalDrift(c, MASTER_LOC, 10);
    expect(c.state.BASE[BASE_ID.酒気]).toBe(0);
  });

  it("applies the upstream extra alcohol decay while 泥酔", () => {
    const c = makeChara(MASTER_LOC);
    c.state.BASE[BASE_ID.酒気] = 100;
    c.state.TCVAR[TCVAR_ID.泥酔] = 1;
    applyNaturalDrift(c, MASTER_LOC, 10, { randomInt: () => 2 });
    expect(c.state.BASE[BASE_ID.酒気]).toBe(70);
  });

  it("recovers resting NPC stamina and will after at least 10 minutes", () => {
    const c = makeChara(MASTER_LOC);
    c.state.BASE[BASE_ID.体力] = 100;
    c.state.BASE[BASE_ID.気力] = 200;
    c.state.MAXBASE[BASE_ID.体力] = 1000;
    c.state.MAXBASE[BASE_ID.気力] = 1000;
    c.state.TALENT[TALENT_ID.回復速度] = 1;
    applyNaturalDrift(c, MASTER_LOC, 20);
    expect(c.state.BASE[BASE_ID.体力]).toBe(111);
    expect(c.state.BASE[BASE_ID.気力]).toBe(211);
  });

  it("does not apply ordinary rest recovery to the master, a working NPC, or a sleeping NPC", () => {
    const master = makeChara(MASTER_LOC);
    master.charaNum = 0;
    master.state.BASE[BASE_ID.体力] = 100;
    master.state.MAXBASE[BASE_ID.体力] = 1000;
    applyNaturalDrift(master, MASTER_LOC, 20);
    expect(master.state.BASE[BASE_ID.体力]).toBe(100);

    const worker = makeChara(MASTER_LOC);
    worker.state.CFLAG[CFLAG_ID.行动] = 5;
    worker.state.BASE[BASE_ID.体力] = 100;
    worker.state.MAXBASE[BASE_ID.体力] = 1000;
    applyNaturalDrift(worker, MASTER_LOC, 20);
    expect(worker.state.BASE[BASE_ID.体力]).toBe(100);

    const sleeper = makeChara(MASTER_LOC);
    sleeper.state.CFLAG[CFLAG_ID.睡眠] = 1;
    sleeper.state.BASE[BASE_ID.体力] = 100;
    sleeper.state.MAXBASE[BASE_ID.体力] = 1000;
    applyNaturalDrift(sleeper, MASTER_LOC, 20);
    expect(sleeper.state.BASE[BASE_ID.体力]).toBe(100);
  });

  it("accepts legacy minimal state without MAXBASE", () => {
    const c = makeChara("神社:本堂");
    c.state.BASE[BASE_ID.情緒] = 1000;
    delete (c.state as { MAXBASE?: number[] }).MAXBASE;

    expect(() => applyNaturalDrift(c, MASTER_LOC, 10)).not.toThrow();
    expect(c.state.BASE[BASE_ID.情緒]).toBe(880);
  });

  it("recovers 衰弱, doubles recovery during co-sleep, and clears rest above half", () => {
    const c = makeChara(MASTER_LOC);
    c.state.BASE[BASE_ID.体力] = 490;
    c.state.BASE[BASE_ID.気力] = 100;
    c.state.MAXBASE[BASE_ID.体力] = 2000;
    c.state.MAXBASE[BASE_ID.気力] = 1000;
    c.state.CFLAG[CFLAG_ID.衰弱] = 30;
    c.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    c.state.CFLAG[CFLAG_ID.行动] = 5; // isolates weakened recovery from ordinary rest
    c.state.TCVAR[TCVAR_ID.休憩中] = 1;
    applyNaturalDrift(c, MASTER_LOC, 10);
    // body: trunc(3*2000/2000)=3, co-sleep ×2, then ×10 minutes.
    expect(c.state.BASE[BASE_ID.体力]).toBe(550);
    expect(c.state.BASE[BASE_ID.気力]).toBe(120);
    expect(c.state.CFLAG[CFLAG_ID.衰弱]).toBe(20);
    expect(c.state.TCVAR[TCVAR_ID.休憩中]).toBe(1);

    c.state.BASE[BASE_ID.体力] = 995;
    applyNaturalDrift(c, MASTER_LOC, 10);
    expect(c.state.BASE[BASE_ID.体力]).toBe(1055);
    expect(c.state.CFLAG[CFLAG_ID.衰弱]).toBe(0);
    expect(c.state.TCVAR[TCVAR_ID.休憩中]).toBe(0);
  });

  it("reduces 憤怒 with the upstream normal/rage divisors and clears rage at zero", () => {
    const normal = makeChara(MASTER_LOC);
    normal.state.BASE[BASE_ID.憤怒] = 100;
    applyNaturalDrift(normal, MASTER_LOC, 10);
    expect(normal.state.BASE[BASE_ID.憤怒]).toBe(50);

    const raging = makeChara(MASTER_LOC);
    raging.state.BASE[BASE_ID.憤怒] = 100;
    raging.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    applyNaturalDrift(raging, MASTER_LOC, 10);
    expect(raging.state.BASE[BASE_ID.憤怒]).toBe(75);

    const exhausted = makeChara(MASTER_LOC);
    exhausted.state.BASE[BASE_ID.憤怒] = 20;
    exhausted.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    applyNaturalDrift(exhausted, MASTER_LOC, 10);
    expect(exhausted.state.BASE[BASE_ID.憤怒]).toBe(0);
    expect(exhausted.state.CFLAG[CFLAG_ID.勃然大怒]).toBe(0);
  });

  it("adds 合意誤認 and banquet anger relief on top of the rage divisor", () => {
    const mistaken = makeChara(MASTER_LOC);
    mistaken.state.BASE[BASE_ID.憤怒] = 300;
    mistaken.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    mistaken.state.TALENT[TALENT_ID.合意誤認] = 1;
    applyNaturalDrift(mistaken, MASTER_LOC, 10);
    expect(mistaken.state.BASE[BASE_ID.憤怒]).toBe(225); // 300 - 25 - 50

    const banquet = makeChara(MASTER_LOC);
    banquet.state.BASE[BASE_ID.憤怒] = 300;
    banquet.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    banquet.state.CFLAG[CFLAG_ID.职种] = JOB_ID.宴会参加;
    applyNaturalDrift(banquet, MASTER_LOC, 10);
    expect(banquet.state.BASE[BASE_ID.憤怒]).toBe(250); // 300 - 25 - 25
  });

  it("pins unhappy anger to MAXBASE, while 不会生气 clears it and rage", () => {
    const unhappy = makeChara(MASTER_LOC);
    unhappy.state.BASE[BASE_ID.憤怒] = 100;
    unhappy.state.MAXBASE[BASE_ID.憤怒] = 800;
    unhappy.state.CFLAG[CFLAG_ID.不機嫌] = 1;
    applyNaturalDrift(unhappy, MASTER_LOC, 10);
    expect(unhappy.state.BASE[BASE_ID.憤怒]).toBe(800);

    const suppressed = makeChara(MASTER_LOC);
    suppressed.state.BASE[BASE_ID.憤怒] = 100;
    suppressed.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    applyNaturalDrift(suppressed, MASTER_LOC, 10, { noAnger: true });
    expect(suppressed.state.BASE[BASE_ID.憤怒]).toBe(0);
    expect(suppressed.state.CFLAG[CFLAG_ID.勃然大怒]).toBe(0);
  });

  it("advances sleep depth/fatigue with drug and alcohol contributions, then drains while awake", () => {
    const sleeper = makeChara(MASTER_LOC);
    sleeper.state.CFLAG[CFLAG_ID.睡眠] = 1;
    sleeper.state.BASE[BASE_ID.酒気] = 20;
    sleeper.state.TCVAR[TCVAR_ID.睡眠薬強度] = 2;
    sleeper.state.TCVAR[TCVAR_ID.睡眠深度] = 5;
    sleeper.state.TCVAR[TCVAR_ID.疲労度] = 300;
    applyNaturalDrift(sleeper, MASTER_LOC, 10);
    expect(sleeper.state.TCVAR[TCVAR_ID.睡眠深度]).toBe(307); // 5 + 200 + (10/5 + 300/3)
    expect(sleeper.state.TCVAR[TCVAR_ID.疲労度]).toBe(200);

    sleeper.state.CFLAG[CFLAG_ID.睡眠] = 0;
    applyNaturalDrift(sleeper, MASTER_LOC, 20);
    expect(sleeper.state.TCVAR[TCVAR_ID.睡眠深度]).toBe(107);
  });

  it("is a no-op when no time elapsed (lapse <= 0)", () => {
    const c = makeChara("神社:本堂");
    c.state.BASE[BASE_ID.情緒] = 1500;
    applyNaturalDrift(c, MASTER_LOC, 0);
    expect(c.state.BASE[BASE_ID.情緒]).toBe(1500);
  });
});
