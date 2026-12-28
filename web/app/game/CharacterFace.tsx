import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { resolveClassicPortrait } from "./portrait-display.js";
import PortraitSprite from "./PortraitSprite.js";

/** Resolve the same variant as the stage, but never squeeze a full pose into a face slot. */
export default function CharacterFace({ state, charaNum, size }: { state: GameState; charaNum: number; size: number }) {
  const { source, crop } = resolveClassicPortrait(state, charaNum, "face");
  return (
    <PortraitSprite
      state={state} charaNum={charaNum} faceOnly
      frameWidth={size} frameHeight={size} source={source?.face && crop} fit="contain" alt=""
    />
  );
}
