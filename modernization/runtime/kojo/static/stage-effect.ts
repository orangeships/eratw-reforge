/** Resolve effect targets and values. The walk owns draft changes and the
 * caller decides whether a fully resolved route should commit them. */
import type { KojoEffect, KojoEffectTarget, KojoStagedEffect } from "../types.js";
import { canAcceptOrinGift } from "../../state/panty-collection.js";
import { canInviteToWorkplace, KAGEROU } from "../../state/kagerou.js";
import { validateKojoLines } from "../text-validation.js";
import { CFLAG_ID, TCVAR_ID, TEQUIP_ID } from "../../state/settlement-ids.js";
import { readTequip } from "../../state/tequip.js";
import { relationOf, validAffinityPair } from "../../world/relation.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import { CSTR_ID } from "../../state/kojo-strings.js";
import { canDeliverEikiPiece, eikiOfferedPiece } from "../../state/eiki-collection.js";
import { stageEikiDiary } from "../eiki-diary.js";
import type { KojoResolveContext } from "./context.js";
import { resolveVarScope } from "./variables.js";
import { evaluateStringValue, evaluateValue } from "./expressions.js";

function resolveEffectTarget(
  target: KojoEffectTarget,
  charaNum: number,
  state: GameState,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
): { target: KojoEffectTarget | null; unsupported: string[] } {
  if (target.dynamicId) {
    const index = evaluateValue(target.dynamicId, charaNum, state, rng, args, context);
    if (index.unsupported.length > 0) return { target: null, unsupported: index.unsupported };
    // CHARA_DIARY.ERH allocates 101 slots. Zero is reserved.
    const diary = target.ns === "DIARY" || target.ns === "PAGESET";
    const limit = diary ? 101 : target.ns === "CFLAG" ? 10000 : target.ns === "ITEM" || target.ns === "TCVAR" ? 1000 : 0;
    if (index.text !== undefined || !Number.isSafeInteger(index.value) || index.value < (diary ? 1 : 0) || index.value >= limit) {
      return { target: null, unsupported: [`${target.ns}: invalid dynamic index ${index.value}`] };
    }
    const { dynamicId: _dynamicId, ...staticTarget } = target;
    target = { ...staticTarget, id: index.value };
  }
  const resolved = resolveVarScope(evaluateValue, target.scope, charaNum, state, rng, args, context);
  if (resolved.scope === null) return { target: null, unsupported: resolved.unsupported };

  const scope = resolved.scope;
  const subject = scope === "TARGET" ? charaNum : scope === "MASTER" ? 0 : scope;
  if (subject !== "GLOBAL" && !Number.isSafeInteger(subject)) {
    return { target: null, unsupported: [`${target.ns}: invalid subject ${String(subject)}`] };
  }
  if (typeof subject === "number" && subject < 0) {
    return { target: null, unsupported: [`${target.ns}: invalid subject ${subject}`] };
  }

  // Global stores have no character owner. Per-character namespaces accept
  // any integer subject; absent owners no-op at apply time (see below).
  const globalNamespace = target.ns === "FLAG" || target.ns === "ITEM" ||
    target.ns === "TFLAG" || target.ns === "MONEY" || target.ns === "TIME";
  const diaryNamespace = target.ns === "DIARY" || target.ns === "MAX_DIARY_PAGE" || target.ns === "PAGESET";
  if (globalNamespace) {
    if (subject !== "GLOBAL") {
      return { target: null, unsupported: [`${target.ns}: non-global subject ${String(subject)}`] };
    }
    return { target: { ...target, scope: "GLOBAL" }, unsupported: [] };
  }
  if (subject === "GLOBAL") {
    return { target: null, unsupported: [`${target.ns}: global subject`] };
  }
  // Diary/page flags are sparse save data and may legitimately refer to a
  // character slot that is not currently loaded in the modern roster. Keep
  // the existing sparse-map semantics while still rejecting negative or
  // non-integer subjects above.
  if (diaryNamespace) return { target: { ...target, scope: subject }, unsupported: [] };
  const slot = subject === 0 ? state.master : state.charas[subject];
  if (!slot) {
    // Authored routes routinely touch charas outside the current sparse
    // roster with a literal subject (Toyohime's first-meeting branch clears
    // Yorihime's private CFLAG:98:1221; K2/映姫 routes write 39/40/44).
    // A literal-subject write to an absent owner stays supported as a no-op
    // rather than rejecting the otherwise complete route — applyKojoEffects
    // already ignores writes whose owner is absent. A *dynamic* subject
    // (ARG/LOCAL alias) keeps the fail-closed guard: a stale alias silently
    // no-oping would hide authoring bugs.
    if (typeof target.scope === "number") {
      return { target: { ...target, scope: subject }, unsupported: [] };
    }
    return { target: null, unsupported: [`${target.ns}: missing subject ${subject}`] };
  }
  return { target: { ...target, scope: subject }, unsupported: [] };
}

