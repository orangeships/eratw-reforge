/**
 * `@INFO_SITUATION` (INFO.ERB:1649-1711) — master situation tags.
 *
 * Pins:
 *   - `coffeeEffectTier`: 清醒劑 tiers `>240 极 / >180 强 / >120 中 / else 弱`,
 *     absent (≤0) → null.
 *   - `sleepinessSituation`: two mutually exclusive ladders — on a date away
 *     from base `>690 马上就得回去了 / >660 非常疲惫了 / >600 累了`; at base
 *     `>960 要睡眠 / >840 睡眠可(黄) / >720 睡眠可(粉黄)`.
 *   - `situationTags`: upstream order 挑逗 → 已锁门 → 约会(玩水) → 游泳 →
 *     睡意 → 清醒剂. `已锁门` is read-side only (write-side deferred).
 */
import { describe, it, expect } from "vitest";
import type { GameState } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { situationTags, sleepinessSituation, coffeeEffectTier } from "../../../runtime/state/situation.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { setEquipped } from "../../../runtime/state/tequip.js";
import { TFLAG_ID, setTflag } from "../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

/** `buildEmptyGameState` leaves 你起床 unset (0) → NEMUKE == tickValue. */
function baseState(tickValue: number): GameState {
  const s = buildEmptyGameState();
  s.time.tickValue = tickValue;
  return s;
}

/** Register an NPC with a callName in the master's room. */
function addChara(s: GameState, num: number, callName: string): void {
  s.charas[num] = { charaNum: num, location: s.master.location, callName, state: emptyCharaSlotState() };
}

/** Start a single date on a non-base map (`mapId != 0` = デート中 != MAIN_MAP). */
function startDate(s: GameState, partner: number, mapId = 2): void {
  addChara(s, partner, `#${partner}`);
  s.dateSession = { partner, source: "player-405", initialFavor: 0, startedAtTick: s.time.tickValue, mapId, phase: "active" };
}

describe("coffeeEffectTier — 清醒剂 tiers (INFO.ERB:1713-1725)", () => {
  it("absent (≤0) → null", () => {
    expect(coffeeEffectTier(baseState(0))).toBeNull();
  });

  it.each([
    [1, "弱"],
    [120, "弱"], // threshold is `>120`
    [121, "中"],
    [180, "中"],
    [181, "强"],
    [240, "强"],
    [241, "极"],
  ])("CFLAG 清醒劑=%d → %s", (v, tier) => {
    const s = baseState(0);
    s.master.state.CFLAG[CFLAG_ID.清醒劑] = v;
    expect(coffeeEffectTier(s)).toBe(tier);
  });
});

describe("sleepinessSituation — 睡意阶梯 (INFO.ERB:1690-1708)", () => {
  it("no tag while wide awake at base (NEMUKE <= 720)", () => {
    expect(sleepinessSituation(baseState(700))).toBeNull();
  });

  it.each([
    [721, "睡眠可", "pale-yellow"],
    [840, "睡眠可", "pale-yellow"],
    [841, "睡眠可", "yellow"],
    [960, "睡眠可", "yellow"],
    [961, "要睡眠", "red"],
  ])("at base NEMUKE=%d → %s (%s)", (n, text, tone) => {
    const tag = sleepinessSituation(baseState(n));
    expect(tag).toEqual({ text, kind: "sleepy", tone });
  });

  it.each([
    [599, null, null],
    [601, "累了", "pale-yellow"],
    [661, "非常疲惫了", "yellow"],
    [691, "马上就得回去了", "orange"],
  ])("on a date NEMUKE=%d → %s", (n, text, tone) => {
    const s = baseState(n);
    startDate(s, 70);
    const tag = sleepinessSituation(s);
    if (text === null) expect(tag).toBeNull();
    else expect(tag).toEqual({ text, kind: "sleepy", tone });
  });

  it("date ladder only when on a non-base map (mapId != 0)", () => {
    const s = baseState(650);
    s.dateSession = { partner: 70, source: "player-405", initialFavor: 0, startedAtTick: 0, mapId: 0, phase: "active" };
    // mapId 0 → treated as at base → no tag below 720.
    expect(sleepinessSituation(s)).toBeNull();
  });
});

