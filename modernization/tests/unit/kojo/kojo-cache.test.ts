/**
 * Phase 6C — kojo-cache.test.ts.
 *
 * Tests KojoCache against the real kojo-index.json + eraTW ERB files.
 * Skipped if the index or project is missing (CI without eraTW subtree).
 */

import { describe, it, expect, beforeAll } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import { KojoCache } from "../../../runtime/kojo/kojo-cache.js";
import { readNodeKojoTextSync } from "../../../runtime/kojo/node-index.js";
import { resolveKojoNode, type KojoCommandIndex, type KojoLine } from "../../../runtime/kojo/index.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID, FLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { beginKojoExecutionFrame, setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { runFirstMeeting } from "../../../runtime/world/first-meeting.js";
import { resolveNewGameKojoUpdate } from "../../../runtime/kojo/new-game-update.js";
import type { Rng } from "../../../runtime/command/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const INDEX_PATH = path.resolve(here, "../../../out/kojo-index.json");
const PROJECT_ROOT = path.resolve(here, "../../../../eratw-sub-modding-main");
const hasIndex = existsSync(INDEX_PATH);
const hasProject = existsSync(PROJECT_ROOT);

/** Deterministic RNG. */
function stubRng(expectedInt = 0): Rng {
  return {
    next: () => 0.5,
    int: (max: number) => Math.min(expectedInt, Math.max(0, max - 1)),
    pick: <T>(arr: readonly T[]) => arr[0]!,
  };
}

