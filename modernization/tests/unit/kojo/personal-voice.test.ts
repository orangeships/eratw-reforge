import { describe, expect, it } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc } from "../../../importer/kojo/parser.js";
import { createRng } from "../../../runtime/command/rng.js";
import { emotionSourceWeight } from "../../../runtime/command/source-relationship.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import { aliceAnger, aliceVoice } from "../../../runtime/kojo/alice-voice.js";
import { ALICE_VOICE, KOSUZU_VOICE, KISUME_VOICE } from "../../../runtime/kojo/formatter-data.generated.js";
import { resolveKojoNodeDetailed } from "../../../runtime/kojo/static-router.js";
import {
  DEFAULT_KOJO_SYMBOLS, mergeKojoSymbolTables, SCOPED_KOJO_SYMBOLS,
} from "../../../runtime/kojo/symbol-table.js";
import { seedDish } from "../../../runtime/state/dish.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { withAiPresentation } from "../../../runtime/state/original-effects.js";
import {
  ABL_ID, BASE_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, MARK_ID, PALAM_ID, SOURCE_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID,
} from "../../../runtime/state/settlement.js";
import { beginKojoExecutionFrame, setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

const symbols = mergeKojoSymbolTables(DEFAULT_KOJO_SYMBOLS, SCOPED_KOJO_SYMBOLS[17]);
function setup(owner = 17) {
  const state = buildSeededGameState();
  state.charas[owner] = { charaNum: owner, location: state.master.location, state: emptyCharaSlotState() };
  state.charas[owner]!.state.TALENT[TALENT_ID.性別] = 1;
  state.master.state.TALENT[TALENT_ID.性別] = 2;
  return state;
}
function run(body: string, state = setup(), owner = 17) {
  const func = extractFuncs("@F\n" + body + "\n")[0]!;
  const node = parseFunc(func, undefined, { symbols: owner === 17 ? symbols : DEFAULT_KOJO_SYMBOLS });
  return resolveKojoNodeDetailed(node.body, owner, state, createRng(1234));
}

describe("read-only authored conditions", () => {
  const choose = (expr: string, owner: number, state: ReturnType<typeof setup>) =>
    run("IF " + expr + "\n PRINTFORMW 对\nELSE\n PRINTFORMW 错\nENDIF", state, owner);

  it("reads the selected bottle and BASE without re-running the alcohol effect", () => {
    const s = setup(36);
    const slot = s.charas[36]!.state;
    slot.BASE[BASE_ID.酒気] = 69;
    slot.MAXBASE[BASE_ID.酒気] = 100;
    const expr = "ITEMPRICE:(ALC_ID(COM_STR)) >= 30000";
    const price = () => choose(expr, 36, s);
    expect(price().status).toBe("unsupported");
    setTflag(s, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, 564);
    expect(price().lines[0]?.text).toBe("对");
    setTflag(s, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, 562);
    expect(price().lines[0]?.text).toBe("错");
    expect(choose("GETPERCENT(BASE:酒気,MAXBASE:酒気) >= 70", 36, s).lines[0]?.text).toBe("错");
    expect(slot.BASE[BASE_ID.酒気]).toBe(69);
    slot.MAXBASE[BASE_ID.酒気] = 0;
    expect(choose("GETPERCENT(BASE:酒気,MAXBASE:酒気) == 0", 36, s).lines[0]?.text).toBe("对");
  });

  it("checks visible layers separately from the raw K11 outfit, location and followers", () => {
    const s = setup(11);
    expect(choose("K11_ISNAKED()", 11, s).lines[0]?.text).toBe("对");
    s.charas[11]!.state.EQUIP[EQUIP_SLOT.外搭] = 1;
    expect(choose("K11_ISNAKED()", 11, s).lines[0]?.text).toBe("错");
    const v = setup(43);
    v.charas[43]!.location = "神社:居間";
    v.charas[43]!.state.TEQUIP[TEQUIP_ID.下半身着衣状況] = 1;
    expect(choose("CHECK_NUDE(43)", 43, v).lines[0]?.text).toBe("错");
    v.flagStore[FLAG_ID.立絵種類] = 1;
    expect(choose("CHECK_NUDE(43)", 43, v).lines[0]?.text).toBe("对");
    expect(choose("CHECK_NUDE(220)", 43, v).status).toBe("unsupported");
    const c = setup(111);
    c.charas[111]!.location = c.master.location = "神社:居間";
    c.charas[111]!.homeLocation = c.master.location;
    expect(choose("M_KOJO_K111_HOUSE(CFLAG:MASTER:現在位置) == 1", 111, c).lines[0]?.text).toBe("对");
    const f = setup(16);
    f.charas[16]!.state.CFLAG[CFLAG_ID.同行] = 1;
    expect(choose("CHECK_ENEMY() == 0", 16, f).lines[0]?.text).toBe("对");
    f.charas[43] = v.charas[43]!;
    f.charas[43]!.state.CFLAG[CFLAG_ID.同行] = 1;
    expect(choose("CHECK_ENEMY() == 43", 16, f).lines[0]?.text).toBe("对");
  });

  it("uses half-open slices and the live command frame including the last occupied slot", () => {
    const s = setup(30);
    s.items = { 101: 2, 105: 1, 111: 1 };
    s.pantsTemp = { 30: { 4: 1 } };
    s.charas[30]!.state.TCVAR[390] = 6;
    s.charas[30]!.state.TCVAR[395] = 3;
    const frame = beginKojoExecutionFrame(s, 0, 30, 620);
    frame.nowExByChara[30] = { 2: 1, 5: 3 };
    expect(choose("SUMARRAY(TCVAR:30:0, 390, 395) == 6", 30, s).lines[0]?.text).toBe("对");
    expect(choose("SUMARRAY(NOWEX:30:0,0,5) == 1", 30, s).lines[0]?.text).toBe("对");
    expect(choose("SUMARRAY(TCVAR:30:0, 0, 9999)", 30, s).status).toBe("unsupported");
    expect(choose("FINDELEMENT(ITEM, 1, 101, 111) == 105", 30, s).lines[0]?.text).toBe("对");
    const probe = run("FOR COUNT,1,CHARANUM\nIF SUMARRAY(PANTS_TEMP:COUNT:0, 0, MAXPANTS) == 1\nPRINTFORML 末尾\nENDIF\nNEXT", s, 30);
    expect(probe.lines.map(x => x.text)).toEqual(["末尾"]);
    expect(probe.effects).toEqual([]);
  });

  it("reads K30 and K76 decisions without executing an action or writing a score", () => {
    const e = setup(30);
    setTflag(e, TFLAG_ID.COMABLE管理, 2);
    const before = structuredClone(e);
    expect(choose("K30_TRY_HARASS()", 30, e).lines[0]?.text).toBe("对");
    expect(choose("K30_PUSH_DOWN() >= -100000", 30, e).status).toBe("resolved");
    expect(e).toEqual(before);
    const s = setup(76);
    s.charas[76]!.state.BASE[BASE_ID.酒気] = 85;
    s.charas[76]!.state.MAXBASE[BASE_ID.酒気] = 100;
    expect(choose("K76_DRUNK() == 3", 76, s).lines[0]?.text).toBe("对");
    expect(choose("K76_DRUNK(1)", 76, s).status).toBe("unsupported");
  });

  it("isolates K40 repeat timers by line and variant, committing only fully resolved dialogue", () => {
    const s = setup(40);
    s.time.tickValue = 480;
    const first = choose("TS_K40(0)", 40, s);
    expect(first.lines[0]?.text).toBe("对");
    expect(first.effects.map(x => x.kind)).toEqual(["dialogue-progress"]);
    const saved = applyKojoEffects(withAiPresentation(s, true), first.effects);
    expect(choose("TS_K40(0)", 40, saved).lines[0]?.text).toBe("错");
    expect(choose("TS_K40(60)", 40, saved).lines[0]?.text).toBe("对");
    saved.time.tickValue += 360;
    expect(choose("TS_K40(0)", 40, saved).lines[0]?.text).toBe("错");
    saved.time.tickValue++;
    expect(choose("TS_K40(0)", 40, saved).lines[0]?.text).toBe("对");
    saved.time.tickValue = 480;
    saved.selectedKojoVariants = { 40: "alt" };
    expect(choose("TS_K40(0)", 40, saved).lines[0]?.text).toBe("对");
    expect(choose("TS_K40(500)", 40, saved).status).toBe("unsupported");
    expect(run("IF TS_K40(82)\nPRINTFORML %MISSING_FUNC()%\nENDIF", s, 40).effects).toEqual([]);
  });

  it("uses the half-open visit window across midnight and the early visitor exception", () => {
    const s = setup(44);
    const f = s.charas[44]!.state.CFLAG;
    s.time.tickValue = 1440 + 30;
    f[CFLAG_ID.来訪時間] = 1300;
    f[CFLAG_ID.帰宅時間] = 30;
    f[CFLAG_ID.起床時間] = 10;
    expect(choose("VISIT(44)", 44, s).lines[0]?.text).toBe("错");
    expect(choose("BETWEENTIME(1300,31)", 44, s).lines[0]?.text).toBe("对");
    expect(choose("BETWEENTIME(CFLAG:起床時間, 30)", 44, s).lines[0]?.text).toBe("错");
    s.master.state.CFLAG[CFLAG_ID.初期位置] = 2;
    s.charas[44]!.location = "神社:境内";
    f[CFLAG_ID.拠点来訪] = 1;
    expect(choose("VISIT(44)", 44, s).lines[0]?.text).toBe("对");
    expect(choose("VISIT(47)", 44, s).status).toBe("unsupported");
  });

  it("uses the personal K38 brackets without persisting them, in either AI mode", () => {
    const s = setup(38);
    const slot = s.charas[38]!.state;
    slot.CFLAG[CFLAG_ID.好感度] = 7500;
    slot.CFLAG[CFLAG_ID.信頼度] = 3500;
    slot.ABL[ABL_ID.親密] = 20;
    const before = structuredClone(s);
    expect(choose("关系_514() == 4", 38, s).lines[0]?.text).toBe("对");
    expect(choose("关系_514() == 4", 38, withAiPresentation(s, true)).lines[0]?.text).toBe("对");
    expect(s).toEqual(before);
    slot.CFLAG[CFLAG_ID.K38_关系分支] = 1;
    expect(choose("关系_514() == 103", 38, s).lines[0]?.text).toBe("对");
    slot.TALENT[TALENT_ID.恋人] = 1;
    slot.CFLAG[CFLAG_ID.清い交際] = 1;
    slot.ABL[ABL_ID.欲望] = 30;
    expect(choose("关系_514() == 117", 38, s).lines[0]?.text).toBe("对");
    slot.MARK[MARK_ID.反発刻印] = 2;
    expect(choose("关系_514() == 0", 38, s).lines[0]?.text).toBe("对");
  });

  it("uses the same item transit ledger for the four authored helpers", () => {
    const s = setup(15);
    for (const [owner, name] of [[14, "CIRNO_CHECKPANTS"], [15, "K15_CHECK_STOLEN_PANTIES"],
      [17, "K17_CHECK_输送胖次"], [43, "K43_CHECK_STOLEN_PANTIES"]] as const) {
      s.pantsTemp = { [owner]: { 0: 2, 33: 1, 34: 9 } };
      s.flagStore[FLAG_ID.胖次輸送] = 0;
      expect(choose(name + "() == 0", 15, s).lines[0]?.text).toBe("对");
      s.flagStore[FLAG_ID.胖次輸送] = 1;
      expect(choose(name + "() == 3", 15, s).lines[0]?.text).toBe("对");
    }
  });

  it("selects the first K17 friend in authored order and applies the true doll and time-stop gates", () => {
    const s = setup();
    for (const id of [11,102]) s.charas[id] = setup(id).charas[id]!;
    for (const expr of ["K17_GET_FRIENDS_TARGET() == 102", "K17_GET_TARGETS_ID() == 102", "K17_GET_FRIENDS(102)",
      "K17_GET_DOLL()", "!K17_PERCENT(0)", "K17_PERCENT(100)", "K17_LOWER_LIMIT_RAND(2,3,4) == 2",
      "!K17_CHECK_RANDOM_EVENT(TARGET)", "!K17_CHECK_時間停止バレ(TARGET, 50)"]) {
      expect(choose(expr, 17, s).lines[0]?.text, expr).toBe("对");
    }
    s.flagStore[FLAG_ID.扮演] = 15;
    expect(choose("K17_CHECK_時間停止バレ(TARGET, 50)", 17, s).lines[0]?.text).toBe("对");
    s.charas[17]!.state.CFLAG[CFLAG_ID.時間停止バレ] = 1;
    expect(choose("K17_CHECK_時間停止バレ(TARGET, 50)", 17, s).lines[0]?.text).toBe("错");
    s.charas[17]!.state.CFLAG[CFLAG_ID.K17_人形口上设置] = -1;
    expect(choose("K17_GET_DOLL()", 17, s).lines[0]?.text).toBe("错");
  });

  it("reads cohabitation from the actual rooms without writing a second home record", () => {
    const s = setup(15);
    s.master.location = "神社:境内";
    s.master.state.CFLAG[CFLAG_ID.初期位置] = 2;
    s.charas[15]!.state.CFLAG[CFLAG_ID.初期位置] = 2;
    expect(choose("K15_COHABIT_STATE() == 1", 15, s).lines[0]?.text).toBe("对");
    s.charas[15]!.state.CFLAG[CFLAG_ID.初期位置] = 9;
    expect(choose("K15_COHABIT_STATE() == 2", 15, s).lines[0]?.text).toBe("对");
    s.master.location = "神社:居間";
    expect(choose("K15_COHABIT_STATE() == 3", 15, s).lines[0]?.text).toBe("对");
  });

  it("checks K15 against real slots, preserves K111 location ranges and rejects unmodeled predicates", () => {
    const s = setup(15);
    s.charas[15]!.state.CFLAG[CFLAG_ID.溜まってる度] = 750;
    expect(choose("K15_IN_PRIVATE_PLACE()", 15, s).lines[0]?.text).toBe("对");
    delete s.charas[16];
    expect(choose("K15_PLAYER_LOVER_REMILIA()", 15, s).status).toBe("unsupported");
    s.charas[16] = setup(16).charas[16]!;
    s.charas[16]!.state.TALENT[TALENT_ID.恋人] = 1;
    expect(choose("K15_PLAYER_LOVER_REMILIA()", 15, s).lines[0]?.text).toBe("对");
    expect(choose('CHECK_CHARA(16, "陥落")', 15, s).lines[0]?.text).toBe("对");
    expect(choose('CHECK_CHARA(16, "未知")', 15, s).status).toBe("unsupported");
    const c = setup(111);
    c.charas[111]!.location = "神社:境内";
    expect(choose("M_KOJO_K111_EARTH(CFLAG:111:現在位置)", 111, c).lines[0]?.text).toBe("对");
    expect(choose("!IN_HOME()", 111, c).lines[0]?.text).toBe("对");
    expect(choose("!IS_IN_BUILDING(854, TARGET)", 111, c).lines[0]?.text).toBe("对");
  });

  it("supports nested ALCOHOL_FACE, FSYN aliases and a named Chinese subject", () => {
    const s = setup(60);
    const result = run('SELECTCASE ALCOHOL_FACE(60)\nCASE "清醒"\n PRINTFORMW %PRINT_MALE_CN("男人", [[帕露西]])% %FSYN("lips_muffle")%\nENDSELECT', s, 60);
    expect(result.status).toBe("resolved");
    expect(result.lines[0]?.text).toMatch(/^女人 [^%]+$/);
    expect(run("PRINTFORMW %PRINT_MALE_CN(\"男人\", [[虚构名字]])%", s, 60).status).toBe("unsupported");
  });
});

describe("4.980 authored personal text", () => {
  it("resolves nested formatter arguments, named tea strings and conditional TEXTR integers", () => {
    const s = setup(14);
    const tea = run("#DIMS 茶种\n茶种 '= CIRNO_TEABAG()\nPRINTFORML %茶种%%CIRNO_RS(\"甲/乙\")%", s, 14);
    expect(tea.status).toBe("resolved");
    expect(tea.lines[0]?.text).toMatch(/^[^%{}]+[甲乙]$/);
    const nested = run('LOCALS \'= @"称呼%PRINT_MALE_CN("男人", MASTER)%"\nPRINTFORML %LOCALS%', setup(60), 60);
    expect(nested.lines[0]?.text).toBe("称呼男人");
    const branch = run('LOCALS = \nLOCALS += @"%\\@ TEQUIP:51 == MASTER ? 1/ # \\@%"\nSELECTCASE TOINT(TEXTR(LOCALS))\nCASE 1\nPRINTFORML 有效\nENDSELECT', setup(30), 30);
    expect(branch.lines[0]?.text).toBe("有效");
    expect(run("#DIMS 茶种\n茶种 '= UNSAFE()\nPRINTFORML %茶种%", s, 14).status).toBe("unsupported");
  });

  it("uses the right character's voice keys, suffix and relationship punctuation", () => {
    const k = setup(70);
    const mark = () => run('PRINTFORML %KOSUZU_BI("！♪")%', k, 70).lines[0]?.text;
    expect(mark()).toBe("！");
    k.charas[70]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(mark()).toBe("♪");
    expect(run('PRINTFORML %M_KOJO_K111_AUTO("喘ぎ：小","尾")%', setup(111), 111).lines[0]?.text).toMatch(/尾$/);
    expect(run('PRINTFORML %SEXWORDS_K113("JY")%', setup(113), 113).status).toBe("resolved");
    expect(run('PRINTFORML %SEXWORDS_K113("JY")%', setup(111), 111).status).toBe("unsupported");
    expect(run("PRINTFORML %K9_CALL_OF_SEX()%", setup(135), 135).lines[0]?.text).toBe("他");
    const alice = setup(17);
    alice.charas[102] = { ...setup(102).charas[102]!, callName: "神绮" };
    expect(run("PRINTFORML %K17_CNAME(102)%", alice).lines[0]?.text).toBe("神绮大人");
    const voices = run('PRINTFORML %K17_快乐_娇喘声(K17C_攻向_撒娇系,8000,K17C_部位V)%\nPRINTFORML %K17_娇喘_绝顶(K17C_受向_撒娇系,K17C_部位V,"尾")%', alice);
    expect(voices.status).toBe("resolved");
    expect(voices.lines).toHaveLength(2);
    expect(voices.lines[1]?.text).toContain("尾");
  });

  it("reads the selected style on the walk but only commits numeric bookkeeping offline", () => {
    const source = `CALL K17_SET_AUTO_PVOICE(K17_GRT_EX(),K17C_部位V,K17C_受向_撒娇系)
PRINTFORML %K17_GT(3)% %K17_AUTO_PVOICE()% %K17_AP_NUM(2,1)% %K17_AP_DEC(1)%`;
    const state = setup();
    const slot = state.charas[17]!.state;
    slot.TALENT[TALENT_ID.心情] = 1;
    const a = run(source, state);
    const b = run(source, withAiPresentation(state, true));
    expect(a.status).toBe("resolved");
    expect(a.lines[0]?.text).toMatch(/^你好 /);
    expect(a.lines[0]?.text).not.toMatch(/%|undefined|HPH/);
    expect(a.lines).toEqual(b.lines);
    expect(a.effects).toMatchObject([{ kind: "alice-voice", style: 2, part: 1, rank: 1, counted: true }]);
    expect(b.effects).toEqual([]);
    expect(slot.CFLAG[CFLAG_ID.K17_语气类型]).toBeUndefined();
    const after = applyKojoEffects(state, a.effects).charas[17]!.state.CFLAG;
    expect(after[CFLAG_ID.K17_语气类型]).toBe(2);
    expect(after[CFLAG_ID.K17_语气次数起点 + 2]).toBe(1);
    expect(applyKojoEffects(withAiPresentation(state, true), a.effects).charas[17]!.state.CFLAG).toEqual(slot.CFLAG);
  });

  it("preserves omitted arguments, enforces the order of equipment overrides and clamps counts", () => {
    const state = setup();
    const slot = state.charas[17]!.state;
    slot.CFLAG[CFLAG_ID.K17_语气亲密度] = 6;
    slot.CFLAG[CFLAG_ID.K17_语气部位] = -1;
    slot.CFLAG[CFLAG_ID.K17_语气次数起点 + 4] = 10000;
    slot.TEQUIP[TEQUIP_ID.縄] = 1;
    slot.TEQUIP[TEQUIP_ID.新妻PLAY] = 1;
    slot.TCVAR[TCVAR_ID.强行] = 1;
    const result = run("CALL K17_SET_AUTO_PVOICE(,,2)\nCALL K17_SET_AUTO_PVOICE(,51)\nPRINTFORML %K17_AUTO_PVOICE()%", state);
    expect(result.effects).toMatchObject([
      { style: 4, part: -1, rank: 6, counted: true }, { style: 4, part: 51, rank: 6, counted: false },
    ]);
    const after = applyKojoEffects(state, result.effects).charas[17]!.state;
    expect(after.CFLAG[CFLAG_ID.K17_语气次数起点 + 4]).toBe(10000);
  });

  it("keeps the author's anger forecast separate from actual settlement", () => {
    const state = setup();
    const target = state.charas[17]!;
    const frame = beginKojoExecutionFrame(state, 0, 17, 300);
    frame.sourceByChara[17] = { [SOURCE_ID.反感]: 1000, [SOURCE_ID.恐怖]: 400 };
    target.state.MAXBASE[BASE_ID.憤怒] = 500;
    target.state.MAXBASE[BASE_ID.理性] = 1000;
    target.state.BASE[BASE_ID.理性] = 1000;
    target.state.ABL[ABL_ID.従順] = 0;
    setTflag(state, TFLAG_ID.COMABLE管理, 1);
    const before = structuredClone(target.state);
    const sources = frame.sourceByChara[17]!;
    expect(emotionSourceWeight(target, sources, "favor") - emotionSourceWeight(target, sources, "alice-preview")).toBe(50);
    expect(aliceAnger(state, target, target).value).toBe(1);
    const r = run("#DIM iAnger\niAnger = K17_CHECK_ANGER_COM(TARGET)\nIF iAnger\nPRINTFORML 生气\nENDIF", state);
    expect(r.lines.map(line => line.text)).toEqual(["生气"]);
    expect(target.state).toEqual(before);
    target.state.CUP[PALAM_ID.反感] = 2000;
    expect(aliceAnger(state, target, target).value).toBe(4);
    setTflag(state, TFLAG_ID.COMABLE管理, 2);
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(aliceAnger(state, target, target)).toEqual({ value: 0 });
  });

  it("uses bounded seeded text with all 99 banks and all supported styles", () => {
    const state = setup();
    expect(Object.keys(ALICE_VOICE)).toHaveLength(99);
    const speaker = state.charas[17]!.state;
    const draw = () => {
      const rng = createRng(439);
      const out: string[] = [];
      for (let style = 0; style < 8; style++) {
        for (const part of [-2,-1,0,1,2,3,4,5,6,50,51,52,53,54,55]) {
          speaker.CFLAG[CFLAG_ID.K17_语气类型] = style;
          speaker.CFLAG[CFLAG_ID.K17_语气部位] = part;
          const word = aliceVoice("K17_AUTO_PVOICE", [], { state, charaNum: 17, rng });
          expect(word).toBeTruthy();
          expect(word).not.toMatch(/undefined|%|HPH/);
          out.push(word!);
        }
      }
      return out;
    };
    expect(draw()).toEqual(draw());
    const options = { charaNum: 17, state, rng: { ...createRng(0), int: () => 0 } };
    expect(aliceVoice("K17_AP_NUM", ["32"], options)).toBeTruthy();
    expect(aliceVoice("K17_AP_NUM", ["33"], options)).toBeNull();
  });

  it("recognizes only scoped CASE constants and evaluates the numeric range boundary", () => {
    const source = `SELECTCASE 6
CASE IS >= K17C_恋慕
PRINTFORML %K17_HEART(2)% %K17_BLUSH()% %K17_HEART2()%
ENDSELECT`;
    expect(run(source).lines[0]?.text).toBe("❤❤ /// ♥");
    expect(run(source, setup(30), 30).status).toBe("unsupported");
    expect(run("SELECTCASE 1\nCASE [[霊夢]], [[早苗]]\nPRINTFORML 已相遇\nENDSELECT").lines[0]?.text).toBe("已相遇");
    expect(run("SELECTCASE 1\nCASE [[饭团]]\nPRINTFORML 不应通过\nENDSELECT").status).toBe("unsupported");
  });

  it.each(["饭团", "飯団", "おにぎり"])("matches the same recipe from %s without a second dish flag", name => {
    const state = setup(42);
    state.dish = seedDish({ name, type: "軽食" });
    const result = run("SELECTCASE FLAG:料理\nCASE [[饭团]]\nPRINTFORML 好吃\nENDSELECT", state, 42);
    expect(result.lines[0]?.text).toBe("好吃");
    expect(state.flagStore[FLAG_ID.料理]).toBeUndefined();
  });

  it("resolves generated choices without exposing placeholder text", () => {
    const result = run('PRINTFORML %K65_AEGI("控えめ",3)%', setup(65), 65);
    expect(result.status).toBe("resolved");
    expect(result.lines[0]?.text).not.toMatch(/HPH|undefined|%/);
    for (const [id, key, bank] of [[70, "喘ぎ：小", KOSUZU_VOICE], [83, "単刺激", KISUME_VOICE]] as const) {
      const voice = run(`PRINTFORML %M_KOJO_K${id}_AUTO("${key}")%`, setup(id), id);
      expect(bank[key]).toContain(voice.lines[0]?.text);
      expect(run(`PRINTFORML %M_KOJO_K${id}_AUTO("__proto__")%`, setup(id), id).status).toBe("unsupported");
    }
  });

  it.each(["CALL K17_SET_AUTO_PVOICE(3,2,90)", "PRINTFORML %K17_AP_NUM(99)%", "PRINTFORML %K17_HEART(UNKNOWN)%"])(
    "drops all earlier writes when the passage cannot be completed: %s", bad => {
      const result = run("CALL K17_SET_AUTO_PVOICE(6,2,1)\nPRINTFORML 前文\n" + bad);
      expect(result.status).toBe("unsupported");
      expect(result.effects).toEqual([]);
      expect(result.lines).toEqual([]);
    });
});
