/** DAILY_EV28 通い狼 / DAILY_EV29 職場見学. Reuse the night dispatcher's
 * clone and deterministic replay. Only a finished scene publishes its draft. */
import type { ObservationEvent } from "../../schemas/types.js";
import type { PromptOption } from "../command/prompt.js";
import type { Rng } from "../command/types.js";
import { applyKojoEffectsInPlace } from "../kojo/effects.js";
import { addKiss } from "../state/kiss.js";
import { progressKey, readKojoProgress, writeKojoProgress } from "../state/kojo-progress.js";
import { applyKagerouStayover } from "./temporary-stay.js";
import { settleKagerouNeighbor, settleKagerouNight } from "./kagerou-night.js";
import { buffBase } from "../state/buff.js";
import { LETTER_MATERIAL_POOL } from "../state/commission-materials.js";
import type { CharaSlot, GameState } from "../state/game-state.js";
import { addItem, hasItem, itemCount, ITEM_ID as I, removeItem } from "../state/items.js";
import { KAGEROU as K, SEKIBANKI as B, WAKASAGIHIME as W } from "../state/kagerou.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, MARK_ID, SAVEDATA_KEY as KEY, TALENT_ID } from "../state/settlement.js";
import { currentRegionWeather } from "../weather/region-override.js";
import type { DailyEventDefinition, DailyEventEffectContext, DailyEventEffectOutcome } from "./daily-event.js";
import { mapIdOfLocation } from "./location-predicates.js";
import { privateRoomResidents } from "./private-room.js";

const BILL = 10_000;
const party = [K, W, B];
const seen = (s: Readonly<GameState>, id: number) => !!((s.dailyEventFlags?.[id] ?? 0) & 1);

function workplaceReady(state: Readonly<GameState>): boolean {
  return !!state.dlcSavedata?.[KEY.K63_KENGAKU] && party.every(id => state.charas[id])
    && !state.charas[K]!.state.CFLAG[CFLAG_ID.影狼事件停止];
}

function visitReady(state: Readonly<GameState>, rng: Rng): boolean {
  const wolf = state.charas[K]?.state;
  const home = state.homeLocation ?? state.master.homeLocation;
  if (!wolf || wolf.CFLAG[CFLAG_ID.影狼事件停止] || !wolf.CFLAG[CFLAG_ID.认识]
    || (!wolf.TALENT[TALENT_ID.恋慕] && !wolf.TALENT[TALENT_ID.思慕])
    || wolf.TALENT[TALENT_ID.育児中] || wolf.TALENT[TALENT_ID.妊娠] || wolf.MARK?.[MARK_ID.反発刻印]
    || state.flagStore[FLAG_ID.一時滞在] || (home && privateRoomResidents(state, home).length)
    || workplaceReady(state)) return false;
  if (!seen(state, 28)) return true;
  const adjustment = wolf.CFLAG[CFLAG_ID.影狼来訪補正] ?? 0;
  const bonus = ((state.dailyEventFlags?.[28] ?? 0) & 2) ? 2 : 0;
  return rng.int(Math.max(5, 25 - adjustment - bonus)) === 0;
}

function relationship(slot: CharaSlot, favor: number, trust = 0): void {
  const flags = slot.state.CFLAG;
  flags[CFLAG_ID.好感度] = (flags[CFLAG_ID.好感度] ?? 0) + favor;
  if (trust) flags[CFLAG_ID.信頼度] = (flags[CFLAG_ID.信頼度] ?? 0) + trust;
}

function meal(slot: CharaSlot, amount: number, energy = 0): void {
  if (amount) {
    buffBase(slot, BASE_ID.体力, amount);
    buffBase(slot, BASE_ID.気力, amount);
  }
  if (energy) buffBase(slot, BASE_ID.精力, energy);
}

function scene(id: 28 | 29, state: GameState, ctx: DailyEventEffectContext) {
  const session = ctx.session;
  const answer = ctx.answer?.kind === "pick_one" ? ctx.answer.value : undefined;
  const history = session?.data?.history;
  const invalid = (): DailyEventEffectOutcome => ({ kind: "unsupported", reason: "影狼来访的选项已失效。" });
  const valid = !session ? !ctx.answer : session.kind === "kagerou-visit" && session.eventId === id
    && session.phase === "visit-dialogue" && session.sleepSeed === ctx.sleepSeed && session.eventDay === state.time.dayIndex
    && typeof history === "string" && (id === 28 ? /^[0-3]{0,7}$/ : /^[0-4]{0,6}$/).test(history)
    && typeof answer === "number" && Number.isInteger(answer) && answer >= 0 && answer <= (id === 28 ? 3 : 4)
    && session.prompt?.options.some(o => o.id === answer && !o.disabled);
  const path = (typeof history === "string" ? history : "") + (ctx.answer?.kind === "pick_one" ? String(ctx.answer.value) : "");
  // Switching AI on mid-scene suppresses payout. Switching it off never turns
  // an earlier presentation-only offer into a surprise debit.
  const settle = allowOriginalEffects(state) && (!session || session.data?.settle === true);
  const events: ObservationEvent[] = [];
  const say = (charaNum: number, text: string) =>
    events.push({ kind: "DIALOGUE_LINE", timestamp: ctx.now(), charaNum, text, form: "PRINTFORML" });
  const tell = (text: string) => events.push({ kind: "NARRATION", timestamp: ctx.now(), text });
  const ask = (question: string, options: (string | PromptOption)[], history = path): DailyEventEffectOutcome => ({
    kind: "needs-input", events,
    prompt: { kind: "pick_one", question, options: options.map((option, index) =>
      typeof option === "string" ? { id: index, label: option } : option) },
    session: { kind: "kagerou-visit", eventId: id, phase: "visit-dialogue", sleepSeed: ctx.sleepSeed,
      eventDay: state.time.dayIndex, data: { history, settle, ...(id === 29 && (!session || session.data?.extended) ? { extended: true } : {}) } },
  });
  const done = (): DailyEventEffectOutcome => {
    (state.dailyEventFlags ??= {})[id] = (state.dailyEventFlags[id] ?? 0) | 1;
    if (settle) {
      for (const who of id === 28 ? [K] : party) {
        state.charas[who]!.state.CFLAG[CFLAG_ID.最後に来訪した日] = state.time.dayIndex;
      }
    }
    return { kind: "applied", events };
  };
  return { valid, invalid, path, settle, say, tell, ask, done };
}

