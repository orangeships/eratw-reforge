import { describe, expect, it } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc } from "../../../importer/kojo/parser.js";
import { resolveKojoNodeDetailed } from "../../../runtime/kojo/static-router.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, EQUIP_SLOT, MARK_ID, SAVEDATA_KEY, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { TOUCH_PART, setCurrentTouchRelation, shiftTouchHistory } from "../../../runtime/state/touch-state.js";
import { CSTR_ID } from "../../../runtime/state/kojo-strings.js";
import { resolveDiaryCall } from "../../../runtime/kojo/diary-call.js";
import { createTurnContext, setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function fresh(...ids: number[]) {
  const state = buildEmptyGameState();
  state.time.tickValue = 750;
  state.master.homeLocation = state.master.location = "神社:居間";
  for (const charaNum of ids) {
    state.charas[charaNum] = { charaNum, location: state.master.location, state: emptyCharaSlotState() };
  }
  return state;
}

function run(state: GameState, target: number, expression: string, ints: number[] = []) {
  const [fn] = extractFuncs("@F\nIF " + expression + "\nPRINTL yes\nELSE\nPRINTL no\nENDIF");
  const rng = { next: () => 0, int: (n: number) => { ints.push(n); return n - 1; }, pick: <T,>(a: readonly T[]) => a[0]! };
  return resolveKojoNodeDetailed(parseFunc(fn!).body, target, state, rng);
}

function render(state: GameState, id: number, body: string, page?: number) {
  const [fn] = extractFuncs("@F\n" + body);
  const rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };
  const frame = page === undefined ? undefined : resolveDiaryCall(page, undefined, "デイリー");
  return resolveKojoNodeDetailed(parseFunc(fn!).body, id, state, rng, frame?.args, frame?.context);
}

