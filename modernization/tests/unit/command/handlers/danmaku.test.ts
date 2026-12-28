import { describe, expect, it } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { comf480HandlerEntry } from "../../../../runtime/command/handlers/danmaku.js";
import { settleDanmakuBattleCore } from "../../../../runtime/state/danmaku.js";
import { MUSIC_SCORES, ownsMusicScore } from "../../../../runtime/state/music-scores.js";
import { danmakuAfter } from "../../../../runtime/kojo/danmaku-after.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { EMPTY_BATTLE_INPUT } from "../../../../runtime/state/danmaku-game.js";
import { danmakuConfigForCommand } from "../../../../runtime/state/danmaku-progress.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

const highRng = {
  next: () => 0,
  int: (max: number) => Math.max(0, max - 1),
  pick: <T,>(a: readonly T[]) => a[0]!,
};

function seedEligible() {
  const state = buildSeededGameState();
  state.master.callName = "主人公";
  state.master.location = "神社:境内";
  state.master.state.ABL[ABL_ID.战斗能力] = 5;
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.MAXBASE[BASE_ID.体力] = 2000;

  const targetState = emptyCharaSlotState();
  targetState.ABL[ABL_ID.战斗能力] = 1;
  targetState.ABL[ABL_ID.親密] = 2;
  targetState.BASE[BASE_ID.体力] = 2000;
  targetState.BASE[BASE_ID.気力] = 2000;
  targetState.MAXBASE[BASE_ID.体力] = 2000;
  state.charas[1] = {
    charaNum: 1,
    callName: "灵梦",
    location: "神社:境内",
    state: targetState,
  };
  return state;
}

function ctx(state: ReturnType<typeof seedEligible>, target = 1): CommandContext {
  return {
    state,
    actor: 0,
    target,
    commandNo: 480,
    rng: highRng,
    now: () => 1,
  };
}

describe("COM480 equipment and consumable loop", () => {
  it("grants a related series score at completed battle settlement", () => {
    const state = seedEligible();
    const rng = { next: () => 0, int: () => 0, pick: <T,>(values: readonly T[]) => values[0]! };
    const result = comf480HandlerEntry.handler({ ...ctx(state), rng });
    expect(result.outcome).toBe("ok");
    expect(MUSIC_SCORES.some(score => score.conditions.includes(1003) && ownsMusicScore(result.state, score.id))).toBe(true);
    expect(result.events.some(event => event.kind === "NARRATION" && event.text.includes("获得乐谱"))).toBe(true);
  });
  it("validates the staged armor and one-item choice before consuming anything", () => {
    const state = seedEligible();
    state.items = { 28: 1, 856: 2 };
    const withChoices = (...values: string[]): CommandContext => ({ ...ctx(state), promptAnswer: { kind: "pick_sequence", values } });
    expect(comf480HandlerEntry.prompt!(ctx(state))?.options.map(option => option.id)).toEqual(["gips:0", "gips:1", "gips:3", "gips:5", "cancel"]);
    expect(comf480HandlerEntry.prompt!(withChoices("gips:3"))?.options.map(option => option.id)).toContain("assist:856");
    for (const values of [["gips:3"], ["gips:10", "assist:856"], ["gips:3", "cancel"], ["gips:3", "assist:850"]]) {
      expect(comf480HandlerEntry.handler(withChoices(...values)).state).toEqual(state);
    }
    const result = comf480HandlerEntry.handler(withChoices("gips:3", "assist:856"));
    expect(result.outcome).toBe("ok");
    expect(result.state.items).toMatchObject({ 28: 1, 856: 1 });
    expect(result.state.time.tickValue).toBe(state.time.tickValue + 60);
    expect(state.items[856]).toBe(2);
  });

  it("matches the capped original Gips experience on victory and never rewards concession", () => {
    const strong = seedEligible();
    strong.charas[1]!.state.ABL[ABL_ID.战斗能力] = 5;
    const result = settleDanmakuBattleCore(strong, 1, { won: true, masterRemaining: 1, opponentRemaining: 0, turns: 5, log: [] }, { gipsLevel: 30 });
    expect(result.gipsExperience).toBe(45);
    expect(strong.master.state.EXP[EXP_ID.戦闘経験]).toBe(result.firstWinBonus + result.battleExp + 45);
    const defeat = settleDanmakuBattleCore(seedEligible(), 1, { won: false, masterRemaining: 0, opponentRemaining: 1, turns: 5, log: [] }, { gipsLevel: 5 });
    expect(defeat.gipsExperience).toBe(0);
  });

  it("consumes a time-assist item and commits actual deterministic TSP expenditure", () => {
    const state = seedEligible();
    state.master.state.ABL[ABL_ID.战斗能力] = 1;
    state.charas[1]!.state.ABL[ABL_ID.战斗能力] = 10;
    state.master.state.BASE[BASE_ID.TSP] = 500;
    state.items = { 870: 1 };
    const result = comf480HandlerEntry.handler({ ...ctx(state), promptAnswer: { kind: "pick_one", value: "assist:870" } });
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[870] ?? 0).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(0);
    expect(result.events.some(event => event.kind === "NARRATION" && event.text.includes("TSP 消耗 500"))).toBe(true);
  });

  it("awards Momiji's prototype before the next challenge after victory, without battle costs", () => {
    const state = seedEligible();
    const momiji = state.charas[1]!;
    momiji.charaNum = 65;
    state.charas = { 65: momiji };
    state.items = { 856: 1 };
    momiji.state.CFLAG[CFLAG_ID.弾幕勝負勝利] = 1;
    expect(comf480HandlerEntry.prompt!(ctx(state, 65))).toBeNull();
    const awarded = comf480HandlerEntry.handler(ctx(state, 65));
    expect(awarded.state.items).toMatchObject({ 403: 1, 856: 1 });
    expect(awarded.state.time.tickValue).toBe(state.time.tickValue);
    expect(awarded.state.charas[65]!.state.CFLAG[1800]).toBe(3);
    expect(comf480HandlerEntry.prompt!(ctx(awarded.state, 65))?.options.map(option => option.id)).toContain("gips:100");
  });
});

