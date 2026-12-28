/**
 * Phase 7 (P3) — `gathering` handler (`COMF445 採集する`) — C-tier.
 *
 * Pins the handler wrapper around `gathering.ts`:
 *   - execCheck (`@COM_ABLE445`, ERB 317-344): spot, !睡眠, !诶嘿嘿,
 *     気力 ≥ 650, 体力 ≥ 680.
 *   - grant via GET_ITEM (999 cap) — `addItem`.
 *   - cost: TIME += 60, DOWNBASE 体力 = 180-(戦闘能力*15), 気力 = 150
 *     (ERB 188, 201-202).
 *   - EXP: 採集経験 +1 (found) / +3 (nothing, =1+2) (ERB 142-144);
 *     学習経験 +1 when 教養 ≤ 2 (ERB 151-152).
 *
 * The gather mechanics themselves are pinned in `state/gathering.test.ts`;
 * these tests cover the handler wiring (exec gates, cost, EXP, grant,
 * input-immutability). Numbers hand-computed from the ERB.
 */

import { describe, it, expect, afterEach } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { gatheringHandlerEntry } from "../../../../runtime/command/handlers/gathering.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { itemCount } from "../../../../runtime/state/items.js";
import { setItemExplanations } from "../../../../runtime/state/item-explanation.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const SPOT = "鎮守之森";

/** rng whose `int(n)` always returns 0 (pattern 0, start 600, qty roll 0). */
const zeroRng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

/** rng that replays a fixed `int()` sequence. */
function seqRng(values: number[]) {
  let i = 0;
  return {
    next: () => 0,
    int: () => values[Math.min(i++, values.length - 1)] ?? 0,
    pick: <T,>(a: readonly T[]) => a[0]!,
  };
}

/**
 * Master at SPOT with the given stats and ample 体力/気力 (passes execCheck).
 * Default 採集Lv=2/教養=3 → power 45 (finds price-100 items); 战斗能力=0.
 */
function seedState(opts: {
  lv?: number;
  kyo?: number;
  battle?: number;
  気力?: number;
  体力?: number;
  loc?: string;
} = {}) {
  const s = buildEmptyGameState();
  s.master.location = opts.loc ?? SPOT;
  s.master.state.BASE[BASE_ID.気力] = opts.気力 ?? 1000;
  s.master.state.BASE[BASE_ID.体力] = opts.体力 ?? 1000;
  s.master.state.ABL[ABL_ID.教養] = opts.kyo ?? 3;
  s.master.state.ABL[ABL_ID.战斗能力] = opts.battle ?? 0;
  s.master.state.TALENT[TALENT_ID.採集Lv] = opts.lv ?? 2;
  return s;
}

function ctx(state: ReturnType<typeof buildEmptyGameState>, rng = zeroRng): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 445, rng, now: () => 0 };
}

