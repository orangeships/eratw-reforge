/**
 * Phase 7 — `COMF412 勉強` (study) settlement, as a `ComfDef`.
 *
 * Ports the deterministic core of `@COM412`
 * (`ERB/コマンド関連/COMF/日常系/COMF412 勉強.ERB`).
 *
 * **Family exemplar — "chore-help".** 勉強 is the first faithful port of
 * eraTW's master-centric daily-activity shape: the player always pays
 * BASE/time/EXP, and *if* a chara is present-and-helping a SOURCE block
 * fires on that chara. This is a different skeleton from the
 * target-directed touch commands (302/307/…): it needs the factory's
 * `requiresTarget: false` + optional-target tolerance (added this phase),
 * and it shares the bracketed 歓楽 sub-formulas in `source-brackets.ts`
 * with 304/410. Porting a sibling (411/470/…) is now a thin config.
 *
 * **Faithful core captured:**
 *   - DOWNBASE master 体力 -100 / 気力 -300 (ERB 22-23, the no-furniture branch)
 *   - TIME += 60 (ERB 135, the no-weather-bonus CASEELSE branch)
 *   - SOURCE:歓楽 = 200 + 従順-bracket + 好感度-bracket, clamped ≥0 — only
 *     when a chara is present, awake, and not currently working
 *     (`TARGET>0 && !CFLAG:睡眠 && CFLAG:行動 != 5`, ERB 26)
 *   - EXP:学習経験 grants (ERB 36/38/66/67/140):
 *       · master always +1 (line 140, runs even with no helper)
 *       · with a helper: master +1, target +1 (non-DLC, lines 66-67),
 *         target +2 if master 教養 > target 教養 (line 36),
 *         master +1 if master 教養 < target 教養 - 2 (line 38)
 *
 * COM412:8–24/115–146: the desk reduces costs only at home. Its independent
 * EXP roll works elsewhere too. Regional weather and IS_WISEMAN shorten time.
 * **DEFERRED:**
 *   - All `MAGIC_DLC*` arms (DLC reward EXP, 禁断的知識 transfer, 約會経験).
 *   - `M_TFLAG:时间因子类型` time-factor tag.
 *
 * **No outcome roll.** 412 has no `RAND`/`TFLAG:193` great/normal/fail
 * split, so the factory's outcome is pinned to 通常 (great/fail thresholds
 * set unreachable). The factory still draws one RNG int per call; with no
 * Emuera oracle (project strategy) that unused draw is harmless and tests
 * don't depend on it.
 */
import type { HandlerEntry } from "../../types.js";
import { allowOriginalEffects } from "../../../state/original-effects.js";
import { isWiseman } from "../../../state/original-bond.js";
import { setTflag, TFLAG_ID } from "../../../state/tflag.js";
import { WEATHER_ID, WIND_ID } from "../../../weather/constants.js";
import { currentRegionWeather } from "../../../weather/region-override.js";
import { getHeatThunderstorm } from "../../../weather/thunderstorm.js";
import { hasItem, homeFurnitureTier, ITEM_ID, itemCount, removeItem } from "../../../state/items.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  SOURCE_ID,
} from "../../../state/settlement.js";
import { makeComfHandler } from "../make-comf-handler.js";
import type { ComfCtx, ComfDef } from "../comf-def.js";
import {
  bracketBonus,
  favorPleasureBonus,
  JUUJUN_PLEASURE_CHORE_TIERS,
} from "../source-brackets.js";

/**
 * The SOURCE/EXP block fires only when the target chara is present,
 * awake, and not currently working (ERB 26:
 * `TARGET>0 && !CFLAG:睡眠 && CFLAG:行動 != 5`).
 */
function studyEngaged(c: ComfCtx): boolean {
  return (
    c.hasTarget &&
    c.tCflag(CFLAG_ID.睡眠) === 0 &&
    c.tCflag(CFLAG_ID.行动) !== 5
  );
}