function suikaDuel(frames: number) {
  const state = seedEligible();
  state.master.state.ABL[ABL_ID.战斗能力] = 10;
  state.charas[10] = { ...structuredClone(state.charas[1]!), charaNum: 10, callName: "萃香" };
  state.danmakuBattle = {
    id: "suika", commandNo: 480, config: danmakuConfigForCommand(state, 480, 10)!,
    startedAtTick: state.time.tickValue,
    inputFrames: Array.from({ length: frames }, () => ({ ...EMPTY_BATTLE_INPUT, burst: true })),
  };
  return state;
}

function texts(result: { events: readonly { text?: string }[] }): string {
  return result.events.map((e) => e.text ?? "").join("\n");
}

describe("command/handlers/danmaku (COMF480)", () => {
  it("publishes the opponent's actual result branch with the command exactly once", () => {
    const state = seedEligible();
    state.charas[5] = { ...state.charas[1]!, charaNum: 5, callName: "桑尼" };
    state.danmakuBattle = {
      id: "sunny", commandNo: 480, config: danmakuConfigForCommand(state, 480, 5)!,
      startedAtTick: state.time.tickValue, inputFrames: [],
    };
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand({ type: "issue_command", commandNo: 480, target: 5 }, state, {
      catalog: cat, rng: highRng, now: () => 1,
      dialogueRouter: { collect: () => { throw Error("duplicate numeric command"); } } as never,
    });
    expect(result.commandKojoResolution?.status).toBe("resolved");
    expect(result.events.filter(e => e.kind === "DIALOGUE_LINE")).toMatchObject([{ charaNum: 5, text: "「唉嘿！」" }]);
    expect(danmakuAfter(state, 5, true, 4)?.lines[0]?.text).toContain("果然很强");
  });

  it("honors pack selection and disables unhandled result effects and their dialogue together", () => {
    const state = seedEligible();
    for (const id of [9, 120, 159]) state.charas[id] = { ...state.charas[1]!, charaNum: id };
    expect(danmakuAfter(state, 1, false, 1)).toBeUndefined();
    expect(danmakuAfter(state, 9, false, 3)?.lines[0]?.text).toContain("主人公");
    expect(danmakuAfter(state, 120, false, 1)?.lines[0]?.text).toContain("守护神兽");
    state.selectedKojoVariants = { 120: "1" };
    expect(danmakuAfter(state, 120, true, 4)?.lines[0]?.text).toContain("我认输");
    state.disabledKojo = { 120: true };
    expect(danmakuAfter(state, 120, true, 4)).toMatchObject({ status: "gated", lines: [], effects: [] });
    expect(danmakuAfter(state, 159, true, 4)).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    expect(danmakuAfter(state, 159, false, 4)?.effects).toMatchObject([{ kind: "add", value: 15 }]);
  });

  it("registerDailyHandlers includes 480", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(480)).toBe(true);
  });

  it("accepts an awake battle-capable target in a training room", () => {
    const state = seedEligible();
    expect(comf480HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  it("accepts 人間之里:中央広場, which upstream marks as battle-training capable", () => {
    const state = seedEligible();
    state.master.location = "人間之里:中央広場";
    state.charas[1]!.location = "人間之里:中央広場";
    expect(comf480HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  it("rejects non-training rooms", () => {
    const state = seedEligible();
    state.master.location = "神社:居間";
    const result = comf480HandlerEntry.execCheck!(ctx(state));
    expect(result.ok).toBe(false);
  });

  it("rejects sleeping, exhausted, or non-combat targets", () => {
    const sleeping = seedEligible();
    sleeping.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(comf480HandlerEntry.execCheck!(ctx(sleeping)).ok).toBe(false);

    const tired = seedEligible();
    tired.charas[1]!.state.TCVAR[TCVAR_ID.弾幕勝負不能] = 1;
    expect(comf480HandlerEntry.execCheck!(ctx(tired)).ok).toBe(false);

    const nonCombat = seedEligible();
    nonCombat.charas[1]!.state.ABL[ABL_ID.战斗能力] = 0;
    expect(comf480HandlerEntry.execCheck!(ctx(nonCombat)).ok).toBe(false);
  });

  it("allows Shinmyoumaru's zero starting skill but still enforces tiredness", () => {
    const state = seedEligible();
    state.charas[71] = { ...structuredClone(state.charas[1]!), charaNum: 71, callName: "针妙丸" };
    state.charas[71].state.ABL[ABL_ID.战斗能力] = 0;
    expect(comf480HandlerEntry.execCheck!(ctx(state, 71)).ok).toBe(true);
    state.charas[71].state.TCVAR[TCVAR_ID.弾幕勝負不能] = 1;
    expect(comf480HandlerEntry.execCheck!(ctx(state, 71)).ok).toBe(false);
  });

  it("rejects mismatched replay sessions without spending time or granting progress", () => {
    const state = suikaDuel(20);
    expect(comf480HandlerEntry.execCheck!(ctx(state, 1)).ok).toBe(false);
    state.danmakuBattle!.config.mode = "training";
    const result = comf480HandlerEntry.handler(ctx(state, 10));
    expect(result.outcome).toBe("blocked");
    expect(result.state.time.tickValue).toBe(0);
    expect(result.state.danmakuBestPhase?.[10]).toBeUndefined();
  });

  it("counts a conceded duel as a loss and remembers the phase even when dice would win", () => {
    const state = suikaDuel(600);
    const result = comf480HandlerEntry.handler(ctx(state, 10));
    expect(result.outcome).toBe("ok");
    expect(result.state.danmakuBattle).toBeNull();
    expect(result.events).toContainEqual(expect.objectContaining({ commandResult: { commandNo: 480, playerWon: false, opponentId: 10 } }));
    expect(result.state.danmakuBestPhase?.[10]).toBe(2);
    expect(result.state.charas[10]!.state.TCVAR[TCVAR_ID.弾幕勝負結果]).toBe(-1);
    expect(result.state.master.state.EXP[EXP_ID.戦闘経験]).toBe(4);
    expect(texts(result)).not.toContain("第一次战胜");
    expect(state.danmakuBattle?.inputFrames).toHaveLength(600);
    expect(state.danmakuBestPhase?.[10]).toBeUndefined();
  });

  it("settles a replayed win exactly once through COM480 and keeps the final practice phase", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = suikaDuel(2000);
    const intent = { type: "issue_command" as const, commandNo: 480, target: 10 };
    const deps = { catalog: cat, rng: highRng, now: () => 1 };
    const result = resolveCommand(intent, state, deps);
    expect(result.outcome).toBe("ok");
    expect(result.state.danmakuBattle).toBeNull();
    expect(result.state.danmakuBestPhase?.[10]).toBe(4);
    expect(result.state.time.tickValue).toBe(60);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(1500);
    expect(result.state.master.state.EXP[EXP_ID.戦闘経験]).toBe(8);
    expect(result.state.charas[10]!.state.CFLAG[CFLAG_ID.弾幕勝負勝利]).toBe(1);
    expect(texts(result)).toContain("第一次战胜萃香");
    expect(texts(result)).not.toContain("胜负开始");
    expect(resolveCommand(intent, result.state, deps).outcome).toBe("blocked");
  });

  it("handler runs the V1 battle, drains both sides, marks target tired, advances 60 minutes, and settles SOURCE", () => {
    const state = seedEligible();
    const before = JSON.stringify(state);

    const result = comf480HandlerEntry.handler(ctx(state));

    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(60);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(1500);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(1500);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(1500);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(1500);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.弾幕勝負不能]).toBe(1);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBeGreaterThan(0);
    expect(texts(result)).toContain("胜负开始！！");
    expect(texts(result)).toContain("主人公赢得了和灵梦的胜负！");
    expect(JSON.stringify(state)).toBe(before);
  });

  it("resolveCommand can execute 480 through the catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = seedEligible();

    const result = resolveCommand(
      { type: "issue_command", commandNo: 480, target: 1 },
      state,
      { catalog: cat, rng: highRng, now: () => 1 },
    );

    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.弾幕勝負不能]).toBe(1);
  });
});
