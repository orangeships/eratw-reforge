import { SPEECH_EFFECTS, SPEECH_MOODS, type DialoguePerformance, type SpeechEffect } from "../../../modernization/schemas/dialogue-performance.js";
import { useUiPreferences } from "../state/ui-preferences.js";

export function performancePrompt(maxTokens: number, gm = false): string[] {
  if (!useUiPreferences.getState().dialogueEffects) return [];
  const count = maxTokens < 256 ? 1 : maxTokens < 512 ? 2 : 4;
  return [
    ...(gm ? [
      '本幕有角色发言时，把情绪最鲜明的原话单列为台词，给语气转折的词安排演出。例 {"form":"PRINTFORML","performance":{"emotion":"惊讶","beats":[["这里","重读"]]},"text":"怎么会在这里？"}。同场人物的 replies 也在各自的 text 前写自己的 performance。旁白、动作和检定不加。',
    ] : []),
    '角色台词有情绪起伏时，在该行 text 前加 "performance":{"emotion":"苦恼","beats":[["明明","重读"]]}。平静或预算紧时可省略，地文不加。' +
    'emotion 选' + SPEECH_MOODS.join("、") + '。beats 按重要性最多' + count + '处，每项为[本行原文连续短语,演法]，短语不重复、不重叠，演法选' +
    SPEECH_EFFECTS.join("、") + '。切勿把标记写进正文，不为演出改词。',
  ];
}

/** Discard unusable hints independently of the already validated spoken text.
 * Rebuild from whitelisted values, never pass provider objects to the UI. */
export function speechHints(row: object, text: string, form: string): { performance?: DialoguePerformance } {
  if (form !== "PRINTFORML" && form !== "speech") return {};
  const raw = (row as { performance?: { emotion?: unknown; beats?: unknown } }).performance;
  if (!raw || typeof raw !== "object") return {};
  const emotion = SPEECH_MOODS.find(item => item === raw.emotion);
  const beats: [string, SpeechEffect][] = [];
  const spans: [number, number][] = [];
  if (Array.isArray(raw.beats)) for (const beat of raw.beats.slice(0, 4)) {
    if (!Array.isArray(beat) || beat.length !== 2) continue;
    const [phrase, effect] = beat;
    if (typeof phrase !== "string" || phrase.length > 24 || !/[\p{L}\p{N}]/u.test(phrase)
      || !SPEECH_EFFECTS.includes(effect)) continue;
    const at = text.indexOf(phrase);
    const end = at + phrase.length;
    if (at < 0 || text.indexOf(phrase, at + 1) !== -1 || spans.some(([a, b]) => a < end && b > at)) continue;
    spans.push([at, end]);
    beats.push([phrase, effect]);
  }
  return emotion || beats.length ? { performance: { ...(emotion ? { emotion } : {}), beats } } : {};
}