type Visit = ReturnType<typeof scene>;
type Gift = readonly [number, string, number, number?, number?, boolean?];

function souvenir(state: Readonly<GameState>, rng: Rng): Gift {
  switch (rng.int(12)) {
    case 0: return [I.野雞肉, "野鸡肉", 5, 300, 300, true];
    case 1: return [I.辰砂, "辰砂", 1];
    case 2: return [I.魚, "鱼", 1, 100];
    case 3: return readKojoProgress(state, K, "K63_CHICKENNAME")
      ? [I.鳥肉, "鸟肉", 3, 200, 200, true] : [I.獣肉, "兽肉", 1, 100, 100, true];
    case 4: return [0, "盐烤蝮蛇", 0, 50, 300];
    default: return rng.pick<Gift>([[I.竹笋, "竹笋", 3], [I.高麗人参, "高丽人参", 3], [I.山菜, "山菜", 3], [I.苦根, "苦根", 3]]);
  }
}

function firstDialogue(state: GameState, key: string): boolean {
  if (state.kojoMemory?.[K]?.firstTime[key]) return false;
  applyKojoEffectsInPlace(state, [{ kind: "memory", charaNum: K, memory: "FIRSTTIME", key }]);
  return true;
}

function receive(state: GameState, [item, name, count, food = 0, energy = food, soup]: Gift,
  tell: (text: string) => void, settle = true): number {
  const wolf = state.charas[K]!;
  if (item && settle) {
    const before = itemCount(state, item);
    addItem(state, item, count);
    const gained = itemCount(state, item) - before;
    if (gained) tell("影狼的土产　" + name + " ×" + gained);
  }
  const cook = state.master.state;
  if (soup && (cook.ABL[ABL_ID.料理技能] ?? 0) >= 2 && (cook.ABL[ABL_ID.教養] ?? 0) >= 2) {
    food += 100;
    energy += 100;
    tell(firstDialogue(state, '"血豆腐"') ? "影狼拿出凝好的血豆腐做汤，两人一起准备了晚餐。" : "影狼又来帮忙做血豆腐汤了。");
    if (settle) wolf.state.EXP[EXP_ID.料理経験] = (wolf.state.EXP[EXP_ID.料理経験] ?? 0) + 1;
  }
  if (!settle) return food;
  meal(state.master, food, energy);
  meal(wolf, food);
  if (food) {
    // EV28_MEAL:454 and EV28_MAMUSHI:617 credit different cooks.
    const chef = item ? cook : wolf.state;
    chef.EXP[EXP_ID.料理経験] = (chef.EXP[EXP_ID.料理経験] ?? 0) + 1;
  }
  return food;
}

function wolfVisit(state: GameState, rng: Rng, ctx: DailyEventEffectContext): DailyEventEffectOutcome {
  const visit = scene(28, state, ctx);
  const { valid, invalid, path, settle, say, tell, ask, done } = visit;
  if (!valid) return invalid();
  const wolf = state.charas[K]!;
  if (settle) {
    // The dispatcher owns this draft until the final answer. A pause discards
    // the entire draft and replays the same draws from the saved sleep seed.
    wolf.state.CFLAG[CFLAG_ID.最後に会った日] = state.time.dayIndex;
    wolf.state.CFLAG[CFLAG_ID.影狼来訪補正] = 0;
  }
  if (seen(state, 28)) return repeatVisit(state, rng, visit);
  if (!path.length) {
    say(K, "「晚上好——」");
    tell("开门时，抱着一只漂亮山鸟的影狼站在那里。");
    say(K, "「喂、这个很厉害吧？是刚刚抓到的哦」");
    say(K, "「你很擅长料理对吧？如果做些什么的话就可以分你一些哦？」");
    return ask("要替影狼做饭吗？", ["真没办法啊", "非常荣幸"]);
  }
  if (/^[01]$/.test(path)) {
    say(K, "「承蒙款待！很美味的哟」");
    say(K, "「现在再问这些也没什么用了…半夜突然跑来打扰到你了吗？」");
    return ask("怎么回答影狼？", ["随时欢迎", "多谢带来的土产"]);
  }
  if (!/^[01]{2}$/.test(path)) return invalid();
  say(K, path[1] === "0" ? "「真的吗？非常感谢！」" : "「像这次一样的大家伙可是很难再抓到的」");
  say(K, "「那么、还会再来打扰你的哦」");
  if (settle) {
    receive(state, [I.野雞肉, "野鸡肉", 5, 300], tell);
    relationship(wolf, 150, 50);
  }
  return done();
}

/** Replay only the visible step. Every old answer is checked again against
 * its *recomputed* menu; a save cannot forge a wine bottle or a free turn. */
function visitSteps(visit: Visit) {
  let cursor = 0;
  const active = () => cursor === visit.path.length;
  const say = (who: number, text: string) => { if (active()) visit.say(who, text); };
  const speak = (text: string) => say(K, text);
  const narrate = (text: string) => { if (active()) visit.tell(text); };
  const choose = (question: string, options: (string | PromptOption)[]): number | DailyEventEffectOutcome => {
    if (active()) return visit.ask(question, options);
    const index = Number(visit.path[cursor++]);
    const option = options[index];
    return option && (typeof option === "string" || (!option.disabled && option.id === index))
      ? index : visit.invalid();
  };
  const finish = () => active() ? visit.done() : visit.invalid();
  return { ...visit, active, say, speak, narrate, choose, finish };
}
type VisitSteps = ReturnType<typeof visitSteps>;

