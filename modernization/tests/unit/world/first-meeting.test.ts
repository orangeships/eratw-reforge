/**
 * 初対面 — first-meeting greeting (@SYOTAIMEN core).
 * Faithful to `情事発覚.ERB @SYOTAIMEN`: greet + ENCOUNTER 口上 once per chara
 * when `CFLAG:面識 == 0`, suppressed under 扮演 (roleplay) but still marking 面識.
 */

import { describe, it, expect } from "vitest";
import {
  canStartEncounter,
  detectEncounterTransition,
  runFirstMeeting,
  runFirstMeetingsForTransition,
  hasMetMaster,
} from "../../../runtime/world/first-meeting.js";
import { ABL_ID, TALENT_ID, CFLAG_ID, FLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type GameState,
} from "../../../runtime/state/index.js";
import type { DialogueRouter } from "../../../runtime/kojo/types.js";
import { createRng } from "../../../runtime/command/rng.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { ITEM_ID, itemCount } from "../../../runtime/state/items.js";

function chara(charaNum: number, name: string, location: string): CharaSlot {
  return {
    charaNum,
    callName: name,
    location,
    homeLocation: location,
    state: emptyCharaSlotState(),
  };
}

function makeState(npcs: CharaSlot[], masterLoc = "神社:本堂"): GameState {
  const charas: Record<number, CharaSlot> = {};
  for (const c of npcs) charas[c.charaNum] = c;
  return {
    time: { tickValue: 1440 + 480, dayIndex: 1, hourOfDay: 8, date: 2, season: 1 },
    homeLocation: "命蓮寺:本堂",
    master: { charaNum: 0, callName: "阿求", location: masterLoc, state: emptyCharaSlotState() },
    charas,
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

/** Router returning a canned ENCOUNTER line for the listed charas. */
function router(withEncounter: Set<number>, seen: number[]): DialogueRouter {
  return {
    collect: () => [],
    resolveEventKojo: () => [],
    resolveSpEventKojo: () => [],
    resolveEncounterKojo: (charaNum) => {
      seen.push(charaNum);
      if (!withEncounter.has(charaNum)) return [];
      return [{ text: `${charaNum}号的初次问候口上……`, form: "PRINTFORMW" }];
    },
  };
}

const NOW = () => 7;

describe("runFirstMeeting (初対面)", () => {
  it("applies both charisma traits to a mob just once", () => {
    const s = makeState([chara(1, "旅人", "神社:本堂")]);
    const stats = s.charas[1]!.state;
    stats.TALENT[TALENT_ID.路人] = 1;
    s.master.state.TALENT[TALENT_ID.謎之魅力] = 1;
    s.master.state.TALENT[TALENT_ID.魅惑] = 1;
    for (let i = 0; i < 2; i++) runFirstMeeting(s, 1, { now: NOW, rng: createRng(1) });
    expect(stats.ABL[ABL_ID.親密]).toBe(4);
    expect(stats.CFLAG[CFLAG_ID.好感度]).toBe(600);
  });
  it("commits the Valentine reward only after the first-meeting text completes", () => {
    const reimu = chara(1, "灵梦", "神社:本堂");
    const s = makeState([reimu]);
    s.time.season = 4;
    s.time.date = 14;
    reimu.state.CFLAG[CFLAG_ID.好感度] = 1000;
    const result = runFirstMeeting(s, 1, { now: NOW, rng: createRng(1) });
    expect(result.pending).toBeNull();
    expect(itemCount(s, ITEM_ID.黑雷神巧克力)).toBe(1);
    expect(reimu.state.CFLAG[CFLAG_ID.バレンタイン]).toBe(1);
    expect(result.events.at(-1)).toMatchObject({ kind: "NARRATION", text: expect.stringContaining("义理巧克力") });
  });

  it("does not record a Valentine gift below the upstream favor threshold", () => {
    const reimu = chara(1, "灵梦", "神社:本堂");
    const s = makeState([reimu]);
    s.time.season = 4;
    s.time.date = 14;
    reimu.state.CFLAG[CFLAG_ID.好感度] = 999;

    runFirstMeeting(s, 1, { now: NOW, rng: createRng(1) });

    expect(reimu.state.CFLAG[CFLAG_ID.バレンタイン] ?? 0).toBe(0);
    expect(itemCount(s, ITEM_ID.黑雷神巧克力)).toBe(0);
    expect(itemCount(s, ITEM_ID.巧克力)).toBe(0);
    expect(itemCount(s, ITEM_ID.高級巧克力)).toBe(0);
    expect(itemCount(s, ITEM_ID.本命巧克力)).toBe(0);
  });

  it("adds the upstream New Year encounter greeting even when no otoshidama is due", () => {
    const reimu = chara(1, "灵梦", "神社:本堂");
    const s = makeState([reimu]);
    s.time.season = 1;
    s.time.date = 1;
    const result = runFirstMeeting(s, 1, { now: NOW, rng: createRng(1) });

    expect(result.events.map((event) => ("text" in event ? event.text : ""))).toContain(
      "●阿求向灵梦致以新年问候",
    );
    expect(s.money).toBe(0);
  });

  it("greets an unmet chara: 问候 NARRATION + ENCOUNTER lines, marks 面識", () => {
    const reimu = chara(1, "灵梦", "神社:本堂");
    const s = makeState([reimu]);
    const seen: number[] = [];
    const { events, transitions } = runFirstMeeting(s, 1, { now: NOW, router: router(new Set([1]), seen), rng: createRng(1) });

    const texts = events.map((e) => ("text" in e ? e.text : ""));
    expect(texts[0]).toBe("灵梦向初次见面的阿求作了问候");
    expect(texts).toContain("1号的初次问候口上……");
    expect(events.every((e) => (e as { charaNum: number }).charaNum === 1)).toBe(true);
    // 面識 set → hasMetMaster true afterwards.
    expect(hasMetMaster(s, 1)).toBe(true);
    expect(reimu.state.CFLAG[CFLAG_ID.认识]).toBe(1);
    expect(reimu.state.CFLAG[CFLAG_ID.最后见面的日子]).toBe(s.time.dayIndex);
    expect(reimu.state.TCVAR[TCVAR_ID.今天有否见面]).toBe(1);
    expect(transitions).toEqual([{ kind: "first-met", charaNum: 1 }]);
  });

  it("uses the selected landlord's personal greeting even when visiting a different map", () => {
    const s = makeState([chara(1, "灵梦", "命蓮寺:本堂")], "命蓮寺:本堂");
    s.homeLocation = "神社:居間";
    const deps = { now: NOW, router: router(new Set([1]), []), rng: createRng(1) };
    const result = runFirstMeeting(s, 1, deps);
    expect(result.events.map(e => "text" in e && e.text)).toEqual(["1号的初次问候口上……"]);
    expect(result.transitions).toEqual([{ kind: "first-met", charaNum: 1 }]);
    expect(runFirstMeeting(s, 1, deps).events).toEqual([]);
    const blank = makeState([chara(1, "灵梦", "神社:本堂")]);
    blank.homeLocation = "神社:居間";
    expect(runFirstMeeting(blank, 1, { now: NOW }).events).toMatchObject([{ kind: "NARRATION" }]);
  });

  it("is one-shot: an already-met chara yields nothing", () => {
    const reimu = chara(1, "灵梦", "神社:本堂");
    reimu.state.CFLAG[CFLAG_ID.认识] = 1;
    const s = makeState([reimu]);
    const seen: number[] = [];
    const { events } = runFirstMeeting(s, 1, { now: NOW, router: router(new Set([1]), seen), rng: createRng(1) });
    expect(events).toEqual([]);
    expect(seen).toEqual([]); // router never consulted
  });

  it("under 扮演 (roleplay) suppresses greeting text but still marks 面識", () => {
    const reimu = chara(1, "灵梦", "神社:本堂");
    const s = makeState([reimu]);
    s.flagStore[FLAG_ID.扮演] = 1; // roleplay mode on
    const seen: number[] = [];
    const { events } = runFirstMeeting(s, 1, { now: NOW, router: router(new Set([1]), seen), rng: createRng(1) });
    expect(events).toEqual([]);
    expect(seen).toEqual([]);
    expect(reimu.state.CFLAG[CFLAG_ID.认识]).toBe(1); // 面識 still set
  });

  it("still greets + marks 面識 without a router (ENCOUNTER lines absent)", () => {
    const reimu = chara(1, "灵梦", "神社:本堂");
    const s = makeState([reimu]);
    const { events } = runFirstMeeting(s, 1, { now: NOW });
    const texts = events.map((e) => ("text" in e ? e.text : ""));
    expect(texts).toEqual(["灵梦向初次见面的阿求作了问候"]);
    expect(reimu.state.CFLAG[CFLAG_ID.认识]).toBe(1);
  });

  it("writes 面識 to the live slot after an effect-bearing encounter resolution", () => {
    const reimu = chara(1, "霊夢", "神社:本堂");
    const s = makeState([reimu]);
    const effectRouter: DialogueRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [],
      resolveEncounterKojoDetailed: () => ({
        status: "resolved",
        lines: [{ text: "初対面の口上", form: "PRINTFORMW" }],
        effects: [
          {
            kind: "set",
            target: { ns: "CFLAG", scope: 1, id: 9 },
            value: 7,
            line: 1,
          },
        ],
        unsupportedPredicates: [],
        unsupportedEffects: [],
        diagnostics: [],
      }),
    };

    runFirstMeeting(s, 1, { now: NOW, router: effectRouter, rng: createRng(1) });

    expect(s.charas[1]).not.toBe(reimu);
    expect(s.charas[1]!.state.CFLAG[9]).toBe(7);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.认识]).toBe(1);
    expect(hasMetMaster(s, 1)).toBe(true);
  });

  it("keeps first-meeting state uncommitted while a VM ENCOUNTER continuation is pending", () => {
    const reimu = chara(1, "霊夢", "神社:本堂");
    const s = makeState([reimu]);
    const vmRouter: DialogueRouter = {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [],
      resolveEncounterKojoContinuation: () => ({
        continuationId: "kojo-vm:encounter",
        pending: { options: [], values: [], inputMode: "string", line: 1 },
        resolution: { status: "resolved", lines: [{ text: "先に名前を聞く", form: "PRINTFORMW" }], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] },
      }),
    };
    const result = runFirstMeeting(s, 1, { now: NOW, router: vmRouter, rng: createRng(1) });
    expect(result).toMatchObject({ continuationId: "kojo-vm:encounter", pending: { inputMode: "string" } });
    expect(result.events.map((event) => "text" in event ? event.text : "")).toContain("先に名前を聞く");
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.认识] ?? 0).toBe(0);
  });

  it("prefers static nested choices over a non-pausing compatibility continuation", () => {
    const suika = chara(10, "萃香", "神社:大的倉庫");
    const s = makeState([suika], "神社:大的倉庫");
    const resolved = (text: string) => ({
      status: "resolved" as const,
      lines: [{ text, form: "PRINTFORMW" as const }],
      effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
    });
    const staticRouter: DialogueRouter = {
      collect: () => [], resolveEventKojo: () => [], resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [],
      resolveEncounterKojoContinuation: () => ({
        resolution: resolved("错误的自动选择结果"), pending: null,
      }),
      resolveEncounterKojoInteractive: (_charaNum, _state, _rng, choices) => {
        if (choices.length === 0) return {
          ...resolved("初见前半"),
          pending: { options: [{ label: "[有一点点印象]" }, { label: "[完全想不起来]" }], line: 1 },
        };
        if (choices.length === 1) return {
          ...resolved("她的名字叫做……"),
          pending: { options: [{ label: "[伊吹萃香]" }, { label: "[西瓜]" }], line: 2 },
        };
        return { ...resolved("啊，你是伊吹萃香对吧。"), pending: null };
      },
    };

    const first = runFirstMeeting(s, 10, { now: NOW, router: staticRouter, rng: createRng(1) });
    expect(first.pending?.options.map((option) => option.label)).toEqual(["[有一点点印象]", "[完全想不起来]"]);
    expect(first.events.some((event) => "text" in event && event.text === "错误的自动选择结果")).toBe(false);
    expect(s.charas[10]!.state.CFLAG[CFLAG_ID.认识] ?? 0).toBe(0);

    const second = runFirstMeeting(s, 10, { now: NOW, router: staticRouter, rng: createRng(1) }, [0]);
    expect(second.pending?.options.map((option) => option.label)).toEqual(["[伊吹萃香]", "[西瓜]"]);
    expect(s.charas[10]!.state.CFLAG[CFLAG_ID.认识] ?? 0).toBe(0);

    const done = runFirstMeeting(s, 10, { now: NOW, router: staticRouter, rng: createRng(1) }, [0, 0]);
    expect(done.pending).toBeNull();
    expect(done.events.some((event) => "text" in event && event.text === "啊，你是伊吹萃香对吧。")).toBe(true);
    expect(s.charas[10]!.state.CFLAG[CFLAG_ID.认识]).toBe(1);
  });
});

