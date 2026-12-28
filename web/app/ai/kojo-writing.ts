import type { AiCharacterCard } from "./character-card.js";
import { attentionCue, followThrough, handoff, listeningCue, repetitionCue } from "./daily-attention.js";

/** Fixed craft guidance for daily L1 requests. These are editing
 * criteria, not a compulsory sequence of gestures or a lexical blacklist.
 *
 * H 场景有独立副本 `H_SCENE_BASE_WRITING_GUIDANCE`——两个 slot 的覆盖本来就分开存，
 * 这里只是把默认值也拆开，让 H 能独立演化而不牵动日常。 */
export const KOJO_WRITING_GUIDANCE = [
  "# 情境续写",
  "从上一刻接笔。场上谁还在等，谁的事被打断，哪件东西刚换了位置？挑与这次行动最有关的一件写清。不要重新介绍人物、地点或关系。",
  "以玩家能感知的现场为视角。把动作落到具体的人和物上，让角色照自己的目标行事。动作能让人多看出一层意思时再写，不用旁白翻译台词。",
  "亲疏写在措辞里。她愿意当面说到哪一步，什么事宁可自己动手，让她的性情与眼前关系决定。",
  "接住玩家明确说过的话，分清尝试和已发生的事实。动作有了可见的后果就把下一步留给玩家，别替玩家表态、行动或揣测心情。",
].join("\n");

export const DAILY_EXCHANGE_PROSE = [
  "不要把普通的生活交流写成有寓意的小故事，不要借题说理、升华主题或用金句收尾。",
  "双方已知的前因可以省掉。人物开口时按 character_card 的口气和习惯说话。不必复述对方的话，也不必每次都问回去。",
  "第三人称地文可以写眼前的动作和场景，别替玩家行动或凭空添道具。",
  "generation 的动机、表达和篇幅都只是参考，人物和现场优先。材料不够就早停。",
].join("\n");

export function requestedLook(lastReply?: string): boolean {
  return /(?:^|[。！？\n「“])(?:拿来|拿过来|递过来)?(?:给我|让我)(?:看看|瞧瞧|看一看|瞧一瞧)(?:吧|呀)?[。！？!?」”\s]*$/u.test(lastReply ?? "");
}

/** Choose one focus from information already admitted to this request.
 * Never quote card/history strings as instructions or sample gameplay RNG. */
interface DailyFocus {
  motive: string;
  correction?: string;
  brief: boolean;
  quiet: boolean;
  develop: boolean;
}

