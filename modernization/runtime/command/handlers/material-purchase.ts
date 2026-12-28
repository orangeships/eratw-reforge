/** COM365 — purchase gathered materials from CSV-authorized characters. */
import type { CommandContext, HandlerEntry } from "../types.js";
import { cloneGameState, type GameState } from "../../state/game-state.js";
import { CFLAG_ID, EXP_ID, SOURCE_ID, TALENT_ID, TCVAR_ID, advanceTimeTicks } from "../../state/settlement.js";
import { getTflag, setTflag, TFLAG_ID } from "../../state/tflag.js";
import { drawGatheringMaterial, gatheringItemsForSpot } from "../../state/gathering.js";
import { addItem, itemCount } from "../../state/items.js";
import { pay, canAfford } from "../../state/money.js";
import { pickOne, requirePickOne } from "../prompt.js";
import { applySourceCheck } from "../source-check.js";
import type { ObservationEvent } from "../../../schemas/types.js";

export const MATERIAL_PRICE = 3000;

/** In a legacy save, the five authored sellers may predate the CSV CFLAG. */
const DEFAULT_MATERIAL_SPOTS: Readonly<Record<number, number>> = { 11: 63, 75: 3, 84: 66, 93: 31, 100: 14 };

export function materialSellerSpot(state: Readonly<GameState>, target: number): number {
  const slot = state.charas[target];
  return slot ? slot.state.CFLAG[CFLAG_ID.素材販売] ?? DEFAULT_MATERIAL_SPOTS[target] ?? 0 : 0;
}

export function materialSellersForItem(state: Readonly<GameState>, itemId: number): string[] {
  return Object.values(state.charas).filter(slot => gatheringItemsForSpot(materialSellerSpot(state, slot.charaNum)).some(item => item.id === itemId))
    .map(slot => slot.callName ?? `角色${slot.charaNum}`);
}

function eligibility(ctx: CommandContext): string | undefined {
  const slot = ctx.state.charas[ctx.target];
  const spot = materialSellerSpot(ctx.state, ctx.target);
  if (!slot || slot.location !== ctx.state.master.location || !gatheringItemsForSpot(spot).length) return "对方目前无法出售素材。";
  if (slot.state.CFLAG[CFLAG_ID.睡眠] || slot.state.CFLAG[CFLAG_ID.陪睡中] || slot.state.CFLAG[CFLAG_ID.衰弱] || slot.state.TCVAR[TCVAR_ID.泥酔]) return "对方现在不能出售素材。";
  if (slot.state.TCVAR[TCVAR_ID.素材購入済み]) return "今天已向这位角色购买过素材。";
  return undefined;
}

function purchasePrompt(ctx: CommandContext) {
  const seller = ctx.state.charas[ctx.target];
  return pickOne(`向${seller?.callName ?? "对方"}购买采集素材？采集等级与住宅所在采集区域会影响结果。`, [
    { id: "buy", label: "购买（¥3,000）", detail: "如果没有找到素材则不扣钱。", disabled: !canAfford(ctx.state, MATERIAL_PRICE) },
    { id: "cancel", label: "不买" },
  ]);
}

export const materialPurchaseHandlerEntry: HandlerEntry = {
  commandNo: 365,
  prompt: purchasePrompt,
  execCheck(ctx) {
    const message = eligibility(ctx);
    return message ? { ok: false, reason: { kind: "precondition", message } } : { ok: true };
  },
  handler(ctx) {
    const next = cloneGameState(ctx.state);
    const reason = eligibility(ctx);
    if (reason) return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: reason }], outcome: "blocked", failReason: { kind: "precondition", message: reason } };
    const answer = requirePickOne(purchasePrompt(ctx), ctx.promptAnswer);
    if (answer !== "buy") return { state: next, events: [], outcome: "noop" };
    const seller = next.charas[ctx.target]!;
    const spot = materialSellerSpot(next, ctx.target);
    const talents = seller.state.TALENT;
    const power = 20 + (talents[TALENT_ID.採集Lv] ?? 0) * 20 + getTflag(next, TFLAG_ID.幸運補正) * 15 +
      (talents[TALENT_ID.思慕] ? 5 : 0) + (talents[TALENT_ID.恋慕] ? 15 : 0);
    seller.state.TCVAR[TCVAR_ID.素材購入済み] = 1;
    let obtained = false;
    const events: ObservationEvent[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = drawGatheringMaterial(next, ctx.rng, spot, power);
      seller.state.EXP[EXP_ID.採集経験] = (seller.state.EXP[EXP_ID.採集経験] ?? 0) + (result.id ? 1 : 3);
      if (!result.id) continue;
      const before = itemCount(next, result.id);
      addItem(next, result.id, result.qty);
      const gained = itemCount(next, result.id) - before;
      obtained ||= gained > 0;
      events.push({ kind: "NARRATION", timestamp: ctx.now(), text: `获得${result.name} ${gained} 个（${before}→${before + gained}）。`, surface: "gather", tone: "auspicious" });
    }
    if (obtained) {
      pay(next, MATERIAL_PRICE);
      events.push({ kind: "NARRATION", timestamp: ctx.now(), text: "以 ¥3,000 收购了素材。" });
    } else {
      seller.state.EXP[EXP_ID.採集経験]++;
      setTflag(next, TFLAG_ID.SELECTCOM的分岐, -1);
      events.push({ kind: "NARRATION", timestamp: ctx.now(), text: "今天似乎什么都没找到，没有扣除费用。" });
    }
    events.push(...applySourceCheck(next, ctx.target, { [SOURCE_ID.歓楽]: 500, [SOURCE_ID.達成]: 150 }).events);
    events.push(...advanceTimeTicks(next, 5).map(event => ({ ...event, timestamp: ctx.now() })));
    return { state: next, events, outcome: "ok" };
  },
};
