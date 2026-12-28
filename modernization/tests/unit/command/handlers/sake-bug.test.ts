/**
 * FARM-BREW B3 — `COMF450 酒虫の様子を見る` handler tests.
 *
 * Pins the exec gate (`@COM_ABLE450`), the flattened jar menu, and the
 * swap-water / add-ingredient / TSP-accelerate settlements.
 */
import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { sakeBug450HandlerEntry } from "../../../../runtime/command/handlers/sake-bug.js";
import { brewAdditions, currentFerment, runBrewTick } from "../../../../runtime/state/brewing.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  promptAnswer?: CommandContext["promptAnswer"],
  rng: Rng = zeroRng,
): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 450, rng, now: () => 0, promptAnswer };
}

/** At the jar (神社:厨房). */
function atJar() {
  const state = buildEmptyGameState();
  state.master.location = "神社:厨房";
  // ROOMSETTING's 酒虫 location is represented once the brewing jar has
  // been initialized; a fresh empty fixture has no jar to inspect.
  state.varFerment = "普通的水";
  return state;
}

describe("sake-bug (COMF450) — registration + execCheck", () => {
  it("extracts actual syrup and rice starter items, and ferments inventory pre-ages", () => {
    for (const [name, id, amount] of [["发酵糖浆", 662, 5], ["大米酒曲", 671, 1]] as const) {
      const state = atJar();
      state.varFerment = name;
      state.varWater = "普通的水";
      const result = sakeBug450HandlerEntry.handler(ctx(state, pickOneAnswer("swap")));
      expect(result.state.items?.[id]).toBe(amount);
      expect(result.events.some(event => event.kind === "NARRATION" && event.text.includes(name))).toBe(true);
    }
    for (const [name, id, finished] of [["陈酿前的莓子酒", 661, "莓子酒"], ["陈酿前的朗姆酒", 663, "白朗姆酒"], ["陈酿前的白兰地", 664, "白兰地VS"], ["陈酿前的草莓白兰地", 674, "草莓白兰地"]] as const) {
      const state = atJar();
      state.items = { [id]: 1 };
      const index = brewAdditions("普通的水").findIndex(recipe => recipe.result === name);
      const result = sakeBug450HandlerEntry.handler(ctx(state, pickOneAnswer(`add:${index}`)));
      expect(result.state.items?.[id]).toBeUndefined();
      expect(currentFerment(result.state)).toBe(name);
      for (let day = 0; day < 5; day++) runBrewTick(result.state);
      expect(currentFerment(result.state)).toBe(finished);
    }
  });
  it("registers 450", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(450)).toBe(true);
  });

  it("passes at 神社:厨房; blocks elsewhere / time-stop / 诶嘿嘿", () => {
    expect(sakeBug450HandlerEntry.execCheck!(ctx(atJar())).ok).toBe(true);

    const away = atJar();
    away.master.location = "神社:居間";
    expect(sakeBug450HandlerEntry.execCheck!(ctx(away)).ok).toBe(false);

    const frozen = atJar();
    frozen.flagStore[FLAG_ID.時間停止] = 1;
    expect(sakeBug450HandlerEntry.execCheck!(ctx(frozen)).ok).toBe(false);

    const ehe = atJar();
    ehe.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(sakeBug450HandlerEntry.execCheck!(ctx(ehe)).ok).toBe(false);
  });
});

describe("sake-bug (COMF450) — prompt lineup", () => {
  it("offers 替换水 only when carrying water; feed only when held", () => {
    const dry = atJar();
    let ids = sakeBug450HandlerEntry.prompt!(ctx(dry)).options.map((o) => o.id);
    expect(ids).not.toContain("swap");

    const wet = atJar();
    wet.varWater = "雾之湖的水";
    ids = sakeBug450HandlerEntry.prompt!(ctx(wet)).options.map((o) => o.id);
    expect(ids).toContain("swap");
    expect(ids).not.toContain("swap_fish");

    wet.items = { 642: 1 }; // 鱼粕
    ids = sakeBug450HandlerEntry.prompt!(ctx(wet)).options.map((o) => o.id);
    expect(ids).toContain("swap_fish");
  });

  it("base water 普通的水 offers its addition recipes (raw produce assumed available)", () => {
    const state = atJar(); // jar defaults 普通的水
    let opts = sakeBug450HandlerEntry.prompt!(ctx(state)).options;
    // At least one add:* option (e.g. 马铃薯→薯类酒曲, produce unmapped→assumed held).
    expect(opts.some((o) => String(o.id).startsWith("add:"))).toBe(false);

    state.items = { 372: 10 }; // 马铃薯 → 薯类酒曲
    opts = sakeBug450HandlerEntry.prompt!(ctx(state)).options;
    expect(opts.some((o) => String(o.id).startsWith("add:"))).toBe(true);
  });

  it("TSP options gated on 灵力 + a fermentation target", () => {
    const state = atJar(); // 普通的水 ferments → 浊酒 (has target)
    state.master.state.BASE[BASE_ID.TSP] = 2400;
    let ids = sakeBug450HandlerEntry.prompt!(ctx(state)).options.map((o) => o.id);
    expect(ids).toContain("tsp");
    expect(ids).not.toContain("crimson");

    state.master.state.BASE[BASE_ID.TSP] = 4000;
    state.items = { 871: 1 }; // 绯红之王
    ids = sakeBug450HandlerEntry.prompt!(ctx(state)).options.map((o) => o.id);
    expect(ids).toContain("crimson");

    // A terminal jar (清酒) has no target → no TSP options.
    const terminal = atJar();
    terminal.varFerment = "清酒";
    terminal.master.state.BASE[BASE_ID.TSP] = 4000;
    ids = sakeBug450HandlerEntry.prompt!(ctx(terminal)).options.map((o) => o.id);
    expect(ids).not.toContain("tsp");
  });
});