export function dailyExchangeFocus(input: {
  attentionTarget?: number;
  nearbyTurns?: readonly string[];
  formCue?: string;
  playerSpeech?: string;
  hasExchange: boolean;
  lastReply?: string;
  working: boolean;
  tense: boolean;
  tired?: boolean;
  hasBackground: boolean;
  card: Pick<AiCharacterCard, "interaction_habits" | "core_traits" | "self_image" | "intro">;
  seed: number;
}): DailyFocus {
  const { playerSpeech, card } = input;
  const direct = playerSpeech?.replace(/「[^」]*」|“[^”]*”/gu, "") ?? "";
  const { cue: boundary, quiet: wantsQuiet } = listeningCue(direct);
  const transfer = handoff(direct);
  const guessing = /(?:^|[，。！])(?:那)?你猜(?:猜|一猜|看|我|这|谁|是|[，。？！]|$)/u.test(direct);
  const question = !guessing && (/[？?]|怎么办|怎么(?:做|修|走|去|用|样|看|才)|为什么|哪[个里边天]|多少|几点|能否|能不能|可不可以|请教|吗[。！!\s]*$/u.test(direct)
    || (!boundary && /怎么|帮我/u.test(direct)));
  const focus = question
    ? "给她知道的答案，问了几件事就分别顾及。缺关键条件时直说缺什么。"
    : guessing ? "对方邀她猜一猜，猜错也有趣，别急着讲解。"
    : playerSpeech ? "挑她真正在意的地方接话。"
    : input.hasExchange ? "从上一回合接下去，聊完了也可以转开。"
    : "平常的碰面，从她眼下在意的小事说起。";

  // Only the final, visible request can suggest a pending handoff.
  // This is a conditional writing cue, never evidence of an item or transfer.
  const waiting = input.hasExchange && requestedLook(input.lastReply) && !transfer && !boundary && !question;
  const limit = transfer === "absent" ? (requestedLook(input.lastReply)
    ? "东西不在场，刚才主动要看的她这下怎么给自己找个台阶？" : "提到的东西不在场。")
    : transfer === "withheld" ? "对方没有允许她接手。让她用自己的方式保持距离，不触碰、不补物件的外观和做工。"
    : transfer === "offered" ? "按对方实际展示或递来的程度接话，别再索要，也别凭空补出细节。" : "";
  const state = input.tense ? "让当下的不快或戒备影响她肯谈到哪一步，不必在这一轮和解。"
    : input.working ? "她手头还有事，可以分心接话。别猜具体工种或进度。"
    : input.tired ? "她没多少余力了。让应声的时机或动作的幅度带出来，不报数值，不用主动诉苦。" : "";
  const fresh = waiting ? "" : repetitionCue(input.nearbyTurns ?? [], playerSpeech, !!(boundary || limit || question || state));
  const quiet = wantsQuiet && !question;
  // A short request for an explanation may need more room than a long greeting.
  const develop = /为什么|怎么(?:做|修|走|去|用|才|回事|办)|[？?][^？?\s]+[？?]|详细|仔细讲|细说|讲讲|展开说|接着讲|继续说/u.test(direct);
  const brief = !!(waiting || guessing || (!develop && (input.tired || boundary || limit ||
    (direct.trim().length > 0 && direct.trim().length <= 16))));
  const plan = (motive: string, correction = fresh): DailyFocus => ({ motive, correction, brief, quiet, develop });
  if (boundary || limit || question || guessing) return plan((question || guessing ? focus : "") + limit + boundary + state);
  const target = input.attentionTarget ?? 0;
  const direction = !playerSpeech && !waiting && input.lastReply && input.nearbyTurns?.[0] === input.lastReply
    ? followThrough(target, input.nearbyTurns)
    : attentionCue(state ? 0 : target, direct, waiting, !!state);
  // A concrete turn already has a subject. Don't add a second task to
  // perform a gesture, explain a feeling or hand the conversation back.
  if (waiting) return plan(direction + state + "上一句提出要看。没有展示时只写她怎样等，别替对方交付、检查或推断成因。");
  if (direction || state || fresh) return plan(direction + state || focus);
  if (input.formCue && input.hasExchange) return plan(focus, input.formCue);

  const angles: string[] = [];
  if (card.self_image) angles.push("从她怎么看自己来挑细节，不用自我介绍。");
  if (card.interaction_habits.length) angles.push("按她平时与人打交道的习惯，想想她会先做什么。");
  if (card.core_traits.length || card.intro.length) angles.push("让她的脾性和专长决定先留意什么，口头禅可以省。");
  if (!angles.length && input.hasBackground) angles.push("让近期经历影响她听出什么，不必讲出那段经历。");
  return plan(focus + (angles[rotationIndex(input.seed, angles.length)] ?? ""));
}

// Independent draws never supply a motive, a prop, an event or a speaker.
const DAILY_LENGTHS = ["极短，几个字能传达的意思就停在那里。", "简短，顺口接住眼前这一点就好，不用凑字数。", "平常，按话题的分量写，通常在 140 字以内。",
  "稍展，约 140–200 字。", "长篇，约 220–360 字。"] as const;
const DAILY_FORMS = [
  "以她说出口的话为主，接得快时不必穿插动作。",
  "眼前若有动作能代她表意，让第三人称地文承担那部分，台词不用再说一遍。",
  "从两人能听见或看见的变化里取材。环境没有变化就顺着话说。",
  "顺着她刚才说过的话或在做的事往下走，地文只写实际发生的变化。",
  "有些意思两人已经明白，话里可以留白。",
] as const;

export function dailyPresentation(focus: DailyFocus, input: {
  lengthSeed: number; formSeed: number; maxTokens: number;
  hasMaterial: boolean; lastReply?: string;
}) {
  const compact = focus.brief || input.maxTokens < 512;
  const canExpand = input.hasMaterial && input.maxTokens >= 1024 && (input.lastReply?.length ?? 0) < 200;
  // An incidental memory or an earlier reply alone needn't turn a new greeting into a scene.
  const tiers = compact ? [0, 1, 1] : !input.hasMaterial ? [0, 0, 1, 1, 1, 2]
    : canExpand ? [0, 1, 1, 2, 2, 2, 3, 3, 4, 4] : [0, 1, 1, 2, 2, 2, 3, 3];
  const tier = focus.quiet ? 0 : tiers[rotationIndex(input.lengthSeed, tiers.length)]!;
  const expression = focus.correction || (focus.quiet ? "可以只有地文，让安静持续下去。沿用在场景物，别添桌椅或道具。"
    : DAILY_FORMS[rotationIndex(input.formSeed, DAILY_FORMS.length)]);
  return { motive: focus.motive, expression, rhythm: DAILY_LENGTHS[tier] };
}

