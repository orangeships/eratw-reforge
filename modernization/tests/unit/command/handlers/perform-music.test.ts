/**
 * COMF416 演奏する — multi-target orchestrator (实玩反馈 #2). Pins:
 *   - musicAble / usableInstruments: ownership + piano-room + violin-skill gate.
 *   - instrumentPrompt: 5 options, disabled per ownership.
 *   - applyBandBonus: MUSIC/DANCE/BAND bonus + success/fail post-loop SOURCE adjust.
 *   - execCheck: no-instrument / 気力<=0 / 時間停止 / target sleeping / working blocks.
 *   - handler: auto-pick (随心演奏) + picker, master DOWNBASE 300/300, multi-target
 *     settlement, outcome roll once (大成功 narration), pure clone.
 */
import { describe, it, expect } from "vitest";
import type { CommandContext, Rng } from "../../../../runtime/command/index.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import {
  performMusicHandlerEntry,
  musicAble,
  usableInstruments,
  instrumentPrompt,
  applyBandBonus,
  type MusicTarget,
} from "../../../../runtime/command/handlers/perform-music.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { ownsMusicScore } from "../../../../runtime/state/music-scores.js";

/** rng.int(n) returns a fixed value (default 0). */
function fixedRng(v = 0): Rng {
  return { next: () => 0, int: () => v, pick: <T,>(a: readonly T[]) => a[0]! };
}

/** Master at 神社:居間 (a piano room) owning 電子琴, with an awake NPC present. */
function performState() {
  const state = buildSeededGameState();
  state.master.location = "神社:居間";
  state.items = { 30: 1 }; // 電子琴
  return state;
}

function addNpc(state: ReturnType<typeof buildSeededGameState>, charaNum: number, name: string) {
  state.charas[charaNum] = {
    charaNum,
    callName: name,
    location: state.master.location,
    homeLocation: "神社:土間",
    state: emptyCharaSlotState(),
  };
  return state.charas[charaNum]!;
}

function ctx(
  state: ReturnType<typeof buildSeededGameState>,
  opts: { rng?: Rng; target?: number; promptAnswer?: CommandContext["promptAnswer"] } = {},
): CommandContext {
  return {
    state,
    actor: 0,
    target: opts.target ?? 0,
    commandNo: 416,
    rng: opts.rng ?? fixedRng(),
    now: () => 0,
    promptAnswer: opts.promptAnswer,
  };
}

describe("perform-music (COMF416) — musicAble / usableInstruments", () => {
  it("owns nothing → no usable instrument", () => {
    const s = buildSeededGameState();
    expect(usableInstruments(s)).toEqual([]);
  });
  it("電子琴 (30) is usable whenever owned", () => {
    const s = performState();
    expect(musicAble(s, 30)).toBe(true);
    expect(usableInstruments(s)).toEqual([30]);
  });
  it("鋼琴 (31) needs a piano room", () => {
    const s = buildSeededGameState();
    s.items = { 31: 1 };
    s.master.location = "神社:居間"; // piano room
    expect(musicAble(s, 31)).toBe(true);
    s.master.location = "神社:境内"; // not a piano room
    expect(musicAble(s, 31)).toBe(false);
  });
  it("小提琴 (34) needs 音楽技能 >= 2", () => {
    const s = buildSeededGameState();
    s.items = { 34: 1 };
    s.master.location = "神社:境内";
    expect(musicAble(s, 34)).toBe(false); // skill 0
    s.master.state.ABL[ABL_ID.音楽技能] = 2;
    expect(musicAble(s, 34)).toBe(true);
  });
});

describe("perform-music (COMF416) — instrumentPrompt", () => {
  it("offers all 5 instruments, disabling unowned ones", () => {
    const s = performState(); // owns only 30
    const spec = instrumentPrompt(s);
    expect(spec.options.map((o) => o.id)).toEqual([30, 31, 32, 33, 34]);
    expect(spec.options.find((o) => o.id === 30)!.disabled).toBe(false);
    expect(spec.options.find((o) => o.id === 32)!.disabled).toBe(true);
  });
});

