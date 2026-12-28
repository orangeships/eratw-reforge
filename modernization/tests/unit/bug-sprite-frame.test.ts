/**
 * 斗虫字符画与宝可梦式对战帧的回归测试。
 *
 * Guards the two things that are easy to break and hard to see: that every
 * catalogued species still resolves to a non-empty sprite, and that every frame
 * line is exactly `FRAME_WIDTH` *display cells* wide (a CJK glyph counts 2, so
 * a naive `String.length` check would pass while the box rules tear apart).
 */

import { describe, it, expect } from "vitest";
import { BUG_CATALOG } from "../../runtime/state/bug-catching.js";
import {
  BATTLE_SPRITE_HEIGHT,
  FAMILY_COUNT,
  SPRITE_H,
  SPRITE_W,
  bugArchetype,
  bugSprite,
  spriteCoverage,
} from "../../runtime/state/bug-sprite.js";
import {
  FRAME_WIDTH,
  charCells,
  padCells,
  renderBattleFrame,
  wrap,
} from "../../runtime/state/mushi-battle-frame.js";
import { runBugBattle, toBattleBug, type BattleBattler } from "../../runtime/state/bug-battle.js";

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const caught = (bugNum: number, rank: number) => ({
  id: `x${bugNum}`, bugNum, rank, gType: false, xType: false, caughtDay: 1, location: "神社",
});

function battler(player: number, name: string, nums: readonly number[]): BattleBattler {
  const bugs = [0, 1, 2].map((i) =>
    nums[i] == null ? (undefined as never) : (toBattleBug(caught(nums[i]!, 30 - i * 6), 0, i + 1) as never),
  );
  return {
    player, charaNum: player === 1 ? 0 : player, name, team: player % 2,
    mental: 400, bugs, standIndex: 0, forfeited: false, placement: 0, status: [],
  };
}

describe("bug sprites", () => {
  it("draws every catalogued species", () => {
    const coverage = spriteCoverage();
    expect(coverage.species).toBe(BUG_CATALOG.length);
    expect(coverage.drawn).toBe(coverage.species);
    expect(coverage.families).toBe(FAMILY_COUNT);
    expect(BATTLE_SPRITE_HEIGHT).toBe(SPRITE_H);
  });

  it("produces rectangular, non-empty sprites", () => {
    for (const def of BUG_CATALOG) {
      const sprite = bugSprite(def.num);
      expect(sprite.rows.length).toBeGreaterThan(0);
      expect(sprite.width).toBeGreaterThan(0);
      expect(sprite.rows.some((row) => row.trim().length > 0)).toBe(true);
    }
  });

  it("is deterministic — same species, same sprite, every call", () => {
    for (const num of [1, 19, 88, 93, 209, 241]) {
      expect(bugSprite(num)).toEqual(bugSprite(num));
    }
  });

  it("keeps archetype sprites inside the standard battle box", () => {
    for (const def of BUG_CATALOG) {
      const sprite = bugSprite(def.num);
      // The hand-drawn sheets are 34 cells so the battle frame can indent one
      // uniformly; nothing may exceed that.
      expect(sprite.width).toBeLessThanOrEqual(SPRITE_W);
      expect(sprite.height).toBeLessThanOrEqual(SPRITE_H);
    }
  });

  it("resolves archetypes from names the tribe column does not cover", () => {
    // 蝉 has no [蝉] tribe tag upstream, and [多脚] mixes spiders/scorpions in.
    expect(bugArchetype(BUG_CATALOG.find((b) => b.name === "油蝉")!)).toBe("蝉");
    expect(bugArchetype(BUG_CATALOG.find((b) => b.name === "跳蛛")!)).toBe("蛛");
    expect(bugArchetype(BUG_CATALOG.find((b) => b.name === "蝎子")!)).toBe("蝎");
    // 金龟 is a scarab beetle, NOT a reptile despite containing 龟.
    expect(bugArchetype(BUG_CATALOG.find((b) => b.name === "艳金龟")!)).toBe("甲虫");
  });
});

