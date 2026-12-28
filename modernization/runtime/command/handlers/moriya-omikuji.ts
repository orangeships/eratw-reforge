/** COMF435 守矢神签. */

import type { CommandContext, HandlerEntry } from "../types.js";
import type { PromptAnswer, PromptSpec } from "../prompt.js";
import { pickOne } from "../prompt.js";
import { cloneGameState } from "../../state/game-state.js";
import { addItem, itemCount, ITEM_ID, removeItem } from "../../state/items.js";
import { atPlayerBase } from "../../world/location-predicates.js";
import { setSlotLocation } from "../../world/room-id-location.js";
import { startDate } from "../../world/date-session.js";
import {
  BASE_ID, CFLAG_ID, TALENT_ID,
  EXP_ID,
  FLAG_ID,
  advanceTimeTicks,
} from "../../state/settlement.js";
import { pay } from "../../state/money.js";
import { getTflag, setTflag, TFLAG_ID } from "../../state/tflag.js";
import type { ObservationEvent } from "../../../schemas/types.js";

const LOCATION = "守矢神社:社務所";
const OPEN_MINUTE = 600;
const CLOSE_MINUTE = 1200;
const BIT_SPECIAL_DRAWN = 1 << 3;
const BIT_SPECIAL_STAT = 1 << 4;
const BOX_SIZE = 300;
const FORTUNE_SKIP_THRESHOLDS: Readonly<Record<number, number>> = { 1: 130, 2: 130, 3: 60, 4: 60, 5: 25 };

type Payment = {
  id: string;
  label: string;
  yen: number;
  chips: number;
  seals: number;
  draws: number;
};

const PAYMENTS: readonly Payment[] = [
  { id: "pay:yen:1", label: "3000 日元，单抽", yen: 3000, chips: 0, seals: 0, draws: 1 },
  { id: "pay:chips:1", label: "20 筹码，单抽", yen: 0, chips: 20, seals: 0, draws: 1 },
  { id: "pay:seals:1", label: "5 张守矢守札，单抽", yen: 0, chips: 0, seals: 5, draws: 1 },
  { id: "pay:yen:10", label: "27000 日元，十连抽", yen: 27000, chips: 0, seals: 0, draws: 10 },
  { id: "pay:chips:10", label: "180 筹码，十连抽", yen: 0, chips: 180, seals: 0, draws: 10 },
  { id: "pay:seals:10", label: "50 张守矢守札，十连抽", yen: 0, chips: 0, seals: 50, draws: 10 },
];

function nowMinute(ctx: CommandContext["state"]): number {
  return ((Math.trunc(ctx.time.tickValue) % 1440) + 1440) % 1440;
}

function freshBox(): number[] {
  return Array.from({ length: BOX_SIZE }, (_, value) => value);
}

function selections(answer: PromptAnswer | undefined): readonly (number | string)[] {
  return answer?.kind === "pick_sequence" ? answer.values : answer?.kind === "pick_one" ? [answer.value] : [];
}

function paymentOptions(state: CommandContext["state"]): PromptSpec {
  const seals = itemCount(state, ITEM_ID.守矢之守札);
  const intro = ((state.flagStore[FLAG_ID.おみくじ] ?? 0) & 4) ? "" : "守矢神签，绝赞贩卖中！\n「一定能让你捞回本哦。」接待员笑着指了指布施箱。\n";
  return pickOne(intro + `手持 ${state.money} 円 · ${state.casinoChips ?? 0} 筹码 · ${seals} 张守札\n这次怎么抽？`, [
    ...PAYMENTS.map((payment) => ({
      id: payment.id,
      label: payment.label,
      disabled: state.money < payment.yen || (state.casinoChips ?? 0) < payment.chips || seals < payment.seals,
    })),
    { id: "cancel", label: "算了" },
  ]);
}