describe("perform-music (COMF416) — applyBandBonus (pure)", () => {
  it("no accompanist, 通常 (outcome 0): factor (2+0+0)/2 = 1 → SOURCE unchanged", () => {
    const targets: MusicTarget[] = [
      { charaNum: 2, sources: { 20: 700, 21: 100 }, sanka: 0, musicSkill: 0, onkan: 0 },
    ];
    const r = applyBandBonus(targets, 0);
    expect(r.bandBonus).toBe(0);
    // 歓楽: (700 + 0) * 2 / 2 = 700; 征服: (100 + 0) * 2 / 2 = 100.
    expect(targets[0]!.sources[20]).toBe(700);
    expect(targets[0]!.sources[21]).toBe(100);
  });

  it("大成功 (outcome 1), no accompanist: bandBonus 1, factor 3 → ×1.5", () => {
    const targets: MusicTarget[] = [
      { charaNum: 2, sources: { 20: 700, 21: 100 }, sanka: 0, musicSkill: 0, onkan: 0 },
    ];
    const r = applyBandBonus(targets, 1);
    expect(r.bandBonus).toBe(1); // outcome 1 + max(floor(sqrt(0))-1,0)=0
    // 歓楽: trunc(700*3/2)=1050; 征服: trunc(100*3/2)=150.
    expect(targets[0]!.sources[20]).toBe(1050);
    expect(targets[0]!.sources[21]).toBe(150);
  });

  it("one 楽器 accompanist (sanka 1, skill 4, onkan 1): MUSIC_BONUS 6, BAND 2", () => {
    // bandBonus base 1 (one sanka==1), outcome 0 adds max(floor(sqrt(6))-1,0)=1 → 2.
    const targets: MusicTarget[] = [
      { charaNum: 2, sources: { 20: 1000, 21: 200 }, sanka: 1, musicSkill: 4, onkan: 1 },
    ];
    const r = applyBandBonus(targets, 0);
    expect(r.bandBonus).toBe(2);
    // factor = 2 + 2 + 0 = 4. 歓楽: trunc((1000 + 6*15)*4/2)=trunc(1090*2)=2180.
    // 征服: trunc((200 + 6*10)*4/2)=trunc(260*2)=520.
    expect(targets[0]!.sources[20]).toBe(2180);
    expect(targets[0]!.sources[21]).toBe(520);
  });

  it("失敗 (outcome -1) with a band: 反感/鬱屈 added, 歓楽/征服 damped", () => {
    const targets: MusicTarget[] = [
      { charaNum: 2, sources: { 20: 200, 21: 80 }, sanka: 1, musicSkill: 2, onkan: 0 },
      { charaNum: 3, sources: { 20: 100, 21: 40 }, sanka: 0, musicSkill: 3, onkan: 0 },
    ];
    const r = applyBandBonus(targets, -1);
    // MUSIC_BONUS = 2 (from chara 2), BAND = 1, DANCE = 0, denom = 3.
    expect(r.bandBonus).toBe(1);
    // chara 2: 反感 = trunc((2*2)*3/2)=6; 鬱屈 = trunc((3*2*2)*3/2)=18;
    //          歓楽 = trunc(200*2/3)=133; 征服 = trunc(80*2/3)=53.
    expect(targets[0]!.sources[33]).toBe(6); // 反感
    expect(targets[0]!.sources[31]).toBe(18); // 鬱屈
    expect(targets[0]!.sources[20]).toBe(133);
    expect(targets[0]!.sources[21]).toBe(53);
    // chara 3: 反感 = trunc((2*3)*3/2)=9; 鬱屈 = 0 (sanka 0);
    //          歓楽 = trunc(100*2/3)=66; 征服 = trunc(40*2/3)=26.
    expect(targets[1]!.sources[33]).toBe(9);
    expect(targets[1]!.sources[31]).toBe(0);
    expect(targets[1]!.sources[20]).toBe(66);
    expect(targets[1]!.sources[21]).toBe(26);
  });
});

