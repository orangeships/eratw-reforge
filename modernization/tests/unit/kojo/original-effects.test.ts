import { describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { createAgentRuntimeState } from "../../../runtime/agent/init.js";
import { buildBodyInfo } from "../../../runtime/state/body-info.js";
import { CSTR_ID } from "../../../runtime/state/kojo-strings.js";
import { EXP_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { recordFirstKiss } from "../../../runtime/state/kiss.js";
import { createRng } from "../../../runtime/command/rng.js";
import { applyKojoEffects, applyKojoEffectsInPlace } from "../../../runtime/kojo/effects.js";
import { resolveKojoNodeDetailed, resolveKojoNodeWithChoices } from "../../../runtime/kojo/static-router.js";
import { mergeIraiKojoResolutions } from "../../../runtime/kojo/irai-kojo.js";
import { cloneGameState, emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { allowOriginalEffects, withAiPresentation } from "../../../runtime/state/original-effects.js";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc } from "../../../importer/kojo/parser.js";
import type { KojoStagedEffect } from "../../../runtime/kojo/types.js";

function setup() {
  const state = buildSeededGameState();
  state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
  state.agentRuntime = createAgentRuntimeState();
  state.money = 10;
  return state;
}

function compile(body: string, name = "@F") {
  return parseFunc(extractFuncs(name + "\n" + body + "\n")[0]!).body;
}

describe("original authored settlement and AI presentation", () => {
  it.each([false, true])("adds the author's history without re-awarding the kiss (AI %s)", ai => {
    const s = withAiPresentation(setup(), ai);
    s.master.callName = "旅人";
    const target = s.charas[1]!;
    target.location = "神社:境内";
    s.time.dayIndex = 124;
    target.state.TALENT[TALENT_ID.キス未経験] = 1;
    recordFirstKiss(s, target, 0);
    const expected = structuredClone(s.firstKissHistory);
    const tree = compile(`CSTR:1:初吻喪失履歴 = %PRINT_DATE_F(DAY)%、在%NAME_FROM_PLACE(CFLAG:1:現在位置)%与%CALLNAME:MASTER%初吻
PRINTFORML 「今天的事要记住哦。」`);
    const r = resolveKojoNodeDetailed(tree, 1, s, createRng(1));
    expect(r.status).toBe("resolved");
    expect(s.kojoStrings?.cstr).toBeUndefined();
    const after = applyKojoEffects(s, r.effects);
    const text = "第2年 春之月1日、在境内与旅人初吻";
    expect(after.kojoStrings?.cstr?.[1]?.[CSTR_ID.初吻喪失履歴]).toBe(text);
    expect(JSON.stringify(buildBodyInfo(after, 1))).toContain(text);
    expect(after.firstKissHistory).toEqual(expected);
    expect(after.charas[1]!.state).toEqual(target.state);
    expect(after.charas[1]!.state.EXP[EXP_ID.愛情経験]).toBe(10);
  });

  it("round-trips the speaker's own title through append, template and live line rendering", () => {
    const s = setup(); s.master.callName = "旅人";
    const r = resolveKojoNodeDetailed(compile(`MASTERNAME:1 = %CALLNAME:MASTER%
MASTERNAME:1 += "大人"
CSTR:1:20 '= "咱"
LOCALS = %MASTERNAME:1%归来
PRINTFORML %LOCALS%
PRINTFORML 「%MASTERNAME:1%、%CSTR:1:20%等你好久了。」
PRINTFORML %MASTERNAME:2%`), 1, s, createRng(2));
    expect(r.status).toBe("resolved");
    expect(r.lines.map(l => l.text)).toEqual(["旅人大人归来", "「旅人大人、咱等你好久了。」", "旅人"]);
    const after = applyKojoEffects(s, r.effects);
    expect(after.displayNames?.[1]?.[0]).toBe("旅人大人");
    expect(after.kojoStrings?.cstr?.[1]?.[20]).toBe("咱");
  });

  it.each([
    "CSTR:1:初吻喪失履歴 = %UNKNOWN_DATE(DAY)%",
    "CSTR:1:初吻喪失履歴 = %UNKNOWN_TEXT%",
    "CSTR:99:初吻喪失履歴 = 缺少角色",
    "RESULTS:1 = %LOCALS:(RESULT:13)%",
    "RESULTS = 未解析_{TRANSAFTER}",
    "MASTERNAME:1 += %RESULTS%",
  ])("rolls back earlier text and staged writes when %s cannot be resolved", statement => {
    const s = setup();
    const r = resolveKojoNodeDetailed(compile("MONEY += 12\nPRINTFORML 不应提交\n" + statement), 1, s, createRng(3));
    expect(r).toMatchObject({ status: "unsupported", effects: [], lines: [] });
    expect(s.money).toBe(10);
  });

  it.each(["off", "presentation", "agent"])("keeps only consistent pre-command dialogue in %s", mode => {
    const s = withAiPresentation(setup(), mode === "presentation");
    s.agentRuntime!.settings.masterEnabled = mode === "agent";
    const probe = (code: number, extra = "") => resolveKojoNodeDetailed(
      compile(`TFLAG:192 = ${code}\n${extra}\nPRINTFORML 回答`, "@M_KOJO_SUCCESS_COM_K1_356"),
      1, s, createRng(1), [], { commandSuccess: true },
    );
    expect(probe(0).lines.map(line => line.text)).toEqual(["回答"]);
    expect(probe(0, "WAIT").lines.map(line => line.text)).toEqual(["回答"]);
    for (const result of [probe(-1), probe(1)]) {
      if (mode === "off") {
        expect(result.status).toBe("resolved");
        expect(result.effects).toHaveLength(1);
        expect(result.lines).toHaveLength(1);
      } else expect(result).toMatchObject({ status: "gated", lines: [], effects: [] });
    }
    for (const call of ["CALL UNKNOWN_CHECK", "CALLFORM UNKNOWN_{LOCAL}", "CALL ASK_YN", "INPUT"]) {
      expect(probe(-1, call), call).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    }
  });

  it("matches strings by actual text and accepts an authored trailing delimiter", () => {
    const r = resolveKojoNodeDetailed(compile(`IF GROUPMATCH("甲虫", "蝴蝶", "蜻蜓",)
  PRINTFORML 不该选
ELSEIF GROUPMATCH("甲虫", "蜜蜂", "甲虫",)
  PRINTFORML 选中
ENDIF`), 1, setup(), createRng(2));
    expect(r.lines.map(l => l.text)).toEqual(["选中"]);
  });

  it.each([[false, false, true], [true, false, false], [false, true, false], [true, true, false]])(
    "keeps text with AI %s, L2 %s and original numeric changes %s", (ai, l2, original) => {
      const state = withAiPresentation(setup(), ai!);
      state.agentRuntime!.settings.masterEnabled = l2!;
      expect(allowOriginalEffects(cloneGameState(state))).toBe(original);
      const tree = compile(`MONEY += 12
IF MONEY == 22
  CALL HPH_PRINT,@"欢迎回来HPH","L"
ENDIF
MASTERNAME:1 = 旅人`);
      const read = resolveKojoNodeDetailed(tree, 1, state, createRng(1));
      expect(read.status).toBe("resolved");
      expect(read.lines.map((line) => line.text)).toEqual(["欢迎回来❤"]);
      expect(read.effects.map((effect) => effect.kind)).toEqual(original ? ["add", "display-name"] : ["display-name"]);
      expect(state.money).toBe(10);
      const result = applyKojoEffects(state, read.effects);
      expect(result.money).toBe(original ? 22 : 10);
      expect(result.displayNames?.[1]?.[0]).toBe("旅人");
      expect(withAiPresentation(state, false)).not.toHaveProperty("aiPresentationActive");
    },
  );

  it("commits dialogue memory but rechecks previously staged numeric writes on a live switch", () => {
    const state = withAiPresentation(setup(), true);
    const effects: KojoStagedEffect[] = [
      { kind: "add", target: { ns: "MONEY", scope: "GLOBAL", id: 0 }, value: 20, line: 1 },
      { kind: "memory", charaNum: 1, key: "first", memory: "FIRSTTIME" },
      { kind: "add", target: { ns: "TIME", scope: "GLOBAL", id: 0 }, value: 60, line: 2 },
      { kind: "fish-ledger", field: "count", fishId: 1, op: "add", value: 1, line: 3 },
    ];
    const tick = state.time.tickValue;
    applyKojoEffectsInPlace(state, effects);
    expect(state.money).toBe(10);
    expect(state.time.tickValue).toBe(tick);
    expect(state.kojoMemory?.[1]?.firstTime.first).toBe(true);
    expect(state.fishingGear).toBeUndefined();
    expect(applyKojoEffects(withAiPresentation(state, false), effects).money).toBe(30);
  });

  it("keeps both choices, commits the selected result once and discards an unsafe sibling hook", () => {
    const state = setup();
    const tree = compile(`PRINTL 要接下委托吗？
CALL ASK_YN
IF RESULT == 0
  MONEY += 7
  PRINTL 接下了。
ELSE
  PRINTL 暂时不接。
ENDIF`);
    for (const ai of [true, false]) {
      const current = withAiPresentation(state, ai);
      const resolve = (choices: number[]) => resolveKojoNodeWithChoices(tree, 1, current, createRng(1), [], choices);
      expect(resolve([]).pending?.options).toHaveLength(2);
      expect(resolve([]).effects).toEqual([]);
      expect(resolve([1]).effects).toEqual([]);
      const accepted = resolve([0]);
      expect(accepted.lines.at(-1)?.text).toBe("接下了。");
      expect(applyKojoEffects(current, accepted.effects).money).toBe(ai ? 10 : 17);
      const unsafe = resolveKojoNodeDetailed(compile("IF UNKNOWN_HOST()\nPRINTL X\nENDIF"), 1, current, createRng(1));
      expect(mergeIraiKojoResolutions([accepted, unsafe])).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    }
    expect(state.money).toBe(10);
  });
});
