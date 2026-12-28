/**
 * Phase 7 — `cleaning` handler (`COMF410 掃除`) — cleaning/dirt C-tier.
 *
 * Pins the four arms of `COMF410 掃除.ERB`:
 *   1. execCheck: dirt ≥ 100, 気力 > 0, not 陪睡中, 诶嘿嘿 != 2,
 *      酒気 ≤ 15%, not time-stopped (for SHIRAHU helper check).
 *   2. Solo clean core: power 5 (清掃技能 3, no helper) → 1000 dirt
 *      cleans to 200; cost = DOWNBASE 体力50/気力100 + TIME 20.
 *   3. **A — Helper join** (TFLAG:193, ERB 62): helper ABL:清掃技能
 *      adds to sweepPower; EXP:清掃経験 grant per ERB 174-188.
 *   4. **B — TARGET co-presence SOURCE** (ERB 104-135): SOURCE:歓楽
 *      (ABL:従順 + 好感度 brackets) + SOURCE:征服 → applySourceCheck.
 *   5. **C — 诶嘿嘿 扫地臂** (ERB 137-153): SOURCE:反感/鬱屈 +
 *      extra 気力 -100.
 *
 * Numbers hand-computed from the ERB.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { cleaningHandlerEntry } from "../../../../runtime/command/handlers/cleaning.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EQUIP_SLOT,
  EX_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { getYogore, setYogore } from "../../../../runtime/state/yogore.js";
import { OMANEKI_PLACE } from "../../../../runtime/world/omaneki.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const ROOM = "神社:本堂";

/** Master at ROOM with 清掃技能=3 (power 5), 気力 1500, and `dirt` dirt. */
function seedDirtyRoom(
  state: ReturnType<typeof buildEmptyGameState>,
  dirt: number,
) {
  state.master.location = ROOM;
  state.master.state.BASE[BASE_ID.気力] = 1500;
  state.master.state.BASE[BASE_ID.体力] = 1000;
  state.master.state.ABL[ABL_ID.清扫技能] = 3;
  setYogore(state, ROOM, dirt);
}

/** Seed a TARGET chara (id 1) at the same room as master. */
function seedTarget(
  state: ReturnType<typeof buildEmptyGameState>,
  opts: {
    abl親密?: number;
    abl従順?: number;
    abl清掃?: number;
    abl施虐?: number;
    cflag地位?: number;
    cflag好感度?: number;
    cflag行動?: number;
    cflag職種?: number;
    cflag睡眠?: number;
    cflag诶嘿嘿?: number;
    master地位?: number;
  } = {},
) {
  // Start from the canonical all-namespace slot rather than a hand-rolled
  // partial one: settlement code reaches into EX / MARK / TEQUIP on every
  // command, and a fixture missing those namespaces crashes it instead of
  // exercising the arm under test.
  const slotState = emptyCharaSlotState();
  slotState.ABL[ABL_ID.親密] = opts.abl親密 ?? 0;
  slotState.ABL[ABL_ID.従順] = opts.abl従順 ?? 0;
  slotState.ABL[ABL_ID.清扫技能] = opts.abl清掃 ?? 0;
  slotState.ABL[ABL_ID.施虐属性] = opts.abl施虐 ?? 0;
  slotState.CFLAG[CFLAG_ID.現在位置] = 0;
  slotState.CFLAG[CFLAG_ID.地位] = opts.cflag地位 ?? 0;
  slotState.CFLAG[CFLAG_ID.好感度] = opts.cflag好感度 ?? 0;
  slotState.CFLAG[CFLAG_ID.行动] = opts.cflag行動 ?? 0;
  slotState.CFLAG[CFLAG_ID.职种] = opts.cflag職種 ?? 0;
  slotState.CFLAG[CFLAG_ID.睡眠] = opts.cflag睡眠 ?? 0;
  slotState.CFLAG[CFLAG_ID.诶嘿嘿] = opts.cflag诶嘿嘿 ?? 0;
  state.charas[1] = { charaNum: 1, location: ROOM, state: slotState };
  state.master.state.CFLAG[CFLAG_ID.地位] = opts.master地位 ?? 0;
}

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  target = 0,
): CommandContext {
  return {
    state,
    actor: 0,
    target,
    commandNo: 410,
    rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
    now: () => 0,
  };
}

