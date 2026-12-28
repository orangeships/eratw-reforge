import { describe, expect, it } from "vitest";
import {
  createNativeDialogueRouter,
  type CharacterDialoguePack,
} from "../../../runtime/kojo/native-dialogue.js";
import { isKojoAiFallbackEligible } from "../../../runtime/kojo/ai-fallback.js";
import { SUNNY_NATIVE_DIALOGUE_PACK } from "../../../runtime/kojo/native-packs/sunny.js";
import { AUNN_OVERSEAS_NATIVE_DIALOGUE_PACK, createAunnOverseasNativeDialoguePack } from "../../../runtime/kojo/native-packs/aunn-overseas.js";
import { createSuikaMomoNativeDialoguePack } from "../../../runtime/kojo/native-packs/suika-momo.js";
import { createGeneratedNativeDialoguePack, type GeneratedNativeDialogueAssets, type SharedCounterDialogueAssets, type SharedEventDialogueAssets, type SharedMarkDialogueAssets, type SharedPalamDialogueAssets, type SharedSpEventDialogueAssets } from "../../../runtime/kojo/native-packs/generated-assets.js";
import suikaMomoAsset from "../../../../web/app/game/suika-momo.native-dialogue.json";
import hakureiReimuAsset from "../../../../web/app/game/hakurei-reimu.native-dialogue.json";
import aunnOverseasSourceAsset from "../../../../web/app/game/aunn-overseas-source.native-dialogue.json";
import sharedCounterAsset from "../../../../web/app/game/shared-counter.native-dialogue.json";
import sharedEventAsset from "../../../../web/app/game/shared-event.native-dialogue.json";
import sharedPalamAsset from "../../../../web/app/game/shared-palam.native-dialogue.json";
import sharedSpEventAsset from "../../../../web/app/game/shared-spevent.native-dialogue.json";
import sharedMarkAsset from "../../../../web/app/game/shared-mark.native-dialogue.json";
import type { DialogueRouter, KojoResolution } from "../../../runtime/kojo/types.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import type { Rng } from "../../../runtime/command/types.js";
import { CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { TFLAG_ID, beginKojoExecutionFrame, setTflag } from "../../../runtime/state/tflag.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";

const rng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(items: readonly T[]) => items[0]!,
};

function rngAt(value: number): Rng {
  return { ...rng, int: () => value };
}

function resolution(text: string): KojoResolution {
  return {
    status: "resolved",
    lines: [{ form: "PRINTFORMW", line: 1, text }],
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
  };
}

