/** COMF421 願掛け, 願掛けパッチ and MESSAGE_COM421. A selection is
 * replayed against the live menu before any payment or random draw. */
import type { CommandContext, HandlerEntry } from "../types.js";
import { pickOne, type PromptOption, type PromptSpec } from "../prompt.js";
import { cloneGameState, type GameState } from "../../state/game-state.js";
import {
  ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, MARK_ID, PALAM_ID, PRAYER_TRAITS, TALENT_ID, TCVAR_ID,
  advanceTimeTicks, getMasterBase, setMasterBase,
} from "../../state/settlement.js";
import { setTflag, TFLAG_ID } from "../../state/tflag.js";
import { buffBase } from "../../state/buff.js";
import { applyRelationshipDelta } from "../../state/relationship.js";
import { canAfford, formatMoney, pay } from "../../state/money.js";
import { hasPantsInTransit, listPantyCollection, offeringStock, spendOffering, syncPantsTransitFlag } from "../../state/panty-collection.js";
import { MALLET, SHINMYOUMARU } from "../../world/miracle-mallet.js";
import { canHearHeaven } from "../../world/location-predicates.js";
import { UNIQUE_COMMAND_BRANCHES, anyActiveSearchSlots } from "./unique-443.js";

const weather = UNIQUE_COMMAND_BRANCHES.find(branch => branch.id === "weather-control")!;
const prices: Readonly<Record<number, number>> = { 0: 1000, 1: 3000, 2: 3000, 3: 3000, 10: 5000, 15: 10000 };
const cancel = { id: 999, label: "还是算了" };
type Choice = string | number;

function selections({ promptAnswer: answer }: CommandContext): Choice[] {
  return answer?.kind === "pick_sequence" ? answer.values : answer?.kind === "pick_one" ? [answer.value] : [];
}

function candidates(state: Readonly<GameState>, wish: number) {
  return Object.values(state.charas).filter(({ charaNum, state: s }) => {
    if (charaNum <= 0 || s.CFLAG[CFLAG_ID.出禁]) return false;
    if (wish === 30) return !!s.MARK[MARK_ID.反発刻印];
    if (wish === 35) return !s.MARK[MARK_ID.反発刻印] && !!s.MARK[MARK_ID.反発取得履歴];
    return !s.TALENT[TALENT_ID.路人];
  });
}

function offering(ctx: CommandContext, wish: number, selected?: Choice) {
  const owner = wish === 40 ? SHINMYOUMARU : wish === 50 ? 53
    : wish === 30 || wish === 35 ? Number(selected) : ctx.target;
  const needed = wish === 40 ? Math.trunc((ctx.state.master.state.CFLAG[CFLAG_ID.魔力回収] ?? 0) / 2) + 1
    : wish === 30 ? 10 : wish === 21 || wish === 35 ? 1 : 3;
  const { total, duplicates } = offeringStock(ctx.state, owner);
  const name = ctx.state.charas[owner]?.callName ?? "对方";
  const detail = total < needed ? `还缺 ${needed - total} 件`
    : duplicates < needed ? `其中 ${needed - duplicates} 件会用掉最后一份` : "只用重复品";
  return { owner, name, needed, total, duplicates, detail };
}

