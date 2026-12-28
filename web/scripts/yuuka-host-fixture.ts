// Isolated game setup shared by the store regression and the Playwright player check.
import type { GameState } from "../../modernization/runtime/state/game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, MARK_ID, TALENT_ID, TCVAR_ID } from "../../modernization/runtime/state/settlement.js";
import { setTflag, TFLAG_ID } from "../../modernization/runtime/state/tflag.js";
import { startDate, syncDateMirrors } from "../../modernization/runtime/world/date-session.js";
import { roomIdToLocation, setSlotLocation } from "../../modernization/runtime/world/room-id-location.js";
import { currentIntentDeps } from "../../modernization/runtime/intent/apply-intent.js";
import { createRng } from "../../modernization/runtime/command/rng.js";

export { CFLAG_ID, TALENT_ID };

export function yuukaDate(state: GameState) {
  state.sleepSession = null;
  state.homeLocation = "神社:倉庫";
  state.selectedKojoVariants = { 68: "1" };
  const yuuka = state.charas[68]!;
  yuuka.callName = "幽香";
  const st = yuuka.state;
  st.TALENT[TALENT_ID.恋慕] = 1;
  st.TALENT[TALENT_ID.キス未経験] = 0;
  st.CFLAG[CFLAG_ID.好感度] = 1500;
  st.CFLAG[CFLAG_ID.信頼度] = 500;
  // COM405 requires an existing companion. Keep both participants together
  // when normal command settlement advances the world scheduler.
  st.CFLAG[CFLAG_ID.同行] = 1;
  state.master.state.CFLAG[CFLAG_ID.同行] = 1;
  st.CFLAG[1001] = 4;
  st.BASE[BASE_ID.ムード] = 2000;
  st.BASE[BASE_ID.理性] = 300;
  for (const ability of [ABL_ID.親密, ABL_ID.欲望, ABL_ID.奉仕精神]) st.ABL[ability] = 10;
  for (const exp of [EXP_ID.デート経験, EXP_ID.愛情経験]) st.EXP[exp] = 100;
  for (const mark of [MARK_ID.快楽刻印, MARK_ID.不埒刻印]) st.MARK[mark] = 3;
  startDate(state, { partner: 68, source: "player-405", mapId: 2, destination: "人間之里:大通り" });
  setTflag(state, TFLAG_ID.一日一回, 1 << 11);
  return state;
}

export function yuukaTalk(state: GameState, daysApart: number) {
  // Keep the partner present for repeated ordinary conversations. The game
  // counts days apart separately from the real calendar used by 日期差().
  const flags = state.charas[68]!.state.CFLAG;
  flags[CFLAG_ID.认识] = 1;
  flags[1001] = daysApart ? 10 : 0;
  flags[1401] = daysApart;
  const today = new Date();
  const date = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
  flags[1402] = daysApart ? date * 1e9 : 0;
}

export function yuukaDuel(state: GameState) {
  const partner = state.charas[68]!;
  state.dateSession = null;
  syncDateMirrors(state);
  state.items = {};
  for (const actor of [state.master, partner]) {
    setSlotLocation(actor, "神社:境内");
    actor.state.BASE[BASE_ID.体力] = actor.state.BASE[BASE_ID.気力] = 1500;
    actor.state.CFLAG[CFLAG_ID.同行] = 0;
  }
  state.master.state.ABL[ABL_ID.战斗能力] = 1;
  partner.state.ABL[ABL_ID.战斗能力] = 5;
  partner.state.ABL[ABL_ID.親密] = 2;
  Object.assign(partner.state.CFLAG, { 1001: 4, 1101: 0, 1201: 1 });
}

export function yuukaTea(state: GameState) {
  state.items = {};
  // 08:02 gives the regular COM301 command seed a RAND:5 roll of 2.
  // The tea cooldown and the gameplay RNG still run in the actual handler.
  state.time.tickValue = 482;
  const partner = state.charas[68]!.state;
  for (const id of [TALENT_ID.恋慕, TALENT_ID.恋人, TALENT_ID.思慕, TALENT_ID.炮友, TALENT_ID.愛欲]) {
    partner.TALENT[id] = 0;
  }
  partner.CFLAG[CFLAG_ID.好感度] = 0;
  partner.CFLAG[CFLAG_ID.信頼度] = 0;
  Object.assign(partner.CFLAG, { 1001: 6, 1002: 14, 1103: 0, 1104: 0, 1207: 1, 1341: 1 });
}

export function yuukaFlower(state: GameState) {
  state.dateSession = null;
  syncDateMirrors(state);
  for (const actor of [state.master, state.charas[68]!]) {
    setSlotLocation(actor, roomIdToLocation(438)!);
    actor.state.CFLAG[CFLAG_ID.同行] = 0;
  }
  state.time.dayIndex = 10;
  Object.assign(state.charas[68]!.state.CFLAG, { 1001: 10, 1201: 1, 1202: 1 });
  return currentIntentDeps().router!.resolveEventKojoDetailed!(68, 1, state, createRng(3), [1, 0]);
}

export function yuukaNight(state: GameState, met: boolean, daysApart = 8) {
  state.dateSession = null;
  syncDateMirrors(state);
  state.master.state.CFLAG[CFLAG_ID.同行] = 0;
  state.charas[68]!.state.CFLAG[CFLAG_ID.同行] = 0;
  state.time = { tickValue: 8 * 1440 + 1320, dayIndex: 8, hourOfDay: 22, date: 9, season: 1 };
  state.sleepSession = { startedAtTick: state.time.tickValue, requestedWakeMinute: 480, forced: true };
  state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
  state.dailyEventLastRunDay = 9;
  state.dayEventsEnabled = 0;
  const yuuka = state.charas[68]!;
  yuuka.location = "神社:境内";
  yuuka.state.CFLAG[CFLAG_ID.认识] = 1;
  yuuka.state.CFLAG[CFLAG_ID.最后见面的日子] = state.time.dayIndex - daysApart;
  yuuka.state.TCVAR[TCVAR_ID.今天有否见面] = met ? 1 : 0;
  yuuka.state.CFLAG[1210] = 1;
  return state;
}
