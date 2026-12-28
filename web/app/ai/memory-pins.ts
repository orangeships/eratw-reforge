import { isMemoryBlockId } from "../../../modernization/runtime/agent/memory-archive.js";
import type { CharacterMemoryIndex, MemoryRecallScope } from "./memory-recall.js";

export const MAX_PINNED_DIALOGUES = 3;
const MAX_SAVED_IDS = 24;
const storageKey = (actor: number) => `eratw:dialogue-pins:v1:${actor}`;

/** Site preference only. Do not store dialogue, identities, summaries,
 * model parameters, timelines or excerpts in localStorage. */
function savedIds(actor: number): string[] {
  try {
    const raw = localStorage.getItem(storageKey(actor));
    if (!raw || raw.length > 2048) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? [...new Set(parsed.filter(isMemoryBlockId))].slice(0, MAX_SAVED_IDS) : [];
  } catch { return []; }
}

export function pinnedDialogueIds(index: CharacterMemoryIndex, scope: MemoryRecallScope): Set<string> {
  return new Set(savedIds(index.actor).filter(id => index.playerBlock(id, scope)).slice(0, MAX_PINNED_DIALOGUES));
}

export function changeDialoguePin(index: CharacterMemoryIndex, id: string, pinned: boolean, scope: MemoryRecallScope): boolean {
  if (!index.playerBlock(id, scope)) return false;
  const current = pinnedDialogueIds(index, scope);
  if (pinned && !current.has(id) && current.size >= MAX_PINNED_DIALOGUES) return false;
  const next = savedIds(index.actor).filter(blockId => blockId !== id);
  if (pinned) next.unshift(id);
  try {
    if (next.length) localStorage.setItem(storageKey(index.actor), JSON.stringify(next.slice(0, MAX_SAVED_IDS)));
    else localStorage.removeItem(storageKey(index.actor));
    return true;
  } catch { return false; }
}
