import type { AiInteractionHistoryEntry } from "./types.js";
import type { StateFact } from "../../../modernization/runtime/ai-state/context.js";

export function lowReserves(facts: readonly StateFact[], target: number): boolean {
  return facts.some(({ subject, id, value, status }) => {
    if (subject !== target || status !== "known" || (id !== target + ":stamina" && id !== target + ":energy")
      || !value || typeof value !== "object" || !("value" in value) || !("max" in value)) return false;
    return typeof value.value === "number" && typeof value.max === "number"
      && value.max > 0 && value.value >= 0 && value.value < value.max / 4;
  });
}

/** This window is for local classification only. Never add these strings to
 * the prompt or extend the normal two-turn dialogue context. */
export function dailyWindow(history: readonly AiInteractionHistoryEntry[], currentId: string,
  target: number, location: string, tick: number): { nearbyTurns: string[]; formCue?: string } {
  const index = history.findIndex(entry => entry.id === currentId);
  const current = history[index];
  if (!current || current.source !== "command" || current.target !== target || current.location !== location) return { nearbyTurns: [] };
  const turns: string[] = [];
  const layouts: string[] = [];
  for (let i = index - 1; i >= 0 && turns.length < 4; i--) {
    const entry = history[i]!;
    if (entry.location !== location || entry.sceneEpoch !== current.sceneEpoch) break;
    if (entry.source !== "command" || entry.target !== target || !entry.participantIds.includes(target)
      || entry.gameTick > tick || entry.gameTick < tick - 180 || entry.outcome !== "ok"
      || (entry.commandNo !== 300 && entry.commandNo !== 19986)) continue;
    const prefix = entry.targetName + "：";
    const text = entry.visibleLines.flatMap(line => entry.aiLines.includes(line) ? [line]
      : entry.commandNo === 300 && line.startsWith(prefix) ? [line.slice(prefix.length)] : []).join("\n");
    if (!text.trim()) continue;
    turns.push(text);
    if (turns.length <= 2 && current.sceneEpoch !== undefined) {
      // Don't infer formatting from punctuation, authored lines or older history.
      const forms = entry.visibleLines.flatMap((line, i) => entry.aiLines.includes(line) ? [entry.visibleForms?.[i]] : []);
      layouts.push(forms.length && forms.every(Boolean) ? forms.join("/") : "");
    }
  }
  const repeated = layouts[0] === layouts[1] ? layouts[0] : undefined;
  const formCue = repeated === "PRINTFORML/PRINTFORMDL/PRINTFORML"
    ? "前两回都在两句台词间插了动作，这次让话连着说，真有动静再写。"
    : repeated && /^PRINTFORML(?:\/PRINTFORML)*$/u.test(repeated)
      ? "前两回只有对白。若眼前的事有了变化，可以让第三人称地文接住，不必添道具。"
      : undefined;
  return { nearbyTurns: turns, formCue };
}

const staging: readonly [RegExp, string][] = [
  [/(?:像是|仿佛|似乎|好像在).{2,24}(?:[。！？；，]|$)/u, "少解释动作的含义，留给对方自己看出来。"],
  [/顿了顿|停了(?:一瞬|一拍|半拍|一下)|愣了(?:一下|一瞬)|嘴角.{0,6}(?:弯|翘|扬)|(?:目光|视线).{0,4}(?:落|移|停)/u,
    "前面已写过细小表情和停顿，这次可以直接接话。"],
  [/(?:往|倚|靠|挨|贴|扶|撑|搭|退|挪).{0,8}(?:廊柱|柱子|墙边|墙上|栏杆)|(?:廊柱|柱子|墙边|栏杆).{0,6}(?:靠|倚|挪|撑|搭)/u,
    "刚才反复借周围的景物摆姿势，这次让她留在原处，用语调接话。"],
  [/伸出?手|摊开.{0,3}手|掌心向上/u, "手势已经用过，让说话的时机或语气来接这一下。"],
  [/挪了?.{0,6}(?:位置|地方|半步)|[腾空让]出.{0,6}(?:位置|地方|空位)/u, "这次别再靠挪位置表达关心。"],
  [/歪.{0,3}(?:头|脑袋)|偏.{0,2}头/u, "不用再歪头，换一个有实际作用的反应。"],
];

