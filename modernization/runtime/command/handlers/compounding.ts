/** COM446: non-DLC inventory-producing recipes from RECIPE_DATA. */
import type { CommandContext, HandlerEntry } from "../types.js";
import type { ObservationEvent } from "../../../schemas/types.js";
import type { CharaSlot } from "../../state/game-state.js";
import { cloneGameState } from "../../state/game-state.js";
import { addItem, removeItem, itemCount, hasItem } from "../../state/items.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, SOURCE_ID, TALENT_ID, advanceTimeTicks, getMasterBase, setMasterBase } from "../../state/settlement.js";
import { setTflag, TFLAG_ID } from "../../state/tflag.js";
import { markBrewKnown, BREW_ITEM_ID } from "../../state/brewing.js";
import { COMPOUNDING_RECIPES, COMPOUNDING_PRODUCTS, animalEarRecipeRecipients, compoundingAssistant, compoundingCost, compoundingLock, compoundingMaxBatches, compoundingPower, compoundingSpot, hasCompoundingFaucet, isAnimalEarRecipe } from "../../state/compounding.js";
import { findOption, pickOne, type PromptSpec } from "../prompt.js";
import { applySourceCheck } from "../source-check.js";

function eligibility(ctx: CommandContext): string | undefined {
  const state = ctx.state;
  const spot = compoundingSpot(state);
  if (!spot) return "请在自室或专用调合场所使用。";
  if (spot === 1 && !hasItem(state, 29)) return "需要调合用品一式。";
  if (state.master.state.CFLAG[CFLAG_ID.睡眠] || state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] || state.charas[ctx.target]?.state.CFLAG[CFLAG_ID.诶嘿嘿]) return "现在无法调合。";
  if (getMasterBase(state, BASE_ID.気力) <= 0 || state.flagStore[FLAG_ID.時間停止]) return "气力不足或时间停止中，无法调合。";
  return undefined;
}

function compoundingPrompt(ctx: CommandContext): PromptSpec | null {
  const state = ctx.state;
  const values = ctx.promptAnswer?.kind === "pick_sequence" ? ctx.promptAnswer.values : [];
  if (!values.length) return pickOne("要调合哪种物品？", COMPOUNDING_PRODUCTS.map(product => {
    const lock = compoundingLock(state, product);
    return { id: product.outputId, label: `${product.outputName} Lv${product.rank}`,
      detail: lock ?? "选择配方，查看素材与成功率。", disabled: Boolean(lock) };
  }));
  const recipes = COMPOUNDING_RECIPES.filter(recipe => recipe.outputId === values[0]);
  if (values.length === 1) return pickOne("选择调合配方", recipes.map(recipe => {
    const max = compoundingMaxBatches(state, recipe);
    const ingredients = recipe.ingredients.map(ingredient => `${ingredient.name}×${ingredient.count}（持有 ${itemCount(state, ingredient.id)}）`);
    if (recipe.water) ingredients.push(`水（${state.varWater || hasCompoundingFaucet(state) ? "可用" : "需要先打水"}）`);
    return { id: recipe.id, label: `${recipe.outputName} ×${recipe.outputCount}`, detail: ingredients.join("、"), disabled: max < 1 };
  }));
  const recipe = recipes.find(entry => entry.id === values[1]);
  if (!recipe) return null;
  const max = compoundingMaxBatches(state, recipe);
  if (values.length === 2) return pickOne("调合几份？", Array.from({ length: max }, (_, i) => {
    const batches = i + 1;
    const cost = compoundingCost(state, recipe.rank, batches);
    return { id: batches, label: `${batches} 份（产出 ${batches * recipe.outputCount} 个）`, detail: `${cost.minutes} 分钟 · 体力 ${cost.stamina} · 气力 ${cost.will}` };
  }));
  const batches = Number(values[2]);
  if (!Number.isInteger(batches) || batches < 1 || batches > max) return null;
  const changeEars = isAnimalEarRecipe(recipe.outputId);
  if (changeEars && values.length === 3) {
    return pickOne("调合成功后要给谁使用？", animalEarRecipeRecipients(state, recipe.outputId).map(slot => ({
      id: `recipient:${slot.charaNum}`, label: slot.callName ?? slot.name ?? (slot.charaNum === 0 ? "自己" : `角色${slot.charaNum}`),
    })));
  }
  if (changeEars && recipe.outputId === 77 && values.length === 4) {
    return pickOne("选择动物耳类型", [{ id: 4, label: "猫耳" }, { id: 3, label: "犬耳" }, { id: 2, label: "兔耳" }, { id: 1, label: "兽耳" }]);
  }
  const confirmLength = changeEars ? recipe.outputId === 77 ? 5 : 4 : 3;
  if (values.length !== confirmLength) return null;
  const assistant = compoundingAssistant(state, ctx.target);
  const { total } = compoundingPower(state, assistant);
  const chance = recipe.rank === 1 ? 100 : Math.min(100, Math.max(0, Math.floor(100 * (total + 1) / (recipe.rank * 20))));
  const detail = recipe.ingredients.map(ingredient => `${ingredient.name}×${ingredient.count * batches}`).join("、");
  return pickOne(`${recipe.outputName} ×${recipe.outputCount * batches}，成功率 ${chance}%。失败也会消耗材料。`, [
    { id: "commit", label: "开始调合", detail: detail + (recipe.water ? "、水" : "") },
  ]);
}

