/**
 * Faithful port of `@CHARA_DIARY_BEFORE_CHECK_K{N}` (per chara, in their
 * own DIARY file) + `@CHARA_DIARY_AFTERTRAIN` (AFTERTRA.ERB:650, the
 * nightly auto-render).
 *
 * Upstream flow (CHARA_DIARY.ERB:54-93):
 *   1. EXIST gate — chara has DIARY kojo? If not, skip.
 *   2. BEFORE_CHECK — author writes: `MAX_DIARY_PAGE = N` +
 *      `FOR LOCAL, 1, N+1: TRYCALLFORM DIARY_K{CHARA}_{LOCAL}_HAPPEN;
 *      IF RESULT: DIARY:CHARA:LOCAL = RESULT:1 (2=auto/3=player-only)`.
 *      If RESULT:1==3 (player-only) AND first time, CALL
 *      CHARA_DIARY_PAGESETTING to reserve a slot.
 *   3. AFTERTRAIN (nightly): for each chara with DIARY kojo, find the
 *      FIRST page with DIARY:CHARA:DCOUNT == 2, page-set, render TEXT,
 *      mark DIARY:CHARA:DCOUNT = 1 (read). Then reset any other
 *      `==2` pages to `0` so the night fires only once.
 *   4. AFTER_CHECK — author cleanup (rare, flag maintenance).
 *
 * HAPPEN functions return three values:
 *   - RESULT: non-zero means the authored condition fired.
 *   - RESULT:1 = 2 queues nightly auto-read; = 3 unlocks player-only reading.
 *   - RESULT:2 = 1 permits an already-written page to be queued again.
 * Player-only pages reserve PAGESET immediately; auto pages reserve their
 * slot only when AFTERTRAIN selects the nightly page.
 *   - The runtime call site is `runCharaDiaryBeforeTrain(state, router,
 *     rng)` (BEFORE_CHECK + AFTERTRAIN combined) — wired by the
 *     night-settlement orchestrator AFTER ONANISM (AFTERTRA.ERB:650).
 */
import type { GameState } from "../state/game-state.js";
import type { DialogueRouter, InteractiveKojoResolution } from "../kojo/types.js";
import type { Rng } from "../command/types.js";
import {
  applyKojoEffects,
  resolveDiaryPassage,
} from "../kojo/effects.js";
import type { ObservationEvent } from "../../schemas/types.js";
import {
  readDiaryFlag,
  writeDiaryFlag,
  readMaxDiaryPage,
  writeMaxDiaryPage,
  findFirstUnreadAutoPage,
  pickPageSetting,
  resetOtherAutoPages,
  type DiaryPageStatus,
} from "../state/diary.js";

/**
 * Iterate every chara; for each, if they have DIARY kojo, run their
 * BEFORE_CHECK body to update MAX_DIARY_PAGE + DIARY status flags.
 *
 * Faithful to AFTERTRA.ERB:650 `CALL CHARA_DIARY_AFTERTRAIN` — but
 * AFTERTRAIN does the BEFORE_CHECK AND the night render together; we
 * split them so the night-settlement orchestrator can render TEXT
 * between BEFORE_CHECK and AFTER_CHECK.
 */
export function runCharaDiaryBeforeCheck(
  state: GameState,
  router: Pick<DialogueRouter, "hasDiaryKojo" | "resolveDiaryHook" | "resolveDiaryHappen" | "resolveDiaryKojo">,
  rng: Rng,
  charas: ReadonlyArray<number>,
): GameState {
  let next = state;
  for (const charaNum of charas) {
    if (!router.hasDiaryKojo?.(charaNum, next, rng)) continue;

    const before = router.resolveDiaryHook?.(charaNum, "before-check", next, rng);
    if (before?.status === "resolved" && before.effects.length > 0) {
      next = applyKojoEffects(next, before.effects);
    }

    // Walk pages 1..MAX, ask router.resolveDiaryHappen(page) → if
    // fired, write DIARY flag and reserve a PAGESET slot.
    const max = readMaxDiaryPage(next, charaNum);
    if (max <= 0) continue;
    for (let page = 1; page <= max; page++) {
      const out = router.resolveDiaryHappen?.(charaNum, page, next, rng);
      if (out?.effects?.length) {
        next = applyKojoEffects(next, out.effects);
      }
      if (!out?.fired) continue;
      if (out.resultSlot1 !== 2 && out.resultSlot1 !== 3) continue;
      const current = readDiaryFlag(next, charaNum, page);
      if (current !== 0 && out.resultSlot2 !== 1) continue;
      const status: DiaryPageStatus = out.resultSlot1;
      next = writeDiaryFlag(next, charaNum, page, status);
      if (
        status === 3 &&
        !Object.values(next.diaryPageSet?.[charaNum] ?? {}).includes(page)
      ) {
        const picked = pickPageSetting(next, charaNum, page);
        next = picked.state;
      }
    }
  }
  return next;
}

