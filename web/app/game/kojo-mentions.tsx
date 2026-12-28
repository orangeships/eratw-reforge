import type { ReactNode } from "react";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { isPlainKojoProse } from "../components/TextWindow.js";
import characters from "./charas.bundle.json";
import { KOJO_COLORS } from "./kojo-colors.js";

type Roster = GameState["charas"];
type Names = { name?: string; callName?: string };
const catalog: Record<string, Names> = characters;
const indexes = new WeakMap<Roster, Map<string, { name: string; id: number }[]>>();

// Include absent characters. A longer name reserves the whole match even
// when it belongs to the speaker or names multiple people.
function nameIndex(roster: Roster) {
  const cached = indexes.get(roster);
  if (cached) return cached;
  const owners = new Map<string, number>();
  for (const [key, slot] of Object.entries<Names>({ ...catalog, ...roster })) {
    const id = Number(key);
    for (const raw of [slot.name ?? catalog[key]?.name, slot.callName ?? catalog[key]?.callName]) {
      if (!raw?.trim()) continue;
      for (const name of [raw.trim(), raw.replace(/\s+/gu, "")]) {
        owners.set(name, (owners.get(name) ?? id) === id ? id : -1);
      }
    }
  }
  const index = new Map<string, { name: string; id: number }[]>();
  for (const [name, id] of owners) {
    const bucket = index.get(name[0]!) ?? [];
    bucket.push({ name, id });
    index.set(name[0]!, bucket);
  }
  for (const bucket of index.values()) bucket.sort((a, b) => b.name.length - a.name.length);
  indexes.set(roster, index);
  return index;
}

function standalone(text: string, at: number) {
  // 文、心、觉 etc. also occur in ordinary words.
  return /^(小姐|大人|姐姐|妹妹|桑|酱|ちゃん|さん|様)/u.test(text.slice(at + 1))
    || (!/[\p{L}\p{N}]/u.test(text[at - 1] ?? "") && !/[\p{L}\p{N}]/u.test(text[at + 1] ?? ""));
}

/** Decorate visible text only, leaving the event, typing offsets and log intact. */
export function kojoMentions(text: string, state: Readonly<GameState>, speaker: number,
  renderPlain: (part: string, offset: number) => ReactNode = part => part): ReactNode {
  const index = nameIndex(state.charas);
  const runs: ReactNode[] = [];
  let start = 0;
  for (let i = 0; i < text.length;) {
    const match = index.get(text[i]!)?.find(({ name }) => text.startsWith(name, i));
    if (!match) { i++; continue; }
    const { name, id } = match;
    const color = KOJO_COLORS[id] ?? "var(--era-cyan, #5fd7ff)";
    if (id > 0 && id !== speaker && (name.length > 1 || standalone(text, i))) {
      if (start < i) runs.push(renderPlain(text.slice(start, i), start));
      runs.push(<span key={i} data-kojo-mention={id} style={{ color, fontWeight: 600 }}>{name}</span>);
      start = i + name.length;
    }
    i += name.length;
  }
  const tail = renderPlain(text.slice(start), start);
  return runs.length ? [...runs, tail] : tail;
}

export function eventMentions(text: string, state: Readonly<GameState>, event: ObservationEvent) {
  return event.kind === "DIALOGUE_LINE" && !isPlainKojoProse(event)
    ? kojoMentions(text, state, event.charaNum) : text;
}