describe("sake-bug (COMF450) — settlement", () => {
  it("swap water: extracts brew, jar becomes water, TIME +5", () => {
    const state = atJar();
    state.varFerment = "浊酒"; // yields 10 + RAND
    state.varWater = "雾之湖的水";
    state.master.state.TALENT[TALENT_ID.酒造家] = 0;
    // rng int → 0: 浊酒 醸造数 = 10 + RAND:(1) = 10.
    const r = sakeBug450HandlerEntry.handler(ctx(state, pickOneAnswer("swap")));
    expect(r.outcome).toBe("ok");
    expect(r.state.items?.[51]).toBe(10); // 浊酒 item id 51
    expect(r.state.varFerment).toBe("雾之湖的水");
    expect(r.state.varWater).toBe("");
    expect(r.state.brewDays).toBe(0);
    expect(r.state.time.tickValue).toBe(5);
  });

  it("swap of an aged sake drops 酒粕", () => {
    const state = atJar();
    state.varFerment = "古酒";
    state.varWater = "普通的水";
    const r = sakeBug450HandlerEntry.handler(ctx(state, pickOneAnswer("swap")));
    expect(r.state.items?.[672]).toBe(1); // 酒粕
  });

  it("add ingredient transforms the jar (浊酒 + 草木灰 → 灰持酒)", () => {
    const state = atJar();
    state.varFerment = "浊酒";
    state.items = { 667: 1 }; // 草木灰
    // 浊酒 has one addition: index 0 → 灰持酒.
    const r = sakeBug450HandlerEntry.handler(ctx(state, pickOneAnswer("add:0")));
    expect(r.state.varFerment).toBe("灰持酒");
    expect(r.state.items?.[667]).toBeUndefined(); // consumed
  });

  it("操纵时间造酒 spends 2400 灵力 and runs a ferment tick", () => {
    const state = atJar(); // 普通的水
    state.master.state.BASE[BASE_ID.TSP] = 3000;
    state.brewDays = 4; // one more day → transition to 浊酒
    const r = sakeBug450HandlerEntry.handler(ctx(state, pickOneAnswer("tsp")));
    expect(r.state.master.state.BASE[BASE_ID.TSP]).toBe(600);
    expect(r.state.varFerment).toBe("浊酒"); // 4+1=5 == 醸造日数
  });

  it("绯红之王 spends 4000 + the item, +9 DAY:10, ferments", () => {
    const state = atJar();
    state.master.state.BASE[BASE_ID.TSP] = 5000;
    state.items = { 871: 1 };
    const r = sakeBug450HandlerEntry.handler(ctx(state, pickOneAnswer("crimson")));
    expect(r.state.master.state.BASE[BASE_ID.TSP]).toBe(1000);
    expect(r.state.items?.[871]).toBeUndefined();
    expect(r.state.varFerment).toBe("浊酒"); // 0+9+1 >= 5
  });

  it("forged addition pick without ingredients is rejected without a turn", () => {
    const state = atJar(); // 普通的水, but no 马铃薯
    const r = sakeBug450HandlerEntry.handler(ctx(state, pickOneAnswer("add:0")));
    expect(r.outcome).toBe("noop");
    expect(currentFerment(r.state)).toBe("普通的水");
    expect(r.state.time.tickValue).toBe(0);
  });

  it("no valid pick → 离开, no turn", () => {
    const state = atJar();
    const r = sakeBug450HandlerEntry.handler(ctx(state, pickOneAnswer("nonsense")));
    expect(r.outcome).toBe("noop");
    expect(r.state.time.tickValue).toBe(0);
    expect(currentFerment(r.state)).toBe("普通的水");
  });
});
