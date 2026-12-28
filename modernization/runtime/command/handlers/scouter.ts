import type { CharaSlot, GameState } from "../../state/game-state.js";
import { cloneGameState } from "../../state/game-state.js";
import { hasItem, ITEM_ID } from "../../state/items.js";
import { BASE_ID, advanceTimeTicks } from "../../state/settlement.js";
import { pickOne, requirePickOne } from "../prompt.js";
import type { ExecCheck, HandlerEntry } from "../types.js";
import { CSV_CAPS, modifiers, RATINGS, TIERS } from "../../state/scouter.generated.js";
import { setTflag, TFLAG_ID } from "../../state/tflag.js";

/** COMF481 EVALUATE_GIRLPOWER. ERA truncates at each division, before multiplication. */
function measure(slot: CharaSlot): string[] {
  const { ABL, TALENT, MAXBASE } = slot.state;
  const base = CSV_CAPS[slot.charaNum];
  const ability = (id: number) => ABL[id] ?? 0;
  const talent = (id: number) => TALENT[id] ?? 0;
  const body: string[] = [], traits: string[] = [];
  let total = 10000;
  for (const [key, id, weight, tiers, sensitive, label] of RATINGS) {
    const stamina = key === "体力";
    const level = id === null ? MAXBASE[stamina ? BASE_ID.体力 : BASE_ID.気力] ?? 0 : ability(id);
    const initial = id === null ? base?.[stamina ? 0 : 1] ?? level : 0;
    let points = (level - initial) * weight;
    const tier = TIERS[tiers]!.find(([threshold]) => level >= threshold);
    if (tier) points = Math.trunc(points / 10) * tier[1] + tier[2];
    if (points <= 0) continue;
    if (sensitive !== null && talent(sensitive) === 1) points = Math.trunc(points / 10) * 15;
    total += points;
    body.push(`${label} ${id === null ? "" : "Lv"}${level} ＋${points}`);
  }
  modifiers(slot.charaNum, talent, ability, (divisor, factor, label) => {
    total = Math.trunc(total / divisor) * factor;
    traits.push(`${label} ×${factor / divisor}`);
  });
  const name = slot.callName ?? slot.name ?? (slot.charaNum === 0 ? "自己" : `角色${slot.charaNum}`);
  const pages: string[] = [];
  for (const [title, entries] of [["身体评价", body], ["素质评价", traits]] as const) {
    for (let i = 0; i < entries.length; i += 4) pages.push(`◇${title}◇\n` + entries.slice(i, i + 4).join("　"));
  }
  if (total > 5000000) pages.push("女子力200万…300万…还在上升吗！？");
  if (total > 10000000) pages.push("女、女子力1000万突破！");
  if (total > 50000000) pages.push("5、5000万突破！？不可能、这是机器故障了吧！");
  pages.push(`${name}的女子力：${total}` + (total >= 100000000 ? "\n轰 隆 隆 ！探测器直接爆炸了！"
    : total < 100000 ? "\n真是杂鱼！" : ""));
  return pages;
}

function candidates(state: GameState): CharaSlot[] {
  return [state.master, ...Object.values(state.charas)].filter(slot =>
    slot.location === state.master.location);
}

function measurementPrompt(state: GameState) {
  return pickOne("要测定谁的女子力呢？", [
    ...candidates(state).map(slot => ({ id: slot.charaNum, label: slot.callName ?? slot.name ?? (slot.charaNum === 0 ? "自己" : `角色${slot.charaNum}`) })),
    { id: "cancel", label: "取消" },
  ]);
}

const checkEligible: ExecCheck = ctx => hasItem(ctx.state, ITEM_ID.测定仪)
  ? { ok: true }
  : { ok: false, reason: { kind: "precondition", message: "没有测定仪。" } };

export const scouterHandlerEntry: HandlerEntry = {
  commandNo: 481,
  gateStatus: "complete",
  displayCheck: ctx => ({ shown: hasItem(ctx.state, ITEM_ID.测定仪), labelOverride: "女子力测定" }),
  execCheck: checkEligible,
  prompt: ctx => measurementPrompt(ctx.state),
  handler: ctx => {
    const next = cloneGameState(ctx.state);
    const selection = requirePickOne(measurementPrompt(next), ctx.promptAnswer);
    const slot = candidates(next).find(candidate => candidate.charaNum === selection);
    if (!checkEligible(ctx).ok || !slot) return { state: next, events: [], outcome: "noop" };

    const report = measure(slot).map(text => ({ kind: "NARRATION" as const, timestamp: ctx.now(), text }));
    setTflag(next, TFLAG_ID.COMABLE管理, 0);
    const clockEvents = advanceTimeTicks(next, 3).map(event => ({ ...event, timestamp: ctx.now() }));
    return { state: next, events: [...report, ...clockEvents], outcome: "ok" };
  },
};
