import { describe, expect, it, vi } from 'vitest';
import { CommandCatalog, resolveCommand, type CommandContext } from '../../../../runtime/command/index.js';
import { availableCommands } from '../../../../runtime/command/available.js';
import { registerDailyHandlers } from '../../../../runtime/command/handlers/index.js';
import { getTflag, TFLAG_ID } from '../../../../runtime/state/tflag.js';
import { bugMatchInput, MUSHI_TRAINERS, mushiTrainer497HandlerEntry as trainers, type BugMatch, duelRoster, previewBugDuel, buildMushiBattler, mushiBattle483HandlerEntry as entry } from '../../../../runtime/command/handlers/mushi-battle-483.js';
import { emptyCharaSlotState, type GameState } from '../../../../runtime/state/game-state.js';
import { advanceTimeTicks, BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from '../../../../runtime/state/settlement.js';
import { ensureAgentRuntime } from '../../../../runtime/agent/init.js';
import { setCharaDataTable } from '../../../../runtime/state/chara-data.js';
import { buildSeededGameState } from '../../_helpers/build-game-state.js';
import { BUG_CATALOG, bugDefFor } from '../../../../runtime/state/bug-catching.js';
import { duelForecast, rankPercent } from '../../../../runtime/state/bug-battle.js';

function eligible(): GameState {
  const state = buildSeededGameState();
  state.time.season = 1;
  state.master.callName = '阿求';
  state.master.location = '神社:境内';
  state.items = { 25: 1 };
  state.bugCage = [{ id: 'caught', bugNum: 88, rank: 20, gType: false, xType: false, caughtDay: 0, location: state.master.location }];
  state.charas[1] = { charaNum: 1, callName: '灵梦', name: '博丽灵梦', location: state.master.location, state: emptyCharaSlotState() };
  for (const slot of [state.master, state.charas[1]!]) {
    slot.state.BASE[BASE_ID.体力] = 500;
    slot.state.BASE[BASE_ID.気力] = 500;
  }
  return state;
}

function context(state: GameState, target = 1): CommandContext {
  return { state, target, actor: 0, commandNo: 483, now: () => 1, rng: {
    next: vi.fn(() => { throw new Error('blocked command consumed RNG'); }),
    int: vi.fn(() => { throw new Error('blocked command consumed RNG'); }),
    pick: vi.fn(() => { throw new Error('blocked command consumed RNG'); }),
  } };
}

const blocked: [string, (state: GameState) => void][] = [
  ['missing kit despite owning insects', s => { s.items = {}; }],
  ['wrong legacy item id 1029', s => { s.items = { 1029: 1 }; }],
  ['empty cage', s => { s.bugCage = []; }],
  ['unknown insect', s => { s.bugCage![0]!.bugNum = 99999; }],
  ['indoor location', s => { s.master.location = s.charas[1]!.location = '神社:自室'; }],
  ['winter', s => { s.time.season = 4; }],
  ['time stop', s => { s.flagStore[FLAG_ID.時間停止] = 1; }],
  ['stealth mode', s => { s.flagStore[FLAG_ID.潜伏] = 1; }],
  ['missing target', s => { delete s.charas[1]; }],
  ['remote target', s => { s.charas[1]!.location = '神社:参道'; }],
  ['sleeping target', s => { s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1; }],
  ['co-sleeping target', s => { s.charas[1]!.state.CFLAG[CFLAG_ID.陪睡中] = 1; }],
  ['weakened target', s => { s.charas[1]!.state.CFLAG[CFLAG_ID.衰弱] = 1; }],
  ['drunk target', s => { s.charas[1]!.state.TCVAR[TCVAR_ID.烂醉] = 1; }],
  ['working target', s => { s.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5; }],
  ['co-sleeping master', s => { s.master.state.CFLAG[CFLAG_ID.陪睡中] = 1; }],
  ['master in H mode', s => { s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1; }],
  ['active training session without legacy flag mirrors', s => {
    s.training = { target: 1, startedAtTick: 0, startedDay: 0, lastTick: 0, lastCommandNo: 350,
      commandCount: 0, mode: 'h', participants: [0, 1], recentCommands: [] };
  }],
  ['master stamina 499', s => { s.master.state.BASE[BASE_ID.体力] = 499; }],
  ['master energy 499', s => { s.master.state.BASE[BASE_ID.気力] = 499; }],
  ['target stamina 499', s => { s.charas[1]!.state.BASE[BASE_ID.体力] = 499; }],
  ['target energy 499', s => { s.charas[1]!.state.BASE[BASE_ID.気力] = 499; }],
  ['target insects spent for the day', s => { s.charas[1]!.state.TCVAR[TCVAR_ID.斗虫参加可否] = -1; }],
];

describe('COM483 upstream availability and command identity', () => {
  it('registers the real handler and permits an eligible pair at exactly 500 BASE', () => {
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    expect(catalog.get(483)).toBe(entry);
    expect(entry.execCheck!(context(eligible()))).toEqual({ ok: true });
    expect(availableCommands(catalog, eligible(), 1, () => 1).find(c => c.commandNo === 483)?.usable).toBe(true);
  });

  it.each(blocked)('rejects %s in the menu, resolver and direct handler without mutation', (_label, change) => {
    const state = eligible(); change(state);
    const original = structuredClone(state);
    const ctx = context(state);
    const catalog = new CommandCatalog(); catalog.register(entry);
    expect(entry.execCheck!(ctx).ok).toBe(false);
    expect(availableCommands(catalog, state, 1, () => 1)[0]!.usable).toBe(false);
    expect(resolveCommand({ type: 'issue_command', commandNo: 483, target: 1 }, state, { catalog, now: ctx.now, rng: ctx.rng }).outcome).toBe('blocked');
    const direct = entry.handler(ctx);
    expect(direct.outcome).toBe('blocked');
    expect(direct.state).toEqual(original);
    expect(state).toEqual(original);
    expect(ctx.rng.next).not.toHaveBeenCalled();
  });

  it.each([0, -1, 999])('rejects invalid target %i', target => {
    expect(entry.execCheck!(context(eligible(), target)).ok).toBe(false);
  });

  it('uses player-selected call names in the battle frame instead of raw names', () => {
    const state = eligible();
    expect(buildMushiBattler(state, 0, 1, 100, state.bugCage!)?.name).toBe('阿求');
    expect(buildMushiBattler(state, 1, 2, 100, state.bugCage!)?.name).toBe('灵梦');
  });
});


function afterClockOnly(s: GameState, minutes: number) {
  const control = structuredClone(s);
  advanceTimeTicks(control, minutes);
  return control;
}

function crowded() {
  const state = eligible();
  for (const n of [2,3,4]) state.charas[n] = { ...structuredClone(state.charas[1]!),
    charaNum: n, callName: "来客" + n };
  return state;
}

describe("COM483 character cages and battle power", () => {
  function opponent(id: number) {
    const s = eligible();
    s.charas[id] = { ...s.charas[1]!, charaNum: id };
    return s;
  }

  it.each([
    { id: 27, num: 94, rank: 99, x: true },
    { id: 84, num: 317, rank: 50, x: false },
    { id: 118, num: 12, rank: 99, x: true },
    { id: 142, num: 206, rank: 99, x: true },
  ])("fields #$id's guaranteed ace #$num in a variable slot, independently of the rest of the cage", ({ id, num, rank, x }) => {
    const s = opponent(id);
    const slots = new Set<number>();
    for (let tick = 0; tick < 24; tick++) {
      s.time.tickValue = tick;
      const preview = previewBugDuel(s, id, ["caught"], [])!;
      const bugs = preview.opponent.bugs;
      expect(bugs).toHaveLength(3);
      const index = bugs.findIndex(b => b?.bugNum === num);
      slots.add(index);
      expect(bugs[index]).toMatchObject({ bugNum: num, rank, gType: true, xType: x });
      for (const bug of bugs.filter((_, i) => i !== index)) {
        expect(bug).toBeDefined();
        expect(bug!.tribe).not.toContain("機械");
        if (id === 27) expect(bug!.rank).toBeGreaterThanOrEqual(50);
        if (id === 84) expect(bug!.tribe).toContain("多脚");
        if (id === 118) {
          expect(bug!.tribe).toContain("蝶");
          expect(bug!.rare).toBeGreaterThanOrEqual(7);
        }
      }
    }
    expect([...slots].sort()).toEqual([0, 1, 2]);
    expect(s.bugCage!.map(b => b.bugNum)).toEqual([88]);
    expect(s.npcBugCages).toBeUndefined();
  });

  it("rolls both #30 aces without applying an inactive MUSHI_CHARACAGE_30 request", () => {
    const s = opponent(30);
    const seen = new Set<number>();
    for (let tick = 0; tick < 16; tick++) {
      s.time.tickValue = tick;
      const bugs = previewBugDuel(s, 30, ["caught"], [])!.opponent.bugs;
      const ace = bugs.find(b => b?.bugNum === 64 || b?.bugNum === 318)!;
      seen.add(ace.bugNum);
      expect(ace).toMatchObject(ace.bugNum === 64 ? { rank: 99, gType: true, xType: true }
        : { rank: 0, gType: false, xType: false });
      expect(bugs.filter(b => b !== ace).every(b => b!.rare >= 1 && b!.rare <= 3)).toBe(true);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([64, 318]);
  });

  it("keeps all three personal cages separate in a team and replays them for settlement", () => {
    const s = opponent(27);
    for (const id of [84, 118]) s.charas[id] = { ...structuredClone(s.charas[27]!), charaNum: id };
    const match: BugMatch = { mode: "team", guests: [84, 118] };
    const start = previewBugDuel(s, 27, ["caught"], [], false, match)!;
    const finish = previewBugDuel(s, 27, ["caught"], [], true, match)!;
    for (const [index, num] of [317, 94, 12].entries()) {
      expect(start.battlers[index + 1]!.bugs.some(b => b?.bugNum === num)).toBe(true);
    }
    expect(finish.result.snapshots[0]).toEqual(start.result.snapshots[0]);
    const quick = entry.handler({ ...context(s, 27), promptAnswer: bugMatchInput(match) });
    const manual = entry.handler({ ...context(s, 27), promptAnswer: bugMatchInput(match, ["caught"]) });
    expect(quick.outcome).toBe("ok");
    expect(manual.state).toEqual(quick.state);
    expect(quick.events[0]).toEqual(manual.events[0]);
    expect(quick.events[0]).toMatchObject({ commandResult: { playerWon: finish.won } });
    expect(quick.state.bugCage).toEqual(s.bugCage);
    expect(quick.state.npcBugCages).toEqual(s.npcBugCages);
  });

  it.each([62, 72, 100])("applies the lunar MBP and mechanical restrictions, with the two exceptions, for #%i", id => {
    const s = opponent(id);
    s.charas[id]!.state.TALENT[TALENT_ID.人类] = 4;
    const v = previewBugDuel(s, id, ["caught"], [])!;
    expect(v.power).toEqual([id === 100 ? 50 : 1000]);
    if (id === 100) expect(v.opponent.bugs.every(b => b!.tribe.includes("機械"))).toBe(true);
    else expect(v.opponent.bugs.some(b => !b!.tribe.includes("機械"))).toBe(true);
  });

  it("uses live tribes and authored taste weights for both participants, without writing either", () => {
    const s = opponent(27);
    s.charas[27]!.state.TALENT[TALENT_ID.妖怪] = 8;
    s.master.state.TALENT[TALENT_ID.妖精] = 1;
    const before = structuredClone(s);
    setCharaDataTable({ 27: { foodLike: "怪诞/甜/怪诞/怪诞/" }, 0: { foodDislike: "怪诞/" } });
    try {
      const v = previewBugDuel(s, 27, ["caught"], [])!;
      expect(v.power).toEqual([75_000]);
      expect(v.opponent.mental).toBe(75_000);
      expect(v.player.mental).toBe(7500);
      expect(s).toEqual(before);
    } finally {
      setCharaDataTable(null);
    }
  });

  it.each(["presentation", "L2"])("preserves the existing roster, power, field and combat stream under %s", mode => {
    const s = opponent(118);
    if (mode === "presentation") s.aiPresentationActive = true;
    else ensureAgentRuntime(s).settings.masterEnabled = true;
    const before = previewBugDuel(s, 1, ["caught"], [], true)!;
    s.charas[118]!.state.TALENT[TALENT_ID.妖精] = 1;
    s.master.state.TALENT[TALENT_ID.妖怪] = 8;
    const v = previewBugDuel(s, 118, ["caught"], [], true)!;
    expect(v.power).toEqual([1000]);
    expect(v.result.rounds).toEqual(before.result.rounds);
    expect(v.result.snapshots).toEqual(before.result.snapshots);
    expect(v.control.field).toBe(8 | 32 | 64);
  });
});

describe('COM483 multiplayer', () => {
  const team: BugMatch = { mode: 'team', guests: [2,3] };
  it('keeps P3 with P1 after P1 drops out, and finishes on the same inputs as the preview', () => {
    const s = crowded();
    // Original draw uses a single terrain and random, non-repeating roster.
    s.time.tickValue = 1;
    const duel = previewBugDuel(s, 1, ['caught'], [], true, team)!;
    expect(duel.battlers.map(b => b.charaNum)).toEqual([0,2,1,3]);
    expect(duel.player.forfeited).toBe(true);
    expect(duel.result.winner).toBe(3);
    expect(duel.ranks).toEqual([1,2,1,2]);
    const orders: string[] = [];
    let replay = previewBugDuel(s, 1, ['caught'], orders, false, team)!;
    while (!replay.result.winner && orders.length < 499) {
      orders.push("attack");
      replay = previewBugDuel(s, 1, ['caught'], orders, false, team)!;
    }
    expect(replay.result.rounds).toEqual(duel.result.rounds);
    const r = entry.handler({ ...context(s), promptAnswer: bugMatchInput(team, ['caught'], orders) });
    expect(r.outcome).toBe('ok');
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(3);
    expect(getTflag(r.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(1);
    expect(r.events[0]).toMatchObject({ commandResult: { playerWon: true, group: { mode: "team", targetRank: 1 } } });
    expect(r.state.time.tickValue).toBe(61);
    for (const id of [2, 3]) {
      expect(r.state.charas[id]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(s.charas[id]!.state.CFLAG[CFLAG_ID.好感度] ?? 0);
      expect(Object.values(r.state.charas[id]!.state.PALAM).some(n => n > 0)).toBe(true);
    }
    for (const slot of [r.state.master,...[1,2,3].map(n=>r.state.charas[n]!)]) {
      expect(slot.state.BASE[BASE_ID.体力]).toBe(300);
      expect(slot.state.BASE[BASE_ID.気力]).toBe(100);
      if (slot.charaNum) expect(slot.state.TCVAR[TCVAR_ID.斗虫参加可否]).toBe(-1);
      expect(slot.state.CFLAG[CFLAG_ID.斗虫直接勝利] ?? 0).toBe(0);
    }
    expect(r.state.charas[4]).toEqual(afterClockOnly(s, 60).charas[4]);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(500);
  });

  it.each([[2],[2,3]].map(guests => ({ guests })))('ranks every player in a free-for-all $guests and prints all names', ({guests}) => {
    const s = crowded();
    const mode: BugMatch = { mode: "royale", guests };
    const duel = previewBugDuel(s, 1, ['caught'], [], true, mode)!;
    expect(duel.ranks.slice().sort()).toEqual(duel.battlers.map(b => b.player));
    const r = entry.handler({ ...context(s), promptAnswer: bugMatchInput(mode) });
    expect(r.outcome).toBe("ok");
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(2);
    expect(getTflag(r.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(duel.ranks[0]);
    for (const id of guests) {
      expect(r.state.charas[id]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(s.charas[id]!.state.CFLAG[CFLAG_ID.好感度] ?? 0);
      expect(Object.values(r.state.charas[id]!.state.PALAM).some(n => n > 0)).toBe(true);
    }
    const frames = r.events.filter(e => e.kind === "NARRATION" && e.surface === "bug-report");
    for (const side of duel.battlers) expect(JSON.stringify(frames[0])).toContain(side.name);
    expect(JSON.stringify(frames.at(-1))).not.toContain("来客4");
  });

  it('preserves AI-owned stats while allowing team play and authored match text', () => {
    const s = crowded();
    s.aiPresentationActive = true;
    s.time.tickValue = 2;
    const saved = previewBugDuel(s, 1, ["caught"], [], true, team)!;
    expect(saved.player.forfeited).toBe(true);
    expect(saved.result.winner).toBe(3);
    expect(saved.ranks).toEqual([1, 2, 1, 2]);
    const mock = vi.fn((id: number, _cat: string, stage: string) => ({ status: 'resolved',
      lines: [{ text: '来自' + id + stage, form: "PRINTFORML", line: 9 }], effects: [] }));
    const r = entry.handler({ ...context(s), promptAnswer: bugMatchInput(team),
      dialogueRouter: { resolveMinigameKojoDetailed: mock } as unknown as CommandContext["dialogueRouter"] });
    expect(r.outcome).toBe("ok");
    const control = afterClockOnly(s, 60);
    expect(r.state.charas).toEqual(control.charas);
    expect(r.state.master.state.BASE).toEqual(control.master.state.BASE);
    expect(r.state.time.tickValue).toBe(62);
    expect(JSON.stringify(r.events)).toContain("来自1試合前");
    expect(JSON.stringify(r.events)).toContain("来自1チーム戦：");
    expect(mock.mock.calls.some(c => c[2] === "攻撃時")).toBe(true);
    expect(JSON.stringify(r.events)).not.toContain("体力 −200");
    const plain = entry.handler({ ...context(s), promptAnswer: bugMatchInput(team) });
    expect(r.events[0]).toEqual(plain.events[0]);
  });

  it.each([
    ["team",1,2,"quick"],["team",2,1,3,"quick"],["team",2,2,2,"quick"],
    ["royale",0,"quick"],["royale",1,999,"quick"],["royale",1,3,"quick"],
    ["team",2,2,3,1,"caught"],["royale",2,2,4,1,"missing"],["trainer",2,1,"caught"],
  ].map(values => ({ values })))('rejects stale or forged $values without costs', ({values}) => {
    const s = crowded();
    s.charas[3]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const r = entry.handler({ ...context(s), promptAnswer: { kind: "pick_sequence", values } });
    expect(r.outcome).toBe('blocked');
    expect(r.state).toEqual(s);
  });
});

describe("COM497 VS NPC", () => {
  function npc(state: GameState): CommandContext { return { ...context(state, 0), commandNo: 497 }; }
  it.each([0,1,2])("trainer %i has the correct draw, no real opponent, no costs or rewards, even in winter", trainer => {
    const catalog = new CommandCatalog(); registerDailyHandlers(catalog);
    const s = eligible(); s.charas = {}; s.time.season = 4;
    expect(catalog.get(497)).toBe(trainers);
    expect(availableCommands(catalog, s, 0, () => 1).find(c => c.commandNo === 497)?.usable).toBe(true);
    const match: BugMatch = { mode: "trainer", trainer };
    const v = previewBugDuel(s, 0, ['caught'], [], false, match)!;
    const def = MUSHI_TRAINERS[trainer]!;
    expect(v.power[0]).toBeGreaterThanOrEqual(def.base);
    expect(v.power[0]).toBeLessThan(def.base + def.range);
    expect(v.opponent.name).toBe(def.name);
    expect(v.opponent.bugs.filter(Boolean)).toHaveLength(3);
    if (trainer === 2) expect(v.opponent.bugs).toContainEqual(expect.objectContaining({
      bugNum: 322, rank: 0, rare: 9, gType: true, xType: true, maxHp: 12000,
    }));
    const quick = trainers.handler({ ...npc(s), promptAnswer: bugMatchInput(match) });
    const r = resolveCommand({ type: "issue_command", commandNo: 497, target: 0, promptAnswer: bugMatchInput(match, ['caught']) },
      s, { catalog, now: () => 1, rng: npc(s).rng });
    expect(r.outcome).toBe("ok");
    expect(quick.events[0]).toEqual(r.events[0]);
    expect(quick.state.master).toEqual(afterClockOnly(s, 30).master);
    expect(r.state.time.tickValue).toBe(30);
    expect(r.state.charas).toEqual({});
    expect(r.state.money).toBe(s.money);
    expect(r.state.items).toEqual(s.items);
    expect(r.state.bugCage).toEqual(s.bugCage);
  });

  it.each([{ ai: false, tick: 32 }, { ai: true, tick: 105 }])("stops after the decisive hit before confusion can eliminate the victor (AI $ai)", ({ ai, tick }) => {
    const s = eligible(); s.time.tickValue = tick;
    if (ai) s.aiPresentationActive = true;
    const v = previewBugDuel(s, 0, ['caught'], [], true, { mode: "trainer", trainer: 0 })!;
    expect(v.player.status).toContain("混乱");
    expect(v.result.eliminated).toEqual([2]);
    expect(v.won).toBe(true);
    expect(v.player.forfeited).toBe(false);
    expect(v.result.rounds.flat().at(-1)?.kind).toBe("result");
  });

  it("can look up the signature insect without adding it to the catchable roster", () => {
    expect(bugDefFor(322)).toMatchObject({ hp: 10000, atk: 5000, spd: 2000, area: 0 });
    expect(BUG_CATALOG.some(b => b.num === 322)).toBe(false);
    expect(bugDefFor(12)).toMatchObject({ rarity: 0, hp: 9200, atk: 2500, spd: 1600, skl: "[睡眠粉][蝴蝶效应]" });
    expect(BUG_CATALOG.some(b => b.num === 12)).toBe(false);
  });

  it("rejects an absent choice, an unknown trainer, stale IDs and a lost kit", () => {
    const s = eligible();
    expect(trainers.handler(npc(s)).outcome).toBe("blocked");
    for (const values of [["trainer",8,1,"caught"],["trainer",0,1,"stale"],[1,"caught"]]) {
      const r = trainers.handler({ ...npc(s), promptAnswer: { kind: "pick_sequence", values } });
      expect(r.outcome).toBe("blocked"); expect(r.state).toEqual(s);
    }
    s.items = {};
    expect(trainers.execCheck!(npc(s)).ok).toBe(false);
  });
});

describe('COM483 手动指挥', () => {
  it('compares actual stats rather than raw rank and replays the same quick matchup', () => {
    const state = eligible();
    state.bugCage!.push({ ...state.bugCage![0]!, id: 'butterfly', bugNum: 1, rank: 99 });
    const roster = duelRoster(state);
    expect(roster[0]!.id).toBe('caught');
    const { maxHp, atk, spd } = roster[0]!.bug;
    expect(roster[0]!.score).toBe(maxHp + atk + spd);
    expect([0, 20, 99].map(rankPercent)).toEqual([80, 90, 130]);
    const duel = previewBugDuel(state, 1, roster.map(r => r.id), [], true)!;
    const quick = entry.handler({ ...context(state), promptAnswer: { kind: 'pick_one', value: 'quick' } });
    expect(quick.events[0]).toMatchObject({ commandResult: { commandNo: 483, opponentId: 1,
      playerWon: duel.result.winner === 1, rounds: duel.result.rounds.length - 2,
      playerLead: roster[0]!.bug.name, opponentLead: duel.result.snapshots[0]![1]!.bugName } });
    expect(quick.events.some(e => e.kind === "NARRATION" && e.surface === "bug-report")).toBe(true);
    for (const slot of [quick.state.master, quick.state.charas[1]!]) {
      expect(slot.state.BASE[BASE_ID.体力]).toBe(300);
      expect(slot.state.BASE[BASE_ID.気力]).toBe(100);
    }
    expect(quick.state.charas[1]!.state.CFLAG[CFLAG_ID.斗虫直接勝利] ?? 0).toBe(duel.result.winner === 1 ? 1 : 0);
  });

  it('shows compounded affinity, charged ranges, evasion and capped healing without rolling', () => {
    const side = previewBugDuel(eligible(), 1, ['caught'], [])!.result.snapshots[0]![0]!;
    const me = { ...side, atk: 100, spd: 100, type: '赤赤', hp: 95, maxHp: 100 };
    const foe = { ...side, bugNum: 1, spd: 120, type: '緑', statuses: [] };
    expect(duelForecast(me, foe, true)).toEqual({ multiplier: 2.25, normal: [360, 534], heavy: [522, 774], heal: 5, evade: 10 });
  });
  it('replays the chosen individual, guard and swap in order, then settles just once', () => {
    const state = eligible();
    state.bugCage!.push({ ...state.bugCage![0]!, id: 'another', bugNum: 76 });
    const ids = ['caught', 'another'];
    const start = previewBugDuel(state, 1, ids, [])!;
    expect(start.result.winner).toBe(0);
    expect(start.result.snapshots[0]![0]!.maxHp).toBe(duelRoster(state).find(b => b.id === ids[0])!.bug.maxHp);
    const guard = previewBugDuel(state, 1, ids, ['guard'])!;
    expect(guard.control.stock[0]).toMatchObject({ guard: 1, charged: true });
    const moves = ['guard', 'swap:1'];
    const swapped = previewBugDuel(state, 1, ids, moves)!;
    expect(swapped.control.beats.slice(0, guard.control.beats.length)).toEqual(guard.control.beats);
    expect(swapped.control.beats.some(b => b.sides[0]?.bugNum === 76)).toBe(true);
    const end = previewBugDuel(state, 1, ids, moves, true)!;
    expect(end.result.winner).toBeGreaterThan(0);
    expect(end.result.rounds.length).toBeLessThan(500);
    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.斗虫参加可否]).not.toBe(-1);
    const r = entry.handler({ ...context(state), promptAnswer: { kind: 'pick_sequence', values: [2, ...ids, ...moves] } });
    expect(r.outcome).toBe('ok');
    expect(JSON.stringify(r.events)).toContain(end.result.winner === 1 ? '斗虫结束 · 获胜' : '斗虫结束 · 落败');
    expect(r.state.time.tickValue).toBe(state.time.tickValue + 60);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.斗虫参加可否]).toBe(-1);
    expect(r.state.bugCage).toEqual(state.bugCage);
  });

  it.each([true, false])('records first victory only for a player win (%s)', won => {
    const state = eligible();
    const template = state.bugCage![0]!;
    state.bugCage = (won ? [331, 343, 328] : [1]).map((bugNum, i) => ({
      ...template, id: String(i), bugNum, rank: won ? 99 : 0, gType: won, xType: won,
    }));
    const result = entry.handler(context(state));
    expect(result.events[0]).toMatchObject({ commandResult: { playerWon: won } });
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.斗虫直接勝利] ?? 0).toBe(won ? 1 : 0);
    expect(result.events.some(e => e.kind === 'NARRATION' && e.text.startsWith('☆初次'))).toBe(won);
  });

  it('rejects stale, duplicate or illegal orders before any settlement', () => {
    const state = eligible();
    for (const values of [[1, 'gone'], [2, 'caught', 'caught'], [1, 'caught', 'swap:0'],
      [1, 'caught', 'heal'], [1, 'caught', 'invented'], [1, 'caught', 'guard', 'guard']]) {
      const r = entry.handler({ ...context(state), promptAnswer: { kind: 'pick_sequence', values } });
      expect(r.outcome).toBe('blocked');
      expect(r.state.time.tickValue).toBe(state.time.tickValue);
      expect(r.state.charas[1]!.state.TCVAR).toEqual(state.charas[1]!.state.TCVAR);
    }
  });
});