const patterns: readonly [RegExp, string][] = [
  ...staging,
  [/不是.{1,18}[，。].{0,3}是|[。！].{1,7}。[^\n]{1,7}。/u, "前两次都把想法切得很碎，这回挑一个意思顺口讲下去。"],
  [/^[「“"‘']?又/u, "别再重复对方开头的字眼，直接从她注意到的变化接起。"],
  [/要不要.{0,8}(?:一起|去)|一起去|跟我来|陪我去|一块儿去/u, "刚邀过对方，留在眼前的话题，不另约活动。"],
  [/别(?:担心|难过|怕|着急|急|灰心)|没关系|没事的|怪自己|你已经很/u, "安慰已经说过，留意对方新提到的细节。"],
  [/[？?][」”’\s]*$/u, "不必再用反问交还话头，让她说出自己的看法。"],
  [/天气|天色|阳光|下雨/u, "天气已经聊过，从两人眼前的事接下去。"],
];

export function repetitionCue(turns: readonly string[], playerSpeech?: string, stagingOnly = false): string {
  if (playerSpeech && /再说|再来|接着|继续|刚才|上次|你说的|然后呢|再讲|还是那个|就那个|我也去|一起去/u.test(playerSpeech)) return "";
  // Require two different turns, one of them the most recent. Frequency
  // inside a single long explanation is not evidence of a conversational rut.
  return (stagingOnly ? staging : patterns).find(([pattern]) => (!playerSpeech || !pattern.test(playerSpeech)) && pattern.test(turns[0] ?? "")
    && turns.slice(1).some(turn => pattern.test(turn)))?.[1] ?? "";
}

// Scene-specific directions. No permanent personality facts, dialogue
// samples or previously disabled character fields are consulted here.
const attention: Record<number, { waiting: string; setback: string; success: string; secret: string }> = {
  1: {
    waiting: "先免去对方多余的忙乱，留在原地等。",
    setback: "她惦记的是这事值不值得继续费劲，允许把它搁一会儿，不必接手。",
    success: "先想这下能省掉多少麻烦，容许她暗自得意。",
    secret: "留意自己听了会不会也得跟着操心。",
  },
  11: {
    waiting: "好奇的是对方刚才怎么试的，话可比伸手更快。别安排座位。",
    setback: "她想听的是出岔子之前那一瞬间，让对方从那儿讲起，不代猜经过。",
    success: "挑出最让她手痒或不服气的那一点，别替她宣告胜负。",
    secret: "让好奇和不想显得太好奇互相打架。",
  },
  17: {
    waiting: "留意对方怎样拿着它，用手势示意能看清的角度。",
    setback: "先弄清对方愿意让她帮到哪一步，留着对方自己动手的机会。",
    success: "留意哪一个细小步骤值得再看一遍，别编出具体工序。",
    secret: "留意对方想把话说到哪里，给没说完的部分留余地。",
  },
  120: {
    waiting: "她想靠近看又怕挡住对方的视线，分寸落在距离上。",
    setback: "让她先凑近守在对方身边，等对方分派一点小事，别抢着检查。",
    success: "先留意对方是不是也正等着有人一起高兴。",
    secret: "认真琢磨怎样才算遵守对方刚定的保密规矩，玩笑可以当真一小会儿。",
  },
};

const reportedDamage: Record<number, string> = {
  1: "先弄清对方想不想现在就费这个劲。",
  11: "她好奇的是出问题前最后一个动作，让对方演示给她看。",
  17: "让对方自己指出出问题的位置，她先等着看。",
  120: "留意怎么帮对方护住容易丢的部分，先等对方点头。",
};

const shared = {
  waiting: "让她自己决定等得耐不耐烦。",
  setback: "留心她最舍不得白费的是哪一点工夫，别急着把活揽过来。",
  success: "对方在分享得意。让她挑个自己真感兴趣的细节接话，省去笼统的夸奖。",
  secret: "让她顾及这句话能被谁听见，别编出旁听者或秘密的内容。",
};

export function listeningCue(speech: string) {
  if (/不想说了|先不说了|不提了|(?:想|要).{0,5}(?:静静|安静一会)|就想.{0,5}(?:坐坐|待会|待一会)/u.test(speech))
    return { quiet: true, cue: "对方想安静一会儿。就此打住，不追问理由。" };
  if (/别(?:再)?(?:替我|帮我|教我|出主意|劝我|安慰我)|不用(?:你)?(?:替我|帮我|出主意|劝我|安慰我)|(?:只|就|先)听我说|我自己来/u.test(speech))
    return { quiet: false, cue: "把主意和动手的机会留给对方。只回应被问到的部分，别抢着接手或追问。" };
  return { quiet: false, cue: "" };
}

export function handoff(speech: string): "absent" | "withheld" | "offered" | undefined {
  if (/没带(?:来|上|在身上|[，。呀啊！]|$)|没拿来|还在家里/u.test(speech)) return "absent";
  if (/不给你|没拿出来|还没递|别(?:伸手|拿|碰|动)|不许碰|只能看|只给你看/u.test(speech)) return "withheld";
  if (!/等会|明天|回头|下次|打算|再给你|要不要|等我/u.test(speech)
    && /递给你了|交给你了|放到你手|^给，|你拿着|放在你面前|拿出来了|给你看[看吧。！]/u.test(speech)) return "offered";
}

export function attentionCue(target: number, playerSpeech: string | undefined, waiting: boolean, constrained = false): string {
  const angles = attention[target] ?? shared;
  if (waiting) return angles.waiting;
  const speech = playerSpeech ?? "";
  if (/秘密|偷偷告诉|不许偷听|别告诉|保密|悄悄话/u.test(speech)) return angles.secret;
  if (/弄坏了|(?:叶[片子]|纸|线|袖|零件|纽扣|扣子|东西|齿轮|轴|风车|把手|手柄|绳|布|人偶|玩具).{0,16}(?:掉|断|裂|散|松|脱落|碎|破)(?:下来了|开了|掉了|了)/u.test(speech)
    && !/递给|交给|拿去|给你|放在|放到|放这|你看|你拿|你接/u.test(speech)) {
    return (constrained ? "" : speech.includes("弄坏") ? angles.setback : reportedDamage[target] ?? "她会先惦记这个东西，还是惦记做它的人？只挑一个。") +
      "只听到了描述，别复述物名开场。未展示的部位不能碰、不能检查，也别判定原因。";
  }
  if (constrained) return "";
  if (/什么(?:事情|事)?都做不好|我真(?:笨|没用)|我太笨/u.test(speech)) {
    return angles.setback + "对方在说自己的感受。不要纠正他、举自己的往事或总结道理，安慰可以只在动作里。";
  }
  if (/弄坏|搞砸|做不好|没做成|没成功|失败|缝反|又错了/u.test(speech)) {
    return angles.setback + (speech.includes("又") ? "直接接眼前的事，没交代的往事和道具留空。" : "");
  }
  if (!/没(?:有)?(?:成功|做到|做成)|要是|要能|如果/u.test(speech)
    && /成功了|做到了|做成了|终于.{0,6}成了|一[遍次].{0,4}就.{0,3}成/u.test(speech))
    return angles.success + "对方在报喜，成果未展示就不点评成色或传授技巧。";
  return "";
}

/** A plain click can prolong the last beat. Only use the character's most
 * recent same-scene line, and don't keep nudging a bit already played twice. */
export function followThrough(target: number, turns: readonly string[]): string {
  const last = turns[0] ?? "";
  const previous = turns[1] ?? "";
  const single = (pattern: RegExp) => pattern.test(last) && !pattern.test(previous);
  if (target === 120 && single(/右耳|左耳|偷听/u)) return "保密的规矩还在，看看她要怎样维持刚才那个姿势，别重新宣布规则。";
  if (target === 11 && single(/一遍|一次就|就一次/u)) return "让她从在意次数转到自己想试的那一点，不宣布已经动手或成功。";
  if (target === 1 && single(/算了|不说了/u)) return "给她一个把话咽回去之后的空当，不必马上揭晓她没说的事。";
  if (target === 17 && single(/你自己来|自己试|你来试/u)) return "把动手的机会留在对方手里，她可以等一等，不代演完成。";
  if (single(/猜猜|你猜/u)) return "上句已经叫对方猜了。让读者从她憋住话的神态看出谁更着急，别重问、代答或揭晓谜底。";
  if (single(/等一下|等一等|先别动|先别急|且慢|等等[！。]/u)) return "接着她刚才叫停的那一刻，写出她为什么迟疑，留空对方的反应。";
  if (single(/[？?][」”’\s]*$/u)) return "对方还没回答，写她等了一会儿后有什么反应。别替对方作答，也别把问题再问一遍。";
  if (single(/(?:还是算了|当我没说|算我没说|说到一半|把话咽了回去)/u)) return "她刚把话收回去。让这点尴尬还有余味，不揭晓没说出口的内容。";
  return "";
}
