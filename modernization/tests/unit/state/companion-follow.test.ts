/**
 * Parity QA P-6b — companion follow on room-to-room movement.
 *
 * Pins that brought-along (CFLAG:同行) companions follow the master when a
 * real room-move handler fires: their `location` syncs to the master's new
 * room and their 体力 drains by `5 * 経過時間`. Non-同行 characters stay put.
 *
 * Exercised through `makeShrineRoomMoveHandlers` (the real movement path),
 * not the 5B `move.ts` mock.
 */
import { describe, it, expect } from "vitest";
import { CommandCatalog, type CommandContext } from "../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";

const STUB_RNG = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]): T => a[0]! };

/** 10714 = 神社:境内 → 神社:賽銭箱 (timeCost 1). */
const MOVE_CMD = 10714;

function ctx(state: ReturnType<typeof buildEmptyGameState>): CommandContext {
  return { state, actor: 0, target: 0, commandNo: MOVE_CMD, rng: STUB_RNG, now: () => 0 };
}

function placeChara(state: ReturnType<typeof buildEmptyGameState>, num: number, location: string) {
  state.charas[num] = { charaNum: num, location, state: emptyCharaSlotState() };
}

describe("P-6b — companion follow (CFLAG:同行)", () => {
  it("applies the burden of carrying the pool until its motor is installed", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内";
    s.master.state.BASE[BASE_ID.気力] = 100;
    s.master.state.BASE[BASE_ID.体力] = 700;
    s.items = { 38: 1 };
    placeChara(s, 93, "神社:境内");
    s.charas[93]!.state.CFLAG[CFLAG_ID.同行] = 60;
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const move = () => cat.get(MOVE_CMD)!.handler(ctx(s)).state;
    const burdened = move();
    expect(burdened.time.tickValue).toBe(s.time.tickValue + 3);
    expect(burdened.master.state.BASE[BASE_ID.体力]).toBe(695);
    s.flagStore[FLAG_ID.泳池] = 1;
    const motorized = move();
    expect(motorized.time.tickValue).toBe(s.time.tickValue + 1);
    expect(motorized.master.state.BASE[BASE_ID.体力]).toBe(700);
  });
  it("a 同行 companion follows the master and drains 体力", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内";
    s.master.state.BASE[BASE_ID.気力] = 100;
    placeChara(s, 1, "神社:境内");
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60; // brought along
    s.charas[1]!.state.BASE[BASE_ID.体力] = 100;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const entry = cat.get(MOVE_CMD)!;
    const r = entry.handler(ctx(s));

    expect(r.state.master.location).toBe("神社:賽銭箱");
    // companion followed to the new room
    expect(r.state.charas[1]!.location).toBe("神社:賽銭箱");
    // 体力 -= 5 * 1 (経過時間=1) = 5
    expect(r.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(95);
  });

  it("a non-同行 character stays in their original room", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内";
    s.master.state.BASE[BASE_ID.気力] = 100;
    placeChara(s, 2, "神社:居間");
    s.charas[2]!.state.BASE[BASE_ID.体力] = 100;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const r = cat.get(MOVE_CMD)!.handler(ctx(s));

    expect(r.state.charas[2]!.location).toBe("神社:居間"); // unchanged
    expect(r.state.charas[2]!.state.BASE[BASE_ID.体力]).toBe(100); // no drain
  });

  it("multiple 同行 companions all follow", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内";
    s.master.state.BASE[BASE_ID.気力] = 100;
    placeChara(s, 1, "神社:境内");
    placeChara(s, 3, "神社:境内");
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;
    s.charas[3]!.state.CFLAG[CFLAG_ID.同行] = 60;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 50;
    s.charas[3]!.state.BASE[BASE_ID.体力] = 5;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const r = cat.get(MOVE_CMD)!.handler(ctx(s));

    expect(r.state.charas[1]!.location).toBe("神社:賽銭箱");
    expect(r.state.charas[3]!.location).toBe("神社:賽銭箱");
    // drain floors at 0: chara 3 had 5, -5 → 0
    expect(r.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(45);
    expect(r.state.charas[3]!.state.BASE[BASE_ID.体力]).toBe(0);
  });

  it("input state is not mutated", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内";
    s.master.state.BASE[BASE_ID.気力] = 100;
    placeChara(s, 1, "神社:境内");
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 100;

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    cat.get(MOVE_CMD)!.handler(ctx(s));

    expect(s.master.location).toBe("神社:境内");
    expect(s.charas[1]!.location).toBe("神社:境内");
    expect(s.charas[1]!.state.BASE[BASE_ID.体力]).toBe(100);
  });
});
