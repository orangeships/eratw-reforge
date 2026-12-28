import { describe, expect, it } from "vitest";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { createNativeDialogueRouter } from "../../../modernization/runtime/kojo/native-dialogue.js";
import {
  createGeneratedNativeDialoguePack,
  type GeneratedNativeDialogueAssets,
  type SharedCounterDialogueAssets,
  type SharedEventDialogueAssets,
  type SharedMarkDialogueAssets,
  type SharedPalamDialogueAssets,
  type SharedSpEventDialogueAssets,
} from "../../../modernization/runtime/kojo/native-packs/generated-assets.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import type { KojoLine } from "../../../modernization/runtime/kojo/types.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import lunaAsset from "../game/luna.native-dialogue.json";
import suikaMomoAsset from "../game/suika-momo.native-dialogue.json";
import { mergeReplayedTranscript } from "./dialogue-session.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";

const EMPTY_COUNTER: SharedCounterDialogueAssets = { sourceActionCount: 0, byAction: {} };
const EMPTY_EVENT: SharedEventDialogueAssets = { sourceArmCount: 0, byArm: {} };
const EMPTY_PALAM: SharedPalamDialogueAssets = {
  sourceArmCount: 0,
  byArm: {},
  dedupBits: {},
  colorResetArms: {},
  terminalWaitArms: {},
};
const EMPTY_SP_EVENT: SharedSpEventDialogueAssets = {
  sourceSubidCount: 0,
  bySubid: {},
  dedupBits: {},
  omittedColorChannels: {},
};
const EMPTY_MARK: SharedMarkDialogueAssets = {
  sourceBody: { type: "seq", children: [] },
  dedupBit: 0,
  hasColorReset: false,
};

function stateFor(charaNum: number, variantId: string) {
  const state = buildEmptyGameState();
  state.charas[charaNum] = {
    charaNum,
    location: state.master.location,
    state: emptyCharaSlotState(),
  };
  state.selectedKojoVariants = { [charaNum]: variantId };
  return state;
}

function encounterRouter(charaNum: number, variantId: string, asset: GeneratedNativeDialogueAssets) {
  const base = {
    collect: () => [],
    resolveEventKojo: () => [],
    resolveSpEventKojo: () => [],
  } as DialogueRouter;
  const pack = createGeneratedNativeDialoguePack(
    charaNum,
    variantId,
    asset,
    EMPTY_COUNTER,
    EMPTY_EVENT,
    EMPTY_PALAM,
    EMPTY_SP_EVENT,
    EMPTY_MARK,
  );
  return createNativeDialogueRouter(base, [pack]);
}

function asEvents(lines: readonly KojoLine[], charaNum: number) {
  return lines.map((line) => ({
    kind: "DIALOGUE_LINE" as const,
    timestamp: 0,
    charaNum,
    text: line.text,
    form: line.form,
  })) satisfies ObservationEvent[];
}

describe("generated first-meeting dialogue", () => {
  it("keeps Luna's authored first meeting resolvable instead of failing closed", () => {
    const router = encounterRouter(6, "0", lunaAsset as GeneratedNativeDialogueAssets);
    const result = router.resolveEncounterKojoInteractive!(6, stateFor(6, "0"), createRng(6), []);

    expect(result.status).not.toBe("unsupported");
    expect(result.lines.length).toBeGreaterThan(0);
  });

  it("does not replay the already shown MOMO Suika branch when a nested choice is picked", () => {
    const router = encounterRouter(10, "1", suikaMomoAsset as GeneratedNativeDialogueAssets);
    const state = stateFor(10, "1");
    const rng = createRng(10);
    const first = router.resolveEncounterKojoInteractive!(10, state, rng, []);
    expect(first.pending).not.toBeNull();

    const second = router.resolveEncounterKojoInteractive!(10, state, createRng(10), [0]);
    expect(second.pending).not.toBeNull();
    const afterFirstChoice = mergeReplayedTranscript([], 0, asEvents(second.lines, 10));

    const finished = router.resolveEncounterKojoInteractive!(10, state, createRng(10), [0, 0]);
    expect(finished.pending).toBeNull();
    const transcript = mergeReplayedTranscript(
      afterFirstChoice,
      0,
      asEvents(finished.lines, 10),
    );
    const text = transcript.filter((event) => event.kind === "DIALOGUE_LINE").map((event) => event.text);
    expect(text).toEqual(finished.lines.map((line) => line.text));
  });
});
