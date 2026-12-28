import type { CharaSlot, GameState } from "./game-state.js";
import { allowOriginalEffects } from "./original-effects.js";
import { TCVAR_ID } from "./settlement-ids.js";

// ---------------------------------------------------------------------------
// BASE recovery
// ---------------------------------------------------------------------------

/**
 * `RECOVER_PERMIL(chara, ‰, stat)` — restore `BASE[statId]` by
 * `trunc(MAXBASE[statId] * permille / 1000)`, capped at `MAXBASE[statId]`.
 * Mirrors eraTW's permille recovery (e.g. `COMF403 休憩` / `417 昼寝`'s
 * `回復率/1000 * MAXBASE`).
 *
 * If the stat's cap is unset/≤0 ("no max known"), this **no-ops** — it must
 * never use a 0 cap to zero a positive current value (the additive-slot
 * default-value rule applies to BASE current, but MAXBASE is a ceiling).
 */
export function recoverPermil(
  slot: CharaSlot,
  statId: number,
  permille: number,
): void {
  const max = slot.state.MAXBASE[statId] ?? 0;
  if (max <= 0) return;
  const cur = slot.state.BASE[statId] ?? 0;
  const amount = Math.trunc((max * permille) / 1000);
  slot.state.BASE[statId] = Math.min(max, cur + amount);
}

/**
 * `RECOVER(chara, amount, stat)` — flat restore of `BASE[statId]` by `amount`,
 * capped at `MAXBASE[statId]`. Mirrors eraTW's flat `RECOVER` (used by the
 * alcohol EFFECT arms, e.g. 甜酒 `RECOVER(MASTER, 50, "体力", "甜酒")`).
 *
 * If the stat's cap is unset/≤0 ("no max known"), this **no-ops** — same
 * ceiling rule as `recoverPermil` (never use a 0 cap to clamp a positive
 * current value down).
 */
export function recoverBase(
  slot: CharaSlot,
  statId: number,
  amount: number,
): void {
  const max = slot.state.MAXBASE[statId] ?? 0;
  if (max <= 0) return;
  const cur = slot.state.BASE[statId] ?? 0;
  slot.state.BASE[statId] = Math.min(max, cur + amount);
}

/** RESET_DISH (COOKING_UI.ERB:528) clears this even on expiry. */
export function resetDishTheftPrevention(state: GameState): void {
  for (const slot of [state.master, ...Object.values(state.charas)]) {
    delete slot.state.TCVAR[TCVAR_ID.盗み食い抑制];
  }
}

/**
 * TCVAR effect-timer slots decremented by the clock, era minute units
 * (AutoConst_TCVAR: 媚薬140=180min / 利尿剤141=60min / 強制排卵152=180min /
 * 糖138=20min — 原版 WorldScheduler 每 turn -1).
 */
const EFFECT_TIMER_TCVARS = [
  TCVAR_ID.媚薬,
  TCVAR_ID.利尿剤,
  TCVAR_ID.強制排卵,
  TCVAR_ID.糖,
];

/**
 * Decrement every chara's effect-timer TCVAR slots by `minutes` (floor 0).
 * Mirrors the upstream per-turn timer decrement; wired into `advanceClock`
 * so 媚薬/利尿剤/強制排卵/糖 效果自然消退.
 */
export function decrementEffectTimers(state: GameState, minutes: number): void {
  if (minutes <= 0) return;
  for (const slot of [state.master, ...Object.values(state.charas)]) {
    // MOVEMENT_SUB.ERB:26–32. Compare before decrementing. A conversation
    // that crossed 100 stays on cooldown until the counter reaches zero.
    if (slot !== state.master && allowOriginalEffects(state)) {
      const markers = slot.state.TCVAR;
      const current = markers[TCVAR_ID.会話累計] ?? 0;
      if (current > 0 || markers[TCVAR_ID.会話不能]) {
        // Old and AI saves accumulated 301 without conversion. At most 100
        // before an eligible talk plus its largest increase (75 + 50).
        const legacy = current > 225 && !markers[TCVAR_ID.会話不能];
        const remaining = Math.max(0, (legacy ? 225 : current) - minutes);
        markers[TCVAR_ID.会話累計] = remaining;
        if (!remaining) markers[TCVAR_ID.会話不能] = 0;
        else if (current > 100) markers[TCVAR_ID.会話不能] = 1;
      }
    }
    for (const id of EFFECT_TIMER_TCVARS) {
      const cur = slot.state.TCVAR[id] ?? 0;
      if (cur > 0) slot.state.TCVAR[id] = Math.max(0, cur - minutes);
    }
  }
}