describe("perform-music (COMF416) — execCheck", () => {
  it("blocks when no instrument is usable", () => {
    const s = buildSeededGameState();
    s.master.location = "神社:居間";
    addNpc(s, 2, "霊夢");
    expect(performMusicHandlerEntry.execCheck!(ctx(s, { target: 2 })).ok).toBe(false);
  });
  it("passes with an instrument + awake present target", () => {
    const s = performState();
    addNpc(s, 2, "霊夢");
    expect(performMusicHandlerEntry.execCheck!(ctx(s, { target: 2 })).ok).toBe(true);
  });
  it("blocks when 気力 <= 0", () => {
    const s = performState();
    addNpc(s, 2, "霊夢");
    s.master.state.BASE[BASE_ID.気力] = 0;
    expect(performMusicHandlerEntry.execCheck!(ctx(s, { target: 2 })).ok).toBe(false);
  });
  it("blocks during time-stop", () => {
    const s = performState();
    addNpc(s, 2, "霊夢");
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(performMusicHandlerEntry.execCheck!(ctx(s, { target: 2 })).ok).toBe(false);
  });
  it("blocks when the target is sleeping", () => {
    const s = performState();
    const npc = addNpc(s, 2, "霊夢");
    npc.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(performMusicHandlerEntry.execCheck!(ctx(s, { target: 2 })).ok).toBe(false);
  });
  it("blocks when the target is working (行动==5)", () => {
    const s = performState();
    const npc = addNpc(s, 2, "霊夢");
    npc.state.CFLAG[CFLAG_ID.行动] = 5;
    expect(performMusicHandlerEntry.execCheck!(ctx(s, { target: 2 })).ok).toBe(false);
  });
});

