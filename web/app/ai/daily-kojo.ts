import type { KojoResolution } from "../../../modernization/runtime/kojo/types.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { resolveActiveKojoVariantCode } from "../../../modernization/runtime/kojo/variant-selection.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import catalogBundle from "../game/kojo.catalog.bundle.json";

const catalog = catalogBundle.byChara as Record<string, { defaultVariantId?: string; variants?: Record<string, unknown> }>;

export function activeVoiceVariant(state: Readonly<GameState>, target: number): string {
  const entry = catalog[String(target)];
  return resolveActiveKojoVariantCode(state, target, Object.keys(entry?.variants ?? {}), entry?.defaultVariantId ?? "0");
}

// Index the selected *result*, never call the router again. Fingerprints are
// ordered fragments of a single branch, not lines to splice into other routes.
type DailySource = {
  target: number;
  variant: string;
  source: string;
  match: readonly string[];
  /** A rewrite can keep the gag without reusing any of its original lines. */
  echo?: RegExp;
} & (
  | { treatment: "original"; direction?: never }
  | { treatment: "adapt" | "voice"; direction: string }
);

export const DAILY_SOURCES: readonly DailySource[] = [
  { target: 1, variant: "0", source: "M_KOJO_MESSAGE_COM_K1_300_1:167",
    match: ["果然还是算了", "话到嘴边又咽下了"], treatment: "original" },
  { target: 1, variant: "2", source: "M_KOJO_少女之梦_MESSAGE_COM_K1_300_1:896",
    match: ["你刚刚讲到哪里了", "忍不住就发了个呆", "打了个哈欠"], treatment: "adapt",
    echo: /^(?=.*哈欠).*(?:讲到哪|说到哪|没听清)/su,
    direction: "灵梦听漏了半截，问刚才讲到哪儿，哈欠出卖了她。把话头还给对方，别替他补那半截。" },
  { target: 1, variant: "2", source: "M_KOJO_少女之梦_MESSAGE_COM_K1_300_1:885",
    match: ["还有这样的事情呢", "兴趣缺缺"], treatment: "voice",
    direction: "嘴上随声应着，兴致淡淡的，从应声的节奏里听出来就够了。" },
  { target: 1, variant: "2", source: "M_KOJO_少女之梦_MESSAGE_COM_K1_300_1:893",
    match: ["是哦……然后呢", "礼貌性的询问"], treatment: "voice",
    direction: "只是礼貌地把话头递回去，别突然兴致高涨，也不必另开话题。" },
  { target: 1, variant: "3", source: "M_KOJO_YURI百合_MESSAGE_COM_K1_300_1:985",
    match: ["清闲的日子真好", "要是供奉也多一点就更好了"], treatment: "adapt",
    echo: /^(?=.*(?:清闲|悠闲|闲着)).*(?:供奉|香火|赛钱)/su,
    direction: "让灵梦先舒舒服服地享受清闲，过一会儿才想起供奉也能多些就好了。别向眼前的人讨钱。" },
  { target: 1, variant: "3", source: "M_KOJO_YURI百合_MESSAGE_COM_K1_300_1:997",
    match: ["神社离村落太远的原因吗", "总是没什么人来参拜"], treatment: "adapt",
    echo: /^(?=.*(?:路远|太远|路程)).*(?:香客|参拜)/su,
    direction: "灵梦拿神社到村里的路程琢磨参拜客少的原因。留在猜测上，别讲成经营方案。" },
  { target: 11, variant: "0", source: "M_KOJO_MESSAGE_COM_K11_300_1:560",
    match: ["不骑上扫帚我也是可以飞的", "那么为什么骑着扫帚飞", "魔法使就是该用扫帚飞啦"], treatment: "original" },
  { target: 11, variant: "0", source: "M_KOJO_MESSAGE_COM_K11_300_1:484",
    match: ["霧雨魔法店是干嘛的", "从自来水工程到消灭妖怪", "只要付够成功委托的费用"], treatment: "original" },
  { target: 11, variant: "0", source: "M_KOJO_MESSAGE_COM_K11_300_1:607",
    match: ["冰属性的极限火花", "威力没有增加", "再试试看吧"], treatment: "adapt",
    echo: /^(?=.*冰).*(?:极限火花|魔炮)/su,
    direction: "魔理沙试过给极限火花加冰属性，威力好像没变，兴致倒没减。只聊这次扑空，不现场施法或发明原因。" },
  { target: 11, variant: "0", source: "M_KOJO_MESSAGE_COM_K11_300_1:572",
    match: ["星座占卜和弹幕", "详情请到我的店里咨询", "如果能在家中找到我"], treatment: "adapt",
    echo: /^(?=.*弹幕).*(?:占卜|算命|运气|运势)/su,
    direction: "魔理沙推销拿弹幕算运气的新占卜，最后才漏出在店里碰上她本人才算走运。笑点停在这里，别真的占卜或发出行动邀请。" },
  { target: 11, variant: "1", source: "M_KOJO_雾雨迷境_MESSAGE_COM_K11_300_1:634",
    match: ["身上藏了一堆东西", "怎么会，怎么会ZE"], treatment: "original" },
  { target: 17, variant: "1", source: "M_KOJO_MAS式百合_MESSAGE_COM_K17_300_1:808",
    match: ["没有听到自己说话吗", "头也不回地继续梳理人偶的头发"], treatment: "original" },
  { target: 17, variant: "1", source: "M_KOJO_MAS式百合_MESSAGE_COM_K17_300_1:811",
    match: ["手很漂亮", "大概如此吧", "漫不经心地重复"], treatment: "voice",
    direction: "轻轻接过对方的措辞，兴致很淡，不替对方编一句赞美。" },
  { target: 17, variant: "1", source: "M_KOJO_MAS式百合_MESSAGE_COM_K17_300_1:823",
    match: ["孤独的正直者", "在黑夜中死去", "摆弄着人偶的发丝"], treatment: "original" },
  { target: 17, variant: "1", source: "M_KOJO_MAS式百合_MESSAGE_COM_K17_300_1:834",
    match: ["上海！", "蓬莱！", "好奇地围着你打转", "她们还真是活泼"], treatment: "adapt",
    echo: /^(?=.*上海)(?=.*蓬莱).*(?:围|绕|转圈)/su,
    direction: "上海和蓬莱先好奇地围着对方打转，让两只人偶的热络衬出爱丽丝的安静。不要替主人解释心理或让玩家作答。" },
  { target: 120, variant: "0", source: "M_KOJO_MESSAGE_COM_K120_300_1:36",
    match: ["我一个人就是一对的狛犬", "性格其实也分两个人", "当然是开玩笑啦"], treatment: "adapt",
    echo: /^(?=.*(?:一对|两个我|两份)).*(?:狛犬|性格)/su,
    direction: "阿吽从一人就是一对狛犬说到性格也许有两份，自己憋不住揭晓是玩笑。别写成真有两个身体或人格。" },
  { target: 120, variant: "1", source: "M_KOJO_EGG_MESSAGE_COM_K120_300_1:5900",
    match: ["所有神社寺庙都一视同仁", "博丽神社是绝对的第一名"], treatment: "original" },
  { target: 120, variant: "1", source: "M_KOJO_EGG_MESSAGE_COM_K120_300_1:5889",
    match: ["打扫神社的任务", "连灰尘都要防住"], treatment: "adapt",
    echo: /^(?=.*(?:灰尘|尘土)).*(?:防住|守护|入侵)/su,
    direction: "阿吽把替灵梦打扫神社也算作守卫的职责，连灰尘都要挡住。让她认真地为此骄傲。" },
  { target: 120, variant: "1", source: "M_KOJO_EGG_MESSAGE_COM_K120_300_1:5981",
    match: ["普通人屋顶上的狛犬", "自家屋顶上守护安全", "狛犬和风狮爷有本质区别"], treatment: "original" },
];