function makeState(charaNum = 1, mut?: (s: GameState) => void): GameState {
  const s: GameState = {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: {
      [charaNum]: { charaNum, location: "神社:居間", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
  mut?.(s);
  return s;
}

const join = (lines: { text: string }[]): string => lines.map((l) => l.text).join("\n");

describe.skipIf(!hasIndex || !hasProject)("KojoCache (lazy index-backed)", () => {
  let cache: KojoCache;
  let callNames: Record<number, string> = {};

  beforeAll(async () => {
    const { default: idx } = await import(INDEX_PATH) as { default: KojoCommandIndex };
    const charasPath = path.resolve(here, "../../../../web/app/game/charas.bundle.json");
    callNames = Object.fromEntries(
      Object.entries(JSON.parse(readFileSync(charasPath, "utf8")) as Record<string, { callName?: string; name?: string }>)
        .flatMap(([key, value]) => {
          const name = value.callName ?? value.name;
          return name ? [[Number(key), name] as const] : [];
        }),
    );
    cache = new KojoCache(idx, PROJECT_ROOT, {
      readText: readNodeKojoTextSync,
      nameResolver: (charaNum) => charaNum === 0 ? "主人" : callNames[charaNum] ?? `角色${charaNum}`,
    });
  });

  // ── Basic resolution ──────────────────────────────────────────

  it("recognizes the blank COM416 scaffold without overriding real authored music or a disabled variant", () => {
    const s = makeState(1);
    expect(cache.collectInteractive(1, 416, s, stubRng(), []).status).toBe("not-authored");
    expect(cache.collectDetailed(1, 416, s, stubRng()).status).toBe("not-authored");
    s.disabledKojo = { 1: true };
    expect(cache.collectInteractive(1, 416, s, stubRng(), []).status).toBe("gated");
    const authored = makeState(11);
    authored.selectedKojoVariants = { 11: "1" };
    expect(cache.collectInteractive(11, 416, authored, stubRng(), []).lines.length).toBeGreaterThan(0);
    const kasen = makeState(43);
    kasen.selectedKojoVariants = { 43: "1" };
    expect(cache.collectInteractive(43, 416, kasen, stubRng(), []).lines.length).toBeGreaterThan(0);
    const conditional = makeState(16);
    conditional.selectedKojoVariants = { 16: "2" };
    expect(cache.collectInteractive(16, 416, conditional, stubRng(), []).status).toBe("gated");
    expect(cache.collectDetailed(16, 416, conditional, stubRng()).status).toBe("gated");
  });

  it("resolves 会話 (300) for 霊夢 (chara 1)", () => {
    const lines = cache.collect(1, 300, makeState(1), stubRng(0));
    expect(lines.length).toBeGreaterThan(0);
    // At game start (TALENT=0), the default/stranger arm fires
  });

  it("indexes and resolves a real personal DAILY_EVENT route", () => {
    const result = cache.resolveDailyKojoDetailed(60, 2, makeState(60), stubRng(0));
    expect(result.status, JSON.stringify(result)).not.toBe("not-authored");
    expect(result.status, JSON.stringify(result)).not.toBe("unsupported");
    expect(result.lines.length).toBeGreaterThan(0);
  });

  it("discovers and pauses K70's authored opening UPDATE_K", () => {
    const state = makeState(70);
    expect(cache.hasUpdateKojo(70, state)).toBe(true);
    const result = cache.resolveUpdateKojoInteractive(70, state, stubRng(0), []);
    expect(result.status).toBe("resolved");
    expect(result.pending).not.toBeNull();
  });

  it("filters active return-only UPDATE_K placeholders but keeps conditional repairs", () => {
    expect(cache.hasUpdateKojo(12, makeState(12))).toBe(false);
    expect(cache.hasUpdateKojo(128, makeState(128))).toBe(false);
    expect(cache.hasUpdateKojo(87, makeState(87))).toBe(true);
  });

  it("runs the real stateful cache through the new-game adapter without losing its receiver", () => {
    const result = resolveNewGameKojoUpdate(makeState(12), cache, 12);
    expect(result.status).toBe("gated");
  });

  it("keeps optional resource checks from rejecting K30 and K55 UPDATE_K", () => {
    for (const charaNum of [30, 55]) {
      const result = cache.resolveUpdateKojoInteractive(
        charaNum,
        makeState(charaNum),
        stubRng(0),
        [],
      );
      expect(result.status, JSON.stringify(result)).not.toBe("unsupported");
      expect(result.unsupportedPredicates).toEqual([]);
    }
  });

  it("accepts K65's hexadecimal authored color value", () => {
    const result = cache.resolveUpdateKojoInteractive(65, makeState(65), stubRng(0), []);
    expect(result.status, JSON.stringify(result)).toBe("resolved");
    expect(result.unsupportedEffects).toEqual([]);
  });

  it("returns [] for unknown chara when no event fallback exists", () => {
    // Command 99999 doesn't exist in event messages either
    const lines = cache.collect(999, 99999, makeState(1), stubRng(0));
    expect(lines).toEqual([]);
  });

  it("returns [] for unknown command on a known chara", () => {
    // Command 99999 doesn't exist in any kojo
    const lines = cache.collect(1, 99999, makeState(1), stubRng(0));
    expect(lines).toEqual([]);
  });

  // ── Caching ────────────────────────────────────────────────────

  it("caches parsed nodes (second call hits cache)", () => {
    const sizeBefore = cache.cacheSize();
    // First call — should miss cache and parse
    cache.collect(1, 301, makeState(1), stubRng(0));
    const sizeAfterMiss = cache.cacheSize();
    expect(sizeAfterMiss).toBeGreaterThan(sizeBefore);

    // Second call — should hit cache
    cache.collect(1, 301, makeState(1), stubRng(0));
    expect(cache.cacheSize()).toBe(sizeAfterMiss); // no new cache entries
  });

  it("same command for different charas → different cache entries", () => {
    cache.clearCache();
    // Use a command that BOTH charas have personal kojo for (not event fallback)
    cache.collect(1, 305, makeState(1), stubRng(0));
    const size1 = cache.cacheSize();
    cache.collect(2, 305, makeState(2), stubRng(0));
    expect(cache.cacheSize()).toBeGreaterThan(size1); // new chara = new entry
  });

  // ── Variant selection (CFLAG:998) ──────────────────────────────

  it("selects default variant when CFLAG:998 is unset", () => {
    const state = makeState(1);
    const lines = cache.collect(1, 312, state, stubRng(100));
    // Default variant — text should exist
    expect(lines.length).toBeGreaterThan(0);
  });

  it("selects variant 1 (無个性版) when CFLAG:998=1", () => {
    const state = makeState(1, (s) => {
      s.charas[1]!.state.CFLAG![998] = 1;
    });
    const lines = cache.collect(1, 312, state, stubRng(100));
    // Variant 1 should also have キス text
    expect(lines.length).toBeGreaterThan(0);
  });

  it("selects variant 2 (少女之梦) when CFLAG:998=2", () => {
    const state = makeState(1, (s) => {
      s.charas[1]!.state.CFLAG![998] = 2;
    });
    const detailed = cache.collectDetailed(1, 300, state, stubRng(0));
    expect(detailed.status).toBe("resolved");
    expect(detailed.lines.length).toBeGreaterThan(0);
    expect(detailed.effects).toEqual([]);
    expect(detailed.diagnostics).toEqual([]);
    expect(cache.collect(1, 300, state, stubRng(0))).toEqual(detailed.lines);
  });

  it("falls back to default variant when requested variant doesn't exist", () => {
    const state = makeState(1, (s) => {
      s.charas[1]!.state.CFLAG![998] = 99; // non-existent
    });
    const lines = cache.collect(1, 300, state, stubRng(0));
    // Should fall back to default variant, which exists
    expect(lines.length).toBeGreaterThan(0);
  });

  it("uses selectedKojoVariants from the opening selector before CFLAG:998", () => {
    const state = makeState(1, (s) => {
      s.charas[1]!.state.CFLAG![998] = 99; // would fall back without the draft choice
      s.selectedKojoVariants = { 1: "2" };
    });
    const detailed = cache.collectDetailed(1, 300, state, stubRng(0));
    expect(detailed.status).toBe("resolved");
    expect(detailed.lines.length).toBeGreaterThan(0);
    expect(detailed.effects).toEqual([]);
    expect(detailed.diagnostics).toEqual([]);
  });

  it("does not treat the legacy CFLAG:490 kojo_option bitmask as a variant selector", () => {
    const plain = makeState(140, (s) => {
      s.charas[140]!.state.TALENT[TALENT_ID.恋人] = 1;
      beginKojoExecutionFrame(s, 0, 140, 300);
    });
    const withLegacyOption = makeState(140, (s) => {
      s.charas[140]!.state.TALENT[TALENT_ID.恋人] = 1;
      s.charas[140]!.state.CFLAG[490] = 1;
      beginKojoExecutionFrame(s, 0, 140, 300);
    });
    expect(cache.collectDetailed(140, 300, withLegacyOption, stubRng(0)))
      .toEqual(cache.collectDetailed(140, 300, plain, stubRng(0)));
  });

  it("keeps Dragon's lover sexual-harassment routes resolved with an empty NOWEX frame", () => {
    const state = makeState(140, (s) => {
      s.charas[140]!.state.TALENT[TALENT_ID.恋人] = 1;
      s.charas[140]!.state.TALENT[TALENT_ID.恋慕] = 1;
      s.charas[140]!.state.CFLAG[CFLAG_ID.好感度] = 20_180;
      s.charas[140]!.state.CFLAG[CFLAG_ID.信頼度] = 2_110;
      s.charas[140]!.state.CFLAG[CFLAG_ID.初期位置] = 0;
      s.charas[140]!.state.ABL[9] = 10;
      beginKojoExecutionFrame(s, 0, 140, 313);
    });
    for (const commandNo of [310, 311, 312, 313, 314, 315, 316]) {
      const result = cache.collectDetailed(140, commandNo, state, stubRng(0));
      expect(result.status, `COM${commandNo} diagnostics: ${JSON.stringify(result.diagnostics)}`).toBe("resolved");
      expect(result.lines.length, `COM${commandNo} should retain authored output`).toBeGreaterThan(0);
      expect(result.diagnostics).toEqual([]);
    }
  });

  it("honors disabledKojo from the opening selector", () => {
    const state = makeState(1, (s) => {
      s.disabledKojo = { 1: true };
    });
    expect(cache.collect(1, 300, state, stubRng(0))).toEqual([]);
  });

  it("honors the roleplay kojo hiding gate", () => {
    const hidden = makeState(1, (s) => {
      s.flagStore[FLAG_ID.扮演] = 1;
    });
    expect(cache.collect(1, 300, hidden, stubRng(0))).toEqual([]);

    const allowed = makeState(1, (s) => {
      s.flagStore[FLAG_ID.扮演] = 1;
      s.charas[1]!.state.CFLAG![CFLAG_ID.扮演口上有] = 1;
    });
    expect(cache.collect(1, 300, allowed, stubRng(0)).length).toBeGreaterThan(0);
  });

  // ── TFLAG:50 COM/SCOM dispatch ─────────────────────────────────

  it("resolves SCOM commands for characters that have them", () => {
    // TFLAG:50 selects the personal SCOM body for derived command 60.
    const state = makeState(1, (s) => setTflag(s, TFLAG_ID.派生コマンド, 60));
    const lines = cache.collect(1, 60, state, stubRng(0));
    // May or may not have lines depending on state, but should not throw
    expect(Array.isArray(lines)).toBe(true);
  });

  // ── TRAIN_MESSAGE split ─────────────────────────────────────

  it("does not return global EVENT_MESSAGE as personal kojo fallback", () => {
    // EVENT_MESSAGE_COMxxx belongs to TRAIN_MESSAGE common action prose.
    // KojoCache now stays responsible only for personal kojo bodies.
    const lines = cache.collect(999, 300, makeState(1), stubRng(0));
    expect(lines).toEqual([]);
  });

  // ── clearCache ─────────────────────────────────────────────────

  it("clearCache empties the cache", () => {
    cache.collect(1, 300, makeState(1), stubRng(0));
    expect(cache.cacheSize()).toBeGreaterThan(0);
    cache.clearCache();
    expect(cache.cacheSize()).toBe(0);
    // Should still work after clear (re-parses)
    const lines = cache.collect(1, 300, makeState(1), stubRng(0));
    expect(lines.length).toBeGreaterThan(0);
  });

  // ── Index access ───────────────────────────────────────────────

  it("getIndex exposes the loaded index", () => {
    const idx = cache.getIndex();
    expect(idx.charaNums.length).toBeGreaterThan(100);
    expect(Object.keys(idx.eventMessages).length).toBeGreaterThan(100);
  });

  it("indexes and resolves MARKCNG with transition-scoped TFLAG input", () => {
    const idx = cache.getIndex();
    expect(idx.variants[1]?.some((variant) => variant.mark)).toBe(true);
    const state = makeState(1, (s) => {
      s.flagStore[FLAG_ID.時間停止] = 1;
    });
    const resolution = cache.resolveMarkKojoDetailed(1, 2, state, stubRng(0));
    expect(["resolved", "gated", "unsupported"]).toContain(resolution.status);
    expect(state.turnContext).toBeUndefined();
  });

  it("indexes and evaluates authored DAYEVENT_COND return hooks", () => {
    const state = makeState(29);
    const variant = cache.getIndex().variants[29]?.find(
      (entry) => entry.variantCode === "",
    );
    expect(variant?.dayEventCondition).toMatchObject({
      comType: "DAYEVENT_COND",
      funcName: "@M_KOJO_CHECK_K29_DAYEVENT_COND",
    });
    const general = cache.resolveDayEventCondition!(29, "day", 0, state, stubRng(0));
    expect(general.status).not.toBe("unsupported");
    expect(general.returnValue).toBe(1);
    const oral = cache.resolveDayEventCondition!(29, "day", 1, state, stubRng(0));
    expect(oral.status).not.toBe("unsupported");
    expect(oral.returnValue).toBe(-1);

    const nue = makeState(41, (s) => {
      s.charas[41]!.state.TALENT[TALENT_ID.恋慕] = 1;
    });
    expect(cache.resolveDayEventCondition!(41, "day", 0, nue, stubRng(0)).returnValue)
      .toBe(2);
    expect(cache.resolveDayEventCondition!(41, "night", 0, nue, stubRng(0)).returnValue)
      .toBe(1);
  });

  it("indexes and evaluates real personal IRAI_BLOCKED hooks", () => {
    const variant = cache.getIndex().variants[30]?.find(
      (entry) => entry.variantCode === "",
    );
    expect(variant?.iraiBlocked).toMatchObject({
      comType: "IRAI_BLOCKED",
      funcName: "@M_KOJO_CHECK_K30_IRAI_BLOCKED",
    });
    expect(cache.resolveIraiBlocked!(30, 17, makeState(30), stubRng(0)).returnValue)
      .toBe(1);
    expect(cache.resolveIraiBlocked!(30, 16, makeState(30), stubRng(0)).returnValue)
      .toBe(0);
  });

  it("resolves real DIARY HAPPEN RESULT slots without the non-empty-tree heuristic", () => {
    const state = makeState(1, (s) => {
      s.selectedKojoVariants = { 1: "2" };
    });
    expect(cache.resolveDiaryHappen(1, 3, state, stubRng(0))).toMatchObject({
      fired: true,
      resultSlot1: 3,
      resultSlot2: 0,
    });
    expect(cache.resolveDiaryHappen(1, 12, state, stubRng(0))).toMatchObject({
      fired: false,
      resultSlot1: 3,
      resultSlot2: 0,
    });
  });

  it("resolves every authored Parsee diary page with the compact page frame", () => {
    const state = makeState(60, (value) => {
      value.master.callName = "主人";
      value.charas[60]!.callName = "帕露西";
    });
    const pages = [1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 17, 20];
    for (const page of pages) {
      const result = cache.resolveDiaryKojoDetailed(
        60,
        page,
        state,
        stubRng(0),
        [page, 2],
        "デイリー",
      );
      expect(result.status, `page ${page}: ${JSON.stringify(result.diagnostics)}`).toBe("resolved");
      expect(result.lines.length, `page ${page} should emit authored text`).toBeGreaterThan(0);
      expect(result.unsupportedPredicates, `page ${page}`).toEqual([]);
      expect(result.unsupportedEffects, `page ${page}`).toEqual([]);
    }
  });

  it("resolves Parsee diary lifecycle hooks and stages their authored effects", () => {
    const state = makeState(60, (value) => {
      value.master.callName = "主人";
      value.charas[60]!.callName = "帕露西";
      value.master.state.ABL[43] = 3;
      // The upstream CHARANUM guard is the current roster size/highest slot;
      // keep the sparse fixture beyond K60 so its setup body is reachable.
      value.charas[100] = { charaNum: 100, location: "神社:居間", state: emptyCharaSlotState() };
    });
    const exist = cache.resolveDiaryHook!(60, "exist", state, stubRng(0));
    const before = cache.resolveDiaryHook!(60, "before-check", state, stubRng(0));
    const after = cache.resolveDiaryHook!(60, "after-check", state, stubRng(0));
    expect(exist.status).toBe("resolved");
    expect(exist.returnValue).toBe(1);
    expect(before.status).toBe("resolved");
    // The authored AFTER_CHECK body is intentionally empty (comments only),
    // so the static resolver reports a safe gated/no-op result.
    expect(after.status).toBe("gated");
    expect(before.unsupportedPredicates).toEqual([]);
    expect(before.unsupportedEffects).toEqual([]);
    expect(after.unsupportedPredicates).toEqual([]);
    expect(after.unsupportedEffects).toEqual([]);
    expect(before.effects.length).toBeGreaterThan(0);
    expect(after.effects).toEqual([]);
  });

  it("audits every indexed ENCOUNTER route without treating missing prose as a parser crash", () => {
    const counts = new Map<string, number>();
    const unsupported: string[] = [];
    const gated: string[] = [];
    for (const [charaKey, variants] of Object.entries(cache.getIndex().variants)) {
      const charaNum = Number(charaKey);
      for (const variant of variants) {
        if (!variant.encounter) continue;
        const selectedCode = variant.variantCode === "" ? "0" : variant.variantCode;
        const state = makeState(charaNum, (value) => {
          value.master.callName = "主人";
          value.master.name = "主人";
          value.selectedKojoVariants = { [charaNum]: selectedCode };
          value.charas[charaNum]!.callName = callNames[charaNum] ?? `角色${charaNum}`;
          value.charas[charaNum]!.name = callNames[charaNum] ?? `角色${charaNum}`;
        });
        const result = cache.resolveEncounterKojoDetailed(charaNum, state, stubRng(0));
        counts.set(result.status, (counts.get(result.status) ?? 0) + 1);
        if (result.status === "unsupported") {
          unsupported.push(`${charaNum}:${variant.variantCode}:${result.diagnostics.map((d) => d.detail).join("|")}`);
        }
        if (result.status === "gated") {
          gated.push(`${charaNum}:${variant.variantCode}`);
        }
      }
    }
    console.log("ENCOUNTER_MATRIX", JSON.stringify({ counts: Object.fromEntries(counts), unsupported, gated }));
    expect(unsupported).toEqual([]);
  });

  it("indexes COUNTER by TCVAR:20 and resolves the delegated _1 body", () => {
    const variant = cache.getIndex().variants[160]?.find(
      (entry) => entry.variantCode === "",
    );
    expect(variant?.counters?.[1]).toMatchObject({
      funcName: "@M_KOJO_MESSAGE_COUNTER_K160_1_1",
      comType: "COUNTER",
    });
    expect(
      cache.resolveCounterKojo(160, 1, makeState(160), stubRng(0)).length,
    ).toBeGreaterThan(0);
    expect(cache.getCounterKojoMetadata(160, 1, makeState(160))).toMatchObject({
      variantCode: "",
      sourceFile: expect.any(String),
      functionName: "@M_KOJO_MESSAGE_COUNTER_K160_1_1",
    });
  });

  it("resolves Reimu's authored COUNTER action 4 in both RAND branches", () => {
    const state = makeState(1, (value) => {
      value.master.callName = "主人";
      value.charas[1]!.callName = "灵梦";
    });
    for (const branch of [0, 1]) {
      const result = cache.resolveCounterKojoDetailed(1, 4, state, stubRng(branch));
      expect(result.status, JSON.stringify(result.diagnostics)).toBe("resolved");
      expect(result.lines.length).toBeGreaterThan(0);
    }
  });

  it("preserves PALAM phase/detail keys and direct _1 delegates", () => {
    const reimuDream = cache.getIndex().variants[1]?.find(
      (entry) => entry.variantCode === "2",
    );
    expect(reimuDream?.palams?.["A:00"]?.funcName).toBe(
      "@M_KOJO_少女之梦_MESSAGE_PALAMCNG_A_K1_00",
    );
    expect(reimuDream?.palams?.["A:0"]?.funcName).toBe(
      "@M_KOJO_少女之梦_MESSAGE_PALAMCNG_A_K1_0",
    );
    expect(reimuDream?.palams?.["A:00"]?.lineStart).not.toBe(
      reimuDream?.palams?.["A:0"]?.lineStart,
    );

    const alice = cache.getIndex().variants[17]?.find(
      (entry) => entry.variantCode === "",
    );
    expect(alice?.palams?.["A:0"]).toMatchObject({
      funcName: "@M_KOJO_MESSAGE_PALAMCNG_A_K17_0_1",
      comType: "PALAM",
    });
  });

  it("resolves a real source-indexed IRAI scene without scanning files heuristically", () => {
    const variant = cache.getIndex().variants[9]?.find(
      (entry) => entry.variantCode === "",
    );
    expect(variant?.irai?.["id:15"]?.["*"]?.["依頼提示時"]).toMatchObject({
      funcName: "@M_KOJO_IRAI_15_K9",
      comType: "IRAI",
    });
    expect(
      cache.resolveIraiKojo(9, "CLIENT", "依頼提示時", 9015, makeState(9), stubRng(0)),
    ).not.toEqual([]);
  });

  it("keeps Satori K49 default command kojo resolved on a fresh state", () => {
    const state = makeState(49, (value) => {
      value.master.callName = "主角";
      value.charas[49]!.callName = "觉";
    });
    for (const commandNo of [300, 301, 302, 305, 309, 312]) {
      const result = cache.collectDetailed(49, commandNo, state, stubRng(0));
      expect(result.status, `COM${commandNo}: ${JSON.stringify(result.diagnostics)}`).toBe("resolved");
      expect(result.lines.length, `COM${commandNo} should retain authored output`).toBeGreaterThan(0);
      expect(result.diagnostics).toEqual([]);
    }
  });

  it("runs Rumia's first-meeting ASK_M setup and reaches the nested setup menu", () => {
    const state = makeState(12);
    const first = cache.resolveEncounterKojoInteractive(12, state, stubRng(0), []);
    expect(first.pending?.options.map((option) => option.label)).toEqual([
      "保持原样就好",
      "改为口上推荐　（删除無知、幼稚）",
      "自己设定",
    ]);

    const nested = cache.resolveEncounterKojoInteractive(12, state, stubRng(0), [2]);
    expect(nested.pending?.options.map((option) => option.label)).toEqual([
      "有一些",
      "初潮已经来过了",
      "没有　(保持默认)",
    ]);
  });

  it("runs Parsee's underground first-meeting PRINTDL menu and reaches its branch", () => {
    const state = makeState(60, (value) => {
      value.master.location = "旧都:大街";
      value.charas[60]!.location = "旧都:大街";
      value.master.state.CFLAG[CFLAG_ID.現在位置] = 946;
      value.charas[60]!.state.CFLAG[CFLAG_ID.現在位置] = 946;
    });
    const setup = cache.resolveEncounterKojoInteractive(60, state, stubRng(0), []);
    expect(setup.pending?.options.map((option) => option.label)).toEqual([
      "好的，让我看看",
      "不了，我随后再到剧本选项中选择",
    ]);

    const why = cache.resolveEncounterKojoInteractive(60, state, stubRng(0), [1]);
    expect(why.pending?.options.map((option) => option.label)).toEqual([
      "是吗？我倒觉得这地方是个挺有趣定居点来着",
      "我想和地底的妖怪们一起生活",
      "听说地底有不少宝贝",
      "是来找美丽的女孩子的哦",
    ]);

    const branch = cache.resolveEncounterKojoInteractive(60, state, stubRng(0), [1, 0]);
    expect(branch.pending).toBeNull();
    expect(branch.lines.length).toBeGreaterThan(0);
  });

  it("runs Luna K6's authored setup prompt during the first encounter", () => {
    const state = makeState(6, (value) => {
      value.master.callName = "主角";
      value.charas[6]!.callName = "露娜";
    });

    const direct = cache.resolveEncounterKojoInteractive(6, state, stubRng(0), []);
    expect(direct.pending, JSON.stringify(direct)).not.toBeNull();

    const paused = runFirstMeeting(state, 6, {
      now: () => 1,
      router: cache,
      rng: stubRng(0),
    });
    expect(paused.pending, JSON.stringify(paused.events)).not.toBeNull();
    expect(paused.pending!.options.map((option) => option.label)).toEqual([
      "知晓并就这么继续（部分差分不显示）",
      "催眠露娜让你看起来像正太（显示完整内容）",
    ]);
    expect(state.charas[6]!.state.CFLAG[1001] ?? 0).toBe(0);
    expect(state.charas[6]!.state.CFLAG[CFLAG_ID.认识] ?? 0).toBe(0);

    const directCompleted = cache.resolveEncounterKojoInteractive(6, state, stubRng(0), [1]);
    expect(directCompleted.pending?.options.map((option) => option.label)).toEqual([
      "好的",
      "不行",
      "查看变动的能力值",
      "保留",
    ]);
    expect(directCompleted.effects.length, JSON.stringify(directCompleted)).toBeGreaterThan(0);

    const completed = runFirstMeeting(
      state,
      6,
      { now: () => 2, router: cache, rng: stubRng(0) },
      [1, 3],
    );
    expect(completed.pending).toBeNull();
    expect(state.charas[6]!.state.CFLAG[1001]).toBe(1);
    expect(state.charas[6]!.state.CFLAG[CFLAG_ID.认识]).toBe(1);
    expect(completed.events.some((event) =>
      event.kind === "DIALOGUE_LINE" && event.text.includes("现在会显示所有对话")
    )).toBe(true);
    const conversation = cache.collectDetailed(6, 300, state, stubRng(0));
    expect(conversation.status).toBe("resolved");
    expect(conversation.lines.length).toBeGreaterThan(0);
  });
});

describe("KojoCache counter source caching", () => {
  it("keeps an unreadable indexed counter authored and caches the diagnostic", () => {
    let reads = 0;
    const index = {
      variants: {
        1: [{
          variantCode: "",
          label: "default",
          description: "",
          resultsSuffix: "",
          files: ["counter.ERB"],
          commands: {},
          counters: {
            1: {
              filePath: "counter.ERB",
              funcName: "@M_KOJO_MESSAGE_COUNTER_K1_1_1",
              lineStart: 1,
              lineEnd: 2,
              comType: "COUNTER",
            },
          },
        }],
      },
    } as unknown as KojoCommandIndex;
    const cache = new KojoCache(index, "project", {
      readText: () => {
        reads += 1;
        return "";
      },
    });
    const state = makeState(1);
    const first = cache.resolveCounterKojoDetailed(1, 1, state, stubRng(0));
    const second = cache.resolveCounterKojoDetailed(1, 1, state, stubRng(0));
    expect(first).toMatchObject({ status: "unsupported", effects: [], lines: [] });
    expect(first.unsupportedEffects[0]).toContain("KOJO_SOURCE counter.ERB");
    expect(second).toEqual(first);
    expect(reads).toBe(1);
    cache.clearCache();
    cache.resolveCounterKojoDetailed(1, 1, state, stubRng(0));
    expect(reads).toBe(2);
  });
});