function companionSource(slot: CharaSlot, rank: number, success: boolean) {
  const obedience = slot.state.ABL[ABL_ID.従順] ?? 0;
  const intimacy = slot.state.ABL[ABL_ID.親密] ?? 0;
  const tier = obedience <= 1 ? 0 : obedience <= 3 ? 1 : obedience <= 5 ? 2 : obedience <= 8 ? 3 : obedience <= 11 ? 4 : 5;
  const common = success ? [1, 1.25, 1.5, 1.75, 2][rank - 1]! : .5;
  const conquest = success ? [1, 1.15, 1.25, 1.5, 1.75][rank - 1]! : .5;
  return {
    [SOURCE_ID.歓楽]: Math.trunc((200 + [0, 200, 500, 750, 1000, 1600][tier]! + [40, 40, 40, 60, 60, 30][tier]! * obedience) * common),
    [SOURCE_ID.情愛]: 50 + [0, 50, 200, 300, 600, 1000][tier]! + [20, 30, 30, 40, 40, 20][tier]! * intimacy,
    [SOURCE_ID.受動]: Math.trunc((200 + 100 * obedience) * common),
    [SOURCE_ID.征服]: Math.trunc((200 + 100 * (slot.state.ABL[ABL_ID.施虐属性] ?? 0)) * conquest),
    [SOURCE_ID.達成]: success ? [80, 125, 150, 200, 300][rank - 1]! : 0,
  };
}

