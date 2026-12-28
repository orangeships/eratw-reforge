import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { tableCheck, tableRecap, validTableText, type TableTurn } from "../../../modernization/runtime/story/table-turn.js";
import { observedClue } from "../../../modernization/runtime/story/table-checks.js";
import type { DialogueSession } from "../state/dialogue-session.js";
import { tableSceneText } from "./table-host.js";
import { speechHints } from "./dialogue-performance.js";
import { currentAiCharacterProfile } from "./store.js";
import { isNarrativePresentationEvent } from "../game/player-visible-events.js";

export interface ConversationTurns { owner: string; turns: readonly TableTurn[] }

export function conversationOwner(state: GameState, session: DialogueSession) {
  return JSON.stringify(["daily", session.id, session.aiCharaNum, state.master.location,
    state.time.tickValue, session.transcript.length]);
}

/** Visible, already-spoken material only. In particular never serialize
 * aiChoice, whose sibling replies are still counterfactual. */
export function spokenContext(state: GameState, events: readonly ObservationEvent[]) {
  return events.filter(isNarrativePresentationEvent).flatMap(e => {
    if (e.kind === "NARRATION") return [e.tableCheck ? e.text : "旁白：" + e.text];
    if (e.kind !== "DIALOGUE_LINE") return [];
    const name = e.charaNum === 0 ? "你" : e.form === "PRINTFORMDL" ? "旁白"
      : state.charas[e.charaNum]?.callName ?? state.charas[e.charaNum]?.name ?? "在场者";
    return [name + "：" + e.text];
  });
}

/** Recompute the public receipt. Speaker annotations are only a lossless
 * projection of the selected draft and never grant character authority. */
export function conversationRows(state: GameState, { owner, turns }: ConversationTurns,
  stamp: number, cast?: readonly number[], priorObservation?: string) {
  if (!tableRecap(turns, owner, state)) return null;
  const rows: ObservationEvent[] = [];
  let observation: string | undefined;
  for (const [i, turn] of turns.entries()) {
    const lines = turn.lines ?? [{ text: turn.scene }];
    if (!Array.isArray(lines) || lines.some(line => {
      if (!line || !validTableText(line.text, 460)) return true;
      const actor = line.speakerId;
      if (actor === undefined) return false;
      const who = state.charas[actor];
      return !Number.isSafeInteger(actor) || actor <= 0 || !who || who.location !== state.master.location
        || !!who.state.CFLAG[CFLAG_ID.睡眠] || !currentAiCharacterProfile(actor).enabled
        || (cast && !cast.includes(actor));
    }) || tableSceneText(state, lines) !== turn.scene) return null;
    rows.push({ kind: "DIALOGUE_LINE", charaNum: 0, text: turn.action, form: "PRINTFORMDL", timestamp: stamp });
    const check = tableCheck(state, owner, i, turn, turns, priorObservation);
    observation = observedClue(check, turn);
    if (check) rows.push({ kind: "NARRATION", tableCheck: true, text: check.text, timestamp: stamp });
    for (const line of lines) rows.push(line.speakerId
      ? { kind: "DIALOGUE_LINE", charaNum: line.speakerId, origin: "ai", text: line.text, form: "PRINTFORML", timestamp: stamp,
        ...speechHints(line, line.text, "PRINTFORML") }
      : { kind: "NARRATION", tableProse: true, text: line.text, timestamp: stamp });
  }
  return { rows, observation };
}