describe("authoritative first-meeting transitions", () => {
  it("detects master arrival and greets only eligible unmet charas, ascending", () => {
    const here = "神社:本堂";
    const marisa = chara(11, "魔理沙", here);
    const reimu = chara(1, "灵梦", here);
    const metAlready = chara(2, "小兔", here);
    metAlready.state.CFLAG[CFLAG_ID.认识] = 1;
    const elsewhere = chara(5, "桑尼", "紅魔館:正門");
    const s = makeState([marisa, reimu, metAlready, elsewhere], here);
    const before = structuredClone(s);
    before.master.location = "神社:居間";
    const transition = detectEncounterTransition(before, s);
    expect(transition).toEqual({
      kind: "arrived",
      location: here,
      candidateCharaNums: [1, 2, 11],
    });

    const seen: number[] = [];
    const { events, transitions } = runFirstMeetingsForTransition(
      s,
      transition!,
      { now: NOW, router: router(new Set([1, 11]), seen), rng: createRng(1) },
    );

    // Only 灵梦(1) + 魔理沙(11) — met(2) and off-room(5) excluded — in order.
    expect(seen).toEqual([1, 11]);
    const greetTexts = events.filter((e) => e.kind === "NARRATION").map((e) => e.text);
    expect(greetTexts).toEqual([
      "灵梦向初次见面的阿求作了问候",
      "魔理沙向初次见面的阿求作了问候",
    ]);
    expect(reimu.state.CFLAG[CFLAG_ID.认识]).toBe(1);
    expect(marisa.state.CFLAG[CFLAG_ID.认识]).toBe(1);
    expect(elsewhere.state.CFLAG[CFLAG_ID.认识] ?? 0).toBe(0); // untouched
    expect(hasMetMaster(s, 5)).toBe(false);
    expect(transitions).toEqual([
      { kind: "first-met", charaNum: 1 },
      { kind: "first-met", charaNum: 11 },
    ]);
  });

  it("does not synthesize an encounter when an ordinary command changes no location or wake state", () => {
    const s = makeState([chara(1, "灵梦", "神社:本堂")], "神社:本堂");
    expect(detectEncounterTransition(structuredClone(s), s)).toBeNull();
  });

  it("detects NPC arrival and wake transitions while the master stays put", () => {
    const beforeArrival = makeState([chara(1, "灵梦", "神社:居間")], "神社:本堂");
    const afterArrival = structuredClone(beforeArrival);
    afterArrival.charas[1]!.location = "神社:本堂";
    expect(detectEncounterTransition(beforeArrival, afterArrival)).toEqual({
      kind: "arrived",
      location: "神社:本堂",
      candidateCharaNums: [1],
    });

    const beforeWake = structuredClone(afterArrival);
    beforeWake.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const afterWake = structuredClone(beforeWake);
    afterWake.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    expect(detectEncounterTransition(beforeWake, afterWake)).toEqual({
      kind: "woke",
      location: "神社:本堂",
      candidateCharaNums: [1],
    });
  });

  it("rejects sleeping, working, weakened, absent, and dialogue-busy candidates", () => {
    const here = "神社:本堂";
    const base = makeState([chara(1, "灵梦", here)], here);
    const transition = {
      kind: "arrived" as const,
      location: here,
      candidateCharaNums: [1],
    };
    expect(canStartEncounter(base, 1, transition)).toBe(true);

    const sleeping = structuredClone(base);
    sleeping.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(canStartEncounter(sleeping, 1, transition)).toBe(false);

    const working = structuredClone(base);
    working.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5;
    expect(canStartEncounter(working, 1, transition)).toBe(false);

    const weakened = structuredClone(base);
    weakened.charas[1]!.state.CFLAG[CFLAG_ID.衰弱] = 1;
    expect(canStartEncounter(weakened, 1, transition)).toBe(false);

    const absent = structuredClone(base);
    absent.charas[1]!.location = "不在";
    expect(canStartEncounter(absent, 1, transition)).toBe(false);

    expect(
      canStartEncounter(base, 1, transition, {
        dialogueSessionAvailable: false,
      }),
    ).toBe(false);
  });
});

