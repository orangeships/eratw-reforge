/**
 * Phase 7.5 (§3E) — `sekuhara.ts`: the セクハラコマンド shared skeleton.
 *
 * `COMF310 尻を撫でる` is the **root exemplar** of the entire セクハラ族
 * (317 胸を揉む / 318 耳を舐める / 332 キスするetc. are 換皮 of the same
 * skeleton). Per the family-exemplar strategy (`phase-7-status.md`), the
 * genuinely-shared sub-formulas live here as hand-verified primitives so
 * the sibling ports reuse them instead of re-deriving:
 *
 *   - {@link getSuccessRate} — `@GET_SUCCESS_RATE` (`COMMON_J.ERB:1`), the
 *     non-DLC core. Drives the failure threshold `MIN(109, 90 + rate/5)`.
 *   - {@link kojoForcedFailure} — `@KOJO_FORCED_FAILURE` CASE 0 (the only
 *     arm our resolver can reach: `TFLAG:192` is never passed, so the
 *     force-fail/force-success CASEELSE is dead). Maps the roll to the
 *     `TFLAG:193` success tier (1=失敗 / 2=成功 / 3=大成功).
 *   - {@link hitoke} — `@HITOKE` (`押し倒され.ERB:566`), the bystander
 *     check that doubles 露出/反感 SOURCE when someone else is around.
 *   - {@link applySekuharaTier} — the `TFLAG:193` ×table (310 lines
 *     85-107) every セクハラ command applies to its SOURCE set.
 *
 * **DEFERRED (documented, off-by-default in the trial slice):**
 *   - `MAGIC_DLC_大成功相关` 重做 branch (GET_SUCCESS_RATE line 8) — DLC.
 *   - `TFLAG:192` force arms (CASE 1/-1/-2) — resolver doesn't pass it; we
 *     always take CASE 0. `TFLAG:193 == -2 → RETURN -1` therefore never
 *     fires (it's the CASE -1 force-terminate artifact).
 *   - `TFLAG:102` 先制 (310 line 65 `MAX(TFLAG:193,2)`) — not passed → 0.
 *   - HITOKE's 公共の場 (ROOMDATA) / `CAN_SEE` / `nChildrenAwake` arms —
 *     need room-adjacency + room-data we don't import. Only the 同室
 *     multi-target arm (`FINDELEMENT(TARGET,0)-1 > 1`) is modeled: true
 *     when ≥2 NPCs are co-present with master. In the single-char trial
 *     (霊夢 alone) HITOKE is therefore false — correct.
 */

import type { CharaSlot, GameState } from "./game-state.js";
import { getTflag, TFLAG_ID } from "./tflag.js";
import { allowOriginalEffects } from "./original-effects.js";
import { incompatiblePreference } from "./original-bond.js";
import { relationOf } from "../world/relation.js";
import {
  ABL_ID,
  CFLAG_ID,
  PALAM_ID,
  TALENT_ID,
  palamLevel,
  times,
} from "./settlement.js";
import { selectPresentCharas } from "../scene/presence.js";

const abl = (s: CharaSlot, id: number) => s.state.ABL[id] ?? 0;
const cflag = (s: CharaSlot, id: number) => s.state.CFLAG[id] ?? 0;
const talent = (s: CharaSlot, id: number) => s.state.TALENT[id] ?? 0;
const palam = (s: CharaSlot, id: number) => s.state.PALAM[id] ?? 0;

/**
 * `@GET_SUCCESS_RATE(CHARA)` non-DLC core (`COMMON_J.ERB:1-89`), with
 * `CHARA` defaulting to the target. Returns the success-rate used by the
 * セクハラ outcome roll (`LOCAL:1 = MIN(109, 90 + rate/5)`).
 *
 * An explicit offline state supplies the full COMMON_J modifiers. Callers
 * without a session, and AI sessions, retain the previous calculation.
 */