// COM435's handover / PRINTDATAW suspense and FOTUNE_MORIYA's prize scenes.
// Flavor is derived from the drawn slip, so presentation consumes no extra RNG.
const REVEAL_LINES = [
  "「那么，结果是……」", "「唔唔，这个是……」", "「会是什么呢，会是什么呢？」",
  "「哎呀呀，抽到这个了吗。」", "「奇怪的文字呢……啊，上下拿反了。」", "「……？……！？」",
] as const;

function prizeScene(value: number, result: string): string[] {
  if (value === 0) return [
    "接待员的笑容僵了一下，随即赶紧重新堆起笑脸。",
    "「恭喜恭喜！中特等奖了！」",
    "「来，请放心服用，水也为你准备好了。」",
    "将药和水一起咽下，力量从体内不断涌出。",
    "等那股感觉消退，身体似乎变得更有余裕了。",
    result,
    "「这个箱子的特等奖已经开出了。」",
    "「下次抽签时，可以选择换一个新箱子哦。」",
  ];
  if (value <= 3) return [
    "接待员仔细确认签面，然后郑重地递来一张约会券。",
    "「恭喜获得一等奖！」",
    "「准备好了的话，请再来打招呼吧。」", result,
  ];
  if (value <= 8) return [
    "「二等奖，是早苗大人带来的幸福之奇迹！」",
    "柔和的祝福笼罩下来，心情平静了，连身体也轻快了许多。",
    "「不过，做了过分的事情还是会惹人生气的。」",
    "「奇迹也不是万能的哦。」", result,
  ];
  if (value <= 14) return [
    "「三等奖，守矢新人训练营的优待券！」",
    "「使用期限刚好就在今天，我们这就开始吧。」",
    "还没来得及解释接下来的安排，就被热情地领向了训练场……",
    "一番密集指导结束后，虽然有些恍惚，却确实掌握了新的诀窍。", result,
  ];
  if (value <= 24) return [
    "「四等奖！」",
    "「神奈子大人秘藏的甜酒、浊酒、清酒，还有鬼杀酒。」",
    "「请仔细品尝吧！」",
    "接过沉甸甸的酒瓶，瓶身碰撞，发出清脆的声响。", result,
  ];
  if (value <= 39) return [
    "「五等奖！」",
    "「精疲力竭的时候，就靠这份礼包熬过去吧！」",
    "接待员搬来精力剂、大回复药、药水和一大包饮料。",
    "光是抱着它们，手臂就已经有些酸了……", result,
  ];
  if (value <= 59) return [
    "「六等奖。」",
    "「奖品是……恋爱惊喜礼包呢。」",
    "接待员把包好的礼包推到面前，又低头确认了一遍签上的字样。", result,
  ];
  if (value <= 89) return [
    "「七等奖！」",
    "「把收获的喜悦带回家吧，这是蔬菜苗礼包！」",
    "一株株幼苗被仔细装进袋子。",
    "至于最后会长出什么，就等亲手种下以后再说了。", result,
  ];
  if (value <= 129) return [
    "「八等奖！」",
    "「吃过一次就停不下来的巧克力点心，请收下吧！」",
    "接待员递来一整盒黑雷神巧克力。", result,
  ];
  if (value <= 199) return [
    "「这个是特别奖——刷帚！」",
    "「可不是普通的刷帚哦，集齐十个就能换金刷帚！」",
    ...(result.includes("集齐")
      ? ["「恭喜，已经集齐十个了！」", "接待员收好刷帚，递来了金光闪闪的金刷帚。"]
      : ["接待员认真数了数已经收集的刷帚，鼓励你朝金刷帚继续努力。"]),
    result,
  ];
  return [
    "接待员满脸笑容地把签递了回来。",
    "【守矢之守札】\n积攒五枚，额外赠送一抽。\n不保证利益。——守矢神社",
    "说得这么拐弯抹角，这不就是落空了吗……",
    "「下次一定会抽到更好的，加油，加油！」", result,
  ];
}

const shrineMembers = [31, 32, 33];
function memberName(state: CommandContext["state"], id: number): string {
  return state.charas[id]?.callName || ["早苗", "神奈子", "诹访子"][id - 31]!;
}