export function briefReactionRhythm(seed: number): string {
  return DAILY_LENGTHS[rotationIndex(seed, 2)]!;
}

/** H 场景的通用写法下限：在所有 H 分支都插入，包括时停与无意识——那两个分支不插入
 *  轮换块（见 `h-scene-writing.ts`），所以 H 专属的通用规则必须落在这一块。
 *
 *  H 场景加入身体反应，并与本轮篇幅档位保持一致。 */
export const H_SCENE_BASE_WRITING_GUIDANCE = [
  "# 口上写法",
  "把这一轮当成真实人物正在生活，而不是完成一个固定格式的反应。",
  "",
  "按 generation.rhythm 的短、中、长档自然展开；可以回应玩家，也可以由角色主动把注意力转到别的地方。不要靠压缩句子里的信息量满足篇幅。",
  "",
  "台词、动作、身体反应、场景和联想都只是表达人物的手段，需要时再用。不要为了完整而补动作，也不要为了表现人设而重复标志性设定。",
  "",
  "近期对话、background、style_examples 等都是素材，不是待完成的清单。",
].join("\n");

/** Complete, authored rhythms: one entry is exposed, never a tone/length mix.
 * minTokens is internal eligibility metadata, not a prompt field. */
export const KOJO_RHYTHMS = [
  { minTokens: 0, text: "简短直接，约30–80字。接住当下最值得回应的意思，措辞干脆；一句成立就停，不必补动作或收尾。" },
  { minTokens: 0, text: "简短含蓄，约30–80字。把意思落在准确的措辞与分寸里，不必说尽，也不故意含糊或拖长停顿。" },
  { minTokens: 0, text: "日常随意，约30–80字。像相处中的一个普通片刻，顺口回应即可，不必显露鲜明情绪或寻找亮点。" },
  { minTokens: 512, text: "自然接续，约100–200字。顺着本轮新增的意思展开，让角色自己的关注参与；话题够了就停，不求完整收束。" },
  { minTokens: 512, text: "轻快灵活，约100–200字。措辞可以轻巧，交流留些转圜；合乎人物时容许一点玩笑，不必刻意逗趣或连续反问。" },
  { minTokens: 512, text: "具体从容，约100–200字。留意此刻真正影响互动的细节，让它自然参与交流；不为观察而罗列环境或身体动作。" },
  { minTokens: 512, text: "坦率清楚，约100–200字。让角色表达自己的判断与取舍，必要的意思说到位；不靠强硬语气或解释性独白强调性格。" },
  { minTokens: 512, text: "舒缓有分寸，约100–200字。给当下的意思一点停留空间，亲疏服从现有关系；安静也可以自然，不必煽情或故作冷淡。" },
  { minTokens: 1024, text: "充分展开，约220–360字。值得继续的交流可以多走一点，让关注、理解或话题自然发展；不为篇幅追加玩家行动或另造事件。" },
  { minTokens: 1024, text: "细致连贯，约220–360字。让本轮值得写的过程与人物选择清楚可感，节奏随内容松紧变化；意思已足就结束，不反复放大同一情绪。" },
] as const;

/** Time-stop and unconscious targets must not inherit active social cues. */
export const PASSIVE_KOJO_RHYTHMS = [
  { minTokens: 0, text: "简短客观，约30–80字。写清当前可观察的画面即可，不替目标补出意识、回应或主动选择。" },
  { minTokens: 0, text: "简短克制，约30–80字。留下一个确有依据的可见细节，不用心理解释或虚构变化填补安静。" },
  { minTokens: 512, text: "从容具体，约100–200字。按本轮事实写清可见过程，细节有必要才展开；不使目标主动参与，不推进后续事件。" },
  { minTokens: 512, text: "平实细致，约100–200字。让现场已有的细节保持连贯，不为层次另造动作，也不把静止写成有意识的等待。" },
] as const;

export function rotationIndex(seed: number, count: number): number {
  // Mix high bits too: related request/history IDs can correlate in FNV's
  // low bits and otherwise skip half an even-sized pool.
  const mixed = (seed ^ (seed >>> 16)) >>> 0;
  return count > 1 ? mixed % count : 0;
}