// CSV/Item.csv:291–369. These are the only items in the letter reward
// pool (<= 3000) priced above the 1000 limit for K63's GetRandMaterial.
const expensiveMaterials = new Set([604, 605, 613, 619, 622, 634, 638]);
const returnGifts = LETTER_MATERIAL_POOL.filter(m => !expensiveMaterials.has(m.id));

function reciprocalGifts(state: GameState, rng: Rng, steps: VisitSteps, virtual: readonly Gift[]): DailyEventEffectOutcome | undefined {
  const key = progressKey(state, K, "K63_KNACKER");
  if (!key || Number(readKojoProgress(state, K, "K63_KNACKER")) < 20) return;
  const { settle, speak, narrate, choose } = steps;
  speak("「这个是从野外妖怪伙伴那里得到的」");
  // COMF445:838–865 filters stock once, then draws seven times with
  // replacement. Earlier gifts affect eligibility even in the AI preview.
  const pool = returnGifts.filter(m => itemCount(state, m.id) +
    virtual.reduce((n, g) => n + (g[0] === m.id ? g[2] : 0), 0) < 99);
  if (pool.length) {
    const draws = new Map<number, number>();
    for (let n = 0; n < 7; n++) {
      const id = pool[rng.int(pool.length)]!.id;
      draws.set(id, (draws.get(id) ?? 0) + 1);
    }
    if (settle) {
      const gifts: string[] = [];
      for (const [id, count] of draws) {
        addItem(state, id, count);
        gifts.push(pool.find(m => m.id === id)!.name + " ×" + count);
      }
      narrate("妖怪们的回礼　" + gifts.join("、"));
    }
  }
  if (settle) writeKojoProgress(state, K, key, 0);
  if (firstDialogue(state, '"互惠经济"')) {
    speak("「我经常把你猎获的战利品拆开来取肉吧？剩下的内脏、骨头、碎肉之类吃不完的部分就分给其他妖怪。」");
    speak("「然后有时候会收到回报。本质上这些也是来自你的猎物，所以请放心收下！」");
    const answer = choose("想问影狼些什么？", ["是做饭吗？", "这算免费提供吗？"]);
    if (typeof answer !== "number") return answer;
    speak(answer ? "「如果和其他东西交换，就到不了饥饿的妖怪手里了。比起金钱，我更希望留下感激之情。」"
      : "「不过也没什么了不起。在吃得困难的时候得到食物，是非常感激的事情对吧？」");
    speak("「对我来说，伙伴的存在是生死攸关的问题，所以平时会尽可能地卖人情。这就是弱者的生存之道。」");
  } else {
    const skill = state.charas[K]!.state.ABL[ABL_ID.料理技能] ?? 0;
    if (skill >= 4 && !rng.int(4)) speak("「前几天啊，我把煮熟的脑髓切成薄片炸了一下！这简直是绝品，大受好评！」");
    else if (skill >= 3 && !rng.int(5)) speak("「前些天我试着做了血肠，不浪费血真是太好了。」");
    else if (skill >= 3 && !rng.int(4)) speak("「前些天我试着用皮包起来做了饺子。改变一下外表就能吃下去了呢。」");
    else if (skill >= 2 && !rng.int(3)) speak("「自从向你学习料理以后，最近反响明显比以前好呢。」");
    else if (!rng.int(5)) speak("「虽然只是小孩子，但给点骨头或内脏都会开心得不得了。」");
    else speak(rng.pick(["「有不少孩子都是间接受到你的照顾呢。」", "「不仅肉，就连脂肪也很受欢迎呢。」", "「真羡慕能制革的人呢～」"]));
  }
}

