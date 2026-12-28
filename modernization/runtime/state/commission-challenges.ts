/** Common 12 and 16 use their own outcomes, not the free-play COM480 rewards. */
import type { DialogueRouter } from "../kojo/types.js";
import { allowOriginalEffects } from "./original-effects.js";
import type { CommissionSlot, GameState } from "./game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, SOURCE_ID, TALENT_ID, TCVAR_ID } from "./settlement.js";
import { TFLAG_ID, setTflag } from "./tflag.js";
import { runDanmakuBattle } from "./danmaku.js";
import { applySourceCheck } from "../command/source-check.js";
import { createRng } from "../command/rng.js";
import { atPlayerBase, outRoof, placeFlagsOf } from "../world/location-predicates.js";
import { hasPlace, PLACE_TRAINING } from "../world/place-flags.js";
import { getYogore, setYogore } from "./yogore.js";
import { SEEDLINGS } from "./farm.js";
import { adviceCombatBand, canAskAboutPrayer, drawGiftAdvice, personalizeAdvice, type AdviceTopic } from "./commission-advice.js";

type Roll = { int(max: number): number };

export function huntBlock(state: Readonly<GameState>, id: number): string | null {
  const target = state.charas[id];
  if (!target || !target.state.ABL[ABL_ID.战斗能力]) return "对方无法参加弹幕胜负。";
  const here = state.master.location;
  if (atPlayerBase(state, 0) && !outRoof(state, here) && !hasPlace(placeFlagsOf(here), PLACE_TRAINING)) return "请到室外或训练场再挑战。";
  if (target.state.CFLAG[CFLAG_ID.行动] === 5) return "对方正在忙。";
  if (target.state.TCVAR[TCVAR_ID.弾幕勝負不能]) return "今天已经挑战过了，明天再试吧。";
  for (const actor of [state.master, target]) {
    if ((actor.state.BASE[BASE_ID.体力] ?? 0) < 500 || (actor.state.BASE[BASE_ID.気力] ?? 0) < 500) {
      return "双方的体力和气力都需要至少 500。";
    }
  }
  return null;
}

export function fightCommission(state: GameState, id: number, rng: Roll) {
  const target = state.charas[id]!;
  const battle = runDanmakuBattle(state.master, target, rng);
  for (const actor of [state.master, target]) {
    for (const stat of [BASE_ID.体力, BASE_ID.気力]) actor.state.BASE[stat] = (actor.state.BASE[stat] ?? 0) - 500;
  }
  target.state.TCVAR[TCVAR_ID.弾幕勝負不能] = 1;
  target.state.TCVAR[TCVAR_ID.弾幕勝負結果] = battle.won ? 1 : -1;
  if (battle.won) target.state.CFLAG[CFLAG_ID.弾幕勝負勝利] = 1;
  const exp = state.master.state.EXP;
  exp[EXP_ID.戦闘経験] = (exp[EXP_ID.戦闘経験] ?? 0) + 3;
  const divisor = battle.opponentRemaining + 1;
  const intimacy = target.state.ABL[ABL_ID.親密] ?? 0;
  setTflag(state, TFLAG_ID.好感度BONUS, Math.trunc(1600 / divisor));
  applySourceCheck(state, id, { [SOURCE_ID.歓楽]: Math.trunc((3000 + intimacy * 100) / divisor) }, 0, 3);
  if (atPlayerBase(state, 0)) {
    const here = state.master.location;
    setYogore(state, here, Math.min(6000, getYogore(state, here) + 3000));
  }
  return battle;
}

export function huntReward(level: number, rng: Roll) {
  const tier = Math.max(0, Math.min(5, level - 1));
  return {
    money: [1000, 2000, 5000, 10000, 15000, 30000][tier]!,
    joy: [1000, 1500, 2000, 2500, 3000, 4000][tier]!,
    favor: [10, 15, 20, 25, 30, 40][tier]! + rng.int([5, 5, 10, 10, 20, 20][tier]!),
    trust: [15, 20, 25, 30, 35, 40][tier]! + rng.int([5, 10, 10, 10, 20, 20][tier]!),
  };
}

export const adviceProduce = SEEDLINGS.filter(({ cropId }) => cropId >= 351 && cropId < 391);
type Advice = AdviceTopic & { key: string };

type AdviceRouter = Pick<DialogueRouter, "resolveIraiKojoDetailed">;

// Include the actual choices, answer semantics and narrative branch. A
// cancelled or reloaded prompt must not answer a new version of the topic.
function adviceKey(base: string, topic: AdviceTopic): string {
  const raw = JSON.stringify([topic.question, topic.options, topic.preferred, topic.fixed, topic.branch]);
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return base + "-" + (hash >>> 0).toString(36);
}

