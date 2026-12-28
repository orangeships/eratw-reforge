import type { ObservationEvent } from "../../schemas/types.js";
import { applyKojoEffectsInPlace } from "../kojo/effects.js";
import type { KojoResolution } from "../kojo/types.js";
import { clearDish, eatMeal, isHungryFor, reviewDish, setDish } from "../state/dish.js";
import { cloneGameState, type Dish, type GameState } from "../state/game-state.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { ABL_ID, BASE_ID, CFLAG_ID, TCVAR_ID } from "../state/settlement.js";
import { beginTurnContext, setTflag, TFLAG_ID } from "../state/tflag.js";
import { pickOne, type PromptSpec } from "./prompt.js";
import { createRng } from "./rng.js";
import type { CommandContext } from "./types.js";

export type DishEncounterPlan =
  | { kind: "none" }
  | { kind: "hide"; cost: number }
  | { kind: "notice"; reply?: KojoResolution; seed: number };
type Replay = { kind: "invalid" } | { kind: "prompt"; spec: PromptSpec } | { kind: "done"; plan: DishEncounterPlan };

/**
 * ボッシュート.ERB:8–54 tests COM_TAGS_CHECK positively. Only 413 and
 * 484 set this bit in 4980. In 413 any eligible same-room target already
 * assisted with the dish and is excluded by DISH_ASSI. Keep this in 484's
 * staged picker, where both the TSP choice and authored EVENT 14 questions
 * can be answered before spending anything. No thermal-jar DLC assumed.
 */
export function replayDishEncounter(
  ctx: CommandContext, dish: Dish, score: number, liar: boolean,
  seed: number, answers: readonly (string | number)[],
): Replay {
  const { state, target, dialogueRouter: router } = ctx;
  const slot = state.charas[target];
  const invalid = { kind: "invalid" } as const;
  const skip = (): Replay => answers.length ? invalid : { kind: "done", plan: { kind: "none" } };
  if (ctx.commandNo !== 484 || !slot || dish.assi === target || slot.state.CFLAG[CFLAG_ID.同行]
      || slot.state.CFLAG[CFLAG_ID.延迟] || createRng(seed).int(5)) return skip();

  const preview = cloneGameState(beginTurnContext(state, 484));
  preview.time.tickValue += 60;
  if (!isHungryFor(preview, target, dish.type === "甜点")) return skip();
  setDish(preview, dish);
  setTflag(preview, TFLAG_ID.SELECTCOM的分岐, score);
  setTflag(preview, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, Number(liar));
  const offline = allowOriginalEffects(state);
  const power = ABL_ID.戦闘能力;
  const difference = (state.master.state.ABL[power] ?? 0) - (slot.state.ABL[power] ?? 0);
  const cost = difference === 0 ? 100 : 50;
  const name = slot.callName ?? slot.name ?? "同伴";
  let cursor = 0;
  if (offline && difference >= 0 && (state.master.state.BASE[BASE_ID.TSP] ?? 0) > cost) {
    const protect = answers[cursor++];
    if (protect === undefined) return { kind: "prompt", spec: pickOne(
      `${name}盯上了${dish.name}。要停止时间把它藏起来吗？`,
      [{ id: "hide", label: "藏起来", detail: `消耗 ${cost} TSP` }, { id: "show", label: "不藏" }],
    ) };
    if (protect === "hide") return answers.length === cursor ? { kind: "done", plan: { kind: "hide", cost } } : invalid;
    if (protect !== "show") return invalid;
  }

  const args = [-1, -1];
  const kojoSeed = seed + 1;
  const reviewSeed = seed + 2;
  const choices: number[] = [];
  if (router?.resolveEventKojoInteractive) {
    // Validate each prefix: the legacy router falls back to option 0 on
    // out-of-range numbers. A stale answer must never make a choice.
    for (;;) {
      const reply = router.resolveEventKojoInteractive(target, 14, preview, createRng(kojoSeed), args, choices);
      if (!reply.pending) return answers.length !== cursor ? invalid
        : { kind: "done", plan: { kind: "notice", reply, seed: reviewSeed } };
      const options = reply.pending.options;
      if (!options.length || choices.length >= 32) return invalid;
      const next = answers[cursor++];
      if (next === undefined) {
        const text = reply.lines.map(line => line.text).join("\n") || `${name}看到了你带的${dish.name}。`;
        return { kind: "prompt", spec: pickOne(text, options.map(({ label }, index) => ({ id: "reply-" + index, label }))) };
      }
      const index = options.findIndex((_, i) => next === "reply-" + i);
      if (index === -1) return invalid;
      choices.push(index);
    }
  }
  if (cursor !== answers.length) return invalid;
  const reply = router?.resolveEventKojoDetailed?.(target, 14, preview, createRng(kojoSeed), args);
  return { kind: "done", plan: { kind: "notice", reply, seed: reviewSeed } };
}

/** Commit once on the command's owned state, after all choices. */
export function settleDishEncounter(state: GameState, ctx: CommandContext, plan: DishEncounterPlan): ObservationEvent[] {
  if (plan.kind === "none") return [];
  const offline = allowOriginalEffects(state);
  const events: ObservationEvent[] = [];
  const narrate = (text: string) => events.push({ kind: "NARRATION", text, timestamp: ctx.now() });
  if (plan.kind === "hide") {
    if (offline && state.dish && (state.master.state.BASE[BASE_ID.TSP] ?? 0) > plan.cost) {
      state.master.state.BASE[BASE_ID.TSP]! -= plan.cost;
      narrate("你停下时间把料理藏好，等危机过去才取了出来。");
    }
    return events;
  }
  const slot = state.charas[ctx.target];
  const reply = plan.reply;
  if (!slot || reply?.status === "unsupported") return events;
  const name = slot.callName ?? slot.name ?? "同伴";
  if (offline && state.dish) narrate(`${name}看到了你带的${state.dish.name}。`);
  if (reply?.status === "resolved") {
    applyKojoEffectsInPlace(state, reply.effects);
    for (const line of reply.lines) {
      events.push({ kind: "DIALOGUE_LINE", origin: "minigame", charaNum: ctx.target, timestamp: ctx.now(), ...line });
    }
  }
  if (!offline || !state.dish || slot.state.TCVAR[TCVAR_ID.盗み食い抑制]) return events;
  const rng = createRng(plan.seed);
  const rating = slot.state.TCVAR[TCVAR_ID.料理評価値] || reviewDish(state, ctx.target, rng);
  if (rating < 500) {
    narrate(`${name}闻了闻，似乎不合口味，又放下了。`);
  } else {
    narrate(`${name}吃掉了${state.dish.name}。`);
    eatMeal(state, ctx.target, rng);
    clearDish(state);
  }
  return events;
}