function repeatVisit(state: GameState, rng: Rng, visit: Visit): DailyEventEffectOutcome {
  const steps = visitSteps(visit);
  const { settle, choose, speak, narrate, finish } = steps;
  const wolf = state.charas[K]!;
  const { CFLAG: flags, TALENT: traits } = wolf.state;
  const canHunt = flags[CFLAG_ID.允许无套] === 2 && (state.master.state.BASE[BASE_ID.精力] ?? 0) >= 500
    && (state.master.state.BASE[BASE_ID.体力] ?? 0) >= 1500;
  // Chara_data_63:341 returns -1 or 1, both truthy in this ERB condition.
  if (canHunt && !readKojoProgress(state, K, "K63_SAILOR_CALLNAME")) return outfitVisit(state, rng, steps);

  if (!rng.int(10)) {
    speak("「晚上好——」");
    speak("「狼来了哟，开开门嘛」");
    const open = choose("门外传来影狼的声音。", ["老实打开", "稍微使坏一下"]);
    if (typeof open !== "number") return open;
    // The printed text in 4980 follows IF !RESULT, including this inversion.
    if (!open) {
      narrate("骗人，狼怎么可能发出那么可爱的声音。");
      speak("「欸……」");
      speak("「…窝是可怕的狼呀～」");
      narrate("短暂的寂静之后，听到了狗吠声。这不是狗吗。");
      speak("「为了让人类更容易听懂才这样叫，那不是没办法的事情嘛！呜噜噜～」");
    }
  } else {
    speak("「晚上好呀～」");
    narrate("影狼又来了。");
  }
  const gift = souvenir(state, rng);
  const chicken = readKojoProgress(state, K, "K63_CHICKENNAME");
  switch (gift[0]) {
    case I.野雞肉: speak("「快看快看、抓到了大家伙哦！能帮我处理一下吗？」"); break;
    case I.辰砂: speak("「发现了一块珍稀的石头所以带过来了」"); speak("「啊、要对姬保密哦？」"); break;
    case I.魚: speak("「抓到鱼了」"); speak("「比起抓兔子、还是这个能吃到更多的肉」"); break;
    case I.鳥肉: speak("「你看，这个是以" + chicken + "为诱饵捕获的」"); break;
    case I.獣肉: speak("「虽然不是什么值得炫耀的东西，但还是分你一点吧」"); break;
    case 0:
      if (firstDialogue(state, '"土産マムシ"')) {
        speak("「看！是蝮蛇！没吃过吗？盐烤的话很好吃哦。」");
        speak("「因为一直都是别人给我做，今天我来做吧！」");
        narrate("意外地好吃。");
      } else {
        narrate("影狼又抓到蝮蛇了。");
        speak(rng.pick(["「心脏要吗？那我拿走啦。」", "「把皮哗啦一声剥下来可真有趣呢。」",
          "「姬她们都不吃呢，明明很好吃。」", "「要是你肚子疼就不好了，所以要好好烤熟才行呢。」"]));
      }
      break;
    default: speak("「给你的土产！」"); narrate("影狼把" + gift[1] + "放在桌上。");
  }
  const mealBonus = receive(state, gift, narrate, settle);
  const virtual = settle ? [] : [gift];
  if (flags[CFLAG_ID.影狼土産]) {
    const extra: Gift = !rng.int(10) ? [I.龍之爪, "龙之爪", 1] : rng.pick<Gift>([
      [I.高級薬草, "高级药草", 5], [I.鱼粕, "鱼粕", 5], [I.薬草, "药草", 5],
      [I.魚, "鱼", 5], [I.好吃的魚, "好吃的鱼", 5], [I.滑石, "滑石", 5],
    ]);
    speak("「然后这个是小姬送的」");
    if (settle) {
      receive(state, extra, narrate);
      flags[CFLAG_ID.影狼土産] = 0;
    } else virtual.push(extra);
  }
  const question = reciprocalGifts(state, rng, steps, virtual);
  if (question) return question;
  if (canHunt && !traits[TALENT_ID.妊娠願望] && !traits[TALENT_ID.育児中]) {
    speak(wolf.state.EXP[EXP_ID.出産経験] ? "「还想要孩子吗？」" : "「想要孩子吗？」");
    const answer = choose("怎么回答影狼？", ["有孩子会很开心", "想让影狼生孩子"]);
    if (typeof answer !== "number") return answer;
    speak("「嗯，我也想……」");
    narrate("两个人依偎着，一直聊到深夜。");
    if (settle) {
      traits[TALENT_ID.妊娠願望] = 1;
      settleKagerouNight(state, rng, 6, 1000);
      settleKagerouNight(state, rng, 4, 500);
      applyKagerouStayover(state);
    }
    return finish();
  }
  const choice = choose("今晚怎么过？", ["闲聊", { id: 1, label: "赏月酒", disabled: !hasItem(state, I.红酒),
    detail: settle ? "红酒 ×1" : "需要备有红酒，本次不消耗" }, ...(canHunt ? ["狩猎大灰狼"] : [])]);
  if (typeof choice !== "number") return choice;
  if (choice === 2) return allNightVisit(state, rng, steps);
  const wine = choice === 1;
  const cloudy = wine && ![0, 1].includes(currentRegionWeather(state).weatherIndex);
  if (cloudy) speak("「今夜看不到月亮啊…」");
  const topics = ["被要求练习嚎叫", "聊了妖怪草根网络的话题", "帮忙制作了TRPG剧本", "聊了狩猎采集的话题",
    "聊了人里的话题", "聊了香霖堂的话题", "聊了服装的话题", "玩了新游戏"];
  if (flags[CFLAG_ID.允许无套] === 2) topics.push("聊起了关于未来的话题");
  if ((flags[CFLAG_ID.兒童人数] ?? 0) !== (flags[CFLAG_ID.育児人数] ?? 0)) topics.push("聊起了关于独立后的孩子的话题");
  narrate((wine ? "一边享用着美酒、一边" : "") + rng.pick(topics) + "。");
  const amount = wine ? (cloudy ? 200 : 300) : 100;
  if (settle) {
    if (wine) removeItem(state, I.红酒, 1);
    buffBase(state.master, BASE_ID.気力, amount);
    relationship(wolf, amount, amount / 2);
  }
  if (wine && traits[TALENT_ID.恋慕] && !rng.int(2)) {
    return !rng.int(2) ? danceVisit(state, rng, steps) : carryVisit(state, rng, steps, mealBonus);
  }
  return finish();
}

function outfitVisit(state: GameState, rng: Rng, steps: VisitSteps): DailyEventEffectOutcome {
  const { settle, speak, narrate, choose, finish } = steps;
  const name = state.master.callName ?? state.master.name ?? "你";
  speak("「晚上好—」");
  speak("「给，伴手礼！」");
  speak("「啊，这件衣服？因为很可爱所以在香霖堂买了」");
  speak("「怎么样？适合我吗？」");
  const accept = choose("影狼捏着裙摆，转了半圈。", ["比外面世界的真货还可爱！", "不太行"]);
  if (typeof accept !== "number") return accept;
  let title = "着ない";
  if (accept === 0) {
    const story = choose("这是怎样的衣服？", ["被选中的战士的衣服", "伟大贤者的衣服"]);
    if (typeof story !== "number") return story;
    speak("「哈——，原来是这么厉害的东西啊，也就是说像我这样的人本来是不应该穿的」");
    speak("「要是那么正式的衣服，没有什么规矩之类的吗？」");
    const address = choose("比如穿的时候必须做什么？", ["没有特别的", "叫我前辈！", "叫我" + name + "君！", "叫我老师！"]);
    if (typeof address !== "number") return address;
    title = [name, "前辈", name + "君", "老师"][address]!;
    speak(address ? "「原来是这样称呼伴侣的，原来如此」" : "「是这样啊，我还以为有什么呢」");
    narrate("影狼留了下来，今晚两人一起度过。");
    speak("「那要不要我再穿给你看呢？" + title + "♥」");
    if (settle) {
      settleKagerouNight(state, rng, 7, 1200);
      applyKagerouStayover(state);
    }
  } else {
    speak("「是吗……」");
    narrate("之后也没怎么聊下去，就散了。");
  }
  const key = progressKey(state, K, "K63_SAILOR_CALLNAME");
  if (key) writeKojoProgress(state, K, key, title);
  if (settle) receive(state, [I.野雞肉, "野鸡肉", 2], narrate);
  return finish();
}