function state(variantId = "0"): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: {
      5: { charaNum: 5, location: "神社:居間", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    selectedKojoVariants: { 5: variantId },
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

function aunnState(variantId = "1"): GameState {
  const next = state();
  delete next.charas[5];
  next.charas[120] = { charaNum: 120, location: "神社:居間", state: emptyCharaSlotState() };
  next.selectedKojoVariants = { 120: variantId };
  return next;
}

function suikaMomoState(): GameState {
  const next = state();
  delete next.charas[5];
  // callName pins the unbranded shared-COUNTER narration's %CALLNAME:TARGET%
  // resolution — the asset no longer bakes "萃香" into its text at build time.
  next.charas[10] = { charaNum: 10, callName: "萃香", location: "神社:居間", state: emptyCharaSlotState() };
  next.selectedKojoVariants = { 10: "1" };
  return next;
}

function hakureiReimuState(): GameState {
  const next = state();
  delete next.charas[5];
  next.charas[1] = { charaNum: 1, location: "绁炵ぞ:灞呴枔", state: emptyCharaSlotState() };
  next.selectedKojoVariants = { 1: "0" };
  return next;
}

const base: DialogueRouter = {
  collect: () => resolution("legacy-command").lines,
  collectDetailed: () => resolution("legacy-command"),
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
  resolveEncounterKojo: () => resolution("legacy-encounter").lines,
  resolveEncounterKojoDetailed: () => resolution("legacy-encounter"),
  resolveEncounterKojoInteractive: () => ({
    ...resolution("legacy-interactive-encounter"),
    pending: null,
  }),
};

const pack: CharacterDialoguePack = {
  charaNum: 5,
  variantId: "0",
  claims: (trigger) => trigger.kind === "character.firstMet" ||
    (trigger.kind === "command.completed" && trigger.commandNo === 300),
  rules: [
    {
      id: "sunny.first-met",
      on: "character.firstMet",
      priority: 10,
      when: () => true,
      lines: () => [{ form: "PRINTFORMW", line: 1, text: "native-encounter" }],
    },
  ],
};

describe("native dialogue router", () => {
  it("uses an owned native first-meeting rule before the legacy router", () => {
    const router = createNativeDialogueRouter(base, [pack]);
    const result = router.resolveEncounterKojoDetailed!(5, state(), rng);

    expect(result.status).toBe("resolved");
    expect(result.lines.map((line) => line.text)).toEqual(["native-encounter"]);
  });

  it("fails closed when an owned route has no matching native rule", () => {
    const router = createNativeDialogueRouter(base, [pack]);
    const result = router.collectDetailed!(5, 300, state(), rng);

    expect(result.status).toBe("gated");
    expect(result.lines).toEqual([]);
    expect(isKojoAiFallbackEligible(result.status)).toBe(false);
  });

  it("keeps unowned routes on the compatibility router", () => {
    const router = createNativeDialogueRouter(base, [pack]);
    const result = router.collectDetailed!(5, 301, state(), rng);

    expect(result.lines.map((line) => line.text)).toEqual(["legacy-command"]);
  });

  it("requires the pack's selected variant", () => {
    const router = createNativeDialogueRouter(base, [pack]);
    const result = router.resolveEncounterKojoDetailed!(5, state("1"), rng);

    expect(result.lines.map((line) => line.text)).toEqual(["legacy-encounter"]);
  });

  it("routes Sunny's migrated first meeting through the native pack", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const result = router.resolveEncounterKojoDetailed!(5, state(), rng);

    expect(result.status).toBe("resolved");
    expect(result.lines.map((line) => line.text).join("\n")).toContain("我是桑尼米尔克");
    expect(result.lines.map((line) => line.text).join("\n")).not.toContain("legacy-encounter");
  });

  it("routes overseas Aunn's selected first meeting through the native pack only", () => {
    const router = createNativeDialogueRouter(base, [AUNN_OVERSEAS_NATIVE_DIALOGUE_PACK]);
    const result = router.resolveEncounterKojoDetailed!(120, aunnState(), rng);
    expect(result.status).toBe("resolved");
    expect(result.lines.map((line) => line.text).join("\n")).toContain("高丽野阿吽");
    expect(result.lines.map((line) => line.text).join("\n")).not.toContain("legacy-encounter");

    const defaultVariant = router.resolveEncounterKojoDetailed!(120, aunnState("0"), rng);
    expect(defaultVariant.lines.map((line) => line.text)).toEqual(["legacy-encounter"]);
  });

  it("uses overseas Aunn's native yield and resist response pools", () => {
    const router = createNativeDialogueRouter(base, [AUNN_OVERSEAS_NATIVE_DIALOGUE_PACK]);
    expect(router.collectDetailed!(120, 360, aunnState(), rng).lines[0]?.text).toContain("老实服从");
    expect(router.collectDetailed!(120, 361, aunnState(), rng).lines[0]?.text).toContain("不挣扎");
    expect(router.collectDetailed!(120, 360, aunnState("0"), rng).lines[0]?.text).toBe("legacy-command");
  });

  it("composes Aunn's hand-audited overseas overrides with the full source asset", () => {
    const pack = createAunnOverseasNativeDialoguePack(
      aunnOverseasSourceAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const firstMeeting = router.resolveEncounterKojoDetailed!(120, aunnState(), rng);
    const generatedCommand = router.collectDetailed!(120, 300, aunnState(), rng);

    expect(aunnOverseasSourceAsset.sourceRouteCount).toBe(212);
    expect(firstMeeting.status).toBe("resolved");
    expect(firstMeeting.lines.length).toBeGreaterThan(0);
    expect(firstMeeting.lines.map((line) => line.text).join("\n")).not.toContain("legacy-encounter");
    expect(generatedCommand.status).not.toBe("not-authored");
    expect(generatedCommand.lines.map((line) => line.text).join("\n")).not.toContain("legacy-command");
  });

  it("routes the selected Suika MOMO conversation through its generated source asset", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const result = router.collectDetailed!(10, 300, suikaMomoState(), rng);

    expect(suikaMomoAsset.sourceRouteCount).toBe(298);
    expect(result.status).toBe("resolved");
    expect(result.lines.length).toBeGreaterThan(0);
    expect(result.lines.map((line) => line.text).join("\n")).not.toContain("legacy-command");
  });

  it("preserves both authored choice stages in Suika's first meeting", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);

    const first = router.resolveEncounterKojoInteractive!(10, suikaMomoState(), rng, []);
    expect(first.pending?.options.map((option) => option.label)).toEqual([
      "[有一点点印象]", "[完全想不起来]",
    ]);

    const second = router.resolveEncounterKojoInteractive!(10, suikaMomoState(), rng, [0]);
    expect(second.pending?.options.map((option) => option.label)).toEqual([
      "[伊吹萃香]", "[西瓜]",
    ]);

    const completed = router.resolveEncounterKojoInteractive!(10, suikaMomoState(), rng, [0, 0]);
    expect(completed.pending).toBeNull();
    expect(completed.lines.map((line) => line.text).join("\n")).toContain("啊，你是伊吹萃香对吧");
  });

  it("routes Reimu's indexed default COM asset without legacy fallback", () => {
    const pack = createGeneratedNativeDialoguePack(
      1,
      "0",
      hakureiReimuAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const result = router.collectDetailed!(1, 300, hakureiReimuState(), rng);

    expect(hakureiReimuAsset.sourceRouteCount).toBe(280);
    expect(result.status).toBe("resolved");
    expect(result.lines.length).toBeGreaterThan(0);
    expect(result.lines.map((line) => line.text).join("\n")).not.toContain("legacy-command");
  });

  it("keeps Reimu's SCOM route ownership tied to canonical TFLAG:50", () => {
    const pack = createGeneratedNativeDialoguePack(
      1,
      "0",
      hakureiReimuAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const specialCommand = hakureiReimuState();
    setTflag(specialCommand, TFLAG_ID.娲剧敓銈炽優銉炽儔, 60);
    const result = router.collectDetailed!(1, 60, specialCommand, rng);

    expect(result.status).not.toBe("not-authored");
    expect(result.lines.map((line) => line.text).join("\n")).not.toContain("legacy-command");
  });

  it("preserves literal wrapper dispatcher returns instead of the indexed _1 body return", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const specialCommand = suikaMomoState();
    setTflag(specialCommand, TFLAG_ID.派生コマンド, 5);
    expect(router.collectDetailed!(10, 5, specialCommand, rng).returnValue).toBe(1);
  });

  it("emits the upstream shared COUNTER text before Suika's personal action body", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const result = router.resolveCounterKojoDetailed!(10, 1, suikaMomoState(), rng);
    const lines = result.lines.map((line) => line.text);

    expect(sharedCounterAsset.sourceActionCount).toBe(81);
    expect(result.status).toBe("resolved");
    expect(lines[0]).toContain("离得好近");
    expect(lines.slice(1).join("\n")).toContain("靠的太近");
  });

  it("seeds COUNTER's dispatcher-local subject only without a DATUI prelude", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const clean = router.resolveCounterKojoDetailed!(10, 50, suikaMomoState(), rng);
    expect(clean.unsupportedPredicates).not.toContain("有主语 < 2");

    const withDatuiPrelude = suikaMomoState();
    withDatuiPrelude.charas[10]!.state.TCVAR[TCVAR_ID.脱衣主角下半身] = 1;
    const blocked = router.resolveCounterKojoDetailed!(10, 50, withDatuiPrelude, rng);
    expect(blocked.status).toBe("unsupported");
    expect(blocked.diagnostics).toContainEqual(
      expect.objectContaining({ detail: expect.stringContaining("DATUI_MESSAGE prelude") }),
    );
  });

  it("emits shared MESSAGE_GOODMONING before Suika's personal Event 2 body", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const result = router.resolveEventKojoDetailed!(10, 2, suikaMomoState(), rng, [2, 0]);
    const lines = result.lines.map((line) => line.text);

    expect(sharedEventAsset.sourceArmCount).toBe(1);
    expect(result.status).toBe("resolved");
    const sharedIndex = lines.findIndex((line) => /醒来后/.test(line));
    const personalIndex = lines.findIndex((line) => /你起来的时候/.test(line));
    expect(sharedIndex).toBeGreaterThanOrEqual(0);
    expect(personalIndex).toBeGreaterThan(sharedIndex);
  });

  it("emits shared PALAM_MESSAGE_F before Suika's personal F body, gated by per-frame bit 7", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const first = router.resolvePalamKojoDetailed!(10, "F", "", suikaMomoState(), rng);
    const lines = first.lines.map((line) => line.text);

    expect(sharedPalamAsset.sourceArmCount).toBeGreaterThanOrEqual(1);
    expect((sharedPalamAsset.dedupBits as Record<string, number>).F).toBe(7);
    expect(first.status).toBe("resolved");
    expect(lines[0]).toContain("马上要高潮");
    expect(lines.slice(1).join("\n")).toContain("苦闷的扭动着身体");
    expect(first.hostEvents).toContainEqual({ kind: "reset-color" });
    expect(first.diagnostics).not.toContainEqual(
      expect.objectContaining({ detail: expect.stringContaining("omitted non-text color channel") }),
    );
    // bit-set effect must be staged so the commit path writes it to the frame
    expect(
      first.effects.some(
        (effect) =>
          effect.kind === "frame-double-message-bit" &&
          effect.target === 10 &&
          effect.bit === 7,
      ),
    ).toBe(true);
  });

  it("fails closed when a required shared Event asset is unavailable", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      { sourceArmCount: 0, byArm: {} },
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const result = createNativeDialogueRouter(base, [pack])
      .resolveEventKojoDetailed!(10, 2, suikaMomoState(), rng, [2, 0]);
    expect(result.status).toBe("unsupported");
    expect(result.lines).toEqual([]);
    expect(result.effects).toEqual([]);
    expect(isKojoAiFallbackEligible(result.status)).toBe(false);
  });

  it("fails closed when the shared PALAM asset is unavailable for a registered arm", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      { sourceArmCount: 0, byArm: {}, dedupBits: {}, colorResetArms: {}, terminalWaitArms: {} },
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const result = createNativeDialogueRouter(base, [pack])
      .resolvePalamKojoDetailed!(10, "F", "", suikaMomoState(), rng);
    expect(result.status).toBe("unsupported");
    expect(result.lines).toEqual([]);
    expect(result.effects).toEqual([]);
    expect(isKojoAiFallbackEligible(result.status)).toBe(false);
  });

  it("silences a second PALAM_MESSAGE_F call in the same execution frame", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const s0 = suikaMomoState();
    beginKojoExecutionFrame(s0 as GameState, 0, 10, 405);
    // First call: full shared + personal, bit 7 staged for commit.
    const first = router.resolvePalamKojoDetailed!(10, "F", "", s0, rng);
    expect(first.status).toBe("resolved");
    expect(first.lines.length).toBeGreaterThan(0);

    // Commit the staged effects so the frame records the bit.
    const s1 = applyKojoEffects(s0, first.effects);
    expect(s1.turnContext?.frame?.doubleMessageBlockedByChara?.[10]).toBe(1 << 7);

    // Second call inside the same frame: shared suppressed, no body.
    const second = router.resolvePalamKojoDetailed!(10, "F", "", s1, rng);
    expect(second.status).toBe("gated");
    expect(second.lines).toEqual([]);
    expect(second.effects).toEqual([]);
  });

  it("lets PALAM_MESSAGE_F render again after a fresh execution frame", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const s0 = suikaMomoState();
    beginKojoExecutionFrame(s0 as GameState, 0, 10, 405);
    const first = router.resolvePalamKojoDetailed!(10, "F", "", s0, rng);
    const s1 = applyKojoEffects(s0, first.effects);

    // Simulate the next command: a fresh frame wipes the dedup bit.
    const s2 = { ...s1 } as GameState;
    beginKojoExecutionFrame(s2 as GameState, 0, 10, 406);
    expect(s2.turnContext?.frame?.doubleMessageBlockedByChara?.[10] ?? 0).toBe(0);

    const next = router.resolvePalamKojoDetailed!(10, "F", "", s2, rng);
    expect(next.status).toBe("resolved");
    expect(next.lines.length).toBeGreaterThan(0);
    expect(
      next.effects.some(
        (effect) =>
          effect.kind === "frame-double-message-bit" &&
          effect.target === 10 &&
          effect.bit === 7,
      ),
    ).toBe(true);
  });

  it("drops the shared second-line body when FLAG:70 time stop is active and CFLAG:344 != 1", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const s = suikaMomoState();
    beginKojoExecutionFrame(s as GameState, 0, 10, 405);
    s.flagStore[FLAG_ID.時間停止] = 1; // FLAG:70 = 1, time-stopped target
    s.charas[10]!.state.CFLAG[CFLAG_ID.時間停止行動] = 0; // CFLAG:344 = 0 → suppress second line
    const result = router.resolvePalamKojoDetailed!(10, "F", "", s, rng);
    expect(result.status).toBe("resolved");
    const text = result.lines.map((line) => line.text).join("\n");
    expect(text).toContain("马上要高潮");
    expect(text).not.toContain("苦闷的扭动着身体");
  });

  it("keeps the shared second-line body when time stop is broken (CFLAG:344 == 1)", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const s = suikaMomoState();
    beginKojoExecutionFrame(s as GameState, 0, 10, 405);
    s.flagStore[FLAG_ID.時間停止] = 1; // time stop on
    s.charas[10]!.state.CFLAG[CFLAG_ID.時間停止行動] = 1; // CFLAG:344 == 1 → second line shows
    const result = router.resolvePalamKojoDetailed!(10, "F", "", s, rng);
    expect(result.status).toBe("resolved");
    const text = result.lines.map((line) => line.text).join("\n");
    expect(text).toContain("苦闷的扭动着身体");
  });

  it("never writes the dedup bit to long-lived GameState fields or save migration output", () => {
    const s0 = suikaMomoState();
    beginKojoExecutionFrame(s0 as GameState, 0, 10, 405);
    const sAfter = applyKojoEffects(s0, [
      { kind: "frame-double-message-bit", target: 10, bit: 7 },
    ]);
    // Only the frame-local map carries the bit; top-level chara state, FLAG,
    // CFLAG, TCVAR must not be polluted.
    expect(sAfter.turnContext?.frame?.doubleMessageBlockedByChara?.[10]).toBe(1 << 7);
    expect(sAfter.charas[10]!.state.CFLAG[7] ?? 0).toBe(0);
    expect(sAfter.flagStore[7] ?? 0).toBe(0);
    // Save migration intentionally drops turnContext, so the bit cannot survive
    // a save/load round-trip.
    const migrated = applyKojoEffects({ ...sAfter, turnContext: undefined }, []);
    expect(migrated.turnContext).toBeUndefined();
  });

  it("renders shared PALAM_MESSAGE_C (post-training) body before personal lines", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const result = router.resolvePalamKojoDetailed!(10, "C", "", suikaMomoState(), rng);
    // PALAM_C is a complex post-training aggregator; verify the shared
    // prologue was generated (seq with branches) and the bit-set effect was
    // staged. With the default fixture state none of the body branches fire,
    // so the resolution lands at "gated" rather than "resolved" — but the
    // personal arm still ran (bit-set is staged) instead of being blocked by
    // an `unsupported` shared body.
    expect((sharedPalamAsset.dedupBits as Record<string, number>).C).toBe(4);
    expect(sharedPalamAsset.byArm.C?.type).toBe("seq");
    expect(["resolved", "gated"]).toContain(result.status);
    expect(
      result.effects.some(
        (effect) =>
          effect.kind === "frame-double-message-bit" &&
          effect.target === 10 &&
          effect.bit === 4,
      ),
    ).toBe(true);
  });

  it("keeps PALAM_MESSAGE_E executable when its only WAIT is terminal", () => {
    expect(sharedPalamAsset.terminalWaitArms.E).toBe(true);
    expect(sharedPalamAsset.byArm.E?.type).toBe("seq");
    expect(sharedPalamAsset.byArm.A?.type).toBe("unsupported-effect");
  });

  it("silences PALAM_MESSAGE_A when its shared body is unsupported-effect and keeps personal lines", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    // PALAM_A has a mid-function WAIT followed by RETURN on one branch, so
    // it requires a real continuation rather than a terminal UI boundary.
    expect(sharedPalamAsset.byArm.A?.type).toBe("unsupported-effect");
    const result = router.resolvePalamKojoDetailed!(10, "A", 0, suikaMomoState(), rng);
    expect(result.unsupportedEffects.some((effect) => effect.includes("A shared host reported unsupported"))).toBe(true);
  });

  it("renders shared SPEVENT_MESSAGE_2 (date confession) body before personal lines", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const s = suikaMomoState();
    beginKojoExecutionFrame(s as GameState, 0, 10, 405);
    // ARG=1 → confession accepted branch.
    const result = router.resolveSpEventKojoDetailed!(10, 2, s, rng, [1]);
    expect((sharedSpEventAsset.dedupBits as Record<string, number>)["2"]).toBe(13);
    expect(sharedSpEventAsset.bySubid["2"]?.type).toBe("seq");
    // The personal wrapper and shared prologue now both resolve; the shared
    // frame-dedup effect remains staged for the caller to commit.
    expect(result.status).toBe("resolved");
    expect(
      result.effects.some(
        (effect) =>
          effect.kind === "frame-double-message-bit" &&
          effect.target === 10 &&
          effect.bit === 13,
      ),
    ).toBe(true);
  });

  it("silences the second SPEVENT_MESSAGE_2 call in the same frame", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const s = suikaMomoState();
    beginKojoExecutionFrame(s as GameState, 0, 10, 405);
    const first = router.resolveSpEventKojoDetailed!(10, 2, s, rng, [0]);
    const s1 = applyKojoEffects(s, first.effects);
    expect(s1.turnContext?.frame?.doubleMessageBlockedByChara?.[10]).toBe(1 << 13);
    const second = router.resolveSpEventKojoDetailed!(10, 2, s1, rng, [0]);
    expect(second.status).toBe("gated");
    expect(second.lines).toEqual([]);
  });

  it("expands shared MARK_MESSAGE helpers before Suika's personal mark arm", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const s = suikaMomoState();
    beginKojoExecutionFrame(s as GameState, 0, 10, 405);
    setTflag(s, TFLAG_ID.反発刻印取得, 1);
    const result = router.resolveMarkKojoDetailed!(10, 1, s, rng);
    expect(sharedMarkAsset.dedupBit).toBe(8);
    expect(result.status).toBe("resolved");
    expect(result.lines.map((line) => line.text).join("\n")).toContain("用锐利的视线望着这边");
    expect(result.lines.map((line) => line.text).join("\n")).toContain("获得了反感刻印LV1");
    expect(result.hostEvents).toContainEqual({ kind: "reset-color" });
    expect(
      result.effects.some(
        (effect) =>
          effect.kind === "frame-double-message-bit" &&
          effect.target === 10 &&
          effect.bit === 8,
      ),
    ).toBe(true);
  });

  it("keeps a shared-only COUNTER action visible and fails closed when its shared asset is unavailable", () => {
    const assets = suikaMomoAsset as unknown as GeneratedNativeDialogueAssets;
    const pack = createSuikaMomoNativeDialoguePack(
      assets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const sharedOnly = router.resolveCounterKojoDetailed!(10, 22, suikaMomoState(), rng);

    expect(sharedOnly.status).toBe("resolved");
    expect(sharedOnly.lines.length).toBeGreaterThan(0);

    const missingSharedPack = createSuikaMomoNativeDialoguePack(
      assets,
      { sourceActionCount: 0, byAction: {} },
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const missingShared = createNativeDialogueRouter(base, [missingSharedPack])
      .resolveCounterKojoDetailed!(10, 1, suikaMomoState(), rng);
    expect(missingShared.status).toBe("unsupported");
    expect(missingShared.lines).toEqual([]);
    expect(isKojoAiFallbackEligible(missingShared.status)).toBe(false);
  });

  it("renders shared COUNTER formatters and pauses its numeric input menu", () => {
    const pack = createSuikaMomoNativeDialoguePack(
      suikaMomoAsset as unknown as GeneratedNativeDialogueAssets,
      sharedCounterAsset as unknown as SharedCounterDialogueAssets,
      sharedEventAsset as unknown as SharedEventDialogueAssets,
      sharedPalamAsset as unknown as SharedPalamDialogueAssets,
      sharedSpEventAsset as unknown as SharedSpEventDialogueAssets,
      sharedMarkAsset as unknown as SharedMarkDialogueAssets,
    );
    const router = createNativeDialogueRouter(base, [pack]);
    const formatterState = suikaMomoState();
    formatterState.master.state.TALENT[TALENT_ID.性別] = 2;
    formatterState.charas[10]!.state.TALENT[TALENT_ID.性別] = 1;

    const formatted = router.resolveCounterKojoDetailed!(10, 53, formatterState, rng);
    expect(formatted.status).toBe("resolved");
    expect(formatted.lines.map((line) => line.text).join("")).toContain("肉棒");
    expect(formatted.lines.map((line) => line.text).join("")).not.toContain("TINKO");

    const paused = router.resolveCounterKojoInteractive!(10, 92, formatterState, rng, []);
    expect(paused.pending?.options.map((option) => option.label)).toEqual([
      "对不起还是请放过我吧",
      "请温柔一点哦",
    ]);
    expect(paused.lines.map((line) => line.text).join("\n")).not.toContain("[0]");

    const accepted = router.resolveCounterKojoInteractive!(10, 92, formatterState, rng, [1]);
    expect(accepted.pending).toBeNull();
    expect(accepted.lines.map((line) => line.text).join("\n")).toContain("萃香的眼睛亮了起来");
  });

  it("does not let the interactive first-meeting path bypass a native pack", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const result = router.resolveEncounterKojoInteractive!(5, state(), rng, []);

    expect(result.status).toBe("resolved");
    expect(result.lines.map((line) => line.text).join("\n")).toContain("我是桑尼米尔克");
    expect(result.lines.map((line) => line.text).join("\n")).not.toContain("legacy-interactive-encounter");
  });

  it("uses Sunny's semantic ordinary conversation rule instead of the static tree", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const result = router.collectDetailed!(5, 300, state(), rng);

    expect(result.status).toBe("resolved");
    expect(result.lines.map((line) => line.text).join("\n")).toContain("灵梦桑最近好久没有被作为恶作剧的目标");
    expect(result.lines.map((line) => line.text).join("\n")).not.toContain("legacy-command");
  });

  it("uses Sunny's semantic tea rule with upstream priority order", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);

    const timeStopped = state();
    timeStopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(router.collectDetailed!(5, 301, timeStopped, rng).lines).toEqual([]);

    const angry = state();
    angry.charas[5]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(router.collectDetailed!(5, 301, angry, rng).lines).toEqual([]);

    const love = state();
    love.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(router.collectDetailed!(5, 301, love, rng).lines[0]?.text).toContain("滋滋");

    const affection = state();
    affection.charas[5]!.state.TALENT[TALENT_ID.思慕] = 1;
    expect(router.collectDetailed!(5, 301, affection, rng).lines[0]?.text).toContain("甜包子");

    const ordinary = router.collectDetailed!(5, 301, state(), rng);
    expect(ordinary.lines[0]?.text).toContain("恶作剧前的茶");
    expect(ordinary.lines.map((line) => line.text).join("\n")).not.toContain("legacy-command");
  });

  it("uses Sunny's semantic touch rule and preserves its RAND default arm", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);

    const timeStopped = state();
    timeStopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(router.collectDetailed!(5, 302, timeStopped, rng).lines).toEqual([]);

    const pentUp = state();
    pentUp.charas[5]!.state.CFLAG[CFLAG_ID.溜まってる度] = 501;
    pentUp.charas[5]!.state.TALENT[TALENT_ID.無知] = 1;
    pentUp.charas[5]!.state.EXP[EXP_ID.絶頂経験] = 11;
    expect(router.collectDetailed!(5, 302, pentUp, rng).lines[0]?.text).toContain("摩擦这里");
    expect(router.collectDetailed!(5, 302, pentUp, rngAt(2)).lines[0]?.text).toContain("多摸一摸");

    const love = state();
    love.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(router.collectDetailed!(5, 302, love, rng).lines[0]?.text).toContain("尽情的抚摸");

    const affection = state();
    affection.charas[5]!.state.TALENT[TALENT_ID.思慕] = 1;
    expect(router.collectDetailed!(5, 302, affection, rng).lines[0]?.text).toContain("啊哈哈哈哈");

    const ordinary = router.collectDetailed!(5, 302, state(), rng);
    expect(ordinary.lines[0]?.text).toContain("猜硬币游戏");
    expect(ordinary.lines.map((line) => line.text).join("\n")).not.toContain("legacy-command");
  });

  it("uses Sunny's named pregnancy facts for the lap-pillow route", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);

    const latePregnancy = state();
    latePregnancy.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    latePregnancy.charas[5]!.state.TALENT[TALENT_ID.妊娠] = 1;
    latePregnancy.charas[5]!.state.CFLAG[CFLAG_ID.妊娠経過日数] = 41;
    expect(router.collectDetailed!(5, 305, latePregnancy, rng).lines[0]?.text).toContain("快看ー是爸爸");

    const unaware = state();
    unaware.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    unaware.charas[5]!.state.TALENT[TALENT_ID.妊娠] = 1;
    unaware.charas[5]!.state.CFLAG[CFLAG_ID.妊娠経過日数] = 41;
    unaware.charas[5]!.state.CFLAG[CFLAG_ID.無自覚妊娠] = 1;
    expect(router.collectDetailed!(5, 305, unaware, rng).lines[0]?.text).toContain("像夫妇一样");

    const affection = state();
    affection.charas[5]!.state.TALENT[TALENT_ID.思慕] = 1;
    expect(router.collectDetailed!(5, 305, affection, rng).lines[0]?.text).toContain("嗨呀");

    const ordinary = router.collectDetailed!(5, 305, state(), rng);
    expect(ordinary.lines[0]?.text).toContain("分叉的头发");
    expect(ordinary.lines.map((line) => line.text).join("\n")).not.toContain("legacy-command");
  });

  it("uses Sunny's named pregnancy facts for belly-rub dialogue", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const latePregnancy = state();
    latePregnancy.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    latePregnancy.charas[5]!.state.TALENT[TALENT_ID.妊娠] = 1;
    latePregnancy.charas[5]!.state.CFLAG[CFLAG_ID.妊娠経過日数] = 41;
    expect(router.collectDetailed!(5, 306, latePregnancy, rng).lines[0]?.text).toContain("肚子里的孩子");

    const ordinary = router.collectDetailed!(5, 306, state(), rng);
    expect(ordinary.lines[0]?.text).toContain("不太舒服");
    expect(ordinary.lines.map((line) => line.text).join("\n")).not.toContain("legacy-command");
  });

  it("preserves Sunny's distinct cheek-pinch time-stop, anger, and sleep paths", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const timeStopped = state();
    timeStopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(router.collectDetailed!(5, 307, timeStopped, rng).lines).toEqual([]);

    const angry = state();
    angry.charas[5]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(router.collectDetailed!(5, 307, angry, rng).lines[0]?.text).toContain("嘶ー嗯");

    const sleeping = state();
    sleeping.charas[5]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(router.collectDetailed!(5, 307, sleeping, rng).lines[0]?.text).toContain("再睡5分钟");

    const love = state();
    love.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(router.collectDetailed!(5, 307, love, rng).lines[0]?.text).toContain("脸颊很软");

    const ordinary = router.collectDetailed!(5, 307, state(), rng);
    expect(ordinary.lines[0]?.text).toContain("真是碍事");
  });

  it("fails closed for Sunny's awake cheek-poke and resolves its sleeping route", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const awake = router.collectDetailed!(5, 308, state(), rng);
    expect(awake.status).toBe("gated");
    expect(awake.lines).toEqual([]);
    expect(isKojoAiFallbackEligible(awake.status)).toBe(false);

    const sleeping = state();
    sleeping.charas[5]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(router.collectDetailed!(5, 308, sleeping, rng).lines[0]?.text).toContain("还没上年纪");
  });

  it("uses the turn-local command outcome for Sunny's apology route", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const acceptedLove = state();
    acceptedLove.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(router.collectDetailed!(5, 303, acceptedLove, rng).lines[0]?.text).toContain("诚意");

    const rejectedAffection = state();
    rejectedAffection.charas[5]!.state.TALENT[TALENT_ID.思慕] = 1;
    setTflag(rejectedAffection, TFLAG_ID.SELECTCOM的分岐, -1);
    expect(router.collectDetailed!(5, 303, rejectedAffection, rng).lines[0]?.text).toContain("还很生气");

    const rejectedOrdinary = state();
    setTflag(rejectedOrdinary, TFLAG_ID.SELECTCOM的分岐, -2);
    expect(router.collectDetailed!(5, 303, rejectedOrdinary, rng).lines[0]?.text).toContain("要打架");
  });

  it("uses named standard command results for Sunny's toast and care routes", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    expect(router.collectDetailed!(5, 334, state(), rng).lines[0]?.text).toContain("快喝快喝");

    const greatToast = state();
    setTflag(greatToast, TFLAG_ID.SELECTCOM的分岐, 1);
    expect(router.collectDetailed!(5, 334, greatToast, rng).lines[0]?.text).toContain("再一次干~杯");

    const failedToast = state();
    setTflag(failedToast, TFLAG_ID.SELECTCOM的分岐, -1);
    expect(router.collectDetailed!(5, 334, failedToast, rng).lines[0]?.text).toContain("不喝喝我的酒");

    expect(router.collectDetailed!(5, 335, state(), rng).lines[0]?.text).toContain("头好痛");
    const greatCare = state();
    setTflag(greatCare, TFLAG_ID.SELECTCOM的分岐, 1);
    expect(router.collectDetailed!(5, 335, greatCare, rng).lines[0]?.text).toContain("谢谢你");

    const other = state();
    setTflag(other, TFLAG_ID.SELECTCOM的分岐, 2);
    const gated = router.collectDetailed!(5, 334, other, rng);
    expect(gated.status).toBe("gated");
    expect(isKojoAiFallbackEligible(gated.status)).toBe(false);
  });

  it("uses the distinct resolution override for Sunny's drugged-tea route", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    expect(router.collectDetailed!(5, 331, state(), rng).lines[0]?.text).toContain("不可思议的味道");

    const great = state();
    setTflag(great, TFLAG_ID.口上によるCOM成否判定, 1);
    expect(router.collectDetailed!(5, 331, great, rng).lines[0]?.text).toContain("有点口渴");

    const failed = state();
    setTflag(failed, TFLAG_ID.口上によるCOM成否判定, -1);
    expect(router.collectDetailed!(5, 331, failed, rng).lines[0]?.text).toContain("味道好苦");

    const other = state();
    setTflag(other, TFLAG_ID.口上によるCOM成否判定, -2);
    expect(router.collectDetailed!(5, 331, other, rng).lines[0]?.text).toContain("现在不渴");
  });

  it("uses named alcohol taste for Sunny's serving-drink route", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    expect(router.collectDetailed!(5, 332, state(), rng).lines[0]?.text).toContain("总觉得不太好");

    const liked = state();
    setTflag(liked, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, 52);
    expect(router.collectDetailed!(5, 332, liked, rng).lines[0]?.text).toContain("酒鬼");

    const neutral = state();
    setTflag(neutral, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, 51);
    const gated = router.collectDetailed!(5, 332, neutral, rng);
    expect(gated.status).toBe("gated");
    expect(gated.lines).toEqual([]);
    expect(isKojoAiFallbackEligible(gated.status)).toBe(false);
  });

  it("preserves Sunny's head-pat time-stop, anger, sleep, and relationship precedence", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const timeStopped = state();
    timeStopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(router.collectDetailed!(5, 309, timeStopped, rng).lines).toEqual([]);

    const angry = state();
    angry.charas[5]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(router.collectDetailed!(5, 309, angry, rng).lines[0]?.text).toContain("不会轻易");

    const sleeping = state();
    sleeping.charas[5]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(router.collectDetailed!(5, 309, sleeping, rng).lines[0]?.text).toContain("姆喵姆喵");

    const love = state();
    love.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(router.collectDetailed!(5, 309, love, rng).lines[0]?.text).toContain("双马尾");

    const ordinary = router.collectDetailed!(5, 309, state(), rng);
    expect(ordinary.lines[0]?.text).toContain("头感觉昏昏沉沉");
  });

  it("preserves Sunny's on-lap time-stop, anger, and relationship routes", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const timeStopped = state();
    timeStopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(router.collectDetailed!(5, 336, timeStopped, rng).lines).toEqual([]);

    const angry = state();
    angry.charas[5]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(router.collectDetailed!(5, 336, angry, rng).lines[0]?.text).toContain("Masterーspark");

    const love = state();
    love.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(router.collectDetailed!(5, 336, love, rng).lines[0]?.text).toContain("呼ー…呼ー");

    const affection = state();
    affection.charas[5]!.state.TALENT[TALENT_ID.思慕] = 1;
    expect(router.collectDetailed!(5, 336, affection, rng).lines[0]?.text).toContain("不可思议");

    const ordinary = router.collectDetailed!(5, 336, state(), rng);
    expect(ordinary.lines[0]?.text).toContain("头睡不安稳");
  });

  it("prioritizes Sunny's time-stop, anger, arousal, and relationship contexts", () => {
    const router = createNativeDialogueRouter(base, [SUNNY_NATIVE_DIALOGUE_PACK]);
    const timeStopped = state();
    timeStopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(router.collectDetailed!(5, 300, timeStopped, rng).lines).toEqual([]);

    const angry = state();
    angry.charas[5]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(router.collectDetailed!(5, 300, angry, rng).lines[0]?.text).toContain("听腻了");

    const pentUp = state();
    pentUp.charas[5]!.state.CFLAG[CFLAG_ID.溜まってる度] = 501;
    pentUp.charas[5]!.state.TALENT[TALENT_ID.無知] = 1;
    pentUp.charas[5]!.state.EXP[EXP_ID.絶頂経験] = 11;
    expect(router.collectDetailed!(5, 300, pentUp, rng).lines[0]?.text).toContain("没什么事");

    const love = state();
    love.charas[5]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(router.collectDetailed!(5, 300, love, rng).lines[0]?.text).toContain("然后呢");

    const affection = state();
    affection.charas[5]!.state.TALENT[TALENT_ID.思慕] = 1;
    expect(router.collectDetailed!(5, 300, affection, rng).lines[0]?.text).toContain("内衣雨");
  });
});
