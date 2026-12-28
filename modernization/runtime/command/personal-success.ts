/** KOJO_MESSAGE_SEND("SUCCESS"). The selected writer may influence one
 * already-eligible action. Never call from a menu probe or a preview. */
import type { ObservationEvent } from "../../schemas/types.js";
import type { GameState } from "../state/game-state.js";
import type { KojoResolution, KojoStagedEffect } from "../kojo/types.js";
import type { CommandContext, CommandResult } from "./types.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, MARK_ID, TALENT_ID, TCVAR_ID } from "../state/settlement.js";
import { getTflag, setTflag, TFLAG_ID } from "../state/tflag.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { applyKojoEffects, applyKojoEffectsInPlace, canPresentSuccess } from "../kojo/effects.js";
import { commandKojoSeed } from "./command-kojo.js";
import { createRng } from "./rng.js";

type Decision = {
  state: GameState;
  events: ObservationEvent[];
  resolution: KojoResolution;
  code: number;
};

const koishiFlags = new Set<number>([
  CFLAG_ID.K38_失败等级, CFLAG_ID.K38_成功等级, CFLAG_ID.K38_成功上限, CFLAG_ID.K38_判定骰,
  CFLAG_ID.K38_指令, CFLAG_ID.K38_场景, CFLAG_ID.K38_第一阶段事件,
  CFLAG_ID.K38_第二阶段事件, CFLAG_ID.K38_第三阶段事件,
]);

/** SUCCESS runs before the command can commit. Only its own result slots
 * and the specific per-author bookkeeping in the source may cross here. */
function isDecisionEffect(effect: KojoStagedEffect, owner: number, commandNo: number): boolean {
  // Eiki marks the first interruption only with her own work-time refusal.
  if (effect.kind === "memory") return owner === 30 && commandNo === 356 && effect.charaNum === owner &&
    effect.memory === "ONCE" && effect.key === '"邪魔"';
  if ((effect.kind !== "set" && effect.kind !== "add") || !Number.isSafeInteger(effect.value)) return false;
  const { ns, scope, id } = effect.target;
  const { value, kind } = effect;
  if (ns === "TFLAG") {
    if (scope !== "GLOBAL") return false;
    switch (id) {
      case TFLAG_ID.口上によるCOM成否判定: return kind === "set" && value >= -2 && value <= 1;
      case TFLAG_ID.SELECTCOM的分岐: return kind === "set" && (value >= -2 && value <= 1 || value === 99);
      case TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐: return kind === "set" &&
        ((owner === 30 && (commandNo === 304 || commandNo === 352)) || (owner === 77 && commandNo === 304));
      case TFLAG_ID.口上特殊補正: return commandNo === 332 &&
        (kind === "set" ? value === 0 : owner === 109 && (value === -15 || value === 10));
      case TFLAG_ID.信頼度管理: return owner === 61 && kind === "set" && value === 1;
      default: return false;
    }
  }
  // Momoyo's explicit refusal consumes 30 minutes instead of doing the job.
  if (ns === "TIME") return owner === 142 && commandNo === 304 && scope === "GLOBAL" && id === 0 &&
    kind === "add" && value === 30;
  if (scope !== owner) return false;
  switch (owner) {
    case 30:
      if (commandNo === 300) return ns === "TCVAR" && id === TCVAR_ID.会話累計 && kind === "set" && value === 0;
      if (commandNo !== 356) return false;
      return (ns === "BASE" && (id === BASE_ID.情緒 || id === BASE_ID.憤怒)) ||
        (ns === "TCVAR" && id === TCVAR_ID.K30_惩戒) ||
        (ns === "TALENT" && id === TALENT_ID.心情) ||
        (ns === "CFLAG" && (id === CFLAG_ID.心情不快 || id === CFLAG_ID.勃然大怒 || id === CFLAG_ID.延迟));
    case 38:
      if (ns !== "CFLAG" || ![300, 301, 363].includes(commandNo)) return false;
      return kind === "set" ? koishiFlags.has(id)
        : (id === CFLAG_ID.好感度 && value === -1) || (id === CFLAG_ID.信頼度 && value === 1);
    case 60: return commandNo === 300 && ns === "TALENT" && id === TALENT_ID.心情 && kind === "set" && value === -1;
    case 61: return ns === "CFLAG" && id === CFLAG_ID.K61_胜负后判定 && kind === "set";
    case 70: return commandNo === 332 && ns === "TCVAR" && id === TCVAR_ID.K70_饮酒前酒气 && kind === "set";
    case 77: return commandNo === 331 && ns === "CFLAG" && kind === "add" && value === 1 &&
      (id === CFLAG_ID.K77_特殊茶次数 || id === CFLAG_ID.K77_识破次数);
    default: return false;
  }
}

