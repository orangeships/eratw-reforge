import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CFLAG_ID, TALENT_ID } from "../runtime/state/settlement-ids.js";
import { digest, type recordKojoCase } from "./kojo-4980-plan.js";
import { generateKojoBatchErb } from "./kojo-batch-erb.js";
import type { KojoOracleCase, KojoOracleStateRef } from "./kojo-batch-protocol.js";

const K14 = "ERB/口上・メッセージ関連/個人口上/014 Cirno [チルノ]/AA琪露诺/";
const K70 = "ERB/口上・メッセージ関連/個人口上/070 Kosuzu [小鈴]/小鈴/";
const CIRNO_PAGES = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 19, 20, 21, 39, 42, 50];
// Private register in M_KOJO_K70_01_イベント.ERB:5704.
const K70_ACCEPTED = 354;

function fixture(speaker: 14 | 70, scenario: "fresh" | "read" | "occupied" | "full" | "declined"): KojoOracleCase {
  const cirno = speaker === 14;
  const pages = cirno ? CIRNO_PAGES : [39];
  const target = (namespace: KojoOracleStateRef["namespace"], id: number) => ({ namespace, id, scope: "TARGET" } as const);
  // Explicitly initialise every watched slot afresh on each dispatch, including
  // two guard slots past the maximum number of new pages in this test.
  const watch = [
    target("MAX_DIARY_PAGE", 0),
    ...pages.map(page => target("DIARY", page)),
    ...Array.from({ length: pages.length + 2 }, (_, i) => target("PAGESET", i + 1)),
    ...cirno ? [] : [target("TCVAR", K70_ACCEPTED), target("TALENT", TALENT_ID.心情)],
  ];
  const state = watch.map(ref => ({
    ...ref,
    value: ref.namespace === "MAX_DIARY_PAGE" ? (scenario === "full" ? 1 : 100)
      : ref.namespace === "DIARY" && scenario === "read" && ref.id === pages[0] ? 1
      : ref.namespace === "PAGESET" && ref.id === 1 && (scenario === "occupied" || scenario === "full") ? 99
      : ref.namespace === "PAGESET" && ref.id === 3 && scenario === "occupied" ? 98 : 0,
  }));
  return {
    id: "k" + speaker + "." + scenario, category: "EVENT", targetCharaNum: speaker,
    variantCode: cirno ? "1" : "0", timing: cirno ? 31 : 27, args: [scenario === "declined" ? 2 : 1, 0], rngSeed: 3,
    state: [
      { ...target("CFLAG", CFLAG_ID.初期位置), scope: "MASTER", value: 1 },
      { ...target("CFLAG", CFLAG_ID.初期位置), value: 401 },
      { ...target("CFLAG", CFLAG_ID.认识), value: 1 },
      ...state,
    ],
    watch,
  };
}

export const DIARY_BATCHES = ([14, 70] as const).map(id => [
  fixture(id, "fresh"), fixture(id, "read"), fixture(id, "occupied"), fixture(id, "full"),
  ...(id === 70 ? [fixture(id, "declined")] : []),
]);

export function diaryInputs(upstream: string) {
  const files = [
    "Emuera_LazyLoadingV3.0_x64.exe", "ERB/DIM.ERH", "ERB/口上・メッセージ関連/KOJO_MESSAGE.ERB",
    "ERB/イベント関連/日記関連/CHARA_DIARY.ERB",
    K14 + "M_KOJO_K14_1_事件系1.00a.ERB", K14 + "M_KOJO_K14_1_日記.ERB",
    K70 + "M_KOJO_K70_01_イベント.ERB", K70 + "M_KOJO_K70_日記.ERB",
  ];
  return {
    version: "4.980",
    files: Object.fromEntries(files.map(file => [file, digest(readFileSync(join(upstream, file)))])),
    batches: DIARY_BATCHES.map(batch => ({
      target: batch[0].targetCharaNum, watch: batch[0].watch.map(ref => ref.namespace + ":" + ref.id),
      title: digest(generateKojoBatchErb(batch, true)),
    })),
  };
}

export interface DiaryGolden {
  inputs: ReturnType<typeof diaryInputs>;
  cases: ReturnType<typeof recordKojoCase>[];
}