function allNightVisit(state: GameState, rng: Rng, steps: VisitSteps): DailyEventEffectOutcome {
  const { settle, choose, speak, narrate, finish } = steps;
  const wolf = state.charas[K]!.state;
  const rounds = Math.max(1, Math.min(10, Math.trunc((wolf.ABL[ABL_ID.欲望] ?? 0) / 2))
    + Math.trunc((wolf.CFLAG[CFLAG_ID.溜まってる度] ?? 0) / 200));
  if (!Number.isSafeInteger(rounds) || rounds > 2048) return steps.invalid();
  const first = !((state.dailyEventFlags?.[28] ?? 0) & 2);
  if (first) speak("「欸？那个、这是……」");
  narrate("不知不觉间天已经快亮了。彼此精疲力尽，在未消的余韵中相拥。");
  speak("「谢谢你，这么爱我♥」");
  if (state.master.state.CFLAG[CFLAG_ID.初期位置] === 230 && state.charas[B]) {
    const count = state.dlcSavedata?.[KEY.DAILY_EV28_壁ドン] ?? 0;
    if (count < 3) {
      speak("「话说在做的时候，隔壁一直在咚咚地敲墙呢……」");
      const answer = choose("怎么向影狼解释？", count ? ["不用在意", "是在祝福我们"] : ["常有的事", "人里的风俗"]);
      if (typeof answer !== "number") return answer;
      speak(answer ? "「原来如此……」" : "「是这样啊……」");
    }
    if (count === 5) narrate("今天隔壁格外安静。");
    if (settle) settleKagerouNeighbor(state, rounds);
  }
  if (settle) {
    applyKagerouStayover(state);
    settleKagerouNight(state, rng, rounds, 200 * rounds);
    state.master.state.CFLAG[CFLAG_ID.徹夜] = 1;
    (state.dailyEventFlags ??= {})[28] = (state.dailyEventFlags[28] ?? 0) | 2;
  }
  return finish();
}

function danceVisit(state: GameState, rng: Rng, steps: VisitSteps): DailyEventEffectOutcome {
  const { settle, speak, narrate, choose, finish } = steps;
  const wolf = state.charas[K]!;
  const key = '"nightdance"';
  const first = !state.kojoMemory?.[K]?.firstTime[key];
  if (first) {
    speak("「感觉好棒的……」");
    speak("「讷、一起跳舞吧？」");
    const style = rng.pick(["摇摇转转", "揺揺摆摆", "揺揺晃晃", "踢踢踏踏", "蹦蹦跳跳"]);
    const options = ["跳舞", "怎么做？", "演奏音乐"];
    const answer = choose("要和影狼跳舞吗？", options);
    if (typeof answer !== "number") return answer;
    if (answer === 2) {
      if (!steps.active()) return steps.invalid();
      speak("「音乐什么的怎样都好、我想和" + (state.master.callName ?? "你") + "一起跳舞！」");
      narrate("被隔壁骂了。");
      // GOTO choice consumes no new draws. Do not grow an unbounded history.
      return steps.ask("要和影狼跳舞吗？", options, steps.path.slice(0, -1));
    }
    if (answer === 1) speak("「我也不太清楚……应该就是" + style + "地动起来之类的吧！」");
    narrate("两人" + style + "地跳舞跳到了深夜。");
    applyKojoEffectsInPlace(state, [{ kind: "memory", charaNum: K, memory: "FIRSTTIME", key }]);
  } else {
    speak("「来吧，我们再到外面跳舞吧？」");
    speak("「从现在开始，这里就是只属于我们两人的世界了哦」");
    narrate("稍微跳跳舞累了的时候，突然被影狼扑过来抱住了。");
    const answer = choose("要再陪影狼一会儿吗？", ["是", "否"]);
    if (typeof answer !== "number") return answer;
    if (answer) speak("「嗯，是吗」");
    narrate("两人相拥着结束了这个夜晚。");
    if (settle) {
      settleKagerouNight(state, rng, 2, 300);
      if (!answer) settleKagerouNight(state, rng, 3, 500);
      else addKiss(state, wolf);
      applyKagerouStayover(state);
    }
  }
  if (settle) {
    wolf.state.TALENT[TALENT_ID.心情] = 1;
    relationship(wolf, 300);
    buffBase(state.master, BASE_ID.気力, 300);
    buffBase(wolf, BASE_ID.気力, 300);
  }
  return finish();
}