export function recentlyPerformed(source: DailySource, turns: readonly string[]): boolean {
  return source.treatment !== "voice" && turns.some(turn =>
    source.match.every(fragment => turn.includes(fragment)) || source.echo?.test(turn));
}

export function dailySource(target: number, variant: string, resolution: KojoResolution | undefined,
  events: readonly ObservationEvent[]): DailySource | undefined {
  if (!resolution || resolution.status !== "resolved" || resolution.diagnostics.length
    || resolution.unsupportedEffects.length || resolution.unsupportedPredicates.length
    || ("pending" in resolution && resolution.pending)) return;
  const lines = events.filter(event => event.kind === "DIALOGUE_LINE");
  if (!lines.length || lines.length !== resolution.lines.length || lines.some((line, index) =>
    line.charaNum !== target || line.text !== resolution.lines[index]!.text)) return;
  const text = lines.map(line => line.text).join("\n");
  const matches = DAILY_SOURCES.filter(source => {
    if (source.target !== target) return false;
    let offset = 0;
    return source.match.every(fragment => {
      const at = text.indexOf(fragment, offset);
      if (at < 0) return false;
      offset = at + fragment.length;
      return true;
    });
  });
  // A different variant's curated branch cannot re-enter as a generic hit.
  if (matches.length) return matches.find(source => source.variant === variant);

  // Keep a short setup and its reversal together locally. These lines never
  // become model instructions or additional examples. Be conservative about
  // speaker changes, unfinished staging and ambiguous one-line observations.
  if (lines.length < 2 || lines.length > 4 || text.length > 240
    || lines.some((line, i) => line.form !== resolution.lines[i]!.form
      || !/^「[^「」\r\n{}%：:]+」$/u.test(line.text.trim()))) return;
  const setup = lines[0]!.text.trim().slice(1, -1);
  const payoff = lines.at(-1)!.text.trim().slice(1, -1).replace(/^[.…、，\s]+/u, "");
  const selfAnswer = /[？?]$/u.test(setup) && /^(?:因为|当然是|答案是|那当然)/u.test(payoff);
  const reversal = /^(?:才怪|骗你的|开玩笑|说笑|不对[，、。！]|等(?:等|一下)[，、。！…]|准确地说|不过嘛|倒是|才不是|其实呢|才[、，]才没|啊[、，]除了|但是没)/u.test(payoff)
    || /(?:开玩笑|说笑|骗你的|才怪)(?:的|而已|啦|了|哦|哟|呢|啊)*[。！!…～]*$/u.test(payoff);
  if (!selfAnswer && !reversal) return;
  return { target, variant, source: "local-reversal", treatment: "original", match: lines.map(line => line.text) };
}