export function personalDecision(state: Readonly<GameState>): number {
  return allowOriginalEffects(state) ? getTflag(state, TFLAG_ID.口上によるCOM成否判定) : 0;
}

export function resolvePersonalDecision(
  ctx: CommandContext, owner = ctx.target, draft?: GameState,
): Decision | undefined {
  const state = draft ?? ctx.state;
  const slot = state.charas[owner];
  if (!ctx.dialogueRouter?.resolveSuccessKojoDetailed || !slot || owner < 1
    || state.disabledKojo?.[owner] || (state.flagStore[FLAG_ID.時間停止] && !slot.state.CFLAG[CFLAG_ID.時間停止行動])) return;
  const resolution = ctx.dialogueRouter.resolveSuccessKojoDetailed(
    owner, ctx.commandNo, state, createRng((commandKojoSeed(ctx) ^ (owner * 997) ^ 0x5355) >>> 0),
  );
  if (resolution.status !== "resolved" || resolution.unsupportedEffects.length || resolution.unsupportedPredicates.length ||
      resolution.hostEvents?.length || !resolution.effects.every(e => isDecisionEffect(e, owner, ctx.commandNo))) return;

  const offline = allowOriginalEffects(state);
  // A neutral greeting can still play in AI mode. Suppress script results
  // that would announce a different action, or charge for it a second time.
  if ((!offline && !resolution.lines.length) || !canPresentSuccess(state, resolution.effects)) return;
  // K70's "before" value is a read view owned by serve-drink. It must
  // never survive in TCVAR after the bottle has been served.
  const effects = offline ? resolution.effects.filter(e =>
    !(owner === 70 && ctx.commandNo === 332 && e.kind === "set" &&
      e.target.ns === "TCVAR" && e.target.id === TCVAR_ID.K70_饮酒前酒气)) : [];
  const next = draft ?? applyKojoEffects(state, effects);
  if (draft) applyKojoEffectsInPlace(draft, effects);
  const events: ObservationEvent[] = resolution.lines.map(line => ({
    kind: "DIALOGUE_LINE", timestamp: ctx.now(), charaNum: owner, text: line.text, form: line.form,
  }));
  return { state: next, events, code: personalDecision(next), resolution };
}

export function declineDecision(ctx: CommandContext, decision: Decision): CommandResult {
  const { state, events, resolution } = decision;
  const branch = ctx.commandNo === 352 ? 0 : ctx.commandNo === 414 || ctx.commandNo === 415 ? -2 : -1;
  // A refusal may already have selected a more precise author branch (e.g. 312/99).
  if (!resolution.effects.some(e => e.kind === "set" && e.target.ns === "TFLAG" &&
      e.target.id === TFLAG_ID.SELECTCOM的分岐)) setTflag(state, TFLAG_ID.SELECTCOM的分岐, branch);
  return {
    state, events: events.length ? events : [{ kind: "NARRATION", timestamp: ctx.now(),
      text: (state.charas[ctx.target]?.callName || "对方") + "婉拒了。" }],
    outcome: "noop", kojoHandled: true, commandKojoResolution: resolution,
  };
}

/** Multi-eater checks and prompts must wait for the handler's accepted
 * choice. A rejection may veto a command, never bypass an eligibility gate. */
export function commandDecision(ctx: CommandContext): Decision | undefined {
  const no = ctx.commandNo;
  if (no < 300 || no > 416 || no === 414 || no === 415 || no === 352 || no === 332 || no === 416) return;
  if (no === 300) {
    const t = ctx.state.charas[ctx.target]?.state;
    if (t && ((t.MARK[MARK_ID.反発刻印] ?? 0) >= 3 ||
        (t.TCVAR[TCVAR_ID.会話不能] && !t.TALENT[TALENT_ID.恋慕] && allowOriginalEffects(ctx.state)))) return;
  }
  return resolvePersonalDecision(ctx);
}

export function stopsBeforeSettlement(no: number, code: number): boolean {
  if (code === -2 && no !== 331) return true;
  return code < 0 && ((no >= 313 && no <= 316) || no === 356 || no === 405 || no === 310);
}