function carryVisit(state: GameState, rng: Rng, steps: VisitSteps, mealBonus: number): DailyEventEffectOutcome {
  const { settle, speak, narrate, choose, finish } = steps;
  const wolf = state.charas[K]!;
  speak("「呼呼、喝醉了」");
  speak("「讷、抱着我」");
  const carry = choose("要怎样抱起影狼？", ["抱住", "公主抱", "新娘公主抱"]);
  if (typeof carry !== "number") return carry;
  narrate("你把影狼抱了起来。相当的重……");
  speak("「那么就这样在这附近绕一圈吧」");

  // AI presentation uses virtual balances. The meal and previous laps still
  // govern the available answers without ever charging the real player.
  const base = state.master.state.BASE;
  let stamina = (base[BASE_ID.体力] ?? 0) + (settle ? 0 : mealBonus);
  let tsp = base[BASE_ID.TSP] ?? 0;
  for (let lap = 1; lap <= 4; lap++) {
    const cost = lap * 100;
    const normal = stamina > cost;
    const stop = stamina > cost / 2 && tsp > cost;
    // The old menu could contain three disabled buttons. Allow an exhausted
    // player to end the scene instead of trapping the sleep continuation.
    const end = lap > 1 || (!normal && !stop);
    const choice = choose("第 " + lap + " 圈" + (settle ? "" : "（本次不消耗）"), [
      { id: 0, label: "转一圈", disabled: !normal, detail: "体力 " + cost },
      { id: 1, label: "用时间停止休息一会继续转", disabled: !stop, detail: "体力 " + cost / 2 + " · TSP " + cost },
      { id: 2, label: "累了", disabled: !end },
    ]);
    if (typeof choice !== "number") return choice;
    if (choice === 2) {
      if (lap < 3) {
        speak("「就这吗？真没办法啊……」");
        speak("「啊呜……那么，晚安了」");
      } else {
        speak("「辛苦啦！很开心哦！」");
        speak("「晚安，我还会再来的哦」");
        narrate("影狼心情愉快地回去了。");
        if (settle) {
          relationship(wolf, 300);
          wolf.state.TALENT[TALENT_ID.心情] = 1;
          wolf.state.CFLAG[CFLAG_ID.翌日来訪] = 1;
        }
      }
      return finish();
    }
    stamina -= choice ? cost / 2 : cost;
    if (choice) tsp -= cost;
    speak(choice ? "「感觉好快？　是因为喝醉了吗……」" : "「唔呋呋—♪」");
    if (settle) {
      base[BASE_ID.体力] = stamina;
      if (choice) base[BASE_ID.TSP] = tsp;
      buffBase(wolf, BASE_ID.気力, choice ? 30 : 50);
      relationship(wolf, choice ? 30 : 100);
    }
    if (rng.int(lap + 1) > rng.int(5) || lap === 4) {
      speak("「………呼嗯」");
      narrate("影狼好像睡着了。");
      if (settle) {
        relationship(wolf, 300);
        wolf.state.TALENT[TALENT_ID.心情] = 1;
        applyKagerouStayover(state);
      }
      return finish();
    }
  }
  return steps.invalid();
}

function workplaceOrder(state: GameState, rng: Rng, steps: VisitSteps, extended: boolean) {
  const { settle, say, speak, narrate, choose } = steps;
  const saved = state.dlcSavedata!;
  const wolf = state.charas[K]!.state;
  const close = !!wolf.TALENT[TALENT_ID.恋慕];
  const flags = wolf.CFLAG;
  let desire = flags[CFLAG_ID.溜まってる度] ?? 0;
  if ([4, 5, 6].includes(currentRegionWeather(state).weatherIndex)) {
    say(W, "「今天因为下雨，所以才能游过来哦」");
    speak("「如果一直是这样的话就轻松多了」");
  } else if (!rng.int(2)) {
    speak("「啊啦、让你久等了？」");
    say(W, "「今天好早呢」");
  } else if (!rng.int(4)) {
    say(W, "「今天是你来推我吗？」");
    speak("「因为裹着湿毛巾所以有点重哦ー？」");
  } else {
    say(W, "「晚上好」");
    speak("「好、我们出发吧」");
  }
  if (!rng.int(5)) {
    speak("「嗅嗅……今天" + rng.pick(["肉", "鱼", "蔬菜", "山菜"]) + "的味道很棒哦」");
    say(W, "「影狼酱别闻来闻去的啦」");
  } else {
    say(W, !rng.int(2) ? "「晚上好ー」" : "「今天的人比较" + rng.pick(["多", "少"]) + "呢」");
    speak(rng.pick(["「又来了哟ー」", "「这个发型不错呐」", "「呐，今天小姬的打扮是不是很可爱？」"]));
  }
  if (saved[KEY.FLAG_DAILY_EV29_DEBT]) say(B, "「今天你带了钱吧」");
  else if (!rng.int(10)) say(B, "「像算好了一样来呢，明明我都换了班……」");
  else if (!rng.int(8)) {
    say(B, "「真是好福气，左拥右抱的」");
    speak("「呵呵，不错吧」");
    say(B, "「又不是在说你」");
  } else say(B, !rng.int(5) ? "「真想上碗茶泡饭送客……」" : "「又是你们啊」");

  // $ORDER loops at most three times. Recompute the same local balance in
  // presentation-only mode, without changing CFLAG or trusting saved totals.
  let touch = 0;
  for (;;) {
    const order = choose("今天点些什么？", ["今天的推荐", "和影狼一样的东西", "和若鹭姬一样的东西", "请给我来一份什锦烩粥",
      ...(extended ? [{ id: 4, label: "和影狼身体接触", disabled: touch < 0 }] : [])]);
    if (typeof order !== "number") return order;
    if (order !== 4) {
      if (order < 3) {
        if (settle) relationship(state.charas[[B, K, W][order]!]!, 100, 50);
      } else {
        const count = (saved[KEY.DAILY_EV29_NIKOMI] ?? 0) + 1;
        if (settle) saved[KEY.DAILY_EV29_NIKOMI] = count;
        if (state.time.season === 2) say(B, "「即使天气这么热也想要吗」");
        else if (extended && count >= 5 && !rng.int(5)) {
          say(B, "「你总是点这个呢。真的有那么好吃吗、那个？」");
          const taste = choose("什锦烩粥好吃吗？", ["好吃", "一般"]);
          if (typeof taste !== "number") return taste;
          say(B, taste ? "「你就是这样的人吧」" : "「呼姆ー」");
        }
      }
      break;
    }
    if (touch === 0) {
      narrate("在桌子下握住了影狼的手。");
      if (!close || rng.int(400) > desire) narrate(rng.pick(["影狼瞬间投来了困惑的视线。", "影狼假装没有反应。"]));
      else {
        narrate(rng.pick(["影狼瞬间看了过来。", "影狼把另一只手也握了上来。"]));
        desire += 100;
      }
      say(B, "「还没决定好吗？」");
      touch = 1;
    } else if (touch === 1) {
      narrate("把手放在影狼的膝盖上。");
      if (!close || rng.int(600) > desire) {
        narrate(close ? "被推开了……" : "手背被指甲戳了……");
        touch = -1;
      } else {
        narrate("影狼也把手放在了你的膝盖上……");
        desire += 100;
        say(B, "「喂……」");
        touch = 2;
      }
    } else {
      narrate("两人的手还在桌下悄悄地动。");
      say(B, "「给我适可而止！」");
      touch = -1;
    }
  }
  if (settle && desire !== (flags[CFLAG_ID.溜まってる度] ?? 0)) flags[CFLAG_ID.溜まってる度] = desire;
  if (!rng.int(5)) {
    speak("「咕呼呼呼……」");
    narrate("也许是困了，靠过来的影狼发出满足的呻吟。");
    say(W, "「影狼酱的咕咕～，你经常听吗？真让人嫉妒」");
  } else if (!rng.int(4)) {
    say(W, "「影狼喜欢这个吧？」");
    narrate("和若鹭姬一起，从各自的盘子里把肉分到影狼的盘子里。");
    speak("「谢谢！给你蔬菜吧！」");
    say(B, "「喂，太宠她了」");
  }
  return desire;
}

