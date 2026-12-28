// ---------------------------------------------------------------------------
// Default-value convention (5C-review Issue 3)
// ---------------------------------------------------------------------------
//
// An unset numeric slot reads as `undefined`; the default we substitute
// depends on how the value is *used*:
//   - ADDITIVE / accumulator slots (PALAM, EXP, 好感度 deltas, CUP/CDOWN)
//     default `?? 0` — an unset slot starts at zero and `+=` is correct.
//   - MULTIPLICATIVE / rate slots (wage rate TCVAR:316, multipliers)
//     default `?? 1` — an unset slot must not zero the product (the 5C
//     `TCVAR:316` precedent).
// Handlers/converters should pick the default by this rule, not by reflex.

// ---------------------------------------------------------------------------
// ERA BASIC arithmetic helpers (memory `eratw-emuera-language-semantics`)
// ---------------------------------------------------------------------------

/**
 * `TIMES var, f` — ERA multiplies an int var by a float then **discards
 * the fractional part** (truncates toward zero, default config). Model
 * every settlement multiplier with this so hand-traced test numbers are
 * byte-exact. e.g. `times(200, 0.2) === 40`, `times(46, 1.2) === 55`.
 */
export function times(value: number, factor: number): number {
  return Math.trunc(value * factor);
}

/**
 * `@GET_REVISION(value, 上限, 上昇率)` (ERB `COMMON.ERB:133`):
 *   `上限 - 上昇率 * 上限 / (上昇率 + value)`
 * Integer division truncates toward zero. A saturating curve that
 * approaches `上限` as `value` grows.
 */
export function getRevision(value: number, limit: number, rate: number): number {
  return limit - Math.trunc((rate * limit) / (rate + value));
}

/**
 * `@GET_REVISION3(num, TH0, TH1, TH2)` (ERB `COMMON.ERB:156`): below the
 * first threshold returns `num` unchanged; above each threshold the
 * excess is compressed as `TH + floor(sqrt(num - TH)) * 2`. A 0 threshold
 * short-circuits (returns the running value). e.g. `(10000,50,100,200) → 124`.
 */
export function getRevision3(
  num: number,
  th0: number,
  th1: number,
  th2: number,
): number {
  const th = [th0, th1, th2];
  for (let i = 0; i < 3; i++) {
    if (num <= th[i]! || th[i] === 0) return num;
    num = th[i]! + Math.trunc(Math.sqrt(num - th[i]!)) * 2;
  }
  return num;
}

// ---------------------------------------------------------------------------
// Pleasure-settlement tables (快感 converters — B1a)
// ---------------------------------------------------------------------------

/**
 * `PALAMLV` thresholds — the **base-game** table (`初期設定.ERB` 64-79,
 * the `!MAGIC_DLC_好感亲密重做` branch; DLC table deferred). `PALAMLV[16+]`
 * is a flat `10000000` (VARSET fill). Index by level: `PALAMLV[1]` = 100.
 */
export const PALAMLV: readonly number[] = [
  0, 100, 500, 3000, 10000, 30000, 60000, 100000, 150000, 250000, 400000,
  600000, 900000, 1500000, 3000000, 5000000,
];

/** Read `PALAMLV[n]`, clamping ≥16 to the flat cap (`初期設定.ERB` 80). */
export function palamLv(n: number): number {
  return PALAMLV[n] ?? 10000000;
}

/**
 * `@GETPALAMLV(ARG, ARG:1)` (ERB `COMMON.ERB:182`) — return the **level
 * index** (0..cap) such that `PALAMLV[level] ≤ ARG < PALAMLV[level+1]`.
 * Used by `CHARA_ATTITUDE` (ATTITUDE.ERB:46) and the 快感 converters.
 * Distinct from {@link palamLv}, which returns the threshold value.
 */
export function palamLevel(value: number, cap: number): number {
  for (let i = 1; i < PALAMLV.length; i++) {
    if (value < PALAMLV[i]!) return Math.min(i - 1, cap);
  }
  return cap;
}

/** `EXPLV` thresholds (`初期設定.ERB` 111-123). `EXPLV[1]` = 1. */
export const EXPLV: readonly number[] = [
  0, 1, 4, 20, 50, 200, 500, 1000, 2000, 3000, 4000, 5000, 6000,
];

/** Read `EXPLV[n]` (clamps high n to the last entry). */
export function expLv(n: number): number {
  return EXPLV[n] ?? EXPLV[EXPLV.length - 1]!;
}

/**
 * `GETEXPLV(value, cap)` — the **level index** (0..cap) such that
 * `EXPLV[level] ≤ value < EXPLV[level+1]`. The EXP analog of
 * {@link palamLevel}; used by the jewel-demand experience corrections
 * (`ABL_UP_DATA.ERB:144` etc.).
 */
export function expLevel(value: number, cap: number): number {
  for (let i = 1; i < EXPLV.length; i++) {
    if (value < EXPLV[i]!) return Math.min(i - 1, cap);
  }
  return cap;
}

/**
 * `@SOURCE_REVISION1(abl)` (`SOURCE_1.ERB` 886) — 感覚 ABL → pleasure
 * multiplier (the converter divides the result by 10).
 *   0-5: 10+7x · 6-9: 30+4x · 10-15: 45+2x · 16-19: 70+x · ≥20: 90
 */
export function sourceRevision1(abl: number): number {
  if (abl <= 5) return 10 + 7 * abl;
  if (abl <= 9) return 30 + 4 * abl;
  if (abl <= 15) return 45 + 2 * abl;
  if (abl <= 19) return 70 + abl;
  return 90;
}

/**
 * `@SOURCE_REVISION2(abl)` (`SOURCE_1.ERB` 906) — 欲望 ABL → 欲情 multiplier
 * (the converter divides the result by 100).
 *   0-5: 25+7x · 6-9: 45+3x · 10-15: 60+2x · 16-19: 80+x · ≥20: 100
 */
export function sourceRevision2(abl: number): number {
  if (abl <= 5) return 25 + 7 * abl;
  if (abl <= 9) return 45 + 3 * abl;
  if (abl <= 15) return 60 + 2 * abl;
  if (abl <= 19) return 80 + abl;
  return 100;
}