function afterCheck(
  state: GameState, router: Pick<DialogueRouter, "resolveDiaryHook">, charaNum: number, rng: Rng,
): GameState {
  const after = router.resolveDiaryHook?.(charaNum, "after-check", state, rng);
  return after?.status === "resolved" && after.effects.length ? applyKojoEffects(state, after.effects) : state;
}

/** The pending menu owns its page until its final answer. Preserve the
 * live game (which may already be at dawn) and recheck the queued flag. */
export function completeNightlyDiaryPage(
  state: GameState, router: Pick<DialogueRouter, "resolveDiaryHook">, charaNum: number,
  page: number, slot: number, rng: Rng, result: InteractiveKojoResolution,
): GameState {
  if (result.pending || result.status !== "resolved" || !result.lines.some(line => line.text.trim()) ||
      readDiaryFlag(state, charaNum, page) !== 2) return state;
  const picked = pickPageSetting(state, charaNum, page);
  if (!picked.slot || picked.slot !== slot) return state;
  let next = result.effects.length ? applyKojoEffects(picked.state, result.effects) : picked.state;
  next = writeDiaryFlag(next, charaNum, page, 1);
  next = resetOtherAutoPages(next, charaNum, page);
  return afterCheck(next, router, charaNum, rng);
}

/**
 * Run nightly AFTERTRAIN: for each chara with DIARY kojo, find the
 * FIRST page flagged `2` (auto-fire) → set its PAGESET slot → render
 * TEXT → mark `1` (read) → reset other `==2` pages to `0`.
 *
 * Returns `{ state, events }`. The events list carries the rendered
 * TEXT lines (one per chara who fired), tagged with the charaNum so
 * the night-settlement screen can group them per character.
 */
export function runCharaDiaryAfterTrain(
  state: GameState,
  router: Pick<DialogueRouter, "hasDiaryKojo" | "resolveDiaryHook" | "resolveDiaryKojo" | "resolveDiaryKojoDetailed" | "resolveDiaryKojoInteractive">,
  rng: Rng,
  charas: ReadonlyArray<number>,
  now: () => number,
): { state: GameState; events: ObservationEvent[] } {
  let next = state;
  const events: ObservationEvent[] = [];

  for (const charaNum of charas) {
    if (!router.hasDiaryKojo?.(charaNum, next, rng)) continue;

    const page = findFirstUnreadAutoPage(next, charaNum);
    if (!page) {
      next = afterCheck(next, router, charaNum, rng);
      continue;
    }
    // A page number and a PAGESET slot need not coincide. Speculatively
    // reserve the slot for TEXT and commit only after a successful read.
    const picked = pickPageSetting(next, charaNum, page);
    if (!picked.slot) continue;
    const result = resolveDiaryPassage(router, picked.state, charaNum, page, rng, [page, picked.slot], "デイリー");
    if (result.pending) {
      for (const line of result.lines) {
        events.push({ kind: "DIALOGUE_LINE", timestamp: now(), charaNum, text: line.text, form: line.form });
      }
      continue;
    }
    if (result.status !== "resolved" || !result.lines.some(line => line.text.trim())) continue;
    next = completeNightlyDiaryPage(next, router, charaNum, page, picked.slot, rng, result);
    const charaName = next.charas[charaNum]?.callName ?? `#${charaNum}`;
    const emit = (text: string) => events.push({ kind: "NARRATION", timestamp: now(), charaNum, text });
    emit(`▼${charaName}的日记　PAGE.${picked.slot} ─────`);
    for (const line of result.lines) emit(line.text);
    emit("───────────────");
  }

  return { state: next, events };
}

/**
 * Set the per-chara max page count (called by the orchestrator with
 * the value baked from the build-time index). V1 keeps this simple —
 * `MAX_DIARY_PAGE` lives outside the state machine but is read by
 * BEFORE_CHECK's iteration bound.
 */
export function setDiaryMaxPage(
  state: GameState,
  charaNum: number,
  max: number,
): GameState {
  return writeMaxDiaryPage(state, charaNum, max);
}

// Re-export the state-machine helpers for callers that want the raw API.
export { readDiaryFlag, writeDiaryFlag, readMaxDiaryPage, findFirstUnreadAutoPage };