export const comf412Def: ComfDef = {
  commandNo: 412,
  label: "勉強",

  // Master-centric: studying alone is valid; a chara may join.
  requiresTarget: false,

  // ERB COM_ABLE412: `勉強可(現在位置)` unless the self-room desk /
  // gap-guest exceptions apply. The base room flag covers the visible menu.
  gate: { requiresStudyRoom: true },

  // No outcome roll — pin to 通常 (thresholds unreachable for roll 0..99).
  maxRoll: 100,
  greatThreshold: 0,
  failThreshold: 101,

  timeCost(c) {
    if (!allowOriginalEffects(c.next)) return 60;
    const { weatherIndex, windIndex } = currentRegionWeather(c.next);
    if (weatherIndex === WEATHER_ID.暴雨 || weatherIndex === WEATHER_ID.冰雹 ||
        weatherIndex === WEATHER_ID.大雪 || windIndex >= WIND_ID.暴风 ||
        (weatherIndex === WEATHER_ID.冰霰 && getHeatThunderstorm(c.next))) return 30;
    return weatherIndex === WEATHER_ID.大雨 || windIndex >= WIND_ID.强风 || isWiseman(c.next) ? 45 : 60;
  },

  downbase(c) {
    const stamina = 100 - homeFurnitureTier(c.ctx.state, ITEM_ID.榉木桌椅) * 10;
    return { [BASE_ID.体力]: stamina, [BASE_ID.気力]: stamina * 3 };
  },

  buildSources: (c): Record<number, number> => {
    if (!studyEngaged(c)) return {};
    // ERB 27: fixed base, then the two shared brackets.
    let kanraku = 200;
    kanraku += bracketBonus(c.tAbl(ABL_ID.従順), JUUJUN_PLEASURE_CHORE_TIERS);
    kanraku += favorPleasureBonus(c.favor);
    if (kanraku < 0) kanraku = 0; // ERB 63
    return { [SOURCE_ID.歓楽]: kanraku };
  },

  body: (c) => {
    const grant = (slot: { state: { EXP: Record<number, number> } }, n: number) => {
      slot.state.EXP[EXP_ID.学習経験] = (slot.state.EXP[EXP_ID.学習経験] ?? 0) + n;
    };

    // ERB 140: master always gains 1 (even studying alone).
    grant(c.master, 1);
    if (hasItem(c.ctx.state, ITEM_ID.字典) && c.ctx.rng.int(2) === 0) grant(c.master, 1);
    if (hasItem(c.ctx.state, ITEM_ID.作業)) grant(c.master, 1);
    if (allowOriginalEffects(c.next)) {
      if (hasItem(c.ctx.state, ITEM_ID.榉木桌椅) && c.ctx.rng.int(2) === 0) grant(c.master, 1);
      if (c.hasTarget && c.t.state.CFLAG[CFLAG_ID.同行]) c.t.state.CFLAG[CFLAG_ID.同行]! += 60;
    }

    if (studyEngaged(c)) {
      const km = c.mAbl(ABL_ID.教養);
      const kt = c.tAbl(ABL_ID.教養);
      if (allowOriginalEffects(c.next)) {
        setTflag(c.next, TFLAG_ID.情緒上昇抑制, 1);
        setTflag(c.next, TFLAG_ID.信頼度管理, 3 + Number(km > 2) + Number(km > kt));
      }
      if (km > kt) grant(c.t, 2); // ERB 36
      if (km < kt - 2) grant(c.master, 1); // ERB 38
      // ERB 66-67: non-DLC path (DLC deferred → treated inactive).
      grant(c.master, 1);
      grant(c.t, 1);
    }
  },

  afterSettlement: (c) => {
    const before = itemCount(c.ctx.state, ITEM_ID.作業);
    if (before <= 0) return undefined;
    // Some personal kojo clears the homework itself, so only settle the
    // generic MESSAGE_COM412 consumption if it has not already happened.
    if (itemCount(c.next, ITEM_ID.作業) >= before) removeItem(c.next, ITEM_ID.作業, 1);
    return "完成了作业。";
  },

  narration: (c, favorDelta) => {
    if (!studyEngaged(c)) {
      return `%CALLNAME:MASTER%独自一人学习了。`;
    }
    return `%CALLNAME:MASTER%与%CALLNAME:TARGET%一同学习；好感度 ${
      favorDelta >= 0 ? "+" : ""
    }${favorDelta}。`;
  },
};

export const comf412HandlerEntry: HandlerEntry = makeComfHandler(comf412Def);
