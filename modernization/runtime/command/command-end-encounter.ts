import type { ObservationEvent } from "../../schemas/types.js";
import { stageEikiDiary } from "../kojo/eiki-diary.js";
import { progressKey, readKojoProgress, writeKojoProgress } from "../state/kojo-progress.js";
import { applyKojoEffectsInPlace, resolveEventKojoAndApply } from "../kojo/effects.js";
import type { GameState } from "../state/game-state.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { hasPantsInTransit, syncPantsTransitFlag } from "../state/panty-collection.js";
import { advanceTimeTicks, ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, SOURCE_ID, TALENT_ID, TCVAR_ID } from "../state/settlement.js";
import { getTflag, TFLAG_ID } from "../state/tflag.js";
import { shirahu } from "../world/assemble-for-meal.js";
import { isHMode } from "./h-mode.js";
import { createRng } from "./rng.js";
import type { CommandContext } from "./types.js";

/** EVENTCOMEND.ERB:26 → ボッシュート.ERB:5-6,57-81. Called only on a
 * successful turn. The EVENT 9 script must see the unemptied transit
 * buckets, and may itself send a gift to permanent storage. */
export function settleCollectionEncounter(state: GameState, ctx: CommandContext): ObservationEvent[] {
  const id = ctx.target;
  if (id <= 0 || !state.flagStore[FLAG_ID.胖次輸送] || !hasPantsInTransit(state)) return [];
  const slot = state.charas[id];
  if (!slot || slot.location !== state.master.location || getTflag(state, TFLAG_ID.COMABLE管理) >= 2 ||
      isHMode(state, id) || isHMode(ctx.state, id) || !shirahu(state, slot)) return [];
  const cf = slot.state.CFLAG;
  if (cf[CFLAG_ID.延迟] || cf[CFLAG_ID.获得胖次] || (state.flagStore[FLAG_ID.催眠強度] ?? 0) > 25 ||
      (state.flagStore[FLAG_ID.時間停止] && cf[CFLAG_ID.時間停止行動] !== 1)) return [];

  const offline = allowOriginalEffects(state);
  if (!offline && !ctx.dialogueRouter) return [];
  // Optional AI-mode text must not consume gameplay RNG or claim a change
  // to inventory in the runtime's own narration.
  const rng = offline ? ctx.rng : createRng(ctx.rng.checkpoint?.() ?? ctx.rngSeed ?? state.time.tickValue);
  let roll = rng.int(2);
  if (state.flagStore[FLAG_ID.祈願内容] === 202) roll = rng.int(3);
  if (roll || cf[CFLAG_ID.没穿内裤] === 2) return [];
  const events: ObservationEvent[] = [];
  const name = slot.callName ?? slot.name ?? `角色${id}`;
  if (state.master.state.TALENT[TALENT_ID.内裤走私者] && rng.int(10)) {
    if (offline) events.push({ kind: "NARRATION", timestamp: ctx.now(), text: `你巧妙地躲过了${name}的盘问。` });
    return events;
  }
  if (offline) {
    const old = cf[CFLAG_ID.弱み握り] ?? 0;
    cf[CFLAG_ID.弱み握り] = old + 5;
    events.push({ kind: "NARRATION", timestamp: ctx.now(),
      text: `${name}没收了你随身携带的收藏。${old ? "" : "这下被抓住把柄了。"}` });
  }
  if (state.turnContext) delete state.turnContext.eikiLectureOwners;
  if (ctx.dialogueRouter) {
    for (const line of resolveEventKojoAndApply(ctx.dialogueRouter, state, id, 9, rng, [0, 1])) {
      events.push({ kind: "DIALOGUE_LINE", timestamp: ctx.now(), charaNum: id, text: line.text, form: line.form });
    }
  }
  const lecture = state.turnContext?.eikiLectureOwners;
  if (state.turnContext) delete state.turnContext.eikiLectureOwners;
  if (offline) {
    if (lecture) events.push(...finishEikiLecture(state, ctx, lecture));
    state.pantsTemp = {};
    syncPantsTransitFlag(state);
  }
  return events;
}