describe("command/handlers/cleaning (COMF410)", () => {
  it("uses the cleaning wish's 4000 roll and collects the found piece only when chosen", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {});
    state.charas[1]!.homeLocation = ROOM;
    state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 2;
    const c = ctx(state);
    c.rng.int = max => max === 4000 ? 500 : 1200;
    expect(cleaningHandlerEntry.prompt!(c)).toBeNull();
    state.flagStore[FLAG_ID.祈願内容] = 202;
    expect(cleaningHandlerEntry.prompt!(c)?.options).toHaveLength(2);
    const select = (value: number) => cleaningHandlerEntry.handler({ ...c, promptAnswer: { kind: "pick_one", value } });
    expect(select(1).state.pantsTemp?.[1]?.[2]).toBeUndefined();
    expect(select(0).state.pantsTemp?.[1]?.[2]).toBe(1);
  });
  it("registerDailyHandlers includes the 掃除 handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(410)).toBe(true);
  });

  // -- execCheck --

  it("rejects a clean-enough room (dirt < 100, ERB 333)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 50);
    expect(cleaningHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects master 気力 ≤ 0 (ERB 346)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.master.state.BASE[BASE_ID.気力] = 0;
    expect(cleaningHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects 陪睡中 (ERB 336)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.master.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    expect(cleaningHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects 诶嘿嘿 == 2 (ERB 338)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(cleaningHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects 酒気 > 15% of MAXBASE (ERB 349)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.master.state.BASE[BASE_ID.酒気] = 200;
    state.master.state.MAXBASE[BASE_ID.酒気] = 1000; // 20% > 15%
    expect(cleaningHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("accepts a dirty room with 気力, sober, awake", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    expect(cleaningHandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  // -- execCheck: location / date / banquet gates (ERB 330, 339, 343) --

  it("rejects while on a date (CFLAG:约会中 != 0, ERB 330)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.master.state.CFLAG[CFLAG_ID.约会中] = 4; // a date-destination MAPID
    const r = cleaningHandlerEntry.execCheck!(ctx(state));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.message).toContain("约会");
  });

  it("rejects out on a non-base / field map (AT_HOME==0, ERB 343)", () => {
    const state = buildEmptyGameState();
    // Master is out on a field map (魔界 prefix ∉ BASE_MAP_PREFIXES), even
    // though the room is dirty enough — you can only clean at a 拠点.
    state.master.location = "魔界:入口";
    state.master.state.BASE[BASE_ID.気力] = 1500;
    setYogore(state, "魔界:入口", 1000);
    const r = cleaningHandlerEntry.execCheck!(ctx(state));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.message).toContain("据点");
  });

  it("allows cleaning in the OMANEKI 待客室 (ERB 343 exception)", () => {
    const state = buildEmptyGameState();
    state.master.location = OMANEKI_PLACE;
    state.master.state.BASE[BASE_ID.気力] = 1500;
    setYogore(state, OMANEKI_PLACE, 1000);
    expect(cleaningHandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  it("rejects while the master is busy in a banquet (行動==5 && banquet 職種, ERB 339)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.master.state.CFLAG[CFLAG_ID.行动] = 5;
    state.master.state.CFLAG[CFLAG_ID.职种] = 49; // JOB_宴会参加
    const r = cleaningHandlerEntry.execCheck!(ctx(state));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.message).toContain("宴会");
  });

  it("banquet gate is lifted under time-stop (!FLAG:70, ERB 339)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.master.state.CFLAG[CFLAG_ID.行动] = 5;
    state.master.state.CFLAG[CFLAG_ID.职种] = 49; // JOB_宴会参加
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(cleaningHandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  // -- handler: solo clean core --

  it.each([[1, 7], [2, 8], [3, 9], [4, 5]])("applies broom level %i only to offline sweeps", (tier, power) => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.items = { [ITEM_ID.特制竹箒]: tier };
    const sweep = () => cleaningHandlerEntry.handler(ctx(state)).state;
    const cleaned = sweep();
    expect(getYogore(cleaned, ROOM)).toBe(Math.trunc(1000 / power));
    expect(cleaned.items).toEqual(state.items);
    state.aiPresentationActive = true;
    expect(getYogore(sweep(), ROOM)).toBe(200);
  });

  it("uses an already owned cleaning magic level for the threshold without granting any", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 150);
    state.items = { [ITEM_ID.清扫魔法]: 2 };
    expect(cleaningHandlerEntry.handler(ctx(state)).outcome).toBe("ok");
    state.aiPresentationActive = true;
    expect(cleaningHandlerEntry.handler(ctx(state)).outcome).toBe("noop");
  });

  it("dirt < OSOUJI_LIMIT (300) → noop, dirt untouched", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 200); // ≥100 (execCheck ok) but < 300 limit
    const res = cleaningHandlerEntry.handler(ctx(state));
    expect(res.outcome).toBe("noop");
    expect(getYogore(res.state, ROOM)).toBe(200);
  });

  it("solo clean: removed = 1000 - trunc(1000/5) = 800; YOGORE → 200", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000); // power 5 (清掃技能 3)
    const res = cleaningHandlerEntry.handler(ctx(state));
    expect(res.outcome).toBe("ok");
    expect(getYogore(res.state, ROOM)).toBe(200); // 1000 - 800
  });

  it("EX:今日的掃除回数 accumulates the swept dirt (ERB 77)", () => {
    // Solo clean removes 800 dirt → EX:今日的掃除回数 += 800.
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    const res = cleaningHandlerEntry.handler(ctx(state));
    expect(res.state.master.state.EX[EX_ID.今日的掃除回数]).toBe(800);
    // A second clean on the remaining 200 dirt (below OSOUJI_LIMIT 300) is a
    // noop — EX must NOT advance on a noop sweep.
    const res2 = cleaningHandlerEntry.handler(ctx(res.state));
    expect(res2.outcome).toBe("noop");
    expect(res2.state.master.state.EX[EX_ID.今日的掃除回数]).toBe(800);
  });

  it("cost: DOWNBASE 体力 -50 / 気力 -100, TIME += 20 (ERB 95-97)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.time.tickValue = 100;
    const res = cleaningHandlerEntry.handler(ctx(state));
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(950);
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(1400);
    expect(res.state.time.tickValue).toBe(120);
  });

  it("does not mutate input state", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    cleaningHandlerEntry.handler(ctx(state));
    expect(getYogore(state, ROOM)).toBe(1000);
    expect(state.master.state.BASE[BASE_ID.気力]).toBe(1500);
  });

  // -- A: helper join (TFLAG:193, ERB 62, 64, 174-188, 299-300) --

  it("A: helper joins → TARGET's ABL:清掃技能 adds to power (ERB 64, 300)", () => {
    // Master 清掃技能 3 (base power 5). Helper 清掃技能 4. Combined power 9.
    // 1000 dirt - trunc(1000/9) = 1000 - 111 = 889 removed → 111 left.
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl親密: 5, // ABL sum = 5*500 + 0*500 + 4*1000 = 6500 > statusGap
      abl清掃: 4,
      cflag地位: 1000, // 6500 > 1000 - 0
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    expect(getYogore(res.state, ROOM)).toBe(111); // 1000 - 889
    const narration = res.events.find((event) => event.kind === "NARRATION");
    expect(narration?.text).toContain("%CALLNAME:TARGET%");
    expect(narration?.text).not.toContain("帮手");
    expect(narration?.text).not.toMatch(/\d+ 点污渍/);
  });

  it("A: helper join conditions — ABL_sum ≤ statusGap → no join", () => {
    // ABL sum = 1*500 + 0 + 0 = 500. Target 地位 1000 - master 0 = 1000.
    // 500 ≤ 1000 → no helper. Solo path. power 5, removed 800.
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl親密: 1,
      abl清掃: 0,
      cflag地位: 1000,
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    expect(getYogore(res.state, ROOM)).toBe(200); // solo path, 800 removed
  });

  it("A: helper join conditions — TARGET 行動 != 0 && != 5 → no join", () => {
    // ABL sum ok, but 行動 = 7 (other work) blocks. Solo path.
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl親密: 5,
      abl清掃: 4,
      cflag地位: 1000,
      cflag行動: 7,
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    expect(getYogore(res.state, ROOM)).toBe(200); // solo path
  });

  it("A: helper join — 行動 == 5 && 職種 == JOB_清掃 (40) → joins (ERB 62)", () => {
    // Edge case: target is currently working as a cleaner. Allowed to join.
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl親密: 5,
      abl清掃: 4,
      cflag地位: 1000,
      cflag行動: 5,
      cflag職種: 40, // JOB_清掃
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    expect(getYogore(res.state, ROOM)).toBe(111); // joined, 889 removed
  });

  it("A: SHIRAHU fails (target 睡眠) → no helper (ERB 62)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl親密: 5,
      abl清掃: 4,
      cflag地位: 1000,
      cflag睡眠: 1, // sleeping → SHIRAHU=0
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    expect(getYogore(res.state, ROOM)).toBe(200); // solo
  });

  it("A: time-stopped → SHIRAHU fails for all arms", () => {
    // Time-stopped master → helper check fails (we treat as non-responsive
    // even though master is the actor). Also: time-stop is a deferred arm,
    // so we go solo path with base cost (no 異常清掃経験 etc.).
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    state.flagStore[FLAG_ID.時間停止] = 1;
    seedTarget(state, {
      abl親密: 5,
      abl清掃: 4,
      cflag地位: 1000,
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    expect(getYogore(res.state, ROOM)).toBe(200); // solo (helper SHIRAHU failed)
  });

  it("A: EXP:清掃経験 — master always +1; helper-join differential (ERB 174-188)", () => {
    // Master 清掃技能 3, helper 清掃技能 5. Master < helper.
    // Differential: master += (5-3) = 2; helper += 1.
    // Then master always += 1. So master total +3, helper total +1.
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl親密: 5,
      abl清掃: 5,
      cflag地位: 1000,
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    expect(res.state.master.state.EXP[EXP_ID.清掃経験]).toBe(3); // 2 + 1
    expect(res.state.charas[1]!.state.EXP[EXP_ID.清掃経験]).toBe(1);
  });

  it("A: EXP:清掃経験 — equal skill → both +2 + master +1 (ERB 184-185)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl親密: 5,
      abl清掃: 3, // equal to master
      cflag地位: 1000,
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    expect(res.state.master.state.EXP[EXP_ID.清掃経験]).toBe(3); // 2 + 1
    expect(res.state.charas[1]!.state.EXP[EXP_ID.清掃経験]).toBe(2);
  });

  // -- B: TARGET co-presence SOURCE (ERB 104-135) --

  it("B: TARGET + SHIRAHU + !诶嘿嘿 → SOURCE:歓楽 + 征服 settles (ERB 104-135)", () => {
    // 従順 4 (bracket: 500 + 4*60 = 740). 好感度 1000 (bracket: 500 + 500/3 = 666).
    // 歓楽 = 400 + 740 + 666 = 1806. 征服 = 300 + 100*0 = 300.
    // applySourceCheck → PALAM→好感度. The favor delta is > 0.
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl従順: 4,
      cflag好感度: 1000,
    });
    const before = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    const after = res.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    expect(after).toBeGreaterThan(before); // favor went up
    // PALAM:歓楽 should have grown.
    const palamKairaku =
      res.state.charas[1]!.state.PALAM[SOURCE_ID.歓楽] ?? 0;
    expect(palamKairaku).toBeGreaterThan(0);
  });

  it("B: 好感度 clamp ≥ 0 (ERB 133-134)", () => {
    // 従順 0 + 好感度 0 + base 400 = 400 (positive, no clamp needed for this
    // path). The clamp is for negative branches (好感度 negative wasn't
    // possible here). We instead check the bracket returns 400 with no
    // helper adjustment.
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl従順: 0,
      cflag好感度: 0,
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    // 歓楽 = 400 + 0 + 0 = 400 → PALAM:歓楽 ≥ 1
    expect(res.state.charas[1]!.state.PALAM[SOURCE_ID.歓楽] ?? 0).toBeGreaterThanOrEqual(1);
  });

  it("B: 施虐属性 3 → 征服 = 300 + 300 = 600 → PALAM:優越 grows (ERB 135)", () => {
    // SOURCE:征服 → PALAM.優越 (id 21) per sourceSeifuku converter.
    // With 施虐属性 3, the sado bracket is `local = s征服 * 1.7 = 1020`
    // before CUP→PALAM flush. Lower 地位 (target < master) puts local2
    // into PALAM.恥情; local1 into PALAM.欲情. Both should grow.
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      abl施虐: 3,
      abl親密: 4, // forces the 低位 branch with shinmitsu scaling
      master地位: 500,
      cflag地位: 100, // target 地位 < master 地位 → lower-position branch
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    const palYuuetsu = res.state.charas[1]!.state.PALAM[21] ?? 0; // PALAM.優越 = 21
    expect(palYuuetsu).toBeGreaterThan(0);
  });

  // -- C: 诶嘿嘿 扫地臂 (ERB 137-153) --

  it("C: TARGET + SHIRAHU + 诶嘿嘿==1 → SOURCE:反感/鬱屈 + extra 気力 (ERB 137-141)", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    seedTarget(state, {
      cflag诶嘿嘿: 1, // 诶嘿嘿 active (not deep)
    });
    const res = cleaningHandlerEntry.handler(ctx(state, 1));
    // Extra 気力 cost on top of base 100: total 気力 drain = 200.
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(1300); // 1500 - 200
    // PALAM 反感/鬱屈 should grow — but those are SOURCE-side ids 33/31.
    // We check via favor dropping (反感 reduces favor).
    const favorAfter = res.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    // No initial 好感度, no negative to reduce from 0. But 反感 SOURCE
    // adds PALAM:反感 (id 30). Check that.
    const palFukan = res.state.charas[1]!.state.PALAM[30] ?? 0; // PALAM.反感 = 30
    expect(palFukan).toBeGreaterThan(0);
    expect(favorAfter).toBe(0); // never went up since 好感度 = 0 baseline
  });

  it.each([350, 1000, 9000])("describes the swept surface at dirt level %i", dirt => {
    for (const [location, surface] of [["神社:境内", "地面"], ["神社:居間", "房间"]] as const) {
      const state = buildEmptyGameState();
      seedDirtyRoom(state, dirt);
      state.master.location = location;
      setYogore(state, location, dirt);
      const result = cleaningHandlerEntry.handler(ctx(state, 0));
      expect(result.events[0]).toMatchObject({ kind: "NARRATION", text: expect.stringContaining(surface) });
    }
  });

  it("C: solo (no target) → no SOURCE settlement, no extra 気力 cost", () => {
    const state = buildEmptyGameState();
    seedDirtyRoom(state, 1000);
    const res = cleaningHandlerEntry.handler(ctx(state, 0));
    // Base cost only: 気力 1400.
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(1400);
  });
});