/** Preview the original IRAI16 return slots on a private stream. Never
 * consume a settlement roll while opening the picker. AI keeps its existing
 * topic selection, answer rules and pre/post dialogue. */
export function adviceFor(state: Readonly<GameState>, slot: CommissionSlot, router?: AdviceRouter): Advice {
  const { TALENT: talents, ABL: skills, CFLAG: flags } = state.charas[slot.clientId]!.state;
  const personality = flags[CFLAG_ID.性格傾向] ?? 0;
  const byType = (fallback: number, ...choices: number[]) => choices[personality - 1] ?? fallback;
  const seed = slot.sub ?? (slot.acceptedDay * 7919 + slot.iraiId);
  const rng = createRng(seed);
  const any = () => 1 + rng.int(3);
  const season = state.time.season ?? 1;
  const base = `advice-${slot.iraiId}-${seed}-${season}`;
  const original = allowOriginalEffects(state);
  let excluded: readonly number[] = [];
  if (router?.resolveIraiKojoDetailed && original) {
    const random = createRng(seed);
    const read = (scene: string) => {
      const resolution = router.resolveIraiKojoDetailed!(slot.clientId, "TARGET", scene, slot.iraiId, state, random);
      return resolution.status === "resolved" ? resolution.advice : undefined;
    };
    const rate = read("口上委託率");
    if (rate?.kind === "rate" && rate.percent > random.int(100)) {
      const topic = read("口上専用");
      if (topic?.kind === "topic") return { ...topic, key: adviceKey(base + "-personal", topic) };
    } else if (rate?.kind === "rate") {
      excluded = rate.excluded;
    }
  }
  const topics: { id: number; topic: AdviceTopic }[] = [];
  const add = (id: number, question: string, choices: string, preferred: number, fixed = false) => {
    if (!excluded.includes(id)) topics.push({ id, topic: { question, options: choices.split("/"), preferred, fixed } });
  };
  const battle = skills[ABL_ID.战斗能力] ?? 0;
  if ((original ? adviceCombatBand(slot.clientId) : battle) > 0) {
    add(1, "新的符卡该怎么设计才好呢？", "重视外观的美丽弹幕/杀意外露的鬼畜弹幕/令人幻惑的不思议弹幕", byType(3, 1, 2, 2, 1));
    add(2, "新的符卡该怎么设计才好呢？", "分散弹幕/封位弹幕/诱导弹幕", byType(1, 3, 2, 1, 3));
  }
  const tolerance = talents[TALENT_ID.酒耐性] ?? 0;
  if (tolerance > 0) {
    add(3, "今天的晚酌怎么办？", "在啤酒中深醉/喝微甜的香甜酒/今日禁酒！", tolerance > 2 ? 1 : byType(2, 3, 1, 1, 3));
    add(4, "今天的晚酌喝什么好呢？", "啤酒/葡萄酒/日本酒", byType(1, 2, 3, 1, 2));
  }
  if ((skills[ABL_ID.教養] ?? 0) > 0) {
    add(5, "读哪一本新书好呢？", "流行的轻小说/严肃的纯文学/狂人奇书", any());
    add(6, "读哪一本新书好呢？", "恋爱小说/推理小说/科幻小说", any());
  }
  add(7, "房间里放哪种香料比较好？", "简单的消臭剂/芳香精油/现在的气味就很好", talents[TALENT_ID.調合知識] || talents[TALENT_ID.妖精] ? 2 : 1);
  add(8, "房间里放哪种香料比较好？", "清新系/醇厚系/浓郁系", any());
  add(9, "哪种东方曲最好呢？", "果然是 Boss 曲！/道中曲！/旧作曲也很棒！", battle >= 5 ? 1 : 1 + rng.int(2));
  add(10, "想转换心情该听哪种音乐呢？", "时尚的爵士乐/超酷的摇滚乐/苦涩的经典乐", any());
  add(11, "该换什么样的衣服呢？", "崭新的时尚搭配/沉稳的休闲搭配/喜欢现在的服装", 3);
  add(12, "该换什么样的衣服呢？", "可爱的连衣裙/酷酷的敞领衬衫/吊带背心", 3);
  add(13, "想剪头发，什么发型好呢？", "喜欢现在的发型/马尾/短发", (talents[TALENT_ID.自尊心] ?? 0) > 0 ? 1 : 2 + rng.int(2));
  if (!original || canAskAboutPrayer(slot.clientId)) add(14, "去哪里祈愿最好呢？", "博丽神社/守矢神社/命莲寺", any(), true);
  add(15, "很在意肚子上的肉，该怎么办呢？", "每天节食！/健康地运动！/药力！",
    talents[TALENT_ID.大胃王] ? 1 : !battle ? 2 : talents[TALENT_ID.調合知識] ? 3 :
    (skills[ABL_ID.料理技能] ?? 0) >= 3 ? 1 : battle <= 3 ? 2 : byType(2, 1, 2, 1, 2), true);
  const seasonal = (id: number, question: string, groups: string[][]) => {
    const correct = any();
    const choices = [0, 1, 2].map((i) => {
      // Autumn's second decoy is from summer. In winter keep the modern
      // cyclic fallback for flowers (upstream indexes nonexistent seasons).
      const group = groups[original && season === 3 && i === 2 ? 1 : (season - 1 + i) % 4]!;
      return group[rng.int(original ? 3 : group.length)]!;
    });
    const answer = choices.shift()!;
    choices.splice(correct - 1, 0, answer);
    add(id, question, choices.join("/"), correct, true);
  };
  if (season !== 4) seasonal(16, "家庭菜园里种什么呢？", [35, 36, 37, 38].map(group =>
    adviceProduce.filter(it => Math.floor(it.cropId / 10) === group).map(it => it.cropName)));
  seasonal(17, "花盆里种什么呢？", [["郁金香", "秋牡丹", "紫罗兰"], ["喇叭花", "桔梗", "百合"],
    ["波斯菊", "菊花", "赏月草"], ["雏菊", "水仙", "雪花莲"]]);
  add(18, "下个假期做什么呢？", "外出散步/上街购物/在家无所事事", byType(2, 1, 1, 3, 2));
  add(19, "感觉最近人气下降了……", "没有那回事！/磨炼自己吧！/只有脱一个选择了", byType(1 + rng.int(2), 2, 2, 1, 2), true);
  add(20, "最近打不起精神啊……", "好好睡一觉/散散心吧/斗魂注入掌！！", byType(2, 3, 3, 2, 1), true);
  add(21, "最初的伙伴该选哪一个？", "草系/火系/水系", any());
  add(22, "让它进化成哪个属性呢？", "水系/电系/火系", any());
  if (original) {
    const gift = drawGiftAdvice(state, slot.clientId, rng, topics.length, excluded);
    if (gift) return { ...gift.topic, key: adviceKey(base + "-gift-" + gift.friend, gift.topic) };
  }
  // An invalid author-supplied exclusion of the entire generic bank
  // falls back to the deterministic built-in bank with no authored effects.
  if (!topics.length && router) return adviceFor(state, slot);
  const index = rng.int(topics.length);
  const { id, topic } = topics[index]!;
  if (original) personalizeAdvice(state, slot.clientId, id, topic, rng);
  return { ...topic, key: adviceKey(base + "-" + index, topic) };
}