describe("command/handlers/gathering (COMF445)", () => {
  // The 说明文 table is module-level injected state; reset it so a test that
  // seeds one cannot change the result card of a later test.
  afterEach(() => setItemExplanations(null));

  it("registerDailyHandlers includes the 採集 handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(445)).toBe(true);
  });

  // -- execCheck (@COM_ABLE445) --

  it("rejects a non-gathering location (ERB 326)", () => {
    const s = seedState({ loc: "神社:居間" });
    expect(gatheringHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects sleeping (ERB 332)", () => {
    const s = seedState();
    s.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(gatheringHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects 诶嘿嘿 (ERB 334)", () => {
    const s = seedState();
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(gatheringHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects 気力 < 650 (ERB 337)", () => {
    const s = seedState({ 気力: 649, 体力: 1000 });
    expect(gatheringHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects 体力 < 680 (ERB 337)", () => {
    const s = seedState({ 気力: 1000, 体力: 679 });
    expect(gatheringHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("accepts a valid gatherer at 鎮守之森 (気力 650, 体力 680)", () => {
    const s = seedState({ 気力: 650, 体力: 680 });
    expect(gatheringHandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
  });

  // -- handler: grant + cost + EXP (found) --

  it("finds 普通菌菇(600) qty 1 with zeroRng and grants it", () => {
    // power 45 (Lv2/教養3): SQRT(1100)=33 ≤45 → 600 chosen. zeroRng qty
    // roll int(6)=0 → tier1 QTY max(0-1,1)=1.
    const s = seedState(); // 教養 3 (>2 → no 学習経験)
    const res = gatheringHandlerEntry.handler(ctx(s));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 600)).toBe(1);
  });

  it("cost: TIME +60, 体力 -(180-battle*15), 気力 -150 (ERB 188,201-202)", () => {
    const s = seedState({ battle: 4 }); // 180 - 4*15 = 120
    s.time.tickValue = 100;
    const res = gatheringHandlerEntry.handler(ctx(s));
    expect(res.state.time.tickValue).toBe(160); // +60
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(1000 - 120); // 880
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(1000 - 150); // 850
  });

  it("EXP: 採集経験 +1 on a find; no 学習経験 when 教養 > 2 (ERB 142,151)", () => {
    const s = seedState({ kyo: 3 });
    const res = gatheringHandlerEntry.handler(ctx(s));
    expect(res.state.master.state.EXP[EXP_ID.採集経験]).toBe(1);
    expect(res.state.master.state.EXP[EXP_ID.学習経験] ?? 0).toBe(0);
  });

  // -- handler: nothing-found EXP --

  it("nothing found (power 10): EXP 採集経験 +3 (1+2), 学習経験 +1 (教養≤2)", () => {
    // Lv0/教養0 → power 10 < 31 (cheapest threshold) → 4 draws all miss.
    const s = seedState({ lv: 0, kyo: 0 });
    const res = gatheringHandlerEntry.handler(ctx(s));
    expect(res.outcome).toBe("ok");
    const event = res.events[0];
    expect(event?.kind).toBe("NARRATION");
    expect(event && event.kind === "NARRATION" ? event.text : "").toContain("采集能力还不足");
    expect(event && event.kind === "NARRATION" ? event.text : "").toContain("采集经验增加了");
    expect(itemCount(res.state, 600)).toBe(0); // nothing granted
    expect(res.state.master.state.EXP[EXP_ID.採集経験]).toBe(3); // 1 + 2
    expect(res.state.master.state.EXP[EXP_ID.学習経験]).toBe(1); // 教養 0 ≤ 2
  });

  // -- handler: 999 hold cap --

  it("grant caps at 999 (addItem LIMIT(cur+mod,0,999), Misc.ERB:520)", () => {
    // QoL weighted draw chooses 600, then rolls more than one.
    const s = seedState();
    s.items = { 600: 998 };
    const res = gatheringHandlerEntry.handler(ctx(s, seqRng([0, 5])));
    expect(itemCount(res.state, 600)).toBe(999);
  });

  // -- handler: result card (@MESSAGE_COM445) --

  it("find prints the green count-delta line (旧→新), then the 说明文", () => {
    setItemExplanations({ byId: { "600": { id: 600, text: "看起来可以食用的蘑菇" } } });
    const s = seedState();
    s.items = { 600: 12 };
    const res = gatheringHandlerEntry.handler(ctx(s)); // qty 1 → 12→13
    const lines = res.events.filter((e) => e.kind === "NARRATION");
    expect(lines).toHaveLength(2);
    // EVENT_MESSAGE_COM400.ERB:1169-1170 — name, count, unit, then （旧→新）.
    expect(lines[0]!.kind === "NARRATION" ? lines[0]!.text : "").toBe(
      "普通的菌菇共 1 个找到了！（12→13）",
    );
    // SETCOLOR 0x00FF00 → the auspicious tone on the gather surface.
    expect(lines[0]!.kind === "NARRATION" ? lines[0]!.surface : "").toBe("gather");
    expect(lines[0]!.kind === "NARRATION" ? lines[0]!.tone : "").toBe("auspicious");
    // ERB 1174 — CALL ITEM_DESCRIPTION as a separate line (the DRAWLINE beat).
    expect(lines[1]!.kind === "NARRATION" ? lines[1]!.text : "").toBe(
      "普通的菌菇：看起来可以食用的蘑菇",
    );
  });

  it("uses 只 for 青蛙 (706) and 个 otherwise (ERB GROUPMATCH ternary)", () => {
    setItemExplanations(null);
    const s = seedState();
    const res = gatheringHandlerEntry.handler(ctx(s));
    // 600 普通的菌菇 is not 706 → 个.
    expect(res.events[0]!.kind === "NARRATION" ? res.events[0]!.text : "").toContain(" 1 个");
  });

  it("omits the 说明文 line when the item has no authored explanation", () => {
    // Upstream would print "薬草:??????"; the modern card drops the line.
    setItemExplanations({ byId: {} });
    const s = seedState();
    const res = gatheringHandlerEntry.handler(ctx(s));
    expect(res.events.filter((e) => e.kind === "NARRATION")).toHaveLength(1);
  });

  it("the 说明文 follows the conditional arm for a state-gated item", () => {
    setItemExplanations({
      byId: {
        "600": {
          id: 600,
          text: "learned text",
          conditionalText: "mystery text",
          condition: { kind: "education-at-least", threshold: 99 },
        },
      },
    });
    const s = seedState({ kyo: 3 }); // 3 < 99 → default (non-conditional) arm
    const res = gatheringHandlerEntry.handler(ctx(s));
    expect(res.events[1]!.kind === "NARRATION" ? res.events[1]!.text : "").toBe(
      "普通的菌菇：learned text",
    );
  });

  // -- purity --

  it("does not mutate input state", () => {
    const s = seedState();
    s.time.tickValue = 100;
    const snap = JSON.stringify(s);
    gatheringHandlerEntry.handler(ctx(s));
    expect(JSON.stringify(s)).toBe(snap);
  });
});