describe("perform-music (COMF416) — handler", () => {
  it.each([[0, 1], [42, 0], [95, -1]])("exposes the actual instrument and shared roll %i to personal dialogue", (roll, grade) => {
    const s = performState();
    s.items![32] = 1;
    const listener = addNpc(s, 2, "听众");
    listener.state.TCVAR[TCVAR_ID.演奏参加] = 3;
    const r = performMusicHandlerEntry.handler(ctx(s, { target: 2, rng: fixedRng(roll), promptAnswer: pickOneAnswer(32) }));
    expect(getTflag(r.state, TFLAG_ID.使用楽器)).toBe(3);
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(grade);
    expect(r.state.tflagStore?.[TFLAG_ID.使用楽器]).toBeUndefined();
    expect(r.state.charas[2]!.state.TCVAR[TCVAR_ID.演奏参加] ?? 0).toBe(0);
    expect(r.events[0]).toMatchObject({ commandResult: { commandNo: 416, instrument: "吉他", grade, listenerId: 2, part: 0 } });
    expect(listener.state.TCVAR[TCVAR_ID.演奏参加]).toBe(3);
  });

  it("uses the current singer's upstream participation slot, then observes the 90 minute cooldown", () => {
    const s = performState();
    s.time.tickValue = 600;
    s.master.state.ABL[ABL_ID.音楽技能] = 3;
    const singer = addNpc(s, 2, "歌手");
    singer.state.TALENT[TALENT_ID.音楽知識] = 2;
    singer.state.BASE[BASE_ID.気力] = 2000;
    singer.state.BASE[BASE_ID.体力] = 2000;
    const first = performMusicHandlerEntry.handler(ctx(s, { target: 2 }));
    expect(first.events[0]).toMatchObject({ commandResult: { part: 2 } });
    expect(first.state.charas[2]!.state.TCVAR[TCVAR_ID.演奏日時]).toBe(600);
    expect(first.state.master.state.EXP[EXP_ID.演奏経験]).toBe(7);
    expect(first.state.master.state.EXP[EXP_ID.歌唱経験] ?? 0).toBe(0);
    expect(first.state.charas[2]!.state.EXP[EXP_ID.歌唱経験]).toBe(2);
    const second = performMusicHandlerEntry.handler(ctx(first.state, { target: 2 }));
    expect(second.events[0]).toMatchObject({ commandResult: { part: 0 } });
    expect(second.state.charas[2]!.state.TCVAR[TCVAR_ID.演奏参加] ?? 0).toBe(0);
  });

  it.each([false, true])("keeps the selected skill roll and experience owner separate with AI %s", (ai) => {
    const s = performState();
    s.aiPresentationActive = ai;
    s.master.state.ABL[ABL_ID.音楽技能] = 3;
    const singer = addNpc(s, 2, "歌手");
    singer.state.TALENT[TALENT_ID.音楽知識] = 2;
    singer.state.BASE[BASE_ID.気力] = 900;
    const r = performMusicHandlerEntry.handler(ctx(s, { target: 2, rng: fixedRng(12) }));
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(ai ? 0 : 1);
    expect(r.state.master.state.EXP[EXP_ID.歌唱経験] ?? 0).toBe(ai ? 2 : 0);
    expect(r.state.charas[2]!.state.EXP[EXP_ID.歌唱経験] ?? 0).toBe(ai ? 0 : 2);
  });

  it("a banquet listener can tip once and send a gift without becoming a band member", () => {
    const s = performState();
    s.master.state.ABL[ABL_ID.音楽技能] = 4;
    const t = addNpc(s, 2, "宾客");
    t.state.CFLAG[CFLAG_ID.行动] = 5;
    t.state.CFLAG[CFLAG_ID.职种] = 49;
    t.state.ABL[ABL_ID.教養] = 4;
    expect(performMusicHandlerEntry.execCheck?.(ctx(s, { target: 2 }))).toEqual({ ok: true });
    const r = performMusicHandlerEntry.handler(ctx(s, { target: 2 }));
    expect(r.state.casinoChips).toBe((s.casinoChips ?? 0) + 1);
    expect(r.state.items?.[131]).toBe(1);
    expect(r.state.charas[2]!.state.TCVAR[TCVAR_ID.演奏参加] ?? 0).toBe(0);
    s.aiPresentationActive = true;
    const ai = performMusicHandlerEntry.handler(ctx(s, { target: 2 }));
    expect(ai.state.casinoChips ?? 0).toBe(s.casinoChips ?? 0);
    expect(ai.state.items?.[131]).toBeUndefined();
  });

  it("an interrupted performance gives no completed performance, time cost, or score", () => {
    const s = performState();
    const t = addNpc(s, 2, "工人");
    t.state.CFLAG[CFLAG_ID.行动] = 5;
    t.state.CFLAG[CFLAG_ID.职种] = 1;
    s.master.state.BASE[BASE_ID.体力] = 900;
    const r = performMusicHandlerEntry.handler(ctx(s, { target: 2 }));
    expect(r.outcome).toBe("noop");
    expect(r.state.master.state.BASE[BASE_ID.体力]).toBe(750);
    expect(r.state.time.tickValue).toBe(s.time.tickValue);
    expect(r.state.master.state.EXP[EXP_ID.演奏経験] ?? 0).toBe(0);
    expect(r.events.at(-1)).toMatchObject({ text: "演奏只好中断了。" });
  });

  it("auto-picks the only usable instrument when no answer is attached", () => {
    const s = performState();
    addNpc(s, 2, "霊夢");
    // fixedRng(0): roll 0 < greatThreshold(10) → 大成功.
    const r = performMusicHandlerEntry.handler(ctx(s, { target: 2, rng: fixedRng(0) }));
    expect(r.outcome).toBe("ok");
    const narr = r.events.find((e) => e.kind === "NARRATION")!;
    expect(narr.text).toContain("電子琴");
    expect(narr.text).toContain("大成功");
  });

  it("settles the selected character's score reward and leaves input unchanged", () => {
    const s = performState();
    addNpc(s, 1, "灵梦");
    const r = performMusicHandlerEntry.handler(ctx(s, { target: 1, rng: fixedRng(0) }));
    expect(ownsMusicScore(r.state, 10102)).toBe(true);
    expect(ownsMusicScore(r.state, 10100)).toBe(true);
    expect(ownsMusicScore(s, 10102)).toBe(false);
    expect(r.events.some(event => event.kind === "NARRATION" && event.text.includes("获得乐谱"))).toBe(true);
  });

  it("adds the borrowed music guide's 2 experience without consuming it", () => {
    const baseline = performState();
    addNpc(baseline, 1, "灵梦");
    const withoutBook = performMusicHandlerEntry.handler(ctx(baseline, { target: 1 }));
    baseline.items![105] = 1;
    const withBook = performMusicHandlerEntry.handler(ctx(baseline, { target: 1 }));
    expect(withBook.state.master.state.EXP[79]).toBe((withoutBook.state.master.state.EXP[79] ?? 0) + 2);
    expect(withBook.state.items![105]).toBe(1);
  });

  it("master DOWNBASE 体力/気力 -300 each (ERB 155-156)", () => {
    const s = performState();
    addNpc(s, 2, "霊夢");
    const r = performMusicHandlerEntry.handler(ctx(s, { target: 2 }));
    expect(r.state.master.state.BASE[BASE_ID.体力]).toBe(1700); // 2000 - 300
    expect(r.state.master.state.BASE[BASE_ID.気力]).toBe(1700); // 2000 - 300
  });

  it("TIME += 30 (ERB 218)", () => {
    const s = performState();
    s.time.tickValue = 480;
    addNpc(s, 2, "霊夢");
    const r = performMusicHandlerEntry.handler(ctx(s, { target: 2 }));
    expect(r.state.time.tickValue).toBe(510);
  });

  it("settles every present awake listener (multi-target)", () => {
    const s = performState();
    const a = addNpc(s, 2, "霊夢");
    const b = addNpc(s, 3, "魔理沙");
    a.state.CFLAG[CFLAG_ID.好感度] = 0;
    b.state.CFLAG[CFLAG_ID.好感度] = 0;
    const r = performMusicHandlerEntry.handler(ctx(s, { target: 2, rng: fixedRng(0) }));
    expect(r.outcome).toBe("ok");
    // COM416 restores TARGET before FAVOR_CALC. Other listeners still receive SOURCE.
    expect(r.state.charas[2]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBeGreaterThan(0);
    expect(r.state.charas[3]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(0);
    expect(Object.values(r.state.charas[3]!.state.PALAM).some(n => n > 0)).toBe(true);
    const ai = performMusicHandlerEntry.handler(ctx({ ...s, aiPresentationActive: true }, { target: 2, rng: fixedRng(0) }));
    expect(ai.state.charas[3]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBeGreaterThan(0);
    const narr = r.events.find((e) => e.kind === "NARRATION")!;
    expect(narr.text).toContain("听众 2人");
  });

  it("honours an attached instrument pick when usable", () => {
    const s = performState();
    s.items = { 30: 1, 32: 1 }; // 電子琴 + 吉他
    addNpc(s, 2, "霊夢");
    const r = performMusicHandlerEntry.handler(
      ctx(s, { target: 2, promptAnswer: pickOneAnswer(32) }),
    );
    expect(r.events.find((e) => e.kind === "NARRATION")!.text).toContain("吉他");
  });

  it("falls back to auto-pick when the attached pick is not usable", () => {
    const s = performState(); // owns only 30
    addNpc(s, 2, "霊夢");
    const r = performMusicHandlerEntry.handler(
      ctx(s, { target: 2, promptAnswer: pickOneAnswer(34) }), // 34 not owned
    );
    expect(r.events.find((e) => e.kind === "NARRATION")!.text).toContain("電子琴");
  });

  it("does not mutate the input state (pure clone)", () => {
    const s = performState();
    s.time.tickValue = 480;
    addNpc(s, 2, "霊夢");
    performMusicHandlerEntry.handler(ctx(s, { target: 2 }));
    expect(s.time.tickValue).toBe(480);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(2000);
  });
});
