/**
 * CLOTHES P1-b — USERCOM 820 脱衣服 + 821 偷胖次 handler tests.
 *
 * Pins:
 *   - 820 execCheck: requires CFLAG:诶嘿嘿==2, TARGET present, master not naked
 *   - 820 B3 picker: [0]全部脱掉 [1]着衣PLAY (if canHalfStrip) [2]只穿内衣
 *   - 820 handler: strips both TARGET and MASTER per picked mode
 *   - 821 execCheck: 诶嘿嘿==2, TARGET has panties (EQUIP[下半身内衣２] != 0)
 *   - 821 handler: pantyGet collect + CFLAG:没穿内裤=1
 */

import { describe, it, expect } from "vitest";
import { type CommandContext, type PromptAnswer } from "../../../../runtime/command/types.js";
import {
  undress820HandlerEntry,
  undress821HandlerEntry,
} from "../../../../runtime/command/handlers/undress.js";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  CFLAG_ID,
  EQUIP_SLOT,
  FLAG_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { charaStatsToSlotState } from "../../../../runtime/state/load-chara.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { setEquip, recomputeExposure } from "../../../../runtime/state/clothing-write.js";
import { getPantsTemp } from "../../../../runtime/state/panty-collection.js";
import { ITEM_ID, itemCount } from "../../../../runtime/state/items.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  commandNo: number,
  target = 1,
  promptAnswer?: PromptAnswer,
): CommandContext {
  return { state, actor: 0, target, commandNo, rng, now: () => 0, promptAnswer };
}

/** Build a game state with master + target (chara 1=霊夢) in same location,
 *  both in H-mode (诶嘿嘿==2), both with seeded clothes. */
function buildHModeState() {
  const state = buildEmptyGameState();
  // Set master location and H-mode flag
  state.master.location = "神社:居間";
  state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
  state.master.state.CFLAG[CFLAG_ID.恶作剧] = 0;
  // Seed master clothes via 灵夢's outfit for test simplicity
  setEquip(state.master, "上身衣服１", 1);
  setEquip(state.master, "上身衣服２", 1);
  setEquip(state.master, "上半身内衣１", 1);
  setEquip(state.master, "下半身内衣１", 1);
  setEquip(state.master, "下半身内衣２", 1);
  setEquip(state.master, "裙子", 1);
  recomputeExposure(state.master);

  // Seed target (霊夢) with real clothes
  const targetState = charaStatsToSlotState({
    id: 1,
    name: "霊夢",
    callName: "霊夢",
    BASE: {},
    ABL: {},
    TALENT: {},
    CFLAG: {},
    EXP: {},
  });
  state.charas[1] = {
    charaNum: 1,
    callName: "霊夢",
    location: "神社:居間",
    state: targetState,
  };
  // Ensure H-mode flag on target too
  state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;

  return state;
}

