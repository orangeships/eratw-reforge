/** COMF484 スイカ割り. The same pure replay validates the staged menu and
 * final answer. No stock, RNG stream or turn is consumed by the previews. */
import type { ObservationEvent } from "../../../schemas/types.js";
import { applyKojoEffectsInPlace } from "../../kojo/effects.js";
import { getDish, seedDish, setDish } from "../../state/dish.js";
import { assembleDishTaste, computeBonusPoints, currentMonth, dishByNo, masterCookingSkill, type DishEntry } from "../../state/dish-menu.js";
import { cloneGameState, type CharaSlot, type GameState } from "../../state/game-state.js";
import { hasItem, ITEM_ID, removeItem } from "../../state/items.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { advanceTimeTicks, ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, SAVEDATA_KEY as KEY, SOURCE_ID, TCVAR_ID } from "../../state/settlement.js";
import { setTflag, TFLAG_ID } from "../../state/tflag.js";
import { setupWatermelon, stepWatermelon, watermelonHint, watermelonLiarCount, watermelonMoves, watermelonWeapons,
  type WatermelonBoard, type WatermelonScore } from "../../state/watermelon.js";
import { currentRegionWeather } from "../../weather/region-override.js";
import { isNoRainAt } from "../../weather/region-system.js";
import { SEASON_SUMMER } from "../../world/calendar.js";
import { outRoof } from "../../world/location-predicates.js";
import { roomProps } from "../comable/room-props.js";
import { isHMode } from "../h-mode.js";
import { replayDishEncounter, settleDishEncounter, type DishEncounterPlan } from "../dish-encounter.js";
import { pickOne, type PromptSpec } from "../prompt.js";
import { createRng } from "../rng.js";
import { applySourceCheck, settleSourcePalam } from "../source-check.js";
import { payBaseCosts } from "../source-downbase.js";
import type { CommandContext, CommandResult, HandlerEntry } from "../types.js";

const strong = (slot: CharaSlot) =>
  (slot.state.BASE[BASE_ID.気力] ?? 0) >= 500 && (slot.state.BASE[BASE_ID.体力] ?? 0) >= 500;

function canJoin(state: Readonly<GameState>, slot: CharaSlot | undefined): slot is CharaSlot {
  if (!slot || !slot.charaNum || slot.location !== state.master.location || !strong(slot)) return false;
  const { CFLAG, TCVAR } = slot.state;
  return !CFLAG[CFLAG_ID.睡眠] && !CFLAG[CFLAG_ID.陪睡中] && !CFLAG[CFLAG_ID.衰弱]
    && !TCVAR[TCVAR_ID.泥酔] && CFLAG[CFLAG_ID.行动] !== 5;
}

function blocked({ state, target }: CommandContext): string | null {
  const m = state.master;
  if (state.flagStore[FLAG_ID.時間停止] || state.flagStore[FLAG_ID.潜伏] || isHMode(state, target)
    || m.state.CFLAG[CFLAG_ID.陪睡中] || m.state.CFLAG[CFLAG_ID.诶嘿嘿]) return "现在不能打西瓜。";
  if (state.time.season !== SEASON_SUMMER) return "打西瓜是夏之月的活动。";
  if (m.state.TCVAR[TCVAR_ID.打西瓜参加]) return "今天已经打过西瓜了。";
  if (!hasItem(state, ITEM_ID.西瓜) || !hasItem(state, ITEM_ID.眼罩)) return "需要一只西瓜和一副眼罩。";
  if (!strong(m)) return "体力和气力都要达到 500。";
  if (!canJoin(state, state.charas[target])) return "需要一位有精神、没有在工作的同伴。";
  const room = roomProps(m.location);
  if (!room.training) return "要找一块能练习战斗的空地。";
  if (!room.indoor && outRoof(state, m.location) && !isNoRainAt(state)
    && ([4, 5, 6, 7, 8, 10, 11, 12, 13].includes(currentRegionWeather(state).weatherIndex)
      || [9, 10].includes(state.flagStore[FLAG_ID.異常気象] ?? 0))) return "天气太差了，还是算了吧……";
  if (getDish(state)?.name) return "先处理掉手上的料理吧。";
  return null;
}

