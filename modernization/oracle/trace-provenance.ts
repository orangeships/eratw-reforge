import type { TraceStep } from "./trace.js";
import { CFLAG_ID } from "../runtime/state/settlement.js";

export interface TraceProvenance {
  baseline: TraceStep | undefined;
  characterIds: number[];
  selectedKojoVariants: Record<number, string>;
}

/** Identify the actual target data carried by a trace baseline.
 *
 * The recorder's baseline command intentionally uses TARGET=0 as a
 * placeholder, so the command header cannot establish the recorded NPC.
 * The sparse character blocks and CFLAG:口上セレクタ are the authoritative
 * provenance instead.
 */
export function getTraceProvenance(steps: readonly TraceStep[]): TraceProvenance {
  const baseline = steps.find((step) => step.seq === 0 && step.commandNo === -1) ?? steps[0];
  if (!baseline) {
    return { baseline: undefined, characterIds: [], selectedKojoVariants: {} };
  }

  const characterIds = Object.keys(baseline.state.charas).map(Number).sort((a, b) => a - b);
  const selectedKojoVariants: Record<number, string> = {};
  for (const charaNum of characterIds) {
    const variant = baseline.state.charas[charaNum]?.CFLAG?.[CFLAG_ID.口上セレクタ] ?? 0;
    if (variant !== 0) selectedKojoVariants[charaNum] = String(variant);
  }
  return { baseline, characterIds, selectedKojoVariants };
}

export interface ExpectedTraceProvenance {
  charaNum: number;
  variantCode: string;
}

/** Fail before replay when a trace cannot prove it recorded the requested kojo.
 * This prevents a different character that happens to use the same variant
 * selector value from being mistaken for the target implementation's oracle. */
export function assertTraceProvenance(
  steps: readonly TraceStep[],
  expected: ExpectedTraceProvenance,
): TraceProvenance {
  const provenance = getTraceProvenance(steps);
  const actualVariant = provenance.selectedKojoVariants[expected.charaNum];
  if (provenance.characterIds.includes(expected.charaNum) && actualVariant === expected.variantCode) {
    return provenance;
  }

  const chars = provenance.characterIds.length ? provenance.characterIds.join(", ") : "none";
  const variants = Object.entries(provenance.selectedKojoVariants)
    .map(([charaNum, variant]) => `K${charaNum}=${variant}`)
    .join(", ") || "none";
  throw new Error(
    `trace provenance mismatch: expected K${expected.charaNum} variant ${expected.variantCode}; ` +
    `baseline contains K${chars}, selected variants: ${variants}. ` +
    "Record the intended character after selecting its kojo variant, then retry.",
  );
}