export function stageEffect(
  effect: Exclude<KojoEffect, { kind: "personal-success" | "kagerou-retrieve" }>,
  charaNum: number,
  state: GameState,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
): { effect: KojoStagedEffect | null; unsupported: string[] } {
  if (effect.kind === "string-set") {
    const evaluated = evaluateStringValue(effect.value, charaNum, state, rng, args, context);
    if (evaluated.unsupported.length) return { effect: null, unsupported: evaluated.unsupported };
    const issues = validateKojoLines([{ text: evaluated.value, line: effect.line, form: "PRINTFORML" }]);
    if (issues.length || /\{[^{}]+\}/.test(evaluated.value)) return { effect: null, unsupported: ["unresolved string field"] };
    const target = effect.target;
    if (target.ns === "CSTR") {
      const id = target.scope === "TARGET" ? charaNum : target.scope === "MASTER" ? 0 : target.scope;
      if (typeof id !== "number" || (id !== 0 && !state.charas[id])) {
        return { effect: null, unsupported: ["missing CSTR subject"] };
      }
      return { effect: { kind: "string-set", target: { ...target, scope: id }, value: evaluated.value, line: effect.line }, unsupported: [] };
    }
    return { effect: { kind: "string-set", target, value: evaluated.value, line: effect.line }, unsupported: [] };
  }
  if (effect.kind === "display-name") {
    if (typeof effect.value !== "string") {
      const evaluated = evaluateStringValue(effect.value, charaNum, state, rng, args, context);
      if (evaluated.unsupported.length > 0) return { effect: null, unsupported: evaluated.unsupported };
      if (validateKojoLines([{ text: evaluated.value, line: effect.line, form: "PRINTFORML" }]).length) {
        return { effect: null, unsupported: ["unresolved display name"] };
      }
      return {
        effect: { kind: "display-name", observer: effect.observer, subject: effect.subject, line: effect.line,
          value: (effect.append ? state.displayNames?.[effect.observer]?.[effect.subject] ?? "" : "") + evaluated.value },
        unsupported: [],
      };
    }
    return {
      effect: {
        ...effect,
        value: effect.value === "%CALLNAME:MASTER%"
          ? (state.master.callName ?? "主角")
          : effect.value,
      },
      unsupported: [],
    };
  }
  if (effect.kind === "suika-setting") {
    if (charaNum !== 10) return { effect: null, unsupported: ["MOMO: invalid subject"] };
    const n = evaluateValue(effect.value, charaNum, state, rng, args, context);
    return n.unsupported.length ? { effect: null, unsupported: n.unsupported }
      : { effect: { ...effect, value: n.value }, unsupported: [] };
  }
  if (effect.kind === "eiki-collection") {
    if (effect.action === "deliver") {
      const pending = state.charas[30]?.state.TCVAR[TCVAR_ID.K30_保管] ?? 0;
      const amount = context.vm?.locals[0] ?? 0;
      if (charaNum !== 30 || !canDeliverEikiPiece(state, amount, pending)) {
        return { effect: null, unsupported: ["EVENT31: invalid Eiki delivery"] };
      }
      return { effect: { ...effect, amount, pending }, unsupported: [] };
    }
    const amount = effect.action === "hold" ? eikiOfferedPiece(state) : context.vm?.namedLocals?.累计;
    if (charaNum !== 30 || !amount || !Number.isSafeInteger(amount) || amount < 1 || amount > 255) {
      return { effect: null, unsupported: ["EVENT9: missing Eiki collection context"] };
    }
    return { effect: { ...effect, action: effect.action, amount }, unsupported: [] };
  }
  if (effect.kind === "alice-read-reset") {
    // K17_UPDATE:325–330 clears exactly one legacy DELIMITED read mark.
    const parts = (state.kojoStrings?.cstr?.[17]?.[CSTR_ID.K17_已读记录] ?? "").split("/");
    const index = context.vm?.namedLocals?.TEMP;
    if (charaNum !== 17 || index === undefined || parts[index] !== "330口上") {
      return { effect: null, unsupported: ["K17_CHANGE_SPLIT: invalid mark"] };
    }
    parts[index] = "";
    const cleaned = [parts[0]!, ...parts.slice(1).filter(Boolean)].join("/") + "/";
    return { effect: { kind: "string-set", target: { ns: "CSTR", scope: 17, id: CSTR_ID.K17_已读记录 },
      value: cleaned, line: effect.line }, unsupported: [] };
  }
  if (effect.kind === "npc-affinity") {
    const to = effect.to === "LOCAL" ? context.vm?.locals[0] ?? 0 : effect.to;
    // M_KOJO_UPDATE_K142:133–168 repairs the old table accidentally
    // assigned to Wriggle. The checked legacy branch is the sole exception.
    const repair = charaNum === 142 && effect.from === 27 &&
      relationOf(142, 27, state) === 140 && (state.charas[142]?.state.CFLAG[CFLAG_ID.K142_更新版本] ?? 0) < 11;
    if ((effect.from !== charaNum && !repair) || !validAffinityPair(effect.from, to)) {
      return { effect: null, unsupported: ["RELATION: invalid author or NPC pair"] };
    }
    return { effect: { ...effect, to }, unsupported: [] };
  }
  if (effect.kind === "alice-voice") {
    const alice = state.charas[17];
    if (charaNum !== 17 || !alice) return { effect: null, unsupported: ["K17 voice: invalid subject"] };
    const values = effect.args.map(arg => evaluateValue(arg, charaNum, state, rng, args, context));
    const errors = values.flatMap(value => value.unsupported);
    if (errors.length) return { effect: null, unsupported: errors };
    const [rt = -1, p = -3, t = -1] = values.map(v => v.value);
    const flags = alice.state.CFLAG;
    const rank = rt === -1 ? flags[CFLAG_ID.K17_语气亲密度] ?? 0 : rt;
    const part = p === -3 ? flags[CFLAG_ID.K17_语气部位] ?? 0 : p;
    let style = t === -1 ? flags[CFLAG_ID.K17_语气类型] ?? 0 : t;
    // K17_SET_AUTO_PVOICE:44–72. The last applicable override wins.
    if (state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] === 1 &&
        Object.values(state.charas).filter(slot => slot?.location === state.master.location).length > 1) style = 0;
    if (readTequip(alice, TEQUIP_ID.縄)) style = 6;
    if (readTequip(alice, TEQUIP_ID.拘束)) style = 4;
    if (readTequip(alice, TEQUIP_ID.新妻PLAY)) style = 2;
    if (alice.state.TCVAR[TCVAR_ID.强行]) style = 4;
    if (![rank, part, style].every(Number.isSafeInteger) || style < 0 || style > 7 ||
        !((part >= -2 && part <= 6) || (part >= 50 && part <= 55))) {
      return { effect: null, unsupported: ["K17 voice: invalid argument"] };
    }
    return { effect: { kind: "alice-voice", rank, part, style, counted: t !== -1, line: effect.line }, unsupported: [] };
  }
  if (effect.kind === "eiki-diary") {
    const entry = charaNum === 30
      ? stageEikiDiary(state, effect.page, effect.manual, effect.line, rng, context.vm?.resolvedNamedStringLocals?.COM_STR)
      : null;
    return entry ? { effect: entry, unsupported: [] } : { effect: null, unsupported: ["K30_WRITE_DIARY: invalid owner/page"] };
  }
  if (effect.kind === "orin-collection") {
    const piece = context.vm?.namedLocals?.種類;
    if (!context.vm || charaNum !== 36 || piece === undefined) {
      return { effect: null, unsupported: ["PANTS_SUKIMA: invalid K36 offer"] };
    }
    const ok = canAcceptOrinGift(state, piece);
    context.vm.result[0] = ok ? 1 : 0;
    return { effect: ok ? { ...effect, piece } : null, unsupported: [] };
  }
  if (effect.kind === "kagerou-visit") {
    return charaNum === KAGEROU && canInviteToWorkplace(state)
      ? { effect, unsupported: [] }
      : { effect: null, unsupported: ["K63 workplace invitation is no longer available"] };
  }
  if (effect.kind === "fish-ledger") {
    const fishId = evaluateValue(effect.fishId, charaNum, state, rng, args, context);
    const value = evaluateValue(effect.value, charaNum, state, rng, args, context);
    const unsupported = [...fishId.unsupported, ...value.unsupported];
    if (unsupported.length > 0) return { effect: null, unsupported };
    return {
      effect: {
        kind: "fish-ledger",
        field: effect.field,
        fishId: fishId.value,
        op: effect.op,
        value: value.value,
        line: effect.line,
      },
      unsupported: [],
    };
  }
  const target = resolveEffectTarget(effect.target, charaNum, state, rng, args, context);
  const value = effect.kind === "set-bit" || effect.kind === "clear-bit"
    ? evaluateValue(effect.bit, charaNum, state, rng, args, context)
    : evaluateValue(effect.value, charaNum, state, rng, args, context);
  const unsupported = [...target.unsupported, ...value.unsupported];
  if (unsupported.length > 0 || !target.target) return { effect: null, unsupported };
  if ((effect.kind === "divide" || effect.kind === "mod") && value.value === 0) {
    return { effect: null, unsupported: [`${effect.kind}: division by zero`] };
  }
  return {
    effect: {
      kind: effect.kind,
      target: target.target,
      value: value.value,
      line: effect.line,
    },
    unsupported: [],
  };
}
