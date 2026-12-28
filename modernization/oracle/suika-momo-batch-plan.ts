import type {
  KojoOracleCase,
  KojoOracleStateRef,
  KojoOracleStateValue,
} from "./kojo-batch-protocol.js";
import {
  BASE_ID,
  CFLAG_ID,
  PALAM_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../runtime/state/settlement.js";
import { TFLAG_ID } from "../runtime/state/tflag.js";

export const SUIKA_MOMO_CHARA_NUM = 10;
export const SUIKA_MOMO_VARIANT = "1";
export const SUIKA_MOMO_PILOT_COMMAND = 300;
export const SUIKA_MOMO_ORACLE_SEED = 42001;

export const SUIKA_MOMO_WATCHES: readonly KojoOracleStateRef[] = [
  { scope: "TARGET", namespace: "BASE", id: BASE_ID.情緒 },
  { scope: "TARGET", namespace: "PALAM", id: PALAM_ID.潤滑 },
];

const BASELINE_STATE: readonly KojoOracleStateValue[] = [
  { scope: "MASTER", namespace: "BASE", id: BASE_ID.勃起, value: 0 },
  { scope: "TARGET", namespace: "BASE", id: BASE_ID.情緒, value: 0 },
  { scope: "TARGET", namespace: "BASE", id: BASE_ID.酒気, value: 0 },
  { scope: "TARGET", namespace: "MAXBASE", id: BASE_ID.酒気, value: 3000 },
  { scope: "TARGET", namespace: "PALAM", id: PALAM_ID.潤滑, value: 0 },
  { scope: "TARGET", namespace: "TCVAR", id: TCVAR_ID.媚薬, value: 0 },
  { scope: "TARGET", namespace: "TCVAR", id: TCVAR_ID.発情, value: 0 },
  { scope: "TARGET", namespace: "TCVAR", id: TCVAR_ID.会話不能, value: 0 },
  { scope: "TARGET", namespace: "CFLAG", id: CFLAG_ID.溜まってる度, value: 0 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.恋慕, value: 0 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.恋人, value: 0 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.思慕, value: 0 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.愛欲, value: 0 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.炮友, value: 0 },
  { scope: "GLOBAL", namespace: "TFLAG", id: TFLAG_ID.SELECTCOM的分岐, value: 0 },
];

function refKey(value: KojoOracleStateRef): string {
  return `${value.scope}:${value.namespace}:${value.id}`;
}

function fixtureState(overrides: readonly KojoOracleStateValue[]): KojoOracleStateValue[] {
  const values = new Map(BASELINE_STATE.map((value) => [refKey(value), value]));
  overrides.forEach((value) => values.set(refKey(value), value));
  return [...values.values()];
}

function fixture(id: string, overrides: readonly KojoOracleStateValue[]): KojoOracleCase {
  return {
    id,
    targetCharaNum: SUIKA_MOMO_CHARA_NUM,
    variantCode: SUIKA_MOMO_VARIANT,
    category: "COMMAND",
    timing: SUIKA_MOMO_PILOT_COMMAND,
    args: [],
    rngSeed: SUIKA_MOMO_ORACLE_SEED,
    state: fixtureState(overrides),
    watch: SUIKA_MOMO_WATCHES,
  };
}

/** Small path-equivalence set for the first migration closure. It covers the
 * relationship priority ladder plus the arousal/failure/effect path without
 * pretending to be exhaustive COM300 branch coverage. */
export const SUIKA_MOMO_COM300_ORACLE_CASES: readonly KojoOracleCase[] = [
  fixture("k10-v1-com300-ordinary", []),
  fixture("k10-v1-com300-affection", [
    { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.思慕, value: 1 },
  ]),
  fixture("k10-v1-com300-love", [
    { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.恋慕, value: 1 },
  ]),
  fixture("k10-v1-com300-lover", [
    { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.恋人, value: 1 },
  ]),
  fixture("k10-v1-com300-aroused-failed-love", [
    { scope: "TARGET", namespace: "TCVAR", id: TCVAR_ID.発情, value: 1 },
    { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.恋慕, value: 1 },
    { scope: "GLOBAL", namespace: "TFLAG", id: TFLAG_ID.SELECTCOM的分岐, value: -1 },
  ]),
  fixture("k10-v1-com300-aroused-failed-lover-erect", [
    { scope: "MASTER", namespace: "BASE", id: BASE_ID.勃起, value: 1500 },
    { scope: "TARGET", namespace: "TCVAR", id: TCVAR_ID.媚薬, value: 1 },
    { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.恋人, value: 1 },
    { scope: "GLOBAL", namespace: "TFLAG", id: TFLAG_ID.SELECTCOM的分岐, value: -1 },
  ]),
] as const;
