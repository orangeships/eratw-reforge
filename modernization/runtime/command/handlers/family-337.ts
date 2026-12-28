import type { ObservationEvent } from "../../../schemas/types.js";
import { familyMemberKey } from "../../state/child-activity.js";
import { cloneGameState, type GameState } from "../../state/game-state.js";
import { usableInstruments } from "../../state/music-ability.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { ABL_ID, advanceTimeTicks, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, recoverPermil, SOURCE_ID,
  TALENT_ID, TCVAR_ID } from "../../state/settlement.js";
import { isCommandActionPhase, setTflag, TFLAG_ID } from "../../state/tflag.js";
import { CHILD_AGE, interactableChildren, type FamilyVisit } from "../../world/child-activity.js";
import { collectCommandKojo } from "../command-kojo.js";
import { familyVisitLabel } from "../family-interaction.js";
import { pickOne } from "../prompt.js";
import { applySourceCheck } from "../source-check.js";
import type { CommandContext, CommandResult, HandlerEntry } from "../types.js";

function blocked({ state }: CommandContext): string | undefined {
  if (!state.flagStore[FLAG_ID.兒童描写]) return "儿童描写已关闭。";
  if (!isCommandActionPhase(state) || state.flagStore[FLAG_ID.時間停止] || state.flagStore[FLAG_ID.潜伏] ||
      state.training || state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] || state.master.state.CFLAG[CFLAG_ID.陪睡中])
    return "现在无法陪伴孩子。";
  if ((state.master.state.BASE[BASE_ID.気力] ?? 0) <= 0) return "气力不足。";
  if (!interactableChildren(state).length) return "这里没有可以陪伴的孩子。";
  return;
}

// @COM337:46-75 reads the original affection before the increment.
function tier(love: number): -1 | 1 | 2 | 3 | 4 {
  return love < 0 ? -1 : love < 200 ? 1 : love < 300 ? 2 : love < 400 ? 3 : 4;
}

function settleParent(state: GameState, { child, withParent }: FamilyVisit): readonly ObservationEvent[] {
  if (!withParent || child.independent || !child.mother) return [];
  const level = tier(child.love);
  const parent = state.charas[child.mother]!;
  const bond = parent.state.ABL[ABL_ID.親密] ?? 0;
  if (level < 0) return applySourceCheck(state, child.mother, { [SOURCE_ID.反感]: 300 }, 0).events;
  const [joy, joyStep, affection, affectionStep] = [
    [200, 20, 100, 10], [400, 30, 200, 20], [800, 60, 500, 40], [1600, 90, 1000, 60],
  ][level - 1]! as [number, number, number, number];
  return applySourceCheck(state, child.mother, {
    [SOURCE_ID.歓楽]: joy + bond * joyStep, [SOURCE_ID.情愛]: affection + bond * affectionStep,
  }, 0).events;
}

function settleActivity(state: GameState, visit: FamilyVisit, ctx: CommandContext): void {
  const { EXP, TCVAR } = state.master.state;
  let grant: number | undefined;
  switch (visit.activity.action) {
    case "吃飯":
      // The 4980 statement refers to LOCAL:10 (the previous focus ID) but
      // the age check in its comment and the command label agree on weaning.
      // Focus must never affect who eats or whether the player recovers.
      if (visit.age >= CHILD_AGE.weaning) {
        TCVAR[TCVAR_ID.空腹時刻] = state.time.tickValue + 20;
        recoverPermil(state.master, BASE_ID.体力, 30);
        recoverPermil(state.master, BASE_ID.気力, 30);
      }
      break;
    case "料理": if (!ctx.rng.int(2)) grant = EXP_ID.料理経験; break;
    case "読書": if (!ctx.rng.int(2)) grant = EXP_ID.学習経験; break;
    case "歌唱": if (usableInstruments(state).length) grant = EXP_ID.演奏経験; break;
    case "掃除": grant = EXP_ID.清掃経験; break;
    case "勉強": grant = EXP_ID.学習経験; break;
  }
  if (grant !== undefined) EXP[grant] = (EXP[grant] ?? 0) + 1;
  if (!visit.child.independent) visit.child.love++;
}

/** The default path is family narration. Only reviewed, read-only parenting
 * branches can add dialogue. No unbound TRAIN_MESSAGE, author effects or
 * substitution of a different child for the currently selected one. */
function familyDialogue(state: GameState, visit: FamilyVisit, ctx: CommandContext): ObservationEvent[] {
  const { child, activity } = visit;
  const parent = child.mother;
  const variant = state.selectedKojoVariants?.[parent] ?? "0";
  const inClass = parent === 36 && variant === "1" && activity.action === "授業" &&
    state.charas[36]?.state.TALENT[TALENT_ID.育児中] === child.id;
  const ordinary = parent === 77 && variant === "0" && activity.action !== "入浴";
  if ((!inClass && !ordinary) || !state.turnContext || !ctx.dialogueRouter) return [];
  state.turnContext.familyVisit = activity.action;
  try {
    const reply = collectCommandKojo({ ...ctx, target: parent, state });
    if (reply.pendingKojoChoice || reply.effects.length ||
        (reply.resolution && reply.resolution.status !== "resolved")) return [];
    return reply.events.filter(event => event.kind === "DIALOGUE_LINE");
  } finally {
    delete state.turnContext.familyVisit;
  }
}

function settle(ctx: CommandContext): CommandResult {
  const state = cloneGameState(ctx.state);
  const options = interactableChildren(state);
  const answer = ctx.promptAnswer;
  const choice = !answer && options.length === 1 ? options[0] :
    answer?.kind === "pick_one" ? options.find(v => familyMemberKey(v.child) === answer.value) : undefined;
  if (!choice) {
    const message = "没有选中在场的孩子。";
    return { state, events: [], outcome: "blocked", failReason: { kind: "precondition", message } };
  }
  const { child } = choice;
  setTflag(state, TFLAG_ID.描写中の兒童, familyMemberKey(child));
  setTflag(state, TFLAG_ID.現在的TARGET, ctx.target);
  setTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, child.id);
  if (!child.independent) setTflag(state, TFLAG_ID.SELECTCOM的分岐, tier(child.love));
  const label = familyVisitLabel(state, choice);
  const events: ObservationEvent[] = [{ kind: "NARRATION", text: "你花了十分钟" + label + "。", timestamp: ctx.now() }];
  if (allowOriginalEffects(state)) {
    events.push(...settleParent(state, choice));
    settleActivity(state, choice, ctx);
  }
  events.push(...familyDialogue(state, choice, ctx));
  advanceTimeTicks(state, 10);
  return { state, events, outcome: "ok", kojoHandled: true };
}

export const family337HandlerEntry: HandlerEntry = {
  commandNo: 337, gateStatus: "complete",
  execCheck(ctx) {
    const message = blocked(ctx);
    return message ? { ok: false, reason: { kind: "precondition", message } } : { ok: true };
  },
  prompt(ctx) {
    if (blocked(ctx)) return null;
    const options = interactableChildren(ctx.state);
    return options.length < 2 ? null : pickOne("想陪谁待一会儿？", options.map(v => ({
      id: familyMemberKey(v.child), label: familyVisitLabel(ctx.state, v),
      detail: (v.child.mother === 0 ? ctx.state.master : ctx.state.charas[v.child.mother])?.callName + "家",
    })));
  },
  handler: settle,
};
