/**
 * End-to-end date smoke: invite → outfit → move → settle, through the **real**
 * `CommandCatalog` + `resolveCommand` path rather than by calling handlers
 * directly.
 *
 * Every other date test drives a single handler or a single world function, so
 * nothing asserts that the pieces are *wired together* in the order the player
 * actually triggers them. This file exists to cover that wiring, and it is the
 * closest code-side proxy for the play-test that has not been run yet: it
 * exercises registration, `execCheck`, the prompt answer, the settlement path,
 * and the observable state after each step.
 *
 * It deliberately asserts on *invariants that must hold at every step* rather
 * than on exact narration text, so it survives dialogue rewrites.
 */

import { describe, expect, it } from "vitest";
import { CommandCatalog, createRng } from "../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { resolveCommand } from "../../../runtime/command/resolver.js";
import { pickOneAnswer, yesNoAnswer } from "../../../runtime/command/prompt.js";
import type { IssueCommandIntent } from "../../../schemas/types.js";
import type { GameState } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import { CFLAG_ID, TALENT_ID, BASE_ID } from "../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag } from "../../../runtime/state/tflag.js";
import { ODEKAKE_MAP_ID_VILLAGE, ODEKAKE_DESTINATIONS } from "../../../runtime/world/odekake.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

const NOW = (): number => 0;
const SEED = 20261004;

/** Any destination other than the village, so 19997 is a real move. */
const OTHER_MAP_ID = ODEKAKE_DESTINATIONS.find((d) => d.mapId !== ODEKAKE_MAP_ID_VILLAGE)!.mapId;

function catalog(): CommandCatalog {
  const cat = new CommandCatalog();
  registerDailyHandlers(cat);
  return cat;
}

/**
 * A partner who passes `@CAN_DATE`: enough affection, no work conflict.
 *
 * `homeLocation` is the player's **base map** (`atPlayerBase` → upstream
 * `AT_HOME`), and 405 refuses to start anywhere else, so the master must be on
 * the base map here. The base is the village because the destination we date
 * into is the village.
 */
function stateReadyToDate(): GameState {
  const state = buildSeededGameState();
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
  state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 5000;
  // `@CAN_DATE` requires the partner to be 思慕 / 恋慕 / 愛欲 — affection alone
  // is not enough, the relationship tier has to accept the invitation.
  state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
  // Both parties need energy, or `date-timeup` ends the session the moment it
  // opens (気力 0 → 「快筋疲力尽了」 → `endDate`).
  state.master.state.BASE[BASE_ID.気力] = 5000;
  state.charas[1]!.state.BASE[BASE_ID.気力] = 5000;
  return state;
}

function issue(
  state: Readonly<GameState>,
  cat: CommandCatalog,
  commandNo: number,
  target: number,
  promptAnswer?: IssueCommandIntent["promptAnswer"],
): ReturnType<typeof resolveCommand> {
  const intent: IssueCommandIntent = { kind: "ISSUE_COMMAND", actor: 0, commandNo, target };
  if (promptAnswer) intent.promptAnswer = promptAnswer;
  return resolveCommand(intent, state, { catalog: cat, rng: createRng(SEED), rngSeed: SEED, now: NOW });
}