/** K30_LECTURE_CHECK(reason=0), library:2187–2353. Only the command owner
 * may charge time. A fragmented call, menu preview or standalone kojo probe
 * never settles a lecture. Keep the second SOURCE pass out of this post hook. */
function finishEikiLecture(state: GameState, ctx: CommandContext, count: number): ObservationEvent[] {
  const eiki = state.charas[30];
  if (!eiki || ctx.target !== 30 || !allowOriginalEffects(state)) return [];
  const owners = Object.keys(state.pantsTemp ?? {}).filter(key => Number(key) > 0 &&
    Object.values(state.pantsTemp?.[Number(key)] ?? {}).some(n => n > 0));
  if (owners.length !== count || !count) return [];
  const { CFLAG, TCVAR, ABL } = eiki.state;
  CFLAG[CFLAG_ID.弱み握り] = Math.max(0, (CFLAG[CFLAG_ID.弱み握り] ?? 0) - 5);
  CFLAG[CFLAG_ID.K30_把柄记录] = Math.max(0, (CFLAG[CFLAG_ID.K30_把柄记录] ?? 0) - 5);
  CFLAG[CFLAG_ID.K30_把柄标记] = (CFLAG[CFLAG_ID.K30_把柄标记] ?? 0) & ~2;
  const stamp = state.time.dayIndex + 1;
  const first = readKojoProgress(state, 30, "K30_说教日") !== stamp;
  const strike = !first && readKojoProgress(state, 30, "K30_再说教日") === stamp;
  const player = state.master.state;
  const note = (page: number, minutes?: number) => {
    if (state.diaryFlags?.[30]?.[page]) return;
    const entry = stageEikiDiary(state, page, false, 0, ctx.rng, undefined, minutes);
    if (entry) applyKojoEffectsInPlace(state, [entry]);
  };
  const events: ObservationEvent[] = [];
  if (strike) {
    TCVAR[TCVAR_ID.K30_惩戒] = 1;
    player.BASE[BASE_ID.体力] = Math.max(0, (player.BASE[BASE_ID.体力] ?? 0) - 800);
    note(10);
    return [{ kind: "NARRATION", timestamp: ctx.now(), text: "被悔悟棒狠狠地打倒了……" }];
  }
  const key = progressKey(state, 30, first ? "K30_说教日" : "K30_再说教日");
  if (key) writeKojoProgress(state, 30, key, stamp);
  const minutes = 2 * Math.min(30 + count * 3, 60);
  events.push(...advanceTimeTicks(state, minutes));
  player.BASE[BASE_ID.体力] = Math.max(0, (player.BASE[BASE_ID.体力] ?? 0) - 50);
  player.BASE[BASE_ID.気力] = Math.max(0, (player.BASE[BASE_ID.気力] ?? 0) - Math.trunc((player.MAXBASE[BASE_ID.気力] ?? 0) / 3));
  const frame = state.turnContext?.frame;
  if (frame) {
    const source = frame.sourceByChara[30] ??= {};
    source[SOURCE_ID.鬱屈] = Math.max(0, (source[SOURCE_ID.鬱屈] ?? 0) - 1000);
    source[SOURCE_ID.歓楽] = (source[SOURCE_ID.歓楽] ?? 0) + (ABL[ABL_ID.親密] ?? 0) * 70;
    source[SOURCE_ID.情愛] = (source[SOURCE_ID.情愛] ?? 0) + 300;
  }
  const trust = Math.max(1, ctx.rng.int(5));
  note(5, minutes);
  CFLAG[CFLAG_ID.信頼度] = Math.max(0, (CFLAG[CFLAG_ID.信頼度] ?? 0) + trust);
  events.push({ kind: "NARRATION", timestamp: ctx.now(),
    text: "听了映姬 " + minutes + " 分钟的说教。因为老实地听完了，映姬的信赖度提高了 " + trust + " 点。" });
  return events;
}
