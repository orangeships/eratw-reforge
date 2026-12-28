import { cloneGameState, type GameState } from "../state/game-state.js";
import { setKojoAffinity } from "../world/relation.js";
import { deliverEikiPiece, holdEikiPiece } from "../state/eiki-collection.js";
import { writeEikiDiary } from "./eiki-diary.js";
import { commitOrinGift } from "../state/panty-collection.js";
import { answerWorkplaceInvitation, commitKagerouRetrieval } from "../state/kagerou.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { recordKojoClone } from "./stats.js";
import type { KojoEffectTarget, KojoStagedEffect } from "./types.js";
import type { DialogueRouter, KojoLine, InteractiveKojoResolution } from "./types.js";
import type { Rng } from "../command/types.js";
import { createTurnContext, getTflag, setTflag } from "../state/tflag.js";
import { writeKojoProgress } from "../state/kojo-progress.js";
import { ensureFishingGear } from "../state/fishing.js";
import { advanceTimeTicks, CFLAG_ID, SAVEDATA_KEY } from "../state/settlement.js";
import { withKojoClock } from "./kojo-clock.js";
import { roomIdToLocation, setSlotLocation } from "../world/room-id-location.js";

function memoryBucket(
  state: GameState,
  charaNum: number,
  memory: "FIRSTTIME" | "ONCE",
): Record<string, true> {
  state.kojoMemory ??= {};
  state.kojoMemory[charaNum] ??= { firstTime: {}, once: {} };
  return memory === "FIRSTTIME"
    ? state.kojoMemory[charaNum]!.firstTime
    : state.kojoMemory[charaNum]!.once;
}

type DirectEffect = Extract<KojoStagedEffect, { target: KojoEffectTarget }>;