function workplaceBill(state: GameState, rng: Rng, steps: VisitSteps, first: boolean, extended: boolean,
  priorInvoice: boolean): DailyEventEffectOutcome | undefined {
  const { settle, choose, say, speak, narrate } = steps;
  const saved = state.dlcSavedata!;
  const debt = Math.max(0, saved[KEY.FLAG_DAILY_EV29_DEBT] ?? 0);
  const outstanding = !first && debt > 0;
  const borrowedBefore = !!((state.dailyEventFlags?.[29] ?? 0) & 2);
  // If AI was enabled while a payment or its follow-up was open, replay
  // precisely that menu. No money changes hands at the end of that replay.
  if (!settle && !priorInvoice) {
    const response = choose("怎么回应她们？", ["向蛮奇道谢", "看向蛮奇"]);
    if (typeof response !== "number") return response;
    if (response === 1) say(B, "「为什么看着我啊」");
    say(W, "「万分感谢！」");
    speak("「下次再一起去吧！」");
    return;
  }
  const invoice = (question: string, options: (string | PromptOption)[]) => {
    const result = choose(question, options);
    if (typeof result !== "number" && result.kind === "needs-input") result.session.data!.invoice = true;
    return result;
  };
  if (!first) say(B, outstanding ? "「上次的也一起付清吧」" : "「结账」");
  const question = "餐费 10,000 円　持有 " + state.money + " 円" + (debt ? "　欠款 " + debt + " 円" : "");
  const pay = { id: 0, label: first ? "垫付" : "支付", disabled: state.money < BILL };
  const answer = invoice(question, outstanding ? [
    { id: 0, label: "全部还清", disabled: state.money < BILL + debt },
    { ...pay, id: 1, label: "只付今天的账单" }, "赊账",
  ] : [pay, first ? "看向蛮奇" : borrowedBefore ? "赊账" : "不支付"]);
  if (typeof answer !== "number") return answer;
  if (first && answer === 1) {
    say(B, "「为什么看着我啊」");
    if (state.money >= BILL) say(B, "「你不是好好地带着吗！快付钱！」");
  }
  const charge = first && answer === 1 ? (state.money >= BILL ? BILL : 0)
    : answer === 0 ? BILL + (outstanding ? debt : 0) : outstanding && answer === 1 ? BILL : 0;
  if (outstanding) say(B, ["「不错」", "「快点还钱」", "「你在开玩笑吗」"][answer]!);
  if (!charge) {
    if (!outstanding && !borrowedBefore && extended) {
      say(B, "「真的没钱了吗！怎么办啊！」");
      narrate("似乎察觉到异样，厨房里传来了声音。");
      say(B, "「没什么事ー！没办法了……不足的部分我来垫付」");
      speak("「帮大忙了！」");
      say(W, "「最喜欢蛮奇了！」");
      const thanks = invoice("怎么回答蛮奇？", ["马上还你", "最喜欢蛮奇了！"]);
      if (typeof thanks !== "number") return thanks;
      say(B, thanks ? "「…闭嘴笨蛋」" : "「那是当然的」");
    } else if (!outstanding) say(B, rng.pick(["「别得意忘形」", "「你在玩我吗」", "「倒霉穷鬼」"]));
    if (!first) say(B, "「尽快还钱！」");
    if (settle) {
      saved[KEY.FLAG_DAILY_EV29_DEBT] = debt + BILL;
      if (!outstanding) (state.dailyEventFlags ??= {})[29] = (state.dailyEventFlags[29] ?? 0) | 2;
      for (const who of [K, W]) relationship(state.charas[who]!, 50);
      narrate("欠蛮奇的钱　" + (debt + BILL) + " 円");
    }
    return;
  }

  if (settle) {
    state.money -= charge;
    if (outstanding && answer === 0) {
      saved[KEY.FLAG_DAILY_EV29_DEBT] = 0;
      relationship(state.charas[B]!, 100, 50);
    }
    // EV29:287/294 increments on settling a previous tab, then the shared
    // paid branch increments again at 325. The bill itself is charged once.
    saved[KEY.FLAG_DAILY_EV29_PAID] = (saved[KEY.FLAG_DAILY_EV29_PAID] ?? 0) + (outstanding ? 2 : 1);
    const flags = state.charas[K]!.state.CFLAG;
    flags[CFLAG_ID.影狼来訪補正] = (flags[CFLAG_ID.影狼来訪補正] ?? 0) + 3;
    flags[CFLAG_ID.影狼土産] = (flags[CFLAG_ID.影狼土産] ?? 0) + 1;
    for (const who of party) relationship(state.charas[who]!, 100, 50);
    narrate("支付了 " + charge + " 円。");
  }
  if (first) {
    say(W, "「万分感谢！」");
    speak("「下次会补偿的」");
    say(B, "「不要再来了」");
  } else {
    speak("「承蒙款待！」");
    say(W, "「谢谢ー！」");
    say(B, "「你们也别理所当然地敲竹杠啊」");
    if (!rng.int(10)) { speak("「今天是不是有一点点咸了」"); say(B, "「烦死啦」"); }
    else if (!rng.int(5)) { speak("「我还会再带肉过来的」"); say(B, "「拜托请不要带生的」"); }
    else if (!rng.int(6)) { speak("「顺便说一下、下次聚会是……」"); say(B, "「不要在这里说这个」"); }
    else if (!rng.int(10)) { say(W, "「下次的漂流请来应援哦」"); say(B, "「能去就会去」"); }
    else { say(W, "「还会再来的」"); say(B, "「别再来了」"); }
  }
}

