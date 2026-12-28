import { describe, expect, it } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc } from "../../../importer/kojo/parser.js";
import { createRng } from "../../../runtime/command/rng.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import { SEKIBANKI_MENU } from "../../../runtime/kojo/formatter-data.generated.js";
import { resolveKojoNodeDetailed } from "../../../runtime/kojo/static-router.js";
import { kojoSymbolsFor } from "../../../runtime/kojo/symbol-table.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { ITEM_ID } from "../../../runtime/state/items.js";
import { BASE_ID, CFLAG_ID, EQUIP_SLOT, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { DAYEVENT_WAKEUP, executeDayEvent } from "../../../runtime/world/dayevent.js";
import { clearTurnContext, setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

function setup(...ids: number[]) {
  const s = buildSeededGameState();
  s.homeLocation = s.master.location = "神社:庭";
  s.master.state.TALENT[TALENT_ID.性別] = 2;
  for (const charaNum of ids) {
    s.charas[charaNum] = { charaNum, location: s.master.location, state: emptyCharaSlotState() };
  }
  return s;
}

function run(s: GameState, id: number, body: string, commandNo = 300) {
  const f = extractFuncs("@F\n" + body + "\n")[0]!;
  const tree = parseFunc(f, { calleeCharaNum: id, calleeName: "本人", callerName: "旅人" },
    { symbols: kojoSymbolsFor(id) });
  return resolveKojoNodeDetailed(tree.body, id, s, createRng(123), [], { commandNo });
}
function choose(s: GameState, id: number, expr: string) {
  const r = run(s, id, "IF " + expr + "\n PRINTFORML 对\nELSE\n PRINTFORML 错\nENDIF");
  expect(r.diagnostics, expr).toEqual([]);
  return r.lines[0]?.text;
}

describe("dialogue environment shared by static routes", () => {
  it("reads the active map, path, weather region and garden from the world", () => {
    const s = setup(69);
    expect(choose(s, 69, "家庭菜園可(CFLAG:MASTER:現在位置)")).toBe("对");
    expect(choose(s, 69, "GET_ENTRANCE(MAIN_MAP) == 22")).toBe("对");
    expect(run(s, 69, "SELECTCASE 197\n CASE ROAD_TO(1)\n PRINTFORML 出口\nENDSELECT").lines[0]?.text).toBe("出口");
    s.master.location = "彼岸";
    expect(choose(s, 69, "IS_NO_RAIN(AT_AREA(MASTER))")).toBe("对");
    expect(choose(s, 69, "家庭菜園可(CFLAG:MASTER:現在位置)")).toBe("错");
    expect(run(s, 69, "IF GET_ENTRANCE(20)\n PRINTFORML 不应出现\nENDIF").status).toBe("unsupported");
  });

  it("checks the vendor at the bamboo forest without changing her job or advancing the clock", () => {
    const s = setup(28, 86);
    s.master.location = "迷途竹林";
    const vendor = s.charas[28]!.state;
    const guard = "DATE_PARTY(CFLAG:MASTER:現在位置) == 1";
    vendor.CFLAG[CFLAG_ID.行动] = 5;
    vendor.BASE[BASE_ID.工作量] = 3000;
    expect(choose(s, 86, guard)).toBe("对");
    vendor.BASE[BASE_ID.工作量]++;
    const before = structuredClone(s);
    expect(choose(s, 86, guard)).toBe("错");
    expect(s).toEqual(before);
    vendor.CFLAG[CFLAG_ID.行动] = 0;
    expect(choose(s, 86, guard)).toBe("对");
  });

  it("maps a current room, initial room and map origin through Eiki's own place vocabulary", () => {
    const s = setup(30);
    s.charas[30]!.location = "霧之湖:湖畔";
    s.master.location = "旧都:温泉";
    s.master.state.CFLAG[CFLAG_ID.初期位置] = 502;
    const print = (arg: string) => run(s, 30, "PRINTFORMW %K30_DIARY_PLACE(" + arg + ")%").lines[0]?.text;
    expect(print("CFLAG:現在位置, 1")).toBe("雾之湖");
    expect(print("CFLAG:30:現在位置")).toBe("霧の湖");
    expect(print("CFLAG:MASTER:現在位置")).toBe("旧都");
    expect(print("CFLAG:MASTER:初期位置")).toBe("香霖堂");
    expect(print("MAIN_MAP * 100, 1")).toBe("博丽神社");
    s.charas[30]!.state.CFLAG[CFLAG_ID.初期位置] = 343;
    expect(print("CFLAG:現在位置, 1")).toBe("自己的房间");
    expect(print("UNKNOWN_PLACE")).toBeUndefined();
  });

  it("keeps the four job labels separate, including both sides of lunch", () => {
    const s = setup(30);
    for (const [hour, label] of [[8, "书类整理"], [9, "裁判"], [12, "午睡"], [13, "事务工作"], [17, "书类整理"]] as const) {
      s.time.tickValue = 1440 + 60 * hour;
      expect(choose(s, 30, 'GET_JOBNAME(30) == "' + label + '"')).toBe("对");
      expect(run(s, 30, 'PRINTFORMW %GET_JOBNAME(30)%/%GET_JOBNAME(TARGET)%').lines[0]?.text)
        .toBe(label + "/" + label);
    }
    expect(run(s, 30, 'PRINTFORMW %GET_JOBNAME(31)%')).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    expect(run(s, 30, 'PRINTFORMW %K30_DIARY_PLACE(MAIN_MAP * 100,1)%%" "%%UNICODE(9734)%').lines[0]?.text).toBe("博丽神社 ☆");
  });

  it("uses numeric references for other speakers, including renames and absent characters", () => {
    const s = setup(60);
    const ref = "PRINTFORMW %CALLNAME:60%与%CALLNAME:102%";
    expect(run(s, 60, ref).lines[0]?.text).toBe("本人与神绮");
    s.charas[102] = { charaNum: 102, callName: "新名字", location: s.master.location, state: emptyCharaSlotState() };
    expect(run(s, 60, ref).lines[0]?.text).toBe("本人与新名字");
    expect(run(s, 60, "PRINTFORMW %CALLNAME:8888%")).toMatchObject({ status: "unsupported", lines: [], effects: [] });
  });

  it("reads the selected item's category, outfit score and cycle, including a forced cycle", () => {
    const s = setup(36);
    setTflag(s, TFLAG_ID.SELECTCOM的分岐, ITEM_ID.西瓜);
    expect(choose(s, 36, "ITEMTYPE(TFLAG:193) == 5")).toBe("对");
    s.charas[36]!.state.EQUIP[EQUIP_SLOT.外搭] = 1;
    expect(choose(s, 36, "NUDITYCHECK(36) >= 20")).toBe("对");
    s.charas[36]!.state.TCVAR[TCVAR_ID.強制排卵] = 1;
    expect(choose(s, 36, 'ESTRUS_CATEGORY(TARGET, 0) == "排卵诱发剂生效中"')).toBe("对");
  });
});

describe("personal helper dispatch and expression scope", () => {
  it("does not split a comparison nested in a function, a quoted string or an addition", () => {
    const s = setup(73);
    const slot = s.charas[73]!.state;
    expect(choose(s, 73, 'K73_CRAND(3, "0TO1", TCVAR:352 > 4) == 2')).toBe("对");
    slot.TCVAR[352] = 7;
    expect(choose(s, 73, "(TCVAR:352 > 4) + (TCVAR:352 > 6) + 1 >= 3 && TCVAR:352 > 2")).toBe("对");
    slot.TCVAR[352] = 5;
    expect(choose(s, 73, "(TCVAR:352 > 4) + (TCVAR:352 > 6) + 1 >= 3 && TCVAR:352 > 2")).toBe("错");
    slot.TALENT[TALENT_ID.思慕] = 1;
    expect(run(s, 73, "LOCAL = (TALENT:恋慕 || TALENT:愛欲 || TALENT:思慕 || TALENT:炮友)\nPRINTFORMW {LOCAL}").lines[0]?.text).toBe("1");
    expect(choose(s, 73, '"A>B&&C" == "A>B&&C"')).toBe("对");
    const food = run(s, 73, 'LOCALS = %K73_FOODSNAME("甜品")%\nPRINTFORMW %LOCALS%').lines[0]?.text;
    expect(SEKIBANKI_MENU["甜品"]).toContain(food);
  });

  it("clears indexed LOCAL and LOCALS including slots chosen by a named index", () => {
    const s = setup(30);
    const body = "#DIM 累计\n累计 = 2\nLOCAL:累计 = 17\nLOCALS:2 = 这里\n";
    const before = run(s, 30, body + "PRINTFORMW {LOCAL:2}，%LOCALS:2%");
    expect(before.lines[0]?.text, JSON.stringify(before.diagnostics)).toBe("17，这里");
    const cleared = run(s, 30, body + "VARSET LOCAL\nVARSET LOCALS\nPRINTFORMW {LOCAL:2}，%LOCALS:2%");
    expect(cleared.lines[0]?.text, JSON.stringify(cleared.diagnostics)).toBe("0，");
    for (const index of [-1, 1024]) {
      const invalid = run(s, 30, "#DIM 累计\n累计 = " + index + "\nCFLAG:信頼度 += 5\nLOCAL:累计 = 17\nPRINTFORMW 越界");
      expect(invalid).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    }
  });

  it("shares the no-argument FIRSTTIME receipt across Flandre's 312 and 351, with independent ONCE storage", () => {
    const s = setup(50);
    const first = run(s, 50, "IF FIRSTTIME()\nPRINTFORML 首次\nENDIF", 312);
    expect(first.lines[0]?.text).toBe("首次");
    const next = applyKojoEffects(s, first.effects);
    expect(choose(next, 50, 'FIRSTTIME("",1,0)')).toBe("错");
    expect(choose(next, 50, "ONCE()")).toBe("对");
    expect(run(next, 50, "IF FIRSTTIME()\nPRINTFORML 首次\nENDIF", 351).status).toBe("gated");
  });

  it("uses Alice's verified constant in both probe-only and writing FIRSTTIME calls", () => {
    const s = setup(17);
    expect(choose(s, 17, 'FIRSTTIME("上海事件",1,K17C_ID)')).toBe("对");
    const r = run(s, 17, 'LOCAL:1 = FIRSTTIME("上海事件",0,K17C_ID)\nPRINTFORMW {LOCAL:1}');
    expect(r.effects).toMatchObject([{ kind: "memory", charaNum: 17 }]);
    expect(choose(applyKojoEffects(s, r.effects), 17, 'FIRSTTIME("上海事件",1,K17C_ID)')).toBe("错");
    expect(run(s, 17, 'IF FIRSTTIME("x",1,K999C_ID)\nPRINTFORML 不能显示\nENDIF').status).toBe("unsupported");
  });

  it("keeps adjacent formatters while unwrapping an outer conditional pair", () => {
    const s = setup(30, 17);
    s.charas[17]!.callName = "爱丽丝";
    const x = run(s, 30, "PRINTFORMW %CALLNAME:17%\\@ 1 ? 向 # 对 \\@%CALLNAME:17%");
    expect(x.lines[0]?.text, JSON.stringify(x.diagnostics)).toBe("爱丽丝向爱丽丝");
    const y = run(s, 30, "PRINTFORMW 得到了%\\@ 0 ? 自己 # %CALLNAME:17% \\@%的书");
    expect(y.lines[0]?.text, JSON.stringify(y.diagnostics)).toBe("得到了爱丽丝的书");
  });

  it("stores a FIRSTTIME return in a local while the receipt stays transactional", () => {
    const s = setup(40);
    const body = "LOCAL:1 = FIRSTTIME(1011)\nPRINTFORMW {LOCAL:1}";
    const r = run(s, 40, body);
    expect(r.lines[0]?.text).toBe("1");
    expect(r.effects).toHaveLength(1);
    expect(run(s, 40, body + "\nPRINTFORMW %UNKNOWN_X()%")).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    expect(run(s, 40, body).lines[0]?.text).toBe("1");
    expect(run(applyKojoEffects(s, r.effects), 40, body).lines[0]?.text).toBe("0");
  });

  it("uses the speaker's namespace for inline checks and bounds the fixed Parsee roster scan", () => {
    const s = setup(60, 82, 145);
    const flag = kojoSymbolsFor(60).CFLAG!.K60EN_PARSEE_STARTING_VIRGINITY!;
    const line = "PRINTFORMW \\@ !CFLAG:K60EN_PARSEE_STARTING_VIRGINITY ? 初 # 再 \\@";
    expect(run(s, 60, line).lines[0]?.text).toBe("初");
    s.charas[60]!.state.CFLAG[flag] = 1;
    expect(run(s, 60, line).lines[0]?.text).toBe("再");
    const scan = "FOR LOCAL,1,144\n PRINTFORMW {LOCAL}\nNEXT";
    expect(run(s, 60, scan).lines.map(l => l.text)).toEqual(["60", "82"]);
    expect(run(s, 60, scan, 301).status).toBe("unsupported");
    s.charas[60]!.state.CFLAG[CFLAG_ID.K60_体毛设定] = 5;
    expect(choose(s, 60, "K60_PUBIC_HAIR_IS_HAIRY()")).toBe("对");
  });

  it("resolves personal comparisons against their original subjects and rejects invalid odds", () => {
    const s = setup(36, 40, 77, 88, 142);
    s.charas[36]!.state.TALENT[TALENT_ID.恋人] = 1;
    expect(choose(s, 36, "K36_MASTER_LOVER_NUMBER(2,1)")).toBe("错");
    expect(choose(s, 36, "K36_MASTER_LOVER_NUMBER(1,1) == 1")).toBe("对");
    s.master.state.TALENT[TALENT_ID.体型] = 0;
    expect(choose(s, 40, "MASTER_BODY_K40() == 1")).toBe("对");
    s.charas[88]!.state.TALENT[TALENT_ID.体型] = -1;
    expect(choose(s, 88, "K88_KYOKO_DIFF_BODYSIZE(TARGET, MASTER) == 1")).toBe("对");
    expect(choose(s, 77, "K77_PROB(1,1)")).toBe("对");
    expect(choose(s, 77, "K77_PROB(0,5)")).toBe("错");
    expect(run(s, 77, "IF K77_PROB(2,0)\n PRINTFORMW 对\nENDIF").status).toBe("unsupported");
    s.charas[142]!.state.CFLAG[CFLAG_ID.K142_唾液设定] = 2;
    expect(choose(s, 142, "K142_APHRODISIAC_SALIVA()")).toBe("对");
    s.charas[142]!.state.CFLAG[CFLAG_ID.K142_唾液设定] = 0;
    expect(choose(s, 142, 'IFRAND(0, K142_APHRODISIAC_SALIVA(), "1TO3", 1) > 0')).toBe("对");
  });
});

describe("4.980 command and greeting scratch values", () => {
  it("keeps a suffixed TEXTR closed and expands HPH after both local interpolations", () => {
    const r = run(setup(30), 30, [
      'LOCALS = %TEXTR("甲/甲")%HPH　',
      'LOCALS = %LOCALS%%TEXTR(@"丙/丙")%HPHHPH',
      'CALL HPH_PRINT, @"「%LOCALS%」", "L"',
      'PRINTFORML 余下的句子',
    ].join("\n"));
    expect(r.lines.map(l => l.text)).toEqual(["「甲❤丙❤❤」", "余下的句子"]);
  });

  it("clears exactly the declared local string array and leaves undeclared elements unsupported", () => {
    const body = "#DIMS cText,2\ncText:1 = 旧值\nVARSET cText\ncText = 标题\nPRINTFORMW %cText:1%（%cText%）";
    const s = setup(17);
    expect(run(s, 17, body).lines[0]?.text).toBe("（标题）");
    expect(run(s, 17, body.replace("%cText:1%", "%cText:2%"))).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    expect(run(s, 17, "#DIM iRT\niRT = 6\nPRINTFORMW \\@ iRT >= K17C_恋慕 ? 开 # 关 \\@").lines[0]?.text).toBe("开");
  });

  it("initializes only a declared dynamic scratch scalar, never an unbound global", () => {
    const s = setup(49);
    const body = "IF 好感度一位 == 0\n PRINTFORML 空\nENDIF";
    expect(run(s, 49, "#DIM DYNAMIC 好感度一位\n" + body).lines[0]?.text).toBe("空");
    expect(run(s, 49, "#DIM 好感度一位\n" + body).status).toBe("unsupported");
  });

  it("maps unindexed target arrays to slot zero and imports the traditional and simplified roster names", () => {
    const s = setup(55);
    expect(choose(s, 55, "!MARK && !TEQUIP && TFLAG == 0")).toBe("对");
    s.charas[55]!.state.MARK[0] = 1;
    expect(choose(s, 55, "MARK && !TEQUIP")).toBe("对");
    expect(choose(s, 55, "[[納茲琳]] == [[纳兹琳]] && [[村紗]] == 86")).toBe("对");
  });

  it("makes the existing DAYEVENT selection visible to greetings only during its turn", () => {
    const s = setup(60);
    const expr = "IF DAYEVENT_TARGET != TARGET || !DAYEVENT_SCENARIO\n PRINTFORML 普通\nELSE\n PRINTFORML 续篇\nENDIF";
    const greet = () => {
      const fn = extractFuncs("@F\n" + expr)[0]!;
      const tree = parseFunc(fn, undefined, { namedLocals: ["DAYEVENT_TARGET", "DAYEVENT_SCENARIO"] });
      return resolveKojoNodeDetailed(tree.body, 60, s, createRng(123)).lines[0]?.text;
    };
    expect(greet()).toBe("普通");
    executeDayEvent(s, { target: 60, scenario: DAYEVENT_WAKEUP }, undefined, createRng(0), () => 0);
    expect(greet()).toBe("续篇");
    clearTurnContext(s);
    expect(greet()).toBe("普通");
  });
});