describe("command/handlers/undress registration", () => {
  it("registerDailyHandlers registers 820 / 821", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(820)).toBe(true);
    expect(cat.has(821)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// USERCOM 820 — 脱衣服 execCheck
// ---------------------------------------------------------------------------

describe("USERCOM 820 execCheck", () => {
  it("blocks when not in H-mode (诶嘿嘿 != 2)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:居間";
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    const result = undress820HandlerEntry.execCheck!(ctx(state, 820));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("诶嘿嘿");
  });

  it("blocks when master is already naked", () => {
    const state = buildHModeState();
    // Strip master completely
    state.master.state.EQUIP = {};
    state.master.state.TEQUIP = {};
    const result = undress820HandlerEntry.execCheck!(ctx(state, 820));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("已经什么也没穿了");
  });

  it("blocks when no TARGET at master's location", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:居間";
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    setEquip(state.master, "上身衣服１", 1);
    recomputeExposure(state.master);
    const result = undress820HandlerEntry.execCheck!(ctx(state, 820));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("对象");
  });

  it("blocks when in prank mode (恶作剧 != 0)", () => {
    const state = buildHModeState();
    state.master.state.CFLAG[CFLAG_ID.恶作剧] = 1;
    const result = undress820HandlerEntry.execCheck!(ctx(state, 820));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("恶作剧");
  });

  it("passes with H-mode, clothed master, and TARGET present", () => {
    const state = buildHModeState();
    const result = undress820HandlerEntry.execCheck!(ctx(state, 820));
    expect(result.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// USERCOM 820 — prompt (B3 picker)
// ---------------------------------------------------------------------------

describe("USERCOM 820 prompt", () => {
  it("always includes [0] 全部脱掉", () => {
    const state = buildHModeState();
    const spec = undress820HandlerEntry.prompt!(ctx(state, 820));
    expect(spec).not.toBeNull();
    expect(spec!.options.some((o) => o.id === "full")).toBe(true);
  });

  it("includes [1] 着衣PLAY when target can half-strip", () => {
    const state = buildHModeState();
    // 灵夢 has 上身衣服２ (はだけ可) + no 上身衣服１ (はだけ不可 cleared for test)
    // Actually 灵夢 has 上身衣服１=博麗的巫女服 which is はだけ不可 → canHalfStrip=false
    // Let's adjust: clear 上身衣服１, set 上身衣服２ for the test
    const t = state.charas[1]!;
    setEquip(t, "上身衣服１", 0);
    setEquip(t, "上身衣服２", 1);
    recomputeExposure(t);
    const spec = undress820HandlerEntry.prompt!(ctx(state, 820));
    expect(spec).not.toBeNull();
    const halfOpt = spec!.options.find((o) => o.id === "half");
    expect(halfOpt).toBeDefined();
  });

  it("omits [1] 着衣PLAY when target cannot half-strip", () => {
    const state = buildHModeState();
    // 灵夢 has 上身衣服１=1 → canHalfStrip=false
    const spec = undress820HandlerEntry.prompt!(ctx(state, 820));
    expect(spec).not.toBeNull();
    expect(spec!.options.some((o) => o.id === "half")).toBe(false);
  });

  it("includes [2] 只穿内衣 when target has underwear", () => {
    const state = buildHModeState();
    const spec = undress820HandlerEntry.prompt!(ctx(state, 820));
    expect(spec).not.toBeNull();
    expect(spec!.options.some((o) => o.id === "underwear")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// USERCOM 820 — handler (stripping actions)
// ---------------------------------------------------------------------------

describe("USERCOM 820 handler — 全部脱掉 (full)", () => {
  it("strips master fully: top + bottom EQUIP zeroed", () => {
    const state = buildHModeState();
    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "full" }),
    );
    expect(result.outcome).toBe("ok");
    const m = result.state.master.state;
    // All body clothes should be zeroed
    expect(m.EQUIP[EQUIP_SLOT.上身衣服１] ?? 0).toBe(0);
    expect(m.EQUIP[EQUIP_SLOT.裙子] ?? 0).toBe(0);
    expect(m.EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0).toBe(0);
    // TEQUIP should reflect naked state
    expect(m.TEQUIP[TEQUIP_ID.上半身着衣状況] ?? 0).toBe(0);
    expect(m.TEQUIP[TEQUIP_ID.下半身着衣状況] ?? 0).toBe(0);
  });

  it("strips target fully: EQUIP zeroed", () => {
    const state = buildHModeState();
    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "full" }),
    );
    expect(result.outcome).toBe("ok");
    const t = result.state.charas[1]!.state;
    expect(t.EQUIP[EQUIP_SLOT.上身衣服１] ?? 0).toBe(0);
    expect(t.EQUIP[EQUIP_SLOT.裙子] ?? 0).toBe(0);
    expect(t.EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0).toBe(0);
  });

  it("sets TEQUIP:5 上衣脱衣完毕 on target", () => {
    const state = buildHModeState();
    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "full" }),
    );
    expect(result.state.charas[1]!.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(1);
  });

  it("advances time by 1 tick (RETURN 1)", () => {
    const state = buildHModeState();
    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "full" }),
    );
    expect(result.state.time.tickValue).toBeGreaterThan(state.time.tickValue);
  });

  it("does not mutate input state", () => {
    const state = buildHModeState();
    const preEquip = state.master.state.EQUIP[EQUIP_SLOT.上身衣服１];
    undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "full" }),
    );
    // Input unchanged
    expect(state.master.state.EQUIP[EQUIP_SLOT.上身衣服１]).toBe(preEquip);
  });
});

