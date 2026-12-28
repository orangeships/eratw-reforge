/**
 * Phase 7.5 (§3F) — `meal` handler (`COMF414 食事を取る`), the B7-eat root.
 *
 * Pins the handler wrapper around `dish.ts`:
 *   - execCheck (`@COM_ABLE414`, ERB 306-337): 時間停止 / 料理なし / master 空腹 /
 *     主食 INROOM / BATHCHECK / 诶嘿嘿 gates.
 *   - EAT_TIME (主食 40 / else 20), 跳蛋 → TFLAG:194=2.
 *   - target==0 → master eats alone; target>0 → per-NPC 実食 loop + master eat.
 *   - TIME += EAT_TIME + master 同行 += EAT_TIME.
 *   - no input mutation.
 *
 * The eat mechanics themselves are pinned in `state/dish.test.ts`; these
 * tests cover the handler wiring (gates, time, narration, purity). The dish
 * is seeded via `seedDish()` (413 COOKING_UI deferred).
 */

import { describe, it, expect, afterEach } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { mealHandlerEntry } from "../../../../runtime/command/handlers/meal.js";
import { reprojectSchedules } from "../../../../runtime/world/scheduler.js";
import {
  BASE_ID,
  CFLAG_ID,
  EQUIP_SLOT,
  EXP_ID,
  FLAG_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { seedDish, setDish } from "../../../../runtime/state/dish.js";
import { setCharaDataTable } from "../../../../runtime/state/chara-data.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { locationToRoomId } from "../../../../runtime/world/room-id-location.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

/** zeroRng — `int(n)` always 0. */
const zeroRng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T,>(a: readonly T[]) => a[0]!,
};

/** Seed a co-present NPC `charaNum` (awake, hungry, 人类 if `human`). */
function seedNpc(
  state: ReturnType<typeof buildEmptyGameState>,
  charaNum: number,
  opts: { human?: boolean; sleeping?: boolean } = {},
) {
  const loc = "神社:居間";
  state.master.location = loc;
  const st = emptyCharaSlotState();
  if (opts.human) st.TALENT[190] = 1; // TALENT_ID.人类
  if (opts.sleeping) st.CFLAG[CFLAG_ID.睡眠] = 1;
  state.charas[charaNum] = { charaNum, location: loc, state: st };
  return state;
}

/** Seed an NPC `charaNum` in another room of the same (shrine) map — the
 *  assemble-for-meal fixture. Master lands at 神社:居間. Returns the NPC
 *  state so the test can tune 睡眠/ hunger clocks / talents. */
function seedRemoteNpc(
  state: ReturnType<typeof buildEmptyGameState>,
  charaNum: number,
  location: string,
) {
  state.master.location = "神社:居間";
  const st = emptyCharaSlotState();
  state.charas[charaNum] = { charaNum, location, state: st };
  return st;
}

/** The per-test unit tests below inject a キャラデータ personal-taste table;
 *  drop it so later tests keep the graceful "no data" path. */
afterEach(() => {
  setCharaDataTable(null);
});

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  opts: { target?: number; rng?: Rng } = {},
): CommandContext {
  return {
    state,
    actor: 0,
    target: opts.target ?? 0,
    commandNo: 414,
    rng: opts.rng ?? zeroRng,
    now: () => 0,
  };
}

function withDish(
  state: ReturnType<typeof buildEmptyGameState>,
  type: "軽食" | "主食" | "甜点" = "主食",
) {
  if (!state.master.location) state.master.location = "神社:居間";
  setDish(state, seedDish({ name: "白米飯", type, basepoint: 500 }));
  return state;
}