describe("situationTags — 处境标签行 (上游顺序)", () => {
  it("empty when nothing applies", () => {
    expect(situationTags(baseState(0))).toEqual([]);
  });

  it("shows the master's live alcohol face when alcohol is present", () => {
    const s = baseState(0);
    s.master.state.MAXBASE[BASE_ID.酒気] = 1000;
    s.master.state.BASE[BASE_ID.酒気] = 801;
    expect(situationTags(s).map((tag) => tag.text)).toEqual(["酒醉・不省人事"]);
  });

  it("挑逗中 when TEQUIP:挑逗モード equipped", () => {
    const s = baseState(0);
    setEquipped(s.master, TEQUIP_ID.挑逗モード, true);
    expect(situationTags(s).map((t) => t.text)).toEqual(["挑逗中"]);
  });

  it("已锁门 when FLAG:自室施錠 set (read-side)", () => {
    const s = baseState(0);
    s.flagStore[FLAG_ID.自室施錠] = 1;
    expect(situationTags(s).map((t) => t.text)).toEqual(["已锁门"]);
  });

  it("挑逗 → 已锁门 → 约会顺序", () => {
    const s = baseState(0);
    setEquipped(s.master, TEQUIP_ID.挑逗モード, true);
    s.flagStore[FLAG_ID.自室施錠] = 1;
    startDate(s, 70);
    s.charas[70]!.callName = "小鈴";
    expect(situationTags(s).map((t) => t.text)).toEqual(["挑逗中", "已锁门", "和小鈴约会中"]);
  });

  it("约会中玩水 when SWIMMING equipped on the date", () => {
    const s = baseState(0);
    startDate(s, 70);
    s.charas[70]!.callName = "小鈴";
    setEquipped(s.master, TEQUIP_ID.SWIMMING, true);
    expect(situationTags(s).map((t) => t.text)).toEqual(["和小鈴约会中玩水"]);
  });

  it("游泳中 when SWIMMING equipped but not on a date (约会互斥)", () => {
    const s = baseState(0);
    setEquipped(s.master, TEQUIP_ID.SWIMMING, true);
    expect(situationTags(s).map((t) => t.text)).toEqual(["游泳中"]);
  });

  it("sleepy + coffee appear after date/swim (清醒劑 also credits NEMUKE)", () => {
    const s = baseState(700); // NEMUKE 700 < 720, no sleepy
    expect(situationTags(s)).toEqual([]);
    s.time.tickValue = 730; // NEMUKE 730 → 睡眠可(粉黄)
    expect(situationTags(s).map((t) => t.text)).toEqual(["睡眠可"]);
    // 清醒劑 credits NEMUKE (730−121=609 < 720) but still yields its own tag.
    s.master.state.CFLAG[CFLAG_ID.清醒劑] = 121;
    expect(situationTags(s).map((t) => t.text)).toEqual(["清醒剂・中"]);
    // Bump the clock so NEMUKE clears 720 again → both tags together.
    s.time.tickValue = 871; // NEMUKE 750
    expect(situationTags(s).map((t) => t.text)).toEqual(["睡眠可", "清醒剂・中"]);
  });

  it("nemuke credits (你起床/昼寝/清醒劑) shift the sleepy ladder", () => {
    // 你起床 at 480, tick 900 → NEMUKE 420, not 900.
    const s = buildEmptyGameState();
    s.time.tickValue = 900;
    setTflag(s, TFLAG_ID.あなた起床, 480);
    expect(sleepinessSituation(s)).toBeNull(); // 420 < 720
    s.time.tickValue = 1300; // NEMUKE 820 → 睡眠可
    const tag = sleepinessSituation(s);
    expect(tag?.text).toBe("睡眠可");
  });
});
