/** COM499 鶏小屋 — garden access, shared feed, cleaning and captive animals. */
import { cloneGameState } from "../../state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, advanceTimeTicks, getMasterBase, getMasterCflag, setMasterBase } from "../../state/settlement.js";
import { itemCount } from "../../state/items.js";
import { canAfford } from "../../state/money.js";
import { COOP_CHICKEN_PRICE, COOP_FEEDS, COOP_FEED_TYPES, coopCleanliness, coopFeed, coopSpecies,
  readChickenCoop, buyCoopChicken, cleanChickenCoop, collectCoopEggs, feedChickenCoop, removeCoopAnimal } from "../../state/chicken-coop.js";
import { canManageHomeGarden } from "../../world/location-predicates.js";
import { findOption, pickOne, type PromptSpec } from "../prompt.js";
import type { CommandContext, HandlerEntry } from "../types.js";

function eligibility(ctx: CommandContext): string | undefined {
  if (!canManageHomeGarden(ctx.state)) return "鸡舍只能在设有菜园的地点管理。";
  if (getMasterBase(ctx.state, BASE_ID.気力) <= 0) return "没有气力管理鸡舍。";
  if (getMasterCflag(ctx.state, CFLAG_ID.诶嘿嘿) === 2 || ctx.state.charas[ctx.target]?.state.CFLAG[CFLAG_ID.诶嘿嘿] === 2) return "当前无法管理鸡舍。";
  return undefined;
}

function coopPrompt(ctx: CommandContext): PromptSpec | null {
  const state = ctx.state;
  const coop = readChickenCoop(state);
  const values = ctx.promptAnswer?.kind === "pick_sequence" ? ctx.promptAnswer.values : [];
  if (!values.length) {
    const storedEggs = coop.cages.reduce((count, cage) => count + (cage?.eggs ?? 0), 0);
    const feed = coop.feedItemId === undefined ? undefined : coopFeed(coop.feedItemId);
    const options = coop.cages.map((cage, index) => ({
      id: `cage:${index}`, label: `饲育小屋 #${index + 1} · ${cage ? coopSpecies(cage.critterId)?.name ?? "未知" : "空"}`,
      detail: cage ? `待收蛋 ${cage.eggs} 个 · 亲密度 ${cage.affection} · 产蛋倒计时 ${cage.daysToEgg}` : "可以从农家购入鸡，或安置捕获的可饲养猎物。",
    }));
    return pickOne(`鸡舍 · 清洁度 ${coopCleanliness(coop.dung)} · 饲料箱 ${feed?.name ?? "空"}`, [
      ...options,
      { id: "collect", label: `收集鸡蛋（${storedEggs} 个）`, detail: "20 分钟", disabled: storedEggs === 0 },
      { id: "clean", label: "清理粪便", detail: "获得调合肥料所需的粪便，并提高动物亲密度。", disabled: coop.dung === 0 },
      { id: "feed", label: "补充饲料", detail: "消耗 1 个食材，日结时喂养全部动物。", disabled: Boolean(feed) || !COOP_FEEDS.some(item => itemCount(state, item.itemId) > 0) },
    ]);
  }
  if (values.length !== 1) return null;
  if (values[0] === "feed") return pickOne("请选择要投放的饲料", COOP_FEEDS.filter(feed => itemCount(state, feed.itemId) > 0).map(feed => ({
    id: `feed:${feed.itemId}`, label: `${feed.name} ×${itemCount(state, feed.itemId)}`, detail: `${COOP_FEED_TYPES[feed.type]} · 品质 ${feed.rank}`,
  })));
  const selected = values[0];
  if (typeof selected !== "string" || !selected.startsWith("cage:")) return null;
  const index = Number(selected.slice(5));
  if (!Number.isInteger(index) || index < 0 || index >= coop.cages.length) return null;
  const animal = coop.cages[index];
  if (!animal) return pickOne(`饲育小屋 #${index + 1} 目前为空。`, [
    { id: "buy", label: "购买鸡（¥5,000）", detail: "60 分钟 · 可产普通鸡蛋", disabled: !canAfford(state, COOP_CHICKEN_PRICE) },
  ]);
  const species = coopSpecies(animal.critterId)!;
  return pickOne(`小屋里饲养着${species.name}，亲密度 ${animal.affection}。`, [
    { id: "release", label: "放生", detail: "10 分钟 · 收集已产出的蛋" },
    { id: "harvest", label: "收取猎物", detail: "60 分钟 · 收获肉类及已产出的蛋" },
  ]);
}

export const chickenCoop499HandlerEntry: HandlerEntry = {
  commandNo: 499,
  gateStatus: "complete",
  stagedPrompt: true,
  displayCheck: ctx => ({ shown: canManageHomeGarden(ctx.state) }),
  prompt: ctx => canManageHomeGarden(ctx.state) ? coopPrompt(ctx) : null,
  execCheck(ctx) {
    const message = eligibility(ctx);
    return message ? { ok: false, reason: { kind: "precondition", message } } : { ok: true };
  },
  handler(ctx) {
    const next = cloneGameState(ctx.state);
    const blocked = (message: string) => ({ state: next, events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: message }], outcome: "blocked" as const, failReason: { kind: "precondition" as const, message } });
    const reason = eligibility(ctx);
    if (reason) return blocked(reason);
    const values = ctx.promptAnswer?.kind === "pick_sequence" ? ctx.promptAnswer.values : [];
    if (!values.length) return { state: next, events: [], outcome: "noop" };
    const valid = values.length <= 2 && values.every((value, index) => {
      const spec = coopPrompt({ ...ctx, promptAnswer: { kind: "pick_sequence", values: values.slice(0, index) } });
      return Boolean(spec && findOption(spec, value));
    });
    if (!valid || coopPrompt(ctx) !== null) return blocked("鸡舍选择无效或状态已变化。");
    const [action, detail] = values;
    const cageIndex = typeof action === "string" && action.startsWith("cage:") ? Number(action.slice(5)) : -1;
    const result = action === "collect" ? collectCoopEggs(next) : action === "clean" ? cleanChickenCoop(next) :
      action === "feed" ? feedChickenCoop(next, Number(String(detail).slice(5))) :
      detail === "buy" ? buyCoopChicken(next, cageIndex) :
      detail === "release" || detail === "harvest" ? removeCoopAnimal(next, cageIndex, detail === "harvest") : undefined;
    if (!result) return blocked("当前无法执行鸡舍操作。");
    const stopped = Boolean(next.flagStore[FLAG_ID.時間停止]);
    const clock = stopped ? [] : advanceTimeTicks(next, result.minutes);
    if (stopped) setMasterBase(next, BASE_ID.TSP, Math.max(0, getMasterBase(next, BASE_ID.TSP) - 3 * result.minutes));
    return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: result.text }, ...clock.map(event => ({ ...event, timestamp: ctx.now() }))], outcome: "ok" };
  },
};
