import type { GameState } from "./game-state.js";
import { BASE_ID, CFLAG_ID } from "./settlement.js";
import { choiceRelationshipLimits, eligibleForDialogueEffects, settleChoiceRelationship } from "../ai-state/relationship.js";

export const CHOICE_DIAGONALS = [
  ["守序善良", "绝对中立", "混乱邪恶"],
  ["守序邪恶", "绝对中立", "混乱善良"],
] as const;

type Gauge = "情绪" | "愤怒" | "理性" | "气力";
function forEachGauge(addGauge: (name: Gauge, id: number, limit: number, floor: number) => void) {
  addGauge("情绪", BASE_ID.情緒, 80, 0);
  addGauge("愤怒", BASE_ID.憤怒, 80, 0);
  addGauge("理性", BASE_ID.理性, 50, 0);
  addGauge("气力", BASE_ID.気力, 30, 1);
}
type Attribute = "好感" | "信赖" | Gauge;
export type ChoiceEffects = Partial<Record<Attribute, number>>;

/** Return only fields actually available to this speaker in the current exchange. */
export function choiceEffectLimits(state: Readonly<GameState>, speaker: number): ChoiceEffects {
  if (!eligibleForDialogueEffects(state, speaker)) return {};
  const limits: ChoiceEffects = {};
  const { 好感, 信赖 } = choiceRelationshipLimits(state, speaker);
  if (好感 > 0) limits.好感 = 好感;
  if (信赖 > 0) limits.信赖 = 信赖;
  const { BASE, MAXBASE } = state.charas[speaker]!.state;
  forEachGauge((name, id, limit, floor) => {
    const value = BASE[id] ?? 0;
    const max = MAXBASE[id] ?? 0;
    if (max > floor && value >= floor && value <= max) limits[name] = limit;
  });
  return limits;
}

/** Tell the model which directions still have room, without exposing raw stats. */
export function choiceEffectRanges(state: Readonly<GameState>, speaker: number, limits: ChoiceEffects) {
  const ranges: Partial<Record<Attribute, [number, number]>> = {};
  const slot = state.charas[speaker]?.state;
  if (!slot) return ranges;
  const range = (name: Attribute, value: number, floor: number, max: number) => {
    const limit = limits[name];
    if (limit) ranges[name] = [Math.max(-limit, floor - value), Math.min(limit, max - value)];
  };
  range("好感", slot.CFLAG[CFLAG_ID.好感度] ?? 0, 0, Infinity);
  range("信赖", slot.CFLAG[CFLAG_ID.信頼度] ?? 0, 0, Infinity);
  forEachGauge((name, id, _limit, floor) => range(name, slot.BASE[id] ?? 0, floor, slot.MAXBASE[id] ?? 0));
  return ranges;
}

/** Discard a malformed proposal as a whole, retaining the surrounding dialogue. */
export function validateChoiceEffects(raw: unknown, limits: ChoiceEffects): ChoiceEffects | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const entries = Object.entries(raw);
  if (!entries.length || entries.length > 3) return;
  const effects: ChoiceEffects = {};
  for (const [key, delta] of entries) {
    if (!Object.prototype.hasOwnProperty.call(limits, key)) return;
    const field = key as Attribute;
    if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > (limits[field] ?? 0)) return;
    effects[field] = delta;
  }
  return effects;
}

/** The reader can still be at the command scene after the scheduler moved the speaker.
 * Authorize against that scene, but publish only to the transaction's real state. */
export function settleDialogueChoice(state: GameState, speaker: number, diagonal: 0 | 1, index: number,
  proposal: unknown, scene: Readonly<GameState> = state) {
  const slot = state.charas[speaker]?.state;
  if (!slot || !CHOICE_DIAGONALS[diagonal]?.[index] || scene.charas[speaker]?.state !== slot) return null;
  const effects = validateChoiceEffects(proposal, choiceEffectLimits(scene, speaker));
  if (!effects) return null;

  const changes: string[] = [];
  const record = (key: Attribute, delta: number) => {
    if (delta) changes.push(key + (delta > 0 ? "+" : "") + delta);
  };
  if (effects.好感 || effects.信赖) {
    const favor = slot.CFLAG[CFLAG_ID.好感度] ?? 0;
    const trust = slot.CFLAG[CFLAG_ID.信頼度] ?? 0;
    if (!settleChoiceRelationship(state, speaker, effects.好感 ?? 0, effects.信赖 ?? 0)) return null;
    record("好感", (slot.CFLAG[CFLAG_ID.好感度] ?? 0) - favor);
    record("信赖", (slot.CFLAG[CFLAG_ID.信頼度] ?? 0) - trust);
  }
  forEachGauge((name, id, _limit, floor) => {
    const delta = effects[name];
    if (!delta) return;
    const current = slot.BASE[id] ?? 0;
    const next = Math.max(floor, Math.min(slot.MAXBASE[id]!, current + delta));
    if (next !== current) slot.BASE[id] = next;
    record(name, next - current);
  });
  return changes.length ? changes.join(" · ") : null;
}