describe("4980 conditions in the static dialogue path", () => {
  it("ends FOR before the bound, keeps BREAK index and reads indirect LOCALs", () => {
    const state = fresh(36);
    state.pantsTemp = { 36: { 33: 1 } };
    const body = `#DIM 種類
FOR 種類,1,MAXPANTS
 IF PANTS_TEMP:36:種類
  BREAK
 ENDIF
NEXT
LOCAL:1 = 1
LOCAL:2 = 1
LOCAL:3 = 1
LOCAL:4 = 1
LOCAL:5 = 1
LOCAL:6 = 0
FOR LOCAL, 1, 5, 2
 SIF LOCAL:LOCAL
  LOCAL:6 ++
NEXT
FOR LOCAL:7, 4, 0, -2
 LOCAL:6 ++
NEXT
FOR LOCAL:8, 2, 2
 PRINTL unreachable
NEXT
IF LOCAL:6 == 4 && LOCAL:7 == 0 && LOCAL == 5 && LOCAL:8 == 2
 IF 種類 == 33
  PRINTL last piece
 ELSEIF 種類 == 34
  PRINTL empty
 ENDIF
ENDIF`;
    expect(render(state, 36, body).lines.map(line => line.text)).toEqual(["last piece"]);
    delete state.pantsTemp;
    expect(render(state, 36, body).lines.map(line => line.text)).toEqual(["empty"]);
    for (const expr of ["PANTS_TEMP:36:34", "PANTS_TEMP:99:0", "LOCAL:(-1)"]) {
      expect(run(state, 36, expr)).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    }
  });

  it("distinguishes explicit blank substitutions, empty command scratch and unbound slots", () => {
    const state = fresh(30);
    const body = `LOCALS '= "", "left", "right"
IF COM_STR != "active"
 PRINTFORML a%LOCALS:(TFLAG:193)%z
ENDIF`;
    expect(render(state, 30, body).lines[0]?.text).toBe("az");
    setTflag(state, TFLAG_ID.SELECTCOM的分岐, 2);
    expect(render(state, 30, body).lines[0]?.text).toBe("arightz");
    setTflag(state, TFLAG_ID.SELECTCOM的分岐, 3);
    expect(render(state, 30, body)).toMatchObject({ status: "unsupported", lines: [], effects: [] });
  });

  it("distinguishes the selected landlord, the recorded landlord and Eiki's private name", () => {
    const state = fresh(1, 30, 76, 80);
    state.homeLocation = "神社:居間";
    state.master.location = "命蓮寺:本堂";
    state.master.callName = "旅人";
    state.charas[1]!.callName = "灵梦";
    state.charas[76]!.callName = "小町";
    state.charas[80]!.callName = "阿求";
    const eiki = state.charas[30]!;
    eiki.location = state.master.location;
    expect(run(state, 30, "拠点_家主 == 1").lines[0]?.text).toBe("yes");
    const names = "PRINTFORML %CALLNAME:拠点_家主% %K30_C_NAME(CFLAG:1901)% %K30_C_NAME(80)% %K30_C_NAME(MASTER)%";
    expect(render(state, 30, names).lines[0]?.text).toBe("灵梦 灵梦桑 御阿礼之子 旅人桑");
    eiki.state.CFLAG[CFLAG_ID.K30_初遇家主] = 76;
    eiki.state.TALENT[TALENT_ID.恋慕] = 1;
    state.kojoStrings = { cstr: { 30: { [CSTR_ID.K30_私下称呼]: "阿旅" } } };
    expect(render(state, 30, names).lines[0]?.text).toBe("灵梦 小町 御阿礼之子 阿旅");
    state.charas[80]!.location = eiki.location;
    expect(render(state, 30, names).lines[0]?.text).toBe("灵梦 小町 阿求桑 旅人桑");
    state.displayNames = { 30: { 0: "访客" } };
    eiki.state.MARK[MARK_ID.反発刻印] = 1;
    expect(render(state, 30, names).lines[0]?.text).toBe("灵梦 小町 阿求桑 旅人桑");
  });

  it("reads both K30 diary dictionaries and follows only the author's missing-field defaults", () => {
    const state = fresh(30);
    state.master.callName = "旅人";
    const body = `#DIM PAGENUM
#DIM 日期
日期 = TOINT(K30_DIARY_DATA(PAGENUM, 0))
SPLIT PRINT_DATE_F(日期), " ", LOCALS
PRINTFORML %REPLACE(LOCALS:1, "月の", "月 ")% 星期%GET_DAY_CN(日期)% %K30_DIARY_DATA(PAGENUM, 1)%
PRINTFORML %K30_DIARY_DATA(PAGENUM, 3)%在%NAME_TR(K30_DIARY_DATA(PAGENUM, 4))%
SELECTCASE K30_DIARY_DATA(PAGENUM, 5)
 CASE "喜"
  PRINTFORML 记得
ENDSELECT`;
    const read = () => render(state, 30, body, 2).lines.map(line => line.text);
    expect(read()).toEqual(["春之月1日 星期一 多云", "旅人在那个地方"]);
    const cstr = { [CSTR_ID.K30_日记日期天气]: "[1:11/雪/][2:33/雨/]",
      [CSTR_ID.K30_日记称呼场所]: "[2:友人/神社/喜]" };
    state.kojoStrings = { cstr: { 30: cstr } };
    expect(read()).toEqual(["夏之月2日 星期五 雨", "友人在神社", "记得"]);
    cstr[CSTR_ID.K30_日记日期天气] = "[2:33/雨/";
    expect(render(state, 30, body, 2)).toMatchObject({ status: "unsupported", lines: [], effects: [] });
  });

  it("uses actual work hours and distinguishes a holiday from the end of a shift", () => {
    const state = fresh(30);
    const s = state.charas[30]!.state;
    s.BASE[BASE_ID.工作量] = 10;
    s.TCVAR[TCVAR_ID.工作結束] = 749;
    expect(run(state, 30, "CHARA_HOLIDAY(30) && !CHARA_HOLIDAY(30, 1)").lines[0]?.text).toBe("yes");
    s.TCVAR[TCVAR_ID.工作結束] = 750;
    expect(run(state, 30, "CHARA_HOLIDAY(TARGET)").lines[0]?.text).toBe("no");
    s.TCVAR[TCVAR_ID.工作開始] = -1;
    expect(run(state, 30, "CHARA_HOLIDAY(30, 1)").lines[0]?.text).toBe("yes");
  });

  it("prefers the event outfit to temporary and base clothes and refuses unknown custom outfits", () => {
    const state = fresh(42);
    const s = state.charas[42]!.state;
    s.CFLAG[CFLAG_ID.基本服装SET] = 8;
    s.CFLAG[CFLAG_ID.衣装一時変更] = 7;
    s.TCVAR[TCVAR_ID.EVENT_CLOTHING_SET] = 5;
    expect(run(state, 42, "CURRENT_CLOTHES_SET(42) == 5").lines[0]?.text).toBe("yes");
    delete s.TCVAR[TCVAR_ID.EVENT_CLOTHING_SET];
    expect(run(state, 42, "CURRENT_CLOTHES_SET(42) == 7").lines[0]?.text).toBe("yes");
    s.CFLAG[CFLAG_ID.衣装一時変更] = 100;
    expect(run(state, 42, "CURRENT_CLOTHES_SET(42) == 8")).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("reads six decimal decision digits and the original 1002x branch guard", () => {
    const state = fresh(31);
    const flags = state.charas[31]!.state.CFLAG;
    flags[CFLAG_ID.K31_选择履历] = 212121;
    flags[CFLAG_ID.K31_第一章] = 10000;
    flags[CFLAG_ID.K31_第二章] = 10010;
    expect(run(state, 31, "EVENT_CHECK_K31(10001) && EVENT_CHECK_K31(10004) && EVENT_CHECK_K31(10012)").lines[0]?.text).toBe("yes");
    expect(run(state, 31, "EVENT_CHECK_K31(10002)").lines[0]?.text).toBe("no");
    flags[CFLAG_ID.K31_第二章] = 10020;
    expect(run(state, 31, "EVENT_CHECK_K31(10022)").lines[0]?.text).toBe("no");
    flags[CFLAG_ID.K31_第一章] = 10020;
    expect(run(state, 31, "EVENT_CHECK_K31(10022)").lines[0]?.text).toBe("yes");
  });

  it("reads original simultaneous location, command and history predicates without reapplying contact", () => {
    const state = fresh(30, 31);
    state.charas[31]!.state.TALENT[TALENT_ID.恋人] = 1;
    state.turnContext = createTurnContext(61, 181);
    setCurrentTouchRelation(state, 0, 30, TOUCH_PART.Ｐ, TOUCH_PART.Ｖ);
    shiftTouchHistory(state);
    const old = structuredClone(state);
    expect(run(state, 30, 'WITH_恋人() == 1 && IS_SELECTCOM("正常位/後背位") && IS_PREVCOM("媚薬")').lines[0]?.text).toBe("yes");
    expect(run(state, 30, "MASTER_POSE(SET_V, SET_P, 1) == 30").lines[0]?.text).toBe("yes");
    expect(run(state, 30, "MASTER_POSE(SET_V, UNKNOWN, 1)").status).toBe("unsupported");
    expect(state).toEqual(old);
  });

  it("limits a K73 random choice to the eligible indices and evaluates FIRSTTIME in the draft", () => {
    const state = fresh(73, 40, 63);
    state.dlcSavedata = { [SAVEDATA_KEY.DAILY_EV28_壁ドン]: 1 };
    const calls: number[] = [];
    const old = structuredClone(state);
    const guard = 'K73_CRAND(6, "2TO4", 0, "5", DAILY_EV28_壁ドン && FIRSTTIME("壁ドン_会话")) == 5';
    const result = run(state, 73, guard, calls);
    expect(result.lines[0]?.text).toBe("yes");
    expect(calls).toEqual([3]);
    expect(result.effects).toMatchObject([{ kind: "memory", memory: "FIRSTTIME" }]);
    expect(run(state, 73, "K73_NET_TOGETHER() == 3").lines[0]?.text).toBe("yes");
    expect(run(state, 73, 'K73_CRAND(3, "1", NO_SUCH_TEST()) == 0')).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    expect(state).toEqual(old);
  });

  it("checks the speaker's equipment, day record and the pre-drink snapshot", () => {
    const state = fresh(11, 53, 70, 78);
    const s = state.charas[70]!.state;
    s.MAXBASE[BASE_ID.酒気] = 100;
    s.TCVAR[TCVAR_ID.K70_饮酒前酒气] = 51;
    state.charas[78]!.state.EQUIP[EQUIP_SLOT.外搭] = 1;
    state.charas[53]!.state.TCVAR[TCVAR_ID.発情] = 1;
    state.charas[11]!.state.TCVAR[TCVAR_ID.K11_当日记录] = 1;
    expect(run(state, 70, 'M_KOJO_K70_ALCOHOL_FACE(TCVAR:[[小铃]]:382) == "醉酒"').lines[0]?.text).toBe("yes");
    expect(run(state, 78, "!K78_ARMPIT_EXPOSURE() && K78_ARMPIT_EXPOSURE(TARGET, 1)").lines[0]?.text).toBe("yes");
    expect(run(state, 53, "IsHeat(TARGET)").lines[0]?.text).toBe("yes");
    expect(run(state, 11, "K11_VIRGINLOSSTODAY()").lines[0]?.text).toBe("yes");
  });
});