// KOJO-CHOICE-PLAN P3 — interactive encounter router: a paused choice
// returns `pending` so the UI can prompt the player. Resume by extending
// `resumeChoices` and calling again (same seed).
describe("runFirstMeeting — interactive encounter with mid-kojo choice (P3)", () => {
  /** Mimic a router that always yields a 2-option choice on first call,
   *  then the picked branch's body on resume. */
  function makeInteractiveRouter() {
    return {
      collect: () => [],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
      resolveEncounterKojo: () => [],
      resolveEncounterKojoInteractive: (
        charaNum: number,
        _s: GameState,
        _rng: unknown,
        choices: readonly number[],
      ) => {
        if (choices.length === 0) {
          return {
            lines: [
              { text: "你想让我做什么？", form: "PRINTFORMW" as const },
            ],
            pending: {
              options: [{ label: "[上]" }, { label: "[下]" }],
              line: 100,
            },
          };
        }
        // Resume: emit the picked branch.
        const pick = choices[0]!;
        return {
          lines: [
            { text: "已选了" + pick, form: "PRINTFORMW" as const },
          ],
          pending: null,
        };
      },
    };
  }

  it("first call pauses with the option labels and emits only the pre-choice lines", () => {
    const reimu = chara(1, "灵梦", "神社:本堂");
    const s = makeState([reimu]);
    const r = makeInteractiveRouter();
    const r1 = runFirstMeeting(s, 1, {
      now: NOW,
      router: r as unknown as DialogueRouter,
      rng: createRng(1),
    });
    // 问候地文 + 「你想让我做什么？」+ pending option labels
    expect(r1.events.map((e) => ("text" in e ? e.text : ""))).toEqual([
      "灵梦向初次见面的阿求作了问候",
      "你想让我做什么？",
    ]);
    expect(r1.pending).not.toBeNull();
    expect(r1.pending!.options.map((o) => o.label)).toEqual(["[上]", "[下]"]);
    // The one-shot write commits only with the completed encounter.
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.认识] ?? 0).toBe(0);
  });

  it("resume call with choices=[1] emits the picked branch, no pending", () => {
    // Fresh chara, no 面識 yet — the resume call IS the first meet.
    const reimu = chara(1, "灵梦", "神社:本堂");
    const s = makeState([reimu]);
    const r = makeInteractiveRouter();
    const r2 = runFirstMeeting(s, 1, {
      now: NOW,
      router: r as unknown as DialogueRouter,
      rng: createRng(1),
    }, [1]);
    // Greeting + the picked branch's body; no pending (the mock returns
    // null pending on a resumed call with non-empty choices).
    expect(r2.pending).toBeNull();
    expect(r2.events.map((e) => ("text" in e ? e.text : ""))).toEqual([
      "灵梦向初次见面的阿求作了问候",
      "已选了1",
    ]);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.认识]).toBe(1);
  });

  it("retains later scene candidates when the first character pauses", () => {
    const here = "test-room";
    const first = chara(1, "first", here);
    const second = chara(11, "second", here);
    const s = makeState([first, second], here);
    const interactiveRouter = {
      ...makeInteractiveRouter(),
      resolveEncounterKojoInteractive: (
        charaNum: number,
        _state: GameState,
        _rng: unknown,
        choices: readonly number[],
      ) => {
        if (charaNum === 1 && choices.length === 0) {
          return {
            lines: [{ text: "first pre-choice", form: "PRINTFORMW" as const }],
            pending: {
              options: [{ label: "[one]" }, { label: "[two]" }],
              line: 100,
            },
          };
        }
        return {
          lines: [{ text: `completed ${charaNum}`, form: "PRINTFORMW" as const }],
          pending: null,
        };
      },
    };

    const result = runFirstMeetingsForTransition(
      s,
      {
        kind: "arrived",
        location: here,
        candidateCharaNums: [1, 11],
      },
      {
        now: NOW,
        router: interactiveRouter as unknown as DialogueRouter,
        rng: createRng(1),
      },
    );

    expect(result.pendingCharaNum).toBe(1);
    expect(result.pendingEventStart).toBe(0);
    expect(result.remainingCandidateCharaNums).toEqual([11]);
    expect(hasMetMaster(s, 1)).toBe(false);
    expect(hasMetMaster(s, 11)).toBe(false);
  });
});
