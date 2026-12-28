import { describe, expect, it } from "vitest";
import { advance, start, type Moment } from "../../trpg-fixture.js";
import { buildInitialState } from "../state/game-state-store.js";
import { ABL_ID } from "../../../modernization/runtime/state/settlement.js";

const game = buildInitialState(1);
game.master.state.ABL[ABL_ID.教養] = 2;
game.master.state.ABL[ABL_ID.戦闘能力] = 0;
game.time.hourOfDay = 16;

function choose(step: Moment, index: number) {
  const event = step.lines.at(-1);
  if (event?.kind !== "DIALOGUE_LINE") throw Error("missing reply");
  return advance(step, event.aiChoice!.options[index]!.label, game)!;
}
describe("第三次问路 · 预填试玩", () => {
  it("keeps every offered path playable through tomorrow and restart", () => {
    for (const i of [0, 1, 2]) for (const j of [0, 1, 2]) for (const k of [0, 1, 2]) {
      const witness = choose(choose(choose(start, i), j), k);
      expect(witness.rabbit).toBe(true);
      for (const l of [0, 1, 2]) {
        const end = choose(witness, l);
        expect(end.ending).toBe([witness.proof === "voice" ? "replay" : "return", "keep", "free"][l]);
        const tomorrow = choose(end, 0);
        expect(tomorrow.minutes).toBe(1440);
        expect(choose(tomorrow, 0)).toBe(start);
      }
    }
  });
  it("changes the same attempt with evidence and leaves the original menu intact", () => {
    const clue = choose(choose(choose(start, 0), 0), 0);
    const direct = choose(choose(choose(start, 2), 0), 0);
    expect(clue.proof).toBe("voice");
    expect(direct.proof).toBe("cord");
    expect(direct.minutes - clue.minutes).toBe(5);
    expect(choose(choose(clue, 0), 0).rabbit).toBe(true);
    expect(choose(choose(direct, 0), 0).rabbit).toBe(false);
  });
  it("keeps typed input local, handles leaving when alone, rejects unknown actions", () => {
    expect(advance(start, "去钓鱼", game)).toBeUndefined();
    const solo = choose(advance(start, "回头", game)!, 1);
    expect(solo).toMatchObject({ fox: false, rabbit: true, password: true });
    const left = advance(solo, "离开", game)!;
    expect(left.lines.at(-1)).toMatchObject({ charaNum: 52 });
    expect(choose(left, 0).stage).toBe("tomorrow");
  });
});
