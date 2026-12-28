/** Suika K10/1 PALAM / SP_EVENT / MARK Oracle fixture plan.
 *
 * Each case targets a single shared-host call path. The dispatcher is
 * `KOJO_MESSAGE_SEND(category, timing, target, …)`; the upstream shared
 * body (PALAM_MESSAGE_<arm> / SPEVENT_MESSAGE_<subid> / MARK_MESSAGE) is
 * invoked once via the dispatcher before the personal arm. The fixture
 * state primes NOWEX / TCAR / TALENT enough for the shared body to reach
 * a renderable branch; otherwise the result lands at `gated` rather than
 * `unsupported`, which is the faithful default for an empty state.
 *
 * Watch entries mirror the modern runtime so the diff highlights any
 * dropped frame-local bit-set effect or skipped effect line.
 */
import type { KojoOracleCase } from "./kojo-batch-protocol.js";

const SUIKA = 10;
const VARIANT = "1";
const SEED = 42;
const NOWEX_C = 11; // NOWEX:Ｃ絶頂 on PALAM_MESSAGE_B
const NOWEX_V = 12; // NOWEX:Ｖ絶頂

function baseCase(id: string, category: "PALAM" | "SP_EVENT" | "MARK", timing: number): Omit<KojoOracleCase, "watch"> {
  return {
    id,
    targetCharaNum: SUIKA,
    variantCode: VARIANT,
    category,
    timing,
    args: [],
    rngSeed: SEED,
    state: [],
  };
}

export const SUIKA_MOMO_PALAM_SPEVENT_MARK_CASES: readonly KojoOracleCase[] = [
  {
    ...baseCase("palam.F.simple", "PALAM", 6),
    // FLAG:6 = 情景文本設定 must be > 0 for the dispatcher to invoke the
    // shared PALAM_MESSAGE_F body at all.
    state: [{ scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 }],
    watch: [
      { scope: "TARGET", namespace: "CFLAG", id: 344 },
      { scope: "GLOBAL", namespace: "FLAG", id: 70 },
    ],
  },
  {
    ...baseCase("palam.F.time-stop-broken", "PALAM", 6),
    state: [
      { scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 },
      { scope: "GLOBAL", namespace: "FLAG", id: 70, value: 1 },
      { scope: "TARGET", namespace: "CFLAG", id: 344, value: 1 },
    ],
    watch: [
      { scope: "TARGET", namespace: "CFLAG", id: 344 },
    ],
  },
  {
    ...baseCase("palam.B.orgasm", "PALAM", 2),
    state: [
      { scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 },
      { scope: "TARGET", namespace: "PALAM", id: NOWEX_C, value: 1 },
      { scope: "TARGET", namespace: "PALAM", id: NOWEX_V, value: 1 },
    ],
    watch: [
      { scope: "TARGET", namespace: "BASE", id: 0 },
      { scope: "TARGET", namespace: "BASE", id: 1 },
    ],
  },
  {
    ...baseCase("palam.A.master-orgasm", "PALAM", 0),
    state: [
      { scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 },
      // NOWEX must be set on TARGET (MASTER does not support it). The
      // dispatcher's local helper reads NOWEX:MASTER directly from the
      // helper's own locals, so the shared body still sees the values
      // through its own resolution.
      { scope: "TARGET", namespace: "PALAM", id: NOWEX_C, value: 1 },
      { scope: "TARGET", namespace: "PALAM", id: NOWEX_V, value: 1 },
    ],
    watch: [
      { scope: "MASTER", namespace: "BASE", id: 0 },
    ],
  },
  {
    ...baseCase("palam.C.post-training", "PALAM", 4),
    state: [{ scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 }],
    watch: [
      { scope: "TARGET", namespace: "TCVAR", id: 0 },
    ],
  },
  {
    ...baseCase("palam.E.tentacle", "PALAM", 5),
    state: [
      { scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 },
      { scope: "TARGET", namespace: "PALAM", id: 100, value: 1 },
    ],
    watch: [
      { scope: "TARGET", namespace: "TCVAR", id: 0 },
    ],
  },
  {
    ...baseCase("sp_event.1.kiss", "SP_EVENT", 1),
    state: [{ scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 }],
    watch: [
      { scope: "TARGET", namespace: "CFLAG", id: 0 },
    ],
  },
  {
    ...baseCase("sp_event.2.confession-accepted", "SP_EVENT", 2),
    state: [{ scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 }],
    args: [1],
    watch: [
      { scope: "TARGET", namespace: "CFLAG", id: 0 },
    ],
  },
  {
    ...baseCase("sp_event.3.dislike-cleared", "SP_EVENT", 3),
    state: [{ scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 }],
    args: [1],
    watch: [
      { scope: "TARGET", namespace: "MARK", id: 9 },
    ],
  },
  {
    ...baseCase("mark.rebellion-LV1", "MARK", 1),
    state: [{ scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 }],
    watch: [
      { scope: "TARGET", namespace: "MARK", id: 3 },
      { scope: "GLOBAL", namespace: "TFLAG", id: 3 },
    ],
  },
  {
    ...baseCase("mark.pleasure-LV1", "MARK", 2),
    state: [{ scope: "GLOBAL", namespace: "FLAG", id: 6, value: 1 }],
    watch: [
      { scope: "TARGET", namespace: "MARK", id: 1 },
    ],
  },
];