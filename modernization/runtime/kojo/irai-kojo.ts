import { defFromIraiId, iraiIdToLocalId, iraiIdToClient } from "../state/commission.js";
import type { Rng } from "../command/types.js";
import type { GameState } from "../state/game-state.js";
import { TFLAG_ID } from "../state/tflag.js";
import { resolveKojoFunctionDetailed, resolveKojoNodeDetailed, type KojoResolveContext, type KojoVmState } from "./static-router.js";
import type { KojoNode, KojoResolution, KojoResolutionStatus } from "./types.js";

// Match original author-facing selectors even when the display label was
// shortened or clarified in the player UI. Numeric selectors stay additive.
const IRAI_NAMES: Record<string, string> = {
  "4": "想要学习料理", "5": "关于特训", "6": "谁来告诉我！", "7": "大扫除还没结束",
  "9": "谁的遗失物", "12": "想要制裁TA！", "13": "想吃美味的鱼", "16": "倾听烦恼！",
  "10:101": "想要喝酒", "13:101": "大冰淇淋", "14:101": "来ー！玩ー！吧ー！",
  "23:101": "筹码不足", "29:101": "请给我酒", "29:102": "街头问卷", "30:101": "讨厌的说教",
  "42:101": "美食报告", "49:102": "返还借书（人里）", "51:101": "荷取和黄瓜",
  "51:102": "河童的启动资金", "76:101": "痛苦的盂兰盆节", "79:101": "请给我甜酒",
  "139:101": "分一些精液", "159:101": "一起看风景", "159:102": "灵梦的遗失物",
};

/**
 * Match the generic IRAI wrapper's call order: an authored commission-name
 * hook runs first when the modeled commission has one, then its numeric local
 * id hook runs. The two calls are additive upstream, not fallbacks.
 */
export function iraiKojoSelectorKeys(iraiId: number): readonly string[] {
  const def = defFromIraiId(iraiId);
  const localId = Math.abs(iraiIdToLocalId(iraiId));
  const key = localId >= 100 ? `${iraiIdToClient(iraiId)}:${localId}` : String(localId);
  const name = IRAI_NAMES[key] ?? def?.name;
  return [
    ...(name ? [`name:${name}`] : []),
    `id:${localId}`,
  ];
}

/** IRAI 16 returns the question and three labels via RESULTS, not PRINT.
 * The result arrays are local to this single preview. An invalid branch
 * cannot mutate the player or leak raw placeholders into the picker. */
export function resolveIraiNodeDetailed(
  node: KojoNode, charaNum: number, state: Readonly<GameState>, rng: Rng, context: KojoResolveContext,
  scene: string, iraiId: number,
): KojoResolution {
  if (Math.abs(iraiIdToLocalId(iraiId)) !== 16 || (scene !== "口上委託率" && scene !== "口上専用")) {
    return resolveKojoNodeDetailed(node, charaNum, state, rng, [], context);
  }
  const invalid = (detail: string): KojoResolution => ({
    status: "unsupported", effects: [], lines: [], diagnostics: [{ code: "unresolved-text", detail }],
    unsupportedPredicates: [], unsupportedEffects: [detail],
  });
  // Guard the original SIF !RESULT / RESTART used for seasonal questions.
  for (let attempt = 0; attempt < 16; attempt++) {
    const vm: KojoVmState = { locals: [], result: [] };
    const { resultSlots, returnValue: _return, ...resolved } =
      resolveKojoFunctionDetailed(node, charaNum, state, rng, [], { ...context, vm });
    if (resolved.status === "unsupported" || resolved.status === "partial") return resolved;
    const clean: KojoResolution = { ...resolved, status: "resolved", effects: [], hostEvents: [] };
    if (scene === "口上委託率") {
      const percent = vm.result[100] ?? 0;
      if (!Number.isInteger(percent) || percent < 0 || percent > 100 || resolved.effects.length) return invalid("IRAI 16 invalid rate");
      const excluded = vm.result.slice(1, 100).flatMap((n, i) => n ? [i + 1] : []);
      return { ...clean, advice: { kind: "rate", percent, excluded } };
    }
    // Both scripts guard an explicit RESULT = 1, then finish with RETURN 1.
    // RETURN overwrites vm.result[0] even for an ineligible question. Only
    // resultSlots retains the assignment made before SIF !RESULT / RESTART.
    if (!resultSlots[0] && (charaNum === 105 || charaNum === 111)) continue;
    const labels = [0, 1, 2, 3].map(i => vm.resolvedStringResults?.[i]?.trim() ?? "");
    // K30 splits a spoken question across two PRINTFORML quotes. The
    // single-line picker supplies its own framing and takes no ERB escapes.
    labels[0] = labels[0]!.replace(/』\\n[ 　]*『/gu, " ").replaceAll("\\n", " ").trim();
    const preferred = vm.result[1] ?? 0;
    if (!Number.isInteger(preferred) || preferred < 1 || preferred > 8 ||
        labels.some(s => !s || s.length > 240 || /[%{}\u0000-\u001F]/u.test(s))) {
      return invalid("IRAI 16 incomplete choices");
    }
    let branch: number | undefined;
    for (const effect of resolved.effects) {
      if (effect.kind !== "set" || effect.target.ns !== "TFLAG" ||
          effect.target.id !== TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐 ||
          ![2, 3, 4].includes(effect.value)) return invalid("IRAI 16 unsupported question effect");
      branch = effect.value;
    }
    return { ...clean, advice: {
      kind: "topic", question: labels[0]!, options: labels.slice(1), preferred,
      fixed: !!vm.result[2] || preferred > 3, ...(branch !== undefined && { branch }),
    } };
  }
  return invalid("IRAI 16 RESTART limit");
}

/** Commission name/id hooks are additive upstream. Preserve all clean output,
 * but let any unsafe authored branch keep the combined route fail-closed so
 * an AI fallback cannot conceal a parser or predicate gap. */
export function mergeIraiKojoResolutions(
  resolutions: readonly KojoResolution[],
): KojoResolution {
  if (resolutions.length === 0) {
    return {
      status: "not-authored",
      lines: [],
      effects: [],
      unsupportedPredicates: [],
      unsupportedEffects: [],
      diagnostics: [],
    };
  }
  const priority: readonly KojoResolutionStatus[] = ["unsupported", "partial", "resolved", "gated", "not-authored"];
  const status = priority.find((candidate) => resolutions.some((resolution) => resolution.status === candidate))
    ?? "not-authored";
  const safe = status === "resolved";
  return {
    status,
    lines: safe ? resolutions.flatMap((resolution) => resolution.lines) : [],
    effects: safe ? resolutions.flatMap((resolution) => resolution.effects) : [],
    unsupportedPredicates: resolutions.flatMap((resolution) => resolution.unsupportedPredicates),
    unsupportedEffects: resolutions.flatMap((resolution) => resolution.unsupportedEffects),
    diagnostics: resolutions.flatMap((resolution) => resolution.diagnostics),
    ...(safe && resolutions.find(r => r.advice)?.advice
      ? { advice: resolutions.find(r => r.advice)!.advice } : {}),
    hostEvents: safe ? resolutions.flatMap((resolution) => resolution.hostEvents ?? []) : [],
  };
}
