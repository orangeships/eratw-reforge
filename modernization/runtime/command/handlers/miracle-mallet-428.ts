/** COMF428 小槌を使う. The lender is fixed, independent of the selected NPC. */
import type { CommandContext, HandlerEntry } from "../types.js";
import { pickOne, requirePickOne, type PromptOption } from "../prompt.js";
import { cloneGameState, type GameState } from "../../state/game-state.js";
import { advanceTimeTicks, CFLAG_ID, FLAG_ID, TALENT_ID } from "../../state/settlement.js";
import { atPlayerBase } from "../../world/location-predicates.js";
import { CAGE, leaveCage, LIVING_ROOM, MALLET, SHINMYOUMARU } from "../../world/miracle-mallet.js";

function playingLender(state: GameState) {
  return state.flagStore[FLAG_ID.扮演] === SHINMYOUMARU;
}

// Upstream offers #6 but its general recharge gate otherwise makes it unreachable.
// Only an active size change can be undone early, never a second wish.
function canUndo(state: GameState) {
  const master = state.master.state;
  return master.CFLAG[CFLAG_ID.小槌] === MALLET.size &&
    Math.abs(master.TALENT[TALENT_ID.体型] ?? 0) > 4;
}

function blocked({ state, target }: CommandContext): string | null {
  const partner = state.charas[SHINMYOUMARU];
  const { CFLAG } = state.master.state;
  if (state.flagStore[FLAG_ID.時間停止]) return "时间停止中不能使用万宝槌。";
  if (CFLAG[CFLAG_ID.诶嘿嘿] === 2 || state.charas[target]?.state.CFLAG[CFLAG_ID.诶嘿嘿] === 2)
    return "现在不能使用万宝槌。";
  if (partner?.state.CFLAG[CFLAG_ID.睡眠]) return "针妙丸还在睡觉。";
  if (!playingLender(state)) {
    const here = state.master.location;
    const nearCage = partner?.location === CAGE && (here === LIVING_ROOM || here === "神社:走廊")
      && atPlayerBase(state, 0);
    if (!partner || !here || (here !== partner.location && !nearCage)) return "针妙丸不在附近。";
  }
  if (CFLAG[CFLAG_ID.小槌] === MALLET.partner) return "针妙丸尚未恢复原来的大小。";
  if (canUndo(state)) return state.master.location === CAGE ? "请先离开虫笼再恢复体型。" : null;
  if ((CFLAG[CFLAG_ID.魔力回収] ?? 0) > 0) return "万宝槌正在回收魔力。";
  return null;
}

function wishMenu(state: GameState) {
  const partner = state.charas[SHINMYOUMARU];
  const { TALENT } = state.master.state;
  const size = TALENT[TALENT_ID.体型] ?? 0;
  const options: PromptOption[] = [];
  if (canUndo(state)) {
    options.push({ id: 6, label: "变回原来的大小", detail: "立即复原，魔力回收需三天" });
  } else {
    if (partner && partner.location !== CAGE && partner.state.TALENT[TALENT_ID.体型]) {
      options.push({ id: 2, label: "让针妙丸变成普通大小", detail: "次晨恢复" });
    }
    if (((TALENT[TALENT_ID.性別] ?? 0) & 2) !== 0) {
      options.push({ id: 3, label: "改变下身大小", detail: "魔力回收需六天，次晨开始反噬" },
        { id: 4, label: "获得双枪", detail: "魔力回收需六天，反噬期间每天消耗精力" });
    }
    if (size >= -4) options.push({ id: 5, label: "变成小人", detail: "可进入虫笼，次晨复原，魔力回收需三天" });
    if (size <= 4 && state.master.location !== CAGE)
      options.push({ id: 7, label: "变成巨人", detail: "次晨复原，魔力回收需三天" });
  }
  options.push({ id: 100, label: "返回" });
  return pickOne((playingLender(state) ? "" : "针妙丸「请合理使用哦」\n") + "要许什么愿呢？", options);
}

export const miracleMallet428: HandlerEntry = {
  commandNo: 428,
  gateStatus: "complete",
  execCheck(ctx) {
    const message = blocked(ctx);
    return message ? { ok: false, reason: { kind: "precondition", message } } : { ok: true };
  },
  displayCheck: ({ state }) => ({
    shown: true, labelOverride: canUndo(state) ? "万宝槌·复原" : "使用万宝槌",
  }),
  prompt: ctx => blocked(ctx) ? null : wishMenu(ctx.state),
  handler(ctx) {
    const next = cloneGameState(ctx.state);
    const choice = blocked(ctx) ? null : requirePickOne(wishMenu(next), ctx.promptAnswer);
    if (choice === null || choice === 100) {
      return { state: next, outcome: "noop", events: choice === 100 && !playingLender(next)
        ? [{ kind: "NARRATION", timestamp: ctx.now(), text: "针妙丸「真是明智的选择呢」" }] : [] };
    }
    const { TALENT, CFLAG } = next.master.state;
    const partner = next.charas[SHINMYOUMARU];
    let message: string;
    switch (choice) {
      case 2: {
        if (!partner) return { state: next, outcome: "noop", events: [] };
        partner.state.CFLAG[CFLAG_ID.変異前的形状] = partner.state.TALENT[TALENT_ID.体型]!;
        partner.state.TALENT[TALENT_ID.体型] = 0;
        CFLAG[CFLAG_ID.小槌] = MALLET.partner;
        message = "针妙丸变成了普通大小。";
        break;
      }
      case 3:
      case 4:
        CFLAG[CFLAG_ID.変異前的形状] = TALENT[TALENT_ID.形状] ?? 0;
        CFLAG[CFLAG_ID.小槌] = choice === 3 ? MALLET.shape : MALLET.twin;
        CFLAG[CFLAG_ID.魔力回収] = 6;
        if (choice === 3) TALENT[TALENT_ID.形状] = 10;
        else TALENT[TALENT_ID.双槍] = 1;
        message = "身体如愿发生了变化。万宝槌会在明早开始回收魔力。";
        break;
      case 5:
      case 7:
        next.flagStore[FLAG_ID.原本体格] = TALENT[TALENT_ID.体型] ?? 0;
        TALENT[TALENT_ID.体型] = choice === 5 ? -5 : 5;
        CFLAG[CFLAG_ID.小槌] = MALLET.size;
        CFLAG[CFLAG_ID.魔力回収] = 3;
        message = choice === 5 ? "你的身体眼看着就缩小了。" : "你的身体变大了。";
        break;
      case 6:
        TALENT[TALENT_ID.体型] = next.flagStore[FLAG_ID.原本体格] ?? 0;
        leaveCage(next);
        CFLAG[CFLAG_ID.小槌] = MALLET.restored;
        CFLAG[CFLAG_ID.魔力回収] = 3;
        message = "你的身体变回了原样。";
        break;
      default:
        return { state: next, outcome: "noop", events: [] };
    }
    advanceTimeTicks(next, 5);
    return { state: next, outcome: "ok", events: [
      { kind: "NARRATION", timestamp: ctx.now(), text: "许完愿后一挥动万宝槌，" + message },
    ] };
  },
};