export function resolveAdvice(state: GameState, slot: CommissionSlot, answer: string, rng: Roll, router?: AdviceRouter) {
  const topic = adviceFor(state, slot, router);
  const pick = topic.options.findIndex((_, i) => answer === `${topic.key}-${i}`);
  if (pick < 0) return undefined;
  if (topic.branch !== undefined) setTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, topic.branch);
  // 4..6 identify the only wrong answer. 7 and 8 are all right / all wrong.
  const expected = topic.preferred <= 3 ? pick + 1 === topic.preferred
    : topic.preferred <= 6 ? pick + 4 !== topic.preferred : topic.preferred === 7;
  const reverse = topic.preferred <= 3 && !topic.fixed && rng.int(6) === 0;
  const success = expected !== reverse;
  const outcome = success ? (reverse ? 2 : 1) : reverse ? -2 : -1;
  const intimacy = state.charas[slot.clientId]!.state.ABL[ABL_ID.親密] ?? 0;
  const joy = success ? (reverse ? 2000 + intimacy * 100 : 500 + intimacy * 50)
    : reverse ? 100 + intimacy * 10 : 50 + intimacy * 5;
  const exp = state.master.state.EXP;
  exp[EXP_ID.会話経験] = (exp[EXP_ID.会話経験] ?? 0) + (success ? (reverse ? 10 : 5) : reverse ? 1 : 0);
  setTflag(state, TFLAG_ID.SELECTCOM的分岐, outcome);
  if (success) setTflag(state, TFLAG_ID.好感度BONUS, intimacy * (reverse ? 10 : 5));
  applySourceCheck(state, slot.clientId, { [SOURCE_ID.歓楽]: joy, [SOURCE_ID.反感]: success ? 0 : reverse ? 50 : 100 },
    0, success ? (reverse ? 5 : 2) : 0);
  const reaction = success ? (reverse ? "意外的回答让对方眼前一亮！" : "对方很满意这个建议！")
    : reverse ? "对方对这个老套的回答感到失望……" : "对方对这个回答不太满意……";
  return { success, text: `「${topic.question}」\n你回答「${topic.options[pick]}」。${reaction}` };
}
