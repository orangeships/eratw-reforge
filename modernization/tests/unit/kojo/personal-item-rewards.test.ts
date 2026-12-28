import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { readXmlText } from "../../../importer/encoding/read-text.js";
import { parseKojoSource } from "../../../runtime/kojo/source-parser.js";
import { resolveKojoNodeDetailed, resolveKojoNodeWithChoices } from "../../../runtime/kojo/static-router.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import { createRng } from "../../../runtime/command/rng.js";
import { ABL_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { mapCanMove } from "../../../runtime/world/map-can-move.js";

describe("Suwako's authored three droplets reward", () => {
  it("resolves the real conversation branch and grants its one-shot item", async () => {
    const filePath = fileURLToPath(new URL("../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/033 Suwako [諏訪子]/諏訪子/M_KOJO_K33_日常系コマンド.ERB", import.meta.url));
    const text = await readXmlText(filePath);
    const lines = text.split(/\r?\n/);
    const start = lines.findIndex(line => line.trim() === "@M_KOJO_MESSAGE_COM_K33_300_1");
    const end = lines.findIndex((line, i) => i > start && /^@/.test(line));
    expect(start).toBeGreaterThanOrEqual(0);
    const node = parseKojoSource({ filePath, funcName: "@M_KOJO_MESSAGE_COM_K33_300_1", lineStart: start + 1, lineEnd: end, comType: "COM" }, 33, { text }, { calleeName: "诹访子" });
    expect(node).not.toBeNull();
    const state = buildEmptyGameState();
    state.charas[33] = { charaNum: 33, name: "诹访子", callName: "诹访子", location: state.master.location, state: emptyCharaSlotState() };
    state.charas[33]!.state.ABL[ABL_ID.親密] = 15;
    const resolution = resolveKojoNodeDetailed(node!, 33, state, createRng(1), [], { commandNo: 300 });
    expect(resolution.diagnostics).toEqual([]);
    expect({ status: resolution.status, lines: resolution.lines.length, effects: resolution.effects }).toMatchObject({ effects: expect.arrayContaining([expect.objectContaining({ kind: "add", target: expect.objectContaining({ ns: "ITEM", id: 402 }), value: 1 })]) });
    const granted = applyKojoEffects(state, resolution.effects);
    expect(granted.items?.[402]).toBe(1);
    expect(granted.charas[33]!.state.CFLAG[1005]).toBe(1);
    const second = resolveKojoNodeDetailed(node!, 33, granted, createRng(1), [], { commandNo: 300 });
    expect(second.effects.some(effect => effect.kind === "add" && effect.target.ns === "ITEM" && effect.target.id === 402)).toBe(false);
    expect(state.items?.[402] ?? 0).toBe(0);
  });
});

describe("Reisen's authored travel robe reward", () => {
  it("executes GET_ITEM once on the original post-introduction relationship branch", async () => {
    const filePath = fileURLToPath(new URL("../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/100 Reisen [レイセン]/レイセン/M_KOJO_K100_日常系コマンド.ERB", import.meta.url));
    const text = await readXmlText(filePath);
    const lines = text.split(/\r?\n/);
    const start = lines.findIndex(line => line.trim() === "@M_KOJO_MESSAGE_COM_K100_300_1");
    const end = lines.findIndex((line, i) => i > start && /^@/.test(line));
    const node = parseKojoSource({ filePath, funcName: "@M_KOJO_MESSAGE_COM_K100_300_1", lineStart: start + 1, lineEnd: end, comType: "COM" }, 100, { text }, { calleeName: "铃仙" });
    expect(node).not.toBeNull();
    const state = buildEmptyGameState();
    state.charas[100] = { charaNum: 100, name: "铃仙", location: state.master.location, state: emptyCharaSlotState() };
    state.charas[100]!.state.TALENT[TALENT_ID.恋慕] = 1;
    const first = resolveKojoNodeDetailed(node!, 100, state, createRng(1), [], { commandNo: 300 });
    expect(first.diagnostics).toEqual([]);
    const introduced = applyKojoEffects(state, first.effects);
    const second = resolveKojoNodeDetailed(node!, 100, introduced, createRng(1), [], { commandNo: 300 });
    expect(second.diagnostics).toEqual([]);
    const granted = applyKojoEffects(introduced, second.effects);
    expect(granted.items?.[405]).toBe(1);
    expect(introduced.items?.[405] ?? 0).toBe(0);
  });
});

describe("Ellen's authored anniversary keepsake", () => {
  it("records the actual first encounter and resolves the original one-year pendant reward", async () => {
    const root = new URL("../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/044 Ellen [エレン]/エレン/", import.meta.url);
    async function parse(name: string, functionName: string, comType: "COM" | "ENCOUNTER") {
      const filePath = fileURLToPath(new URL(name, root));
      const text = await readXmlText(filePath);
      const lines = text.split(/\r?\n/);
      const start = lines.findIndex(line => line.trim() === functionName);
      const end = lines.findIndex((line, i) => i > start && /^@/.test(line));
      expect(start).toBeGreaterThanOrEqual(0);
      return parseKojoSource({ filePath, funcName: functionName, lineStart: start + 1, lineEnd: end, comType }, 44, { text }, { calleeName: "艾伦" })!;
    }
    const encounter = await parse("M_KOJO_K44_イベント.ERB", "@M_KOJO_ENCOUNTER_K44", "ENCOUNTER");
    const talk = await parse("M_KOJO_K44_日常系コマンド.ERB", "@M_KOJO_MESSAGE_COM_K44_300_1", "COM");
    const state = buildEmptyGameState();
    state.time.season = 1;
    state.time.date = 2;
    state.master.state.CFLAG[300] = 2;
    state.charas[44] = { charaNum: 44, callName: "艾伦", location: state.master.location, state: emptyCharaSlotState() };
    const first = resolveKojoNodeWithChoices(encounter, 44, state, createRng(1), [], [0]);
    expect(first.pending).toBeNull();
    const met = applyKojoEffects(state, first.effects);
    expect(met.charas[44]!.state.CFLAG[1001]).toBe(1);
    expect(met.charas[44]!.state.CFLAG[1002]).toBe(2);
    expect(met.charas[44]!.state.CFLAG[1003]).toBe(2);
    met.time.dayIndex = 125;
    met.time.tickValue = 125 * 1440 + 600;
    met.time.hourOfDay = 10;
    met.charas[44]!.state.TALENT[TALENT_ID.恋慕] = 1;
    met.charas[44]!.state.TALENT[TALENT_ID.恋人] = 1;
    const gift = resolveKojoNodeDetailed(talk, 44, met, createRng(1), [], { commandNo: 300 });
    expect(gift.diagnostics).toEqual([]);
    const granted = applyKojoEffects(met, gift.effects);
    expect(granted.items?.[399]).toBe(1);
    expect(resolveKojoNodeDetailed(talk, 44, granted, createRng(1), [], { commandNo: 300 }).effects.some(effect => effect.target.ns === "ITEM" && effect.target.id === 399)).toBe(false);
  });
});

describe("Wakasagihime's authored water orb reward", () => {
  it("awards the orb on the original 人鱼01 variant's yearning event and opens the lake bottom", async () => {
    const filePath = fileURLToPath(new URL("../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/093 Wakasagihime [わかさぎ姫]/【93】 人鱼01/M_KOJO_K93_1_事件系.ERB", import.meta.url));
    const text = await readXmlText(filePath);
    const lines = text.split(/\r?\n/);
    const start = lines.findIndex(line => line.trim().startsWith("@M_KOJO_人鱼01_EVENT_K93_21("));
    const end = lines.findIndex((line, i) => i > start && /^@/.test(line));
    const node = parseKojoSource({ filePath, funcName: "@M_KOJO_人鱼01_EVENT_K93_21", lineStart: start + 1, lineEnd: end, comType: "EVENT" }, 93, { text }, { calleeName: "若鹭姬" });
    expect(node).not.toBeNull();
    const state = buildEmptyGameState();
    state.charas[93] = { charaNum: 93, name: "若鹭姬", location: state.master.location, state: emptyCharaSlotState() };
    state.charas[93]!.state.TALENT[TALENT_ID.思慕] = 1;
    expect(mapCanMove(state, "霧之湖:霧之湖・湖底", state.master).can).toBe(false);
    const resolution = resolveKojoNodeDetailed(node!, 93, state, createRng(1), [2, 0]);
    expect(resolution.diagnostics).toEqual([]);
    const granted = applyKojoEffects(state, resolution.effects);
    expect(granted.items?.[406]).toBe(1);
    expect(mapCanMove(granted, "霧之湖:霧之湖・湖底", granted.master).can).toBe(true);
  });
});

describe("authored inventory helper semantics", () => {
  function resolve(source: string, state: ReturnType<typeof buildEmptyGameState>) {
    const text = `@M_KOJO_MESSAGE_COM_K33_300\n${source}\n`;
    const node = parseKojoSource({ filePath: "inventory-helper.ERB", funcName: "@M_KOJO_MESSAGE_COM_K33_300", lineStart: 1, lineEnd: text.split("\n").length, comType: "COM" }, 33, { text });
    return resolveKojoNodeDetailed(node!, 33, state, createRng(1));
  }

  it("clamps helper additions and removals, resolves numeric and translated item names, and supports bounded dynamic indexes", () => {
    const state = buildEmptyGameState();
    state.charas[33] = { charaNum: 33, location: state.master.location, state: emptyCharaSlotState() };
    state.items = { 707: 997 };
    const result = resolve('CALL GET_ITEM("鱼", 5, 3)\nCALL LOST_ITEM("魚", 1000, 3)\nCALL GET_ITEM(123, 1, 3)\nLOCAL:2 = 707\nITEM:(LOCAL:2) ++\nLOCAL = 5\nCFLAG:33:(1000 + LOCAL) ++\nTCVAR:33:(390 + LOCAL) ++', state);
    expect(result.diagnostics).toEqual([]);
    const settled = applyKojoEffects(state, result.effects);
    expect(settled.items?.[707]).toBe(1);
    expect(settled.items?.[123]).toBe(1);
    expect(settled.charas[33]!.state.CFLAG[1005]).toBe(1);
    expect(settled.charas[33]!.state.TCVAR[395]).toBe(1);
    const bad = resolve('LOCAL:2 = 1000\nITEM:(LOCAL:2) ++', state);
    expect(bad.status).toBe("unsupported");
    expect(bad.effects).toHaveLength(0);
  });
});
