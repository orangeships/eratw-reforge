import { cloneGameState, type GameState } from "../../state/game-state.js";
import { itemCount } from "../../state/items.js";
import { advanceTimeTicks } from "../../state/settlement.js";
import { canUsePlayerWardrobe, PLAYER_WARDROBE_ITEMS, restorePlayerOutfit, wearPlayerOutfit } from "../../state/player-wardrobe.js";
import { pickOne, requirePickOne } from "../prompt.js";
import type { HandlerEntry } from "../types.js";

function wardrobePrompt(state: GameState) {
  return pickOne("选择要更换的日常服装。", [
    ...PLAYER_WARDROBE_ITEMS.filter(item => itemCount(state, item.itemId) > 0 && state.playerWardrobe?.selectedItem !== item.itemId)
      .map(item => ({ id: item.itemId, label: `穿上${item.label}` })),
    ...(state.playerWardrobe ? [{ id: "restore", label: "换回原来穿的衣服" }] : []),
    { id: "cancel", label: "取消" },
  ]);
}

function hasWardrobeOptions(state: GameState): boolean {
  return Boolean(state.playerWardrobe || PLAYER_WARDROBE_ITEMS.some(item => itemCount(state, item.itemId) > 0));
}

export const comf429WardrobeHandlerEntry: HandlerEntry = {
  commandNo: 429,
  displayCheck: ctx => ({ shown: hasWardrobeOptions(ctx.state), labelOverride: "更换服装" }),
  execCheck: ctx => canUsePlayerWardrobe(ctx.state) && hasWardrobeOptions(ctx.state)
    ? { ok: true } : { ok: false, reason: { kind: "precondition", message: "需要在自己的房间持有可更换的日常服装。" } },
  prompt: ctx => wardrobePrompt(ctx.state),
  handler: ctx => {
    const next = cloneGameState(ctx.state);
    const answer = requirePickOne(wardrobePrompt(next), ctx.promptAnswer);
    const selected = PLAYER_WARDROBE_ITEMS.find(item => item.itemId === answer);
    const changed = answer === "restore" ? restorePlayerOutfit(next) : Boolean(selected && wearPlayerOutfit(next, selected.itemId));
    if (!changed) return { state: next, events: [], outcome: "noop" };
    const clockEvents = advanceTimeTicks(next, 5).map(event => ({ ...event, timestamp: ctx.now() }));
    return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: selected ? `穿上了${selected.label}。` : "换回了原来穿的衣服。" }, ...clockEvents], outcome: "ok", kojoHandled: true };
  },
};
