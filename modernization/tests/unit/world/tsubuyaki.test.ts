/**
 * 夜间小剧场「呢喃」(EVENT 31) — day-end per-character monologue.
 * Faithful to `@EVENTEND` (AFTERTRA.ERB:267-273): only 面識 characters with
 * EVENT 31 kojo content 呢喃, each led by a `▼〜的呢喃` header, tagged with
 * charaNum for the night screen's per-character block.
 */

import { describe, it, expect } from "vitest";
import { runTsubuyaki } from "../../../runtime/world/tsubuyaki.js";
import { CFLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type GameState,
} from "../../../runtime/state/index.js";
import type { DialogueRouter } from "../../../runtime/kojo/types.js";
import type { Rng } from "../../../runtime/command/rng.js";
import { createRng } from "../../../runtime/command/rng.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function chara(charaNum: number, name: string): CharaSlot {
  return {
    charaNum,
    callName: name,
    location: "人間之里:長屋前",
    homeLocation: "人間之里:長屋前",
    state: emptyCharaSlotState(),
  };
}

function makeState(npcs: CharaSlot[]): GameState {
  const charas: Record<number, CharaSlot> = {};
  for (const c of npcs) charas[c.charaNum] = c;
  return {
    time: { tickValue: 1440 * 3 + 480, dayIndex: 3, hourOfDay: 8, date: 2, season: 1 },
    homeLocation: "神社:居間",
    master: { charaNum: 0, callName: "主人公", location: "神社:居間", state: emptyCharaSlotState() },
    charas,
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

/** Router that returns one canned 呢喃 line for EVENT arm 31 for the listed
 *  charas, and nothing for anyone else. Captures the arg it was called with. */
function router(withContent: Set<number>, seen: { charaNum: number; arg: number }[]): DialogueRouter {
  return {
    collect: () => [],
    resolveEventKojo: (charaNum, arm, _state, _rng, args) => {
      if (arm !== 31) return [];
      seen.push({ charaNum, arg: (args ?? [])[0] ?? -1 });
      if (!withContent.has(charaNum)) return [];
      return [{ text: `${charaNum}号的今日呢喃……`, form: "PRINTFORML" }];
    },
    resolveSpEventKojo: () => [],
    resolveIraiKojo: () => [],
  };
}

const NOW = () => 42;

describe("runTsubuyaki (EVENT 31 呢喃)", () => {
  it("emits ▼header + lines only for 面識 charas that have content", () => {
    const a = chara(70, "小铃");
    a.state.CFLAG[CFLAG_ID.认识] = 1; // 面識
    const b = chara(13, "大妖精");
    b.state.CFLAG[CFLAG_ID.认识] = 1; // 面識 but no kojo content
    const c = chara(5, "桑尼");
    // c not 面識 → skipped before the router is ever consulted.
    const s = makeState([a, b, c]);

    const seen: { charaNum: number; arg: number }[] = [];
    const events = runTsubuyaki(s, { now: NOW, router: router(new Set([70]), seen), rng: createRng(1) });

    // Only 面識 charas reach the router; the un-met 桑尼 never does.
    expect(seen.map((x) => x.charaNum).sort((x, y) => x - y)).toEqual([13, 70]);

    // 小铃 gets a header DIALOGUE_LINE + its line, both tagged charaNum 70.
    const texts = events.map((e) => ("text" in e ? e.text : ""));
    expect(texts).toContain("▼小铃的呢喃");
    expect(texts).toContain("70号的今日呢喃……");
    for (const e of events) expect((e as { charaNum: number }).charaNum).toBe(70);

    // 大妖精 (面識 but empty content) contributes no header — suppressed.
    expect(texts.some((t) => t.includes("大妖精"))).toBe(false);
  });

  it("passes arg 0 when met today, else 会ってない日数", () => {
    const met = chara(70, "小铃");
    met.state.CFLAG[CFLAG_ID.认识] = 1;
    met.state.TCVAR[TCVAR_ID.今天有否见面] = 1; // met today → arg 0

    const missed = chara(72, "永琳");
    missed.state.CFLAG[CFLAG_ID.认识] = 1;
    missed.state.TCVAR[TCVAR_ID.今天有否见面] = 0;
    missed.state.CFLAG[CFLAG_ID.最后见面的日子] = 1; // dayIndex 3 - 1 = 2 days

    const s = makeState([met, missed]);
    const seen: { charaNum: number; arg: number }[] = [];
    runTsubuyaki(s, { now: NOW, router: router(new Set([70, 72]), seen), rng: createRng(1) });

    expect(seen.find((x) => x.charaNum === 70)!.arg).toBe(0);
    expect(seen.find((x) => x.charaNum === 72)!.arg).toBe(2);
  });

  it("uses the day being settled after sleep has advanced to the next morning", () => {
    const yuuka = chara(68, "幽香");
    yuuka.state.CFLAG[CFLAG_ID.认识] = 1;
    yuuka.state.CFLAG[CFLAG_ID.最后见面的日子] = 1;
    const seen: { charaNum: number; arg: number }[] = [];
    runTsubuyaki(makeState([yuuka]), {
      now: NOW, router: router(new Set([68]), seen), rng: createRng(1), settlementDayIndex: 2,
    });
    expect(seen).toEqual([{ charaNum: 68, arg: 1 }]);
  });

  it("is a no-op without router/rng", () => {
    const a = chara(70, "小铃");
    a.state.CFLAG[CFLAG_ID.认识] = 1;
    const s = makeState([a]);
    expect(runTsubuyaki(s, { now: NOW })).toEqual([]);
  });
});
