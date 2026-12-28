import { describe, expect, it } from "vitest";
import {
  acceptDateInvitation19989HandlerEntry,
  declineDateInvitation19988HandlerEntry,
} from "../../../../runtime/command/handlers/date-invitation.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { emptyCharaSlotState, type GameState } from "../../../../runtime/state/game-state.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

const rng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(values: readonly T[]) => values[0]!,
};

function stateWithInvitations(): GameState {
  const state = buildSeededGameState();
  state.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社", state: emptyCharaSlotState() };
  state.charas[2] = { charaNum: 2, callName: "露米娅", location: "神社", state: emptyCharaSlotState() };
  state.worldEvents = [
    { kind: "date-plan", id: "older", partner: 1, seed: 3, phase: "offered", createdAtTick: 10 },
    { kind: "date-plan", id: "newer", partner: 2, seed: 4, phase: "offered", createdAtTick: 20 },
  ];
  return state;
}

function ctx(state: GameState, commandNo: number, target: number): CommandContext {
  return { state, actor: 0, target, commandNo, rng, now: () => 1234 };
}

describe("date invitation response handlers", () => {
  it("accepts the explicitly targeted inviter and reports the complete appointment", () => {
    const state = stateWithInvitations();

    const result = acceptDateInvitation19989HandlerEntry.handler(ctx(state, 19989, 2));

    expect(result.outcome).toBe("ok");
    expect(result.state.worldEvents?.find((event) => event.kind === "date-plan" && event.id === "older")?.phase).toBe("offered");
    const accepted = result.state.worldEvents?.find((event) => event.kind === "date-plan" && event.id === "newer");
    expect(accepted).toMatchObject({ kind: "date-plan", partner: 2, phase: "scheduled" });
    expect(accepted?.kind === "date-plan" ? accepted.scheduledStartTick : undefined).toBeTypeOf("number");
    expect(result.events.map((event) => event.kind === "NARRATION" ? event.text : "").join("\n"))
      .toMatch(/已接受露米娅的邀约。约会时间：第 \d+ 日 \d{2}:\d{2} · .+。可在［日历］中查看或取消。/);
  });

  it("declines only the explicitly targeted inviter and names them in feedback", () => {
    const state = stateWithInvitations();

    const result = declineDateInvitation19988HandlerEntry.handler(ctx(state, 19988, 2));

    expect(result.state.worldEvents?.find((event) => event.kind === "date-plan" && event.id === "older")?.phase).toBe("offered");
    expect(result.state.worldEvents?.find((event) => event.kind === "date-plan" && event.id === "newer")?.phase).toBe("declined");
    expect(result.events).toContainEqual(expect.objectContaining({ kind: "NARRATION", text: "已婉拒露米娅的邀约。" }));
  });

  it("fails closed when the response targets someone without an offered invitation", () => {
    const state = stateWithInvitations();
    expect(acceptDateInvitation19989HandlerEntry.execCheck?.(ctx(state, 19989, 99))).toEqual({
      ok: false,
      reason: { kind: "precondition", message: "该角色当前没有等待回应的邀约。" },
    });
  });
});
