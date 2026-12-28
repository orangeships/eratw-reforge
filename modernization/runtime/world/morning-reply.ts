import type { GameState, EventPromptSpec } from "../state/game-state.js";
import { cloneGameState } from "../state/game-state.js";
import { CFLAG_ID } from "../state/settlement.js";
import { rememberLife } from "./life-history.js";
import { DAYEVENT_COWGIRL, DAYEVENT_WAKEUP, DAYEVENT_PRANK, type DayEventSelection } from "./dayevent.js";

export interface MorningReply {
  day: number;
  target: number;
  scene: "rise" | "wake" | "prank";
  result?: "thanks" | "laugh" | "rest";
}

export function offerMorningReply(state: GameState, selection: DayEventSelection) {
  const scene = selection.scenario === DAYEVENT_COWGIRL ? "rise"
    : selection.scenario === DAYEVENT_WAKEUP ? "wake"
    : selection.scenario === DAYEVENT_PRANK ? "prank" : undefined;
  if (scene && state.charas[selection.target]) {
    state.morningReply = { target: selection.target, day: state.time.dayIndex, scene };
  }
}

export function morningReplyView(state: Readonly<GameState>): EventPromptSpec | undefined {
  const reply = state.morningReply;
  if (!reply || reply.day !== state.time.dayIndex || !state.charas[reply.target]) return;
  const name = state.charas[reply.target]!.callName ?? "同伴";
  const prank = reply.scene === "prank";
  if (reply.result) {
    const text = reply.result === "rest" ? `你向${name}道了声早安，推开窗，让清晨的风吹进来。`
      : reply.result === "laugh" ? `${name}终于绷不住笑出了声。你也跟着笑起来，约好明早换你出题。好感 +20`
      : `${name}接住了你递去的热茶，捧着杯子在窗边坐下。两个人慢慢商量起今天的安排。信赖 +3`;
    return { kind: "pick_one", question: text, options: [{ id: "close", label: "开始今天的生活" }] };
  }
  return {
    kind: "pick_one",
    question: prank ? `${name}的恶作剧露馅了。要配合一下吗？`
      : reply.scene === "wake" ? `${name}特地来叫你起床。怎么回应？` : `晨光照进屋里。要和${name}多待一会儿吗？`,
    options: [
      prank ? { id: "laugh", label: "装作上当", detail: "好感 +20" }
        : { id: "thanks", label: "留下一起喝早茶", detail: "信赖 +3" },
      { id: "rest", label: "道声早安，起身洗漱", detail: "各自去忙" },
    ],
  };
}

export function resolveMorningReply(state: GameState, answer: number | string, now: () => number): GameState {
  const view = morningReplyView(state);
  if (!view?.options.some(o => o.id === answer)) return state;
  const next = cloneGameState(state);
  const reply = next.morningReply!;
  if (answer === "close") {
    next.eventLog = [...next.eventLog, { kind: "NARRATION", timestamp: now(), text: view.question, charaNum: reply.target }];
    delete next.morningReply;
    return next;
  }
  const cflag = next.charas[reply.target]!.state.CFLAG;
  if (answer === "thanks") {
    cflag[CFLAG_ID.信頼度] = (cflag[CFLAG_ID.信頼度] ?? 0) + 3;
    rememberLife(next, "morningTea", reply.target);
  } else if (answer === "laugh") {
    cflag[CFLAG_ID.好感度] = (cflag[CFLAG_ID.好感度] ?? 0) + 20;
    rememberLife(next, "prank", reply.target);
  }
  reply.result = answer as MorningReply["result"];
  return next;
}