const weaponDetails = [
  "打偏时可以再挥一次。", "开局时朝向西瓜所在的一侧。", "正中时能把西瓜切得更漂亮。",
  "擦过西瓜也算正中。", "开局时西瓜离你更近。",
];
const nameOf = (state: Readonly<GameState>, id: number) => state.charas[id]?.callName || state.charas[id]?.name || "同伴" + id;
type Replay =
  | { kind: "prompt"; spec: PromptSpec }
  | { kind: "invalid" }
  | { kind: "done"; board: WatermelonBoard; score: WatermelonScore; guests: number[]; feedback: string;
      dish?: ReturnType<typeof seedDish>; encounter?: DishEncounterPlan };
const invalid: Replay = { kind: "invalid" };

/** DISHDATA 330 for standalone Runtime callers without the injected menu. */
const slicedWatermelon: DishEntry = {
  no: 330, name: "切好的西瓜", type: "甜点", taste: "甜/冷/新鲜/家庭的/サクサク/夏物/",
  maxLimit: 120, time: 40, skillLv: 3, comment: "", ingredientCategory: "西瓜", uncookable: false,
  ingredients: [{ id: ITEM_ID.西瓜, name: "西瓜", rank: 3 }],
};

function makeWatermelonDish(state: Readonly<GameState>) {
  // COOKING_UI.ERB:603–655 料理生成 uses the first ingredient's rank,
  // caps quality at 700 and starts the freshness clock at DISH_MAXLIMIT.
  // Only COM484 advances time and removes the melon.
  const recipe = dishByNo(slicedWatermelon.no) ?? slicedWatermelon;
  const ingredient = recipe.ingredients[0] ?? slicedWatermelon.ingredients[0]!;
  const taste = assembleDishTaste(recipe, currentMonth(state), { ingredientName: ingredient.name });
  const points = masterCookingSkill(state) * 2 + ingredient.rank + computeBonusPoints(taste);
  const maxLimit = hasItem(state, ITEM_ID.保温壺) ? Math.trunc(recipe.maxLimit * 1.5) : recipe.maxLimit;
  return seedDish({ name: recipe.name, type: recipe.type, taste, basepoint: Math.min(700, 300 + 20 * points),
    time: recipe.time, limit: maxLimit, maxLimit });
}

