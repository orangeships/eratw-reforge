/**
 * `USERCOM 992 邀请去约会` — the in-place date invitation, including the rival
 * (jealousy) arm of `@外出先から誘えるか` (外出先から帰宅.ERB:155-182).
 */

import { describe, expect, it } from "vitest";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { CFLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { startDate } from "../../../../runtime/world/date-session.js";
import { inviteLocalDate992HandlerEntry } from "../../../../runtime/command/handlers/invite-local-date.js";
import type { CommandContext } from "../../../../runtime/command/types.js";

const rng = { next: () => 0, int: () => 0, pick: <T,>(items: readonly T[]) => items[0]! };

function onOuting() {
  const state = buildSeededGameState();
  state.homeLocation = "神社:自室";
  state.master.location = "人間之里:中央広場";
  for (const num of [1, 2]) {
    state.charas[num] = {
      charaNum: num,
      callName: num === 1 ? "小铃" : "小伞",
      location: state.master.location,
      homeLocation: "命蓮寺",
      state: emptyCharaSlotState(),
    };
    state.charas[num]!.state.TALENT[TALENT_ID.思慕] = 1;
    // `CAN_DATE` refuses on `!CFLAG:ARG:態度` (外出先から帰宅.ERB:218), and
    // 態度 1 needs 合意判定 ≥ 150 (ATTITUDE.ERB:91). With an empty slot the
    // score is 好感度 + 思慕*30 + (1000-理性)/25 + 信頼度 bracket, i.e.
    //   好感度 20000 → +150, 思慕 1 → +30, 理性 0 → +40, 信頼度 0 → -50 = 170.
    // 好感度 5000 only reaches 95 and would leave 態度 0, so the invitation is
    // correctly refused — the gate is real, the fixture just has to clear it.
    state.charas[num]!.state.CFLAG[CFLAG_ID.好感度] = 20000;
    state.charas[num]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.charas[num]!.state.TALENT[TALENT_ID.キス未経験] = 0;
  }
  state.outing = { startedAtTick: 0, mapId: 2 };
  // `dateSession` is optional on GameState, so seed it explicitly: the
  // no-date-on-input assertion below should compare against null, not
  // against the `undefined` a fresh seeded state happens to leave behind.
  state.dateSession = null;
  return state;
}

function ctx(state: ReturnType<typeof onOuting>, dialogueRouter?: CommandContext["dialogueRouter"]): CommandContext {
  return { state, actor: 0, target: 2, commandNo: 992, rng, now: () => 500, dialogueRouter };
}

describe("COM992 — in-place date invitation", () => {
  it("starts a date with the invited character", () => {
    const state = onOuting();
    const res = inviteLocalDate992HandlerEntry.handler!(ctx(state));
    expect(res.outcome).toBe("ok");
    expect(state.dateSession).toBeNull();
    expect(res.state.dateSession).toMatchObject({ partner: 2, source: "local-992", phase: "active" });
    expect(res.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(60);
    expect(res.state.charas[2]!.state.CFLAG[CFLAG_ID.同行]).toBe(60);
  });

  it("plays the rival scene instead of a bare error when already dating someone else", () => {
    const state = onOuting();
    startDate(state, { partner: 1, source: "local-992", mapId: 2, destination: state.master.location });
    // `startDate` clears the ordinary outing; the rival arm is reachable in
    // either state because upstream checks `FLAG:约会的对象` first.
    state.outing = { startedAtTick: 0, mapId: 2 };

    const seen: Array<{ chara: number; arm: number }> = [];
    const res = inviteLocalDate992HandlerEntry.handler!(ctx(state, {
      collect: () => [],
      resolveEventKojo: ((charaNum: number, arm: number) => {
        seen.push({ chara: charaNum, arm });
        return [{ text: `(${charaNum}/${arm})` }];
      }) as never,
      resolveSpEventKojo: () => [],
    }));

    expect(res.outcome).toBe("noop");
    // Upstream plays arm 90 for the current partner, then 91 for the rival.
    expect(seen).toEqual([{ chara: 1, arm: 90 }, { chara: 2, arm: 91 }]);
    const lines = res.events.filter((e) => e.kind === "DIALOGUE_LINE");
    expect(lines).toHaveLength(2);
    expect(res.state.dateSession).toMatchObject({ partner: 1 });
    expect(res.events.map((e) => ("text" in e ? e.text : "")).join("")).toContain("于是放弃了邀请小伞。");
  });

  it("hard-blocks the partner already on the date instead of playing the rival scene", () => {
    // `LOCAL != ARG` in 外出先から誘えるか:160 means re-inviting the character
    // you are *already* dating skips the jealousy arm. `CAN_DATE` then refuses
    // via `CHK_DATENOW(CFLAG:ARG:约会中)` (line 226), and 992 never reaches
    // 外出先から誘えるか at all.
    const state = onOuting();
    startDate(state, { partner: 2, source: "local-992", mapId: 2, destination: state.master.location });
    state.outing = { startedAtTick: 0, mapId: 2 };

    const seen: Array<{ chara: number; arm: number }> = [];
    const res = inviteLocalDate992HandlerEntry.handler!(ctx(state, {
      collect: () => [],
      resolveEventKojo: ((charaNum: number, arm: number) => {
        seen.push({ chara: charaNum, arm });
        return [{ text: `(${charaNum}/${arm})` }];
      }) as never,
      resolveSpEventKojo: () => [],
    }));

    expect(res.outcome).toBe("blocked");
    // The jealousy scene is for a *different* partner; re-inviting the current
    // one must not fire arms 90/91.
    expect(seen).toEqual([]);
    expect(res.events.every((e) => e.kind === "NARRATION")).toBe(true);
    // The existing date is untouched.
    expect(res.state.dateSession).toMatchObject({ partner: 2 });
  });

  it("blocks outside an ordinary outing", () => {
    const state = onOuting();
    state.outing = null;
    const res = inviteLocalDate992HandlerEntry.handler!(ctx(state));
    expect(res.outcome).toBe("blocked");
  });
});