describe("cell-width helpers", () => {
  it("counts CJK as two cells and Latin as one", () => {
    expect(charCells("A")).toBe(1);
    expect(charCells("　")).toBe(2);
    expect(charCells("虫")).toBe(2);
    // Box/block/dingbat runs are Ambiguous width; the game font renders them
    // full-width, so the model must count them as two cells.
    expect(charCells("█")).toBe(2);
    expect(charCells("─")).toBe(2);
    expect(charCells("★")).toBe(2);
  });

  it("padCells reaches an exact cell count", () => {
    const cellsOf = (text: string): number =>
      [...text].reduce((sum, ch) => sum + charCells(ch), 0);
    expect(cellsOf(padCells("虫", 6))).toBe(6);
    expect(cellsOf(padCells("菜粉蝶", 12))).toBe(12);
    expect(cellsOf(padCells("Reimu", 12))).toBe(12);
    // Truncation never splits a wide glyph; the shortfall is padded back out so
    // every rule in a frame keeps its exact width.
    expect(cellsOf(padCells("菜粉蝶", 5))).toBe(5);
  });

  it("wrap never exceeds the requested width", () => {
    const long = "【八云紫】《赫拉克勒斯大兜虫》的『通常攻撃』！".repeat(4);
    for (const line of wrap(long, 40)) {
      expect([...line].reduce((sum, ch) => sum + charCells(ch), 0)).toBeLessThanOrEqual(40);
    }
  });
});

describe("battle frames", () => {
  const battlers = [battler(1, "你", [88, 84, 78]), battler(2, "八云紫", [93, 19, 1])];
  const result = runBugBattle(
    { battlers, field: 1 | 2, team: false, maxRounds: 25 },
    seeded(3),
  );

  it("records a snapshot per round so HP actually progresses", () => {
    expect(result.snapshots.length).toBe(result.rounds.length + 1);
    const first = result.snapshots[0]!;
    expect(first[0]!.bugName).toBe("独角仙");
    // Somewhere along the way the opponent must have taken damage.
    const last = result.snapshots[result.snapshots.length - 1]!;
    expect(last[1]!.hp).toBeLessThan(first[1]!.maxHp);
  });

  it("emits frames whose every line is exactly FRAME_WIDTH cells", () => {
    const frame = renderBattleFrame({
      snapshots: result.snapshots[0]!,
      field: 1 | 2,
      round: 1,
      message: "【八云紫】《赫拉克勒斯大兜虫》的『通常攻撃』！",
      log: ["◆回合 1 ＜场地类型：[草原][花畑]＞"],
    });
    expect(frame.length).toBeGreaterThan(0);
    for (const line of frame) {
      const cells = [...line].reduce((sum, ch) => sum + charCells(ch), 0);
      expect(cells).toBe(FRAME_WIDTH);
    }
  });

  it("stages the two battlers on opposite corners like the reference layout", () => {
    const frame = renderBattleFrame({
      snapshots: result.snapshots[0]!,
      field: 1 | 2,
      round: 1,
      message: "开始",
    }).join("\n");
    const lines = frame.split("\n");
    // Enemy panel sits in the top-left band; the player's panel is lower.
    const panelLine = lines.findIndex((line) => line.includes("独角仙"));
    const enemyLine = lines.findIndex((line) => line.includes("赫拉克勒斯"));
    expect(enemyLine).toBeGreaterThanOrEqual(0);
    expect(panelLine).toBeGreaterThan(enemyLine);
  });

  it("never right-aligns: no row carries a closing border", () => {
    const frame = renderBattleFrame({
      snapshots: result.snapshots[0]!,
      field: 1 | 2,
      round: 1,
      message: "测试",
    });
    // Box glyphs are Ambiguous-width, so a right `│` would land on a different
    // column per machine. Nothing may terminate a row with a closing border.
    expect(frame.some((line) => line.endsWith("┐") || line.endsWith("┘") || line.endsWith("┤"))).toBe(false);
    // Panel and rule rows anchor to the same first column.
    const chrome = frame.filter((line) => /^[│├└◆]/.test(line));
    expect(chrome.length).toBeGreaterThan(0);
    expect(chrome.every((line) => ["│", "├", "└", "◆"].includes(line[0] ?? ""))).toBe(true);
  });

  it("drops the sprite band when a slot is spent", () => {
    const knockedOut = result.snapshots.find((snap) => snap[0]?.bugNum === null) ?? result.snapshots[0]!;
    const down = renderBattleFrame({ snapshots: knockedOut, field: 1 | 2, round: 2, message: "倒下" });
    const alive = renderBattleFrame({ snapshots: result.snapshots[0]!, field: 1 | 2, round: 2, message: "倒下" });
    // A KO'd slot must not reserve a full-height blank band.
    expect(down.length).toBeLessThan(alive.length);
  });
});
