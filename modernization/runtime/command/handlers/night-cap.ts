/**
 * Phase 7.2 — `COMF334 杯を交わす` settlement tail.
 */

import type { GameState } from "../../state/game-state.js";
import { makeSimpleComfHandler } from "./_template.js";
import type { HandlerEntry } from "../types.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { abstainsAtBanquet } from "../../world/banquet.js";
import { syncDrunkenness } from "../../state/alcohol.js";
import { personalDecision } from "../personal-success.js";
import { dailyRoll } from "../comf/daily-outcome.js";
import { TFLAG_ID } from "../../state/tflag.js";
import { makeComfHandler } from "../comf/make-comf-handler.js";
import { MUL_NONE } from "../comf/comf-def.js";
import { BASE_ID, EXP_ID, SOURCE_ID, TALENT_ID, ABL_ID } from "../../state/settlement.js";
import { applySourceCheck } from "../source-check.js";
import { createRng } from "../rng.js";

/** Faithful to upstream 碰杯 settlement: increases master drunk level and
 * applies SOURCE to target based on intimacy and alcohol tolerance. */
function settleDrink(
  next: GameState,
  target: { charaNum: number; state: GameState["charas"][0]["state"] },
): void {
  const tolerance = target.state.TALENT[TALENT_ID.酒耐性] ?? 0;
  const masterSlot = next.master;

  // Drain master stamina/energy
  const drain体力 = 20;
  const drain気力 = 10;
  masterSlot.state.BASE[BASE_ID.体力] = Math.max(0, (masterSlot.state.BASE[BASE_ID.体力] ?? 0) - drain体力);
  masterSlot.state.BASE[BASE_ID.気力] = Math.max(0, (masterSlot.state.BASE[BASE_ID.気力] ?? 0) - drain気力);

  // Increase master drunk level (酒気 not 酔い)
  const rng = createRng(next.time.tickValue * 100003 + target.charaNum);
  const drunkIncrease = Math.max(50 + tolerance, 51);
  const currentDrunk = masterSlot.state.BASE[BASE_ID.酒気] ?? 0;
  masterSlot.state.BASE[BASE_ID.酒気] = currentDrunk + drunkIncrease + rng.int(50);

  // Apply SOURCE to target
  const 親密 = target.state.ABL[ABL_ID.親密] ?? 0;
  const 従順 = target.state.ABL[ABL_ID.従順] ?? 0;
  const 施虐 = target.state.ABL[ABL_ID.施虐属性] ?? 0;

  applySourceCheck(next, target.charaNum, {
    [SOURCE_ID.歓楽]: 150 + (親密 + tolerance) * 50,
    [SOURCE_ID.受動]: 100 + (従順 + tolerance) * 50,
    [SOURCE_ID.征服]: 100 + (施虐 + tolerance) * 50,
  }, 0, 1);
}

const modernNightCap = makeSimpleComfHandler({
  commandNo: 334,
  timeDelta: 10,
  narrationLabel: "%CALLNAME:MASTER%和%CALLNAME:TARGET%碰了一杯。",
  // Parity QA P-13 — `@COM_ABLE334`: `SIF CFLAG:職種 != JOB_宴会参加 → RETURN 0`.
  // The extractor only caught requiresMasterStamina + notWhileTimeStopped;
  // compileGate adds the live banquet phase and worker projection checks so
  // 碰杯 stays hidden until the actual banquet stage has started.
  gate: { requiresBanquetParticipant: true },
  body: settleDrink,
});

// COM334:12-182. The roll changes the two drinks and trust. Conversation
// skill alone scales the three SOURCE values, including on a failed toast.
const originalToast = makeComfHandler({
  commandNo: 334,
  label: "碰杯",
  timeCost: 30,
  gate: { requiresBanquetParticipant: true },
  resolveOutcome(ctx, next) {
    const t = next.charas[ctx.target]!;
    const outcome = dailyRoll(ctx, next, t, personalDecision(next));
    if (!abstainsAtBanquet(t)) {
      const base = (next.master.state.MAXBASE[BASE_ID.酒気] ?? 0) + (t.state.MAXBASE[BASE_ID.酒気] ?? 0);
      const level = outcome === 1 ? 80 : outcome === -1 ? 20 : 60;
      for (const slot of [t, next.master]) {
        const amount = Math.trunc(base * (level + ctx.rng.int(41)) / 2000);
        slot.state.BASE[BASE_ID.酒気] = (slot.state.BASE[BASE_ID.酒気] ?? 0) + amount;
        syncDrunkenness(next, slot.charaNum);
      }
    }
    const exp = next.master.state.EXP;
    exp[EXP_ID.会話経験] = (exp[EXP_ID.会話経験] ?? 0) + (outcome === 1 ? 2 : 1);
    return { outcome, tflags: { [TFLAG_ID.信頼度管理]: outcome === 1 ? 6 : 4 + outcome } };
  },
  downbase: { [BASE_ID.体力]: 20, [BASE_ID.気力]: 100 },
  targetDownbase: { [BASE_ID.気力]: 10 },
  buildSources(c) {
    const obedience = c.tAbl(ABL_ID.従順);
    const close = c.tAbl(ABL_ID.親密);
    let joy = 700;
    joy += obedience <= 1 ? obedience * 50 : obedience <= 3 ? 100 + obedience * 40
      : obedience <= 5 ? 200 + obedience * 50 : obedience <= 8 ? 400 + obedience * 70
      : obedience <= 11 ? 500 + obedience * 60 : 800 + obedience * 40;
    joy += close <= 1 ? close * 60 : close <= 3 ? 120 + close * 60
      : close <= 5 ? 300 + close * 60 : close <= 8 ? 600 + close * 50
      : close <= 11 ? 900 + close * 50 : 1400 + close * 30;
    joy += c.favor <= 500 ? c.favor : c.favor <= 5000 ? 500 + Math.trunc((c.favor - 500) / 3)
      : 2000 + Math.trunc((c.favor - 5000) / 5);
    return {
      [SOURCE_ID.歓楽]: Math.max(0, joy),
      [SOURCE_ID.受動]: 150 + 150 * obedience,
      [SOURCE_ID.征服]: 150 + 150 * c.tAbl(ABL_ID.施虐属性),
    };
  },
  outcomeMul: { [SOURCE_ID.歓楽]: MUL_NONE, [SOURCE_ID.受動]: MUL_NONE, [SOURCE_ID.征服]: MUL_NONE },
  masterAbility: {
    ablId: ABL_ID.話術技能, table: [0.6, 0.7, 0.85, 1, 1.1, 1.2],
    sourceIds: [SOURCE_ID.歓楽, SOURCE_ID.受動, SOURCE_ID.征服],
  },
  narration: c => abstainsAtBanquet(c.t)
    ? "%CALLNAME:MASTER%给%CALLNAME:TARGET%夹了些菜。"
    : "%CALLNAME:MASTER%和%CALLNAME:TARGET%碰了一杯。",
});

export const nightCapHandlerEntry: HandlerEntry = {
  ...modernNightCap,
  handler: ctx => (allowOriginalEffects(ctx.state) ? originalToast : modernNightCap).handler(ctx),
};