export const compoundingHandlerEntry: HandlerEntry = {
  commandNo: 446,
  stagedPrompt: true,
  prompt: compoundingPrompt,
  execCheck(ctx) {
    const message = eligibility(ctx);
    return message ? { ok: false, reason: { kind: "precondition", message } } : { ok: true };
  },
  handler(ctx) {
    const next = cloneGameState(ctx.state);
    const values = ctx.promptAnswer?.kind === "pick_sequence" ? ctx.promptAnswer.values : [];
    const valid = values.length >= 4 && values.at(-1) === "commit" && values.every((value, index) => {
      const spec = compoundingPrompt({ ...ctx, promptAnswer: { kind: "pick_sequence", values: values.slice(0, index) } });
      return Boolean(spec && findOption(spec, value));
    });
    const recipe = COMPOUNDING_RECIPES.find(entry => entry.outputId === values[0] && entry.id === values[1]);
    const message = eligibility(ctx);
    if (message || !valid || !recipe) {
      const reason = message ?? "调合选择无效或材料已变化，未进行调合。";
      return { state: next, events: [{ kind: "NARRATION", text: reason, timestamp: ctx.now() }], outcome: "blocked", failReason: { kind: "precondition", message: reason } };
    }
    const batches = Number(values[2]);
    const assistant = compoundingAssistant(next, ctx.target);
    const power = compoundingPower(next, assistant);
    const success = recipe.rank === 1 || power.total >= ctx.rng.int(recipe.rank * 20);
    for (const ingredient of recipe.ingredients) removeItem(next, ingredient.id, ingredient.count * batches);
    if (recipe.water && !hasCompoundingFaucet(next)) next.varWater = "";
    const before = itemCount(next, recipe.outputId);
    let immediateEffect: string | undefined;
    if (success) {
      if (isAnimalEarRecipe(recipe.outputId)) {
        const recipient = animalEarRecipeRecipients(next, recipe.outputId).find(slot => `recipient:${slot.charaNum}` === values[3])!;
        const ears = recipe.outputId === 77 ? Number(values[4]) : 0;
        recipient.state.TALENT[TALENT_ID.動物耳] = ears;
        const name = recipient.callName ?? recipient.name ?? (recipient.charaNum === 0 ? "自己" : `角色${recipient.charaNum}`);
        immediateEffect = `${name}${ears ? `长出了${["", "兽耳", "兔耳", "犬耳", "猫耳"][ears]}。` : "恢复了原本的耳朵。"}`;
      } else {
        addItem(next, recipe.outputId, recipe.outputCount * batches);
        const drink = Object.keys(BREW_ITEM_ID).find(name => BREW_ITEM_ID[name] === recipe.outputId);
        if (drink) markBrewKnown(next, drink);
      }
    }
    const gained = itemCount(next, recipe.outputId) - before;
    const exp = (success ? [1, 1, 2, 2, 3] : [2, 2, 3, 5, 10])[recipe.rank - 1]! * batches;
    const masterExp = next.master.state.EXP;
    masterExp[EXP_ID.調合経験] = (masterExp[EXP_ID.調合経験] ?? 0) + exp + (hasItem(next, 109) ? Math.max(1, ctx.rng.int(batches)) : 0);
    const cost = compoundingCost(next, recipe.rank, batches);
    advanceTimeTicks(next, cost.minutes);
    setMasterBase(next, BASE_ID.体力, getMasterBase(next, BASE_ID.体力) - cost.stamina);
    setMasterBase(next, BASE_ID.気力, getMasterBase(next, BASE_ID.気力) - cost.will);
    setTflag(next, TFLAG_ID.SELECTCOM的分岐, success ? recipe.outputId : 0);
    setTflag(next, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, success ? recipe.outputCount * batches : 0);
    const consumed = recipe.ingredients.map(ingredient => `${ingredient.name}×${ingredient.count * batches}`).join("、");
    const events: ObservationEvent[] = [{ kind: "NARRATION", timestamp: ctx.now(), text: success
      ? immediateEffect ? `调合成功！${recipe.outputName}立即使用，${immediateEffect}` : `调合成功！获得${recipe.outputName} ${gained} 个（${before}→${before + gained}）。`
      : "调合失败了……" }, { kind: "NARRATION", timestamp: ctx.now(), text: `消耗素材：${consumed}${recipe.water ? "、水" : ""}。调合经验 +${exp}。` }];
    if (assistant) {
      const expStore = assistant.state.EXP;
      expStore[EXP_ID.調合経験] = (expStore[EXP_ID.調合経験] ?? 0) + exp + (power.master >= power.helper ? 1 : 0);
      if (power.master < power.helper) masterExp[EXP_ID.調合経験]++;
      events.push(...applySourceCheck(next, assistant.charaNum, companionSource(assistant, recipe.rank, success), 0).events);
    }
    return { state: next, events, outcome: "ok" };
  },
};
