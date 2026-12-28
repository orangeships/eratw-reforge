/**
 * COM303 — apology outcome, anger and rebellion-mark reconciliation.
 * The ordinary and 点心盒 branches share the same roll, costs and Kojo
 * settlement. A successful gift branch consumes exactly one box.
 */

import type { CommandContext, HandlerEntry } from "../types.js";
import { cloneGameState } from "../../state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  MARK_ID,
  SOURCE_ID,
  advanceTimeTicks,
  getMasterBase,
  setMasterBase,
} from "../../state/settlement.js";
import { apologySubjugation, clearAnger, isAngry } from "../../state/mood.js";
import { applySourceCheck } from "../source-check.js";
import { personalDecision } from "../personal-success.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { TFLAG_ID, setTflag } from "../../state/tflag.js";
import { collectCommandKojo } from "../command-kojo.js";
import { applyKojoEffects } from "../../kojo/effects.js";
import { hasItem, ITEM_ID, removeItem } from "../../state/items.js";

// ---------------------------------------------------------------------------
// execCheck — `@COM_ABLE303` core
// ---------------------------------------------------------------------------

function checkApologizeEligible(
  ctx: CommandContext,
): { ok: true } | { ok: false; reason: { kind: "precondition"; message: string } } {
  if (ctx.target <= 0) {
    return { ok: false, reason: { kind: "precondition", message: "道歉需要目标角色在场。" } };
  }
  const target = ctx.state.charas[ctx.target];
  if (!target) {
    return { ok: false, reason: { kind: "precondition", message: "目标角色不存在。" } };
  }
  const rebellion = target.state.MARK[MARK_ID.反発刻印] ?? 0;
  if ((target.state.CFLAG[CFLAG_ID.败犬] ?? 0) > 0 && rebellion >= 3) {
    return { ok: false, reason: { kind: "precondition", message: "对方已无法仅凭道歉原谅你。" } };
  }
  if (!isAngry(target) && !(rebellion === 1 && hasItem(ctx.state, ITEM_ID.點心盒))) {
    return { ok: false, reason: { kind: "precondition", message: "对方并没有在生气。" } };
  }
  // ERB 148: target must not be sleeping.
  if ((target.state.CFLAG[CFLAG_ID.睡眠] ?? 0) !== 0) {
    return { ok: false, reason: { kind: "precondition", message: "目标正在睡觉。" } };
  }
  // ERB 151: master 気力 > 0.
  if ((getMasterBase(ctx.state, BASE_ID.気力) ?? 0) <= 0) {
    return { ok: false, reason: { kind: "precondition", message: "気力不足，无法行动。" } };
  }
  // ERB 154: not time-stopped.
  if ((ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) {
    return { ok: false, reason: { kind: "precondition", message: "时间停止中无法谢罪。" } };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// handler — `@COM303` core (CASE 0)
// ---------------------------------------------------------------------------

export const apologizeHandlerEntry: HandlerEntry = {
  commandNo: 303,
  execCheck: (ctx) => {
    const r = checkApologizeEligible(ctx);
    return r.ok ? { ok: true } : { ok: false, reason: r.reason };
  },
  handler: (ctx) => {
    let next = cloneGameState(ctx.state);
    const target = next.charas[ctx.target]!;

    // ----- Outcome roll (ERB CASE 0, lines 12-28) -----
    // L1 = ABL:MASTER:話術技能*2 + ABL:TARGET:親密.
    const wajutsu = next.master.state.ABL[ABL_ID.話術技能] ?? 0;
    const shinmitsu = target.state.ABL[ABL_ID.親密] ?? 0;
    const juujun = target.state.ABL[ABL_ID.従順] ?? 0;
    const l1 = wajutsu * 2 + shinmitsu;
    const forced = personalDecision(next);
    const roll = forced < 0 ? Infinity : ctx.rng.int(100);

    let great = false;
    let success = false;
    if (roll < l1) {
      great = true;
      success = true;
    } else if (forced === 1 || roll < l1 + 30) {
      success = true;
    }
    // ----- DOWNBASE master 体力 50 / 気力 200 (ERB 56-57, always) -----
    setMasterBase(next, BASE_ID.体力, (getMasterBase(next, BASE_ID.体力) ?? 0) - 50);
    setMasterBase(next, BASE_ID.気力, (getMasterBase(next, BASE_ID.気力) ?? 0) - 200);

    // ----- SOURCE:征服 bracket (ERB 60-93) -----
    // execCheck guarantees the target is angry (CFLAG:勃然大怒) and not
    // sleeping, so the ERB's `IF TARGET>0 && ブチギレ && !睡眠` block fires.
    const sources: Record<number, number> = isAngry(target)
      ? { [SOURCE_ID.征服]: apologySubjugation(juujun, shinmitsu) }
      : {};

    // ----- Anger resolution (ERB 96-106) -----
    if (great) {
      clearAnger(target, true); // 憤怒 = 0
    } else if (success) {
      clearAnger(target, false); // 憤怒 /= 2
    }
    // fail → no change.
    let branch = great ? 1 : success ? 0 : -1;
    let usedGift = false;
    if (hasItem(next, ITEM_ID.點心盒) && (target.state.MARK[MARK_ID.反発刻印] ?? 0) === 1) {
      if (success) {
        target.state.MARK[MARK_ID.反発刻印] = 0;
        removeItem(next, ITEM_ID.點心盒, 1);
        usedGift = true;
        branch = 2;
      } else {
        branch = -2;
      }
    }
    setTflag(next, TFLAG_ID.SELECTCOM的分岐, branch);
    if (great && allowOriginalEffects(next)) setTflag(next, TFLAG_ID.信頼度管理, 1);

    // ----- TIME by 従順 (ERB 119-128) -----
    let timeCost: number;
    if (juujun <= 5) timeCost = 90;
    else if (juujun <= 10) timeCost = 60;
    else timeCost = 45;
    advanceTimeTicks(next, timeCost);

    // ----- Settle 征服 → PALAM → 好感度 (ERB routes SOURCE via SOURCE_CHECK) -----
    const settled = applySourceCheck(next, ctx.target, sources, 0);

    const kojo = collectCommandKojo({ ...ctx, state: next });
    if (kojo.effects.length > 0) next = applyKojoEffects(next, kojo.effects);

    const word = great ? "诚心诚意地" : success ? "" : "勉强地";
    const tail = success ? "对方的怒气消解了。" : "但对方并没有原谅。";
    return {
      state: next,
      events: [
        {
          kind: "NARRATION" as const,
          timestamp: ctx.now(),
          text: `%CALLNAME:MASTER% ${word}向 %CALLNAME:TARGET% 道歉；${tail}好感度 ${
            settled.favorDelta >= 0 ? "+" : ""
          }${settled.favorDelta}。`,
        },
        ...(usedGift ? [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: "送出了点心盒，对方放下了反感刻印。" }] : []),
        ...settled.events,
        ...kojo.events,
      ],
      outcome: "ok" as const,
      kojoHandled: true,
    };
  },
};