describe("USERCOM 820 handler — 着衣PLAY (half)", () => {
  it("half-strips target when canHalfStrip", () => {
    const state = buildHModeState();
    const t = state.charas[1]!;
    // Clear 上身衣服１ (はだけ不可), set 上身衣服２ (はだけ可) so canHalfStrip=true
    setEquip(t, "上身衣服１", 0);
    setEquip(t, "上身衣服２", 1);
    recomputeExposure(t);
    // Also adjust master similarly
    setEquip(state.master, "上身衣服１", 0);
    setEquip(state.master, "上身衣服２", 1);
    recomputeExposure(state.master);

    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "half" }),
    );
    expect(result.outcome).toBe("ok");
    // Target's 上半身内衣１ cleared (half-strip clears it)
    expect(result.state.charas[1]!.state.EQUIP[EQUIP_SLOT.上半身内衣１] ?? 0).toBe(0);
    // TEQUIP:3 上半身裸露状態 set
    expect(result.state.charas[1]!.state.TEQUIP[TEQUIP_ID.上半身裸露状態]).toBe(1);
  });
});

describe("USERCOM 820 handler — 只穿内衣 (underwear)", () => {
  it("strips outer layers from both master and target", () => {
    const state = buildHModeState();
    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "underwear" }),
    );
    expect(result.outcome).toBe("ok");
    // Target outer clothes zeroed
    const t = result.state.charas[1]!.state;
    expect(t.EQUIP[EQUIP_SLOT.上身衣服１] ?? 0).toBe(0);
    expect(t.EQUIP[EQUIP_SLOT.裙子] ?? 0).toBe(0);
  });
});

describe("USERCOM 820 handler — no answer / invalid", () => {
  it("returns noop when promptAnswer is missing", () => {
    const state = buildHModeState();
    const result = undress820HandlerEntry.handler(ctx(state, 820, 1));
    expect(result.outcome).toBe("noop");
  });

  it("returns noop when promptAnswer is invalid id", () => {
    const state = buildHModeState();
    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "nonexistent" }),
    );
    expect(result.outcome).toBe("noop");
  });
});

// ---------------------------------------------------------------------------
// EVENT_28 kojo dispatch
// ---------------------------------------------------------------------------

