/**
 * Night/morning kojo source preload set.
 *
 * `finishSleepAction`'s deterministic settlement sweeps the whole roster's
 * night/morning kojo surfaces (DAYEVENT conditions, arm 31 呢喃, ONANISM
 * palams, the five diary hooks, fall-state arms 21/34, arm 2/3 greetings —
 * see `command/handlers/sleep.ts`). First touch of each ERB file goes through
 * the injected source reader; in the Tauri renderer that is a blocking sync
 * XHR, so ~256 cold first-touch reads used to freeze the night-settlement
 * frame for seconds. `collectNightKojoFilePaths` enumerates exactly those
 * files from the index so the adapter can warm `KojoCache.sourceCache`
 * asynchronously ahead of time (`KojoCache.preloadSources`).
 *
 * Deliberately EXCLUDED: `commands`, `catchAll`, `counters`, `mark`, `irai` —
 * daytime interaction surfaces, each a single first-touch read when the
 * player actually uses them. The preload set stays bounded (~256 files across
 * all 155 characters) instead of the full 1776-file index.
 */

import type { FuncLocation, KojoCommandIndex, VariantIndex } from "./types.js";

function collectVariantFiles(variant: VariantIndex, out: Set<string>): void {
  const add = (loc?: FuncLocation) => {
    if (!loc) return;
    out.add(loc.filePath);
    for (const filePath of Object.keys(loc.callLinks ?? {})) out.add(filePath);
  };
  for (const loc of [variant.dayEventCondition, variant.iraiBlocked, variant.encounter,
    variant.roomDescription, variant.update, variant.diaryExist, variant.diaryBeforeCheck, variant.diaryAfterCheck]) add(loc);
  for (const routes of [variant.events, variant.dailyEvents, variant.spEvents,
    variant.palams, variant.diaryText, variant.diaryHappens]) {
    for (const loc of Object.values(routes ?? {})) add(loc);
  }
}

/**
 * Union of ERB source files the night/morning settlement can resolve,
 * across every character and variant (the active variant depends on live
 * CFLAG:998 state, so the whole union is warmed). Deduplicated.
 */
export function collectNightKojoFilePaths(index: Readonly<KojoCommandIndex>): string[] {
  const out = new Set<string>();
  for (const variants of Object.values(index.variants)) {
    for (const variant of variants) collectVariantFiles(variant, out);
  }
  return [...out];
}
