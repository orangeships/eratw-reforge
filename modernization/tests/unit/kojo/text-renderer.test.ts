import { describe, expect, it } from "vitest";
import { seedDish } from "../../../runtime/state/dish.js";
import { setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import type { Rng } from "../../../runtime/command/types.js";
import {
  renderKojoText,
  selectTextrAlternatives,
  substituteKojoCallNames,
  substituteKojoStateFormatters,
  substituteKojoStringLocals,
} from "../../../runtime/kojo/text-renderer.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../../runtime/state/index.js";

function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: {
      charaNum: 0,
      callName: "Player",
      location: "home",
      state: emptyCharaSlotState(),
    },
    charas: {
      1: {
        charaNum: 1,
        callName: "Target",
        location: "home",
        state: emptyCharaSlotState(),
      },
      2: {
        charaNum: 2,
        callName: "百百世",
        location: "home",
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

function sequenceRng(picks: readonly number[], calls: number[]): Rng {
  let cursor = 0;
  return {
    next: () => 0,
    int: (max) => {
      calls.push(max);
      return picks[cursor++] ?? 0;
    },
    pick: <T>(values: readonly T[]) => values[0]!,
  };
}

describe("KOJO text renderer", () => {
  it("resolves names from the current meal, served item and home map", () => {
    const current = state();
    const options = { state: current, charaNum: 1 };
    current.homeLocation = "神社:居間";
    current.dish = seedDish({ name: "饭团", type: "主食" });
    setTflag(current, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, 51);
    expect(substituteKojoStateFormatters("%GET_MAPNAME(MAIN_MAP)%的%DISHNAME_TR()%搭配%ITEMNAME_TR((TFLAG:194))%", options))
      .toBe("博麗神社的饭团搭配浊酒");
    current.dish = null;
    expect(substituteKojoStateFormatters("%DISHNAME_TR()%%ITEMNAME_TR(LOCAL:2)%", options))
      .toBe("%DISHNAME_TR()%%ITEMNAME_TR(LOCAL:2)%");
  });

  it("honors Youmu and Parsee's independent name conditions, Orin's address and K2's two draws", () => {
    const current = state();
    const calls: number[] = [];
    for (const charaNum of [23, 60]) current.charas[charaNum] = { charaNum, location: "home", state: emptyCharaSlotState() };
    const options = { state: current, charaNum: 60, rng: sequenceRng([0, 0], calls) };
    current.master.state.TALENT[TALENT_ID.性別] = 2;
    const names = '%K23_CALLNAME("先生")% %K60_MASTER()% %K36_BOYO()%';
    expect(substituteKojoStateFormatters(names, options)).toBe("Player先生 Player桑 小哥哥");
    current.charas[23]!.state.CFLAG[CFLAG_ID.K23_记忆] = 64;
    current.charas[60]!.state.TALENT[TALENT_ID.思慕] = 1;
    expect(substituteKojoStateFormatters(names, options)).toBe("夫君先生 Player 小哥哥");
    expect(substituteKojoStateFormatters("%K2_BREASTS_DESCRIPTION()%", { ...options, charaNum: 2 }))
      .toBe("柔软的乳房");
    expect(calls).toEqual([3, 2]);
  });

  it("materialises diary numeric frame locals instead of leaking PAGECOUNT", () => {
    expect(substituteKojoStringLocals(
      "PAGE.%PAGENUM% / PAGE.{PAGECOUNT}",
      { namedLocals: { PAGENUM: 9, PAGECOUNT: 2 } },
    )).toBe("PAGE.9 / PAGE.2");
  });
  it("supports ordinary, verbatim, and adjacent TEXTR calls", () => {
    const calls: number[] = [];
    const rng = sequenceRng([1, 0, 1], calls);

    expect(selectTextrAlternatives(
      'A%TEXTR("left/right")%B%TEXTR(@"up/down")%C%TEXTR("shown/")%D',
      rng,
    )).toBe("ArightBupCD");
    expect(calls).toEqual([2, 2, 2]);
  });

  it("selects before resolving nested CALLNAME tokens", () => {
    const calls: number[] = [];
    const text = renderKojoText(
      '%TEXTR(@"%UNKNOWN_HELPER()%/%CALLNAME:MASTER%和%CALLNAME:[[百百世]]%")%',
      {
        state: state(),
        charaNum: 1,
        rng: sequenceRng([1], calls),
      },
    );

    expect(text).toBe("Player和百百世");
    expect(calls).toEqual([2]);
  });

  it("resolves direct aliases, target, and numeric references consistently", () => {
    expect(substituteKojoCallNames(
      "%CALLNAME:PLAYER%/%CALLNAME:TARGET%/%CALLNAME:2%/%CALLNAME:[[未加载角色]]%/%CALLNAME:CLIENT_ID%",
      {
        state: state(),
        charaNum: 1,
        aliases: { CLIENT_ID: "Client" },
      },
    )).toBe("Player/Target/百百世/未加载角色/Client");
  });

  it("resolves Alice's K17_CNAME helper instead of leaking a formatter token", () => {
    const options = { state: state(), charaNum: 1, rng: sequenceRng([], []) };
    expect(renderKojoText("%K17_CNAME()%，过来一下。", options)).toBe("Player，过来一下。");
    expect(renderKojoText("[K17_CNAME()]，过来一下。", options)).toBe("Player，过来一下。");
  });

  it("leaves unsupported and malformed formatter calls for final validation", () => {
    const calls: number[] = [];
    const rng = sequenceRng([], calls);
    expect(selectTextrAlternatives('%TEXTR("A","B")%', rng))
      .toBe('%TEXTR("A","B")%');
    expect(renderKojoText("%COND_STR(@\"x\", 1)%", {
      state: state(),
      charaNum: 1,
      rng,
    })).toBe("%COND_STR(@\"x\", 1)%");
    expect(calls).toEqual([]);
  });

  it("renders source-backed anatomy formatters", () => {
    const gameState = state();
    gameState.master.state.TALENT[2] = 2;
    gameState.charas[1]!.state.TALENT[2] = 1;

    expect(substituteKojoStateFormatters(
      "%TINKO(PLAYER)%/%TINKO(TARGET)%/%SLIT(TARGET)%/%OPPAI_DESCRIPTION(TARGET)%/%NIPPLE_DESCRIPTION(TARGET)%",
      { state: gameState, charaNum: 1 },
    )).toBe("肉棒/肉棒/小穴/乳房/蓓蕾");
  });

  it("renders the source-backed common formatter family used by overseas kojo", () => {
    const calls: number[] = [];
    const gameState = state();
    expect(substituteKojoStateFormatters(
      '%SPLIT_G("甲:乙")%/%FSYN_CN("抽插")%/%MOAN_CN("m",,2)%/' +
        '%SAMEN_DESCRIPTION(,1)%/%HE_SHE_CN(MASTER,1)%/' +
        '%SPLIT_M("啾:嗯:唔", "...", 2)%',
      { state: gameState, charaNum: 1, rng: sequenceRng([], calls) },
    )).toBe("甲/抽插/哼,哼/子种汁/她/啾...嗯");
  });

  it("renders K2 expression variation and PANTSNAME through state-backed adapters", () => {
    const gameState = state();
    expect(substituteKojoStateFormatters(
      '%K2_EXPRESSION_VARIATION("PENIS")%',
      { state: gameState, charaNum: 1, rng: sequenceRng([], []) },
    )).toBe("肉棒");
    expect(substituteKojoStateFormatters(
      "%PANTSNAME(EQUIP:TARGET:下半身内衣２, TARGET,1)%",
      { state: gameState, charaNum: 1 },
    )).not.toContain("PANTSNAME");
  });

  it("resolves nested common formatter calls from the inside out", () => {
    expect(substituteKojoStateFormatters(
      '%SPLIT_G(@"击打%FSYN_CN("抽插")%:备用")%',
      { state: state(), charaNum: 1, rng: sequenceRng([], []) },
    )).toBe("击打抽插");
    expect(substituteKojoStateFormatters(
      '%SPLIT_G(@"你的%TINKO(MASTER)%:她的%SLIT(TARGET)%")%',
      { state: state(), charaNum: 1, rng: sequenceRng([], []) },
    )).not.toContain("%");
  });

  it("renders COND_STR only through an explicit runtime predicate bridge", () => {
    expect(substituteKojoStateFormatters(
      '%COND_STR(@"可见", TALENT:恋慕)%/%COND_STR("隐藏", 0)%',
      {
        state: state(),
        charaNum: 1,
        rng: sequenceRng([], []),
        evaluateCondition: (raw) => raw === "TALENT:恋慕",
      },
    )).toBe("可见/");
  });
});

describe("@HIP — verbatim EVENT_MESSAGE.ERB:516 port", () => {
  function hipState(setup?: (s: GameState) => void): GameState {
    const s = state();
    s.charas[1]!.state.TALENT[108] = 0; // ヒップサイズ 並臀
    s.charas[1]!.state.TALENT[100] = 0; // 体型 標準
    setup?.(s);
    return s;
  }

  it("rolls the ELSEIF RAND:5 gate twice before the adjective and noun rolls", () => {
    const calls: number[] = [];
    const rng = sequenceRng([0, 0, 0, 0], calls);
    // 欲情 0 short-circuits the first IF without a RAND:4 roll, but each
    // ELSEIF leads with !RAND:5, so Emuera still consumes both rolls.
    expect(substituteKojoStateFormatters("%HIP(TARGET)%", {
      state: hipState(),
      charaNum: 1,
      rng,
    })).toBe("洋溢着少女气息的紧致屁股");
    expect(calls).toEqual([5, 5, 10, 7]);
  });

  it("maps every ヒップサイズ tier onto its adjective and noun pool", () => {
    const cases: ReadonlyArray<{
      hip: number;
      bodyType?: number;
      adjective: string;
      noun: string;
      calls: number[];
      picks: readonly number[];
    }> = [
      // < -1 → RAND(0,13);hip<0 noun pool (6)
      { hip: -3, adjective: "犹如去壳鸡蛋般白嫩的", noun: "屁屁", calls: [5, 5, 13, 6], picks: [0, 0, 0, 0] },
      // == -1 → RAND(5,20);pool idx 1
      { hip: -1, adjective: "娇小可爱的", noun: "屁股", calls: [5, 5, 15, 6], picks: [0, 0, 0, 1] },
      // == 0 → RAND(13,23);offset 9 → arm 22;hip<2 pool idx 6
      { hip: 0, adjective: "雪白水润的", noun: "翘臀", calls: [5, 5, 10, 7], picks: [0, 0, 9, 6] },
      // == 1 → RAND(13,31);offset 10 → arm 23
      { hip: 1, adjective: "肉肉的", noun: "屁股", calls: [5, 5, 18, 7], picks: [0, 0, 10, 0] },
      // 2..3 → RAND(23,38);offset 21 → arm 44;else-pool idx 5
      { hip: 3, adjective: "夺走人理性的巨大", noun: "肥臀", calls: [5, 5, 15, 7], picks: [0, 0, 21, 5] },
      // >= 4 → RAND(23,50);offset 24 → arm 47;else-pool idx 4
      { hip: 5, adjective: "仿佛将人吸住的超大", noun: "肉尻", calls: [5, 5, 27, 7], picks: [0, 0, 24, 4] },
      // 幼儿体型 (100 == -2) + hip <= -2 shrinks the noun pool to 5
      { hip: -2, bodyType: -2, adjective: "娇小的", noun: "俏臀", calls: [5, 5, 13, 5], picks: [0, 0, 3, 4] },
    ];
    for (const c of cases) {
      const calls: number[] = [];
      const rng = sequenceRng(c.picks, calls);
      expect(substituteKojoStateFormatters("%HIP(TARGET)%", {
        state: hipState((s) => {
          s.charas[1]!.state.TALENT[108] = c.hip;
          if (c.bodyType !== undefined) s.charas[1]!.state.TALENT[100] = c.bodyType;
        }),
        charaNum: 1,
        rng,
      })).toBe(c.adjective + c.noun);
      expect(calls).toEqual(c.calls);
    }
  });

  it("gates the 欲情 prefix behind PALAMLV[4] and a RAND:4 roll", () => {
    const calls: number[] = [];
    const rng = sequenceRng([0, 0, 0], calls);
    expect(substituteKojoStateFormatters("%HIP(TARGET)%", {
      state: hipState((s) => {
        s.charas[1]!.state.PALAM[11] = 10000; // 欲情 == PALAMLV[4]
      }),
      charaNum: 1,
      rng,
    })).toBe("浮现出晶莹汗珠、洋溢着少女气息的紧致屁股");
    // The 欲情 IF hit, so the ELSEIF RAND:5 rolls never happen.
    expect(calls).toEqual([4, 10, 7]);
  });

  it("keeps rolling the ELSEIF chain when the RAND:4 roll misses", () => {
    const calls: number[] = [];
    const rng = sequenceRng([1, 0, 0, 0, 0], calls);
    expect(substituteKojoStateFormatters("%HIP(TARGET)%", {
      state: hipState((s) => {
        s.charas[1]!.state.PALAM[11] = 10000;
      }),
      charaNum: 1,
      rng,
    })).toBe("洋溢着少女气息的紧致屁股");
    expect(calls).toEqual([4, 5, 5, 10, 7]);
  });

  it("expands the レオタード prefix's nested SHOW_下半身内衣 token", () => {
    const calls: number[] = [];
    const rng = sequenceRng([0, 0, 0], calls);
    const out = substituteKojoStateFormatters("%HIP(TARGET)%", {
      state: hipState((s) => {
        s.charas[1]!.state.PALAM[11] = 10000;
        s.charas[1]!.state.EQUIP[9] = 1; // レオタード
      }),
      charaNum: 1,
      rng,
    });
    // The nested %SHOW_下半身内衣(1,3)% token resolves through the clothing
    // pass (empty outfit → empty layer name here).
    expect(out).toContain("紧贴着湿透");
    expect(out).not.toContain("%SHOW_");
    expect(calls).toEqual([4, 10, 7]);
  });

  it("renders the 出産経験 prefix with the TOKANJIT numeral", () => {
    const calls: number[] = [];
    const rng = sequenceRng([0, 0, 0], calls);
    expect(substituteKojoStateFormatters("%HIP(TARGET)%", {
      state: hipState((s) => {
        s.charas[1]!.state.TALENT[108] = -1; // <= 0 gate
        s.charas[1]!.state.EXP[81] = 2; // 出産経験
      }),
      charaNum: 1,
      rng,
    })).toBe("很难想象属于两个孩子母亲、娇小可爱的屁屁");
    expect(calls).toEqual([5, 15, 6]);
  });

  it("keeps TOKANJIT's non-abbreviated 一十 form for two-digit births", () => {
    const rng = sequenceRng([0, 0, 0], []);
    expect(substituteKojoStateFormatters("%HIP(TARGET)%", {
      state: hipState((s) => {
        s.charas[1]!.state.TALENT[108] = -1;
        s.charas[1]!.state.EXP[81] = 12;
      }),
      charaNum: 1,
      rng,
    })).toContain("很难想象属于一十二个孩子母亲、");
  });

  it("renders the 乳品质提升 prefix when the second ELSEIF arm hits", () => {
    const calls: number[] = [];
    const rng = sequenceRng([0, 0, 0, 0], calls);
    expect(substituteKojoStateFormatters("%HIP(TARGET)%", {
      state: hipState((s) => {
        s.charas[1]!.state.TALENT[108] = 1; // > 0 gate
        s.charas[1]!.state.CFLAG[904] = 1; // 乳品质提升 (乳ランクアップ)
      }),
      charaNum: 1,
      rng,
    })).toBe("怀孕后更显媚惑、洋溢着少女气息的紧致屁股");
    expect(calls).toEqual([5, 5, 18, 7]);
  });

  it("skips the prefix arm when ARG:1 is 0", () => {
    const calls: number[] = [];
    const rng = sequenceRng([0, 0], calls);
    expect(substituteKojoStateFormatters("%HIP(TARGET,0)%", {
      state: hipState(),
      charaNum: 1,
      rng,
    })).toBe("洋溢着少女气息的紧致屁股");
    expect(calls).toEqual([10, 7]);
  });

  it("resolves PLAYER/MASTER subjects and stays fail-closed without rng", () => {
    const calls: number[] = [];
    const rng = sequenceRng([0, 0, 0, 0], calls);
    const s = hipState();
    s.master.state.TALENT[108] = 5;
    expect(substituteKojoStateFormatters("%HIP(PLAYER)%", {
      state: s,
      charaNum: 1,
      rng,
    })).toBe("肉肉的屁股");
    expect(substituteKojoStateFormatters("%HIP(TARGET)%", {
      state: hipState(),
      charaNum: 1,
    })).toBe("%HIP(TARGET)%");
  });
});