// Earlier builds wrote a prize to the active-date flag. A detached value
// without a date or companion is an unredeemed ticket in those saves.
function ticket(state: CommandContext["state"]) {
  const active = state.flagStore[FLAG_ID.守矢神簽約会的対象] ?? 0;
  if (state.dateSession || state.flagStore[FLAG_ID.デート相手] || state.charas[active]?.state.CFLAG[CFLAG_ID.同行]) return 0;
  const id = state.flagStore[FLAG_ID.守矢约会権] ?? active;
  return shrineMembers.includes(id) ? id : 0;
}

function redeem(ctx: CommandContext, id: number) {
  const state = cloneGameState(ctx.state);
  const partner = state.charas[id]!;
  state.flagStore[FLAG_ID.守矢约会権] = 0;
  state.flagStore[FLAG_ID.守矢神簽約会的対象] = id;
  const lines = ["「请稍等一下！」里面传来了招呼声。"];
  const s = partner.state;
  if (s.CFLAG[CFLAG_ID.睡眠] || s.CFLAG[CFLAG_ID.衰弱]) {
    s.CFLAG[CFLAG_ID.睡眠] = s.CFLAG[CFLAG_ID.衰弱] = 0;
    s.BASE[BASE_ID.体力] = Math.trunc((s.MAXBASE[BASE_ID.体力] ?? 0) / 2);
    s.TALENT[TALENT_ID.心情] = -1;
    lines.push("「啊、让您久等了。」对方看上去还有些困倦。");
  }
  const home = atPlayerBase(state, 0);
  if (home) for (const slot of Object.values(state.charas)) {
    if (slot.state.CFLAG[CFLAG_ID.同行]) slot.state.CFLAG[CFLAG_ID.同行] = 0;
  }
  setSlotLocation(partner, state.master.location);
  state.master.state.CFLAG[CFLAG_ID.同行] = s.CFLAG[CFLAG_ID.同行] = home ? 180 : 60;
  if (!home) startDate(state, { partner: id, source: "legacy" });
  lines.push(`使用了与${memberName(state, id)}的约会券。` + (home ? "接下来可以一起行动三小时。" : "约会开始了。"));
  return { state, outcome: "ok" as const, events: [
    ...lines.map(text => ({ kind: "NARRATION" as const, timestamp: ctx.now(), text })), ...advanceTimeTicks(state, 3),
  ] };
}

type Draw = { value: number; notices: string[]; substitute?: string };
type Lottery = { payment: Payment; useCharm: boolean; draws: Draw[]; box: number[]; special: boolean; luck: number };
type Plan = Lottery | { redeem: number } | null;