function replay(ctx: CommandContext): Replay {
  const { state, target, promptAnswer: answer } = ctx;
  if (answer && answer.kind !== "pick_sequence") return invalid;
  const picks = answer?.values ?? [];
  const available = [target, ...Object.values(state.charas)
    .filter(slot => slot.charaNum !== target && canJoin(state, slot)).map(slot => slot.charaNum)];
  const guests: number[] = [];
  let cursor = 0;
  while (true) {
    const next = picks[cursor++];
    if (next === undefined) {
      const status = guests.length
        ? `已选 ${guests.map(n => nameOf(state, n)).join("、")}（${guests.length}/8，抽签说谎者 ${watermelonLiarCount(guests.length)} 人）`
        : "选 1 到 8 人给你指路。蒙眼后听提示移动，撞到场边会停在原地。";
      return { kind: "prompt", spec: pickOne("打西瓜　" + status + (guests.length === 8 ? "\n已满员，再点已选的人可换人。" : ""), [
        { id: "start", label: "决定", disabled: !guests.length, detail: guests.length ? "通常只能挥一次。擦到也算成功，正中时能切得更漂亮。" : "先选至少一位同伴，或直接邀请大家。" },
        ...(!guests.length ? [{ id: "all", label: available.length > 8 ? "邀请前八人" : "全员参加" }] : []),
        ...available.map(id => {
          const selected = guests.includes(id);
          const rosterName = nameOf(state, id);
          return { id, label: (selected ? "✓ " : "") + rosterName, rosterName, selected,
            disabled: guests.length >= 8 && !selected };
        }),
      ]) };
    }
    if (next === "all" && !guests.length) { guests.push(...available.slice(0, 8)); break; }
    if (next === "start" && guests.length) break;
    if (typeof next !== "number" || !available.includes(next)) return invalid;
    if (guests.includes(next)) guests.splice(guests.indexOf(next), 1);
    else if (guests.length === 8) return invalid;
    else guests.push(next);
  }
  const weapon = picks[cursor++];
  if (weapon === undefined) return { kind: "prompt", spec: pickOne("选择打西瓜的武器", watermelonWeapons.map((id, i) =>
    ({ id, label: id, detail: weaponDetails[i] }))) };
  const selected = watermelonWeapons.find(w => w === weapon);
  if (!selected) return invalid;
  const seed = state.time.tickValue + 484 * 100003 + guests[0]! * 97;
  const board = setupWatermelon(selected, guests, createRng(seed));
  let feedback = "你蒙上眼睛，原地转了几圈。听同伴指路，在正前方一格挥下武器。";
  // A separate stream per step and speaker keeps a missing kojo or a
  // different language variant from moving the fruit or changing a hint.
  for (; cursor <= picks.length; cursor++) {
    const step = picks[cursor];
    const stepSeed = seed + cursor * 65537;
    if (step === undefined) {
      const hints = guests.map(id => {
        const hint = watermelonHint(board, id, createRng(stepSeed + id * 17));
        const spoken = ctx.dialogueRouter?.resolveMinigameKojoDetailed?.(id, "SUIKA", hint.stage, state, createRng(stepSeed + id));
        const line = spoken?.status === "resolved" ? spoken.lines.map(l => l.text).join("") : "";
        return { speaker: nameOf(state, id), text: line || hint.text };
      });
      const summary = selected + "　" + feedback;
      const question = [summary, ...hints.map(h => h.speaker + "　" + h.text)].join("\n");
      const spec = pickOne(question, [
        { id: 8, label: "向前一步" }, { id: 4, label: "左转" }, { id: 6, label: "右转" },
        { id: 2, label: "向后一步" }, { id: 5, label: "敲下！", detail: board.spare ? "扫帚还能容许一次失误" : "打偏就结束" },
      ]);
      return { kind: "prompt", spec: { ...spec, guidance: { summary, lines: hints } } };
    }
    const move = watermelonMoves.find(m => m === step);
    if (!move) return invalid;
    const outcome = stepWatermelon(board, move);
    feedback = outcome.feedback;
    if (outcome.score !== undefined) {
      const done = { kind: "done" as const, score: outcome.score, feedback, guests, board };
      if (outcome.score < 0) return cursor + 1 === picks.length ? done : invalid;
      const dish = makeWatermelonDish(state);
      // COM484:67 switches TARGET after the roster is confirmed. Direct
      // previews must agree with the resolver's withActivityTarget path.
      const first = guests[0]!;
      const stage = replayDishEncounter({ ...ctx, target: first }, dish, outcome.score, board.liars.includes(first),
        seed + 14, picks.slice(cursor + 1));
      return stage.kind === "done" ? { ...done, dish, encounter: stage.plan } : stage;
    }
    if (outcome.collision && cursor + 1 === picks.length) {
      const id = createRng(stepSeed).pick(guests);
      const line = ctx.dialogueRouter?.resolveMinigameKojoDetailed?.(id, "SUIKA", "衝突", state, createRng(stepSeed + id));
      feedback = id === 10 ? "咕咚！那不是西瓜，是萃香。" : "咕咚！你撞到了" + nameOf(state, id) + "。";
      if (line?.status === "resolved") feedback += line.lines.map(l => l.text).join("");
    }
  }
  return invalid;
}

const playerCost = { [BASE_ID.体力]: 200, [BASE_ID.気力]: 300 };
const guestCost = { [BASE_ID.体力]: 50, [BASE_ID.気力]: 100 };