function menu(ctx: CommandContext): PromptSpec {
  const { state, target } = ctx;
  const m = state.master.state;
  const npc = target > 0 ? state.charas[target] : undefined;
  const options: PromptOption[] = [];
  function paid(id: number, text: string) {
    const cost = prices[id]!;
    options.push({ id, label: text + "（" + formatMoney(cost) + "）", disabled: !canAfford(state, cost) });
  }
  paid(0, "结缘");
  if ((m.TALENT[TALENT_ID.性別] ?? 0) & 2) paid(1, "精力超群");
  paid(2, "内心平静");
  paid(3, "胸部！胸部！");
  paid(10, "希望打扫时能扫出内裤！");
  paid(15, "让幻想乡吹起桃色之风");
  if (npc && !npc.state.CFLAG[CFLAG_ID.出禁]) {
    if (npc.state.ABL[ABL_ID.施虐属性]) options.push({ id: 16, label: npc.callName + "太激情了，快想想办法" });
    options.push({ id: 20, label: "想让" + npc.callName + "变得更加主动" });
    if (npc.state.TALENT[TALENT_ID.恋慕] && !npc.state.TALENT[TALENT_ID.妊娠])
      options.push({ id: 21, label: `生子祈愿（${npc.callName}，当前补正 ${npc.state.CFLAG[CFLAG_ID.子宝補正] ?? 0}）` });
  }
  options.push({ id: 30, label: "被讨厌了，想做点什么挽回" }, { id: 35, label: "希望她能放下心事" });
  if (m.CFLAG[CFLAG_ID.魔力回収] && (m.CFLAG[CFLAG_ID.小槌] ?? 0) < 6)
    options.push({ id: 40, label: "消除万宝槌的副作用（" + offering(ctx, 40).detail + "）" });
  if ((state.flagStore[FLAG_ID.開運大紋購入回数] ?? 0) > 10) options.push({ id: 50, label: "奸商遭天谴吧！" });
  if (anyActiveSearchSlots(state).length) options.push({ id: 60, label: "想找的东西找不到" });
  options.push({ id: 66, label: "向天子祈求改变天气", disabled: !weather.available(state),
    detail: weather.available(state) ? undefined : "这里的天气暂时无法改变，或今天已经改变过了。" }, cancel);
  return pickOne("要许什么愿呢？　手持 " + formatMoney(state.money), options);
}

function stage(ctx: CommandContext, values: Choice[]): PromptSpec | null {
  if (!values.length) return menu(ctx);
  const wish = Number(values[0]);
  const choosePerson = [0, 30, 35].includes(wish);
  if (choosePerson && values.length === 1) {
    const people = candidates(ctx.state, wish);
    return pickOne(!people.length ? "现在没有符合条件的人。" : wish === 0 ? "你所想的人是谁呢？" : "是为了谁而祈愿呢？",
      [...people.map(slot => {
        const label = slot.callName || "#" + slot.charaNum;
        return { id: slot.charaNum, label, rosterName: label };
      }), cancel]);
  }
  if (wish === 66 && values.length === 1) return weather.prompt!(ctx.state, [], 34);
  if (wish === 15 && values.length === 1 && hasPantsInTransit(ctx.state)) {
    return pickOne("要追加奉献手上的内裤作为供品吗？", [
      { id: "keep", label: "不献出" }, { id: "give", label: "献出全部随身收藏" }, cancel,
    ]);
  }
  if (![16, 20, 21, 30, 35, 40, 50].includes(wish)) return null;
  if (values.length === (choosePerson ? 2 : 1)) {
    const { name, needed, total, duplicates, detail } = offering(ctx, wish, values[1]);
    return pickOne(`脑海中响起了声音……「献出 ${needed} 条${name}的内裤吧。」\n收藏共 ${total} 条，重复 ${duplicates} 条。`, [
      { id: "offer", label: "献出（" + detail + "）", disabled: total < needed }, { id: 999, label: "不献出" },
    ]);
  }
  if (wish === 30 && values.length === 3) return pickOne("反发的履历也要消除吗？", [
    { id: "clear", label: "履历也消除一层" }, { id: "keep", label: "留下履历" }, cancel,
  ]);
  return null;
}

function verifiedSelection(ctx: CommandContext, values: Choice[]) {
  const prefix: Choice[] = [];
  for (const value of values) {
    const option = stage(ctx, prefix)?.options.find(o => o.id === value);
    if (!option || option.disabled || value === 999 || value === "cancel") return false;
    prefix.push(value);
  }
  return values.length > 0 && stage(ctx, prefix) === null;
}