describe("USERCOM 820 EVENT_28 kojo dispatch", () => {
  it("emits DIALOGUE_LINE events when dialogueRouter is present", () => {
    const state = buildHModeState();
    const kojoLines = [{ text: "……！", form: "neutral" as const }];
    const router = {
      resolveEventKojo: () => kojoLines,
      collect: () => [],
      resolveSpEventKojo: () => [],
    };
    const c = {
      state, actor: 0, target: 1, commandNo: 820, rng, now: () => 0,
      promptAnswer: { kind: "pick_one" as const, value: "full" },
      dialogueRouter: router,
    };
    const result = undress820HandlerEntry.handler(c);
    expect(result.outcome).toBe("ok");
    const dialogueEvents = result.events.filter((e) => e.kind === "DIALOGUE_LINE");
    expect(dialogueEvents.length).toBeGreaterThanOrEqual(1);
    expect(dialogueEvents[0]!.text).toBe("……！");
  });

  it("does not crash when dialogueRouter is absent", () => {
    const state = buildHModeState();
    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "full" }),
    );
    expect(result.outcome).toBe("ok");
    const dialogueEvents = result.events.filter((e) => e.kind === "DIALOGUE_LINE");
    expect(dialogueEvents.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Slice 3: FLAG:脱衣選択 quick-mode
// ---------------------------------------------------------------------------

describe("USERCOM 820 FLAG:脱衣選択 quick-mode", () => {
  it("mode 1 (always full) skips picker and strips fully", () => {
    const state = buildHModeState();
    state.flagStore[FLAG_ID.脱衣選択] = 1;
    // No promptAnswer needed — handler should use quick-mode
    const result = undress820HandlerEntry.handler(ctx(state, 820, 1));
    expect(result.outcome).toBe("ok");
    const t = result.state.charas[1]!.state;
    expect(t.EQUIP[EQUIP_SLOT.上身衣服１] ?? 0).toBe(0);
    expect(t.EQUIP[EQUIP_SLOT.裙子] ?? 0).toBe(0);
  });

  it("mode 2 (always half) skips picker and half-strips", () => {
    const state = buildHModeState();
    state.flagStore[FLAG_ID.脱衣選択] = 2;
    // Configure target for half-strip (clear 上身衣服１, set 上身衣服２)
    const t = state.charas[1]!;
    setEquip(t, "上身衣服１", 0);
    setEquip(t, "上身衣服２", 1);
    recomputeExposure(t);
    setEquip(state.master, "上身衣服１", 0);
    setEquip(state.master, "上身衣服２", 1);
    recomputeExposure(state.master);

    const result = undress820HandlerEntry.handler(ctx(state, 820, 1));
    expect(result.outcome).toBe("ok");
    // Target's 上半身内衣１ cleared (half-strip)
    expect(result.state.charas[1]!.state.EQUIP[EQUIP_SLOT.上半身内衣１] ?? 0).toBe(0);
  });

  it("quick-mode opens the panty decision when the target is wearing panties", () => {
    const state = buildHModeState();
    state.flagStore[FLAG_ID.脱衣選択] = 1;
    const spec = undress820HandlerEntry.prompt!(ctx(state, 820));
    expect(spec?.options.map((o) => o.id)).toEqual(["panty-steal", "panty-drop"]);
  });

  it("prompt returns picker in normal mode (mode 0)", () => {
    const state = buildHModeState();
    state.flagStore[FLAG_ID.脱衣選択] = 0;
    const spec = undress820HandlerEntry.prompt!(ctx(state, 820));
    expect(spec).not.toBeNull();
    expect(spec!.kind).toBe("pick_one");
  });
});

// ---------------------------------------------------------------------------
// Slice 4: FLAG:胖次泥棒 panty negotiation
// ---------------------------------------------------------------------------

describe("USERCOM 820 panty negotiation (FLAG:胖次泥棒)", () => {
  it("mode 1 (auto confiscate) collects panties + sets CFLAG:206", () => {
    const state = buildHModeState();
    state.flagStore[FLAG_ID.胖次泥棒] = 1;
    // Seed catalog panties on target
    state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 5;

    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "full" }),
    );
    expect(result.outcome).toBe("ok");
    const t = result.state.charas[1]!.state;
    expect(t.EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0).toBe(0);
    // confiscation is theft, not a gift: CFLAG:291=1
    expect(t.CFLAG[CFLAG_ID.NO_PANTIES_TODAY]).toBe(1);
  });

  it("mode 2 (only remove) drops panties but does not collect", () => {
    const state = buildHModeState();
    state.flagStore[FLAG_ID.胖次泥棒] = 2;
    state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 5;

    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_one", value: "full" }),
    );
    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0).toBe(0);
    // CFLAG:206 is still set by pantyGet (it doesn't distinguish collect vs drop in P1)
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.NO_PANTIES_TODAY]).toBe(1);
  });

  it("no panty interaction when target has no panties", () => {
    const state = buildHModeState();
    state.flagStore[FLAG_ID.胖次泥棒] = 1;
    // Use chara with no 固有 underwear and no EQUIP panties
    delete state.charas[1];
    state.charas[999] = {
      charaNum: 999,
      callName: "test",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    state.charas[999]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.charas[999]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 0;

    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 999, { kind: "pick_one", value: "full" }),
    );
    expect(result.outcome).toBe("ok");
    // No panty interaction triggered — CFLAG:206 stays 0
    expect(result.state.charas[999]!.state.CFLAG[CFLAG_ID.NO_PANTIES_TODAY] ?? 0).toBe(0);
  });

  it("routes a stolen panty through the collection gap and consumes one away-from-home charge", () => {
    const state = buildHModeState();
    state.homeLocation = "home";
    state.master.location = "forest";
    state.charas[1]!.location = "forest";
    state.flagStore[FLAG_ID.胖次泥棒] = 1;
    state.flagStore[FLAG_ID.脱衣選択] = 1;
    state.items = { [ITEM_ID.收藏隙間]: 1 };
    state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 5;

    const result = undress820HandlerEntry.handler(
      ctx(state, 820, 1, { kind: "pick_sequence", values: ["full", "panty-steal", "panty-gap"] }),
    );

    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(1);
    expect(result.state.charas[1]!.state.CFLAG[105]).toBe(1);
    expect(getPantsTemp(result.state, 1, 5)).toBe(0);
    expect(itemCount(result.state, ITEM_ID.收藏隙間)).toBe(0);
    expect(result.events.some((event) => event.kind === "NARRATION" && event.text.includes("收藏隙间"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// USERCOM 821 — 偷胖次
// ---------------------------------------------------------------------------

describe("USERCOM 821 execCheck", () => {
  it("blocks when not in H-mode", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:居間";
    const result = undress821HandlerEntry.execCheck!(ctx(state, 821));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("诶嘿嘿");
  });

  it("blocks when target has no panties (no EQUIP + no 固有)", () => {
    const state = buildHModeState();
    // Override: remove chara 1, add a test chara with no panties and no outfit
    delete state.charas[1];
    state.charas[999] = {
      charaNum: 999,
      callName: "test",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    state.charas[999]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.charas[999]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 0;
    const result = undress821HandlerEntry.execCheck!(ctx(state, 821, 999));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("内裤");
  });

  it("passes when H-mode + target has panties", () => {
    const state = buildHModeState();
    const result = undress821HandlerEntry.execCheck!(ctx(state, 821));
    expect(result.ok).toBe(true);
  });
});

describe("USERCOM 821 handler", () => {
  it("uses the requested target when multiple NPCs share the room", () => {
    const state = buildHModeState();
    state.charas[2] = structuredClone(state.charas[1]!);
    state.charas[2]!.charaNum = 2;
    state.charas[2]!.callName = "second";
    state.charas[2]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 5;

    const result = undress821HandlerEntry.handler(ctx(state, 821, 2));
    expect(result.outcome).toBe("ok");
    expect(result.state.charas[2]!.state.CFLAG[CFLAG_ID.NO_PANTIES_TODAY]).toBe(1);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.NO_PANTIES_TODAY] ?? 0).toBe(0);
  });

  it("rejects a requested target who is no longer in the room", () => {
    const state = buildHModeState();
    state.charas[1]!.location = "神社:境内";
    const result = undress821HandlerEntry.execCheck!(ctx(state, 821, 1));
    expect(result.ok).toBe(false);
  });

  it("sets CFLAG:没穿内裤=1 on target (stolen) and returns ok", () => {
    const state = buildHModeState();
    // 灵夢 has 固有 underwear (lowerUnderwear=前缎带胖次), not in EQUIP.
    // pantyGet clears EQUIP[下半身内衣２] and sets CFLAG:206.

    const result = undress821HandlerEntry.handler(ctx(state, 821, 1));
    expect(result.outcome).toBe("ok");
    // EQUIP[下半身内衣２] may already be 0 (固有 underwear isn't in EQUIP)
    // but CFLAG:291 must be set to 1 (stolen, not gifted)
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.NO_PANTIES_TODAY]).toBe(1);
  });

  it("clears EQUIP[下半身内衣２] when target has catalog panties", () => {
    const state = buildHModeState();
    // Manually seed EQUIP[下半身内衣２] to simulate a chara with catalog panties
    state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 5;
    expect(state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２]).toBe(5);

    const result = undress821HandlerEntry.handler(ctx(state, 821, 1));
    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0).toBe(0);
  });

  it("advances time by 1 tick", () => {
    const state = buildHModeState();
    const result = undress821HandlerEntry.handler(ctx(state, 821, 1));
    expect(result.state.time.tickValue).toBeGreaterThan(state.time.tickValue);
  });

  it("does not mutate input state", () => {
    const state = buildHModeState();
    const prePanties = state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２];
    undress821HandlerEntry.handler(ctx(state, 821, 1));
    expect(state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２]).toBe(prePanties);
  });

  it("supports the original time-stop theft path outside H mode", () => {
    const state = buildHModeState();
    state.homeLocation = "home";
    state.master.location = "forest";
    state.charas[1]!.location = "forest";
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.items = { [ITEM_ID.收藏隙間]: 1 };
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 0;
    state.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 5;

    expect(undress821HandlerEntry.execCheck!(ctx(state, 821, 1)).ok).toBe(true);
    const result = undress821HandlerEntry.handler(
      ctx(state, 821, 1, { kind: "pick_sequence", values: ["panty-gap"] }),
    );
    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(1);
    expect(result.state.charas[1]!.state.CFLAG[105]).toBe(1);
    expect(getPantsTemp(result.state, 1, 5)).toBe(0);
    expect(itemCount(result.state, ITEM_ID.收藏隙間)).toBe(0);
  });
});
