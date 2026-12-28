import { SPEECH_EFFECTS, SPEECH_MOODS, type DialoguePerformance, type SpeechEffect } from "../../../modernization/schemas/dialogue-performance.js";

type Mood = DialoguePerformance["emotion"];
interface Phrase { start: number; end: number; effect: string }

const opening = /^[「『“"]?[^「『“」』”"，,、。…？！!?（）()\s]{1,6}[！!][！？!?]*/u;
export function openingBurst(text: string): number {
  return opening.exec(text)?.[0].length ?? 0;
}

const accents = /(?<aside>（[^（）\n]{1,30}）[」』”"]?$|\([^()\n]{1,30}\)[」』”"]?$)|(?<focus>『[^『』\n]{1,16}』|【[^【】\n]{1,16}】)|(?<revision>[\p{L}\p{N}]{1,8}(?=……不对[，！,!]))|(?<hush>…{2,})|(?<lift>[♪♫～！？!?]+)/gu;

// Local cues for authored lines and providers that return only plain text.
// Prefer short, distinctive phrases over guessing from isolated punctuation.
const local: [RegExp, SpeechEffect, Mood][] = [
  [/明明|绝对|不许|别碰|住手|够了|才不是/u, "重读", undefined],
  [/怎么总是|怎么办|该怎么办|怎么会这样|唔|那个(?=…)/u, "迟疑", "苦恼"],
  [/赚钱|发财|大成功|梦寐以求|太棒了/u, "闪亮", undefined],
  [/但还是|没办法|算了吧|白费了|好累|没用的|[啊呢呀](?=…)/u, "低落", "低落"],
  [/小声点|别告诉别人|有点不好意思|好害羞|悄悄/u, "轻声", "害羞"],
  [/来不及了|快点|快跑|赶紧|等一下/u, "急促", "紧张"],
  [/好可怕|好害怕|别过来|不敢/u, "颤抖", "紧张"],
  [/好耶|太好了|哈哈+|嘿嘿+|真开心/u, "雀跃", "轻快"],
];
const styles: Record<SpeechEffect, string> = {
  重读: "stress", 闪亮: "shine", 轻声: "soft", 迟疑: "hesitate",
  低落: "fall", 急促: "rush", 颤抖: "shake", 雀跃: "bounce",
};

export function speechScore(text: string, performance?: DialoguePerformance) {
  const phrases: Phrase[] = [];
  let mood = SPEECH_MOODS.find(m => m === performance?.emotion);
  let count = 0;
  function insert(start: number, end: number, effect: string) {
    if (start < 0 || end <= start || phrases.some(p => p.start < end && p.end > start)) return false;
    phrases.push({ start, end, effect });
    return true;
  }
  function emphasize(at: number, size: number, effect: SpeechEffect) {
    if (count >= 4 || !SPEECH_EFFECTS.includes(effect)) return false;
    if (!insert(at, at + size, styles[effect])) return false;
    count++;
    return true;
  }
  for (const [target, effect] of performance?.beats ?? []) {
    emphasize(text.indexOf(target), target.length, effect);
  }
  const burst = openingBurst(text);
  const openingLength = insert(0, burst, "lead") ? burst : 0;
  for (const match of text.matchAll(accents)) {
    const at = match.index!;
    if (match.groups?.revision && at && /[\p{L}\p{N}]/u.test(text[at - 1]!)) continue;
    const effect = Object.keys(match.groups!).find(key => match.groups![key] !== undefined)!;
    insert(at, at + match[0].length, effect);
  }
  if (!performance?.beats.length) {
    for (const [pattern, effect, inferred] of local) {
      const match = pattern.exec(text);
      if (!match) continue;
      mood ??= inferred;
      emphasize(match.index, match[0].length, effect);
    }
  }
  // Delay multipliers apply to the character just printed. The existing
  // typewriter still owns pauses, speed, stream progress and completion.
  const base = mood === "苦恼" || mood === "低落" || mood === "害羞" ? 1.28
    : mood === "轻快" || mood === "生气" || mood === "惊讶" ? .83 : 1;
  function pace(shown: number): number {
    const phrase = phrases.find(p => p.start < shown && p.end >= shown);
    if (!phrase) return base;
    const { effect, start, end } = phrase;
    if (effect === "rush") return .43;
    if (effect === "stress") return shown === end ? 4 : .55;
    if (effect === "hesitate") return shown === end ? 5 : 1.65;
    if (effect === "fall" || effect === "soft") return 1 + 1.45 * (shown - start) / (end - start);
    if (effect === "shine" || effect === "bounce") return 1.55;
    if (effect === "shake") return shown % 2 ? 2 : .8;
    return base;
  }
  return { mood, phrases: phrases.sort((a, b) => a.start - b.start), openingLength, pace };
}