function checkPrayerEligible(
  ctx: CommandContext,
): { ok: true } | { ok: false; reason: { kind: "precondition"; message: string } } {
  const master = ctx.state.master;

  // ERB 165: 時間停止中は不可 (`FLAG:70 == 1`).
  if ((ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) {
    return { ok: false, reason: { kind: "precondition", message: "时间停止中无法祈愿。" } };
  }
  // ERB 171: すでに今日祈願してたら弾く (`FLAG:祈願内容 > 0`).
  if ((ctx.state.flagStore[FLAG_ID.祈願内容] ?? 0) > 0) {
    return { ok: false, reason: { kind: "precondition", message: "今天已经祈过愿了。" } };
  }
  // ERB 177: 賽銭箱 — `天之声可(現在位置) || 現在位置 == 守矢神社本殿`.
  // `天之声可` also opens the player's own room after ITEM:祭壇 (the
  // third panty-collection milestone) is awarded.
  if (!canHearHeaven(ctx.state) && master.location !== "守矢神社:本殿") {
    return { ok: false, reason: { kind: "precondition", message: "只有在能听见天之声的地方才能祈愿（或拥有祭坛时回到自室）。" } };
  }
  // ERB 180: 気力0では不可 (`BASE:MASTER:気力 <= 0`).
  if ((getMasterBase(ctx.state, BASE_ID.気力) ?? 0) <= 0) {
    return { ok: false, reason: { kind: "precondition", message: "気力不足，无法祈愿。" } };
  }
  // ERB 182: `CFLAG:诶嘿嘿 == 2` blocks (deep H-scene).
  if ((master.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0) === 2) {
    return { ok: false, reason: { kind: "precondition", message: "现在不是祈愿的时候。" } };
  }
  return { ok: true };
}

function pinkWind(state: GameState, ctx: CommandContext, give: boolean) {
  const lines = ["幻想乡吹起了桃色之风！"];
  let faith = 1;
  for (const npc of Object.values(state.charas)) {
    const s = npc.state;
    if (s.CFLAG[CFLAG_ID.出禁]) continue;
    const offered = give ? Object.values(state.pantsTemp?.[npc.charaNum] ?? {}).reduce((sum, n) => sum + n, 0) : 0;
    const hit = ctx.rng.int(15) === 0;
    if (!hit && !offered) continue;
    if (offered) faith += Number(hit) + (offered - 1) * 2;
    const rise = (10 + ctx.rng.int(20) + ctx.rng.int(20) + ctx.rng.int(20)) * (s.ABL[ABL_ID.欲望] ?? 0);
    s.CFLAG[CFLAG_ID.溜まってる度] = (s.CFLAG[CFLAG_ID.溜まってる度] ?? 0) + Math.max(200, Math.min(1000, rise));
    if (!s.TALENT[TALENT_ID.人形]) s.TCVAR[TCVAR_ID.発情] = 1;
    lines.push(`沐浴在桃色之风中的${npc.callName}产生了奇怪的感觉。`);
  }
  if (give) {
    state.pantsTemp = {};
    syncPantsTransitFlag(state);
    lines.push("回过神来，手上的供品已经消失了。");
  }
  state.flagStore[FLAG_ID.篤信] = (state.flagStore[FLAG_ID.篤信] ?? 0) + faith;
  return lines;
}

function offerWish(state: GameState, ctx: CommandContext, wish: number, values: Choice[]) {
  const { owner, name, needed } = offering(ctx, wish, values[1]);
  const target = state.charas[owner]?.state;
  if (!target || !spendOffering(state, owner, needed)) return [];
  const f = state.flagStore;
  f[FLAG_ID.篤信] = (f[FLAG_ID.篤信] ?? 0) + needed;
  const branch = (n: number) => setTflag(state, TFLAG_ID.SELECTCOM的分岐, n);
  const lines = [`一道火焰升起，转眼便把 ${needed} 件供品烧得一点不剩。`];
  switch (wish) {
    case 16:
      target.ABL[ABL_ID.施虐属性] = (target.ABL[ABL_ID.施虐属性] ?? 1) - 1;
      target.JUEL[PALAM_ID.優越] = 0;
      target.EXP[EXP_ID.嗜虐快楽経験] = Math.max(0, (target.EXP[EXP_ID.嗜虐快楽経験] ?? 0) - 200);
      lines.push(name + "的施虐属性下降了一级，嗜虐快乐经验减少，优越之珠归零。");
      break;
    case 20: {
      const talents: number[] = [...PRAYER_TRAITS.always];
      if (target.TALENT[TALENT_ID.思慕] || target.TALENT[TALENT_ID.恋人])
        talents.unshift(...PRAYER_TRAITS.close);
      const available = talents.filter(id => (target.TALENT[id] ?? 0) < 1);
      f[FLAG_ID.祈願内容] = 999;
      if (!available.length) return [...lines, "……连神明也无能为力了。"];
      const bonus = ctx.rng.pick(available);
      target.TALENT[bonus] = (target.TALENT[bonus] ?? 0) + 1;
      target.TCVAR[TCVAR_ID.祈願補正] = bonus;
      branch(bonus);
      lines.push(name + "今天似乎有些不一样了。");
      break;
    }
    case 21:
      if (f[FLAG_ID.子宝祈願] !== owner)
        for (const npc of Object.values(state.charas)) npc.state.CFLAG[CFLAG_ID.子宝補正] = 0;
      target.CFLAG[CFLAG_ID.子宝補正] = (target.CFLAG[CFLAG_ID.子宝補正] ?? 0) + 1
        + Number(!!target.TALENT[TALENT_ID.妊娠願望]) + Number(!!target.TALENT[TALENT_ID.恋人]);
      f[FLAG_ID.子宝祈願] = owner;
      f[FLAG_ID.祈願内容] = 206;
      lines.push(`「切勿怠慢祈祷的诚意与对那女子的情意。」${name}的子宝补正升至 ${target.CFLAG[CFLAG_ID.子宝補正]}。`);
      break;
    case 30:
      target.MARK[MARK_ID.反発刻印] = (target.MARK[MARK_ID.反発刻印] ?? 1) - 1;
      if (values.at(-1) === "clear") target.MARK[MARK_ID.反発取得履歴] = Math.max(0, (target.MARK[MARK_ID.反発取得履歴] ?? 0) - 1);
      branch(30);
      lines.push(name + "的反发刻印减轻了一层。");
      break;
    case 35:
      target.MARK[MARK_ID.反発取得履歴] = 0;
      branch(35);
      lines.push(name + "终于放下了那件心事。");
      break;
    case 40: {
      const { CFLAG, TALENT } = state.master.state;
      CFLAG[CFLAG_ID.魔力回収] = 1;
      if ((CFLAG[CFLAG_ID.小槌] === MALLET.shape || CFLAG[CFLAG_ID.小槌] === MALLET.twin) && TALENT[TALENT_ID.形状] === 2)
        TALENT[TALENT_ID.形状] = CFLAG[CFLAG_ID.変異前的形状] ?? 0;
      lines.push("万宝槌的反噬已解除，明早魔力就能恢复。");
      break;
    }
    case 50:
      f[FLAG_ID.祈願内容] = 204;
      f[FLAG_ID.開運大紋購入回数] = 1;
      target.BASE[BASE_ID.体力] = 1;
      target.BASE[BASE_ID.気力] = 0;
      branch(200);
      lines.push(name + "遭到了神罚！");
  }
  return lines;
}

function fulfill(state: GameState, ctx: CommandContext, values: Choice[]): string[] {
  const wish = Number(values[0]);
  const f = state.flagStore;
  if (prices[wish]) pay(state, prices[wish]!);
  switch (wish) {
    case 0: {
      const id = Number(values[1]);
      const npc = state.charas[id]!;
      f[FLAG_ID.祈願内容] = id;
      if (npc.state.CFLAG[CFLAG_ID.神社在住]) {
        applyRelationshipDelta(state, id, 10 + ctx.rng.int(10), 5 + ctx.rng.int(10));
        return [`感觉和${npc.callName}的关系加深了……`];
      }
      if (npc.state.CFLAG[CFLAG_ID.来訪不能]) {
        f[FLAG_ID.祈願内容] = -1;
        return ["……但这个愿望被一股不可思议的力量抹去了。"];
      }
      for (const slot of Object.values(state.charas)) slot.state.CFLAG[CFLAG_ID.翌日来訪] = Number(slot.charaNum === id);
      return [`总觉得明天似乎能见到${npc.callName}……`];
    }
    case 1: {
      const count = f[FLAG_ID.精力強化回数] ?? 0;
      if (count < 11 && (state.master.state.EXP[EXP_ID.射精経験] ?? 0) > 100 + 100 * count)
        f[FLAG_ID.精力強化回数] = count + 1;
      buffBase(state.master, BASE_ID.精力, 500);
      f[FLAG_ID.祈願内容] = 200;
      f[FLAG_ID.オナ禁] = (f[FLAG_ID.オナ禁] ?? 0) + 1;
      return ["总觉得突然心血来潮……精力上限暂时增加了 500。"];
    }
    case 2:
      buffBase(state.master, BASE_ID.気力, 500);
      f[FLAG_ID.祈願内容] = 201;
      f[FLAG_ID.オナ禁] = 0;
      return ["双手合十，感觉心态变得平和，烦恼也减弱了。气力上限暂时增加了 500。"];
    case 3:
      setTflag(state, TFLAG_ID.OPPAI, 1);
      return ["双手合十，一心不乱地想着胸部的事情。"];
    case 10:
      f[FLAG_ID.祈願内容] = 202;
      return ["感觉现在去打扫的话，不管多少内裤都能轻易到手……！"];
    case 15:
      f[FLAG_ID.祈願内容] = 203;
      return pinkWind(state, ctx, values[1] === "give");
    case 60: {
      const collection = listPantyCollection(state);
      return anyActiveSearchSlots(state).map(slot => {
        const hit = collection.find(row => slot.localId === 10
          ? slot.targetLocation && state.charas[row.charaNum]?.homeLocation === slot.targetLocation
          : slot.targetCharaNum === row.charaNum);
        const client = state.charas[slot.clientId]?.callName;
        if (!hit) return `${client}的委托……可惜愿望并没有传达到。`;
        slot.searchReveal = slot.localId === 10 ? "map" : "person";
        return `${client}的委托……${hit.name}的收藏品微微发光，似乎有了线索。`;
      });
    }
    case 66: {
      const result = weather.execute(state, ctx, values.slice(1));
      return result.outcome === "ok" ? [result.message!] : [];
    }
    default: return offerWish(state, ctx, wish, values);
  }
}

export const prayerHandlerEntry: HandlerEntry = {
  commandNo: 421,
  stagedPrompt: true,
  execCheck: checkPrayerEligible,
  prompt(ctx) {
    const values = selections(ctx);
    if (!checkPrayerEligible(ctx).ok || values.includes(999) || values.includes("cancel")) return null;
    return stage(ctx, values);
  },
  handler(ctx) {
    const next = cloneGameState(ctx.state);
    const values = selections(ctx);
    if (!checkPrayerEligible(ctx).ok || !verifiedSelection(ctx, values))
      return { state: next, outcome: "noop", events: [] };
    const lines = fulfill(next, ctx, values);
    if (!lines.length) return { state: cloneGameState(ctx.state), outcome: "noop", events: [] };
    setMasterBase(next, BASE_ID.気力, Math.max(0, getMasterBase(next, BASE_ID.気力) - 100));
    const elapsed = advanceTimeTicks(next, 10);
    const cost = prices[Number(values[0])];
    if (cost) lines.unshift(`向赛钱箱投入了 ${formatMoney(cost)}。`);
    return { state: next, outcome: "ok", events: [
      ...lines.map(text => ({ kind: "NARRATION" as const, text, timestamp: ctx.now() })), ...elapsed,
    ] };
  },
};
