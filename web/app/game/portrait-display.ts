import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { portraitKindOf } from "../../../modernization/runtime/state/portrait-kind.js";
import { checkNude } from "../../../modernization/runtime/state/portrait-outfit-context.js";
import { renderedPortraitVariant } from "../../../modernization/runtime/state/portrait-variant.js";
import portraits from "./portraits.bundle.json";
import {
  dimensionForKind, portraitForClothing, portraitForVariant, portraitSourceForState,
  portraitForExpression, portraitVariantIds, statePortraitExpression,
  type PortraitSource,
} from "./portrait-expression.js";
import { portraitWithOutfit } from "./portrait-special-outfit-runtime.js";

const PORTRAITS = portraits as unknown as Record<string, PortraitSource>;

/** Use one dimension and one package for the entire lookup, including
 * candidate previews and fixed thumbnails. Never mutate the saved selection. */
export function resolveClassicPortrait(
  state: GameState, charaNum: number, kind = portraitKindOf(state), previewId?: number,
) {
  const base = portraitSourceForState(state, charaNum, PORTRAITS);
  const id = previewId ?? renderedPortraitVariant(state, charaNum, kind, base?.variantCount, portraitVariantIds(base, kind));
  const source = portraitForVariant(base, id);
  const dimension = dimensionForKind(source, kind);
  const naked = checkNude(state, charaNum, kind);
  const clothing = portraitForClothing(dimension, naked);
  const sheet = portraitWithOutfit(state, charaNum, source, clothing, naked, kind, id);
  const expression = statePortraitExpression(state, charaNum, sheet);
  const crop = portraitForExpression(sheet, expression);
  return { id, source, dimension, naked, sheet, expression, crop };
}

export function classicPortraitForDisplay(state: GameState, charaNum: number, kind = portraitKindOf(state)) {
  return resolveClassicPortrait(state, charaNum, kind).crop;
}
