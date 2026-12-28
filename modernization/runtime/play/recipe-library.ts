import type { GameState } from "../state/game-state.js";
import { extractPlayRecipe, normalizePlayRecipe, rebindPlayRecipe, type PlayRecipeV1 } from "./recipe.js";
import { sameBoundPlayMethod } from "./strategy.js";
import type { PlayCatalog, PlayRuleV1 } from "./types.js";

const LIMIT = 12;

export interface SavedPlayRecipe {
  id: number;
  recipe: PlayRecipeV1;
  favorite: boolean;
  /** Local history stays in the save, never in the exported rule. */
  completions: number;
  lastUsedDay: number;
}
export interface PlayRecipeLibrary {
  nextId: number;
  entries: SavedPlayRecipe[];
}

function library(state: GameState): PlayRecipeLibrary | undefined {
  if (!state.lifePlay) return;
  return state.lifePlay.library ??= { nextId: 1, entries: [] };
}

/** A full collection does not silently delete a bookmarked rule. */
function add(library: PlayRecipeLibrary, recipe: PlayRecipeV1, day: number, learned: boolean): SavedPlayRecipe | undefined {
  const identical = library.entries.find(entry => JSON.stringify(entry.recipe) === JSON.stringify(recipe));
  if (identical) return identical;
  if (!Number.isSafeInteger(library.nextId + 1)) return;
  if (library.entries.length >= LIMIT) {
    const oldest = library.entries.filter(entry => !entry.favorite)
      .sort((a, b) => a.lastUsedDay - b.lastUsedDay || a.id - b.id)[0];
    if (!oldest) return;
    library.entries = library.entries.filter(entry => entry !== oldest);
  }
  const entry = { id: library.nextId++, recipe, favorite: false, completions: learned ? 1 : 0, lastUsedDay: day };
  library.entries.push(entry);
  return entry;
}

/** Record the acknowledged successful outcome once, by the owning episode.
 * The rule is portable, never the episode or its receipts. */
export function rememberCompletedPlay(state: GameState): SavedPlayRecipe | undefined {
  const episode = state.lifePlay?.episode;
  if (!episode || episode.instance.status !== "complete") return;
  const collection = library(state)!;
  if (episode.recipeRecorded) return collection.entries.find(entry => entry.id === episode.recipeRecorded);
  const recipe = extractPlayRecipe(episode.instance);
  if (!recipe) return;
  const matching = collection.entries.find(entry => {
    if (JSON.stringify(entry.recipe) === JSON.stringify(recipe)) return true;
    const rebound = rebindPlayRecipe(entry.recipe, episode.instance.catalog);
    return rebound && sameBoundPlayMethod(rebound.rule, episode.instance.rule, episode.instance.catalog);
  });
  const entry = matching ?? add(collection, recipe, state.time.dayIndex, true);
  if (!entry) return;
  if (matching) {
    entry.completions = Math.min(9999, entry.completions + 1);
    entry.lastUsedDay = state.time.dayIndex;
  }
  episode.recipeRecorded = entry.id;
  return entry;
}

export function compatiblePlayRecipe(state: GameState, catalog: PlayCatalog, id?: number): { entry: SavedPlayRecipe; rule: PlayRuleV1 } | undefined {
  const entries = [...(state.lifePlay?.library?.entries ?? [])].sort((a, b) =>
    Number(b.favorite) - Number(a.favorite) || b.lastUsedDay - a.lastUsedDay || b.id - a.id);
  for (const entry of entries) {
    if (id !== undefined && entry.id !== id) continue;
    const result = rebindPlayRecipe(entry.recipe, catalog);
    if (result) return { entry, rule: result.rule };
  }
}

export function togglePlayRecipeFavorite(state: GameState, id: number): boolean {
  const entry = state.lifePlay?.library?.entries.find(entry => entry.id === id);
  if (!entry) return false;
  entry.favorite = !entry.favorite;
  return true;
}

/** Explicit import stores a validated inert rule. It cannot create an
 * episode, move time, grant permissions, or import another save's progress. */
export function importPlayRecipe(state: GameState, value: unknown): boolean {
  const recipe = normalizePlayRecipe(value);
  if (!recipe) return false;
  state.lifePlay ??= { enabled: false, considered: [] };
  return !!add(library(state)!, recipe, state.time.dayIndex, false);
}

export function exportPlayRecipe(state: Readonly<GameState>, id: number): PlayRecipeV1 | undefined {
  const entry = state.lifePlay?.library?.entries.find(entry => entry.id === id);
  return entry ? normalizePlayRecipe(entry.recipe) : undefined;
}

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const integer = (value: unknown, min: number, max: number): value is number => Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max;

export function normalizePlayRecipeLibrary(value: unknown, day: number): PlayRecipeLibrary | undefined {
  if (!object(value) || !Array.isArray(value.entries) || !integer(value.nextId, 1, Number.MAX_SAFE_INTEGER)) return;
  const entries: SavedPlayRecipe[] = [];
  const seen = new Set<number>();
  for (const raw of value.entries.slice(0, LIMIT)) {
    if (!object(raw) || !integer(raw.id, 1, value.nextId - 1) || seen.has(raw.id)
      || typeof raw.favorite !== "boolean" || !integer(raw.completions, 0, 9999) || !integer(raw.lastUsedDay, 0, day)) continue;
    const recipe = normalizePlayRecipe(raw.recipe);
    if (!recipe || entries.some(entry => JSON.stringify(entry.recipe) === JSON.stringify(recipe))) continue;
    seen.add(raw.id);
    entries.push({ id: raw.id, recipe, favorite: raw.favorite, completions: raw.completions, lastUsedDay: raw.lastUsedDay });
  }
  return { nextId: value.nextId, entries };
}