function writeDirectEffect(state: GameState, effect: DirectEffect): void {
  const { target, value } = effect;
  if (target.ns === "FLAG") {
    const current = state.flagStore[target.id] ?? 0;
    state.flagStore[target.id] = applyOperation(current, effect.kind, value);
    return;
  }
  if (target.ns === "TFLAG") {
    setTflag(
      state,
      target.id,
      applyOperation(getTflag(state, target.id), effect.kind, value),
    );
    return;
  }
  if (target.ns === "MONEY") {
    if (target.id === 0) {
      state.money = applyOperation(state.money, effect.kind, value);
    } else if (target.id === 2) {
      state.casinoChips = applyOperation(state.casinoChips ?? 0, effect.kind, value);
    }
    return;
  }
  if (target.ns === "ITEM") {
    state.items ??= {};
    const current = state.items[target.id] ?? 0;
    state.items[target.id] = applyOperation(current, effect.kind, value);
    return;
  }

  if (target.ns === "TIME") {
    // TIME:0 is the global minute clock. Other TIME dimensions are weather
    // projections/derived reads and are intentionally not writable here.
    if (target.id !== 0 || effect.kind === "set-bit" || effect.kind === "clear-bit") return;
    if (effect.kind === "add") {
      advanceTimeTicks(state, value);
      return;
    }
    if (effect.kind === "set") {
      const desiredMinute = Math.max(0, Math.min(1439, Math.trunc(value)));
      const currentMinute = ((state.time.tickValue % 1440) + 1440) % 1440;
      const delta = desiredMinute - currentMinute;
      if (delta > 0) advanceTimeTicks(state, delta);
    }
    return;
  }

  if (target.ns === "DOWNBASE") {
    // DOWNBASE is an authored drain channel, not a persisted bag. Positive
    // values consume the selected BASE gauge and are floored at zero; this
    // is the same convention used by command settlement/free-action code.
    if (effect.kind !== "set" && effect.kind !== "add") return;
    const subject =
      typeof target.scope === "number"
        ? target.scope
        : target.scope === "MASTER"
          ? 0
          : undefined;
    if (subject === undefined) return;
    const slot = subject === 0 ? state.master : state.charas[subject];
    if (!slot) return;
    const current = slot.state.BASE[target.id] ?? 0;
    slot.state.BASE[target.id] = Math.max(0, current - value);
    return;
  }

  if (target.ns === "DIARY" || target.ns === "MAX_DIARY_PAGE" || target.ns === "PAGESET") {
    const subject =
      typeof target.scope === "number"
        ? target.scope
        : target.scope === "MASTER"
          ? 0
          : undefined;
    // Diary targets are resolved by the router before staging. Unknown or
    // dynamic subjects must not redirect a write to an arbitrary character.
    if (subject === undefined || subject < 0) return;
    if (target.ns === "DIARY") {
      if (target.id <= 0) return; // page 0 is an upstream sentinel
      state.diaryFlags ??= {};
      const flags = (state.diaryFlags[subject] ??= {});
      // The source occasionally contains an authored value outside the
      // documented 0..3 status set; preserve it for save fidelity instead of
      // silently clamping the imported value.
      (flags as Record<number, number>)[target.id] = applyOperation(
        (flags as Record<number, number>)[target.id] ?? 0,
        effect.kind,
        value,
      );
    } else if (target.ns === "MAX_DIARY_PAGE") {
      if (target.id !== 0) return;
      state.diaryMaxPage ??= {};
      state.diaryMaxPage[subject] = applyOperation(state.diaryMaxPage[subject] ?? 0, effect.kind, value);
    } else {
      if (target.id <= 0) return; // PAGESET slots are one-based
      state.diaryPageSet ??= {};
      const pageSet = (state.diaryPageSet[subject] ??= {});
      pageSet[target.id] = applyOperation(pageSet[target.id] ?? 0, effect.kind, value);
    }
    return;
  }

  if (target.ns === "SOURCE" || target.ns === "NOWEX") {
    const frame = state.turnContext?.frame;
    if (!frame) return;
    const subject =
      typeof target.scope === "number"
        ? target.scope
        : target.scope === "MASTER"
          ? 0
          : undefined;
    // TARGET should have been resolved by the router before staging. Never
    // redirect an unresolved frame write to an arbitrary character.
    if (subject === undefined) return;
    const byChara = target.ns === "SOURCE" ? frame.sourceByChara : frame.nowExByChara;
    const bag = (byChara[subject] ??= {});
    bag[target.id] = applyOperation(bag[target.id] ?? 0, effect.kind, value);
    return;
  }

  const subject =
    typeof target.scope === "number"
      ? target.scope
      : target.scope === "MASTER"
        ? 0
        : target.scope === "TARGET"
          ? undefined
          : undefined;
  // TARGET is resolved by the router before staging. A surviving TARGET scope
  // is malformed input and must not mutate an arbitrary slot.
  if (subject === undefined) return;
  const slot = subject === 0 ? state.master : state.charas[subject];
  if (!slot) return;
  const bag = slot.state[target.ns];
  const current = bag[target.id] ?? 0;
  const nextValue = applyOperation(current, effect.kind, value);
  bag[target.id] = nextValue;
  // CFLAG:現在位置 has a canonical string-location owner in the modern
  // state. Keep both representations synchronized when a direct kojo effect
  // writes a room id that the bridge knows, while leaving SUKIMA/unmapped
  // ids numeric instead of inventing a UI location.
  if (target.ns === "CFLAG" && target.id === CFLAG_ID.現在位置) {
    const location = roomIdToLocation(nextValue);
    if (location) setSlotLocation(slot, location);
  }
}

function writeStringEffect(state: GameState, effect: Extract<KojoStagedEffect, { kind: "string-set" }>): void {
  const subject = typeof effect.target.scope === "number"
    ? effect.target.scope
    : effect.target.scope === "MASTER"
      ? 0
      : null;
  if (effect.target.ns === "CSTR" && subject !== null && subject >= 0) {
    state.kojoStrings ??= {};
    state.kojoStrings.cstr ??= {};
    state.kojoStrings.cstr[subject] ??= {};
    state.kojoStrings.cstr[subject]![effect.target.id] = effect.value;
  } else if (effect.target.ns === "NICKNAME" && effect.target.scope === "GLOBAL") {
    state.kojoStrings ??= {};
    state.kojoStrings.nickname ??= {};
    state.kojoStrings.nickname[effect.target.id] = effect.value;
  }
}

function applyOperation(
  current: number,
  kind: DirectEffect["kind"],
  value: number,
): number {
  switch (kind) {
    case "set":
      return value;
    case "add":
      return current + value;
    case "or":
      return current | value;
    case "and":
      return current & value;
    case "multiply":
      return current * value;
    case "divide":
      return value === 0 ? current : Math.trunc(current / value);
    case "mod":
      return value === 0 ? current : current % value;
    case "set-bit":
      return current | (1 << value);
    case "clear-bit":
      return current & ~(1 << value);
    default:
      return current;
  }
}

/** Apply effects to a cloned state. This is the only public commit API for
 * staged authored-kojo effects; probes must use the resolver only. */
export function applyKojoEffects(
  state: Readonly<GameState>,
  effects: readonly KojoStagedEffect[],
): GameState {
  const cloneStartedAt = performance.now();
  const next = cloneGameState(state as GameState);
  recordKojoClone(performance.now() - cloneStartedAt);
  applyKojoEffectsInPlace(next, effects);
  return next;
}

