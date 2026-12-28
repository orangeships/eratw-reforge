import { describe, expect, it } from "vitest";
import type { GameState } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { TFLAG_ID } from "../../../runtime/state/tflag.js";
import { importLegacyProgress, importLegacyRelationships, saveSummaryForState } from "../../../importer/save/relationship-converter.js";
import type { LegacyCharacterSnapshot, LegacySaveSnapshot } from "../../../importer/save/types.js";

function character(slotIndex: number, no: number, name: string, arrays: Record<string, Record<string, bigint>>): LegacyCharacterSnapshot {
  return {
    slotIndex,
    variables: {
      NO: BigInt(no),
      NAME: name,
      ...Object.fromEntries(Object.entries(arrays).map(([key, values]) => [key, {
        kind: "int-array" as const,
        dimensions: [400],
        values,
      }])),
    },
  };
}

function snapshot(characters: LegacyCharacterSnapshot[]): LegacySaveSnapshot {
  return {
    format: "emuera-binary-1808",
    compressed: true,
    fileType: "normal",
    uniqueCode: 7153n,
    scriptVersion: 0n,
    comment: "legacy test",
    characters,
    globals: { variables: {} },
    extensions: [],
  };
}

function globalInt(values: Record<string, bigint>) {
  return { kind: "int-array" as const, dimensions: [1_000], values };
}

function globalString(values: Record<string, string>) {
  return { kind: "string-array" as const, dimensions: [100], values };
}

function baseState(): GameState {
  const reimu = emptyCharaSlotState();
  reimu.CFLAG[CFLAG_ID.好感度] = 99;
  reimu.CFLAG[CFLAG_ID.態度] = 3;
  reimu.CFLAG[CFLAG_ID.合意判定] = 500;
  reimu.TALENT[TALENT_ID.恋人] = 1;
  return {
    schemaVersion: 12,
    time: { tickValue: 99, dayIndex: 4, hourOfDay: 8 },
    master: { charaNum: 0, callName: "主角", location: "神社:居间", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: "神社:本殿", state: reimu },
    },
    flagStore: { 777: 1 },
    money: 12345,
    eventLog: [],
    readOnlyMetadata: { fixture: true } as unknown as GameState["readOnlyMetadata"],
  };
}

