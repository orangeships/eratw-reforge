import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import {
  TFLAG_ID,
  beginTurnContext,
  clearTflagsByLifecycle,
  createTurnContext,
  getTflag,
  setTflag,
} from "../../../runtime/state/tflag.js";

describe("TFLAG namespace and lifecycle", () => {
  it("keeps numeric FLAG collisions isolated from turn TFLAG values", () => {
    const state = buildEmptyGameState();
    const id = TFLAG_ID.SELECTCOM的分岐;
    state.flagStore[id] = 77;

    expect(getTflag(state, id)).toBe(0);
    setTflag(state, id, 3);

    expect(state.flagStore[id]).toBe(77);
    expect(state.turnContext?.tflags[id]).toBe(3);
    expect(state.tflagStore?.[id]).toBeUndefined();
  });

  it("begins an immutable fresh turn and carries SELECTCOM into PREVCOM", () => {
    const state = buildEmptyGameState();
    state.turnContext = createTurnContext(400);
    setTflag(state, TFLAG_ID.SELECTCOM的分岐, 1);
    setTflag(state, TFLAG_ID.理性削り, 1);

    const next = beginTurnContext(state, 401);

    expect(next).not.toBe(state);
    expect(next.turnContext?.selectCom).toBe(401);
    expect(next.turnContext?.prevCom).toBe(400);
    expect(getTflag(next, TFLAG_ID.SELECTCOM的分岐)).toBe(0);
    expect(getTflag(next, TFLAG_ID.理性削り)).toBe(0);
    expect(getTflag(state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
  });

  it("stores day, session, and persistent TFLAG outside TurnContext", () => {
    const state = buildEmptyGameState();
    setTflag(state, TFLAG_ID.昼寝, 90);
    setTflag(state, TFLAG_ID.约会道中, 10);
    setTflag(state, TFLAG_ID.膝枕した, 960);
    setTflag(state, TFLAG_ID.あなた起床, 480);

    expect(state.turnContext).toBeUndefined();
    expect(state.tflagStore).toMatchObject({
      [TFLAG_ID.昼寝]: 90,
      [TFLAG_ID.约会道中]: 10,
      [TFLAG_ID.膝枕した]: 960,
      [TFLAG_ID.あなた起床]: 480,
    });
  });

  it("keeps today's luck and anti-intoxication effect available after the item-use turn", () => {
    const state = buildEmptyGameState();
    setTflag(state, TFLAG_ID.幸運補正, 3);
    setTflag(state, TFLAG_ID.醒酒药, 1);
    const next = beginTurnContext(state, 445);
    expect(getTflag(next, TFLAG_ID.幸運補正)).toBe(3);
    expect(getTflag(next, TFLAG_ID.醒酒药)).toBe(1);
    clearTflagsByLifecycle(next, "day");
    expect(getTflag(next, TFLAG_ID.幸運補正)).toBe(0);
    expect(getTflag(next, TFLAG_ID.醒酒药)).toBe(0);
  });

  it("clears one lifecycle without corrupting the others", () => {
    const state = buildEmptyGameState();
    setTflag(state, TFLAG_ID.昼寝, 90);
    setTflag(state, TFLAG_ID.约会道中, 10);
    setTflag(state, TFLAG_ID.膝枕した, 960);
    setTflag(state, TFLAG_ID.あなた起床, 480);
    setTflag(state, TFLAG_ID.SELECTCOM的分岐, 1);
    setTflag(state, TFLAG_ID.理性削り, 1);

    clearTflagsByLifecycle(state, "day");

    expect(getTflag(state, TFLAG_ID.昼寝)).toBe(0);
    expect(getTflag(state, TFLAG_ID.约会道中)).toBe(10);
    expect(getTflag(state, TFLAG_ID.膝枕した)).toBe(960);
    expect(getTflag(state, TFLAG_ID.あなた起床)).toBe(480);
    expect(getTflag(state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
    expect(getTflag(state, TFLAG_ID.理性削り)).toBe(1);

    clearTflagsByLifecycle(state, "turn");
    expect(getTflag(state, TFLAG_ID.SELECTCOM的分岐)).toBe(0);
    expect(getTflag(state, TFLAG_ID.理性削り)).toBe(0);
  });
});