describe("command/handlers/meal (COMF414)", () => {
  it("keeps a guest drawn in by the smell in the room for the rest of the turn (ERB 134-138)", () => {
    // The reported bug: the game announced "灵梦闻着饭菜的香味过来了" and then the
    // SAME command's schedule projection (run by `finalizeElapsedAction`) put her
    // straight back, so she was never actually there. `TCVAR:なるべく動かない`
    // suppresses a relocation and is consumed doing so — the setter was ported
    // (by `@吃飯` on every eater) but never the consumer.
    //
    // The guest is a 拠点来訪 visitor whose window has closed, so the projection
    // deterministically wants to send her to `homeLocation`; that is what makes
    // this test able to tell a held guest from a merely lucky one.
    const build = (): ReturnType<typeof buildEmptyGameState> => {
      const s = withDish(buildEmptyGameState());
      s.time.tickValue = 10 * 60;
      s.master.location = "神社:居間";
      const st = emptyCharaSlotState();
      st.CFLAG[CFLAG_ID.拠点来訪] = 1;
      st.CFLAG[CFLAG_ID.来訪時間] = 60;   // 01:00 …
      st.CFLAG[CFLAG_ID.帰宅時間] = 120;  // … 02:00 — long closed by 10:00
      // 霊夢 waits one hop away (神社:境内 is 4 hops — beyond the assemble cost).
      s.charas[1] = { charaNum: 1, location: "神社:厨房", homeLocation: "神社:境内", state: st };
      return s;
    };

    // (a) With a TARGET the guest eats, so @吃飯 sets the hold.
    const eaten = build();
    const res = mealHandlerEntry.handler(ctx(eaten, { target: 1 }));
    expect(res.state.charas[1]!.location).toBe("神社:居間"); // gathered
    expect(res.events.some((e) => e.text.includes("闻着饭菜的香味"))).toBe(true);
    reprojectSchedules(res.state, 10 * 60, res.state.time.tickValue, () => 0);
    expect(res.state.charas[1]!.location).toBe("神社:居間");
    // Consumed by that one reprojection, so the next turn may move her on.
    expect(res.state.charas[1]!.state.TCVAR[TCVAR_ID.なるべく動かない]).toBe(0);

    // (b) Eating ALONE (`TARGET == 0`) skips the whole eat/evaluation loop
    // upstream, so nobody sets the flag by eating — the gather must mark the
    // guests itself or they vanish the instant the meal resolves.
    const alone = build();
    const solo = mealHandlerEntry.handler(ctx(alone, { target: 0 }));
    expect(solo.state.charas[1]!.location).toBe("神社:居間");
    reprojectSchedules(solo.state, 10 * 60, solo.state.time.tickValue, () => 0);
    expect(solo.state.charas[1]!.location).toBe("神社:居間");

    // Without the hold the projection relocates her to her home room — the
    // "假移动" (announced arrival the player never sees) this test pins.
    const control = build();
    control.charas[1]!.location = "神社:居間";
    reprojectSchedules(control, 10 * 60, 10 * 60 + 40, () => 0);
    expect(control.charas[1]!.location).toBe("神社:境内");
  });


  it("涮涮锅 gains the 精力 tag only when a present GUEST is uncovered (ERB 37-45)", () => {
    // The arm inspects the assembled cast, master excluded (`FOR LOCAL, 1, ...`).
    // The 精力 tag then adds +100 精力 recovery (base 200 → 300 for 主食).
    const uncovered = withDish(buildEmptyGameState(), "主食");
    uncovered.dish!.name = "涮涮锅";
    uncovered.time.tickValue = 0;
    uncovered.master.state.BASE[BASE_ID.精力] = 100;
    uncovered.master.state.MAXBASE[BASE_ID.精力] = 1000;
    seedNpc(uncovered, 1, { human: true });
    const withGuest = mealHandlerEntry.handler(ctx(uncovered, { target: 1 }));
    expect(withGuest.state.master.state.BASE[BASE_ID.精力]).toBe(100 + 200 + 100);

    const covered = withDish(buildEmptyGameState(), "主食");
    covered.dish!.name = "涮涮锅";
    covered.time.tickValue = 0;
    covered.master.state.BASE[BASE_ID.精力] = 100;
    covered.master.state.MAXBASE[BASE_ID.精力] = 1000;
    seedNpc(covered, 1, { human: true });
    covered.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 101;
    const withCoveredGuest = mealHandlerEntry.handler(ctx(covered, { target: 1 }));
    expect(withCoveredGuest.state.master.state.BASE[BASE_ID.精力]).toBe(100 + 200);
  });


  it("gives the TARGET 信頼度 from their own 評価値, and nobody else (ERB 139)", () => {
    // ERB 139 sets TFLAG:信頼度管理 = (TCVAR:TARGET:料理評価値/100)/2+1 once,
    // from the TARGET's evaluation. Attendee meals must not move trust.
    const s = withDish(buildEmptyGameState());
    s.time.tickValue = 0;
    seedNpc(s, 1, { human: true }); // the TARGET
    seedNpc(s, 2, { human: true }); // an extra attendee
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]).toBeUndefined();
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.信頼度]).toBeUndefined();

    // The handler works on a clone and returns the settled state.
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));

    // 白米飯 / 人类 → 評価値 500 → (5/2)+1 = 3, plus the 親密/態度 terms.
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]).toBeGreaterThan(0);
    // The attendee still ate, but COM414 restores the selected target before FAVOR and TRUST.
    expect(res.state.charas[2]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(0);
    expect(res.state.charas[2]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(0);
  });


  it("registerDailyHandlers includes the 食事 handlers (414 + 415)", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(414)).toBe(true);
    expect(cat.has(415)).toBe(true);
  });

  // -- execCheck (@COM_ABLE414) --

  it("rejects 時間停止 (FLAG:70, ERB 316)", () => {
    const s = withDish(buildEmptyGameState());
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(mealHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects when no dish is set (ERB 319)", () => {
    const s = buildEmptyGameState();
    expect(mealHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("rejects when master is not hungry (空腹時刻 forward, ERB 325)", () => {
    const s = withDish(buildEmptyGameState());
    s.time.tickValue = 100;
    s.master.state.TCVAR[312] = 460; // 空腹時刻 ahead of now
    expect(mealHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("accepts when master is hungry (now >= 空腹時刻)", () => {
    const s = withDish(buildEmptyGameState());
    s.time.tickValue = 500;
    s.master.state.TCVAR[312] = 460;
    expect(mealHandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
  });
  it("rejects a 主食 outdoors but allows a 甜点 there (ERB 322)", () => {
    const main = withDish(buildEmptyGameState(), "主食");
    main.master.location = "神社:境内";
    expect(mealHandlerEntry.execCheck!(ctx(main)).ok).toBe(false);

    const dessert = withDish(buildEmptyGameState(), "甜点");
    dessert.master.location = "神社:境内";
    expect(mealHandlerEntry.execCheck!(ctx(dessert)).ok).toBe(true);
  });
  it("rejects every dish type in a bath room (ERB 333)", () => {
    const s = withDish(buildEmptyGameState(), "甜点");
    s.master.location = "神社:風呂";
    expect(mealHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("甜点 dish checks 甜点空腹時刻 (313), not 空腹時刻 (312)", () => {
    const s = withDish(buildEmptyGameState(), "甜点");
    s.time.tickValue = 100;
    s.master.state.TCVAR[312] = 1000; // 主食 clock far ahead — would block 主食
    s.master.state.TCVAR[313] = 0; // 甜点 clock now → hungry for 甜点
    expect(mealHandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
  });
  it("rejects 诶嘿嘿 (ERB 335)", () => {
    const s = withDish(buildEmptyGameState());
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(mealHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  // -- handler: master eats alone (target == 0) --

  it("target 0: master eats alone, TIME += 40 (主食), narration is solo", () => {
    const s = withDish(buildEmptyGameState());
    s.time.tickValue = 100;
    const res = mealHandlerEntry.handler(ctx(s, { target: 0 }));
    expect(res.outcome).toBe("ok");
    expect(res.state.time.tickValue).toBe(140); // +40
    expect(res.events[0]?.text).toContain("白米飯");
    expect(res.events[0]?.text).toContain("40 分钟");
  });
  it("軽食 dish: EAT_TIME = 20 (ERB 31-35)", () => {
    const s = withDish(buildEmptyGameState(), "軽食");
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 0 }));
    expect(res.state.time.tickValue).toBe(20);
  });
  it("甜点 dish: EAT_TIME = 20", () => {
    const s = withDish(buildEmptyGameState(), "甜点");
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 0 }));
    expect(res.state.time.tickValue).toBe(20);
  });
  it("跳蛋 taste grants master EXP:Ｃ経験 +30 (TFLAG:194=2 path, ERB 722)", () => {
    const s = buildEmptyGameState();
    setDish(s, seedDish({ name: "x", type: "主食", taste: "跳蛋/" }));
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 0 }));
    expect(res.outcome).toBe("ok");
    expect(res.state.master.state.EXP[EXP_ID.Ｃ経験]).toBe(30);
  });

  // -- handler: with a present TARGET --

  it("target 1 present: TARGET runs 実食 (評価値 set), master also eats, TIME +40", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.outcome).toBe("ok");
    // TARGET was evaluated (評価値 500 for empty-taste bp-500 dish, 人类).
    expect(res.state.charas[1]!.state.TCVAR[306]).toBe(500);
    expect(res.state.time.tickValue).toBe(40);
    expect(res.events[0]?.text).toContain("白米飯");
  });
  it("sleeping TARGET is skipped by 実食 gate (no 評価値 set)", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true, sleeping: true });
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.outcome).toBe("ok");
    // 評価値 was zeroed pre-loop and REVIEW_DISH never ran (gate skipped).
    expect(res.state.charas[1]!.state.TCVAR[306]).toBe(0);
  });
  it("master 同行 advances by EAT_TIME when master is accompanying (ERB 150)", () => {
    const s = withDish(buildEmptyGameState());
    s.master.state.CFLAG[CFLAG_ID.同行] = 12;
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 0 }));
    expect(res.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(12 + 40);
  });
  it("master 同行 unchanged when master is not accompanying", () => {
    const s = withDish(buildEmptyGameState());
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 0 }));
    expect(res.state.master.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
  });

  it("clears the consumed dish", () => {
    const s = withDish(buildEmptyGameState());
    const res = mealHandlerEntry.handler(ctx(s, { target: 0 }));
    expect(res.state.dish).toBeNull();
  });

  // -- meal assembly (@AssembleForMeal, 集合.ERB:299-347) --

  it("assembles a hungry awake NPC from an adjacent room (location + 同室 + smell line)", () => {
    const s = withDish(buildEmptyGameState());
    const st = seedRemoteNpc(s, 1, "神社:厨房");
    st.TALENT[190] = 1; // 人类
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.outcome).toBe("ok");
    const slot = res.state.charas[1]!;
    expect(slot.location).toBe("神社:居間");
    // CFLAG[300] 現在位置 stays in sync via setSlotLocation.
    expect(slot.state.CFLAG[CFLAG_ID.現在位置]).toBe(locationToRoomId("神社:居間")!);
    expect(slot.state.CFLAG[CFLAG_ID.同室]).toBe(1);
    expect(res.events.map((e) => e.text).some((t) => t.includes("闻着饭菜的香味过来了"))).toBe(true);
    // The attracted chara then participates in the meal (評価値 set).
    expect(slot.state.TCVAR[306]).toBe(500);
  });

  it("interrupts the attracted chara's free action (Activity_Duration/Type = 0)", () => {
    const s = withDish(buildEmptyGameState());
    seedRemoteNpc(s, 1, "神社:厨房");
    s.freeActions = { 1: { type: 3, remainingMinutes: 30 } };
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.state.freeActions?.[1]).toBeUndefined();
  });

  it("does not assemble a chara more than 3 hops away (移動コスト > 3)", () => {
    const s = withDish(buildEmptyGameState());
    seedRemoteNpc(s, 1, "神社:境内"); // 居間→土間→本堂→賽銭箱→境内 = 4 hops
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.state.charas[1]!.location).toBe("神社:境内");
    expect(res.events.map((e) => e.text).some((t) => t.includes("闻着饭菜的香味过来了"))).toBe(false);
  });

  it("does not assemble a sleeping, working, or not-hungry chara", () => {
    const s = withDish(buildEmptyGameState());
    const sleeping = seedRemoteNpc(s, 1, "神社:厨房");
    sleeping.CFLAG[CFLAG_ID.睡眠] = 1;
    const working = seedRemoteNpc(s, 2, "神社:厨房");
    working.CFLAG[CFLAG_ID.行动] = 5; // 工作中
    const full = seedRemoteNpc(s, 3, "神社:厨房");
    full.TCVAR[312] = 500; // 空腹時刻 far ahead → not hungry
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.state.charas[1]!.location).toBe("神社:厨房");
    expect(res.state.charas[2]!.location).toBe("神社:厨房");
    expect(res.state.charas[3]!.location).toBe("神社:厨房");
  });

  it("甜点 assembly reads the 甜点空腹時刻 (313) clock, not 空腹時刻 (312)", () => {
    const s = withDish(buildEmptyGameState(), "甜点");
    const st = seedRemoteNpc(s, 1, "神社:厨房");
    st.TCVAR[312] = 5000; // 主食 clock far ahead — would block a 主食
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.state.charas[1]!.location).toBe("神社:居間");
  });

  it("does not assemble when the master eats in their own 初期位置 room", () => {
    const s = withDish(buildEmptyGameState());
    s.master.state.CFLAG[CFLAG_ID.初期位置] = locationToRoomId("神社:居間")!;
    seedRemoteNpc(s, 1, "神社:厨房");
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.state.charas[1]!.location).toBe("神社:厨房");
  });

  // -- per-eater prose (COMF414.ERB:745 + EVENT_MESSAGE_COM400.ERB:419-432) --

  it("emits the per-eater 评价行 (評価値/10, width 3) + TFLAG:193 reaction", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    const texts = res.events.map((e) => e.text);
    expect(texts).toContain(`#1的评价………… ${String(50).padStart(3)}点`);
    // 評価値 500 → TFLAG:193 == 0 → the happy-time line (master eats too).
    expect(texts.some((t) => t.includes("一边吃＜白米飯＞一边度过了一段快乐的时光…"))).toBe(true);
  });

  it("emits the satisfied reaction line when 評価値 ≥ 750 (TFLAG:193 == 1)", () => {
    // 12 personal 神力 weights + the 人类 神力 arm → 評価値 = 817 ≥ 750.
    setCharaDataTable({ 1: { foodLike: "神力/".repeat(12) } });
    const s = buildEmptyGameState();
    s.master.location = "神社:居間";
    const st = emptyCharaSlotState();
    st.TALENT[190] = 1; // 人类
    s.charas[1] = { charaNum: 1, location: "神社:居間", state: st };
    setDish(s, seedDish({ name: "白米飯", type: "主食", taste: "神力/", basepoint: 500 }));
    s.time.tickValue = 0;
    const res = mealHandlerEntry.handler(ctx(s, { target: 1 }));
    const texts = res.events.map((e) => e.text);
    expect(texts.some((t) => t.includes("把＜白米飯＞吃得干干净净看起来很是满意…"))).toBe(true);
    expect(res.state.charas[1]!.state.TCVAR[306]).toBe(817);
  });

  // -- purity --

  it("does not mutate input state", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.time.tickValue = 0;
    const snap = JSON.stringify(s);
    mealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(JSON.stringify(s)).toBe(snap);
  });
});