function workplace(state: GameState, rng: Rng, ctx: DailyEventEffectContext): DailyEventEffectOutcome {
  const steps = visitSteps(scene(29, state, ctx));
  const { valid, invalid, choose, settle, say, speak, narrate, finish } = steps;
  if (!valid) return invalid();
  const first = !seen(state, 29);
  // A saved legacy invoice already ends the old visit. Do not insert an
  // unseen new question before its saved answer, or reinterpret that answer.
  const extended = !ctx.session || ctx.session.data?.extended === true;
  const saved = state.dlcSavedata!;
  const wolf = state.charas[K]!;
  const close = !!wolf.state.TALENT[TALENT_ID.恋慕];
  let desire = 0;
  if (first) {
    speak("「来啦哟ー」");
    say(W, "「今天请多关照啦」");
    speak("「怎么样这身打扮？相当像人类了吧？」");
    const outfit = choose("这身打扮怎么样？", ["还行", "大概不会被发现"]);
    if (typeof outfit !== "number") return outfit;
    speak("「是吧ー？那么，朝蛮奇那里出发ー！」");
    say(W, "「不错的店啊」");
    speak("「制服看起来好棒」");
    say(B, "「咕……为什么会在这里……为什么把这些家伙带来了」");
    const order = choose("为什么来这家店？", ["因为想见蛮奇", close ? "只要是影狼的请求就无法拒绝" : "影狼拜托了我", "请给我来一份什锦烩粥"]);
    if (typeof order !== "number") return order;
    if (order === 0) {
      say(B, "「这根本没成为带她们来的理由吧。算了，赶紧吃了赶紧走」");
      if (settle) relationship(state.charas[B]!, 50, 10);
    } else if (order === 1 && close) {
      speak("「真是的，总是说这种话，真是的……」");
      say(B, "「影狼很烦㖏」");
      if (settle) relationship(wolf, 100);
    } else if (order === 1) say(B, "「也考虑一下我的情况啊」");
    else {
      say(B, "「那个现在没有。别摆出世界末日一样的表情，赶紧点别的」");
      if (settle) saved[KEY.DAILY_EV29_NIKOMI] = (saved[KEY.DAILY_EV29_NIKOMI] ?? 0) + 1;
    }
    say(W, "「好美味啊！啊对了、需要花钱的……我没有带啊！」");
    speak("「我也是！」");
    narrate("两人一起看向了你。");
  } else {
    const result = workplaceOrder(state, rng, steps, extended);
    if (typeof result !== "number") return result;
    desire = result;
  }
  if (settle) for (const guest of [state.master, wolf, state.charas[W]!]) meal(guest, 150);
  const pending = workplaceBill(state, rng, steps, first, extended, ctx.session?.data?.invoice === true);
  if (pending) return pending;
  if (!first) {
    speak("「那么，肚子也饱了，我们回去吧」");
    const home = state.homeLocation ?? state.master.homeLocation;
    const room = state.master.state.CFLAG[CFLAG_ID.初期位置];
    const bamboo = room ? Math.trunc(room / 100) === 4 : !!home && mapIdOfLocation(home) === 4;
    if (!state.flagStore[FLAG_ID.一時滞在] && !(home && privateRoomResidents(state, home).length)
        && wolf.state.CFLAG[CFLAG_ID.允许无套] === 2 && (state.flagStore[FLAG_ID.住宿人物] === K || bamboo)) {
      narrate("两人将小姬送到湖边，然后挽着胳膊回去了。");
      if (settle) applyKagerouStayover(state);
      if (desire > 1200) {
        speak("「呐，有没有觉得，好想快点两个人独处呢？」");
        speak("「…我这边…是这么想的哦」");
        if (settle) settleKagerouNight(state, rng, 4, 800);
      }
    }
  }
  saved[KEY.K63_KENGAKU] = 0;
  saved[KEY.FLAG_DAILY_EV29_LASTTIME] = state.time.dayIndex;
  return finish();
}

export const kagerouEvents: readonly DailyEventDefinition[] = [
  { id: 28, label: "狼来了", condition: visitReady, effect: wolfVisit },
  { id: 29, label: "参观职场", condition: workplaceReady, effect: workplace },
];
