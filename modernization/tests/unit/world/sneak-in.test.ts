import { describe, it, expect } from "vitest";
import { attemptSneakIn, bedroomPermission } from "../../../runtime/world/sneak-in.js";
import { CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import type { Rng } from "../../../runtime/command/types.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

const PRIVATE = "神社:霊夢私室";

function owner(opts: { lover?: boolean; rage?: boolean } = {}): CharaSlot {
  const slot: CharaSlot = {
    charaNum: 1,
    location: PRIVATE,
    homeLocation: PRIVATE,
    callName: "灵梦",
    state: emptyCharaSlotState(),
  };
  slot.state.CFLAG[CFLAG_ID.睡眠] = 1;
  if (opts.lover) slot.state.TALENT[TALENT_ID.恋慕] = 1;
  if (opts.rage) slot.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
  return slot;
}

function makeState(npc: CharaSlot): GameState {
  return {
    time: { tickValue: 1320, dayIndex: 0, hourOfDay: 22, date: 1, season: 1 },
    master: { charaNum: 0, location: "神社:走廊", homeLocation: "神社:自室", state: emptyCharaSlotState() },
    charas: { [npc.charaNum]: npc },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

const woke: Rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! }; // RAND:3 == 0
const asleep: Rng = { next: () => 0, int: () => 1, pick: <T>(a: readonly T[]) => a[0]! }; // RAND:3 != 0

describe("sneak-in — bedroomPermission (寝室許可)", () => {
  it("催眠強度>50 → allowed", () => {
    const s = makeState(owner());
    s.flagStore[FLAG_ID.催眠強度] = 60;
    expect(bedroomPermission(s, s.charas[1]!)).toBe(true);
  });
  it("恋慕 (lover) → allowed", () => {
    const s = makeState(owner({ lover: true }));
    expect(bedroomPermission(s, s.charas[1]!)).toBe(true);
  });
  it("ブチギレ → refused", () => {
    const s = makeState(owner({ rage: true, lover: true }));
    expect(bedroomPermission(s, s.charas[1]!)).toBe(false); // rage overrides
  });
  it("fresh / low-affinity → refused (kicked)", () => {
    const s = makeState(owner());
    expect(bedroomPermission(s, s.charas[1]!)).toBe(false);
  });
});

describe("sneak-in — attemptSneakIn (@潜入房間)", () => {
  it("ブチギレ owner: bounced back, not entered", () => {
    const s = makeState(owner({ rage: true }));
    const r = attemptSneakIn(s, PRIVATE, "神社:走廊", () => 0, { rng: woke });
    expect(r.entered).toBe(false);
    expect(r.finalLocation).toBe("神社:走廊");
    expect(s.master.location).toBe("神社:走廊");
  });

  it("woke + 寝室許可 allowed (lover): let in", () => {
    const s = makeState(owner({ lover: true }));
    const r = attemptSneakIn(s, PRIVATE, "神社:走廊", () => 0, { rng: woke });
    expect(r.entered).toBe(true);
    expect(r.finalLocation).toBe(PRIVATE);
    expect(s.master.location).toBe(PRIVATE);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(0); // woke up
  });

  it("woke + 寝室許可 refused (fresh): kicked out", () => {
    const s = makeState(owner());
    const r = attemptSneakIn(s, PRIVATE, "神社:走廊", () => 0, { rng: woke });
    expect(r.entered).toBe(false);
    expect(r.finalLocation).toBe("神社:走廊");
  });

  it("did NOT wake: quiet sneak success + sets 夜這い 侵入成功 bit", () => {
    const s = makeState(owner());
    const r = attemptSneakIn(s, PRIVATE, "神社:走廊", () => 0, { rng: asleep });
    expect(r.entered).toBe(true);
    expect(r.finalLocation).toBe(PRIVATE);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(1); // still asleep
    expect((s.charas[1]!.state.CFLAG[CFLAG_ID.夜這い] ?? 0) & (1 << 8)).not.toBe(0);
  });

  it("睡眠姦経験 >= 300 short-circuits the wake roll (stays asleep, sneak success)", () => {
    const slot = owner();
    slot.state.EXP[EXP_ID.睡眠姦経験] = 300;
    const s = makeState(slot);
    const r = attemptSneakIn(s, PRIVATE, "神社:走廊", () => 0, { rng: woke });
    expect(r.entered).toBe(true);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
  });
});

describe("kuchiku-mark-rescue (2026-07-09)", () => {
  // kuchiku-mark-rescue (2026-07-09): "潜入書斎/觉 什么都没输出" pinned.
  it("with dialogueRouter: emits DIALOGUE_LINE for EVENT12 arm 2,1 (rage)", () => {
    const slot = owner({ rage: true });
    const s = makeState(slot);
    const router = {
      collect: () => [],
      resolveEventKojo: (_c: number, arm: number, _st: typeof s, _rng: Rng, args?: number[]) =>
        arm === 12 && args?.[0] === 2 && args?.[1] === 1
          ? [{ form: "PRINTFORMW" as const, text: "out", line: 1 }]
          : [],
      resolveSpEventKojo: () => [],
    };
    const r = attemptSneakIn(s, PRIVATE, "x", () => 0, { rng: woke, dialogueRouter: router });
    const lines = r.events.filter((e) => e.kind === "DIALOGUE_LINE");
    expect(lines.length).toBeGreaterThanOrEqual(1);
  });

  it("without dialogueRouter: NARRATION-only (silent kojo)", () => {
    const slot = owner({ rage: true });
    const s = makeState(slot);
    const r = attemptSneakIn(s, PRIVATE, "x", () => 0, { rng: woke });
    expect(r.events.some((e) => e.kind === "NARRATION")).toBe(true);
    expect(r.events.some((e) => e.kind === "DIALOGUE_LINE")).toBe(false);
  });
});