function settleGuest(state: GameState, id: number, liar: boolean, score: WatermelonScore, targetTrust?: number) {
  const guest = state.charas[id]!;
  const { ABL, TCVAR } = guest.state;
  const target = payBaseCosts(guest, guestCost);
  const great = score > 0;
  const failure = score < 0;
  const scale = (n: number) => score === 2 ? Math.trunc(n * 12 / 10) : n;
  const enjoyment = (great ? 2500 : failure && !liar ? 800 : 1500) + (ABL[ABL_ID.親密] ?? 0) * 100;
  const passive = failure && liar ? 0 : (great ? 200 : 100) + (great ? 60 : 50) * (ABL[ABL_ID.従順] ?? 0);
  const [offset, multiplier] = great || (failure && liar) ? [400, 120] as const :
    failure ? [50, 20] as const : [200, 80] as const;
  const source = {
    [SOURCE_ID.歓楽]: scale(enjoyment), [SOURCE_ID.受動]: scale(passive),
    [SOURCE_ID.征服]: scale(offset + multiplier * (ABL[ABL_ID.施虐属性] ?? 0)),
  };
  TCVAR[TCVAR_ID.なるべく動かない] = 1;
  // Only SUIKA_PLAYER:1 becomes TARGET, including on a miss (trust 0).
  if (targetTrust !== undefined) {
    return applySourceCheck(state, id, source, 0, targetTrust, { target, master: playerCost }).events;
  }
  settleSourcePalam(state, guest, state.master, source, { secondary: true, prepaid: { target } });
  return [];
}

function settle(ctx: CommandContext): CommandResult {
  const state = cloneGameState(ctx.state);
  const reason = blocked(ctx);
  const result = reason ? invalid : replay(ctx);
  if (result.kind !== "done") {
    const message = reason ?? "打西瓜的选择已失效，西瓜没有消耗。";
    return { state, events: [{ kind: "NARRATION", text: message, timestamp: ctx.now() }],
      outcome: "blocked", failReason: { kind: "precondition", message } };
  }
  const { score, feedback, board, guests } = result;
  const events: ObservationEvent[] = [{ kind: "NARRATION", text: feedback, timestamp: ctx.now() }];
  const original = allowOriginalEffects(state);
  const trust = original && score >= 0 ? 1 + score : 0;
  setTflag(state, TFLAG_ID.SELECTCOM的分岐, score);
  setTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, board.liars.includes(guests[0]!) ? 1 : 0);
  if (original) {
    removeItem(state, ITEM_ID.西瓜, 1);
    payBaseCosts(state.master, playerCost);
    state.master.state.TCVAR[TCVAR_ID.打西瓜参加] = 1;
    const saved = state.dlcSavedata ??= {};
    saved[KEY.SUIKA_CHALLENGE] = (saved[KEY.SUIKA_CHALLENGE] ?? 0) + 1;
    if (score >= 0) {
      const key = score === 0 ? KEY.SUIKA_SUCCESS : KEY.SUIKA_GREAT;
      saved[key] = (saved[key] ?? 0) + 1;
      setDish(state, result.dish!);
      events.push({ kind: "NARRATION", text: "得到了一盘切好的西瓜。", timestamp: ctx.now() });
    }
  }
  for (const [index, id] of guests.entries()) {
    const liar = board.liars.includes(id);
    if (original) events.push(...settleGuest(state, id, liar, score, index === 0 ? trust : undefined));
    const speech = createRng(state.time.tickValue + 4840007 + id);
    const assigned = board.assignedLiars?.includes(id) ?? liar;
    const reply = ctx.dialogueRouter?.resolveMinigameKojoDetailed?.(id, "SUIKA", "結果", state, speech, Number(assigned));
    if (reply?.status !== "resolved") continue;
    applyKojoEffectsInPlace(state, reply.effects);
    for (const line of reply.lines) events.push({ kind: "DIALOGUE_LINE", origin: "minigame", charaNum: id, timestamp: ctx.now(), ...line });
  }
  if (trust) setTflag(state, TFLAG_ID.信頼度管理, trust);
  if (result.encounter) events.push(...settleDishEncounter(state, { ...ctx, target: guests[0]! }, result.encounter));
  events.push(...advanceTimeTicks(state, 60));
  return { state, outcome: "ok", events };
}

export const watermelon484HandlerEntry: HandlerEntry = {
  commandNo: 484, gateStatus: "complete", stagedPrompt: true,
  execCheck(ctx) {
    const message = blocked(ctx);
    return message ? { ok: false, reason: { kind: "precondition", message } } : { ok: true };
  },
  prompt(ctx) {
    if (blocked(ctx)) return null;
    const result = replay(ctx);
    return result.kind === "prompt" ? result.spec : null;
  },
  handler: settle,
};
