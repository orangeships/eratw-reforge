import { afterEach, describe, expect, it } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc } from "../../../importer/kojo/parser.js";
import { createRng } from "../../../runtime/command/rng.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import { resolveKojoNodeDetailed } from "../../../runtime/kojo/static-router.js";
import { mergeKojoSymbolTables, DEFAULT_KOJO_SYMBOLS, SCOPED_KOJO_SYMBOLS } from "../../../runtime/kojo/symbol-table.js";
import { buildCompatTable } from "../../../runtime/state/chara-info-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { CSTR_ID } from "../../../runtime/state/kojo-strings.js";
import { withAiPresentation } from "../../../runtime/state/original-effects.js";
import { CFLAG_ID, EXP_ID, SAVEDATA_KEY } from "../../../runtime/state/settlement.js";
import { relationOf, setRelationTable } from "../../../runtime/world/relation.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

function setup() {
  const state = buildSeededGameState();
  for (const id of [1,10,17,27,36,37,60,70,80,142]) {
    state.charas[id] = { charaNum: id, callName: "角色" + id, location: state.master.location, state: emptyCharaSlotState() };
  }
  return state;
}

function run(body: string, state = setup(), owner = 36) {
  const symbols = mergeKojoSymbolTables(DEFAULT_KOJO_SYMBOLS, SCOPED_KOJO_SYMBOLS[owner]);
  const tree = parseFunc(extractFuncs("@F\n" + body + "\n")[0]!, undefined, { symbols }).body;
  return resolveKojoNodeDetailed(tree, owner, state, createRng(7));
}