// Replay only the box and the choice sequence. Opening a prompt cannot debit
// money, advance the clock, apply a prize or mutate the persisted box.
function* planLottery(ctx: CommandContext): Generator<PromptSpec, Plan, string> {
  const state = ctx.state;
  const right = ticket(state);
  if (right) {
    const decision = yield pickOne("还持有一张守矢神社的约会券。", [
      { id: "redeem", label: "行使和" + memberName(state, right) + "的约会权",
        disabled: !state.charas[right] || !!state.charas[right]?.state.CFLAG[CFLAG_ID.出禁] },
      { id: "draw", label: "继续抽签" }, { id: "cancel", label: "返回" },
    ]);
    if (decision === "redeem") return { redeem: right };
  }
  const payId = yield paymentOptions(state);
  const payment = PAYMENTS.find(entry => entry.id === payId)!;
  let useCharm = false;
  if (payment.draws === 1 && !payment.seals && itemCount(state, ITEM_ID.開運大紋) > 0) {
    useCharm = (yield pickOne("要使用兔符「开运大纹」吗？", [
      { id: "charm:use", label: "使用（最多跳过 5 张七等奖或更差的签）" },
      { id: "charm:keep", label: "保留兔符，正常抽签" },
    ])) === "charm:use";
  }
  let box = state.moriyaOmikujiBox?.slice() ?? freshBox();
  let special = !!((state.flagStore[FLAG_ID.おみくじ] ?? 0) & BIT_SPECIAL_DRAWN);
  let luck = getTflag(state, TFLAG_ID.幸運補正);
  const draws: Draw[] = [];
  for (let i = 0; i < payment.draws; i++) {
    const notices: string[] = [];
    if (special && box.length) {
      const answer = yield pickOne(`第 ${i + 1} 抽前，这个签箱已经开出特等奖，还剩 ${box.length} 根签。要换箱吗？`, [
        { id: "box:continue", label: "继续抽这个箱子" },
        { id: "box:new", label: "换一个新的签箱" },
      ]);
      if (answer === "box:new") {
        box = freshBox();
        special = false;
        notices.push("「那么就更换签箱吧。」接待员收起旧箱，搬来一个新签箱。");
      }
    }
    function take() {
      if (!box.length) {
        box = freshBox();
        special = false;
        notices.push("「这一箱已经抽完了，请稍等。」接待员准备好了新的签箱。");
      }
      return box.splice(ctx.rng.int(box.length), 1)[0]!;
    }
    let value = take();
    for (let skip = 0; useCharm && skip < 5 && value >= 60; skip++) {
      notices.push("兔符「开运大纹」发动，跳过了一张低等奖签！");
      value = take();
    }
    while (value >= (FORTUNE_SKIP_THRESHOLDS[luck] ?? Infinity)) {
      luck--;
      notices.push("博丽神签的好运生效，又抽了一根签。");
      value = take();
    }
    if (value === 0) special = true;
    const draw: Draw = { value, notices };
    if (value >= 1 && value <= 3 && state.charas[value + 30]?.state.CFLAG[CFLAG_ID.出禁]) {
      draw.substitute = yield pickOne(`第 ${i + 1} 抽中了一等奖！可惜${memberName(state, value + 30)}现在无法赴约。要换什么？`, [
        { id: "refund", label: "返还 3000 円" },
        ...shrineMembers.map(id => ({ id: String(id), label: memberName(state, id) + "的约会权",
          disabled: !state.charas[id] || !!state.charas[id]?.state.CFLAG[CFLAG_ID.出禁] })),
        { id: "seals", label: "不需要约会券，领取 50 张守矢守札" },
      ]);
    }
    draws.push(draw);
  }
  return { payment, useCharm, draws, box, special, luck };
}

function lottery(ctx: CommandContext): Plan | PromptSpec {
  const steps = planLottery(ctx);
  let step = steps.next();
  for (const value of selections(ctx.promptAnswer)) {
    if (step.done || value === "cancel" || !step.value.options.some(o => !o.disabled && o.id === value)) return null;
    step = steps.next(String(value));
  }
  return step.value;
}

