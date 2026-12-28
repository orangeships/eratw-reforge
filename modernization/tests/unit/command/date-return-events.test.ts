/**
 * The date return trip: 19998 and the `outing-return` channel.
 *
 * The parity doc previously claimed the date had **no producer** for the
 * "encounter on the way home" UI. That was wrong — `date-travel.ts:79` calls
 * `runOutingReturnEvents`, so 19998 *is* the producer. This file pins the real
 * behaviour, including one ordering deviation that is recorded rather than
 * fixed (see the last test).
 *
 * Note on pinning an event id: `acceptedEventRankings` is keyed by
 * (setId, contextHash, dayIndex), and 19998 moves the player to the home
 * entrance *before* it rolls — so a ranking accepted for the pre-move context
 * misses and the runner falls back to its default order `[0..8]`. Combined with
 * an all-zero rng, the first event that passes its own gate wins. Assert on the
 * channel and the lifecycle, never on "event N fired".
 */

import { describe, expect, it } from "vitest";
import { CommandCatalog } from "../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { resolveCommand } from "../../../runtime/command/resolver.js";
import { pickOneAnswer, yesNoAnswer } from "../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import { CFLAG_ID, TALENT_ID, BASE_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { outingEventOpportunitySet } from "../../../runtime/world/outing-events.js";
import { ODEKAKE_MAP_ID_VILLAGE } from "../../../runtime/world/odekake.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import type { GameState } from "../../../runtime/state/game-state.js";
import type { IssueCommandIntent } from "../../../schemas/types.js";

/** Returns 0 for every range, so `rng.int(n) === 0` gates always pass. */
const zeroRng = {
  next: () => 0,
  int: (_max: number) => 0,
  pick: <T,>(items: readonly T[]) => items[0]!,
};

function catalog(): CommandCatalog {
  const cat = new CommandCatalog();
  registerDailyHandlers(cat);
  return cat;
}

/** Force a specific event into today's accepted ranking for that context. */
function rankEvent(state: GameState, channel: "outing-departure" | "outing-return", id: number): void {
  const opportunity = outingEventOpportunitySet(state, channel);
  state.acceptedEventRankings = [{
    setId: opportunity.setId,
    contextHash: opportunity.contextHash,
    channel,
    dayIndex: opportunity.dayIndex,
    candidateIds: [id],
    acceptedAtTick: state.time.tickValue,
  }];
}

function datingState(): GameState {
  const state = buildSeededGameState();
  // `homeLocation` is the player's BASE MAP (`atPlayerBase` → upstream
  // `AT_HOME`); 405 refuses to start anywhere else.
  state.homeLocation = "人間之里:鈴奈庵";
  state.master.location = "人間之里:中央広場";
  state.charas[1] = {
    charaNum: 1,
    callName: "鈴仙",
    location: "人間之里:中央広場",
    homeLocation: "命蓮寺:境内",
    state: emptyCharaSlotState(),
  };
  state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 20000;
  // `@CAN_DATE` needs the relationship tier, not just affection.
  state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
  // Otherwise `date-timeup` ends the session the moment it opens.
  state.master.state.BASE[BASE_ID.気力] = 5000;
  state.charas[1]!.state.BASE[BASE_ID.気力] = 5000;
  state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
  return state;
}

function issue(
  state: Readonly<GameState>,
  cat: CommandCatalog,
  commandNo: number,
  target: number,
  promptAnswer?: IssueCommandIntent["promptAnswer"],
) {
  const intent: IssueCommandIntent = { kind: "ISSUE_COMMAND", actor: 0, commandNo, target };
  if (promptAnswer) intent.promptAnswer = promptAnswer;
  return resolveCommand(intent, state, { catalog: cat, rng: zeroRng, rngSeed: 1, now: () => 0 });
}

/** 405 外出 → 992 当地邀约: the documented player path into an active date. */
function startDateViaCommands(cat: CommandCatalog): GameState {
  const base = datingState();
  // This fixture uses zero RNG for the return. Mark the departure roll as
  // spent so an unanswered departure encounter cannot occupy the choice slot.
  setTflag(base, TFLAG_ID.一日一回, 1 << 15);
  const gone = issue(base, cat, 405, 0, pickOneAnswer(ODEKAKE_MAP_ID_VILLAGE));
  expect(gone.outcome, gone.failReason?.message).toBe("ok");
  expect(gone.state.outingEventSession).toBeFalsy();
  const invited = issue(gone.state, cat, 992, 1);
  expect(invited.outcome, invited.failReason?.message).toBe("ok");
  expect(invited.state.dateSession?.phase).toBe("active");

  // `outing-events.datePartner` recognises a date via `FLAG:デート相手` (with a
  // non-zero master `约会中`) or a single partner carrying `约会中`. 992 only
  // mirrors the master's side, so the outing layer would otherwise not see a
  // date at all and its `hasDate` gates would let every return event through.
  const state = invited.state;
  state.flagStore[FLAG_ID.デート相手] = 1;
  return state;
}

describe("date return events (outing-return via 19998)", () => {
  it("runs the outing-return channel, so 19998 is the encounter's producer", () => {
    const cat = catalog();
    const state = startDateViaCommands(cat);
    rankEvent(state, "outing-return", 3);

    const settled = issue(state, cat, 19998, 1, yesNoAnswer(true));
    expect(settled.outcome, settled.failReason?.message).toBe("ok");
    expect(settled.state.outingEventSession?.kind).toBe("outing-choice");
    expect(settled.state.outingEventSession?.channel).toBe("outing-return");
  });

  it("settles the date before the return-event choice, which is the reverse of upstream", () => {
    // KNOWN ORDERING DEVIATION — pinned so it cannot drift silently.
    //
    // Upstream runs the return encounter *before* DATE_EVENT. Here 19998 calls
    // `runOutingReturnEvents` first, but an interactive event only *pauses*
    // (`outing-events.ts:695-710`), so the handler continues straight into
    // `runDateEvent` + `endDate`. The date is therefore already over — and its
    // closing narration already emitted — while the return choice is unanswered.
    //
    // Nothing is lost: the session persists and `resolveOutingChoiceAction`
    // settles it later. Only the order differs. Fixing it means deferring the
    // settlement behind the choice, so it is recorded here rather than changed.
    const cat = catalog();
    const state = startDateViaCommands(cat);
    rankEvent(state, "outing-return", 3);

    const settled = issue(state, cat, 19998, 1, yesNoAnswer(true));

    // The return channel produced a live, still-unanswered choice …
    expect(settled.state.outingEventSession?.kind).toBe("outing-choice");
    // … yet the date is already over and its closing narration already emitted.
    expect(settled.state.dateSession ?? null).toBeNull();
    const texts = settled.events.map((e) => ("text" in e ? e.text : "")).join("\n");
    expect(texts).toContain("从约会中回来了");
  });
});
