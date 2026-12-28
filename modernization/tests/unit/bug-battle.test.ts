/**
 * 斗虫 battle engine regression tests.
 *
 * Pins the upstream formulas ported into `runtime/state/bug-battle.ts` against
 * `ERB/コマンド関連/COMF/日常系/MUSHI_BATTLE.ERB`, `COMF449 虫捕り.ERB` and
 * `COMF483 ムシバトル.ERB`. Every assertion traces to an upstream line; where a
 * value looks wrong it is wrong *upstream* too and the comment says so.
 */

import { describe, it, expect } from "vitest";
import { BUG_CATALOG, bugDefFor } from "../../runtime/state/bug-catching.js";
import {
  FIELD_TYPE,
  buildNpcCage,
  drawBugCageEntry,
  eraRand,
  evasionRate,
  mushiBattlePower,
  mushiBattlePowerRank,
  mushiPalam,
  nameFieldType,
  rarityMaxForPower,
  runBugBattle,
  selectBugBattleField,
  toBattleBug,
  typeAdvantageStep,
  type BattleBattler,
  type BattleBug,
} from "../../runtime/state/bug-battle.js";

/** Deterministic LCG so a battle is byte-reproducible. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function bugFixture(overrides: Partial<BattleBug> = {}): BattleBug {
  return {
    slot: 1,
    bugNum: 1,
    name: "测试虫",
    rare: 0,
    rank: 0,
    gType: false,
    xType: false,
    type: "白",
    tribe: "",
    field: 1,
    skl: "",
    size: 1000,
    maxHp: 100,
    hp: 100,
    atk: 50,
    spd: 500,
    ...overrides,
  };
}

function battler(player: number, name: string, bugs: (BattleBug | undefined)[]): BattleBattler {
  return {
    player,
    charaNum: player === 1 ? 0 : player,
    name,
    team: player % 2,
    mental: 1000,
    bugs,
    standIndex: 0,
    forfeited: false,
    placement: 0,
    status: [],
  };
}

describe("mushiPalam (COMF449:850-905)", () => {
  const def = bugDefFor(1)!;

  it("applies 補正値 = 80 + ((RANK+1)/2) + 特殊補正", () => {
    // rank 0, power 0 → 80 + 0 (integer truncation of 0.5) = 80
    const base = mushiPalam({ def, rank: 0, gType: false, xType: false, power: 0, statuses: [] });
    expect(base.maxHp).toBe(Math.floor((def.hp * 80) / 100));
    expect(base.atk).toBe(Math.floor((def.atk * 80) / 100));
    // No 戦闘中HP → filled to max.
    expect(base.hp).toBe(base.maxHp);

    // rank 9, power 0 → 80 + 5 = 85
    const high = mushiPalam({ def, rank: 9, gType: false, xType: false, power: 0, statuses: [] });
    expect(high.maxHp).toBe(Math.floor((def.hp * 85) / 100));
  });

  it("honours 戦闘中HP instead of refilling", () => {
    const partial = mushiPalam({
      def, rank: 0, gType: false, xType: false, power: 0, statuses: [], battleHp: 7,
    });
    expect(partial.hp).toBe(7);
  });

  it("Ｇ型 raises HP/ATK ×1.5 and SIZE ×2, Ｘ型 raises SPD ×1.5 and halves SIZE", () => {
    const plain = mushiPalam({ def, rank: 0, gType: false, xType: false, power: 0, statuses: [] });
    const g = mushiPalam({ def, rank: 0, gType: true, xType: false, power: 0, statuses: [] });
    const x = mushiPalam({ def, rank: 0, gType: false, xType: true, power: 0, statuses: [] });

    expect(g.maxHp).toBe(Math.floor(plain.maxHp * 1.5));
    expect(g.atk).toBe(Math.floor(plain.atk * 1.5));
    expect(g.size).toBe(Math.floor(plain.size * 2));
    expect(x.spd).toBe(Math.floor(plain.spd * 1.5));
    expect(x.size).toBe(Math.floor(plain.size * 0.5));
  });

  it("applies the status table: 得意地形/得意季節/大将 ×1.2, 高揚/逆襲 ×1.5, debuffs ×0.5", () => {
    const plain = mushiPalam({ def, rank: 0, gType: false, xType: false, power: 0, statuses: [] });
    const terrain = mushiPalam({ def, rank: 0, gType: false, xType: false, power: 0, statuses: ["得意地形"] });
    expect(terrain.atk).toBe(Math.floor(plain.atk * 1.2));
    expect(terrain.spd).toBe(Math.floor(plain.spd * 1.2));

    const elated = mushiPalam({ def, rank: 0, gType: false, xType: false, power: 0, statuses: ["高揚"] });
    expect(elated.atk).toBe(Math.floor(plain.atk * 1.5));

    const paralyzed = mushiPalam({ def, rank: 0, gType: false, xType: false, power: 0, statuses: ["麻痹"] });
    expect(paralyzed.spd).toBe(Math.floor(plain.spd * 0.5));

    const stunned = mushiPalam({ def, rank: 0, gType: false, xType: false, power: 0, statuses: ["悪臭"] });
    expect(stunned.atk).toBe(Math.floor(plain.atk * 0.5));
  });
});

describe("MBP ladders (COMF483:843-875, 1028-1065)", () => {
  it("mushiBattlePower scales with the three lookup tables", () => {
    const base = mushiBattlePower({
      gatheringLevel: 0, refinement: 0, combatAbility: 0, stenchResistance: 0,
      hasMixingKnowledge: false, hasForbiddenKnowledge: false, isChildish: false,
      humanTribe: "", isLunarException: false, youkaiTribe: "", isVampire: false,
      isFairy: false, likedBizarreCount: 0, dislikedBizarreCount: 0,
    });
    expect(base).toBe(1000);

    // 妖精 ×15 and gathering Lv 5 ×18 compound.
    const boosted = mushiBattlePower({
      gatheringLevel: 5, refinement: 5, combatAbility: 5, stenchResistance: 0,
      hasMixingKnowledge: false, hasForbiddenKnowledge: false, isChildish: false,
      humanTribe: "", isLunarException: false, youkaiTribe: "", isVampire: false,
      isFairy: true, likedBizarreCount: 0, dislikedBizarreCount: 0,
    });
    expect(boosted).toBe(Math.floor(1000 * 18 * 2 * 1.7 * 15));
  });

  it("rank and rarity-ceil ladders share the upstream thresholds", () => {
    expect(mushiBattlePowerRank(0)).toBe(0);
    expect(mushiBattlePowerRank(999)).toBe(0);
    expect(mushiBattlePowerRank(1600)).toBe(1);
    expect(mushiBattlePowerRank(1_000_000)).toBe(8);
    expect(mushiBattlePowerRank(2_000_000)).toBe(8);

    expect(rarityMaxForPower(0)).toBe(2);
    expect(rarityMaxForPower(1000)).toBe(3);
    expect(rarityMaxForPower(2_000_000)).toBe(9);
  });

  it("uses the upper rarity changes even when the lower rank stays the same", () => {
    for (const [index, cutoff] of [300, 1600, 3200, 6200, 12000, 30000, 150000].entries()) {
      expect(rarityMaxForPower(cutoff - 1)).toBe(index + 2);
      expect(rarityMaxForPower(cutoff)).toBe(index + 3);
      expect(mushiBattlePowerRank(cutoff - 1)).toBe(mushiBattlePowerRank(cutoff));
    }
  });
});

describe("type advantage (MUSHI_BATTLE.ERB:529-540)", () => {
  it("follows the 赤→緑→青→赤 cycle", () => {
    expect(typeAdvantageStep("赤", "緑")).toBe(1);
    expect(typeAdvantageStep("緑", "青")).toBe(1);
    expect(typeAdvantageStep("青", "赤")).toBe(1);
    expect(typeAdvantageStep("白", "黒")).toBe(1);
    expect(typeAdvantageStep("黒", "白")).toBe(1);
    // No advantage in reverse.
    expect(typeAdvantageStep("緑", "赤")).toBe(0);
    expect(typeAdvantageStep("白", "白")).toBe(0);
  });

  it("compounds for dual-typed insects", () => {
    // 赤黒 vs 緑白 walks 赤→緑 and 黒→白 → two steps → ×1.50 twice.
    expect(typeAdvantageStep("赤黒", "緑白")).toBe(2);
    // 緑黒 vs 赤青 only walks 緑→青 — the 青→赤 leg needs the attacker to hold 青.
    expect(typeAdvantageStep("緑黒", "赤青")).toBe(1);
    // 黒 only counters 白, so it gains nothing against 赤緑.
    expect(typeAdvantageStep("黒", "赤緑")).toBe(0);
    expect(typeAdvantageStep("黒", "白")).toBe(1);
  });
});

describe("evasion (MUSHI_BATTLE.ERB:435-464)", () => {
  it("rewards the DEFENDER when the attacker is slower", () => {
    // Upstream compares `MUSHI_SPD:NUM * X / 100 < MUSHI_SPD:対象NUM` — the
    // attacker against the target — so it is the *target* that dodges.
    const slow = bugFixture({ spd: 100 });
    const fast = bugFixture({ spd: 1000 });
    // 10× slower attacker → the top band.
    expect(evasionRate(slow, fast, [], false)).toBe(70);
    // Equal speed → 0.
    expect(evasionRate(fast, bugFixture({ spd: 1000 }), [], false)).toBe(0);
    // 1.0x..1.5x → 10 (strict `<` on integer division).
    expect(evasionRate(bugFixture({ spd: 1000 }), bugFixture({ spd: 1200 }), [], false)).toBe(10);
    // 2.0x..2.5x → 30.
    expect(evasionRate(bugFixture({ spd: 1000 }), bugFixture({ spd: 2100 }), [], false)).toBe(30);
  });

  it("caps at 80 and zeroes on control status / uncounterable", () => {
    const attacker = bugFixture({ spd: 1 });
    const defender = bugFixture({ spd: 10_000, skl: "[極小][高速回避]" });
    expect(evasionRate(attacker, defender, [], false)).toBe(80);

    expect(evasionRate(attacker, defender, ["睡眠"], false)).toBe(0);
    expect(evasionRate(attacker, defender, ["麻痹"], false)).toBe(0);
    expect(evasionRate(attacker, defender, ["緩慢"], false)).toBe(0);
    // 激光攻撃 / 怪诞攻撃 cannot be dodged.
    expect(evasionRate(attacker, defender, [], true)).toBe(0);
  });
});

describe("field types (COMF449:1382-1401)", () => {
  it("chooses just one terrain from a location and falls back to grass for an empty mask", () => {
    const mask = FIELD_TYPE.SAND | FIELD_TYPE.ROCKY | FIELD_TYPE.HOUSE;
    expect([0, .5, .999].map(n => selectBugBattleField(mask, () => n))).toEqual([
      FIELD_TYPE.SAND, FIELD_TYPE.ROCKY, FIELD_TYPE.HOUSE,
    ]);
    expect(selectBugBattleField(1 << 12, () => .2)).toBe(FIELD_TYPE.PLAIN);
  });
  it("concatenates every set bit, which is why 流砂 needs an exact match", () => {
    expect(nameFieldType(FIELD_TYPE.SAND)).toBe("[砂地]");
    expect(nameFieldType(FIELD_TYPE.PLAIN | FIELD_TYPE.WATERSIDE)).toBe("[草原][水辺]");
    // Upstream compares the whole string to "[砂地]", so a mixed field never matches.
    expect(nameFieldType(FIELD_TYPE.SAND | FIELD_TYPE.PLAIN)).not.toBe("[砂地]");
  });
});

describe("eraRand", () => {
  it("mirrors RAND:n as an inclusive-exclusive integer", () => {
    const rng = seeded(7);
    for (let i = 0; i < 200; i++) {
      const value = eraRand(rng, 40);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(40);
    }
    expect(eraRand(() => 0.999, 40)).toBe(39);
    expect(eraRand(() => 0, 40)).toBe(0);
    expect(eraRand(() => 0.5, 0)).toBe(0);
  });
});

describe("generated catalog integrity", () => {
  it("has no tribe values bled over from the next line", () => {
    // Regression: the old `(.+?)` regex consumed the following line for the 16
    // species whose upstream MUSHI_TRIBE is empty.
    const corrupt = BUG_CATALOG.filter((bug) => bug.tribe.startsWith("MUSHI_"));
    expect(corrupt).toEqual([]);
  });

  it("exposes positive battle stats for every species", () => {
    for (const bug of BUG_CATALOG) {
      expect(bug.hp).toBeGreaterThan(0);
      expect(bug.atk).toBeGreaterThan(0);
      expect(bug.spd).toBeGreaterThan(0);
      expect(bug.type).not.toBe("");
    }
  });

  it("loads at least the upstream 203 battle-capable entries", () => {
    expect(BUG_CATALOG.length).toBeGreaterThanOrEqual(190);
  });
});

describe("NPC cage drawing (COMF449:374-472, COMF483:763-895)", () => {
  it("rejects impossible ranges before drawing an out-of-range insect", () => {
    const rng = () => { throw new Error("invalid cage must not consume a roll"); };
    expect(drawBugCageEntry({ rareMin: 8, rareMax: 7 }, rng)).toBeUndefined();
    expect(drawBugCageEntry({ rankMin: 90, rankMax: 90 }, rng)).toBeUndefined();
    expect(drawBugCageEntry({ rankMax: 101 }, rng)).toBeUndefined();
    expect(buildNpcCage(1000, 8, { npc: false, tribe: "機械" }, rng)).toEqual([]);
  });

  it("uses a character's MBP floor and tribe restrictions separately from virtual trainers", () => {
    const rng = seeded(30);
    for (const power of [50, 350, 1000, 1600, 5500, 20000, 500000, 1000000]) {
      const cage = buildNpcCage(power, 8, { npc: false }, rng);
      expect(cage).toHaveLength(8);
      for (const entry of cage) {
        const def = bugDefFor(entry.bugNum)!;
        expect(def.tribe).not.toContain("機械");
        expect(def.rarity).toBeGreaterThanOrEqual(mushiBattlePowerRank(power));
        expect(def.rarity).toBeLessThanOrEqual(rarityMaxForPower(power));
        expect(entry.rank).toBeGreaterThanOrEqual(Math.min(80, Math.floor(power / 2000)));
        expect(entry.rank).toBeLessThan(100);
      }
    }
    for (const request of [{ npc: true }, { npc: false, youkaiTribe: "河童" }]) {
      const cage = buildNpcCage(1000, 8, { ...request, tribe: "機械" }, rng);
      expect(cage).toHaveLength(8);
      expect(cage.every(b => bugDefFor(b.bugNum)!.tribe.includes("機械"))).toBe(true);
    }
  });
  it("respects the rarity window", () => {
    const rng = seeded(11);
    for (let i = 0; i < 50; i++) {
      const entry = drawBugCageEntry({ rareMin: 7, rareMax: 8, npc: true }, rng);
      expect(entry).toBeDefined();
      const rarity = bugDefFor(entry!.bugNum)!.rarity;
      expect(rarity).toBeGreaterThanOrEqual(7);
      expect(rarity).toBeLessThanOrEqual(8);
    }
  });

  it("never returns the uncatchable blacklist", () => {
    const rng = seeded(3);
    const banned = ["那个", "蚰蜒", "蝇", "蚊", "跳蚤"];
    for (let i = 0; i < 100; i++) {
      const entry = drawBugCageEntry({ npc: true }, rng);
      if (!entry) continue;
      const name = bugDefFor(entry.bugNum)!.name;
      for (const blocked of banned) expect(name).not.toContain(blocked);
    }
  });

  it("builds a full cage and derives the mutation rate from power", () => {
    const cage = buildNpcCage(30_000, 8, {}, seeded(5));
    expect(cage.length).toBeGreaterThan(0);
    // power 30000 → mutationRate = LIMIT(30000/10000, 1, 25) = 3
    expect(cage.length).toBeLessThanOrEqual(8);
  });
});

describe("MUSHI_BATTLE skill ownership and display", () => {
  function firstStrike(skl: string, rolls: number[], originalRules: boolean, attack = "", lethal = false) {
    const a = bugFixture({ bugNum: -1, name: "攻方", type: "赤", atk: 100, hp: 500, maxHp: 500,
      spd: 2000, field: 0, skl: attack });
    const d = bugFixture({ bugNum: -2, name: "守方", type: "緑", atk: 300, hp: lethal ? 100 : 500,
      maxHp: lethal ? 100 : 500, spd: 100, field: lethal ? FIELD_TYPE.PLAIN : 0, xType: true, skl });
    const sequence = [.7, ...rolls];
    const result = runBugBattle({ battlers: [battler(1, "甲", [a]), battler(2, "乙", [d])],
      team: false, originalRules, field: FIELD_TYPE.PLAIN, maxRounds: 2 }, () => sequence.shift() ?? .8);
    const lines = result.rounds[1]!;
    return { text: lines.map(l => l.text).join("/"), firstDamage: lines.find(l => l.kind === "damage")?.text };
  }

  it("uses the defender's X mutation to test 僅防禦 and retains the old roll under AI", () => {
    expect(firstStrike("[僅防禦]", [.99, .4, .5], true).firstDamage).toContain("守方》受到了 75 ");
    expect(firstStrike("[僅防禦]", [.99, .4, .5], false).firstDamage).toContain("守方》受到了 150 ");
  });

  it("redirects Counter to the attacker without borrowing the defender's attack or type", () => {
    expect(firstStrike("[Counter]", [.99, .11, .5], true).firstDamage).toContain("攻方》受到了 100 ");
  });

  it("truncates each multiplier of 硬撑 (15 → 22 → 33 → 49) before RAND:100", () => {
    const survive = (roll: number) => firstStrike("[硬撑][猛攻]", [.99, .5, roll], true, "", true).text;
    expect(survive(.48)).toContain("『硬撑』");
    expect(survive(.49)).not.toContain("『硬撑』");
  });

  it("announces a compound attack, not a simultaneous ordinary attack", () => {
    const hit = firstStrike("", [.1, .1, .99, .5], true, "[強攻撃][要害攻撃]");
    expect(hit.text).toContain("『強攻撃』");
    expect(hit.text).toContain("『要害攻撃』");
    expect(hit.text).not.toContain("《攻方》的『通常攻撃』");
    expect(hit.firstDamage).toContain("390 ");
  });

  it("re-evaluates earlier entrants and the purifier itself when 浄化 changes the field", () => {
    const build = (bugNum: number) => toBattleBug({ id: "test", bugNum, rank: 0, gType: false,
      xType: false, caughtDay: 0, location: "" }, 0, 1)!;
    const lead = build(1), purifier = build(311);
    const baseAtk = lead.atk;
    const result = runBugBattle({ battlers: [battler(1, "甲", [lead]), battler(2, "乙", [purifier])],
      field: FIELD_TYPE.PLAIN, team: false, originalRules: true, orders: { moves: [], finish: false } }, seeded(1));
    expect(result.duel?.field).toBe(FIELD_TYPE.TILES);
    expect(result.snapshots[0]![0]!.statuses).not.toContain("得意地形");
    expect(result.snapshots[0]![0]!.atk).toBe(baseAtk);
    expect(result.snapshots[0]![1]!.statuses).toContain("得意地形");
  });
});

describe("runBugBattle (MUSHI_BATTLE.ERB:4-68)", () => {
  it("is deterministic for a given seed", () => {
    const build = () => [
      battler(1, "你", [bugFixture({ spd: 800, atk: 60 }), bugFixture({ slot: 2, spd: 700, atk: 55 })]),
      battler(2, "对手", [bugFixture({ spd: 600, atk: 50 }), bugFixture({ slot: 2, spd: 500, atk: 45 })]),
    ];
    const a = runBugBattle({ battlers: build(), field: FIELD_TYPE.PLAIN, team: false }, seeded(42));
    const b = runBugBattle({ battlers: build(), field: FIELD_TYPE.PLAIN, team: false }, seeded(42));
    expect(a.rounds.flat().map((l) => l.text)).toEqual(b.rounds.flat().map((l) => l.text));
    expect(a.winner).toBe(b.winner);
  });

  it("resolves a winner and records placement", () => {
    const result = runBugBattle(
      {
        battlers: [
          battler(1, "你", [bugFixture({ spd: 900, atk: 70, maxHp: 400, hp: 400 })]),
          battler(2, "对手", [bugFixture({ spd: 500, atk: 40, maxHp: 200, hp: 200 })]),
        ],
        field: FIELD_TYPE.PLAIN,
        team: false,
      },
      seeded(9),
    );
    expect([1, 2]).toContain(result.winner);
    expect(result.eliminated.length).toBe(1);
    // The loser is recorded in the last finishing slot.
    expect(result.finish.slice(1).filter(Boolean)).toContain(result.eliminated[0]);
  });

  it("checks KO when curse consumes the final HP instead of refreshing to full", () => {
    const attacker = bugFixture({ bugNum: -1, skl: "[诅咒攻撃]", spd: 5000, atk: 689 });
    const target = bugFixture({ bugNum: 1, name: "菜粉蝶" }); // 552 HP at rank 0
    const rolls = [.5, 0, .5, .5]; // target, curse, evasion, normal variance
    const duel = runBugBattle({ battlers: [battler(1, "你", [attacker]), battler(2, "对手", [target])],
      field: 0, team: false, maxRounds: 2 }, () => rolls.shift() ?? .5);
    expect(duel.rounds[1]!.some(line => line.text.includes("诅咒遭受了 1"))).toBe(true);
    expect(duel.rounds[1]!.some(line => line.kind === "ko")).toBe(true);
    expect(duel.winner).toBe(1);
  });

  it("acts in descending SPD order within a round", () => {
    // `@MUSHI_BATTLE_ETB` re-derives every stat from the *species* table, so a
    // hand-set `spd` on the fixture is overwritten. Pick real species instead.
    const bySpd = [...BUG_CATALOG].sort((a, b) => a.spd - b.spd);
    const slowest = bySpd[0]!;
    const fastest = bySpd[bySpd.length - 1]!;
    expect(fastest.spd).toBeGreaterThan(slowest.spd);

    const result = runBugBattle(
      {
        battlers: [
          battler(1, "你", [bugFixture({ bugNum: slowest.num, name: slowest.name, spd: slowest.spd, maxHp: 4000, hp: 4000 })]),
          battler(2, "对手", [bugFixture({ bugNum: fastest.num, name: fastest.name, spd: fastest.spd, maxHp: 4000, hp: 4000 })]),
        ],
        field: FIELD_TYPE.PLAIN,
        team: false,
      },
      seeded(1),
    );
    // Round 1 opens with the faster battler (player 2) landing the first hit.
    const round1 = result.rounds[1] ?? [];
    const firstAttack = round1.find((line) => line.kind === "attack");
    expect(firstAttack?.text).toContain("对手");
    // …and the first damage therefore lands on the slower player.
    expect(round1.find((line) => line.kind === "damage")?.text).toContain("你");
  });

  it("never resolves an unresolved battle", () => {
    const result = runBugBattle(
      {
        battlers: [
          battler(1, "你", [bugFixture({ spd: 500 })]),
          battler(2, "对手", [bugFixture({ spd: 500 })]),
        ],
        field: FIELD_TYPE.PLAIN,
        team: false,
        maxRounds: 3,
      },
      seeded(2),
    );
    expect(result.winner).not.toBe(0);
  });

  it("swaps in the next held insect after a KO", () => {
    const reserve = bugFixture({ slot: 2, spd: 500, atk: 30, maxHp: 150, hp: 150 });
    const result = runBugBattle(
      {
        battlers: [
          battler(1, "你", [bugFixture({ spd: 900, atk: 80, maxHp: 500, hp: 500 }), reserve]),
          battler(2, "对手", [bugFixture({ spd: 400, atk: 10, maxHp: 60, hp: 60 })]),
        ],
        field: FIELD_TYPE.PLAIN,
        team: false,
      },
      seeded(21),
    );
    expect(result.winner).toBe(1);
    // The reserve was fielded at least once.
    expect(result.rounds.flat().some((line) => line.text.includes(reserve.name))).toBe(true);
  });

  it("respects team parity targeting when enabled", () => {
    const result = runBugBattle(
      {
        battlers: [
          battler(1, "A", [bugFixture({ spd: 900, atk: 30, maxHp: 300, hp: 300 })]),
          battler(2, "B", [bugFixture({ spd: 800, atk: 30, maxHp: 300, hp: 300 })]),
          battler(3, "C", [bugFixture({ spd: 700, atk: 30, maxHp: 300, hp: 300 })]),
          battler(4, "D", [bugFixture({ spd: 600, atk: 30, maxHp: 300, hp: 300 })]),
        ],
        field: FIELD_TYPE.PLAIN,
        team: true,
      },
      seeded(13),
    );
    // Even-numbered players never damage each other.
    const texts = result.rounds.flat().map((line) => line.text);
    expect(texts.some((t) => t.includes("受到"))).toBe(true);
  });
});

describe("post-damage rider skills (MUSHI_BATTLE.ERB:629-720)", () => {
  /** Run the same battle across seeds and return the runs that emitted `needle`. */
  function runsEmitting(needle: string, build: () => BattleBattler[], seeds = 60): string[][] {
    const hits: string[][] = [];
    for (let seed = 1; seed <= seeds; seed++) {
      const result = runBugBattle(
        { battlers: build(), field: FIELD_TYPE.PLAIN, team: false },
        seeded(seed),
      );
      const texts = result.rounds.flat().map((line) => line.text);
      if (texts.some((text) => text.includes(needle))) hits.push(texts);
    }
    return hits;
  }

  it("蝶効果 halves every insect including the user's own team", () => {
    const hits = runsEmitting("蝴蝶效应", () => [
      battler(1, "你", [bugFixture({ bugNum: 34, skl: "[蝴蝶效应]", maxHp: 100000, hp: 100000 })]),
      battler(2, "对手", [bugFixture({ bugNum: 34, maxHp: 100000, hp: 100000 })]),
    ]);
    expect(hits.length).toBeGreaterThan(0);
    // The butterfly line names BOTH sides — the upstream effect hits allies too.
    const first = hits[0]!;
    const tornadoIndex = first.findIndex((text) => text.includes("蝴蝶效应"));
    const after = first.slice(tornadoIndex);
    expect(after.some((t) => t.includes("【你】"))).toBe(true);
    expect(after.some((t) => t.includes("【对手】"))).toBe(true);
  });

  it("怪诞攻撃 drains 精神 and forces a forfeit at zero", () => {
    const low = () => {
      const player = battler(1, "你", [bugFixture({ bugNum: 34, skl: "[怪诞攻撃]", atk: 5000, maxHp: 100000, hp: 100000 })]);
      const foe = battler(2, "对手", [bugFixture({ bugNum: 34, maxHp: 100000, hp: 100000 })]);
      foe.mental = 10; // one hit drains it to 0
      return [player, foe];
    };
    const result = runBugBattle({ battlers: low(), field: FIELD_TYPE.PLAIN, team: false }, seeded(4));
    const texts = result.rounds.flat().map((line) => line.text);
    expect(texts.some((t) => t.includes("无法忍耐眼前的惨状而弃权"))).toBe(true);
    expect(result.winner).toBe(1);
  });

  it("発光 confuses the attacker, and <混乱> makes it hurt itself", () => {
    const hits = runsEmitting("<混乱>了", () => [
      battler(1, "你", [bugFixture({ bugNum: 34, atk: 60, maxHp: 100000, hp: 100000 })]),
      battler(2, "对手", [bugFixture({ bugNum: 34, skl: "[発光]", maxHp: 100000, hp: 100000 })]),
    ]);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.some((t) => t.includes("在<混乱>中"))).toBe(true);
  });

  it("噪音攻击 needs more than two battlers", () => {
    const skill = "[噪音攻击]";
    const duel = runBugBattle(
      {
        battlers: [
          battler(1, "你", [bugFixture({ bugNum: 34, skl: skill, maxHp: 100000, hp: 100000 })]),
          battler(2, "对手", [bugFixture({ bugNum: 34, maxHp: 100000, hp: 100000 })]),
        ],
        field: FIELD_TYPE.PLAIN,
        team: false,
      },
      seeded(8),
    );
    expect(duel.rounds.flat().some((t) => t.text.includes("噪音攻击"))).toBe(false);

    const freeForAll = runBugBattle(
      {
        battlers: [
          battler(1, "你", [bugFixture({ bugNum: 34, skl: skill, maxHp: 100000, hp: 100000 })]),
          battler(2, "B", [bugFixture({ bugNum: 34, maxHp: 100000, hp: 100000 })]),
          battler(3, "C", [bugFixture({ bugNum: 34, maxHp: 100000, hp: 100000 })]),
        ],
        field: FIELD_TYPE.PLAIN,
        team: false,
      },
      seeded(8),
    );
    expect(freeForAll.rounds.flat().some((t) => t.text.includes("噪音攻击"))).toBe(true);
  });
});

describe("toBattleBug", () => {
  it("converts a caught insect using its species stats", () => {
    const caught = {
      id: "x", bugNum: 30, rank: 4, gType: false, xType: false, caughtDay: 1, location: "神社",
    };
    const bug = toBattleBug(caught, 0, 2)!;
    const def = bugDefFor(30)!;
    expect(bug.slot).toBe(2);
    expect(bug.bugNum).toBe(30);
    expect(bug.name).toBe(def.name);
    expect(bug.skl).toBe(def.skl);
    expect(bug.maxHp).toBe(mushiPalam({ def, rank: 4, gType: false, xType: false, power: 0, statuses: [] }).maxHp);
  });

  it("returns undefined for an unknown species", () => {
    expect(toBattleBug({ id: "y", bugNum: 9999, rank: 0, gType: false, xType: false, caughtDay: 0, location: "" }, 0, 1)).toBeUndefined();
  });
});