describe("importLegacyRelationships", () => {
  it("overlays authoritative NPC relationship fields and preserves unrelated modern progress", () => {
    const source = snapshot([
      character(0, 0, "旧主角", { TALENT: { "7": 140n } }),
      character(1, 1, "博丽灵梦", {
        CFLAG: { "2": 18_504n, "4": 1_650n, "18": 1n, "490": 1n, "998": 2n },
        TALENT: { "3": 1n },
        ABL: { "9": 50n, "11": 15n },
      }),
      character(2, 45, "旧版额外角色", { CFLAG: { "2": 700n } }),
    ]);
    const base = baseState();
    const result = importLegacyRelationships(base, source);
    const reimu = result.state.charas[1]!.state;

    expect(reimu.CFLAG[CFLAG_ID.好感度]).toBe(18_504);
    expect(reimu.CFLAG[CFLAG_ID.信頼度]).toBe(1_650);
    expect(reimu.CFLAG[CFLAG_ID.认识]).toBe(1);
    expect(reimu.TALENT[TALENT_ID.恋慕]).toBe(1);
    expect(reimu.TALENT[TALENT_ID.恋人]).toBeUndefined();
    expect(reimu.CFLAG[CFLAG_ID.態度]).toBeUndefined();
    expect(reimu.CFLAG[CFLAG_ID.合意判定]).toBeUndefined();
    expect(result.state.time).toEqual(base.time);
    expect(result.state.money).toBe(12345);
    expect(result.state.master.state.TALENT[TALENT_ID.恋人]).toBeUndefined();
    expect(result.report.importedCharacterCount).toBe(1);
    expect(result.report.characters.map((entry) => entry.status)).toEqual([
      "master-skipped", "imported", "not-in-modern-roster",
    ]);
    expect(base.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(99);
  });

  it("skips duplicate legacy character ids instead of choosing one silently", () => {
    const result = importLegacyRelationships(baseState(), snapshot([
      character(0, 1, "灵梦A", { CFLAG: { "2": 100n } }),
      character(1, 1, "灵梦B", { CFLAG: { "2": 200n } }),
    ]));
    expect(result.report.importedCharacterCount).toBe(0);
    expect(result.report.characters.every((entry) => entry.status === "duplicate-character-id")).toBe(true);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(99);
  });

  it("normalizes an NPC lover partner id to the authored boolean talent", () => {
    const result = importLegacyRelationships(baseState(), snapshot([
      character(0, 0, "旧主角", { TALENT: { "7": 140n } }),
      character(1, 1, "博丽灵梦", { TALENT: { "7": 140n } }),
    ]));

    expect(result.state.master.state.TALENT[TALENT_ID.恋人]).toBeUndefined();
    expect(result.state.charas[1]!.state.TALENT[TALENT_ID.恋人]).toBe(1);
    expect(result.report.characters.find((entry) => entry.characterId === 1)?.warnings).toContain(
      "角色 1 的 TALENT:恋人=140 已按 NPC 布尔语义规范为 1",
    );
  });

  it("keeps legacy kojo_option bits separate from the modern variant selector", () => {
    const result = importLegacyProgress(baseState(), snapshot([
      character(0, 0, "旧主角", {}),
      character(1, 1, "灵梦", { CFLAG: { "490": 1n } }),
    ]));

    expect(result.state.charas[1]!.state.CFLAG[490]).toBe(1);
    expect(result.state.selectedKojoVariants).toEqual({});
    expect(result.report.progress.migratedKojoOptionBitmasks).toBe(1);

    const explicitSelector = importLegacyProgress(baseState(), snapshot([
      character(0, 0, "旧主角", {}),
      character(1, 1, "灵梦", { CFLAG: { "998": 2n } }),
    ]));
    expect(explicitSelector.state.selectedKojoVariants).toEqual({ 1: "2" });
  });
});

describe("importLegacyProgress", () => {
  it("builds a fresh slot summary from the overlaid state", () => {
    const state = baseState();
    state.time.dayIndex = 315;
    state.master.location = "饭纲丸邸:龙的卧室";
    state.master.callName = "伊川";

    expect(saveSummaryForState(state)).toEqual({
      day: 316,
      place: "饭纲丸邸:龙的卧室",
      name: "伊川",
    });
  });

  it("migrates persistent world and character state while resetting interpreter sessions", () => {
    const source = snapshot([
      character(0, 0, "旧主角", {
        BASE: { "0": 3_000n },
        CFLAG: { "300": 218n, "311": 218n },
        TALENT: { "7": 140n },
      }),
      character(1, 1, "博丽灵梦", {
        BASE: { "0": 2_500n },
        EXP: { "70": 123n },
        EX: { "16": 4n },
        CFLAG: { "2": 18_504n, "300": 218n },
        TALENT: { "7": 140n },
      }),
    ]);
    source.globals.variables = {
      DAY: globalInt({ "0": 316n, "2": 3n, "3": 6n, "10": 115n }),
      TIME: globalInt({ "0": 1_266n, "3": 540n }),
      MONEY: globalInt({ "0": 64_229_017n, "2": 186n }),
      FLAG: globalInt({ "10": 3n, "999": 1n }),
      TFLAG: globalInt({ "2": 9n, "216": 1n, "230": 6n }),
      ITEM: globalInt({ "1": 5n, "400": 1_198n, "521": -63n }),
      ITEMSALES: globalInt({ "1": 8n }),
      PLANT_TYPE: globalInt({ "0": 101n }),
      PLANT_GROW: globalInt({ "0": 7n }),
      HATAKE_NAME: globalString({ "0": "萝卜" }),
      SAVESTR: globalString({ "1": "第一篇//第二篇//" }),
      WIND_VELOCITY: globalInt({ "0": 12n }),
      NOW_TERM: globalInt({ "0": 4n }),
    };
    const base = baseState();
    base.sleepSession = {} as NonNullable<GameState["sleepSession"]>;

    const result = importLegacyProgress(base, source);
    const reimu = result.state.charas[1]!;

    expect(result.state.time).toMatchObject({
      tickValue: 315 * 1_440 + 1_266,
      dayIndex: 315,
      hourOfDay: 21,
      season: 3,
      date: 6,
    });
    expect(result.state.masterWakeMinute).toBe(540);
    expect(result.state.brewDays).toBe(115);
    expect(result.state.money).toBe(64_229_017);
    expect(result.state.casinoChips).toBe(186);
    expect(result.state.flagStore).toEqual({ 10: 3, 999: 1 });
    expect(result.state.tflagStore).toEqual({
      [TFLAG_ID.あなた起床]: 1,
      [TFLAG_ID.skirtFlipCount]: 6,
    });
    expect(result.state.items).toEqual({ 1: 5, 400: 999 });
    expect(result.state.itemSales).toEqual({ 1: 8 });
    expect(reimu.state.BASE[0]).toBe(2_500);
    expect(reimu.state.EXP[70]).toBe(123);
    expect(reimu.state.EX[16]).toBe(4);
    expect(reimu.state.CFLAG[CFLAG_ID.好感度]).toBe(18_504);
    expect(CFLAG_ID.現在位置).toBe(300);
    expect(reimu.state.CFLAG[300]).toBe(218);
    expect(result.state.master.state.TALENT[TALENT_ID.恋人]).toBe(140);
    expect(reimu.state.TALENT[TALENT_ID.恋人]).toBe(1);
    expect(result.state.farm?.[0]).toMatchObject({ type: 101, grow: 7, name: "萝卜" });
    expect(result.state.masterDiary).toEqual(["第一篇", "第二篇"]);
    expect(result.state.weather?.windVelocity).toBe(12);
    expect(result.state.weather?.nowTerm).toBe(4);
    expect(result.state.sleepSession).toBeNull();
    expect(result.report.format).toBe("eraTW-progress-import-v2");
    expect(result.report.progress.migratedCharacterCount).toBe(2);
    expect(result.report.progress.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining("ITEM:400"),
      expect.stringContaining("ITEM:521"),
    ]));
    expect(base.money).toBe(12345);
  });
});