export function getSuccessRate(t: CharaSlot, master: CharaSlot, state?: GameState): number {
  const original = state && allowOriginalEffects(state);
  let local = 0;
  // 親密 (line 11).
  local += Math.min(abl(t, ABL_ID.親密), 10) * 5;
  // 恭順 PALAM level (line 13).
  local += palamLevel(palam(t, PALAM_ID.恭順), 5) * 3;
  if (original) local -= talent(t, TALENT_ID.態度) * 5;
  // 胆量 (line 18).
  if (talent(t, TALENT_ID.胆量) > 0) local -= 5;
  // 自尊心 (lines 22-26).
  if (talent(t, TALENT_ID.自尊心) > 0) local -= 15;
  else if (talent(t, TALENT_ID.自尊心) < 0) local += 5;
  if (original && talent(t, TALENT_ID.目立ちたがり)) local += 2;
  // 自己愛 (line 31) — 圧抑.
  if (talent(t, TALENT_ID.自己愛) < 0) local -= 10;
  // 抵抗 (line 34).
  if (talent(t, TALENT_ID.抵抗)) local -= 10;
  if (original && talent(t, TALENT_ID.容易高潮)) local += 10;
  if (original && incompatiblePreference(t, master)) local -= 7;
  // 心情 (line 43).
  local += talent(t, TALENT_ID.心情) * 15;
  if (original) {
    for (const id of [TALENT_ID.魅惑, TALENT_ID.謎之魅力, TALENT_ID.魅力]) {
      if (talent(master, id)) local += 6;
    }
    const relation = relationOf(t.charaNum, master.charaNum);
    if (relation > 0) local += relation < 30 ? -10 : relation < 70 ? -6 : relation < 100 ? -3
      : relation < 130 ? 3 : relation < 170 ? 6 : 10;
  }
  // 好感度 (line 72).
  local += Math.min(Math.trunc(cflag(t, CFLAG_ID.好感度) / 200), 50);
  // 信頼度 (line 74).
  local += Math.min(Math.trunc(cflag(t, CFLAG_ID.信頼度) / 20), 50);
  if (talent(t, TALENT_ID.思慕) || (original && talent(t, TALENT_ID.愛欲))) local += 20;
  // 恋慕 (line 80).
  if (talent(t, TALENT_ID.恋慕)) local += 40;
  // 地位差 (line 82): (CFLAG:MASTER:310 - CFLAG:CHARA:310) / 500.
  local += Math.trunc(
    (cflag(master, CFLAG_ID.地位) - cflag(t, CFLAG_ID.地位)) / 500,
  );
  if (original) local += getTflag(state, TFLAG_ID.幸運補正) * 20;
  if (local < 0) local = 0;
  return local;
}

/**
 * `@KOJO_FORCED_FAILURE(roll, failThreshold)` CASE 0 (`COMF310.ERB:156`).
 * The resolver never passes `TFLAG:192`, so the force-fail CASEELSE is
 * unreachable; this is the only live arm. Returns the `TFLAG:193` tier:
 *
 *   roll <= 9            → 3 (大成功)
 *   roll >= failThreshold → 1 (失敗)
 *   else                 → 2 (成功)
 */
export function kojoForcedFailure(
  roll: number,
  failThreshold: number,
): 1 | 2 | 3 {
  if (roll <= 9) return 3;
  if (roll >= failThreshold) return 1;
  return 2;
}

/**
 * `@HITOKE(1)` (`押し倒され.ERB:566`) — bystander-present check. Models
 * only the 同室 multi-target arm (`FINDELEMENT(TARGET,0)-1 > 1`): true
 * when ≥2 NPCs are co-located with master. The 公共の場 (ROOMDATA) /
 * `CAN_SEE` / `nChildrenAwake` arms defer (no room data imported); in the
 * single-char trial HITOKE is therefore false, which is correct.
 */
export function hitoke(state: GameState): boolean {
  const present = selectPresentCharas(state, state.master.location);
  // present[0] is master; the rest are co-located NPCs.
  return present.length - 1 >= 2;
}

/**
 * The `TFLAG:193` ×table every セクハラ command applies to its SOURCE
 * set (`COMF310.ERB:85-107`). Mutates `sources` in place via ERA `TIMES`
 * (truncate toward zero). NOTE: tier 2 (成功) leaves 反感 untouched (the
 * ERB has no `TIMES SOURCE:反感` line in that branch); tier 1 and the
 * else(4) branch DO scale 反感.
 *
 *   1 (失敗): 歓楽×.10 / 情愛×.50 / 受動×.50 / 欲情×.50 / 反感×1.50
 *   2 (成功): 歓楽×1.0 / 情愛×1.0 / 受動×1.0 / 欲情×1.0          (反感 unchanged)
 *   3 (大成功): 歓楽×1.5 / 情愛×1.5 / 受動×1.5 / 欲情×1.5
 *   else (4): 歓楽×2.0 / 情愛×2.0 / 受動×2.0 / 欲情×2.0 / 反感×0.75
 *
 * `露出` is NOT tier-scaled (only HITOKE doubles it) — caller applies
 * HITOKE before calling this.
 */
export function applySekuharaTier(
  sources: Record<number, number>,
  tflag193: number,
  ids: { 歓楽: number; 情愛: number; 受動: number; 欲情: number; 反感: number },
): void {
  const scale = (id: number, f: number) => {
    if (sources[id] !== undefined) sources[id] = times(sources[id]!, f);
  };
  if (tflag193 === 1) {
    scale(ids.歓楽, 0.1);
    scale(ids.情愛, 0.5);
    scale(ids.受動, 0.5);
    scale(ids.欲情, 0.5);
    scale(ids.反感, 1.5);
  } else if (tflag193 === 2) {
    scale(ids.歓楽, 1.0);
    scale(ids.情愛, 1.0);
    scale(ids.受動, 1.0);
    scale(ids.欲情, 1.0);
  } else if (tflag193 === 3) {
    scale(ids.歓楽, 1.5);
    scale(ids.情愛, 1.5);
    scale(ids.受動, 1.5);
    scale(ids.欲情, 1.5);
  } else {
    scale(ids.歓楽, 2.0);
    scale(ids.情愛, 2.0);
    scale(ids.受動, 2.0);
    scale(ids.欲情, 2.0);
    scale(ids.反感, 0.75);
  }
}