/** Apply staged effects directly into `state` (mutates, no clone). The walk
 * state at the inline-apply sites is already a private clone, so the old
 * `Object.assign(state, applyKojoEffects(state, [effect]))` per-effect
 * full re-clone was redundant — one write pass is equivalent
 * (AI-PREPARE-PERF-PLAN.md §4.A fix1). */
export function applyKojoEffectsInPlace(
  state: GameState,
  effects: readonly KojoStagedEffect[],
): void {
  if (effects.length) applyKojoEffectsToDraft(state, allowOriginalEffects(state) ? effects : committableKojoEffects(state, effects));
}

/** A SUCCESS line may describe an acceptance, refusal, or price.
 * Check the original path before AI filtering erases that decision. */
export function canPresentSuccess(state: Readonly<GameState>, effects: readonly KojoStagedEffect[]): boolean {
  return allowOriginalEffects(state) || effects.every(e =>
    e.kind === "set" && e.target.ns === "TFLAG" && e.value === 0);
}

/** Keep dialogue progression and names. Stat, inventory, time and other
 * numeric writes belong to the original scripts and must not double-settle
 * on top of AI gameplay. Re-check at commit in case the mode has changed. */
export function committableKojoEffects(
  state: Readonly<GameState>,
  effects: readonly KojoStagedEffect[],
): KojoStagedEffect[] {
  if (allowOriginalEffects(state)) return effects.slice();
  // K60 UPDATE uses FIRSTTIME as a migration receipt and clears existing
  // diary pages in the same transaction as repairs to ABL, EXP and RELATION.
  // Keep the entire repair pending until offline, including at late commit.
  const parseeUpgrade = effects.some(effect => effect.kind === "memory" && effect.charaNum === 60 &&
    effect.memory === "FIRSTTIME" && /^(?:Pre120(?:RC3)?Bugfixes|Pre121Changes|Pre132Changes)$/.test(effect.key.replace(/^"(.*)"$/, "$1")));
  if (parseeUpgrade) return [];
  return effects.filter((effect) => {
    switch (effect.kind) {
      case "dialogue-progress":
        // The daily confiscation limit belongs to the physical transfer.
        return !(effect.charaNum === 30 && effect.key.endsWith(":K30_没收日"));
      case "memory":
        // This prompt is the one-time consent for the numeric branch of
        // yuka_sw_event8. A presentation-only answer cannot consume it.
        return !(effect.charaNum === 68 && effect.memory === "FIRSTTIME" &&
          (effect.key === '"1105"' || effect.key === "1105"));
      case "eiki-diary":
      case "kagerou-visit":
      case "display-name":
      case "string-set":
      case "frame-double-message-bit":
        return true;
      case "eiki-collection":
      case "kagerou-retrieve":
      case "orin-collection":
      case "suika-setting":
      case "npc-affinity":
      case "alice-voice":
      case "fish-ledger":
        return false;
      default:
        return ["DIARY", "MAX_DIARY_PAGE", "PAGESET"].includes(effect.target.ns);
    }
  });
}

/** Only for a private walk snapshot. Authored conditions later in the same
 * passage must see earlier assignments even in presentation-only mode. */