describe("original NPC updates", () => {
  afterEach(() => setRelationTable(undefined));

  it("bounds dynamic page slots and level-table reads before any effect commits", () => {
    const body = (assign: string) => "#DIM DCOUNT\nDCOUNT = 101\nRELATION:60:64 = 150\n" + assign + "\nPRINTFORMW 完成";
    for (const bad of ["PAGESET:60:DCOUNT = 1", "DIARY:60:DCOUNT = 0", "EXP:60:学習経験 = EXPLV:(DCOUNT + 2)"]) {
      expect(run(body(bad), setup(), 60), bad).toMatchObject({ status: "unsupported", effects: [], lines: [] });
    }
    const good = run("LOCAL = 100\nDIARY:60:LOCAL = 3\nEXP:60:学習経験 = EXPLV:(GETEXPLV(20, 6)+1)\nPRINTFORMW 完成", setup(), 60);
    expect(good.status).toBe("resolved");
    const state = applyKojoEffects(setup(), good.effects);
    expect(state.diaryFlags?.[60]?.[100]).toBe(3);
    expect(state.charas[60]!.state.EXP[EXP_ID.学習経験]).toBe(50);
  });

  it("keeps the K36 dialogue cue per variant and across a save, with atomic failure and no gameplay write under AI", () => {
    const s = withAiPresentation(setup(), true);
    s.selectedKojoVariants = { 36: "1" };
    const script = `#DIM 给阿燐初次泡茶
#DIMS 前回指令
IF !给阿燐初次泡茶
  给阿燐初次泡茶 = 1
  前回指令 = "喝茶"
  CFLAG:36:好感度 += 100
  PRINTFORMW 初次泡茶
ELSEIF 前回指令 == "喝茶"
  PRINTFORMW 又来喝茶了
ENDIF`;
    const first = run(script, s);
    expect(first.lines[0]?.text).toBe("初次泡茶");
    expect(first.effects.map(e => e.kind)).toEqual(["dialogue-progress", "dialogue-progress"]);
    expect(run(script + "\nMISSING:100 = 4", s)).toMatchObject({ status: "unsupported", effects: [], lines: [] });
    const committed = applyKojoEffects(s, first.effects);
    expect(committed.charas[36]).toEqual(s.charas[36]);
    expect(s.kojoMemory?.[36]?.progress).toBeUndefined();
    const loaded = migrateGameState(JSON.parse(JSON.stringify(committed)), setup()).state;
    expect(loaded.kojoMemory?.[36]?.progress).toEqual({ "1:给阿燐初次泡茶": 1, "1:前回指令": "喝茶" });
    expect(run(script, loaded).lines[0]?.text).toBe("又来喝茶了");
    loaded.selectedKojoVariants = { 36: "2" };
    expect(run(script, loaded).lines[0]?.text).toBe("初次泡茶");
  });

  it("only restores declared dialogue registers for their owner and rejects untrusted types or placeholders", () => {
    const raw = { ...setup(), kojoMemory: { 36: { progress: {
      "0:INTRO": 1, "0:给阿燐初次泡茶": -2, "0:给K36初次泡茶": 1, "0:前回指令": "%UNBOUND%",
    } } } };
    expect(migrateGameState(raw, setup()).state.kojoMemory?.[36]?.progress).toEqual({ "0:给K36初次泡茶": 1 });
    expect(run("#DIM 未解\nIF !未解\nPRINTL 不可见\nENDIF", setup())).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("sees staged changes on both walks and saves only the offline directional patch", () => {
    const table = { 36: { 37: 150 }, 37: { 36: 60 } };
    setRelationTable(table);
    const state = setup();
    const text = `IF RELATION:36:37 == 150
RELATION:36:37 = 200
ENDIF
IF RELATION:36:37 == 200
PRINTFORML 同伴{RELATION:36:37}
ENDIF`;
    const a = run(text, state);
    const b = run(text, withAiPresentation(state, true));
    expect(a.lines[0]?.text).toBe("同伴200");
    expect(b.lines).toEqual(a.lines);
    expect(b.effects).toEqual([]);
    const saved = applyKojoEffects(state, a.effects);
    expect(relationOf(36,37,saved)).toBe(200);
    expect(relationOf(37,36,saved)).toBe(60);
    expect(relationOf(36,37,state)).toBe(150);
    expect(relationOf(36,37)).toBe(150);
    expect(table[36][37]).toBe(150);
    expect(buildCompatTable(saved, 36).some(row => row.charaNum === 37 && row.value === 200)).toBe(true);
    expect(applyKojoEffects(withAiPresentation(state, true), a.effects).kojoAffinities).toBeUndefined();
    const clear = run("RELATION:36:37 = 0\nPRINTFORML 清除", saved);
    const restored = migrateGameState(JSON.parse(JSON.stringify(applyKojoEffects(saved, clear.effects))), state).state;
    expect(relationOf(36,37,restored)).toBe(0);
    expect(relationOf(36,37,setup())).toBe(150);
  });

  it("drops invalid save entries without changing valid zeroes, or introducing a player row", () => {
    const raw = { ...setup(), kojoAffinities: { 36: { 0: 20, 37: 0, 1: -1, 2: 300, 3: "4" }, 0: { 36: 1 }, 900: { 1: 1 } } };
    expect(migrateGameState(raw, setup()).state.kojoAffinities).toEqual({ 36: { 37: 0 } });
    expect(migrateGameState(setup(), setup()).state.kojoAffinities).toBeUndefined();
  });

  it.each(["RELATION:36:0 = 100", "RELATION:0:36 = 100", "RELATION:37:36 = 100",
    "RELATION:36:37 = 201", "RELATION:36:LOCAL = 150", "PRINTFORML {MISSING + 10}"])(
    "rejects a bad pair or unresolved expression without retaining earlier effects: %s", bad => {
      const result = run("RELATION:36:37 = 200\nPRINTFORML 同伴\n" + bad);
      expect(result.status).toBe("unsupported");
      expect(result.effects).toEqual([]);
      expect(result.lines).toEqual([]);
    });

  it("limits the K142 legacy patch to its original version and Wriggle check", () => {
    const s = setup();
    const source = "RELATION:[[莉格露]]:[[萃香]] = 0\nPRINTFORML 修正";
    expect(run(source, s, 142).status).toBe("unsupported");
    s.kojoAffinities = { 142: { 27: 140 } };
    expect(run(source, s, 142).effects).toMatchObject([{ kind: "npc-affinity", from: 27, to: 10, value: 0 }]);
    s.charas[142]!.state.CFLAG[CFLAG_ID.K142_更新版本] = 11;
    expect(run(source, s, 142).status).toBe("unsupported");
  });

  it("resets only Alice's delimited legacy mark, respecting case and separators", () => {
    const s = setup();
    const slot = CSTR_ID.K17_已读记录;
    s.kojoStrings = { cstr: { 17: { [slot]: "A/330口上/B/" } } };
    const r = run(`#DIM DYNAMIC TEMP=0
TEMP = K17_AUTO_SPLIT_NUM(CSTR:K17C_ID:0,"/","330口上")
IF TEMP != -1
CSTR:K17C_ID:0 = %K17_CHANGE_SPLIT(CSTR:K17C_ID:0,"/",TEMP)%/
ENDIF
PRINTFORML {K17C_VER/100}.{K17C_VER%100/10}{K17C_VER%10}`, s, 17);
    expect(r.lines[0]?.text).toBe("0.14");
    expect(applyKojoEffects(s,r.effects).kojoStrings?.cstr?.[17]?.[slot]).toBe("A/B/");
    expect(s.kojoStrings.cstr?.[17]?.[slot]).toBe("A/330口上/B/");
  });

  it("only clears Suika's savedata marker on a change of loop", () => {
    const s = setup();
    s.dlcSavedata = { [SAVEDATA_KEY.MOMO_LOOPS_MARK_OF_SUIKA]: 2, [SAVEDATA_KEY.MOMO_UPDATE_MARK_OF_SUIKA]: 1 };
    const r = run("SIF MOMO_LOOPS_MARK_OF_SUIKA != FLAG:周回数\nMOMO_UPDATE_MARK_OF_SUIKA = 0\nPRINTFORML 完成", s, 10);
    expect(r.status).toBe("resolved");
    expect(applyKojoEffects(s,r.effects).dlcSavedata?.[SAVEDATA_KEY.MOMO_UPDATE_MARK_OF_SUIKA]).toBe(0);
  });
});
