import { describe, it, expect, vi } from "vitest";
import { CommandCatalog, resolveCommand, type CommandContext } from "../../../../runtime/command/index.js";
import type { DialogueRouter } from "../../../../runtime/kojo/types.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { watermelon484HandlerEntry as entry } from "../../../../runtime/command/handlers/watermelon-484.js";
import { createRng } from "../../../../runtime/command/rng.js";
import { emptyCharaSlotState, type GameState } from "../../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../../runtime/state/game-state-migration.js";
import { ensureAgentRuntime } from "../../../../runtime/agent/init.js";
import { applyIntent } from "../../../../runtime/intent/apply-intent.js";
import { runDayEnd } from "../../../../runtime/state/day-end.js";
import { advanceTimeTicks, ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, PALAM_ID, SAVEDATA_KEY as KEY, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { clearDish, getDish } from "../../../../runtime/state/dish.js";
import { setupWatermelon, stepWatermelon, watermelonHint, watermelonDistance,
  type WatermelonBoard, type WatermelonWeapon } from "../../../../runtime/state/watermelon.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

function setup() {
  const s = buildSeededGameState();
  s.time.season = 2;
  s.master.location = "神社:境内";
  s.items = { [ITEM_ID.眼罩]: 1, [ITEM_ID.西瓜]: 2 };
  s.charas = {};
  for (const id of [1, 10, 97]) s.charas[id] = { charaNum: id, callName: "来客" + id, location: s.master.location, state: emptyCharaSlotState() };
  for (const slot of [s.master, ...Object.values(s.charas)]) {
    slot.state.BASE[BASE_ID.体力] = slot.state.BASE[BASE_ID.気力] = 1000;
  }
  return s;
}
const ctx = (state: GameState, values: (string | number)[] = []): CommandContext => ({
  actor: 0, target: 1, commandNo: 484, state, now: () => 1, rng: createRng(8), promptAnswer: { kind: "pick_sequence", values },
});

function winningPath(s: GameState, guests = [1, 10, 97], selection: (number | string)[] = ["all"]) {
  const b = setupWatermelon("木刀", guests, createRng(s.time.tickValue + 484 * 100003 + guests[0]! * 97));
  const picks: (string | number)[] = [...selection, "木刀"];
  while (picks.length < 100) {
    const moved = { ...b };
    const r = stepWatermelon(moved, 8);
    if (moved.player === b.melon) return [...picks, 5];
    const move = !r.collision && watermelonDistance(moved.player, b.melon) < watermelonDistance(b.player, b.melon) ? 8 : 6;
    stepWatermelon(b, move);
    picks.push(move);
  }
  throw Error("no route");
}

describe("COM484 打西瓜", () => {
  it("limits the control stick to 6–8 steps and points the charm toward the fruit", () => {
    for (let i = 0; i < 100; i++) {
      const guests = [1, 2, 3, 4, 5, 6, 7, 8];
      const b = setupWatermelon("控制棒", guests, createRng(i));
      expect([6, 7, 8]).toContain(watermelonDistance(b.player, b.melon));
      expect(new Set(b.liars).size).toBe(3);
      const charm = setupWatermelon("驱魔棒", [97], createRng(i));
      const d = watermelonDistance(charm.player, charm.melon);
      stepWatermelon(charm, 8);
      expect(watermelonDistance(charm.player, charm.melon)).toBe(d - 1);
      expect(charm.liars).toEqual([97]);
    }
  });

  it.each([["木刀", 56, 2], ["驱魔棒", 56, 1], ["扫帚", 57, 0], ["万宝槌", 57, 1], ["控制棒", 58, -1]] as const)(
    "%s score at %i", (weapon, melon, score) => {
      const b: WatermelonBoard = { player: 55, facing: 8, weapon: weapon as WatermelonWeapon, melon, spare: false, liars: [97] };
      if (melon === 56) {
        expect(watermelonHint(b, 1, createRng(1)).stage).toBe("そこだ！");
        expect(watermelonHint(b, 97, createRng(1)).stage).not.toBe("そこだ！");
      }
      expect(stepWatermelon(b, 5).score).toBe(score);
    });

  it("allows one retry and blocks crossing the edge", () => {
    const b = setupWatermelon("扫帚", [1], createRng(9));
    Object.assign(b, { player: 11, facing: 2, melon: 99 });
    expect(stepWatermelon(b, 8).collision).toBe(true);
    expect(b.player).toBe(11);
    expect(stepWatermelon(b, 5).score).toBeUndefined();
    expect(stepWatermelon(b, 5).score).toBe(-1);
  });

  it.each([true, false])("replays every move through the real catalog and settles only once, AI %s", ai => {
    const s = setup();
    if (ai) s.aiPresentationActive = true;
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    expect(availableCommands(catalog, s, 1, () => 1).find(c => c.commandNo === 484)?.usable).toBe(true);
    const path = winningPath(s);
    const before = structuredClone(s);
    for (let i = 0; i < path.length; i++) {
      const spec = entry.prompt!(ctx(s, path.slice(0, i)));
      expect(spec?.options.some(option => option.id === path[i] && !option.disabled)).toBe(true);
      if (i > 1) expect(spec!.question).toContain("来客1");
    }
    expect(entry.prompt!(ctx(s, path))).toBeNull();
    expect(s).toEqual(before);
    const result = resolveCommand({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 484, target: 1, promptAnswer: { kind: "pick_sequence", values: path } },
      s, { catalog, now: () => 1, rng: createRng(8) });
    expect(result.outcome).toBe("ok");
    const n = result.state;
    expect(n.time.tickValue - s.time.tickValue).toBe(60);
    expect(n.items?.[ITEM_ID.西瓜]).toBe(ai ? 2 : 1);
    expect(n.master.state.BASE[BASE_ID.体力]).toBe(ai ? 1000 : 800);
    expect(n.master.state.BASE[BASE_ID.気力]).toBe(ai ? 1000 : 700);
    for (const id of [1, 10, 97]) {
      const guest = n.charas[id]!.state;
      expect(guest.BASE[BASE_ID.体力]).toBe(ai ? 1000 : 950);
      expect(guest.BASE[BASE_ID.気力]).toBe(ai ? 1000 : 900);
      expect(guest.TCVAR[TCVAR_ID.疲労度] ?? 0).toBe(ai ? 0 : 380);
    }
    expect(n.dlcSavedata?.[KEY.SUIKA_GREAT] ?? 0).toBe(ai ? 0 : 1);
    expect(getDish(n)?.name).toBe(ai ? undefined : "切好的西瓜");
    expect(n.master.state.TCVAR[TCVAR_ID.打西瓜参加] ?? 0).toBe(ai ? 0 : 1);
    expect(s).toEqual(before);
  });

  it("keeps the first remaining guest for EVENT 14, result roles, trust and COMEND after deselecting the original target", () => {
    const s = setup();
    s.time.tickValue = 724;
    s.master.state.BASE[BASE_ID.TSP] = 101;
    s.charas[97]!.state.TCVAR[TCVAR_ID.料理評価値] = 750;
    const picks = winningPath(s, [97], [1, 97, 1, "start"]);
    const before = structuredClone(s);
    expect(entry.prompt!(ctx(s, picks))?.question).toContain("来客97");
    const values = [...picks, "show"];
    const direct = entry.handler(ctx(s, values));
    expect(direct.state.charas[97]!.state.TCVAR[TCVAR_ID.甜点空腹時刻]).toBeGreaterThan(724);
    expect(direct.state.charas[1]!.state.TCVAR[TCVAR_ID.甜点空腹時刻] ?? 0).toBe(0);
    const calls: string[] = [];
    const router: DialogueRouter = {
      collect(id, com) { calls.push(`COM${com}:${id}`); return []; },
      resolveEventKojo: () => [], resolveSpEventKojo: () => [],
      resolveEventKojoDetailed(id, arm) {
        calls.push(`EVENT${arm}:${id}`);
        return { status: "not-authored", effects: [], lines: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] };
      },
      resolveMinigameKojoDetailed(id, category, stage, state, _rng, role) {
        calls.push(`${category}:${stage}:${id}:${role}`);
        expect(getTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(1);
        return { status: "resolved", effects: [], lines: [{ text: "我可没抽到！", form: "PRINTFORML", line: 1 }],
          unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] };
      },
    };
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    const result = resolveCommand({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 484, target: 1, promptAnswer: { kind: "pick_sequence", values } },
      s, { catalog, dialogueRouter: router, now: () => 1, rng: createRng(8) });
    expect(result.outcome).toBe("ok");
    expect(result.transitions).toContainEqual({ kind: "command-completed", commandNo: 484, target: 97 });
    expect(calls.filter(call => call.startsWith("SUIKA") || call.startsWith("COM") || call.startsWith("EVENT14")))
      .toEqual(["EVENT14:97", "SUIKA:結果:97:0", "COM484:97"]);
    expect(result.state.charas[97]!.state.CFLAG[CFLAG_ID.信頼度]).toBeGreaterThan(0);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(result.state.charas[97]!.state.TCVAR[TCVAR_ID.甜点空腹時刻]).toBeGreaterThan(724);
    expect(s).toEqual(before);
  });

  it.each([true, false])("settles the group's PALAM, but only the first guest's favor and trust (win %s)", won => {
    const s = setup();
    const picks = won ? winningPath(s) : ["all", "木刀", 5];
    const n = entry.handler(ctx(s, picks)).state;
    const first = n.charas[1]!.state;
    expect(first.CFLAG[CFLAG_ID.好感度]).toBeGreaterThan(0);
    expect((first.CFLAG[CFLAG_ID.信頼度] ?? 0) > 0).toBe(won);
    for (const id of [10, 97]) {
      const guest = n.charas[id]!.state;
      expect(guest.PALAM[PALAM_ID.好意]).toBeGreaterThan(0);
      expect(guest.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(0);
      expect(guest.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(0);
    }
    expect(n.flagStore[FLAG_ID.本日の累計好感度上昇量]).toBe(first.CFLAG[CFLAG_ID.好感度]);
  });

  it("keeps the eight-player cap, omits sleeping guests and releases the one-turn movement hold", () => {
    const s = setup();
    s.time.tickValue = 720;
    for (let id = 2; id <= 9; id++) s.charas[id] = { ...structuredClone(s.charas[1]!), charaNum: id, callName: "来客" + id };
    s.charas[2]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const eight = [1, 3, 4, 5, 6, 7, 8, 9];
    const roster = entry.prompt!(ctx(s, eight))!;
    expect(roster.question).toContain("抽签说谎者 3 人");
    expect(roster.question).toContain("已满员");
    expect(roster.options.filter(o => o.selected).map(o => o.id)).toEqual(eight);
    expect(roster.options.some(o => o.id === 2)).toBe(false);
    expect(roster.options.find(o => o.id === 10)?.disabled).toBe(true);
    expect(entry.handler(ctx(s, [...eight, 10, "start", "木刀", 5])).outcome).toBe("blocked");
    const held = entry.handler(ctx(s, ["all", "木刀", 5])).state;
    expect(Object.values(held.charas).filter(t => t.state.TCVAR[TCVAR_ID.なるべく動かない]).map(t => t.charaNum)).toEqual(eight);
    const out = applyIntent(s, { kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 484,
      promptAnswer: { kind: "pick_sequence", values: ["all", "木刀", 5] } }, () => 1);
    expect(out.commandOutcome).toBe("ok");
    expect(out.state.time.tickValue).toBe(780);
    for (const id of eight) {
      const guest = out.state.charas[id]!;
      expect(guest.location).toBe(s.master.location);
      // A freshly started free action sets its own hold for the next turn.
      expect(guest.state.TCVAR[TCVAR_ID.なるべく動かない] ?? 0).toBe(out.state.freeActions?.[id] ? 1 : 0);
    }
    expect(out.state.dlcSavedata?.[KEY.SUIKA_CHALLENGE]).toBe(1);
  });

  it("keeps the daily receipt through reload, clears it once at midnight and surfaces the wage settlement", () => {
    const s = setup();
    s.time.tickValue = 720;
    const picks = ["all", "木刀", 5];
    const done = entry.handler(ctx(s, picks));
    const loaded = migrateGameState(JSON.parse(JSON.stringify(done.state)), setup()).state;
    expect(loaded.dlcSavedata?.[KEY.SUIKA_CHALLENGE]).toBe(1);
    expect(loaded.master.state.TCVAR[TCVAR_ID.打西瓜参加]).toBe(1);
    expect(entry.handler(ctx(loaded, picks)).outcome).toBe("blocked");
    const late = setup();
    late.time.tickValue = 1410;
    late.time.hourOfDay = 23;
    late.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 250;
    const next = entry.handler(ctx(late, picks));
    expect(next.state.time).toMatchObject({ dayIndex: 1, tickValue: 1470 });
    expect(next.state.money).toBe(late.money + 250);
    expect(next.events.filter(e => e.kind === "NARRATION" && e.text.includes("帮忙干活"))).toHaveLength(1);
    expect(next.state.master.state.TCVAR[TCVAR_ID.打西瓜参加] ?? 0).toBe(0);
    expect(entry.execCheck!(ctx(next.state)).ok).toBe(true);
  });

  it("honours the separate agent switch even for a guest's money-changing result line", () => {
    const s = setup();
    ensureAgentRuntime(s).settings.masterEnabled = true;
    const clockOnly = structuredClone(s);
    advanceTimeTicks(clockOnly, 60);
    const router: DialogueRouter = {
      collect: () => [], resolveEventKojo: () => [], resolveSpEventKojo: () => [],
      resolveMinigameKojoDetailed: () => ({ status: "resolved", unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
        lines: [{ form: "PRINTFORMW", line: 1, text: "打偏了！" }],
        effects: [{ kind: "add", target: { ns: "MONEY", scope: "GLOBAL", id: 0 }, value: 5, line: 1 }] }),
    };
    const result = entry.handler({ ...ctx(s, [1, "start", "木刀", 5]), dialogueRouter: router });
    expect(result.outcome).toBe("ok");
    expect(result.events).toContainEqual(expect.objectContaining({ kind: "DIALOGUE_LINE", text: "打偏了！" }));
    expect(result.state.money).toBe(s.money);
    expect(result.state.items).toEqual(s.items);
    expect(result.state.charas[1]!.state).toEqual(clockOnly.charas[1]!.state);
    expect(result.state.dlcSavedata).toEqual(s.dlcSavedata);
  });

  it.each([0, 1])("offers hiding only on the tagged successful roll, at the exact power cost (gap %s)", gap => {
    const s = setup();
    s.time.tickValue = 2;
    const path = winningPath(s);
    const cost = gap ? 50 : 100;
    s.master.state.ABL[ABL_ID.戦闘能力] = gap;
    s.master.state.BASE[BASE_ID.TSP] = cost;
    expect(entry.prompt!(ctx(s, path))).toBeNull();
    s.master.state.BASE[BASE_ID.TSP] = cost + 1;
    const before = structuredClone(s);
    expect(entry.prompt!(ctx(s, path))?.options.map(o => o.id)).toEqual(["hide", "show"]);
    for (const picks of [path, [...path, "missing"], [...path, "hide", "show"]]) {
      expect(entry.handler(ctx(s, picks)).outcome).toBe("blocked");
    }
    const result = entry.handler(ctx(s, [...path, "hide"]));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(1);
    expect(getDish(result.state)?.name).toBe("切好的西瓜");
    expect(s).toEqual(before);
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 1;
    expect(entry.prompt!(ctx(s, path))).toBeNull();
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 0;
    s.charas[1]!.state.TCVAR[TCVAR_ID.甜点空腹時刻] = 63;
    expect(entry.prompt!(ctx(s, path))).toBeNull();
  });

  it.each([true, false])("replays EVENT 14 before consumption, supports a refusal and protects AI state (AI %s)", ai => {
    const s = setup();
    s.time.tickValue = 2;
    if (ai) s.aiPresentationActive = true;
    s.charas[1]!.state.TCVAR[TCVAR_ID.料理評価値] = 750;
    s.master.state.BASE[BASE_ID.TSP] = 101;
    const path = winningPath(s);
    if (!ai) path.push("show");
    const router: DialogueRouter = {
      collect: () => [], resolveEventKojo: () => [], resolveSpEventKojo: () => [],
      resolveEventKojoInteractive(id, arm, preview, _rng, args, answers) {
        expect([id, arm, args]).toEqual([1, 14, [-1, -1]]);
        expect(getDish(preview)?.name).toBe("切好的西瓜");
        return { status: "resolved", lines: [{ text: "尝一块？", line: 1, form: "PRINTFORML" }],
          unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
          pending: answers.length ? null : { line: 1, options: [{ label: "留下" }, { label: "吃掉" }] },
          effects: answers[0] === 0 ? [{ kind: "set", target: {
            ns: "TCVAR", scope: id, id: TCVAR_ID.盗み食い抑制,
          }, value: 1, line: 2 }] : [] };
      },
    };
    const context = (...extra: string[]): CommandContext => ({ ...ctx(s, [...path, ...extra]), dialogueRouter: router });
    const before = structuredClone(s);
    expect(entry.prompt!(context())?.question).toContain("尝一块");
    expect(entry.handler(context("reply-2")).outcome).toBe("blocked");
    const keep = entry.handler(context("reply-0"));
    expect(keep.outcome).toBe("ok");
    expect(keep.events).toContainEqual(expect.objectContaining({ kind: "DIALOGUE_LINE", text: "尝一块？" }));
    expect(getDish(keep.state)?.name).toBe(ai ? undefined : "切好的西瓜");
    expect(keep.state.charas[1]!.state.TCVAR[TCVAR_ID.盗み食い抑制] ?? 0).toBe(ai ? 0 : 1);
    clearDish(keep.state);
    expect(keep.state.charas[1]!.state.TCVAR[TCVAR_ID.盗み食い抑制]).toBeUndefined();
    const eat = entry.handler(context("reply-1"));
    expect(eat.outcome).toBe("ok");
    expect(getDish(eat.state)).toBeNull();
    expect((eat.state.charas[1]!.state.TCVAR[TCVAR_ID.甜点空腹時刻] ?? 0) > 0).toBe(!ai);
    expect(eat.state.master.state.BASE[BASE_ID.TSP]).toBe(101);
    expect(s).toEqual(before);
  });

  it("lets the existing cooking evaluator refuse a low-rated slice", () => {
    const s = setup();
    s.time.tickValue = 2;
    s.charas[1]!.state.TCVAR[TCVAR_ID.料理評価値] = 499;
    s.master.state.BASE[BASE_ID.TSP] = 0;
    const result = entry.handler(ctx(s, winningPath(s)));
    expect(getDish(result.state)?.name).toBe("切好的西瓜");
    expect(result.events.some(event => event.kind === "NARRATION" && event.text.includes("不合口味"))).toBe(true);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.甜点空腹時刻] ?? 0).toBe(0);
  });

  it.each([[0, 0, 400, 120], [1, 2, 480, 180], [1, 10, 700, 180]] as const)(
    "adds rank and summer taste once, ages the slice once (jar %i, cooking %i)", (jar, skill, points, maxLimit) => {
      const s = setup();
      s.master.state.ABL[ABL_ID.料理技能] = skill;
      s.items![ITEM_ID.保温壺] = jar;
      const result = entry.handler(ctx(s, winningPath(s)));
      expect(result.outcome).toBe("ok");
      expect(result.state.time.tickValue - s.time.tickValue).toBe(60);
      expect(result.state.items?.[ITEM_ID.西瓜]).toBe(1);
      expect(result.state.items?.[ITEM_ID.保温壺]).toBe(jar);
      const dish = getDish(result.state);
      expect(dish).toMatchObject({ name: "切好的西瓜", time: 40, basepoint: points, maxLimit, limit: maxLimit - 60 });
      expect(dish!.taste.includes("劣化/")).toBe(!jar);
      expect(result.events.some(e => e.kind === "NARRATION" && e.text.includes("黏糊糊"))).toBe(!jar);
    });

  it("blocks outdoor training in abnormal rain and never offers an ordinary living room", () => {
    const state = setup();
    state.flagStore[FLAG_ID.異常気象] = 9;
    expect(entry.execCheck!(ctx(state)).ok).toBe(false);
    state.flagStore[FLAG_ID.異常気象] = 0;
    state.master.location = state.charas[1]!.location = "神社:居間";
    expect(entry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("includes personal hints without committing preview effects and resets the daily limit at night", () => {
    const s = setup();
    const router = { resolveMinigameKojoDetailed: vi.fn(() => ({ status: "resolved",
      lines: [{ form: "PRINTFORMW", line: 1, text: "「听我的！」" }], effects: [
        { kind: "add", target: { ns: "MONEY", scope: "GLOBAL", id: 0 }, value: 5, line: 1 } ] })) };
    const path = [1, "start", "木刀"];
    const before = s.money;
    expect(entry.prompt!({ ...ctx(s, path), dialogueRouter: router as never })?.question).toContain("听我的");
    expect(s.money).toBe(before);
    const context = ctx(s, [...path, 5]);
    const result = entry.handler({ ...context, dialogueRouter: router as never });
    for (const args of router.resolveMinigameKojoDetailed.mock.calls as unknown[][]) {
      expect(args[4]).not.toBe(context.rng);
    }
    expect(result.state.money).toBe(before + 5);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    expect(entry.execCheck!(ctx(result.state)).ok).toBe(false);
    runDayEnd(result.state);
    expect(entry.execCheck!(ctx(result.state)).ok).toBe(true);
  });

  it("rechecks owner, gates and complete sequences before consuming stock", () => {
    const changes: ((s: GameState) => void)[] = [
      s => { s.time.season = 3; }, s => { s.items = { [ITEM_ID.西瓜]: 1 }; },
      s => { s.flagStore[FLAG_ID.時間停止] = 1; }, s => { s.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5; },
      s => { s.master.state.BASE[BASE_ID.気力] = 499; }, s => { s.charas[1]!.location = "寺:大门"; },
      s => { s.master.state.TCVAR[TCVAR_ID.打西瓜参加] = 1; },
    ];
    for (const mutate of changes) {
      const s = setup();
      mutate(s);
      expect(entry.execCheck!(ctx(s)).ok).toBe(false);
      expect(entry.handler(ctx(s, ["all", "木刀", 5])).state).toEqual(s);
    }
    for (const picks of [[], [991], ["start"], ["all", "木刀", 5, 5], [1, "start", "木刀", 0]]) {
      const s = setup();
      const result = entry.handler(ctx(s, picks));
      expect(result.outcome).toBe("blocked");
      expect(result.state).toEqual(s);
    }
  });
});