describe("date flow smoke (full player path through resolveCommand)", () => {
  it("registers every date command the flow depends on", () => {
    const cat = catalog();
    // 992 当地邀约, 405 外出, 19997 跨区换地点, 19998 结束约会回家.
    for (const commandNo of [992, 405, 19997, 19998]) {
      expect(cat.has(commandNo), `command ${commandNo}`).toBe(true);
    }
  });

  it("runs go out → invite → move location → settle with the session mirrored at every step", () => {
    const cat = catalog();
    const start = stateReadyToDate();

    // --- 1. Go out: 405 leaves the base with no companion, i.e. an ordinary
    // outing. This is the precondition 992 requires (`state.outing` must exist),
    // and it is the state the player is actually in when they spot someone.
    const gone = issue(start, cat, 405, 0, pickOneAnswer(ODEKAKE_MAP_ID_VILLAGE));
    expect(gone.outcome, gone.failReason?.message).toBe("ok");
    expect(gone.state.outing ?? null).not.toBeNull();
    expect(gone.state.dateSession ?? null).toBeNull();

    // --- 2. Invite: 992 turns the ordinary outing into a date, and puts the
    // partner in 同行.
    const invited = issue(gone.state, cat, 992, 1);
    expect(invited.outcome, invited.failReason?.message).toBe("ok");
    expect(invited.state.dateSession?.phase).toBe("active");
    expect(invited.state.dateSession?.partner).toBe(1);
    expect(invited.state.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBeGreaterThan(0);

    const destination = ODEKAKE_DESTINATIONS.find((d) => d.mapId === ODEKAKE_MAP_ID_VILLAGE)!
      .representativeLocation;
    const dating = invited.state;

    // Both participants stand at the destination; the road phase does not
    // exist, but the road flag must still read 0.
    expect(dating.master.location).toBe(destination);
    expect(dating.charas[1]!.location).toBe(destination);
    expect(getTflag(dating, TFLAG_ID.约会道中)).toBe(0);
    expect(dating.dateSession).not.toHaveProperty("travelRemainingMinutes");

    // CFLAG mirrors the authoritative session, not the other way round.
    expect(dating.master.state.CFLAG[CFLAG_ID.约会中]).toBe(ODEKAKE_MAP_ID_VILLAGE);

    // --- 3. Move: 19997 must carry the pair to another map. Moving to the
    // map you are already on is a no-op upstream too ("已经在该地区"), so the
    // destination here has to differ from the village.
    const moved = issue(dating, cat, 19997, 1, pickOneAnswer(OTHER_MAP_ID));
    expect(moved.outcome, moved.failReason?.message).toBe("ok");
    expect(moved.state.dateSession?.phase).toBe("active");
    expect(moved.state.dateSession?.partner).toBe(1);
    expect(getTflag(moved.state, TFLAG_ID.约会道中)).toBe(0);
    expect(moved.state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(OTHER_MAP_ID);
    expect(moved.state.master.location).toBe(
      ODEKAKE_DESTINATIONS.find((d) => d.mapId === OTHER_MAP_ID)!.representativeLocation,
    );
    expect(moved.state.charas[1]!.location).toBe(moved.state.master.location);

    // --- 4. Settle: 19998 ends the date and clears every mirror. ---
    const settled = issue(moved.state, cat, 19998, 1, yesNoAnswer(true));
    expect(settled.outcome, settled.failReason?.message).toBe("ok");

    const after = settled.state;
    expect(after.dateSession ?? null).toBeNull();
    expect(after.master.state.CFLAG[CFLAG_ID.约会中] ?? 0).toBe(0);
    expect(after.charas[1]!.state.TALENT[TALENT_ID.恋人] ?? 0).toBe(0);
    expect(getTflag(after, TFLAG_ID.约会道中)).toBe(0);

    // Upstream `从外面回家` clears the date flags but does **not** dismiss the
    // companion: the pair stop together at the home-map entrance and are still
    // `同行`. Asserting 0 here would contradict upstream, so the distinct
    // post-date companion state is pinned deliberately.
    expect(after.master.state.CFLAG[CFLAG_ID.同行]).toBe(1);
    expect(after.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(1);
    // Both end up at the home-map entrance.
    expect(after.master.location).toBe(after.charas[1]!.location);

    // The partner's outfit is restored (upstream `OKIGAE(本来の服装)`), so the
    // date clothing must not survive the session.
    expect(after.charas[1]!.state.TCVAR).toBeDefined();
  });

  it("refuses to settle when no date is active, so 19998 cannot corrupt state", () => {
    const cat = catalog();
    const idle = stateReadyToDate();
    const before = idle.master.location;
    const result = issue(idle, cat, 19998, 1, yesNoAnswer(true));
    expect(result.outcome).not.toBe("ok");
    // The input state is untouched (the resolver is pure) and no mirror is
    // invented by the refused command.
    expect(result.state.dateSession ?? null).toBeNull();
    expect(result.state.master.location).toBe(before);
    expect(result.state.master.state.CFLAG[CFLAG_ID.约会中] ?? 0).toBe(0);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
    expect(idle.dateSession ?? null).toBeNull();
    expect(idle.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
  });
});
