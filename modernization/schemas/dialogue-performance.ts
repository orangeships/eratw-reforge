/** Optional UI cues, never an instruction to the simulation. */
export const SPEECH_MOODS = ["轻快", "得意", "生气", "紧张", "害羞", "苦恼", "低落", "惊讶"] as const;
export const SPEECH_EFFECTS = ["重读", "闪亮", "轻声", "迟疑", "低落", "急促", "颤抖", "雀跃"] as const;
export type SpeechEffect = typeof SPEECH_EFFECTS[number];
export interface DialoguePerformance {
  emotion?: typeof SPEECH_MOODS[number];
  beats: readonly (readonly [string, SpeechEffect])[];
}