export function applyKojoEffectsToDraft(
  state: GameState,
  effects: readonly KojoStagedEffect[],
): void {
  for (const effect of effects) {
    if (effect.kind === "memory") {
      memoryBucket(state, effect.charaNum, effect.memory)[effect.key] = true;
    } else if (effect.kind === "dialogue-progress") {
      writeKojoProgress(state, effect.charaNum, effect.key, effect.value);
    } else if (effect.kind === "display-name") {
      state.displayNames ??= {};
      state.displayNames[effect.observer] ??= {};
      state.displayNames[effect.observer]![effect.subject] = effect.value;
    } else if (effect.kind === "suika-setting") {
      (state.dlcSavedata ??= {})[SAVEDATA_KEY[effect.key]] = effect.value;
    } else if (effect.kind === "npc-affinity") {
      setKojoAffinity(state, effect.from, effect.to, effect.value);
    } else if (effect.kind === "alice-voice") {
      const flags = state.charas[17]?.state.CFLAG;
      if (!flags) continue;
      flags[CFLAG_ID.K17_语气亲密度] = effect.rank;
      flags[CFLAG_ID.K17_语气部位] = effect.part;
      flags[CFLAG_ID.K17_语气类型] = effect.style;
      if (effect.counted) {
        const key = CFLAG_ID.K17_语气次数起点 + effect.style;
        flags[key] = Math.min(10000, (flags[key] ?? 0) + 1);
      }
    } else if (effect.kind === "eiki-diary") {
      writeEikiDiary(state, effect.entry);
    } else if (effect.kind === "eiki-collection") {
      if (effect.action === "deliver") deliverEikiPiece(state, effect.amount, effect.pending);
      else if (effect.action === "hold") holdEikiPiece(state, effect.amount);
      else (state.turnContext ??= createTurnContext()).eikiLectureOwners = effect.amount;
    } else if (effect.kind === "orin-collection") {
      commitOrinGift(state, effect.piece);
    } else if (effect.kind === "kagerou-visit") {
      answerWorkplaceInvitation(state, effect.accepted);
    } else if (effect.kind === "kagerou-retrieve") {
      commitKagerouRetrieval(state, effect.receipt);
    } else if (effect.kind === "fish-ledger") {
      const gear = ensureFishingGear(state);
      const bag = effect.field === "count" ? gear.catchCounts : gear.bestSizes;
      bag[effect.fishId] = effect.op === "add"
        ? (bag[effect.fishId] ?? 0) + effect.value
        : effect.value;
    } else if (effect.kind === "frame-double-message-bit") {
      // Frame-local dedup bit. The frame is recreated on every command by
      // `beginKojoExecutionFrame`, so the bit never survives a save/load
      // cycle and is reset between commands. Missing frame ⇒ producer
      // skipped `beginKojoExecutionFrame`; fail closed by ignoring the bit
      // rather than writing into the long-lived schema.
      const frame = state.turnContext?.frame;
      if (!frame) continue;
      const bag = (frame.doubleMessageBlockedByChara ??= {});
      bag[effect.target] = (bag[effect.target] ?? 0) | (1 << effect.bit);
    } else if (effect.kind === "string-set") {
      writeStringEffect(state, effect);
    } else {
      writeDirectEffect(state, effect);
    }
  }
}

/** Authoritative EVENT-arm helper. It keeps legacy routers working while
 * committing staged effects exactly once for effect-aware routers. */
export function resolveEventKojoAndApply(
  router: DialogueRouter,
  state: GameState,
  charaNum: number,
  arm: number,
  rng: Rng,
  args: number[] = [],
  timestampMs?: number,
): KojoLine[] {
  const snapshot = timestampMs === undefined ? state : withKojoClock(state, timestampMs);
  const detailed = router.resolveEventKojoDetailed?.(charaNum, arm, snapshot, rng, args);
  if (!detailed) return router.resolveEventKojo(charaNum, arm, snapshot, rng, args);
  if (detailed.status === "resolved" && detailed.effects.length > 0) {
    // The event owner already holds a mutable state. Keep its character-slot
    // references live while the authored effect is committed, otherwise a
    // subsequent one-shot talent write can land on the replaced old slot.
    applyKojoEffectsInPlace(state, detailed.effects);
  }
  return detailed.lines;
}

type DiaryRouter = Pick<DialogueRouter, "resolveDiaryKojo" | "resolveDiaryKojoDetailed" | "resolveDiaryKojoInteractive">;

/** Ask for a real choice when possible. A default answer must not unlock
 * another page or apply any effects on behalf of the reader. */
export function resolveDiaryPassage(
  router: DiaryRouter,
  state: Readonly<GameState>,
  charaNum: number,
  page: number,
  rng: Rng,
  args: number[] = [],
  mode?: string,
): InteractiveKojoResolution {
  const interactive = router.resolveDiaryKojoInteractive?.(charaNum, page, state, rng, args, [], mode);
  if (interactive) return interactive;
  const detailed = router.resolveDiaryKojoDetailed?.(charaNum, page, state, rng, args, mode);
  if (detailed) return { pending: null, ...detailed };
  const lines = router.resolveDiaryKojo?.(charaNum, page, state, rng, args, mode) ?? [];
  return {
    status: lines.length ? "resolved" : "not-authored", lines, pending: null,
    effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
  };
}

export function resolveDiaryKojoAndApply(
  router: DiaryRouter,
  state: GameState,
  charaNum: number,
  page: number,
  rng: Rng,
  args: number[] = [],
  mode?: string,
): KojoLine[] {
  const result = resolveDiaryPassage(router, state, charaNum, page, rng, args, mode);
  if (result.pending || result.status !== "resolved") return [];
  applyKojoEffectsInPlace(state, result.effects);
  return result.lines;
}