export function selectKojoRhythm(seed: number, maxTokens: number, passive: boolean): string {
  const pool = (passive ? PASSIVE_KOJO_RHYTHMS : KOJO_RHYTHMS)
    .filter((entry) => entry.minTokens <= maxTokens);
  return (pool[rotationIndex(seed, pool.length)] ?? KOJO_RHYTHMS[0]).text;
}

export type HKojoLengthTier = "short" | "medium" | "long";

/** One length decision governs the H rhythm, craft cues and examples. Keep a
 * short response available when the player's token budget is small. */
export const H_KOJO_RHYTHMS: Readonly<Record<HKojoLengthTier, string>> = {
  short: "短篇，约150–230字。以一段自然的对话或一个连贯的动作片刻为主；只展开当前最有意义的一处，不压成高密度短句。第一或第三人称按本轮视角自然选择。",
  medium: "中篇，约250–380字。让对话与可见动作互相承接，细节随人物的注意和反应展开；句子有长短和停顿，不为凑字数增加新事件。",
  long: "长篇，约400–550字。给互动过程、动作后果与语言交锋充分空间，细节沿同一时刻自然推进；不要罗列反应，也不要为达到篇幅替玩家执行下一步。",
};

export function selectHKojoLengthTier(seed: number, maxTokens: number): HKojoLengthTier {
  const tiers: readonly HKojoLengthTier[] = maxTokens < 768
    ? ["short"]
    : maxTokens < 1024 ? ["short", "medium"] : ["short", "medium", "long"];
  return tiers[rotationIndex(seed, tiers.length)] ?? "short";
}

export function selectHKojoRhythm(tier: HKojoLengthTier, passive: boolean): string {
  if (!passive) return H_KOJO_RHYTHMS[tier];
  return `${H_KOJO_RHYTHMS[tier]} 目标无法主动回应；只写可观察到的状态，不补心理活动或主动行动。`;
}

export interface StyleExample {
  purpose: "voice" | "interaction_shape";
  source: "authored" | "authored_sample" | "kojo_card";
  text: string;
}

/** H requests use their own length tiers. A voice sample that is too
 * small or large for the selected turn is omitted rather than teaching a
 * contradictory expansion pattern. */
export function matchHKojoStyleExamples(examples: readonly StyleExample[], tier: HKojoLengthTier): StyleExample[] {
  const bounds = tier === "short" ? [0, 230] : tier === "medium" ? [80, 430] : [180, 1000];
  return examples.filter((example) => example.text.length >= bounds[0]! && example.text.length <= bounds[1]!).slice(0, 3);
}

/** Preserve complete resolved interactions before generic card quotations.
 * The caller's live-state/family-ranked samples retain their ranking. Bounds
 * apply to entire examples, so no clipped sentence becomes a writing model. */
export function selectKojoStyleExamples(input: {
  currentAuthored: readonly string[];
  liveSamples: readonly string[];
  cardSamples: readonly string[];
  briefReaction?: boolean;
}): StyleExample[] {
  const examples: StyleExample[] = [];
  const seen = new Set<string>();
  let remaining = 2400; // 增加总字符预算，以支持至少 3 个样例
  function add(text: string, purpose: StyleExample["purpose"], source: StyleExample["source"]) {
    const cleaned = text.trim();
    // Skip long voice samples before they consume the sample count or budget.
    // An already resolved interaction keeps its complete shape.
    if (input.briefReaction && purpose === "voice" && cleaned.length > 80) return;
    const key = cleaned.replace(/\s+/g, " ");
    if (!cleaned || seen.has(key) || cleaned.length > 1000 || cleaned.length > remaining || examples.length >= 5) return;
    examples.push({ purpose, source, text: cleaned });
    seen.add(key);
    remaining -= cleaned.length;
  }
  // 优先添加当前作者口上（如果有）
  add(input.currentAuthored.map((line) => line.trim()).filter(Boolean).join("\n"), "interaction_shape", "authored");
  // 添加实时样本
  for (const sample of input.liveSamples) add(sample, "voice", "authored_sample");
  // 添加角色卡样本
  for (const sample of input.cardSamples) add(sample, "voice", "kojo_card");

  // 确保至少有 3 个样例（如果可能的话）
  // 如果样例不足 3 个，尝试从 cardSamples 中重复添加不同的样本
  if (examples.length < 3 && input.cardSamples.length > 0) {
    for (const sample of input.cardSamples) {
      if (examples.length >= 3) break;
      add(sample, "voice", "kojo_card");
    }
  }

  return examples;
}
