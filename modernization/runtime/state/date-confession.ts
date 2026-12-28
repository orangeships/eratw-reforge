import type { DateConfession, GameState } from "./game-state.js";
import { resolveActiveKojoVariantCode } from "../kojo/variant-selection.js";
import { allowOriginalEffects } from "./original-effects.js";

/** The numbered file prefix is misleading. @M_KOJO_K68_1 selects 南风天. */
export function usesDateConfession(state: Readonly<GameState>, partner: number): boolean {
  return partner === 68 && state.dateSession?.partner === partner &&
    resolveActiveKojoVariantCode(state, partner, ["0", "1"], "0") === "1";
}

/** Reading the question again under AI protection must also protect its
 * eventual reply, even if the player switches back offline before answering. */
export function resumeDateConfession(state: GameState): GameState {
  const date = state.dateSession;
  if (!date?.confession?.allowPersonalEffects || allowOriginalEffects(state)) return state;
  return { ...state, dateSession: { ...date, confession: { ...date.confession, allowPersonalEffects: false } } };
}

/** The reader must work even before the selected browser chunk is ready.
 * Decode a finite transcript only. A reply always re-evaluates the source
 * and compares its menu with this projection before settling anything. */
export function readDateConfession(value: unknown, state: Readonly<GameState>): DateConfession | undefined {
  if (!usesDateConfession(state, 68) || !value || typeof value !== "object") return;
  const record = value as Partial<DateConfession>;
  const { step, dayIndex, tick, declinedGift, options, lines } = record;
  if ((step !== "answer" && step !== "refusal") || dayIndex !== state.time.dayIndex || tick !== state.time.tickValue ||
    typeof declinedGift !== "boolean" || !Array.isArray(options) || options.length !== 2 ||
    !options.every(label => typeof label === "string" && label.trim() && label.length <= 256) ||
    !Array.isArray(lines) || !lines.length || lines.length > 64) return;
  const reader: DateConfession["lines"] = [];
  for (const line of lines) {
    if (!line || typeof line.text !== "string" || line.text.length > 1024 ||
      (line.form !== undefined && (typeof line.form !== "string" || !/^PRINT[A-Z]*$/.test(line.form)))) return;
    reader.push({ text: line.text, ...(line.form ? { form: line.form } : {}) });
  }
  return { step, dayIndex, tick, declinedGift, allowPersonalEffects: record.allowPersonalEffects === true,
    lines: reader, options: options.slice() };
}