function checkMoriya(ctx: CommandContext): { ok: true } | { ok: false; reason: { kind: "precondition"; message: string } } {
  const minute = nowMinute(ctx.state);
  const active = ctx.state.flagStore[FLAG_ID.守矢神簽約会的対象];
  if (active && (ctx.state.dateSession?.partner === active || ctx.state.charas[active]?.state.CFLAG[CFLAG_ID.同行]))
    return { ok: false, reason: { kind: "precondition", message: "现在可不是抽签的时候，约会的时间一分一秒也不能浪费哦！" } };
  if (ctx.state.master.location !== LOCATION) return { ok: false, reason: { kind: "precondition", message: "需要在守矢神社社务所抽签。" } };
  if (minute < OPEN_MINUTE || minute > CLOSE_MINUTE) return { ok: false, reason: { kind: "precondition", message: "社务所目前不营业。" } };
  if ((ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) return { ok: false, reason: { kind: "precondition", message: "时间停止中不能抽签。" } };
  if ((ctx.state.master.state.BASE[BASE_ID.気力] ?? 0) <= 0) return { ok: false, reason: { kind: "precondition", message: "气力不足。" } };
  return { ok: true };
}

function awardRank(state: ReturnType<typeof cloneGameState>, value: number, substitute?: string): string {
  if (value === 0) {
    const stat = ((state.flagStore[FLAG_ID.おみくじ] ?? 0) & BIT_SPECIAL_STAT) === 0 ? BASE_ID.体力 : BASE_ID.気力;
    state.flagStore[FLAG_ID.おみくじ] = (state.flagStore[FLAG_ID.おみくじ] ?? 0) ^ BIT_SPECIAL_STAT | BIT_SPECIAL_DRAWN;
    state.master.state.MAXBASE[stat] = (state.master.state.MAXBASE[stat] ?? 0) + 50;
    return `特等奖：${stat === BASE_ID.体力 ? "体力" : "气力"}上限 +50`;
  }
  if (value <= 3) {
    if (substitute === "refund") {
      state.money += 3000;
      return "一等奖：返还 3000 円。";
    }
    if (substitute === "seals") {
      addItem(state, ITEM_ID.守矢之守札, 50);
      return "一等奖：改领守矢守札 ×50。";
    }
    const target = substitute ? Number(substitute) : value + 30;
    state.flagStore[FLAG_ID.守矢约会権] = target;
    return `一等奖：获得与${memberName(state, target)}约会的权利。再次中奖会替换未使用的约会券。`;
  }
  if (value <= 8) {
    for (const slot of Object.values(state.charas)) {
      slot.state.TALENT[TALENT_ID.心情] = 1;
      slot.state.BASE[BASE_ID.憤怒] = 0;
    }
    for (const id of [BASE_ID.体力, BASE_ID.気力, BASE_ID.精力, BASE_ID.TSP]) {
      const max = state.master.state.MAXBASE[id] ?? 0;
      if (max > 0) state.master.state.BASE[id] = max;
    }
    state.master.state.BASE[BASE_ID.酒気] = 0;
    return "二等奖：幸福的奇迹恢复了状态";
  }
  if (value <= 14) {
    const exp = state.master.state.EXP;
    const talk = exp[EXP_ID.会話経験] ?? 0, fight = exp[EXP_ID.戦闘経験] ?? 0, study = exp[EXP_ID.学習経験] ?? 0;
    const index = talk < fight && talk < study ? 0 : fight < study ? 1 : 2;
    const skill = [EXP_ID.会話経験, EXP_ID.戦闘経験, EXP_ID.学習経験][index]!;
    exp[skill] = (exp[skill] ?? 0) + 10;
    const teacher = state.charas[31 + index];
    if (teacher) teacher.state.EXP[skill] = (teacher.state.EXP[skill] ?? 0) + 5;
    advanceTimeTicks(state, 20);
    return `三等奖：${memberName(state, 31 + index)}亲自指导，${["会话", "战斗", "学习"][index]}经验 +10。`;
  }
  if (value <= 24) {
    for (const id of [56, 51, 52, 53]) addItem(state, id, 1);
    return "四等奖：幻想乡拼酒礼包";
  }
  if (value <= 39) {
    for (const [id, count] of [[502, 1], [503, 1], [507, 1], [510, 5], [500, 10], [251, 10]] as const) addItem(state, id, count);
    return "五等奖：健康补给礼包";
  }
  if (value <= 59) {
    for (const id of [40, 41, 250, 45, 49]) addItem(state, id, 1);
    return "六等奖：恋爱惊喜礼包";
  }
  if (value <= 89) {
    for (const id of [151, 152, 153, 161, 162, 163, 164, 171, 172, 173, 174, 181, 182, 183, 190]) addItem(state, id, 1);
    return "七等奖：蔬菜苗礼包";
  }
  if (value <= 129) {
    addItem(state, ITEM_ID.黑雷神巧克力, 20);
    return "八等奖：黑雷神巧克力 ×20";
  }
  if (value <= 199) {
    const flags = state.flagStore[FLAG_ID.おみくじ] ?? 0;
    const count = (flags >>> 5) & 15;
    if (count >= 9) {
      state.flagStore[FLAG_ID.おみくじ] = (flags & ~(15 << 5)) ^ (1 << 9);
      const skill = (flags & (1 << 9)) === 0 ? EXP_ID.料理経験 : EXP_ID.清掃経験;
      state.master.state.EXP[skill] = (state.master.state.EXP[skill] ?? 0) + 1;
      return "九等奖：集齐刷帚，获得金刷帚效果";
    }
    state.flagStore[FLAG_ID.おみくじ] = (flags & ~(15 << 5)) | ((count + 1) << 5);
    return `九等奖：刷帚收集进度 ${count + 1}/10`;
  }
  addItem(state, ITEM_ID.守矢之守札, 1);
  return "十等奖：守矢守札 ×1";
}

export const moriyaOmikujiHandlerEntry: HandlerEntry = {
  commandNo: 435,
  gateStatus: "complete",
  stagedPrompt: true,
  prompt(ctx) {
    if (!checkMoriya(ctx).ok) return null;
    const plan = lottery(ctx);
    return plan && "kind" in plan ? plan : null;
  },
  execCheck: (ctx) => {
    const result = checkMoriya(ctx);
    return result.ok ? { ok: true } : result;
  },
  handler: (ctx) => {
    const plan = checkMoriya(ctx).ok ? lottery(ctx) : null;
    if (!plan || "kind" in plan) return { state: cloneGameState(ctx.state), events: [], outcome: "noop" };
    if ("redeem" in plan) return redeem(ctx, plan.redeem);
    const { payment, useCharm, draws, box, special, luck } = plan;
    const next = cloneGameState(ctx.state);
    if (ticket(next)) {
      next.flagStore[FLAG_ID.守矢约会権] = ticket(next);
      next.flagStore[FLAG_ID.守矢神簽約会的対象] = 0;
    }
    next.flagStore[FLAG_ID.おみくじ] = (next.flagStore[FLAG_ID.おみくじ] ?? 0) | (1 << 2);
    if (payment.yen) pay(next, payment.yen);
    next.casinoChips = Math.max(0, (next.casinoChips ?? 0) - payment.chips);
    removeItem(next, ITEM_ID.守矢之守札, payment.seals);
    if (useCharm) removeItem(next, ITEM_ID.開運大紋, 1);
    next.moriyaOmikujiBox = box;
    setTflag(next, TFLAG_ID.幸運補正, luck);
    const events: ObservationEvent[] = [];
    const narrate = (text: string) => events.push({ kind: "NARRATION", timestamp: ctx.now(), text });
    narrate(payment.yen ? "把钱投入布施箱，接待员笑着把签箱推到面前。" : payment.chips ? "付好了筹码，接待员笑着把签箱推到面前。" : "把守矢守札交给接待员，换来了抽签的机会。");
    for (const [draw, { value, notices, substitute }] of draws.entries()) {
      notices.forEach(narrate);
      narrate(`【守矢神签 · 第 ${draw + 1} / ${payment.draws} 抽】\n从箱子里抽出一根神签，递给接待员。`);
      narrate(`接待员低头端详着签上的文字。\n……\n${REVEAL_LINES[value % REVEAL_LINES.length]}`);
      const result = awardRank(next, value, substitute);
      events.push({
        kind: "NARRATION", timestamp: ctx.now(),
        text: substitute ? result : prizeScene(value, result).join("\n"),
        surface: "omikuji", tone: value <= 14 ? "auspicious" : value >= 200 ? "notice" : "plain",
      });
    }
    narrate("「非常感谢，欢迎下次再来！」接待员笑着送你离开签箱前。");
    if (!special) next.flagStore[FLAG_ID.おみくじ] &= ~BIT_SPECIAL_DRAWN;
    events.push(...advanceTimeTicks(next, 2 * payment.draws));
    return {
      state: next,
      events,
      outcome: "ok" as const,
    };
  },
};
